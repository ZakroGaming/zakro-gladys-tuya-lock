import { timingSafeEqual } from 'node:crypto';
import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { clearTuyaCredentialsFromError, hasTuyaCredentials, hasTuyaAccount } from './config.js';
import { getLatestTuyaLockStatus } from './devices/tuyaLock.js';
import {
  createTuyaCameraWidgetImageKey,
  executeTuyaDeviceCommand,
  getTuyaDeviceSummaries,
} from './devices/tuyaDevices.js';
import {
  getInfraredRemoteKeys,
  getInfraredRemotes,
  sendInfraredKey,
  unlockTuyaLock,
} from './tuyaCloud.js';

const logger = createLogger({ name: 'zakro-tuya-widgets' });
const DEVICE_TYPE = 'tuya-bluetooth-lock';
const LOCALIZED = (text) => ({ en: text, es: text, fr: text });
const LOCK_WIDGET = 'tuya_lock_card';
const OVERVIEW_WIDGET = 'tuya_devices_overview';
const UNLOCK_ACTION = 'unlock_tuya_lock';

function isSnapshotFresh(snapshot, config) {
  if (!snapshot || !Number.isFinite(snapshot.receivedAt)) return false;
  const intervalMs = Math.max(60, Number(config.poll_frequency) || 300) * 1000;
  return Date.now() - snapshot.receivedAt <= Math.max(intervalMs * 2, 10 * 60 * 1000);
}

function typeLabel(kind) {
  const labels = {
    light: 'Luz',
    plug: 'Enchufe',
    switch: 'Interruptor',
    fan: 'Ventilador',
    smoke: 'Detector de humo',
    alarm: 'Alarma',
    air_quality: 'Calidad del aire',
    leak: 'Detector de agua',
    motion: 'Movimiento',
    contact: 'Puerta o ventana',
    sensor: 'Sensor',
    camera: 'Cámara',
    ir_rf: 'Hub de mandos IR/RF',
    button: 'Pulsador',
    humidifier: 'Humidificador',
    dehumidifier: 'Deshumidificador',
    air_purifier: 'Purificador de aire',
    television: 'Televisión',
    speaker: 'Altavoz',
    display: 'Pantalla de texto',
  };
  return labels[kind] || 'Dispositivo Tuya';
}

function connectionBadge(device) {
  if (device.online === true) return { text: 'En línea', color: WIDGET_COLORS.SUCCESS };
  if (device.online === false) return { text: 'Sin conexión', color: WIDGET_COLORS.DANGER };
  return { text: 'Detectado', color: WIDGET_COLORS.NEUTRAL };
}

function readingsDescription(device) {
  const readings = (device.readings || [])
    .slice(0, 5)
    .map((reading) => `${reading.label}: ${reading.value}`);
  if (device.battery !== undefined && !readings.some((text) => /batería/i.test(text))) {
    readings.unshift(`Batería: ${device.battery}%`);
  }
  return readings.join(' · ') || `${device.featureCount || 0} funciones detectadas`;
}

function deviceCard(device, extra = {}) {
  const glyphs = {
    light: '💡',
    plug: '🔌',
    switch: '🎚️',
    fan: '🌀',
    humidifier: '💧',
    dehumidifier: '🌫️',
    air_purifier: '🍃',
    television: '📺',
    speaker: '🔊',
    display: '🖥️',
    alarm: '🛡️',
    smoke: '🔥',
    leak: '💧',
    motion: '👁️',
    contact: '🚪',
    camera: '📷',
    ir_rf: '📡',
    button: '🔘',
    sensor: '📟',
  };
  const item = {
    title: String(device.name || 'Dispositivo Tuya').slice(0, 60),
    subtitle: (String(glyphs[device.kind] || '🏠') + ' ' + typeLabel(device.kind)).slice(0, 60),
    badge: extra.badge || connectionBadge(device),
    description: String(extra.description || readingsDescription(device)).slice(0, 300),
  };
  if (Array.isArray(extra.links) && extra.links.length) item.links = extra.links.slice(0, 3);
  if (typeof extra.image === 'string') item.image = extra.image;
  return item;
}

function emptyWidget(title, message) {
  return {
    ttl_seconds: 30,
    components: [
      { type: 'text', variant: 'heading', text: title },
      { type: 'text', variant: 'body', text: message },
    ],
  };
}

function controlsFor(devices, { kinds, predicate, limit = 50 }) {
  const options = [];
  for (const device of devices) {
    if (!kinds.includes(device.kind)) continue;
    for (const control of device.controls || []) {
      if (!predicate(control)) continue;
      const target = JSON.stringify({
        deviceId: device.id,
        code: control.code,
        controlType: control.controlType,
        purpose: control.purpose,
      });
      const label = `${device.name} · ${control.name}`.slice(0, 40);
      options.push({ value: target, label: LOCALIZED(label) });
      if (options.length >= limit) return options;
    }
  }
  return options;
}

function selectField(key, label, options, required = true) {
  return { key, type: 'select', label: LOCALIZED(label), required, options };
}

function buttonComponent(label, icon, actionKey, fields, style = 'secondary', confirm = false) {
  if (
    !fields.length ||
    fields.some((field) => field.type === 'select' && (!field.options || !field.options.length))
  )
    return null;
  return {
    type: 'button',
    label,
    icon,
    style,
    action: { key: actionKey, fields, ...(confirm ? { confirm: true } : {}) },
  };
}

