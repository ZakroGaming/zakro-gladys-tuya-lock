import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { mapTuyaLockStatus } from '../src/devices/tuyaLock.js';

const configured = normalizeConfig({
  client_id: 'test-client',
  client_secret: 'test-secret',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: 'test-device-id',
});

test('discovery is empty until a device ID is configured', () => {
  const gladys = createFakeGladys();
  assert.deepEqual(buildDiscoveredDevices(gladys, normalizeConfig()), []);
});

test('configured lock discovery contains read-only sensors and an unlock button', async () => {
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(gladys, configured);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, 'Cerradura escritorio (Tuya Bluetooth)');
  assert.equal(devices[0].features.length, 4);

  const unlockButton = devices[0].features.find((feature) => feature.name === 'Desbloquear');
  assert.ok(unlockButton, 'the lock has a Desbloquear button');
  assert.equal(unlockButton.category, 'button');
  assert.equal(unlockButton.type, 'push');
  assert.equal(unlockButton.read_only, false);
  assert.equal(unlockButton.has_feedback, false);

  for (const feature of devices[0].features) {
    assert.equal(typeof feature.min, 'number');
    assert.equal(typeof feature.max, 'number');
    assert.equal(typeof feature.has_feedback, 'boolean');
    if (feature.name !== 'Desbloquear') assert.equal(feature.read_only, true);
  }

  await gladys.publishDiscoveredDevices(devices);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
});

test('only known status codes are converted to displayable states', () => {
  assert.deepEqual(
    mapTuyaLockStatus([
      { code: 'residual_electricity', value: 48 },
      { code: 'automatic_lock', value: true },
      { code: 'alarm_lock', value: 'low_battery' },
      { code: 'unlock_phone_remote', value: 256 },
    ]),
    { battery: 48, automaticLock: 1, batteryLow: 1 },
  );
});

test('invalid battery readings and unknown boolean encodings are ignored', () => {
  assert.deepEqual(
    mapTuyaLockStatus([
      { code: 'residual_electricity', value: 150 },
      { code: 'automatic_lock', value: 'maybe' },
      { code: 'other', value: 'irrelevant' },
    ]),
    {},
  );
});
