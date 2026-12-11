# Zakro Gladys Tuya Bluetooth Lock

Custom external integration for Gladys Assistant to monitor a Tuya Bluetooth Cabinet Lock behind a Tuya gateway.

## Current capabilities

- Queries the Tuya Cloud device-status API.
- Exposes read-only battery level (`residual_electricity`).
- Exposes the automatic-lock setting (`automatic_lock`) as a read-only binary state.
- Exposes a low-battery indicator when Tuya reports `alarm_lock = low_battery`.
- Includes a connection-test action and a configurable polling interval.

## Not supported yet

This version intentionally does **not** open or lock the door, create/change unlock credentials, or change settings. The Tuya diagnostic shows `unlock_ble`, `unlock_phone_remote`, and binary/base64-looking values, but does not establish a safe command payload. No guessed commands are sent.

The first integration version uses Tuya Cloud API, not a direct LAN session to the gateway. The Tuya IoT project must have access to the relevant device status endpoint. The product ID `gumrixyt` is not the same as the device ID required by the API.

## Configuration

In Gladys, configure:

1. Tuya Access ID / Client ID.
2. Tuya Access Secret / Client Secret.
3. The data center shown by your Tuya IoT project.
4. The device ID shown in Tuya IoT after linking the Smart Life account.
5. A polling interval; 300 seconds is a reasonable starting point.

Use the **Test Tuya connection** action before discovering the device. Never put secrets, local keys, or device credentials in source code or GitHub issues.

## Development

Node.js 22+ is required. The integration uses Node's built-in crypto and fetch APIs, so it does not add runtime dependencies beyond the Gladys SDK.

```bash
npm ci
npm run format:check
npm run lint
npm test
```

## Publishing

The GitHub Actions workflows publish a multi-architecture Docker image to `ghcr.io/zakrogaming/zakro-gladys-tuya-lock`. Do not release until CI passes. The manifest's `version`, `package.json` version, and Docker image tag must match.
