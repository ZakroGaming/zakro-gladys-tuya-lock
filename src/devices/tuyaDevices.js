import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import {
  getCameraLiveStreamUrl,
  getDeviceSpecification,
  getDeviceStatus,
  getInfraredRemoteKeys,
  getInfraredRemotes,
  getUserDevices,
  sendDeviceCommands,
  sendInfraredKey,
} from '../tuyaCloud.js';
import { parseDeviceOverrides } from '../config.js';

const DEVICE_TYPE = 'tuya-cloud-device';
const MAX_IR_BUTTON_FEATURES_PER_HUB = 80;
const deviceRegistry = new Map();
const lastPolledAt = new Map();

const SWITCH_CODES = new Set([
  'switch',
  'fan_switch',
  'switch_led',
  'switch_spray',
  'sleep',
  'child_lock',
  'screen_switch',
  'display_switch',
  'led_switch',
  'purify_switch',
  'uv_switch',
  'switch_ion',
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

const CATEGORY_KINDS = new Map([
  // Tuya standard categories documented in Standard Instruction Set.
  ['sp', 'camera'],
  ['videolock', 'camera'],
  ['photolock', 'camera'],
  ['dj', 'light'],
  ['xdd', 'light'],
  ['fwd', 'light'],
  ['dc', 'light'],
  ['dd', 'light'],
  ['gyd', 'light'],
  ['tyndj', 'light'],
  ['tgq', 'light'],
  ['fsd', 'fan'], // ceiling fan with integrated lighting
  ['fs', 'fan'],
  ['jsq', 'humidifier'],
  ['cs', 'dehumidifier'],
  ['kj', 'air_purifier'],
  ['ds', 'television'],
  ['xfj', 'fan'],
  ['cz', 'plug'],
  ['pc', 'plug'],
  ['kg', 'switch'],
  ['tgkg', 'switch'],
  ['ckqdkg', 'switch'],
  ['clkg', 'switch'],
  ['dlq', 'switch'],
  ['cjkg', 'button'],
  ['sos', 'button'],
  ['ykq', 'ir_rf'],
  ['wnykq', 'ir_rf'],
  ['sj', 'leak'],
  ['mcs', 'contact'],
  ['pir', 'motion'],
  ['hps', 'motion'],
  ['zd', 'motion'],
  ['ywbj', 'smoke'],
  ['rqbj', 'alarm'],
  ['cobj', 'alarm'],
  ['sgbj', 'alarm'],
  ['mal', 'alarm'],
  ['dgnbj', 'alarm'],
  ['jwbj', 'alarm'],
  ['pm2.5', 'air_quality'],
  ['co2bj', 'air_quality'],
  ['voc', 'air_quality'],
  ['wsdcg', 'sensor'],
  ['ylcg', 'sensor'],
  ['ldcg', 'sensor'],
]);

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

function enumOptions(definition) {
  const values = parseValues(definition?.values);
  const range = Array.isArray(values.range)
    ? values.range
    : Array.isArray(values.enum)
      ? values.enum
      : [];
  return range
    .filter((value) => ['string', 'number', 'boolean'].includes(typeof value))
    .slice(0, 20)
    .map((value, index) => {
      const option = String(value);
      const knownLabels = {
        disarmed: 'Desarmada',
        arm: 'Armada',
        armed: 'Armada',
        home: 'En casa',
        away: 'Fuera',
        stay: 'En casa',
        normal: 'Normal',
        auto: 'Automático',
        automatic: 'Automático',
        sleep: 'Noche',
        night: 'Noche',
        cool: 'Frío',
        heat: 'Calor',
        dry: 'Deshumidificar',
        fan: 'Ventilador',
        humidify: 'Humidificar',
        low: 'Bajo',
        medium: 'Medio',
        high: 'Alto',
        mute: 'Silencio',
        on: 'Encendido',
        off: 'Apagado',
      };
      const label =
        knownLabels[option.toLowerCase()] ||
        option.replaceAll('_', ' ').replaceAll('-', ' ').slice(0, 40);
      return { value: option, label, sort_order: index + 1 };
    });
}

function scaledNumberTransform(value, range) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) throw new Error('El valor debe ser numérico.');
  const minimum = range.min / 10 ** range.scale;
  const maximum = range.max / 10 ** range.scale;
  if (numeric < minimum || numeric > maximum) {
    throw new Error(`El valor debe estar entre ${minimum} y ${maximum}.`);
  }
  return Math.round(numeric * 10 ** range.scale);
}