function binaryOptions() {
  return [
    { value: '1', label: LOCALIZED('Encender / activar') },
    { value: '0', label: LOCALIZED('Apagar / desactivar') },
  ];
}

function controlComponents(
  devices,
  kinds,
  {
    brightness = false,
    fanSpeed = false,
    binaryCategory = 'any',
    alarmConfirm = false,
    selectControl = false,
    numericControl = false,
    textControl = false,
  } = {},
) {
  const components = [];
  const binaryTargets = controlsFor(devices, {
    kinds,
    predicate: (control) =>
      control.isBinary &&
      (binaryCategory === 'any' ||
        (binaryCategory === 'light' && control.category === 'light') ||
        (binaryCategory === 'switch' && control.category === 'switch') ||
        (binaryCategory === 'alarm' &&
          (control.category === 'siren' || String(control.purpose || '').startsWith('alarm_')))),
  });
  const binaryButton = buttonComponent(
    'Encender / apagar',
    'power',
    alarmConfirm ? 'set_alarm_state' : 'set_binary_state',
    [
      selectField('target', 'Dispositivo y control', binaryTargets),
      selectField('state', 'Acción', binaryOptions()),
    ],
    alarmConfirm ? 'danger' : 'secondary',
    alarmConfirm,
  );
  if (binaryButton) components.push(binaryButton);

  if (brightness) {
    const targets = controlsFor(devices, { kinds, predicate: (control) => control.isBrightness });
    const b = buttonComponent('Ajustar brillo', 'sun', 'set_light_brightness', [
      selectField('target', 'Luz', targets),
      {
        key: 'value',
        type: 'number',
        label: LOCALIZED('Brillo (%)'),
        min: 0,
        max: 100,
        default: 100,
        required: true,
      },
    ]);
    if (b) components.push(b);
  }

  if (fanSpeed) {
    const targets = controlsFor(devices, { kinds, predicate: (control) => control.isFanSpeed });
    const b = buttonComponent('Ajustar velocidad', 'fan', 'set_fan_speed', [
      selectField('target', 'Ventilador', targets),
      {
        key: 'value',
        type: 'number',
        label: LOCALIZED('Velocidad (0–100 o nivel)'),
        min: 0,
        max: 100,
        default: 50,
        required: true,
      },
    ]);
    if (b) components.push(b);
  }

  if (selectControl) {
    const options = [];
    for (const device of devices) {
      if (!kinds.includes(device.kind)) continue;
      for (const control of device.controls || []) {
        if (!control.isSelect) continue;
        for (const option of control.supported_options || []) {
          if (typeof option.value !== 'string') continue;
          const payload = JSON.stringify({
            deviceId: device.id,
            code: control.code,
            value: option.value,
            controlType: 'select',
            purpose: control.purpose,
          });
          options.push({
            value: payload,
            label: LOCALIZED(
              (
                String(device.name) +
                ' · ' +
                String(control.name) +
                ' · ' +
                String(option.label || option.value)
              ).slice(0, 40),
            ),
          });
        }
      }
    }
    const b = buttonComponent('Elegir modo', 'sliders', 'set_device_select', [
      selectField('target', 'Dispositivo y modo', options.slice(0, 50)),
    ]);
    if (b) components.push(b);
  }

  if (numericControl) {
    const targets = controlsFor(devices, { kinds, predicate: (control) => control.isNumeric });
    const b = buttonComponent('Ajustar valor', 'sliders-horizontal', 'set_device_number', [
      selectField('target', 'Dispositivo y función', targets),
      {
        key: 'value',
        type: 'number',
        label: LOCALIZED('Nuevo valor'),
        min: 0,
        max: 100000,
        default: 50,
        required: true,
      },
    ]);
    if (b) components.push(b);
  }

  if (textControl) {
    const targets = controlsFor(devices, { kinds, predicate: (control) => control.isText });
    const b = buttonComponent('Enviar texto', 'type', 'set_device_text', [
      selectField('target', 'Pantalla', targets),
      {
        key: 'value',
        type: 'string',
        label: LOCALIZED('Texto (máximo 200 caracteres)'),
        placeholder: LOCALIZED('Escribe el mensaje'),
        required: true,
      },
    ]);
    if (b) components.push(b);
  }
  return components;
}

function parseControlTarget(value) {
  let target;
  try {
    target = JSON.parse(String(value || ''));
  } catch {
    target = null;
  }
  if (!target || typeof target.deviceId !== 'string' || typeof target.code !== 'string') {
    throw new Error('Selecciona un control válido en la tarjeta y vuelve a intentarlo.');
  }
  return target;
}

async function runBinaryAction({ params, config }, allowedKinds) {
  const target = parseControlTarget(params.target);
  const value = String(params.state) === '1' ? 1 : 0;
  await executeTuyaDeviceCommand(config, {
    deviceId: target.deviceId,
    code: target.code,
    value,
    controlType: 'binary',
    allowedKinds,
  });
  return {
    en: 'Tuya accepted the command.',
    es: 'Tuya ha aceptado la orden.',
    fr: 'Tuya a accepté la commande.',
  };
}

