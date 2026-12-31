# Backend endpoints

Taken from each backend's OpenAPI schema on 2026-12-26. The app has two separate backends, each with its own users and tokens.

| Backend | Host | Docs | Schema | App reaches it via |
|---|---|---|---|---|
| Freezer: "Ejaice Freezer Monitor API" 1.0.0 | `http://157.245.35.148` | `/api/docs/` | `/api/schema/` | `/freezer-api/v1/...` |
| Van: "Ejaice Data Logger API" 1.0.0 | `http://165.227.226.100` | `/api/docs/` | `/api/schema/` | `/api/v1/...` |

Paths below are on the backend. Auth is the header `Authorization: Token <token>`.

## Freezer backend (13 endpoints)

### Auth

| Method | Path | Access | Body | Returns | Used by app |
|---|---|---|---|---|---|
| POST | `/api/v1/auth/register/` | Public | `email`, `password` | 201, API token | Yes (register screen) |
| POST | `/api/v1/auth/token/` | Public | `username` (the email), `password` | 200, API token | Yes (sign-in) |

Password rule: at least 6 characters, with one capital letter and one special character. The schema does not describe either response body.

### Telemetry

| Method | Path | Access | Parameters / body | Returns | Used by app |
|---|---|---|---|---|---|
| POST | `/api/v1/freezer-data/` | Token | Telemetry reading (see below) | 201, reading | No (devices send this) |
| GET | `/api/v1/freezer-data/last/` | Token | none | Latest reading of any device | No |
| GET | `/api/v1/freezer-data/last/all/` | Token | none | Latest reading per `device_id` | Yes (main poll) |
| GET | `/api/v1/freezer-data/last/all/serial/` | Token | none | Latest reading per `serial_number` | No (returned 500 after ~30 s on 2026-10-07; not retested) |
| GET | `/api/v1/freezer-data/device/{device_id}/` | Token | `device_id` in path | Latest reading for that device | Yes (fallback) |
| GET | `/api/v1/freezer-data/export/` | **Admin only** | `date`, `start_date`, `end_date` (`YYYY-MM-DD`), `freezer_ids` (comma-separated), `client_email` | CSV file; 400 bad input, 403 not admin | Yes (CSV export, and to detect the admin role) |

### Freezer registry

| Method | Path | Access | Parameters / body | Returns | Used by app |
|---|---|---|---|---|---|
| GET | `/api/v1/freezers/` | Token. Clients see only their assigned freezers, admins see all | One of `device_id`, `batch_code`, `serial_number` (optional) | List of freezers | Yes (fallback) |
| POST | `/api/v1/freezers/` | Token (schema does not say admin only) | `device_id`, `batch_code`, `serial_number`, `chip_mac`, `status` (optional) | 201, freezer | No |
| GET | `/api/v1/freezers/{id}/` | Token | numeric `id` | Freezer | No |
| PATCH | `/api/v1/freezers/{id}/assign/` | **Admin only** | `client_user_id` (integer, or `null` to unassign) | Freezer | No |
| PATCH | `/api/v1/freezers/{id}/toggle-status/` | **Admin only** | none (flips `status` 0 and 1) | Freezer | No |

### Data shapes

- **Freezer:** `id`, `device_id`, `batch_code`, `serial_number`, `chip_mac`, `status` (0 off, 1 on), `status_label`, `client_user_id`, `client_email`, `created_at`, `updated_at`.
- **Reading:** `id`, `device_id`, `batch_code`, `serial_number`, `chip_mac`, `temperature`, `battery_percent`, `current_generation`, `current_consumption`, `energy_generation`, `energy_consumption`, `network_signal`, `lat`, `lng`, `created_at`.
- **Reading sent by a device:** the same values as strings, also accepted under the names `DeviceId`, `BatchCode`, `SerialNumber`, `ChipMac`, `Temp`, `BatPer`, `Current`, `CurrentCons`, `Energy`, `EnergyCons`, `NetSignal`.

## Van backend (7 endpoints)

### Auth

| Method | Path | Access | Body | Returns | Used by app |
|---|---|---|---|---|---|
| POST | `/api/v1/auth/login/` | Public. Only staff, superusers and the `all_vehicles_reader` group get a token | `username`, `password` | `token`, `username`; 400, 401, 403 | Yes (admin sign-in) |
| POST | `/api/v1/auth/token/` | As listed in the schema | `username`, `password` (form-encoded) | `token` | No |

### Sensor data

| Method | Path | Access | Parameters / body | Returns | Used by app |
|---|---|---|---|---|---|
| POST | `/api/v1/sensor-data/` | Admin/staff | Sensor reading | 201, message; 400 | No (devices send this) |
| GET | `/api/v1/sensor-data/last/` | Admin/staff | none | Latest reading of any vehicle | No |
| GET | `/api/v1/sensor-data/all-vehicles/` | Admin/staff and `all_vehicles_reader` | none | Latest reading per plate number | Yes (main poll) |
| GET | `/api/v1/sensor-data/vehicle-plate-number/{vehicle_plate_number}/` | Admin/staff | plate in path | Latest reading for that vehicle | No |
| GET | `/api/v1/sensor-data/export/csv/` | Token | `start_date`, `end_date` (`YYYY-MM-DD`), `plate_number` | CSV file; 400 | Yes (CSV export; app omits the trailing slash and gets a 301 first) |

### Data shape

- **Sensor reading:** `id`, `device`, `sht_temp`, `temp2`, `ambient_temp`, `humidity`, `lat`, `long`, `batPer`, `speed`, `vanBat`, `current`, `energy`, `netSignal`, `vehicle_plate_number`, `chip_mac_address`, `total_distance`, `created_at`.

## Not available on either backend

- List users or view a user (needed to pick a `client_user_id` when assigning).
- Current user or role ("who am I").
- Password reset or change.
- Reading history as JSON (history is CSV export only).

## Open points

- **Telemetry scoping:** the schema states that clients see only their own freezers on `GET /freezers/`. It does not say so for the `freezer-data` reading endpoints. Verify with a client account.
- **Export `freezer_ids`:** the schema says registered freezers matched by serial number or `device_id`. The app sends `device_id`.
