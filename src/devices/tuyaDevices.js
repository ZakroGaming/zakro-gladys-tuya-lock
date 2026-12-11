import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import {
  getDeviceSpecification,
  getDeviceStatus,
  getUserDevices,
  sendDeviceCommands,
} from '../tuyaCloud.js';
import { parseDeviceOverrides } from '../config.js';

const DEVICE_TYPE = 'tuya-cloud-device';
const deviceRegistry = new Map();
const lastPolledAt = new Map();

const SWITCH_CODES = new Set([
  'switch',
  'switch_led',
  'switch_1',
  'switch_2',
  'switch_3',
  'switch_4',
  'switch_usb',
  'switch_pir',
  'alarm_switch',
  'switch_alarm',
  'power',
]);
const BRIGHTNESS_CODES = new Set([
  'bright_value',
  'bright_value_v2',
  'brightness',
  'bright_value_1',
]);
const FAN_SPEED_CODES = new Set(['fan_speed_percent', 'fan_speed_percentage', 'percent']);
const NUMERIC_FAN_SPEED_CODES = new Set(['fan_speed', 'speed']);
const isSwitchCode = (code) =>
  SWITCH_CODES.has(code) || /^switch_\d+$/.test(code) || /^switch_led_\d+$/.test(code);

function parseValues(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function scaleOf(definition) {
  const scale = Number(parseValues(definition?.values).scale ?? 0);
  return Number.isFinite(scale) && scale >= 0 && scale <= 6 ? scale : 0;
}

function numericRange(definition) {
  const values = parseValues(definition?.values);
  const min = Number(values.min ?? 0);
  const max = Number(values.max ?? 100);
  return {
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) && max > min ? max : 100,
    scale: scaleOf(definition),
  };
}

function inferKind(device, spec, override) {
  if (override?.type && override.type !== 'auto') return override.type;
  const category = String(spec?.category || device.category || '').toLowerCase();
  const words = `${device.name || ''} ${device.product_name || ''}`.toLowerCase();
  const codes = [...(spec?.functions || []), ...(spec?.status || device.status || [])].map((item) =>
    String(item.code || '').toLowerCase(),
  );

  if (
    category === 'dj' ||
    /\b(light|lamp|bulb|led|luz|lámpara|lampara|bombilla|tira led)\b/.test(words)
  )
    return 'light';
  if (category === 'cz' || /\b(plug|socket|outlet|enchufe|toma)\b/.test(words)) return 'plug';
  if (
    codes.some((code) => /smoke|smoke_alarm|gas_alarm/.test(code)) ||
    /smoke|humo|gas detector|detector de humo/.test(words)
  )
    return 'smoke';
  if (
    codes.some((code) => /water_leak|leak|water_alarm|flood/.test(code)) ||
    /water leak|leak sensor|fuga de agua|sensor de agua/.test(words)
  )
    return 'leak';
  if (
    codes.some((code) => /co2|pm25|pm_25|voc|air_quality|airquality|formaldehyd/.test(code)) ||
    /air quality|calidad del aire|co2|pm2.?5|voc/.test(words)
  )
    return 'air_quality';
  if (
    codes.some((code) => /fan_speed|fan_speed_percent|wind_speed/.test(code)) ||
    /\b(fan|ventilador)\b/.test(words)
  )
    return 'fan';
  if (
    codes.some((code) => /pir|motion|presence/.test(code)) ||
    /motion|movement|movimiento|presencia/.test(words)
  )
    return 'motion';
  if (
    codes.some((code) =>
      /doorcontact|door_contact|contact_state|door_state|open_state/.test(code),
    ) ||
    /door sensor|contact sensor|puerta|ventana/.test(words)
  )
    return 'contact';
  if (
    codes.some((code) => /alarm|arming|arm_state|siren/.test(code)) ||
    /alarm|alarma|siren/.test(words)
  )
    return 'alarm';
  if (
    category === 'wnykq' ||
    /infrared|infrared|ir hub|rf hub|remote control|mando universal/.test(words)
  )
    return 'ir_rf';
  if (/camera|cámara|camara|video doorbell/.test(words)) return 'camera';
  if (
    codes.some((code) => /click|press|button|key_event/.test(code)) ||
    /button|pulsador|botón|boton/.test(words)
  )
    return 'button';
  return 'sensor';
}