function getConfiguredAlarmPin(config) {
  const pin = String(config?.alarm_pin ?? '').trim();
  return /^\d{4,12}$/.test(pin) ? pin : '';
}

function verifyAlarmPin(config, suppliedPin) {
  const configuredPin = getConfiguredAlarmPin(config);
  if (!configuredPin) {
    throw new Error(
      'Configura un PIN de alarma de 4 a 12 dígitos en los ajustes de Zakro Tuya Home.',
    );
  }

  const candidate = String(suppliedPin ?? '').trim();
  if (!/^\d{4,12}$/.test(candidate)) {
    throw new Error('Introduce el PIN de alarma de 4 a 12 dígitos.');
  }

  const expectedBuffer = Buffer.from(configuredPin, 'utf8');
  const candidateBuffer = Buffer.from(candidate, 'utf8');
  if (
    expectedBuffer.length !== candidateBuffer.length ||
    !timingSafeEqual(expectedBuffer, candidateBuffer)
  ) {
    throw new Error('PIN de alarma incorrecto. No se ha enviado ninguna orden.');
  }
}

function alarmPinField() {
  return {
    key: 'pin',
    type: 'string',
    label: LOCALIZED('PIN de alarma'),
    placeholder: LOCALIZED('Introduce el PIN configurado'),
    required: true,
  };
}

function alarmModeTargetOptions(devices, intent) {
  const options = [];
  for (const device of devices.filter((entry) => entry.kind === 'alarm')) {
    for (const control of device.controls || []) {
      if (!(control.isSelect && control.purpose === 'alarm_mode')) continue;
      for (const option of control.supported_options || []) {
        const value = String(option.value || '');
        const label = String(option.label || option.value || '');
        const normalized = value.toLowerCase();
        const labelNormalized = label.toLowerCase();
        const disarm =
          /^(disarmed|disarm|unarmed|off|disabled|0)$/.test(normalized) ||
          /desarmad|desarmar/.test(labelNormalized);
        const arm =
          /^(arm|armed|home|away|stay|home_mode|away_mode|arm_home|arm_away|armed_home|armed_away|night)$/.test(
            normalized,
          ) ||
          (!disarm && /armar|armad|en casa|fuera de casa/.test(labelNormalized));
        if ((intent === 'arm' && arm) || (intent === 'disarm' && disarm)) {
          options.push({
            value: JSON.stringify({
              deviceId: device.id,
              code: control.code,
              value: option.value,
              controlType: 'select',
              purpose: 'alarm_mode',
            }),
            label: LOCALIZED((String(device.name || 'Alarma') + ' · ' + label).slice(0, 40)),
          });
        }
      }
    }
  }
  return options.slice(0, 50);
}

function alarmControlComponents(devices, config) {
  const components = [];
  if (!getConfiguredAlarmPin(config)) {
    return [
      {
        type: 'text',
        variant: 'caption',
        text: 'Configura un PIN de alarma (4-12 dígitos) en los ajustes de Zakro Tuya Home.',
      },
    ];
  }
  const armTargets = [
    ...controlsFor(devices, {
      kinds: ['alarm'],
      predicate: (control) => ['alarm_arm'].includes(control.purpose),
    }),
    ...alarmModeTargetOptions(devices, 'arm'),
  ];
  const disarmTargets = [
    ...controlsFor(devices, {
      kinds: ['alarm'],
      predicate: (control) => ['alarm_disarm'].includes(control.purpose),
    }),
    ...alarmModeTargetOptions(devices, 'disarm'),
  ];
  const arm = buttonComponent(
    'Armar alarma',
    'shield-check',
    'arm_alarm',
    [selectField('target', 'Central y modo de armado', armTargets), alarmPinField()],
    'danger',
    true,
  );
  if (arm) components.push(arm);

  const disarm = buttonComponent(
    'Desarmar',
    'shield-off',
    'disarm_alarm',
    [selectField('target', 'Central y modo desarmado', disarmTargets), alarmPinField()],
    'secondary',
    true,
  );
  if (disarm) components.push(disarm);

  const modeOptions = [];
  for (const device of devices.filter((entry) => entry.kind === 'alarm')) {
    for (const control of device.controls || []) {
      if (!(control.isSelect && control.purpose === 'alarm_mode')) continue;
      for (const option of control.supported_options || []) {
        modeOptions.push({
          value: JSON.stringify({
            deviceId: device.id,
            code: control.code,
            value: option.value,
            controlType: 'select',
            purpose: 'alarm_mode',
          }),
          label: LOCALIZED(
            (String(device.name || 'Alarma') + ' · ' + String(option.label || option.value)).slice(
              0,
              40,
            ),
          ),
        });
      }
    }
  }
  if (modeOptions.length) {
    const mode = buttonComponent(
      'Modo de alarma',
      'sliders',
      'set_alarm_mode',
      [selectField('target', 'Central y modo', modeOptions.slice(0, 50)), alarmPinField()],
      'secondary',
      true,
    );
    if (mode) components.push(mode);
  }

  if (components.length === 0) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: 'La central no publica funciones de armado o desarmado en Tuya.',
    });
  }
  return components;
}

