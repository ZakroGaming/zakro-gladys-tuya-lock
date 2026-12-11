import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseDeviceOverrides } from '../src/config.js';
import { mapTuyaDeviceKindForTest, mapTuyaSensorForTest } from '../src/devices/tuyaDevices.js';

test('configuration stores optional Smart Life UID and JSON type overrides', () => {
  const config = normalizeConfig({
    user_id: ' smart-life-uid ',
    device_overrides_json: '{"lamp-id":{"type":"light","name":"Luz escritorio"}}',
  });
  assert.equal(config.user_id, 'smart-life-uid');
  const overrides = parseDeviceOverrides(config.device_overrides_json);
  assert.equal(overrides['lamp-id'].type, 'light');
  assert.equal(overrides['lamp-id'].name, 'Luz escritorio');
});

test('invalid override JSON and unknown device types are rejected clearly', () => {
  assert.throws(() => parseDeviceOverrides('{broken'), /valid JSON/);
  assert.throws(
    () => parseDeviceOverrides('{"device":{"type":"made_up"}}'),
    /Unknown override type/,
  );
});

test('Tuya light category is auto-classified as a light', () => {
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'a', name: 'Desk lamp', category: 'dj' }, { category: 'dj' }),
    'light',
  );
});

test('a manual override can classify a Tuya plug as a light', () => {
  assert.equal(
    mapTuyaDeviceKindForTest(
      { id: 'a', name: 'Smart plug', category: 'cz' },
      { category: 'cz' },
      { type: 'light' },
    ),
    'light',
  );
});

test('temperature values are scaled using Tuya specification metadata', () => {
  assert.equal(
    mapTuyaSensorForTest('temp_current', 237, {
      type: 'Integer',
      values: '{"min":-2000,"max":10000,"scale":1}',
    }),
    23.7,
  );
});

test('water leak and smoke alerts map true/alarm values to a binary state', () => {
  assert.equal(mapTuyaSensorForTest('water_leak', true, { type: 'Boolean', values: '{}' }), 1);
  assert.equal(
    mapTuyaSensorForTest('smoke_sensor_state', 'alarm', { type: 'Enum', values: '{}' }),
    1,
  );
});

test('Tuya category sp is auto-classified as a camera', () => {
  assert.equal(
    mapTuyaDeviceKindForTest(
      { id: 'camera-1', name: 'IP device', category: 'sp' },
      { category: 'sp' },
    ),
    'camera',
  );
});

test('Tuya documented category codes classify common device groups', () => {
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'fan-1', name: 'Device' }, { category: 'fsd' }),
    'fan',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'door-1', name: 'Device' }, { category: 'mcs' }),
    'contact',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'water-1', name: 'Device' }, { category: 'sj' }),
    'leak',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'light-1', name: 'Device' }, { category: 'xdd' }),
    'light',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'plug-1', name: 'Device' }, { category: 'pc' }),
    'plug',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'button-1', name: 'Device' }, { category: 'sos' }),
    'button',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'co2-1', name: 'Device' }, { category: 'co2bj' }),
    'air_quality',
  );
});

test('IR/RF and camera types can be selected with explicit device overrides', () => {
  assert.equal(
    mapTuyaDeviceKindForTest(
      { id: 'ir1', name: 'Hub universal' },
      { category: '' },
      { type: 'ir_rf' },
    ),
    'ir_rf',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'cam1', name: 'Camera' }, { category: '' }, { type: 'camera' }),
    'camera',
  );
});

test('Tuya humidifier, dehumidifier, and purifier categories are auto-classified', () => {
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'h1', name: 'Device' }, { category: 'jsq' }),
    'humidifier',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'd1', name: 'Device' }, { category: 'cs' }),
    'dehumidifier',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'p1', name: 'Device' }, { category: 'kj' }),
    'air_purifier',
  );
});

test('device names classify tower speakers, text displays, and televisions', () => {
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'sp1', name: 'Torre altavoz' }, { category: '' }),
    'speaker',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'dp1', name: 'Pantalla letras LED' }, { category: '' }),
    'display',
  );
  assert.equal(
    mapTuyaDeviceKindForTest({ id: 'tv1', name: 'Televisor sala' }, { category: '' }),
    'television',
  );
});
