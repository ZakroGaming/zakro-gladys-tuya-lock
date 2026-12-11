import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { WIDGETS } from '../src/widgets.js';
import { recordTuyaLockStatus } from '../src/devices/tuyaLock.js';
import { clearTokenCache } from '../src/tuyaCloud.js';
import {
  clearTuyaDeviceRegistry,
  discoverTuyaDevices,
  setTuyaDeviceValue,
} from '../src/devices/tuyaDevices.js';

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
  const content = await WIDGETS.tuya_lock_card.get(gladys, {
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
  const content = await WIDGETS.tuya_lock_card.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(!status.items.some((item) => item.label === 'Aviso de batería baja'));
});

test('only independent lock and alarm widgets are exposed', () => {
  assert.deepEqual(Object.keys(WIDGETS).sort(), ['tuya_lock_card', 'tuya_security'].sort());
});

test('alarm widget does not include the desktop lock unlock button', async () => {
  const content = await WIDGETS.tuya_security.get(gladys, {
    settings: {},
    language: 'es',
    units: 'metric',
    config,
  });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.ok(content.components.some((component) => component.text === 'ALARMA DE CASA'));
  assert.ok(
    !content.components.some(
      (component) => component.type === 'button' && component.action?.key === 'unlock_tuya_lock',
    ),
  );
});

test('alarm widget exposes arm, disarm and mode controls for functions reported by Tuya', async () => {
  const originalFetch = globalThis.fetch;
  clearTokenCache();
  clearTuyaDeviceRegistry();
  const okJson = (result) => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, result }),
  });

  globalThis.fetch = async (url) => {
    const requestUrl = String(url);
    if (requestUrl.endsWith('/v1.0/token?grant_type=1')) {
      return okJson({ access_token: 'alarm-panel-token', expire_time: 7200 });
    }
    if (
      requestUrl.includes('/v1.0/users/test-user-id/devices?page_no=1&page_size=50&from=sharing')
    ) {
      return okJson([]);
    }
    if (requestUrl.includes('/v1.0/users/test-user-id/devices?page_no=1&page_size=50')) {
      return okJson([
        {
          id: 'alarm-panel-1',
          name: 'Alarma casa',
          category: 'rqbj',
          online: true,
          status: [{ code: 'master_mode', value: 'home' }],
        },
      ]);
    }
    if (requestUrl.endsWith('/v1.0/iot-03/devices/alarm-panel-1/specification')) {
      return okJson({
        category: 'rqbj',
        functions: [
          { code: 'arm', type: 'Boolean', values: '{}' },
          { code: 'disarm', type: 'Boolean', values: '{}' },
          { code: 'master_mode', type: 'Enum', values: '{"range":["home","away","disarmed"]}' },
        ],
        status: [
          { code: 'master_mode', type: 'Enum', values: '{"range":["home","away","disarmed"]}' },
        ],
      });
    }
    throw new Error('Unexpected mocked Tuya URL: ' + requestUrl);
  };

  try {
    const pinConfig = normalizeConfig({ ...config, alarm_pin: '1234' });
    const discoveredDevices = await discoverTuyaDevices(gladys, pinConfig);
    const content = await WIDGETS.tuya_security.get(gladys, {
      settings: {},
      language: 'es',
      units: 'metric',
      config: pinConfig,
    });
    assert.deepEqual(validateWidgetContent(content), []);
    const alarmDevice = discoveredDevices[0];
    const nativeArmFeature = alarmDevice.features.find((entry) => entry.name === 'Armar alarma');
    assert.ok(nativeArmFeature, 'the alarm exists as a native Gladys device');
    assert.equal(
      nativeArmFeature.read_only,
      true,
      'native device controls cannot bypass the alarm PIN',
    );
    await assert.rejects(
      setTuyaDeviceValue(gladys, alarmDevice, nativeArmFeature, 1, pinConfig),
      /widget Alarma de casa/,
    );
    const actions = content.components
      .filter((component) => component.type === 'button')
      .map((component) => component.action.key);
    assert.ok(actions.includes('arm_alarm'), 'arm button is present');
    assert.ok(actions.includes('disarm_alarm'), 'disarm button is present');
    assert.ok(actions.includes('set_alarm_mode'), 'mode button is present');
    assert.ok(!actions.includes('unlock_tuya_lock'), 'lock action is not mixed into alarm widget');
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
    clearTuyaDeviceRegistry();
  }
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