function categoryWidget({ key, title, intro, kinds, controls = {} }) {
  return {
    async get(_gladys, { config }) {
      const all = getTuyaDeviceSummaries();
      const devices = all.filter((device) => kinds.includes(device.kind));
      if (!devices.length) return emptyWidget(title, intro);
      const components = [
        { type: 'text', variant: 'heading', text: title.toUpperCase() },
        {
          type: 'card-list',
          display: 'grid',
          items: devices.slice(0, 12).map((device) => deviceCard(device)),
        },
      ];
      if (controls.alarmControls) components.push(...alarmControlComponents(all, config));
      else components.push(...controlComponents(all, kinds, controls));
      if (devices.length > 12 && components.length < 8)
        components.push({
          type: 'text',
          variant: 'caption',
          text: `Mostrando 12 de ${devices.length} dispositivos.`,
        });
      return { ttl_seconds: 30, components: components.slice(0, 8) };
    },
    async action(gladys, context) {
      const actionKey = context.actionKey;
      if (actionKey === 'arm_alarm' || actionKey === 'disarm_alarm') {
        verifyAlarmPin(context.config, context.params?.pin);
        const target = parseControlTarget(context.params.target);
        const controlType = target.controlType === 'select' ? 'select' : 'binary';
        const value =
          controlType === 'select'
            ? target.value
            : actionKey === 'arm_alarm'
              ? 1
              : target.purpose === 'alarm_disarm'
                ? 1
                : 0;
        await executeTuyaDeviceCommand(context.config, {
          deviceId: target.deviceId,
          code: target.code,
          value,
          controlType,
          allowedKinds: ['alarm'],
        });
        return {
          en: 'Alarm command sent to Tuya.',
          es:
            actionKey === 'arm_alarm'
              ? 'Orden de armado enviada a Tuya.'
              : 'Orden de desarmado enviada a Tuya.',
          fr: 'Commande envoyée à Tuya.',
        };
      }
      if (actionKey === 'set_alarm_mode') {
        verifyAlarmPin(context.config, context.params?.pin);
        const target = parseControlTarget(context.params.target);
        await executeTuyaDeviceCommand(context.config, {
          deviceId: target.deviceId,
          code: target.code,
          value: target.value,
          controlType: 'select',
          allowedKinds: ['alarm'],
        });
        return {
          en: 'Alarm mode command sent.',
          es: 'Modo de alarma actualizado.',
          fr: 'Mode d’alarme envoyé.',
        };
      }
      if (actionKey === 'set_binary_state') {
        return runBinaryAction(context, kinds);
      }
      if (actionKey === 'set_alarm_state') {
        return runBinaryAction(context, ['alarm']);
      }
      if (actionKey === 'set_light_brightness') {
        const target = parseControlTarget(context.params.target);
        await executeTuyaDeviceCommand(context.config, {
          deviceId: target.deviceId,
          code: target.code,
          value: context.params.value,
          controlType: 'brightness',
          allowedKinds: kinds,
        });
        return {
          en: 'Brightness command sent.',
          es: 'Orden de brillo enviada.',
          fr: 'Commande de luminosité envoyée.',
        };
      }
      if (actionKey === 'set_fan_speed') {
        const target = parseControlTarget(context.params.target);
        await executeTuyaDeviceCommand(context.config, {
          deviceId: target.deviceId,
          code: target.code,
          value: context.params.value,
          controlType: 'fan_speed',
          allowedKinds: ['fan', 'humidifier', 'dehumidifier', 'air_purifier'],
        });
        return {
          en: 'Fan speed command sent.',
          es: 'Orden de velocidad enviada.',
          fr: 'Commande de vitesse envoyée.',
        };
      }
      if (['set_device_select', 'set_device_number', 'set_device_text'].includes(actionKey)) {
        const target = parseControlTarget(context.params.target);
        const controlType =
          actionKey === 'set_device_select'
            ? 'select'
            : actionKey === 'set_device_text'
              ? 'text'
              : target.controlType || 'number';
        const selectedValue =
          actionKey === 'set_device_select' ? target.value : context.params.value;
        await executeTuyaDeviceCommand(context.config, {
          deviceId: target.deviceId,
          code: target.code,
          value: selectedValue,
          controlType,
          allowedKinds: kinds,
        });
        return {
          en: 'Tuya accepted the command.',
          es: 'Tuya ha aceptado la orden.',
          fr: 'Tuya a accepté la commande.',
        };
      }
      throw new Error(`Unknown action for ${key}: ${actionKey}`);
    },
  };
}

function remoteKindLabel(categoryId, remoteName = '') {
  const name = String(remoteName).toLowerCase();
  if (/dehumid|deshumid/.test(name)) return 'Deshumidificador IR';
  if (/humid|humidificador/.test(name)) return 'Humidificador IR';
  if (/speaker|altavoz|audio|sound tower|torre/.test(name)) return 'Torre / altavoz IR';
  if (/tv|television|televisor/.test(name)) return 'Televisión IR';
  if (/projector|proyector/.test(name)) return 'Proyector IR';
  if (/air purifier|purificador/.test(name)) return 'Purificador IR';
  if (/fan|ventilador/.test(name)) return 'Ventilador IR';
  const labels = {
    1: 'Decodificador IR',
    2: 'Televisión IR',
    3: 'TV Box IR',
    5: 'Climatización IR',
    6: 'Proyector IR',
    7: 'Altavoz IR',
    8: 'Ventilador IR',
    10: 'Iluminación IR',
    11: 'Purificador IR',
    12: 'Calentador IR',
  };
  return labels[Number(categoryId)] || 'Mando infrarrojo';
}

