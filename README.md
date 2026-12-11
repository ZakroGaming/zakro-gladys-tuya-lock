# Zakro Tuya Home - integracion privada para Gladys

> Private integration name: Zakro Tuya Home. The configuration supports Español, English and Français. Exactly two custom widgets are exposed: one for the desktop lock and one for the home alarm. Cameras, sensors, appliances and IR hubs remain native Gladys devices.

This update streamlines the Bluetooth lock widget and adds optional discovery for the other devices in a linked Smart Life account.

## Changes

- Removes unsupported door state, gateway, and last-access rows from the lock card.
- Shows the low-battery warning only when Tuya reports `alarm_lock = low_battery`.
- Keeps exactly two separate widgets: the desktop lock and the PIN-protected home alarm.
- Adds account-wide device discovery via the linked Smart Life UID.
- Adds model-spec-based on/off controls, light brightness, numeric fan speed, and common sensor mappings.
- Adds JSON overrides to rename/classify devices, including plug-as-light and separate light/fan channels.
- Fixes widget manifest descriptions to remain within Gladys's 100-character limit.

## Limitations

Device support depends on what each Tuya model actually exposes. Camera captures try HLS first and RTSP as a fallback, and the stream allocator tries both documented Tuya routes. IR hubs expose native Gladys push buttons only for keys returned by Tuya; every press validates the remote and key again. Zigbee buttons can be event-only and may require an event-capable bridge. Never rely on this integration as the sole home safety system.

See `docs/es.md` for the Spanish setup guide.

## Dashboard cards and native devices

The manifest exposes exactly two custom widgets: tuya_lock_card for the desktop lock and tuya_security for the home alarm. The lock widget keeps its battery/status information and the confirmed unlock action. The alarm widget is independent and shows arm, disarm and mode controls only when the detected alarm exposes those writable functions. Every arm/disarm/mode command requires the configured 4–12 digit PIN, validated server-side.

Other discovered devices continue to appear as native Gladys devices. Lights, sensors, appliances and camera devices do not need additional custom widgets.

- IR hubs expose one native push-button feature for each real key returned by Tuya, with a limit of 80 buttons per hub. The integration checks the key again before sending its command. RF support depends on whether the hub exposes compatible control APIs.
- Camera snapshots use FFmpeg to turn a live stream into a JPEG accepted by Gladys. The integration tries HLS first, falls back to the documented device-ID stream endpoint and then tries RTSP. Compatibility still depends on the camera model and Tuya's response.
- Device controls and sensor readings appear only when Tuya declares the relevant functions or reports supported status codes.
