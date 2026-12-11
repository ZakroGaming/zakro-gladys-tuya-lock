import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { clearTuyaCredentialsFromError, hasTuyaCredentials, hasTuyaAccount } from './config.js';
import { getLatestTuyaLockStatus } from './devices/tuyaLock.js';
import { executeTuyaDeviceCommand, getTuyaDeviceSummaries } from './devices/tuyaDevices.js';
import {
  getCameraLiveStreamUrl,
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
  const item = {
    title: String(device.name || 'Dispositivo Tuya').slice(0, 60),
    subtitle: typeLabel(device.kind),
    badge: extra.badge || connectionBadge(device),
    description: String(extra.description || readingsDescription(device)).slice(0, 300),
  };
  if (Array.isArray(extra.links) && extra.links.length) item.links = extra.links.slice(0, 3);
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
      const target = JSON.stringify({ deviceId: device.id, code: control.code });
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
  { brightness = false, fanSpeed = false, binaryCategory = 'any', alarmConfirm = false } = {},
) {
  const components = [];
  const binaryTargets = controlsFor(devices, {
    kinds,
    predicate: (control) =>
      control.isBinary &&
      (binaryCategory === 'any' ||
        (binaryCategory === 'light' && control.category === 'light') ||
        (binaryCategory === 'switch' && control.category === 'switch') ||
        (binaryCategory === 'alarm' && control.category === 'siren')),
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

function categoryWidget({ key, title, intro, kinds, controls = {} }) {
  return {
    async get() {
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
      if (devices.length > 12)
        components.push({
          type: 'text',
          variant: 'caption',
          text: `Mostrando 12 de ${devices.length} dispositivos.`,
        });
      components.push(...controlComponents(all, kinds, controls));
      return { ttl_seconds: 30, components: components.slice(0, 7) };
    },
    async action(gladys, context) {
      const actionKey = context.actionKey;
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
          allowedKinds: ['fan'],
        });
        return {
          en: 'Fan speed command sent.',
          es: 'Orden de velocidad enviada.',
          fr: 'Commande de vitesse envoyée.',
        };
      }
      throw new Error(`Unknown action for ${key}: ${actionKey}`);
    },
  };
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
          quickLabel: String(key.key_name || key.key || 'IR').slice(0, 24),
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
      return {
        ttl_seconds: 30,
        components: [
          { type: 'text', variant: 'heading', text: 'DISPOSITIVOS TUYA' },
          {
            type: 'card-list',
            display: 'grid',
            items: devices.slice(0, 12).map((device) => deviceCard(device)),
          },
          ...(devices.length > 12
            ? [
                {
                  type: 'text',
                  variant: 'caption',
                  text: `Mostrando 12 de ${devices.length} dispositivos.`,
                },
              ]
            : []),
        ],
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
    async get(_gladys, { config }) {
      const devices = getTuyaDeviceSummaries().filter((device) => device.kind === 'camera');
      if (!devices.length)
        return emptyWidget(
          'CÁMARAS TUYA',
          'No hay cámaras detectadas. Añade el UID de Smart Life y ejecuta Descubrir.',
        );
      const items = [];
      for (const device of devices.slice(0, 12)) {
        const extra = {
          description:
            'El directo requiere permisos de Tuya IoT Video Live Stream y una cámara compatible.',
        };
        if (config.user_id) {
          try {
            const url = await getCameraLiveStreamUrl(config, device.id);
            extra.links = [{ label: LOCALIZED('Ver directo HLS'), url }];
            extra.description =
              'Directo HLS disponible. El enlace se abre en un navegador o reproductor compatible.';
          } catch (error) {
            logger.warn(
              `No se pudo obtener HLS para la cámara ${device.id.slice(0, 6)}: ${clearTuyaCredentialsFromError(error)}`,
            );
            extra.description =
              'Directo no disponible: revisa permisos de vídeo, modelo y UID Tuya.';
          }
        } else {
          extra.description = 'Introduce el UID de Smart Life para solicitar el enlace de directo.';
        }
        items.push(deviceCard(device, extra));
      }
      return {
        ttl_seconds: 60,
        components: [
          { type: 'text', variant: 'heading', text: 'CÁMARAS TUYA' },
          {
            type: 'text',
            variant: 'caption',
            text: 'El directo HLS se abre fuera de la tarjeta; no hay reproductor integrado.',
          },
          { type: 'card-list', display: 'grid', items },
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
      const remotesForCards = [];
      let commandOptions = [];
      if (hasTuyaAccount(config)) {
        commandOptions = await controlCommandOptions(config, devices);
        for (const hub of devices.slice(0, 8)) {
          try {
            const remotes = await getInfraredRemotes(config, hub.id);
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
            label: command.quickLabel || `IR ${index + 1}`,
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

// Keep the full category handlers internally, but expose only five widgets in Gladys.
const legacyCameraWidget = WIDGETS.tuya_cameras;
const legacyIrRfWidget = WIDGETS.tuya_ir_rf;

WIDGETS.tuya_controls = categoryWidget({
  key: 'tuya_controls',
  title: 'Controles Tuya',
  intro:
    'No hay luces, enchufes, interruptores ni ventiladores detectados. Ejecuta Descubrir y revisa la clasificacion del dispositivo.',
  kinds: ['light', 'plug', 'switch', 'fan'],
  controls: { brightness: true, fanSpeed: true, binaryCategory: 'any' },
});

WIDGETS.tuya_environment_safety = categoryWidget({
  key: 'tuya_environment_safety',
  title: 'Ambiente y seguridad',
  intro:
    'No hay sensores ambientales o de seguridad detectados. Se mostraran las funciones que Tuya exponga.',
  kinds: ['air_quality', 'smoke', 'leak', 'motion', 'contact', 'alarm', 'sensor', 'button'],
  controls: { binaryCategory: 'alarm', alarmConfirm: true },
});

WIDGETS.tuya_media_remotes = {
  async get(gladys, context) {
    const cameraResult = await legacyCameraWidget.get(gladys, context);
    const remoteResult = await legacyIrRfWidget.get(gladys, context);
    const cameraList = cameraResult.components.find((component) => component.type === 'card-list');
    const remoteList = remoteResult.components.find((component) => component.type === 'card-list');
    const cameraItems = Array.isArray(cameraList?.items) ? cameraList.items : [];
    const remoteItems = Array.isArray(remoteList?.items) ? remoteList.items : [];

    // Camera entries get priority, so a large remote list cannot hide the cameras.
    const mergedItems = [
      ...cameraItems.map((item) => ({
        ...item,
        subtitle: `Cámara · ${item.subtitle || 'Tuya'}`.slice(0, 80),
      })),
      ...remoteItems.map((item) => ({
        ...item,
        subtitle: `Mando IR/RF · ${item.subtitle || 'Tuya'}`.slice(0, 80),
      })),
    ].slice(0, 12);

    const remoteButtons = remoteResult.components.filter(
      (component) => component.type === 'button',
    );
    const quickButtons = remoteButtons
      .filter((component) => /^send_ir_key_/.test(component.action?.key || ''))
      .slice(0, 3);
    const selectButton = remoteButtons.find(
      (component) => component.action?.key === 'send_ir_command',
    );
    const missingMessage =
      cameraItems.length === 0 && remoteItems.length === 0
        ? 'No hay cámaras ni mandos IR/RF disponibles. Añade el UID de Smart Life, habilita las API correspondientes y ejecuta Descubrir.'
        : cameraItems.length === 0
          ? 'No hay cámaras detectadas. Comprueba el UID, la lista de dispositivos y los permisos de vídeo de Tuya.'
          : remoteItems.length === 0
            ? 'No hay mandos IR/RF listados. Los controles RF dependen de que Tuya exponga una API compatible.'
            : 'Las imágenes de las cámaras se actualizan en los dispositivos de tipo cámara de Gladys. El enlace HLS abre el directo fuera de esta tarjeta.';
    const components = [{ type: 'text', variant: 'heading', text: 'Cámaras y mandos Tuya' }];
    if (mergedItems.length > 0) {
      components.push({ type: 'card-list', display: 'grid', items: mergedItems });
      components.push({
        type: 'text',
        variant: 'caption',
        text:
          mergedItems.length === 12 && cameraItems.length + remoteItems.length > 12
            ? `Mostrando 12 de ${cameraItems.length + remoteItems.length} elementos. Para ver imágenes, añade las cámaras desde el selector nativo de cámaras de Gladys.`
            : missingMessage,
      });
    } else {
      components.push({ type: 'text', variant: 'body', text: missingMessage });
    }
    components.push(...quickButtons);
    if (selectButton) components.push(selectButton);
    return { ttl_seconds: 30, components: components.slice(0, 8) };
  },
  async action(gladys, context) {
    if (typeof legacyIrRfWidget.action !== 'function') {
      throw new Error('Los mandos IR no tienen acciones disponibles.');
    }
    return legacyIrRfWidget.action(gladys, context);
  },
};

for (const key of [
  'tuya_lighting',
  'tuya_plugs',
  'tuya_fans',
  'tuya_air_quality',
  'tuya_security',
  'tuya_cameras',
  'tuya_ir_rf',
  'tuya_sensors',
  'tuya_buttons',
]) {
  delete WIDGETS[key];
}

export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) gladys.requestWidgetRefresh(key);
}
