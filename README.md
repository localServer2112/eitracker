# Tracker

A cold-chain fleet tracker: a live map of refrigerated vans and freezers (Ibadan-centered), with per-fleet CSV export.

## Stack

- React 18 + Vite 5
- Tailwind CSS 3 with shadcn-style UI components
- react-leaflet 4 / Leaflet 1.9 for the map
- Vitest + MSW + Testing Library for tests
- Deployed on Vercel, with `/api` and `/freezer-api` proxy rewrites (`vercel.json`)

## Getting started

```bash
npm install
cp .env.example .env
npm run dev
```

Fill in the values in `.env` as needed (see Environment variables below).

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `VITE_API_BASE` | No (defaults to `/api/v1`) | Base URL for the vehicle/van tracking API. |
| `VITE_FREEZER_API_BASE` | No (defaults to `/freezer-api/v1`) | Base URL for the freezer tracking API. |
| `VITE_MAPBOX_TOKEN` | No | Optional Mapbox token; enables the traffic layer on the map when set. |
| `VITE_FREEZER_TOKEN` | No | Temporary fallback freezer API token, used only after a successful van login when the user's own freezer login fails. **Bundled into the client JS and readable via DevTools** — see `plans/011-freezer-api-sync.md` Step 8 for the server-side replacement. |

In local dev, `VITE_API_BASE` and `VITE_FREEZER_API_BASE` are typically left unset so requests go through the same-origin proxies configured in `vite.config.js` (mirrored in production by `vercel.json`).

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite dev server. |
| `npm run build` | Build for production. |
| `npm run lint` | Run ESLint. |
| `npm run preview` | Preview the production build locally. |
| `npm test` | Run the test suite (Vitest). |

## Architecture

This is a single-page app (SPA). Two separate Django backends provide data: one for vehicle/van sensor data, one for freezer sensor data. In development, `vite.config.js` proxies `/api` and `/freezer-api` to those backends so the browser only ever talks to the same origin; in production, `vercel.json` performs the equivalent rewrites. After login, the app polls each backend's "all sensors" endpoint every 120 seconds (no WebSockets or Server-Sent Events) and renders vans and freezers as markers on a Leaflet map. Each fleet (vans, freezers) can be exported to CSV from its list view.

### Freezer API

Contract: `http://157.245.35.148/api/docs/` (OpenAPI at `/api/schema/`). The client (`src/lib/freezerApi.js`, `src/hooks/useFreezerData.js`) uses:

| Endpoint | Used for |
|---|---|
| `POST /auth/token/` | Login (username must be an **email**, password >= 6 chars; otherwise the freezer login is skipped and the reason shown). |
| `GET /freezer-data/last/all/` | Primary poll (every 120 s, paused while the tab is hidden, exponential backoff on failure). |
| `GET /freezers/` + `GET /freezer-data/device/{device_id}/` | Fallback if the primary endpoint 500s: per-device reads, so one bad device fails alone (devices without telemetry are listed as offline; devices missing from the registry are not). `last/all/serial/` is not used: it 500s after ~30 s. |
| `GET /freezer-data/export/` | CSV export (admin / `is_staff` tokens only; others get 403). Filters: `freezer_ids` (device ids), `start_date`, `end_date`. |

All telemetry is parsed defensively (`NaN`/`null`/strings become `null`); a failed poll never blanks existing data. There is no history/chart endpoint. Implementation plans for future work live in `plans/`.

## Testing

Tests use Vitest with MSW for mocking network requests and Testing Library for component tests. Run the suite with:

```bash
npx vitest run
```
