import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { recordTuyaLockStatus, clearLatestTuyaLockStatus } from '../src/devices/tuyaLock.js';
import { WIDGETS } from '../src/widgets.js';

const config = normalizeConfig({
  client_id: 'test-client',
  client_secret: 'test-secret',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: 'test-device-id',
  poll_frequency: 300,
});
const gladys = createFakeGladys();
const lockWidget = WIDGETS.tuya_lock_card;
const fleetWidget = WIDGETS.tuya_devices_overview;

function widgetRequest(widget, cfg = config) {
  return widget.get(gladys, { settings: {}, language: 'es', units: 'metric', config: cfg });
}

test('Tuya lock dashboard widget content matches Gladys widget schema', async () => {
  recordTuyaLockStatus([
    { code: 'residual_electricity', value: 85 },
    { code: 'automatic_lock', value: true },
    { code: 'alarm_lock', value: 'low_battery' },
  ]);
  const content = await widgetRequest(lockWidget);
  assert.deepEqual(validateWidgetContent(content), []);
});

test('lock card omits unsupported door state, gateway and last-access rows', async () => {
  const content = await widgetRequest(lockWidget);
  const status = content.components.find((component) => component.type === 'status');
  const labels = status.items.map((item) => item.label);
  assert.ok(!labels.includes('Estado de puerta'));
  assert.ok(!labels.includes('Pasarela'));
  assert.ok(!labels.includes('Último acceso'));
});

test('low battery is shown as a warning only when Tuya reports low battery', async () => {
  recordTuyaLockStatus([
    { code: 'residual_electricity', value: 50 },
    { code: 'alarm_lock', value: 'low_battery' },
  ]);
  const alertContent = await widgetRequest(lockWidget);
  const status = alertContent.components.find((component) => component.type === 'status');
  assert.ok(status.items.some((item) => item.label === 'Aviso de batería baja'));

  recordTuyaLockStatus([
    { code: 'residual_electricity', value: 50 },
    { code: 'alarm_lock', value: 'normal' },
  ]);
  const normalContent = await widgetRequest(lockWidget);
  const normalStatus = normalContent.components.find((component) => component.type === 'status');
  assert.ok(!normalStatus.items.some((item) => item.label === 'Aviso de batería baja'));
});

test('widget live battery tile references a feature published by the integration', async () => {
  recordTuyaLockStatus([{ code: 'residual_electricity', value: 85 }]);
  const content = await widgetRequest(lockWidget);
  const features = new Set(
    buildDiscoveredDevices(gladys, config).flatMap((device) =>
      device.features.map((feature) => feature.external_id),
    ),
  );
  const battery = content.components.find((component) => component.type === 'value');
  assert.ok(features.has(battery.device_feature));
});

test('unlock button requires confirmation and only exposes the explicit unlock action', async () => {
  const content = await widgetRequest(lockWidget);
  const button = content.components.find((component) => component.type === 'button');
  assert.equal(button.label, 'Desbloquear');
  assert.equal(button.action.confirm, true);
  assert.equal(button.action.key, 'unlock_tuya_lock');
});

test('Tuya fleet widget has valid setup guidance when no account devices were discovered', async () => {
  const content = await widgetRequest(fleetWidget);
  assert.equal(content.components[0].type, 'text');
  assert.deepEqual(validateWidgetContent(content), []);
});

test('widget returns setup guidance if lock credentials are missing', async () => {
  const content = await widgetRequest(lockWidget, normalizeConfig());
  assert.equal(content.components[0].type, 'text');
  assert.deepEqual(validateWidgetContent(content), []);
  clearLatestTuyaLockStatus();
});
