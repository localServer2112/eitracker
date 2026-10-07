import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from 'vitest';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import FreezerListModal from './FreezerListModal';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

const freezers = {
  'FZ-01': {
    device_id: 'FZ-01', batch_code: 'B1', serial_number: 'SN1', chip_mac: 'AA:BB:CC',
    temperature: null, battery_percent: null, energy_generation: '1.2345', energy_consumption: NaN,
    status: 'offline', last_seen: null,
  },
  'FZ-02': {
    device_id: 'FZ-02', batch_code: 'B2', serial_number: 'SN2', chip_mac: 'DD:EE:FF',
    temperature: -15, battery_percent: 80, energy_generation: 2, energy_consumption: 1,
    status: 'online', last_seen: new Date().toISOString(),
  },
};

const setup = (props = {}) => {
  const onUnauthorized = vi.fn();
  render(<FreezerListModal freezers={freezers} token="fake-token" onSelectFreezer={() => {}} onUnauthorized={onUnauthorized} {...props} />);
  return { onUnauthorized };
};

const openExport = () => fireEvent.click(screen.getByRole('button', { name: /export csv/i }));
const download = () => fireEvent.click(screen.getByRole('button', { name: /download csv/i }));

describe('FreezerListModal', () => {
  it('renders devices with null / string / NaN metrics without throwing', () => {
    setup();
    expect(screen.getByText(/FZ-01/)).toBeInTheDocument();
    expect(screen.getByText(/FZ-02/)).toBeInTheDocument();
  });

  it('searches by chip MAC and serial number', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'dd:ee' } });
    expect(screen.queryByText(/FZ-01/)).not.toBeInTheDocument();
    expect(screen.getByText(/FZ-02/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'sn1' } });
    expect(screen.getByText(/FZ-01/)).toBeInTheDocument();
  });

  it('shows the freezer-login message when there is no token', () => {
    setup({ freezers: {}, token: null });
    expect(screen.getByText(/Freezer login failed/)).toBeInTheDocument();
  });

  it('downloads the CSV from the export endpoint using freezer_ids', async () => {
    let url;
    server.use(
      http.get('*/freezer-data/export/', ({ request }) => {
        url = new URL(request.url);
        return new HttpResponse('id,device_id\n', { headers: { 'content-type': 'text/csv' } });
      })
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    setup();
    openExport();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'FZ-02' } });
    download();
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(url.searchParams.get('freezer_ids')).toBe('FZ-02');
  });

  it('explains a 403 as admin-only and disables further exports', async () => {
    server.use(http.get('*/freezer-data/export/', () => new HttpResponse('<html>DEBUG</html>', { status: 403 })));
    setup();
    openExport();
    download();
    expect(await screen.findByRole('alert')).toHaveTextContent('Export is limited to admin accounts');
    expect(screen.queryByText(/DEBUG/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /download csv/i })).toBeDisabled();
  });

  it('rejects an HTML 200 and does not download it', async () => {
    server.use(http.get('*/freezer-data/export/', () => new HttpResponse('<html>', { headers: { 'content-type': 'text/html' } })));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    setup();
    openExport();
    download();
    expect(await screen.findByRole('alert')).toHaveTextContent('Export failed');
    expect(click).not.toHaveBeenCalled();
  });

  it('shows a validation message for an inverted date range without calling the API', async () => {
    setup();
    openExport();
    const [start, end] = document.querySelectorAll('input[type="date"]');
    fireEvent.change(start, { target: { value: '2026-10-08' } });
    fireEvent.change(end, { target: { value: '2026-10-01' } });
    download();
    expect(await screen.findByRole('alert')).toHaveTextContent('Start date must be before end date');
  });

  it('signals onUnauthorized on a 401 export', async () => {
    server.use(http.get('*/freezer-data/export/', () => new HttpResponse('{}', { status: 401 })));
    const { onUnauthorized } = setup();
    openExport();
    download();
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });
});
