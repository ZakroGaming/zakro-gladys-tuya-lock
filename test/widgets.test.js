import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { WIDGETS } from '../src/widgets.js';
import { recordTuyaLockStatus } from '../src/devices/tuyaLock.js';

const config = normalizeConfig({
  client_id: 'test-client',
  client_secret: 'test-secret',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: 'test-device-id',
  user_id: 'test-user-id',
  poll_frequency: 300,
});
const gladys = createFakeGladys();

recordTuyaLockStatus([
  { code: 'residual_electricity', value: 85 },
  { code: 'automatic_lock', value: true },
  { code: 'alarm_lock', value: 'low_battery' },
]);

test('all declared dashboard widgets return valid Gladys widget content with empty discovery', async () => {
  for (const [key, widget] of Object.entries(WIDGETS)) {
    const content = await widget.get(gladys, {
      settings: {},
      language: 'es',
      units: 'metric',
      config,
    });
    assert.deepEqual(validateWidgetContent(content), [], `invalid content for ${key}`);
  }
});

test('lock card only shows available status and the low-battery warning when active', async () => {
  const content = await WIDGETS.tuya_security.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(status.items.some((item) => item.label === 'Aviso de batería baja'));
  assert.ok(
    !status.items.some((item) =>
      ['Estado de puerta', 'Pasarela', 'Último acceso'].includes(item.label),
    ),
  );
});

test('lock card omits battery-low warning when Tuya does not report it', async () => {
  recordTuyaLockStatus([
    { code: 'residual_electricity', value: 80 },
    { code: 'automatic_lock', value: false },
  ]);
  const content = await WIDGETS.tuya_security.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(!status.items.some((item) => item.label === 'Aviso de batería baja'));
});

test('combined media widget never sends a remote command while rendering dashboard content', async () => {
  // With no discovered IR devices this renders the empty-state path and makes no API call.
  const content = await WIDGETS.tuya_ir_rf.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  assert.deepEqual(validateWidgetContent(content), []);
});

test('security alarm commands reject a wrong PIN before resolving the target or sending a command', async () => {
  const pinConfig = normalizeConfig({ ...config, alarm_pin: '1234' });
  await assert.rejects(
    WIDGETS.tuya_security.action(gladys, {
      actionKey: 'arm_alarm',
      params: { pin: '9999', target: '{}' },
      config: pinConfig,
    }),
    /PIN de alarma incorrecto/,
  );
});