function inferKind(device, spec, override) {
  if (override?.type && override.type !== 'auto') return override.type;
  const category = String(spec?.category || device.category || '').toLowerCase();
  const words = `${device.name || ''} ${device.product_name || ''}`.toLowerCase();
  const codes = [...(spec?.functions || []), ...(spec?.status || device.status || [])].map((item) =>
    String(item.code || '').toLowerCase(),
  );

  // Category codes are more reliable than localized model names for many Tuya devices.
  const categoryKind = CATEGORY_KINDS.get(category);
  if (categoryKind) return categoryKind;

  if (
    /\b(display|text screen|led screen|pantalla de texto|pantalla letras|matriz led|led matrix)\b/.test(
      words,
    )
  )
    return 'display';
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
  if (
    category === 'jsq' ||
    /\b(humidifier|humidify|humidificador|humidificación|humidificacion)\b/.test(words)
  )
    return 'humidifier';
  if (
    category === 'cs' ||
    /\b(dehumidifier|dehumidify|deshumidificador|deshumidificadora|deshumidificación|deshumidificacion)\b/.test(
      words,
    )
  )
    return 'dehumidifier';
  if (category === 'kj' || /\b(air purifier|purificador de aire|purifier)\b/.test(words))
    return 'air_purifier';
  if (/\b(tv|television|televisor|televisión|television)\b/.test(words)) return 'television';
  if (
    /\b(speaker|altavoz|torre de sonido|torre altavoz|sound tower|stereo|estéreo|estereo)\b/.test(
      words,
    )
  )
    return 'speaker';
  if (
    /\b(display|text screen|led screen|pantalla de texto|pantalla letras|matriz led|led matrix)\b/.test(
      words,
    )
  )
    return 'display';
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
    fan_switch: 'Ventilador',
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
    arm: 'Armar alarma',
    switch_spray: 'Pulverización',
    sleep: 'Modo noche',
    child_lock: 'Bloqueo infantil',
    screen_switch: 'Pantalla',
    display_switch: 'Pantalla',
    led_switch: 'Iluminación',
    purify_switch: 'Purificación',
    arming: 'Armar alarma',
    arm_state: 'Estado de armado',
    armed: 'Estado de armado',
    disarm: 'Desarmar alarma',
    disarming: 'Desarmar alarma',
    arm_mode: 'Modo de alarma',
    alarm_mode: 'Modo de alarma',
    defense_mode: 'Modo de alarma',
    defence_mode: 'Modo de alarma',
    humidity_set: 'Humedad objetivo',
    target_humidity: 'Humedad objetivo',
    humidify_set: 'Humedad objetivo',
    dehumidify_set: 'Humedad objetivo',
    text: 'Texto de pantalla',
    screen_text: 'Texto de pantalla',
    display_text: 'Texto de pantalla',
    message: 'Mensaje',
    volume: 'Volumen',
    channel: 'Canal',
    volume_set: 'Volumen',
    channel_change: 'Cambio de canal',
    direction_control: 'Dirección',
    video_control: 'Control de vídeo',
    master_mode: 'Modo de alarma',
    master_state: 'Estado de la central',
    spray_mode: 'Modo de humidificación',
    dehumidify_set_enum: 'Humedad objetivo',
    purify_mode: 'Modo de purificación',
    fan_speed_enum: 'Velocidad',
    level: 'Nivel',
    back: 'Atrás',
    return: 'Atrás',
    enter: 'Aceptar',
    exit: 'Salir',
    mute: 'Silencio',
    tv_menu: 'Menú TV',
    channel_up: 'Canal +',
    channel_down: 'Canal −',
    channel_previous: 'Canal anterior',
    play: 'Reproducir',
    pause: 'Pausar',
    stop: 'Detener',
    previous: 'Anterior',
    next: 'Siguiente',
    rewind: 'Retroceder',
    fast_forward: 'Avanzar',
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

  if (/battery_low|low_battery|low_power|battery_alarm/.test(normalized)) {
    return {
      name: 'Aviso de batería baja',
      category: C.BATTERY_LOW,
      type: T.BATTERY_LOW.BINARY,
      min: 0,
      max: 1,
      transform: (raw) => {
        if (raw === true || raw === 1 || raw === '1') return 1;
        if (raw === false || raw === 0 || raw === '0') return 0;
        if (typeof raw === 'string') {
          const value = raw.trim().toLowerCase();
          if (/(low|weak|alarm|replace|critical)/.test(value)) return 1;
          if (/(normal|ok|good|full|clear|none)/.test(value)) return 0;
        }
        return undefined;
      },
    };
  }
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
  if (kind === 'alarm' && /^(master_state|alarm_state|alarm_status|sos_state)$/.test(normalized)) {
    return {
      name: 'Estado de la central',
      category: C.SIREN,
      type: T.SIREN.BINARY,
      min: 0,
      max: 1,
      transform: (raw) => {
        if (typeof raw === 'string') {
          const state = raw.trim().toLowerCase();
          if (/^(normal|disarmed|clear|off|idle|standby)$/.test(state)) return 0;
          if (/^(alarm|triggered|sos|warning)$/.test(state)) return 1;
          if (/^(arm|armed|home|away|work|play)$/.test(state)) return 0;
        }
        return toBinary(raw);
      },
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

function createFeature(gladys, deviceId, definition, kind) {
  const ids = gladys.externalIds(DEVICE_TYPE, deviceId);
  const featureExternalId = ids.feature(definition.code);
  const feature = {
    name: definition.name,
    external_id: featureExternalId,
    category: definition.category,
    type: definition.type,
    min: definition.min,
    max: definition.max,
    read_only: !definition.writeable || kind === 'alarm',
    has_feedback:
      Boolean(definition.writeable) && kind !== 'alarm' && definition.controlType !== 'ir_key',
    keep_history: Boolean(definition.keep_history),
  };
  if (definition.unit) feature.unit = definition.unit;
  if (Array.isArray(definition.supported_options))
    feature.supported_options = definition.supported_options;
  return { feature, binding: { ...definition, external_id: featureExternalId } };
}

async function createDevice(gladys, device, spec, override, config, logger) {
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
    const isBoolean = type === 'boolean' || type === 'bool';
    const isNumeric = ['integer', 'value', 'number'].includes(type);
    const isAlarmArmCode =
      kind === 'alarm' &&
      /^(arm|arm_switch|armed_switch|arm_enable|home_arm|away_arm|stay_arm)$/.test(code);
    const isAlarmDisarmCode =
      kind === 'alarm' && /^(disarm|disarm_switch|disarm_enable)$/.test(code);

    // Alarm panels need explicit arm/disarm controls. Only map DPs declared as writable
    // functions by Tuya; never synthesize commands that the device does not expose.
    if (isBoolean && (isAlarmArmCode || isAlarmDisarmCode)) {
      const purpose = isAlarmDisarmCode ? 'alarm_disarm' : 'alarm_arm';
      definitions.set(code, {
        code,
        name:
          purpose === 'alarm_disarm'
            ? 'Desarmar alarma'
            : purpose === 'alarm_arm'
              ? 'Armar alarma'
              : 'Armar / desarmar',
        category: C.SWITCH,
        type: T.SWITCH.BINARY,
        min: 0,
        max: 1,
        writeable: true,
        keep_history: true,
        transform: toBinary,
        writeTransform: (value) => Number(value) === 1 || value === true,
        purpose,
        controlType: 'binary',
      });
      continue;
    }

    // Enum modes stay selectors populated from the real DP options supplied by Tuya.
    if (
      type === 'enum' &&
      ((kind === 'alarm' &&
        /^(master_mode|arm_mode|alarm_mode|arming_mode|defense_mode|defence_mode|mode)$/.test(
          code,
        )) ||
        ([
          'humidifier',
          'dehumidifier',
          'air_purifier',
          'fan',
          'speaker',
          'television',
          'display',
        ].includes(kind) &&
          /^(mode|work_mode|fan_mode|wind_mode|spray_mode|level|humidify_mode|dehumidify_mode|air_mode|led_mode|screen_mode|display_mode|purify_mode|dehumidify_set_enum|countdown_set|source|input|input_source|channel_change|direction_control|video_control|fan_speed_enum|speed_enum)$/.test(
            code,
          )))
    ) {
      const options = enumOptions(fn);
      if (options.length > 0) {
        definitions.set(code, {
          code,
          name:
            kind === 'alarm'
              ? 'Modo de alarma'
              : /^(source|input_source)$/.test(code)
                ? 'Fuente de entrada'
                : 'Modo de funcionamiento',
          category: C.TEXT,
          type: T.TEXT.SELECT,
          min: 0,
          max: options.length - 1,
          writeable: true,
          keep_history: false,
          transform: (raw) => String(raw),
          writeTransform: (value) => {
            const selected = String(value);
            if (!options.some((option) => option.value === selected))
              throw new Error('El modo elegido no está entre las opciones reales de Tuya.');
            return selected;
          },
          supported_options: options,
          purpose: kind === 'alarm' ? 'alarm_mode' : 'mode',
          controlType: 'select',
        });
        continue;
      }
    }

    // Appliance-specific binary functions are only exposed when the Tuya specification declares them writable.
    if (
      ['humidifier', 'dehumidifier', 'air_purifier', 'display'].includes(kind) &&
      isBoolean &&
      /^(switch_spray|sleep|child_lock|screen_switch|display_switch|led_switch|purify_switch|uv_switch|switch_ion|ionizer_switch)$/.test(
        code,
      )
    ) {
      definitions.set(code, {
        code,
        name: labelForCode(code, 'Control del dispositivo'),
        category: C.SWITCH,
        type: T.SWITCH.BINARY,
        min: 0,
        max: 1,
        writeable: true,
        keep_history: true,
        transform: toBinary,
        writeTransform: (value) => Number(value) === 1 || value === true,
        purpose: 'appliance_switch',
        controlType: 'binary',
      });
      continue;
    }

    if (kind === 'speaker' && isBoolean) {
      const speakerKeys = {
        play: T.MUSIC.PLAY,
        pause: T.MUSIC.PAUSE,
        next: T.MUSIC.NEXT,
        previous: T.MUSIC.PREVIOUS,
        mute: T.MUSIC.MUTE,
      };
      if (speakerKeys[code]) {
        definitions.set(code, {
          code,
          name: labelForCode(code, 'Control de altavoz'),
          category: C.MUSIC,
          type: speakerKeys[code],
          min: 0,
          max: 1,
          writeable: true,
          keep_history: false,
          transform: toBinary,
          writeTransform: (value) => Number(value) === 1 || value === true,
          purpose: 'speaker_key',
          controlType: 'binary',
        });
        continue;
      }
    }

    // Map direct Tuya television key DPs to Gladys' native TV controls.
    if (kind === 'television' && isBoolean) {
      const televisionKeys = {
        back: T.TELEVISION.RETURN,
        return: T.TELEVISION.RETURN,
        enter: T.TELEVISION.ENTER,
        exit: T.TELEVISION.EXIT,
        mute: T.TELEVISION.VOLUME_MUTE,
        tv_menu: T.TELEVISION.MENU,
        volume_mute: T.TELEVISION.VOLUME_MUTE,
        channel_up: T.TELEVISION.CHANNEL_UP,
        channel_down: T.TELEVISION.CHANNEL_DOWN,
        channel_previous: T.TELEVISION.CHANNEL_PREVIOUS,
        play: T.TELEVISION.PLAY,
        pause: T.TELEVISION.PAUSE,
        stop: T.TELEVISION.STOP,
        previous: T.TELEVISION.PREVIOUS,
        next: T.TELEVISION.NEXT,
        rewind: T.TELEVISION.REWIND,
        fast_forward: T.TELEVISION.FORWARD,
      };
      if (televisionKeys[code]) {
        definitions.set(code, {
          code,
          name: labelForCode(code, 'Control de televisión'),
          category: C.TELEVISION,
          type: televisionKeys[code],
          min: 0,
          max: 1,
          writeable: true,
          keep_history: false,
          transform: toBinary,
          writeTransform: (value) => Number(value) === 1 || value === true,
          purpose: 'television_key',
        });
        continue;
      }
    }

    // Text panels expose a real string DP. The dashboard can send text only when
    // Tuya declares a writable string function for the discovered device.
    if (
      kind === 'display' &&
      type === 'string' &&
      /^(text|screen_text|display_text|text_content|message|content|led_text|scroll_text|words)$/.test(
        code,
      )
    ) {
      definitions.set(code, {
        code,
        name: labelForCode(code, 'Texto de pantalla'),
        category: C.TEXT,
        type: T.TEXT.TEXT,
        min: 0,
        max: 200,
        writeable: true,
        keep_history: false,
        transform: (raw) => String(raw ?? '').slice(0, 200),
        writeTransform: (value) => {
          const text = String(value ?? '');
          if (text.length > 200) throw new Error('El texto admite un máximo de 200 caracteres.');
          return text;
        },
        purpose: 'display_text',
        controlType: 'text',
      });
      continue;
    }

    // Humidifiers and dehumidifiers often expose a writable humidity target in addition
    // to the current humidity sensor. Scale and bounds always come from the Tuya DP spec.
    if (
      ['humidifier', 'dehumidifier', 'air_purifier'].includes(kind) &&
      /^(humidity_set|humidity_set_value|target_humidity|humidity_target|set_humidity|humidify_set|humidify_set_value|dehumidify_set|dehumidify_set_value|upper_humidity|lower_humidity)$/.test(
        code,
      ) &&
      isNumeric
    ) {
      const range = numericRange(fn);
      const min = range.min / 10 ** range.scale;
      const max = range.max / 10 ** range.scale;
      definitions.set(code, {
        code,
        name: 'Humedad objetivo',
        category: C.HUMIDITY_SENSOR,
        type: T.SENSOR.DECIMAL,
        unit: U.PERCENT,
        min,
        max,
        writeable: true,
        keep_history: false,
        transform: (raw) => numericValue(raw, range.scale),
        writeTransform: (value) => scaledNumberTransform(value, range),
        purpose: 'humidity_target',
        controlType: 'number',
      });
      continue;
    }

    // Native Tuya televisions expose writable numeric volume and channel functions.
    if (kind === 'television' && /^(volume_set|volume|vol)$/.test(code) && isNumeric) {
      const range = numericRange(fn);
      const min = range.min / 10 ** range.scale;
      const max = range.max / 10 ** range.scale;
      definitions.set(code, {
        code,
        name: 'Volumen del televisor',
        category: C.TELEVISION,
        type: T.TELEVISION.VOLUME,
        min,
        max,
        writeable: true,
        keep_history: false,
        transform: (raw) => numericValue(raw, range.scale),
        writeTransform: (value) => scaledNumberTransform(value, range),
        purpose: 'television_volume',
        controlType: 'number',
      });
      continue;
    }
    if (kind === 'television' && /^channel$/.test(code) && isNumeric) {
      const range = numericRange(fn);
      const min = range.min / 10 ** range.scale;
      const max = range.max / 10 ** range.scale;
      definitions.set(code, {
        code,
        name: 'Canal del televisor',
        category: C.TELEVISION,
        type: T.TELEVISION.CHANNEL,
        min,
        max,
        writeable: true,
        keep_history: false,
        transform: (raw) => numericValue(raw, range.scale),
        writeTransform: (value) => scaledNumberTransform(value, range),
        purpose: 'television_channel',
        controlType: 'number',
      });
      continue;
    }

    // Directly integrated speakers gain a proper volume slider when their writable DP exists.
    if (kind === 'speaker' && /^(volume|vol|volume_value|volume_set)$/.test(code) && isNumeric) {
      const range = numericRange(fn);
      const min = range.min / 10 ** range.scale;
      const max = range.max / 10 ** range.scale;
      definitions.set(code, {
        code,
        name: 'Volumen',
        category: C.MUSIC,
        type: T.MUSIC.VOLUME,
        min,
        max,
        writeable: true,
        keep_history: false,
        transform: (raw) => numericValue(raw, range.scale),
        writeTransform: (value) => scaledNumberTransform(value, range),
        purpose: 'volume',
        controlType: 'number',
      });
      continue;
    }

    if (isSwitchCode(code) && isBoolean) {
      const requestedRole = override?.controls?.[code];
      const useLight =
        requestedRole === 'light' ||
        (!requestedRole && kind === 'light') ||
        (!requestedRole && kind === 'fan' && /led|light|lamp/.test(code));
      const useAlarm = kind === 'alarm' && /(siren|sounder)/.test(code);
      const featureDef = {
        code,
        name:
          requestedRole === 'fan'
            ? 'Ventilador'
            : requestedRole === 'plug'
              ? 'Enchufe'
              : labelForCode(code),
        category: useLight
          ? C.LIGHT
          : useAlarm
            ? C.SIREN
            : kind === 'television' && /^(switch|power)$/.test(code)
              ? C.TELEVISION
              : C.SWITCH,
        type: useLight
          ? T.LIGHT.BINARY
          : useAlarm
            ? T.SIREN.BINARY
            : kind === 'television' && /^(switch|power)$/.test(code)
              ? T.TELEVISION.BINARY
              : T.SWITCH.BINARY,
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
      (kind === 'light' || kind === 'fan' || override?.type === 'light') &&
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
      ['fan', 'humidifier', 'dehumidifier', 'air_purifier'].includes(kind) &&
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

  // Map only remote buttons returned by Tuya into native Gladys push-button features.
  // The key list is read again before every transmission, so we never invent IR commands.
  if (kind === 'ir_rf' && config?.user_id) {
    let remotes = [];
    try {
      remotes = await getInfraredRemotes(config, deviceId);
    } catch (error) {
      logger?.warn?.(
        'Unable to prepare IR controls for hub ' +
          deviceId.slice(0, 6) +
          ': ' +
          String(error?.message || error).slice(0, 180),
      );
    }

    let mappedIrButtons = 0;
    for (const remote of remotes.slice(0, 8)) {
      if (mappedIrButtons >= MAX_IR_BUTTON_FEATURES_PER_HUB) break;
      let keys;
      try {
        keys = await getInfraredRemoteKeys(config, deviceId, remote.remote_id);
      } catch (error) {
        logger?.warn?.(
          'Unable to read IR keys for hub ' +
            deviceId.slice(0, 6) +
            ': ' +
            String(error?.message || error).slice(0, 180),
        );
        continue;
      }

      for (const key of keys) {
        if (mappedIrButtons >= MAX_IR_BUTTON_FEATURES_PER_HUB) break;
        if (key.key_id === '' && !key.key) continue;

        const hashInput =
          String(remote.remote_id) + '|' + String(key.key_id) + '|' + String(key.key);
        const code = 'ir_' + createHash('sha256').update(hashInput).digest('hex').slice(0, 32);
        const keyLabel = String(key.key_name || key.key || 'Botón IR').slice(0, 36);
        const remoteLabel = String(remote.remote_name || 'Mando IR').slice(0, 28);
        const command = {
          infraredId: deviceId,
          remoteId: remote.remote_id,
          categoryId: remote.category_id,
          keyId: key.key_id,
          key: key.key,
        };
        definitions.set(code, {
          code,
          name: (remoteLabel + ' · ' + keyLabel).slice(0, 60),
          category: C.BUTTON,
          type: T.BUTTON.PUSH,
          min: 0,
          max: 1,
          writeable: true,
          keep_history: false,
          controlType: 'ir_key',
          irCommand: command,
        });
        mappedIrButtons += 1;
      }
    }
    if (mappedIrButtons > 0) {
      logger?.info?.(
        'Mapped ' + mappedIrButtons + ' native IR button(s) for hub ' + deviceId.slice(0, 6) + '.',
      );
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
    const { feature, binding } = createFeature(gladys, deviceId, definition, kind);
    features.push(feature);
    bindings.set(feature.external_id, binding);
  }

  // Register cameras as actual Gladys camera devices, not generic unknown devices.
  // Gladys' native camera widget uses this image feature and publishCameraImage/onGetImage.
  if (kind === 'camera') {
    features.push({
      name: 'Imagen',
      external_id: ids.feature('image'),
      category: C.CAMERA,
      type: T.CAMERA.IMAGE,
      min: 0,
      max: 0,
      read_only: true,
      has_feedback: false,
      keep_history: false,
    });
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

    const discoveredDevice = await createDevice(gladys, device, spec, override, config, logger);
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
    states.push({
      device_feature_external_id: binding.external_id,
      state: binding.category === C.TEXT ? { text: String(state) } : state,
    });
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
  if (managed.kind === 'alarm') {
    throw new Error('Usa el widget Alarma de casa para enviar órdenes protegidas por PIN.');
  }
  if (binding.controlType === 'ir_key' && binding.irCommand) {
    if (!(value === 1 || value === '1' || value === true)) {
      throw new Error('El botón IR solo admite una pulsación.');
    }
    await sendInfraredKey(config, binding.irCommand);
    return true;
  }
  let commandValue = value;
  if (typeof binding.writeTransform === 'function') commandValue = binding.writeTransform(value);
  await sendDeviceCommands(config, managed.id, [{ code: binding.code, value: commandValue }]);
  return true;
}

function unitLabel(binding) {
  if (binding.category === C.BATTERY) return '%';
  if (binding.category === C.TEMPERATURE_SENSOR) return '°C';
  if (binding.category === C.HUMIDITY_SENSOR) return '%';
  if (binding.category === C.CO2_SENSOR) return 'ppm';
  if (binding.category === C.PM25_SENSOR || binding.category === C.PM10_SENSOR) return 'µg/m³';
  if (binding.category === C.ENERGY_SENSOR && binding.type === T.ENERGY_SENSOR.POWER) return 'W';
  if (binding.category === C.ENERGY_SENSOR && binding.type === T.ENERGY_SENSOR.VOLTAGE) return 'V';
  if (binding.category === C.ENERGY_SENSOR && binding.type === T.ENERGY_SENSOR.CURRENT) return 'A';
  if (binding.category === C.LIGHT && binding.type === T.LIGHT.BRIGHTNESS) return '%';
  if (binding.category === C.FAN && binding.type === T.FAN.PERCENT) return '%';
  if (binding.category === C.MUSIC && binding.type === T.MUSIC.VOLUME) return '%';
  return '';
}

function displayReading(binding, value) {
  if (binding.category === C.BATTERY_LOW) return value ? 'Batería baja' : 'Batería correcta';
  if (binding.category === C.SMOKE_SENSOR) return value ? 'Alarma detectada' : 'Normal';
  if (binding.category === C.LEAK_SENSOR) return value ? 'Fuga detectada' : 'Sin fuga';
  if (binding.category === C.MOTION_SENSOR) return value ? 'Movimiento' : 'Sin movimiento';
  if (binding.category === C.OPENING_SENSOR) return value ? 'Abierto' : 'Cerrado';
  if (binding.category === C.SIREN) return value ? 'Alarma activa' : 'Alarma inactiva';
  if (binding.category === C.LIGHT && binding.type === T.LIGHT.BINARY)
    return value ? 'Encendida' : 'Apagada';
  if (binding.category === C.SWITCH && binding.type === T.SWITCH.BINARY)
    return value ? 'Encendido' : 'Apagado';
  if (binding.category === C.BATTERY) return `${value}%`;
  const unit = unitLabel(binding);
  if (typeof value === 'number') {
    const digits = Number.isInteger(value) ? 0 : 1;
    return `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}`;
  }
  if (typeof value === 'boolean') return value ? 'Activo' : 'Inactivo';
  if (value === undefined || value === null || typeof value === 'object') return '';
  return String(value).slice(0, 40);
}

function isBinaryBinding(binding) {
  return (
    (binding.category === C.LIGHT && binding.type === T.LIGHT.BINARY) ||
    (binding.category === C.SWITCH && binding.type === T.SWITCH.BINARY) ||
    (binding.category === C.SIREN && binding.type === T.SIREN.BINARY) ||
    (binding.category === C.TELEVISION &&
      ![T.TELEVISION.VOLUME, T.TELEVISION.CHANNEL].includes(binding.type)) ||
    (binding.category === C.MUSIC &&
      [T.MUSIC.PLAY, T.MUSIC.PAUSE, T.MUSIC.NEXT, T.MUSIC.PREVIOUS, T.MUSIC.MUTE].includes(
        binding.type,
      ))
  );
}

function isBrightnessBinding(binding) {
  return binding.category === C.LIGHT && binding.type === T.LIGHT.BRIGHTNESS;
}

function isFanSpeedBinding(binding) {
  return (
    binding.category === C.FAN && (binding.type === T.FAN.PERCENT || binding.type === T.FAN.SPEED)
  );
}

export function getTuyaDeviceSummaries() {
  return [...deviceRegistry.values()].map((device) => {
    const readings = [];
    const controls = [];
    let battery;
    for (const binding of device.bindings.values()) {
      if (device.lastStatus.has(binding.code)) {
        const raw = device.lastStatus.get(binding.code);
        const transformed = typeof binding.transform === 'function' ? binding.transform(raw) : raw;
        if (
          transformed !== undefined &&
          !(typeof transformed === 'number' && !Number.isFinite(transformed))
        ) {
          const display = displayReading(binding, transformed);
          if (display)
            readings.push({
              code: binding.code,
              label: binding.name || labelForCode(binding.code),
              value: display,
              numericValue: typeof transformed === 'number' ? transformed : undefined,
              category: binding.category,
              type: binding.type,
            });
          if (binding.category === C.BATTERY && typeof transformed === 'number')
            battery = transformed;
        }
      }
      if (binding.writeable) {
        controls.push({
          code: binding.code,
          name: binding.name || labelForCode(binding.code),
          category: binding.category,
          type: binding.type,
          min: binding.min,
          max: binding.max,
          isBinary: isBinaryBinding(binding),
          isBrightness: isBrightnessBinding(binding),
          isFanSpeed: isFanSpeedBinding(binding),
          isSelect: binding.controlType === 'select',
          isText: binding.controlType === 'text',
          isNumeric: binding.controlType === 'number',
          controlType:
            binding.controlType ||
            (isBinaryBinding(binding)
              ? 'binary'
              : isBrightnessBinding(binding)
                ? 'brightness'
                : isFanSpeedBinding(binding)
                  ? 'fan_speed'
                  : undefined),
          purpose: binding.purpose || '',
          supported_options: Array.isArray(binding.supported_options)
            ? binding.supported_options
            : [],
        });
      }
    }
    return {
      id: device.id,
      name: device.name,
      productName: device.product_name,
      kind: device.kind,
      category: device.category,
      online: typeof device.online === 'boolean' ? device.online : undefined,
      battery,
      readings: readings.slice(0, 12),
      controls,
      featureCount: device.features.length,
    };
  });
}

/**
 * Run a control selected from a discovered widget target.
 * Commands are accepted only for a currently discovered, declared writable DP.
 */
export async function executeTuyaDeviceCommand(
  config,
  { deviceId, code, value, controlType, allowedKinds },
) {
  if (typeof deviceId !== 'string' || typeof code !== 'string') {
    throw new Error('Selecciona un dispositivo y un control válidos.');
  }
  const managed = [...deviceRegistry.values()].find((entry) => entry.id === deviceId);
  if (!managed) throw new Error('El dispositivo ya no aparece en el último descubrimiento Tuya.');
  if (Array.isArray(allowedKinds) && !allowedKinds.includes(managed.kind)) {
    throw new Error(
      'El dispositivo no pertenece a esta tarjeta. Vuelve a descubrir los dispositivos.',
    );
  }
  const binding = [...managed.bindings.values()].find((entry) => entry.code === code);
  if (!binding || !binding.writeable)
    throw new Error('Este código no es una función de control válida del dispositivo.');

  let normalized;
  if (controlType === 'binary') {
    if (!isBinaryBinding(binding))
      throw new Error('El control seleccionado no es un interruptor binario.');
    if (![0, 1, '0', '1', false, true, 'on', 'off'].includes(value)) {
      throw new Error('El estado debe ser encendido o apagado.');
    }
    normalized = value === 1 || value === '1' || value === true || value === 'on' ? 1 : 0;
  } else if (controlType === 'brightness') {
    if (!isBrightnessBinding(binding))
      throw new Error('El control seleccionado no es un regulador de brillo.');
    normalized = Number(value);
    if (!Number.isFinite(normalized) || normalized < 0 || normalized > 100) {
      throw new Error('El brillo debe estar entre 0 y 100 %.');
    }
  } else if (controlType === 'fan_speed') {
    if (!isFanSpeedBinding(binding))
      throw new Error('El control seleccionado no es una velocidad de ventilador.');
    normalized = Number(value);
    if (!Number.isFinite(normalized) || normalized < 0 || normalized > 100) {
      throw new Error('La velocidad debe estar entre 0 y 100 o dentro del rango del equipo.');
    }
  } else if (controlType === 'select') {
    if (binding.controlType !== 'select' || !Array.isArray(binding.supported_options)) {
      throw new Error('El control no es un selector de modo válido.');
    }
    normalized = String(value);
    if (!binding.supported_options.some((option) => option.value === normalized)) {
      throw new Error('La opción seleccionada no está disponible para este dispositivo.');
    }
  } else if (controlType === 'text') {
    if (binding.controlType !== 'text' || typeof value !== 'string' || value.length > 200) {
      throw new Error(
        'El texto debe tener entre 0 y 200 caracteres y corresponder a una pantalla compatible.',
      );
    }
    normalized = value;
  } else if (controlType === 'number') {
    if (binding.controlType !== 'number' || !Number.isFinite(Number(value))) {
      throw new Error(
        'El valor numérico no corresponde a una función editable de este dispositivo.',
      );
    }
    normalized = Number(value);
    if (normalized < Number(binding.min) || normalized > Number(binding.max)) {
      throw new Error(`El valor debe estar entre ${binding.min} y ${binding.max}.`);
    }
  } else {
    throw new Error('Tipo de control no permitido.');
  }

  const commandValue =
    typeof binding.writeTransform === 'function' ? binding.writeTransform(normalized) : normalized;
  await sendDeviceCommands(config, managed.id, [{ code: binding.code, value: commandValue }]);
  return true;
}

export function clearTuyaDeviceRegistry() {
  deviceRegistry.clear();
  lastPolledAt.clear();
}

export function getTuyaCameraDevices() {
  return [...deviceRegistry.values()]
    .filter((device) => device.kind === 'camera')
    .map((device) => ({
      id: device.id,
      name: device.name,
      external_id: device.external_id,
      online: device.online,
    }));
}

function tuyaCameraImageToken(deviceId) {
  return createHash('sha256').update(String(deviceId)).digest('hex').slice(0, 12);
}

export function createTuyaCameraWidgetImageKey(deviceId, now = Date.now()) {
  return `tuya-cam-${tuyaCameraImageToken(deviceId)}-${Math.floor(now / 30000)}`;
}

export function getTuyaCameraForWidgetImageKey(imageKey) {
  const match = /^tuya-cam-([a-f0-9]{12})-(\d+)$/.exec(String(imageKey || ''));
  if (!match) return undefined;
  return [...deviceRegistry.values()]
    .filter((device) => device.kind === 'camera')
    .find((device) => tuyaCameraImageToken(device.id) === match[1]);
}

const MAX_GLADYS_CAMERA_IMAGE_BYTES = 150 * 1024;

function runFfmpeg(args, timeoutMs, inputBuffer = undefined) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    let outputSize = 0;
    let settled = false;
    let timer;

    const finish = (error, buffer = undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        child.kill('SIGKILL');
        reject(error);
      } else {
        resolve(buffer);
      }
    };

    timer = setTimeout(
      () => finish(new Error('La cámara no ha entregado una imagen dentro del tiempo permitido.')),
      timeoutMs,
    );
    child.once('error', (error) => {
      finish(
        error?.code === 'ENOENT'
          ? new Error('No se encuentra ffmpeg en la imagen Docker de la integración.')
          : new Error('No se pudo iniciar ffmpeg para capturar la cámara.'),
      );
    });
    child.stdout.on('data', (chunk) => {
      if (settled) return;
      outputSize += chunk.length;
      if (outputSize > 1024 * 1024) {
        finish(new Error('La imagen temporal de la cámara supera el límite de seguridad.'));
        return;
      }
      chunks.push(chunk);
    });
    child.once('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error('ffmpeg no pudo leer el flujo de vídeo de la cámara.'));
        return;
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
        finish(new Error('El flujo de vídeo no ha producido una imagen JPEG válida.'));
        return;
      }
      finish(undefined, buffer);
    });
    child.stdin.on('error', () => {});
    if (inputBuffer) child.stdin.end(inputBuffer);
    else child.stdin.end();
  });
}

/** Capture a real frame from a Tuya HLS stream and return Gladys' camera image format. */
async function captureJpegFromStream(streamUrl, protocol) {
  let jpeg = await runFfmpeg(
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-rw_timeout',
      '7000000',
      ...(protocol === 'rtsp' ? ['-rtsp_transport', 'tcp'] : []),
      '-i',
      streamUrl,
      '-frames:v',
      '1',
      '-an',
      '-sn',
      '-vf',
      'scale=min(iw\\,480):-2',
      '-q:v',
      '16',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      'pipe:1',
    ],
    9500,
  );

  if (jpeg.length > MAX_GLADYS_CAMERA_IMAGE_BYTES) {
    jpeg = await runFfmpeg(
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-frames:v',
        '1',
        '-vf',
        'scale=min(iw\\,320):-2',
        '-q:v',
        '22',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        'pipe:1',
      ],
      2500,
      jpeg,
    );
  }
  if (jpeg.length > MAX_GLADYS_CAMERA_IMAGE_BYTES) {
    throw new Error('La imagen de la cámara supera el máximo de 150 KB admitido por Gladys.');
  }
  return jpeg;
}

/** Capture a fresh JPEG, preferring HLS and falling back to RTSP when supported by Tuya. */
export async function captureTuyaCameraImage(config, device) {
  const managed = deviceRegistry.get(device?.external_id);
  if (!managed || managed.kind !== 'camera') {
    throw new Error('La cámara no está en el último descubrimiento de dispositivos Tuya.');
  }

  const errors = [];
  for (const protocol of ['hls', 'rtsp']) {
    try {
      const streamUrl = await getCameraLiveStreamUrl(config, managed.id, protocol);
      const jpeg = await captureJpegFromStream(streamUrl, protocol);
      return 'image/jpg;base64,' + jpeg.toString('base64');
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(protocol.toUpperCase() + ': ' + detail.slice(0, 180));
    }
  }

  throw new Error(
    'No se pudo obtener una captura de la cámara. ' + errors.join(' | ').slice(0, 380),
  );
}

export function mapTuyaDeviceKindForTest(device, spec, override = undefined) {
  return inferKind(device, spec, override);
}

export function mapTuyaSensorForTest(code, value, definition, kind = 'sensor') {
  const sensor = getSensorDefinition(code, definition, kind);
  if (!sensor) return undefined;
  return sensor.transform(value);
}
