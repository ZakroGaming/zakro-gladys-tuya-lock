# Zakro Gladys Tuya Bluetooth Lock

## Goal

Build a Gladys external integration for the Tuya Bluetooth Cabinet Lock reported as product ID `gumrixyt` behind a Tuya gateway. The current driver uses Tuya Cloud status reads only.

## Safety boundaries

- Never send unlock, lock, BLE, remote-unlock, credential-management or setting commands until the command format has been verified against reliable protocol evidence and tests.
- `unlock_ble`, `unlock_phone_remote`, `bluetooth_unlock`, `unlock_method_modify`, `remote_no_dp_key`, and `remote_no_pd_setkey` in the diagnostic are not sufficient to infer safe command payloads.
- Do not log or commit Access Secrets, access tokens, local keys, or device-specific secrets.
- Keep Tuya API base URLs allowlisted to avoid arbitrary outbound requests.

## Architecture

- `index.js`: Gladys SDK lifecycle, discovery, polling and connection-test action.
- `src/config.js`: config normalization and data-center allowlist.
- `src/tuyaCloud.js`: HMAC-SHA256 signed Tuya Cloud API requests and token cache.
- `src/devices/tuyaLock.js`: lock discovery and mapping for confirmed status codes only.
- `gladys-assistant-integration.json`: manifest and configuration form.

## Supported codes in the first version

- `residual_electricity`: battery level, range 0-100.
- `automatic_lock`: read-only binary setting.
- `alarm_lock`: maps `low_battery` to the low-battery indicator.

All exposed features are read-only. Add new codes only after reviewing real device diagnostics. Validate with `npm ci`, `npm run format:check`, `npm run lint`, and `npm test`.
