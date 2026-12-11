# Zakro Tuya Home - integracion privada para Gladys

> Private integration name: Zakro Tuya Home. The integration configuration includes a language selector for Español, English and Français. Gladys limits each manifest to five dashboard widgets, so device categories are grouped into five cards.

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

## Dashboard cards and device categories

The manifest declares five dashboard widgets: lock, all-device overview, controls for lights/plugs/switches/fans, environment and security, and cameras/IR/RF remotes. Add the widgets you need from Gladys Dashboard > Add widget.

- Lights, plugs, and fans expose on/off, brightness, or speed controls only when the device specification declares a writable function.
- `device_overrides_json` lets you rename or classify a discovered device. Example:

```json
{
  "REAL_TUYA_DEVICE_ID": { "type": "light", "name": "Luz del escritorio" },
  "REAL_FAN_DEVICE_ID": {
    "type": "fan",
    "name": "Ventilador techo",
    "controls": { "switch_led": "light", "switch": "fan" }
  }
}
```

- Air-quality cards show CO₂, PM2.5, VOC, AQI and related values only when those DPs are reported by Tuya.
- IR cards list configured Tuya infrared remotes and send only keys returned by the Tuya API. RF support depends on the hub's exposed API and is not inferred from the name alone.
- Camera cards request an HLS live-stream URL. Your Tuya project must have permission for IoT Video Live Stream and the camera must support it. The standard Gladys widget format cannot embed a video player, so the HLS URL opens in a compatible player/browser rather than inside the card.
- Zigbee buttons are displayed when discoverable; instant press events may require a Tuya event subscription or another event-capable bridge, because periodic cloud polling can miss short button events.

After applying an update, run `npm run format`, `npm run lint`, `npm test`, `npm audit --omit=dev`, and `git diff --check` before publishing a Docker test image.
