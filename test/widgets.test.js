import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { recordTuyaLockStatus } from '../src/devices/tuyaLock.js';
import { WIDGETS } from '../src/widgets.js';

const config = normalizeConfig({
  client_id: 'test-client',
  client_secret: 'test-secret',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: 'test-device-id',
  poll_frequency: 300,
});
const gladys = createFakeGladys();
const widget = WIDGETS.tuya_lock_card;

// Simulated status only: no network request and no command to a physical lock.
recordTuyaLockStatus([
  { code: 'residual_electricity', value: 85 },
  { code: 'automatic_lock', value: true },
  { code: 'alarm_lock', value: 'low_battery' },
]);

test('Tuya lock dashboard widget content matches Gladys widget schema', async () => {
  const content = await widget.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  assert.deepEqual(validateWidgetContent(content), []);
});

test('widget live battery tile references a feature published by the integration', async () => {
  const content = await widget.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const features = new Set(
    buildDiscoveredDevices(gladys, config).flatMap((device) =>
      device.features.map((feature) => feature.external_id),
    ),
  );
  const battery = content.components.find((component) => component.type === 'value');
  assert.ok(features.has(battery.device_feature));
});

test('unlock button requires confirmation and only exposes the explicit unlock action', async () => {
  const content = await widget.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const button = content.components.find((component) => component.type === 'button');
  assert.equal(button.label, 'Desbloquear');
  assert.equal(button.action.confirm, true);
  assert.equal(button.action.key, 'unlock_tuya_lock');
});

test('widget does not claim that door state or access history are available when not supplied by Tuya', async () => {
  const content = await widget.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const status = content.components.find((component) => component.type === 'status');
  assert.equal(
    status.items.find((item) => item.label === 'Estado de puerta').value,
    'No disponible en la API de estados',
  );
  assert.equal(
    status.items.find((item) => item.label === 'Último acceso').value,
    'No disponible en la API de estados',
  );
});

test('widget returns setup guidance if credentials are missing', async () => {
  const content = await widget.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config: normalizeConfig(),
  });
  assert.equal(content.components[0].type, 'text');
  assert.deepEqual(validateWidgetContent(content), []);
});
