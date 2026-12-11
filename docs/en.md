# Zakro Tuya Bluetooth Lock

## Overview

This external Gladys integration monitors a Tuya Bluetooth Cabinet Lock connected through a Tuya gateway. The initial version uses the Tuya Cloud device-status API. It displays the battery reading, automatic-lock setting, and low-battery alert when the cloud reports those codes.

## Prerequisites

- Gladys Assistant 5.1.0 or newer.
- A Tuya IoT Cloud project for Smart Home.
- Your Smart Life account linked to the Tuya IoT project and the required IoT Core API service enabled.
- The project's Access ID and Access Secret.
- The device ID listed in Tuya IoT. The product ID `gumrixyt` is not the device ID.

## Configuration

1. Open the integration's Configuration tab.
2. Enter the Tuya Access ID and Access Secret.
3. Select exactly the data center displayed by your Tuya IoT project.
4. Enter the device ID of the Bluetooth Cabinet Lock.
5. Keep the refresh interval at 300 seconds for the first test and save.
6. Click **Test Tuya connection**. It should report how many status codes the device returned.
7. Open Discovery and add the lock.

The integration queries `GET /v1.0/iot-03/devices/{device_id}/status`. The codes it currently maps are `residual_electricity`, `automatic_lock`, and `alarm_lock`. Other codes are intentionally ignored.

## Supported features

- Battery level, if `residual_electricity` is returned as a number from 0 to 100.
- Automatic-lock setting, if `automatic_lock` is returned as a boolean or 0/1.
- Low-battery indicator, if `alarm_lock` is returned as an enum string.

## Important safety limitation

This version cannot lock or unlock the door, add or delete credentials, or change settings. The diagnostic report does not define the command payload for the BLE unlocking codes. Do not send guessed values to a physical lock.

## Troubleshooting

- `1010` / permission errors: verify that IoT Core and the device-status API are authorized for the project.
- Token or signature error: verify Access ID, Access Secret, system time on the Gladys host, and the selected data center.
- Device not found: check the device ID, not the product ID `gumrixyt`.
- No supported status codes: review the device's reported status codes in Tuya IoT; this integration does not infer a lock state from `unlock_ble` or `unlock_phone_remote`.
- Check the integration logs in Gladys. Credentials are not intentionally written to logs.
