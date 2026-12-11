import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { getDeviceStatus, unlockTuyaLock } from '../tuyaCloud.js';

const DEVICE_TYPE = 'tuya-bluetooth-lock';
const BATTERY_CODE = 'residual_electricity';
const AUTO_LOCK_CODE = 'automatic_lock';
const ALARM_CODE = 'alarm_lock';

let latestTuyaLockStatus = null;

export function recordTuyaLockStatus(statusList) {
  const mapped = mapTuyaLockStatus(statusList);
  latestTuyaLockStatus = { ...mapped, receivedAt: Date.now() };
  return mapped;
}

export function getLatestTuyaLockStatus() {
  return latestTuyaLockStatus;
}

export function clearLatestTuyaLockStatus() {
  latestTuyaLockStatus = null;
}

export function mapTuyaLockStatus(statusList) {
  const byCode = new Map(statusList.map((item) => [item.code, item.value]));
  const mapped = {};

  if (byCode.has(BATTERY_CODE)) {
    const value = Number(byCode.get(BATTERY_CODE));
    if (Number.isFinite(value) && value >= 0 && value <= 100) mapped.battery = value;
  }

  if (byCode.has(AUTO_LOCK_CODE)) {
    const value = byCode.get(AUTO_LOCK_CODE);
    if (typeof value === 'boolean') mapped.automaticLock = value ? 1 : 0;
    else if (value === 1 || value === 0) mapped.automaticLock = value;
    else if (value === 'true' || value === 'false') mapped.automaticLock = value === 'true' ? 1 : 0;
  }

  if (byCode.has(ALARM_CODE)) {
    const value = byCode.get(ALARM_CODE);
    if (typeof value === 'string')
      mapped.batteryLow = value.toLowerCase() === 'low_battery' ? 1 : 0;
  }

  return mapped;
}

export const tuyaLock = {
  key: DEVICE_TYPE,

  isConfigured(config) {
    return Boolean(config?.device_id);
  },

  deviceExternalId(gladys, config) {
    if (!config?.device_id) return null;
    return gladys.externalIds(DEVICE_TYPE, config.device_id).device;
  },

  buildDevice(gladys, config) {
    const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
    return {
      name: 'Cerradura escritorio (Tuya Bluetooth)',
      external_id: ids.device,
      should_poll: true,
      poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
      features: [
        {
          name: 'Batería',
          external_id: ids.feature('battery'),
          category: DEVICE_FEATURE_CATEGORIES.BATTERY,
          type: DEVICE_FEATURE_TYPES.BATTERY.INTEGER,
          unit: DEVICE_FEATURE_UNITS.PERCENT,
          min: 0,
          max: 100,
          read_only: true,
          has_feedback: false,
          keep_history: true,
        },
        {
          name: 'Bloqueo automático',
          external_id: ids.feature('automatic-lock'),
          category: DEVICE_FEATURE_CATEGORIES.SWITCH,
          type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
          min: 0,
          max: 1,
          read_only: true,
          has_feedback: false,
          keep_history: false,
        },
        {
          name: 'Batería baja',
          external_id: ids.feature('battery-low'),
          category: DEVICE_FEATURE_CATEGORIES.BATTERY_LOW,
          type: DEVICE_FEATURE_TYPES.BATTERY_LOW.BINARY,
          min: 0,
          max: 1,
          read_only: true,
          has_feedback: false,
          keep_history: false,
        },
        {
          name: 'Desbloquear',
          external_id: ids.feature('unlock-button'),
          category: DEVICE_FEATURE_CATEGORIES.BUTTON,
          type: DEVICE_FEATURE_TYPES.BUTTON.PUSH,
          min: 0,
          max: 1,
          read_only: false,
          has_feedback: false,
          keep_history: false,
        },
      ],
    };
  },

  async onSetValue(gladys, { feature, value, config }) {
    const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
    if (feature.external_id !== ids.feature('unlock-button')) {
      throw new Error('This Tuya lock integration only supports its Desbloquear button.');
    }
    if (Number(value) !== 1) {
      throw new Error('The Desbloquear button accepts only a press action.');
    }

    await unlockTuyaLock(config);
  },

  async onPoll(gladys, { config }) {
    const status = await getDeviceStatus(config);
    const mapped = recordTuyaLockStatus(status);
    const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
    const states = [];

    if (mapped.battery !== undefined) {
      states.push({ device_feature_external_id: ids.feature('battery'), state: mapped.battery });
    }
    if (mapped.automaticLock !== undefined) {
      states.push({
        device_feature_external_id: ids.feature('automatic-lock'),
        state: mapped.automaticLock,
      });
    }
    if (mapped.batteryLow !== undefined) {
      states.push({
        device_feature_external_id: ids.feature('battery-low'),
        state: mapped.batteryLow,
      });
    }

    if (states.length === 0) {
      throw new Error(
        'Tuya responded, but none of the supported lock status codes were present. Check the device ID and its reported status codes.',
      );
    }

    await gladys.publishStates(states);
  },
};
