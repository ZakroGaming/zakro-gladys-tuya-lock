# Zakro Tuya Bluetooth Lock

## Status and features

This external Gladys integration reads status from a Tuya Bluetooth Cabinet Lock connected through a Tuya gateway and provides a **Unlock** push button.

Read-only features are battery (`residual_electricity`), automatic-lock setting (`automatic_lock`), and low-battery alert (`alarm_lock`) when Tuya reports valid values.

## Requirements and configuration

- Gladys Assistant 5.1.0 or newer.
- A Tuya IoT Smart Home project, with the Smart Life app account linked and the required API services enabled.
- The project's Access ID, Access Secret, matching data center, and the real device ID from Tuya IoT. `gumrixyt` is the product ID, not the device ID.

Enter these values in the integration's Configuration tab, leave the polling interval at 300 seconds, save, and click **Test Tuya connection**.

## Unlock button

When pressed, the integration requests a temporary ticket from Tuya and calls `POST /v1.0/smart-lock/devices/{device_id}/password-free/door-operate` with `open: true`. Tuya documents this API for Bluetooth locks exposing `remote_no_dp_key` or `remote_no_dp_setkey`; this lock's diagnostic reports both codes.

Pressing the button sends a real unlock request. Only press it when you intend to unlock the lock. A successful API response means Tuya accepted the command; it does not by itself prove the latch physically moved.

This version **does not remotely lock** the device: Tuya documents `open: false` remote locking only for all-in-one Wi-Fi locks. It also does not manage access codes, cards, fingerprints, or users.

## Troubleshooting

- For authentication failures, check Access ID, Access Secret, the Gladys host clock, and the selected data center.
- For API permission errors on the button, verify that the smart-lock API services are authorized for the Tuya IoT project.
- If Tuya reports remote unlock is disabled, check the remote-unlock option in Smart Life and the device's compatibility.
- Never share the Access Secret, tokens, temporary tickets, or passwords in logs or GitHub.

## Dashboard card

Add the **Tuya Lock** widget to a Gladys dashboard. It shows the latest battery value and the most recently polled Tuya status fields, plus a confirmation-protected **Unlock** button. The current Tuya status API response does not provide a confirmed door locked/unlocked state, gateway online state, or last-access event for this model, so the widget labels those fields as unavailable rather than guessing.