function remoteKeyLabel(rawName) {
  const raw = String(rawName || 'Botón IR')
    .trim()
    .replaceAll('_', ' ')
    .replaceAll('-', ' ');
  const key = raw.toLowerCase();
  const aliases = [
    [/^(power|on|off|power on|power off|switch)$/, 'Encendido'],
    [/^(vol(ume)? up|volume+|vol+)$/, 'Volumen +'],
    [/^(vol(ume)? down|volume-|vol-)$/, 'Volumen −'],
    [/^(mute|vol(ume)? mute)$/, 'Silencio'],
    [/^(channel up|ch+|program up)$/, 'Canal +'],
    [/^(channel down|ch-|program down)$/, 'Canal −'],
    [/^(play|play pause)$/, 'Reproducir'],
    [/^pause$/, 'Pausa'],
    [/^(next|next track)$/, 'Siguiente'],
    [/^(previous|prev|previous track)$/, 'Anterior'],
    [/^(up|arrow up)$/, 'Arriba'],
    [/^(down|arrow down)$/, 'Abajo'],
    [/^(left|arrow left)$/, 'Izquierda'],
    [/^(right|arrow right)$/, 'Derecha'],
    [/^(ok|enter|confirm)$/, 'Aceptar'],
    [/^(back|return)$/, 'Atrás'],
    [/^(home|homepage)$/, 'Inicio'],
    [/^(mode|work mode)$/, 'Modo'],
    [/^(speed|fan speed|wind speed)$/, 'Velocidad'],
    [/^(humidity|humidify|dehumidify)$/, 'Humedad'],
    [/^(temp|temperature)$/, 'Temperatura'],
  ];
  const found = aliases.find(([pattern]) => pattern.test(key));
  return (found ? found[1] : raw).slice(0, 24);
}

async function controlCommandOptions(config, devices) {
  const options = [];
  for (const hub of devices.filter((device) => device.kind === 'ir_rf').slice(0, 4)) {
    let remotes;
    try {
      remotes = await getInfraredRemotes(config, hub.id);
    } catch (error) {
      logger.warn(
        `Unable to read IR remotes for hub ${hub.id.slice(0, 6)}: ${clearTuyaCredentialsFromError(error)}`,
      );
      continue;
    }
    for (const remote of remotes.slice(0, 8)) {
      let keys;
      try {
        keys = await getInfraredRemoteKeys(config, hub.id, remote.remote_id);
      } catch (error) {
        logger.warn(
          `Unable to read IR keys for hub ${hub.id.slice(0, 6)}: ${clearTuyaCredentialsFromError(error)}`,
        );
        continue;
      }
      for (const key of keys.slice(0, 12)) {
        const serialized = JSON.stringify({
          infraredId: hub.id,
          remoteId: remote.remote_id,
          categoryId: remote.category_id,
          keyId: key.key_id,
          key: key.key,
        });
        options.push({
          value: serialized,
          label: LOCALIZED(`${hub.name} · ${remote.remote_name} · ${key.key_name}`.slice(0, 40)),
          quickLabel: remoteKeyLabel(key.key_name || key.key),
          hubName: hub.name,
          remoteId: remote.remote_id,
          remoteName: remote.remote_name,
          remoteKind: remoteKindLabel(remote.category_id, remote.remote_name),
          keyName: remoteKeyLabel(key.key_name || key.key),
          categoryId: remote.category_id,
          priority:
            /power|on|off|vol(ume)?[ _+-]*(up|down|\+|-)|mute|temp(erature)?[ _+-]*(up|down|\+|-)/i.test(
              `${key.key_name} ${key.key}`,
            )
              ? 0
              : 1,
        });
        if (options.length >= 60) return options;
      }
    }
  }
  return options;
}

