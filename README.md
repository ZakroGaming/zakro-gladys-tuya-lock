# Zakro Tuya for Gladys — multi-device update

This update streamlines the Bluetooth lock widget and adds optional discovery for the other devices in a linked Smart Life account.

## Changes

- Removes unsupported door state, gateway, and last-access rows from the lock card.
- Shows the low-battery warning only when Tuya reports `alarm_lock = low_battery`.
- Adds a second dashboard widget listing discovered Tuya devices.
- Adds account-wide device discovery via the linked Smart Life UID.
- Adds model-spec-based on/off controls, light brightness, numeric fan speed, and common sensor mappings.
- Adds JSON overrides to rename/classify devices, including plug-as-light and separate light/fan channels.
- Fixes widget manifest descriptions to remain within Gladys's 100-character limit.

## Limitations

This is not full support for every Tuya product. Camera streams/snapshots and the dedicated IR/RF remote APIs require additional work. Zigbee buttons may be event-only and are not reliably handled by status polling. Alarm, smoke, leak, and air-quality functions depend on each device's exposed specification and cloud permissions. Never rely on this integration as the sole home safety system.

See `docs/es.md` for the Spanish setup guide.