function labelForCode(code, fallback = '') {
  const labels = {
    switch: 'Encendido',
    switch_led: 'Luz',
    switch_1: 'Interruptor 1',
    switch_2: 'Interruptor 2',
    switch_3: 'Interruptor 3',
    switch_4: 'Interruptor 4',
    switch_usb: 'USB',
    alarm_switch: 'Alarma',
    switch_alarm: 'Alarma',
    bright_value: 'Brillo',
    bright_value_v2: 'Brillo',
    brightness: 'Brillo',
    fan_speed: 'Velocidad',
    fan_speed_percent: 'Velocidad',
    temp_current: 'Temperatura',
    va_temperature: 'Temperatura',
    temperature: 'Temperatura',
    temp_value: 'Temperatura',
    humidity_value: 'Humedad',
    humidity: 'Humedad',
    battery_percentage: 'Batería',
    battery_value: 'Batería',
    residual_electricity: 'Batería',
    smoke_sensor_state: 'Detector de humo',
    smoke: 'Detector de humo',
    water_leak: 'Fuga de agua',
    watersensor_state: 'Fuga de agua',
    pir: 'Movimiento',
    pir_state: 'Movimiento',
    co2_value: 'CO₂',
    pm25_value: 'PM2.5',
    voc_value: 'VOC',
    cur_power: 'Potencia',
    cur_voltage: 'Voltaje',
    cur_current: 'Corriente',
  };
  return labels[code] || fallback || code.replaceAll('_', ' ').slice(0, 60);
}

