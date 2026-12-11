# Changelog

All notable changes to this project will be documented here.

## [Unreleased]

### Added

- Custom Gladys external integration for the Tuya Bluetooth Cabinet Lock product `gumrixyt`.
- Tuya Cloud API status polling for battery, automatic-lock status, and low-battery indication.
- A test-connection action and data-center selection.

### Security

- All lock controls are read-only in this release. No unlock, lock, credential-management, or setting commands are sent.
- Credentials are entered through Gladys' secret configuration field and are not stored in source code.