export const WIDGETS = {
  [LOCK_WIDGET]: {
    async get(gladys, { config }) {
      const snapshot = getLatestTuyaLockStatus();
      const fresh = isSnapshotFresh(snapshot, config);
      const components = [];
      if (!hasTuyaCredentials(config)) {
        return emptyWidget(
          'CERRADURA TUYA',
          'Configura Tuya y el ID de la cerradura en la integración.',
        );
      }
      const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
      components.push({
        type: 'value',
        label: 'Batería',
        icon: 'battery-charging',
        device_feature: ids.feature('battery'),
        color: WIDGET_COLORS.INFO,
      });
      const rows = [
        {
          label: 'Conexión Tuya Cloud',
          icon: 'cloud',
          value: fresh ? 'En línea' : 'Sin datos recientes',
          color: fresh ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
        },
      ];
      if (fresh && snapshot.automaticLock !== undefined)
        rows.push({
          label: 'Bloqueo automático',
          icon: 'key-round',
          value: snapshot.automaticLock === 1 ? 'Activado' : 'Desactivado',
          color: WIDGET_COLORS.INFO,
        });
      if (fresh && snapshot.batteryLow === 1)
        rows.push({
          label: 'Aviso de batería baja',
          icon: 'alert-triangle',
          value: 'Cambia las pilas',
          color: WIDGET_COLORS.WARNING,
        });
      components.push({ type: 'status', items: rows });
      components.push({
        type: 'button',
        label: 'Desbloquear',
        icon: 'unlock',
        style: 'primary',
        action: { key: UNLOCK_ACTION, confirm: true },
      });
      return { ttl_seconds: 30, components };
    },
    async action(gladys, { actionKey, config }) {
      if (actionKey !== UNLOCK_ACTION) throw new Error(`Unknown lock action: ${actionKey}`);
      if (!hasTuyaCredentials(config)) throw new Error('Configura primero la conexión con Tuya.');
      try {
        await unlockTuyaLock(config);
      } catch (error) {
        logger.warn(`Dashboard unlock failed: ${clearTuyaCredentialsFromError(error)}`);
        throw new Error(
          'Tuya no ha confirmado el desbloqueo. Comprueba el registro de la integración.',
          { cause: error },
        );
      }
      return {
        en: 'Tuya confirmed the unlock request.',
        es: 'Tuya ha confirmado la solicitud de desbloqueo.',
        fr: 'Tuya a confirmé la demande de déverrouillage.',
      };
    },
  },

  [OVERVIEW_WIDGET]: {
    async get() {
      const devices = getTuyaDeviceSummaries();
      if (!devices.length)
        return emptyWidget(
          'DISPOSITIVOS TUYA',
          'Configura el UID de Smart Life y ejecuta Descubrir.',
        );
      const components = [
        { type: 'text', variant: 'heading', text: 'DISPOSITIVOS TUYA' },
        {
          type: 'card-list',
          display: 'grid',
          items: devices.slice(0, 12).map((device) => deviceCard(device)),
        },
      ];
      if (devices.length > 12)
        components.push({
          type: 'text',
          variant: 'caption',
          text: `Mostrando 12 de ${devices.length} dispositivos.`,
        });
      components.push(
        ...controlComponents(
          devices,
          ['humidifier', 'dehumidifier', 'air_purifier', 'television', 'speaker', 'display'],
          {
            binaryCategory: 'any',
            selectControl: true,
            numericControl: true,
            textControl: true,
          },
        ),
      );
      return { ttl_seconds: 30, components: components.slice(0, 8) };
    },
    async action(_gladys, { actionKey, params, config }) {
      const kinds = [
        'humidifier',
        'dehumidifier',
        'air_purifier',
        'television',
        'speaker',
        'display',
      ];
      if (actionKey === 'set_binary_state') return runBinaryAction({ params, config }, kinds);
      if (!['set_device_select', 'set_device_number', 'set_device_text'].includes(actionKey)) {
        throw new Error(`Unknown appliance control action: ${actionKey}`);
      }
      const target = parseControlTarget(params.target);
      const controlType =
        actionKey === 'set_device_select'
          ? 'select'
          : actionKey === 'set_device_text'
            ? 'text'
            : 'number';
      const value = actionKey === 'set_device_select' ? target.value : params.value;
      await executeTuyaDeviceCommand(config, {
        deviceId: target.deviceId,
        code: target.code,
        value,
        controlType,
        allowedKinds: kinds,
      });
      return {
        en: 'Tuya accepted the command.',
        es: 'Tuya ha aceptado la orden.',
        fr: 'Tuya a accepté la commande.',
      };
    },
  },

  tuya_lighting: categoryWidget({
    key: 'tuya_lighting',
    title: 'Luces Tuya',
    intro:
      'No hay luces detectadas. Ejecuta Descubrir o clasifica un enchufe como luz en Device type overrides.',
    kinds: ['light'],
    controls: { brightness: true, binaryCategory: 'light' },
  }),
  tuya_plugs: categoryWidget({
    key: 'tuya_plugs',
    title: 'Enchufes Tuya',
    intro:
      'No hay enchufes detectados. Ejecuta Descubrir y revisa la clasificación del dispositivo.',
    kinds: ['plug'],
    controls: { binaryCategory: 'switch' },
  }),
  tuya_fans: categoryWidget({
    key: 'tuya_fans',
    title: 'Ventiladores Tuya',
    intro:
      'No hay ventiladores detectados. Puedes clasificar un dispositivo como fan en Device type overrides.',
    kinds: ['fan'],
    controls: { binaryCategory: 'any', fanSpeed: true },
  }),
  tuya_air_quality: categoryWidget({
    key: 'tuya_air_quality',
    title: 'Calidad del aire',
    intro:
      'No hay medidores de calidad del aire detectados. Se mostrarán CO₂, PM2.5, VOC y AQI si el modelo los expone.',
    kinds: ['air_quality'],
  }),
  tuya_security: categoryWidget({
    key: 'tuya_security',
    title: 'Seguridad Tuya',
    intro:
      'No hay detectores o alarmas detectados. Se mostrarán humo, fugas, movimiento, contactos y alarmas compatibles.',
    kinds: ['smoke', 'leak', 'motion', 'contact', 'alarm'],
    controls: { binaryCategory: 'alarm', alarmConfirm: true },
  }),
  tuya_cameras: {
    async get() {
      const devices = getTuyaDeviceSummaries().filter((device) => device.kind === 'camera');
      if (!devices.length)
        return emptyWidget(
          'CÁMARAS TUYA',
          'No hay cámaras detectadas. Añade el UID de Smart Life y ejecuta Descubrir.',
        );
      return {
        ttl_seconds: 30,
        components: [
          { type: 'text', variant: 'heading', text: 'CÁMARAS TUYA' },
          {
            type: 'text',
            variant: 'caption',
            text: 'Vista previa por imágenes. El vídeo continuo del selector nativo requiere un flujo registrado en RTSP Camera; las integraciones externas de Gladys aún publican capturas, no vídeo continuo.',
          },
          {
            type: 'card-list',
            display: 'grid',
            items: devices.slice(0, 12).map((device) => ({
              ...deviceCard(device, {
                description: 'Captura JPEG actualizada al abrir esta tarjeta.',
              }),
              image: createTuyaCameraWidgetImageKey(device.id),
            })),
          },
        ],
      };
    },
  },
  tuya_ir_rf: {
    async get(_gladys, { config }) {
      const devices = getTuyaDeviceSummaries().filter((device) => device.kind === 'ir_rf');
      if (!devices.length)
        return emptyWidget(
          'MANDOS IR/RF',
          'No hay hubs IR/RF detectados. Ejecuta Descubrir y revisa la clasificación del dispositivo.',
        );
      let remotesForCards = [];
      let commandOptions = [];
      if (hasTuyaAccount(config)) {
        commandOptions = await controlCommandOptions(config, devices);
        const remoteGroups = new Map();
        for (const command of commandOptions) {
          const groupKey = `${command.hubName || 'hub'}:${command.remoteId}`;
          const current = remoteGroups.get(groupKey) || {
            name: command.remoteName,
            kind: command.remoteKind,
            hubName: command.hubName,
            keys: [],
          };
          if (command.keyName && !current.keys.includes(command.keyName))
            current.keys.push(command.keyName);
          remoteGroups.set(groupKey, current);
        }
        remotesForCards = [...remoteGroups.values()].slice(0, 8).map((remote) => ({
          title: String(remote.name || 'Mando IR').slice(0, 60),
          subtitle: String(remote.kind || 'Mando infrarrojo').slice(0, 60),
          badge: {
            text: `${remote.keys.length} botones`,
            color: remote.keys.length ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
          },
          description:
            `${remote.hubName || 'Hub Tuya'} · ${remote.keys.slice(0, 6).join(' · ') || 'Sin botones disponibles'}`.slice(
              0,
              200,
            ),
        }));
        for (const hub of devices.slice(0, 8)) {
          try {
            const remotes = await getInfraredRemotes(config, hub.id);
            if (remotesForCards.length === 0)
              remotesForCards.push(
                deviceCard(hub, {
                  badge: {
                    text: `${remotes.length} mandos`.slice(0, 16),
                    color: remotes.length ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
                  },
                  description: remotes.length
                    ? remotes
                        .slice(0, 4)
                        .map((remote) => remote.remote_name)
                        .join(' · ')
                    : 'No hay mandos IR asociados. Si solo usa RF, la API IR puede no controlarlo.',
                }),
              );
          } catch (error) {
            logger.warn(
              `No se pudieron leer mandos del hub ${hub.id.slice(0, 6)}: ${clearTuyaCredentialsFromError(error)}`,
            );
            if (remotesForCards.length === 0)
              remotesForCards.push(
                deviceCard(hub, {
                  description: 'Tuya no expone los mandos de este hub con la API IR disponible.',
                }),
              );
          }
        }
      } else {
        for (const hub of devices.slice(0, 8))
          remotesForCards.push(
            deviceCard(hub, {
              description: 'Comprueba que los permisos de la API de mandos IR estén habilitados.',
            }),
          );
      }
      const components = [
        { type: 'text', variant: 'heading', text: 'MANDOS IR/RF' },
        { type: 'card-list', display: 'grid', items: remotesForCards },
      ];
      if (commandOptions.length) {
        const quickCommands = [...commandOptions]
          .sort((a, b) => a.priority - b.priority)
          .slice(0, 3);
        quickCommands.forEach((command, index) => {
          components.push({
            type: 'button',
            label:
              `${command.remoteName || 'IR'} · ${command.quickLabel || `Botón ${index + 1}`}`.slice(
                0,
                24,
              ),
            icon: 'radio',
            style: 'secondary',
            action: { key: `send_ir_key_${index}`, params: { command: command.value } },
          });
        });
        const selectOptions = commandOptions.map(({ value, label }) => ({ value, label }));
        const b = buttonComponent(
          'Elegir tecla IR',
          'sliders',
          'send_ir_command',
          [selectField('command', 'Mando y botón', selectOptions)],
          'secondary',
          true,
        );
        if (b) components.push(b);
      } else {
        components.push({
          type: 'text',
          variant: 'caption',
          text: 'Sin claves IR disponibles; RF depende de la API de tu hub.',
        });
      }
      return { ttl_seconds: 60, components };
    },
    async action(_gladys, { actionKey, params, config }) {
      if (actionKey !== 'send_ir_command' && !/^send_ir_key_[0-2]$/.test(actionKey)) {
        throw new Error(`Unknown IR action: ${actionKey}`);
      }
      let command;
      try {
        command = JSON.parse(String(params.command || ''));
      } catch {
        command = null;
      }
      if (
        !command ||
        typeof command.infraredId !== 'string' ||
        typeof command.remoteId !== 'string'
      ) {
        throw new Error('Selecciona un mando y una tecla válidos.');
      }
      await sendInfraredKey(config, command);
      return {
        en: 'IR command accepted by Tuya.',
        es: 'Tuya ha aceptado la orden IR.',
        fr: 'Commande IR acceptée par Tuya.',
      };
    },
  },
  tuya_sensors: categoryWidget({
    key: 'tuya_sensors',
    title: 'Sensores Tuya',
    intro:
      'No hay sensores generales detectados. Los valores aparecen si Tuya publica sus códigos de estado.',
    kinds: ['sensor'],
  }),
  tuya_buttons: categoryWidget({
    key: 'tuya_buttons',
    title: 'Pulsadores Tuya/Zigbee',
    intro:
      'No hay pulsadores detectados. Clasifica el dispositivo como button si la detección automática no lo reconoce.',
    kinds: ['button'],
  }),
};