function getSensorDefinition(code, statusDefinition, kind) {
  const normalized = code.toLowerCase();
  const range = numericRange(statusDefinition);
  const isBoolean = ['boolean', 'bool'].includes(
    String(statusDefinition?.type || '').toLowerCase(),
  );
  const isNumeric = ['integer', 'value', 'number', 'enum'].includes(
    String(statusDefinition?.type || '').toLowerCase(),
  );

  if (/battery|residual_electricity/.test(normalized)) {
    return {
      name: labelForCode(code),
      category: C.BATTERY,
      type: T.BATTERY.INTEGER,
      unit: U.PERCENT,
      min: 0,
      max: 100,
      transform: (raw) => {
        const value = Number(raw);
        return Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
      },
    };
  }
  if (/smoke|smoke_alarm|gas_alarm/.test(normalized)) {
    return {
      name: labelForCode(code, 'Detector de humo'),
      category: C.SMOKE_SENSOR,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      transform: toBinary,
    };
  }
  if (/water_leak|leak|watersensor|flood/.test(normalized)) {
    return {
      name: labelForCode(code, 'Fuga de agua'),
      category: C.LEAK_SENSOR,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      transform: toBinary,
    };
  }
  if (/pir|motion|presence/.test(normalized)) {
    return {
      name: labelForCode(code, 'Movimiento'),
      category: C.MOTION_SENSOR,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      transform: toBinary,
    };
  }
  if (/doorcontact|door_contact|contact_state|door_state|open_state/.test(normalized)) {
    return {
      name: labelForCode(code, 'Apertura'),
      category: C.OPENING_SENSOR,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      transform: toBinary,
    };
  }
  if (/temp_current|va_temperature|temp_value|temperature|temp$/.test(normalized)) {
    return {
      name: labelForCode(code, 'Temperatura'),
      category: C.TEMPERATURE_SENSOR,
      type: T.SENSOR.DECIMAL,
      unit: U.CELSIUS,
      min: range.min / 10 ** range.scale,
      max: range.max / 10 ** range.scale,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/humidity|humidity_value|humidity_current/.test(normalized)) {
    return {
      name: labelForCode(code, 'Humedad'),
      category: C.HUMIDITY_SENSOR,
      type: T.SENSOR.DECIMAL,
      unit: U.PERCENT,
      min: range.min / 10 ** range.scale,
      max: range.max / 10 ** range.scale,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/co2/.test(normalized)) {
    return {
      name: labelForCode(code, 'CO₂'),
      category: C.CO2_SENSOR,
      type: T.SENSOR.INTEGER,
      min: 0,
      max: 100000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/pm25|pm_25|pm2_5/.test(normalized)) {
    return {
      name: labelForCode(code, 'PM2.5'),
      category: C.PM25_SENSOR,
      type: T.SENSOR.INTEGER,
      min: 0,
      max: 100000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/voc/.test(normalized)) {
    return {
      name: labelForCode(code, 'VOC'),
      category: C.VOC_SENSOR,
      type: T.VOC_SENSOR.DECIMAL,
      min: 0,
      max: 100000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/air_quality|airquality|aqi/.test(normalized)) {
    return {
      name: labelForCode(code, 'Calidad del aire'),
      category: C.AIRQUALITY_SENSOR,
      type: T.AIRQUALITY_SENSOR.AQI,
      min: 0,
      max: 500,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/cur_power|power$|active_power/.test(normalized) && isNumeric) {
    return {
      name: labelForCode(code, 'Potencia'),
      category: C.ENERGY_SENSOR,
      type: T.ENERGY_SENSOR.POWER,
      unit: U.WATT,
      min: 0,
      max: 100000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/cur_voltage|voltage/.test(normalized) && isNumeric) {
    return {
      name: labelForCode(code, 'Voltaje'),
      category: C.ENERGY_SENSOR,
      type: T.ENERGY_SENSOR.VOLTAGE,
      unit: U.VOLT,
      min: 0,
      max: 1000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (/cur_current|current/.test(normalized) && isNumeric) {
    return {
      name: labelForCode(code, 'Corriente'),
      category: C.ENERGY_SENSOR,
      type: T.ENERGY_SENSOR.CURRENT,
      unit: U.AMPERE,
      min: 0,
      max: 10000,
      transform: (raw) => numericValue(raw, range.scale),
    };
  }
  if (kind === 'alarm' && /alarm_state|alarm_switch|siren|arming|arm_state/.test(normalized)) {
    return {
      name: labelForCode(code, 'Estado de alarma'),
      category: C.SIREN,
      type: T.SIREN.BINARY,
      min: 0,
      max: 1,
      transform: isBoolean ? toBinary : (raw) => toBinary(raw) ?? numericValue(raw, range.scale),
    };
  }
  return undefined;
}

function numericValue(raw, scale = 0) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  return value / 10 ** scale;
}

function toBinary(raw) {
  if (raw === true || raw === 1 || raw === '1' || raw === 'true') return 1;
  if (raw === false || raw === 0 || raw === '0' || raw === 'false') return 0;
  if (typeof raw === 'string') {
    const value = raw.trim().toLowerCase();
    if (
      /^(normal|clear|closed|close|dry|no_alarm|no_smoke|off|none|safe|idle|standby)$/.test(value)
    )
      return 0;
    if (/(alarm|smoke|wet|leak|water|open|motion|detected|presence|trigger|gas|danger)/.test(value))
      return 1;
  }
  return undefined;
}

function createFeature(gladys, deviceId, definition) {
  const ids = gladys.externalIds(DEVICE_TYPE, deviceId);
  const featureExternalId = ids.feature(definition.code);
  const feature = {
    name: definition.name,
    external_id: featureExternalId,
    category: definition.category,
    type: definition.type,
    min: definition.min,
    max: definition.max,
    read_only: !definition.writeable,
    has_feedback: Boolean(definition.writeable),
    keep_history: Boolean(definition.keep_history),
  };
  if (definition.unit) feature.unit = definition.unit;
  return { feature, binding: { ...definition, external_id: featureExternalId } };
}

function createDevice(gladys, device, spec, override) {
  const deviceId = device.id;
  const ids = gladys.externalIds(DEVICE_TYPE, deviceId);
  const kind = inferKind(device, spec, override);
  if (kind === 'ignore') return null;

  const functions = Array.isArray(spec?.functions) ? spec.functions : [];
  const statusDefinitions = Array.isArray(spec?.status) ? spec.status : [];
  const liveStatuses = Array.isArray(device.status) ? device.status : [];
  const statusesByCode = new Map(statusDefinitions.map((item) => [item.code, item]));
  for (const live of liveStatuses) {
    if (!statusesByCode.has(live.code))
      statusesByCode.set(live.code, { code: live.code, type: typeof live.value, values: '{}' });
  }
  const statuses = [...statusesByCode.values()];
  const statusByCode = new Map(statuses.map((item) => [item.code, item]));
  const definitions = new Map();

  // A DP must be present in the device's declared function set before we expose it as writable.
  for (const fn of functions) {
    const code = String(fn.code || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(code)) continue;
    const type = String(fn.type || '').toLowerCase();
    if (isSwitchCode(code) && (type === 'boolean' || type === 'bool')) {
      const requestedRole = override?.controls?.[code];
      const useLight =
        requestedRole === 'light' ||
        (!requestedRole && kind === 'light') ||
        (!requestedRole && kind === 'fan' && /led|light|lamp/.test(code));
      const useAlarm = kind === 'alarm' && /alarm|siren/.test(code);
      const featureDef = {
        code,
        name:
          requestedRole === 'fan'
            ? 'Ventilador'
            : requestedRole === 'plug'
              ? 'Enchufe'
              : labelForCode(code),
        category: useLight ? C.LIGHT : useAlarm ? C.SIREN : C.SWITCH,
        type: useLight ? T.LIGHT.BINARY : useAlarm ? T.SIREN.BINARY : T.SWITCH.BINARY,
        min: 0,
        max: 1,
        writeable: true,
        keep_history: true,
        transform: toBinary,
        writeTransform: (value) => Number(value) === 1 || value === true,
      };
      definitions.set(code, featureDef);
      continue;
    }

    if (
      (kind === 'light' || override?.type === 'light') &&
      BRIGHTNESS_CODES.has(code) &&
      ['integer', 'value', 'number'].includes(type)
    ) {
      const range = numericRange(fn);
      definitions.set(code, {
        code,
        name: 'Brillo',
        category: C.LIGHT,
        type: T.LIGHT.BRIGHTNESS,
        min: 0,
        max: 100,
        writeable: true,
        keep_history: false,
        range,
        transform: (raw) => {
          const native = numericValue(raw, range.scale);
          if (native === undefined) return undefined;
          return Math.max(
            0,
            Math.min(
              100,
              ((native - range.min / 10 ** range.scale) /
                ((range.max - range.min) / 10 ** range.scale)) *
                100,
            ),
          );
        },
        writeTransform: (value) => {
          const percentage = Math.max(0, Math.min(100, Number(value)));
          const native = range.min + (range.max - range.min) * (percentage / 100);
          return Math.round(native);
        },
      });
      continue;
    }

    if (
      kind === 'fan' &&
      (FAN_SPEED_CODES.has(code) || NUMERIC_FAN_SPEED_CODES.has(code)) &&
      ['integer', 'value', 'number'].includes(type)
    ) {
      const range = numericRange(fn);
      const percent = FAN_SPEED_CODES.has(code);
      definitions.set(code, {
        code,
        name: 'Velocidad del ventilador',
        category: C.FAN,
        type: percent ? T.FAN.PERCENT : T.FAN.SPEED,
        min: percent ? 0 : range.min,
        max: percent ? 100 : range.max,
        writeable: true,
        keep_history: false,
        range,
        transform: (raw) => numericValue(raw, range.scale),
        writeTransform: (value) => {
          const numeric = Number(value);
          if (!Number.isFinite(numeric)) throw new Error('Fan speed must be numeric.');
          return Math.round(
            percent
              ? Math.max(0, Math.min(100, numeric))
              : Math.max(range.min, Math.min(range.max, numeric)),
          );
        },
      });
    }
  }

  // Add read-only sensor features that are not already represented by a control feature.
  for (const [code, statusDef] of statusByCode.entries()) {
    if (definitions.has(code)) continue;
    const definition = getSensorDefinition(code, statusDef, kind);
    if (definition)
      definitions.set(code, { code, ...definition, writeable: false, keep_history: true });
  }

  const features = [];
  const bindings = new Map();
  for (const definition of definitions.values()) {
    const { feature, binding } = createFeature(gladys, deviceId, definition);
    features.push(feature);
    bindings.set(feature.external_id, binding);
  }

  if (features.length === 0) {
    // Keep devices such as cameras and IR/RF hubs visible even when their
    // specialized cloud API is not yet implemented. This feature carries no
    // fabricated state and cannot issue a command.
    features.push({
      name: 'Funciones pendientes de mapear',
      external_id: ids.feature('unmapped'),
      category: C.UNKNOWN,
      type: T.UNKNOWN.UNKNOWN,
      min: 0,
      max: 1,
      read_only: true,
      has_feedback: false,
      keep_history: false,
    });
  }

  const friendlyName =
    override?.name || device.name || device.product_name || `Tuya ${deviceId.slice(0, 8)}`;
  const deviceRecord = {
    id: deviceId,
    name: friendlyName,
    product_name: device.product_name || '',
    category: spec?.category || device.category || '',
    kind,
    online: device.online,
    external_id: ids.device,
    features,
    bindings,
    lastStatus: new Map(liveStatuses.map((item) => [item.code, item.value])),
    discoveredAt: Date.now(),
  };
  deviceRegistry.set(ids.device, deviceRecord);

  return {
    name: friendlyName,
    external_id: ids.device,
    model: device.product_name || device.category || 'Tuya device',
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features,
    params: [
      { name: 'tuya_device_id', value: deviceId },
      { name: 'tuya_kind', value: kind },
      { name: 'tuya_category', value: deviceRecord.category },
    ],
  };
}

export async function discoverTuyaDevices(gladys, config, logger = undefined) {
  if (!config?.user_id) {
    deviceRegistry.clear();
    lastPolledAt.clear();
    return [];
  }

  const overrides = parseDeviceOverrides(config.device_overrides_json);
  const devices = await getUserDevices(config);
  const discovered = [];
  const seenIds = new Set();
  for (const device of devices) {
    if (!device.id || device.id === config.device_id || seenIds.has(device.id)) continue;
    seenIds.add(device.id);
    const override = overrides[device.id];
    if (override?.type === 'ignore') continue;

    let spec = { category: device.category || '', functions: [], status: device.status || [] };
    try {
      spec = await getDeviceSpecification(config, device.id);
      if (!Array.isArray(spec.status) || spec.status.length === 0)
        spec.status = device.status || [];
    } catch {
      logger?.warn?.(
        `Tuya specification unavailable for one device (${device.id.slice(0, 6)}…); read-only status fallback will be used.`,
      );
      // Do not log the full Tuya response. The user's lock key and credentials must remain private.
    }

    const discoveredDevice = createDevice(gladys, device, spec, override);
    if (discoveredDevice) discovered.push(discoveredDevice);
  }

  // Remove registry entries that were not present in the latest account listing.
  const currentExternalIds = new Set(discovered.map((device) => device.external_id));
  for (const externalId of deviceRegistry.keys()) {
    if (!currentExternalIds.has(externalId)) {
      deviceRegistry.delete(externalId);
      lastPolledAt.delete(externalId);
    }
  }
  return discovered;
}

export function isManagedTuyaDevice(device) {
  return Boolean(
    device && typeof device.external_id === 'string' && deviceRegistry.has(device.external_id),
  );
}

export async function pollTuyaDevice(gladys, device, config) {
  const managed = deviceRegistry.get(device?.external_id);
  if (!managed) return false;

  const now = Date.now();
  const intervalMs = Math.max(60, Number(config.poll_frequency) || 300) * 1000;
  const lastRead = lastPolledAt.get(device.external_id);
  if (lastRead !== undefined && now - lastRead < intervalMs - 1000) return true;

  const status = await getDeviceStatus(config, managed.id);
  const values = new Map(status.map((item) => [item.code, item.value]));
  const states = [];
  for (const binding of managed.bindings.values()) {
    if (!values.has(binding.code)) continue;
    const transformer = binding.transform || ((value) => value);
    const state = transformer(values.get(binding.code));
    if (state === undefined || (typeof state === 'number' && !Number.isFinite(state))) continue;
    states.push({ device_feature_external_id: binding.external_id, state });
    managed.lastStatus.set(binding.code, values.get(binding.code));
  }
  // Do not infer the physical device's online state from a successful cloud API response.
  managed.lastPolledAt = now;
  lastPolledAt.set(device.external_id, now);
  if (states.length > 0) await gladys.publishStates(states);
  return true;
}

export async function setTuyaDeviceValue(gladys, device, feature, value, config) {
  const managed = deviceRegistry.get(device?.external_id);
  if (!managed) return false;
  const binding = managed.bindings.get(feature?.external_id);
  if (!binding || !binding.writeable) {
    throw new Error('This Tuya feature is read-only or is not supported by the integration.');
  }
  let commandValue = value;
  if (typeof binding.writeTransform === 'function') commandValue = binding.writeTransform(value);
  await sendDeviceCommands(config, managed.id, [{ code: binding.code, value: commandValue }]);
  return true;
}

export function getTuyaDeviceSummaries() {
  return [...deviceRegistry.values()].map((device) => {
    const batteryBinding = [...device.bindings.values()].find(
      (binding) => binding.category === C.BATTERY,
    );
    const battery = batteryBinding
      ? numericValue(device.lastStatus.get(batteryBinding.code), 0)
      : undefined;
    return {
      id: device.id,
      name: device.name,
      kind: device.kind,
      online: device.online,
      battery: Number.isFinite(battery) ? battery : undefined,
      featureCount: device.features.length,
    };
  });
}

export function clearTuyaDeviceRegistry() {
  deviceRegistry.clear();
  lastPolledAt.clear();
}

export function mapTuyaDeviceKindForTest(device, spec, override = undefined) {
  return inferKind(device, spec, override);
}

export function mapTuyaSensorForTest(code, value, definition, kind = 'sensor') {
  const sensor = getSensorDefinition(code, definition, kind);
  if (!sensor) return undefined;
  return sensor.transform(value);
}
