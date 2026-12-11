# Zakro Tuya for Gladys

## What this version does

- Keeps the lock card focused on battery, recent Tuya Cloud connectivity, automatic-lock setting when reported, and a warning only when low battery is reported.
- Discovers other devices from the Smart Life account linked to Tuya IoT.
- Maps on/off and brightness controls when the device specification declares them.
- Maps supported battery, smoke, water-leak, motion, contact, temperature, humidity, CO₂, PM2.5, VOC, air-quality, and electrical measurements when reported.
- Supports per-device type/name overrides in JSON.
- Adds a Tuya devices overview widget for the Gladys dashboard.

## Setup

1. Create a Smart Home project in Tuya IoT, enable the required services, and link the Smart Life app account.
2. Keep the existing lock ID in `Lock device ID`.
3. Enter the linked Smart Life account UID in `Smart Life / Tuya user UID`.
4. Save the settings and open the integration's Discovery tab.
5. Review the discovered devices in Gladys and assign them to rooms.
6. Add the `Tuya devices` widget to the dashboard if you want an overview.

The integration uses `GET /v1.0/users/{uid}/devices` to list devices, `GET /v1.0/iot-03/devices/{device_id}/specification` to inspect functions, and `GET /v1.0/iot-03/devices/{device_id}/status` to read states. Only commands declared in a device's Tuya specification are exposed.

## Classify a device as a light or a plug

Use `Device type overrides (JSON)` with a JSON object keyed by each **real Tuya device ID**. Example:

```json
{
  "TUYA_LIGHT_DEVICE_ID": { "type": "light", "name": "Desk light" },
  "TUYA_PLUG_DEVICE_ID": { "type": "plug", "name": "TV plug" },
  "TUYA_CEILING_FAN_ID": {
    "type": "fan",
    "name": "Ceiling fan",
    "controls": { "switch_led": "light", "switch": "fan" }
  }
}
```

Allowed types: `auto`, `light`, `plug`, `switch`, `fan`, `smoke`, `alarm`, `air_quality`, `leak`, `motion`, `contact`, `sensor`, `camera`, `ir_rf`, `button`, and `ignore`. For multi-channel devices, `controls` can map an exact function code to `light`, `plug`, `switch`, or `fan`. The code must exist in the device's Tuya specification.

Replace the example IDs with real device IDs from Tuya IoT. Do not leave the example placeholders in the configuration.

## Limitations

- Availability depends on each model's reported Tuya codes and your cloud project permissions.
- A device with no mapped function remains visible with a neutral placeholder; no state is invented.
- Tuya camera live video and snapshots are not implemented in this version. They require the camera-specific video APIs and permissions.
- IR/RF hubs can be discovered, but remote lists, learned codes, and remote keys require a separate implementation of Tuya's IR/RF service.
- Zigbee buttons are event devices; status polling cannot guarantee immediate button events or remote button presses.
- Smoke, alarm, and water sensors only show states actually exposed by Tuya. Do not use this integration as the sole safety system.
- This version does not remotely lock the Bluetooth lock. The existing unlock action remains, but actual support depends on the lock model and enabled Tuya API.

## Troubleshooting

If other devices are missing, confirm the UID belongs to the Smart Life account linked to the Tuya IoT project, confirm the data center, and check permissions for device listing, specifications, status and commands. Save the configuration, run Discovery, and inspect integration logs if a request fails.

## Dashboard cards

Separate widgets are provided for the lock, overview, lights, plugs, fans, air quality, security sensors, cameras, IR/RF hubs, general sensors and buttons. Add the ones you need from the Gladys dashboard.

Controls appear only for writable functions declared by Tuya. Use `device_overrides_json` with real device IDs to classify a plug as a light or map separate ceiling-fan light and motor channels.

Camera cards request an HLS stream URL only when the Tuya IoT Video Live Stream service is permitted and the camera supports it. The standard Gladys widget schema cannot embed a video player, so the link opens in a compatible browser/player. IR keys are validated against the Tuya API; RF control depends on the hub exposing a compatible API. Short Zigbee button events may need an event subscription.
