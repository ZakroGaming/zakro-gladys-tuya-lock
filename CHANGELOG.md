# Changelog

All notable changes to this project will be documented here.

## [Unreleased]

## [1.0.1] - 2026-12-12

### Added

- Optional discovery of devices linked to a Smart Life account using the Tuya user UID.
- Model-spec-based device features for common on/off controls, light brightness, numeric fan speed, batteries, and common environment/security sensors.
- JSON device type/name overrides and a Tuya devices overview dashboard widget.

### Changed

- Simplified the lock dashboard card and removed unavailable door state, gateway state, and last-access rows.
- Show a low-battery alert only when Tuya reports the low-battery code.
- Shortened widget descriptions to satisfy Gladys manifest validation.

### Security

- Generic writes are restricted to function codes returned by the device specification.
- Device list responses are sanitized before caching; Tuya local keys are not logged or persisted by the discovery layer.
- Camera streaming, IR/RF learned-key control, and immediate Zigbee button events are not claimed as supported in this version.

### Added in dashboard card suite (unreleased)

- Separate native dashboard widgets for lights, plugs, ceiling fans, air quality, security sensors, cameras, IR/RF hubs, general sensors and buttons.
- Validated writable-control selection for switches, brightness and fan speed.
- HLS stream-link request support where Tuya IoT Video Live Stream is available.
- IR command discovery and validation against keys returned by the Tuya API.

[Unreleased]: https://github.com/ZakroGaming/zakro-gladys-tuya-lock/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/ZakroGaming/zakro-gladys-tuya-lock/releases/tag/v1.0.1