// Gladys accepts a maximum of five dashboard widgets per integration.
// Keep security, sensors, cameras, IR/RF remotes and general appliance controls independent.
const legacyLockWidget = WIDGETS[LOCK_WIDGET];

WIDGETS.tuya_security = {
  async get(gladys, context) {
    const config = context.config;
    const lockContent = await legacyLockWidget.get(gladys, context);
    const devices = getTuyaDeviceSummaries();
    const alarms = devices.filter((device) => device.kind === 'alarm');
    const components = [{ type: 'text', variant: 'heading', text: 'SEGURIDAD Y ALARMA' }];

    // Reuse the lock connection/status and unlock action without duplicating its battery tile.
    components.push(
      ...lockContent.components.filter(
        (component) => component.type === 'status' || component.type === 'button',
      ),
    );
    if (alarms.length) {
      components.push({
        type: 'card-list',
        display: 'list',
        items: alarms.slice(0, 8).map((device) => deviceCard(device)),
      });
    }

    components.push(...alarmControlComponents(alarms, config));
    return { ttl_seconds: 30, components: components.slice(0, 8) };
  },
  async action(gladys, context) {
    const { actionKey, params, config } = context;
    if (actionKey === UNLOCK_ACTION) {
      return legacyLockWidget.action(gladys, context);
    }
    if (!['arm_alarm', 'disarm_alarm', 'set_alarm_mode'].includes(actionKey)) {
      throw new Error('Acción de seguridad no reconocida.');
    }

    // The PIN is checked server-side before any alarm command is sent.
    verifyAlarmPin(config, params?.pin);
    const target = parseControlTarget(params?.target);
    const controlType =
      actionKey === 'set_alarm_mode' || target.controlType === 'select' ? 'select' : 'binary';
    const value =
      controlType === 'select'
        ? target.value
        : actionKey === 'arm_alarm'
          ? 1
          : target.purpose === 'alarm_disarm'
            ? 1
            : 0;

    await executeTuyaDeviceCommand(config, {
      deviceId: target.deviceId,
      code: target.code,
      value,
      controlType,
      allowedKinds: ['alarm'],
    });

    const message =
      actionKey === 'arm_alarm'
        ? 'Orden de armado enviada a Tuya.'
        : actionKey === 'disarm_alarm'
          ? 'Orden de desarmado enviada a Tuya.'
          : 'Modo de alarma actualizado.';
    return {
      en: 'Tuya accepted the alarm command.',
      es: message,
      fr: 'Commande d’alarme envoyée à Tuya.',
    };
  },
};

