import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { tuyaLock } from './tuyaLock.js';

export const DEVICE_BLUEPRINTS = [tuyaLock];

export function buildDiscoveredDevices(gladys, config) {
  if (!tuyaLock.isConfigured(config)) return [];
  return [tuyaLock.buildDevice(gladys, config)];
}

export function findBlueprintByDevice(gladys, device, config) {
  return DEVICE_BLUEPRINTS.find(
    (blueprint) => blueprint.deviceExternalId(gladys, config) === device.external_id,
  );
}

export function createPoller() {
  const lastReads = new Map();
  return async function pollDevice(gladys, device, config) {
    const blueprint = findBlueprintByDevice(gladys, device, config);
    if (!blueprint || typeof blueprint.onPoll !== 'function') return false;

    const now = Date.now();
    const lastRead = lastReads.get(device.external_id);
    const minimumInterval = Math.max(60, Number(config.poll_frequency) || 300) * 1000;
    if (
      lastRead !== undefined &&
      now - lastRead < minimumInterval - DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2
    ) {
      return false;
    }

    await blueprint.onPoll(gladys, { device, config });
    lastReads.set(device.external_id, now);
    return true;
  };
}
