# Changelog

All notable changes to this project will be documented here.

## [Unreleased]

### Added

- One-press **Desbloquear** button using Tuya's official temporary-ticket and password-free remote-unlock API.
- Automated API test with mocked responses; tests do not contact Tuya or a physical lock.

### Changed

- Updated the integration manifest and README to describe the actual Bluetooth-lock features and limitations.

### Security

- No remote-lock command is sent for this Bluetooth lock; Tuya documents remote locking through this API only for all-in-one Wi-Fi locks.
- Temporary unlock tickets are not logged or persisted by the integration.
- Credentials remain in Gladys' secret configuration field and must not be committed to source control.