WIDGETS.tuya_sensors = categoryWidget({
  key: 'tuya_sensors',
  title: 'Sensores Tuya',
  intro:
    'No hay sensores detectados. Ejecuta Descubrir; se mostrarán temperatura, humedad, movimiento, contactos, fugas, humo y calidad del aire cuando la API los publique.',
  kinds: ['air_quality', 'smoke', 'leak', 'motion', 'contact', 'sensor', 'button'],
});

WIDGETS.tuya_controls = categoryWidget({
  key: 'tuya_controls',
  title: 'Controles y aparatos Tuya',
  intro:
    'No hay aparatos controlables detectados. Ejecuta Descubrir; aparecerán las funciones compatibles de luces, enchufes, ventiladores, humidificadores, deshumidificadores, televisores, altavoces y pantallas.',
  kinds: [
    'light',
    'plug',
    'switch',
    'fan',
    'humidifier',
    'dehumidifier',
    'air_purifier',
    'television',
    'speaker',
    'display',
  ],
  controls: {
    brightness: true,
    fanSpeed: true,
    binaryCategory: 'any',
    selectControl: true,
    numericControl: true,
    textControl: true,
  },
});

for (const key of [
  LOCK_WIDGET,
  OVERVIEW_WIDGET,
  'tuya_lighting',
  'tuya_plugs',
  'tuya_fans',
  'tuya_air_quality',
  'tuya_environment_safety',
  'tuya_media_remotes',
  'tuya_buttons',
]) {
  delete WIDGETS[key];
}

export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) gladys.requestWidgetRefresh(key);
}
