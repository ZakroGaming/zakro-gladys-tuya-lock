import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { clearTuyaCredentialsFromError, hasTuyaCredentials } from './config.js';
import { getLatestTuyaLockStatus } from './devices/tuyaLock.js';
import { getTuyaDeviceSummaries } from './devices/tuyaDevices.js';
import { unlockTuyaLock } from './tuyaCloud.js';

const logger = createLogger({ name: 'tuya-widgets' });
const LOCK_WIDGET_KEY = 'tuya_lock_card';
const FLEET_WIDGET_KEY = 'tuya_devices_overview';
const UNLOCK_ACTION = 'unlock_tuya_lock';
const DEVICE_TYPE = 'tuya-bluetooth-lock';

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
    sensor: 'Sensor Tuya',
    camera: 'Cámara · vídeo por integrar',
    ir_rf: 'Hub IR/RF · mandos por integrar',
    button: 'Pulsador',
  };
  return labels[kind] || 'Dispositivo Tuya';
}

export const WIDGETS = {
  [LOCK_WIDGET_KEY]: {
    async get(gladys, { config }) {
      if (!hasTuyaCredentials(config)) {
        return {
          ttl_seconds: 30,
          components: [
            {
              type: 'text',
              variant: 'body',
              text: 'Configura Tuya y el ID de la cerradura en la integración.',
            },
          ],
        };
      }

      const snapshot = getLatestTuyaLockStatus();
      const fresh = isSnapshotFresh(snapshot, config);
      const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
      const rows = [
        {
          label: 'Conexión Tuya Cloud',
          icon: 'cloud',
          value: fresh ? 'En línea' : 'Sin datos recientes',
          color: fresh ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
        },
      ];

      if (fresh && snapshot.automaticLock !== undefined) {
        rows.push({
          label: 'Bloqueo automático',
          icon: 'key-round',
          value: snapshot.automaticLock === 1 ? 'Activado' : 'Desactivado',
          color: WIDGET_COLORS.INFO,
        });
      }
      if (fresh && snapshot.batteryLow === 1) {
        rows.push({
          label: 'Aviso de batería baja',
          icon: 'alert-triangle',
          value: 'Cambia las pilas',
          color: WIDGET_COLORS.WARNING,
        });
      }

      return {
        ttl_seconds: 30,
        components: [
          {
            type: 'value',
            label: 'Batería',
            icon: 'battery-charging',
            device_feature: ids.feature('battery'),
            color: WIDGET_COLORS.INFO,
          },
          { type: 'status', items: rows },
          {
            type: 'button',
            label: 'Desbloquear',
            icon: 'unlock',
            style: 'primary',
            action: { key: UNLOCK_ACTION, confirm: true },
          },
        ],
      };
    },

    async action(gladys, { actionKey, config }) {
      if (actionKey !== UNLOCK_ACTION) throw new Error(`Unknown widget action: ${actionKey}`);
      if (!hasTuyaCredentials(config)) throw new Error('Configura primero la conexión con Tuya.');
      logger.info('Dashboard unlock action requested; waiting for Tuya response.');
      try {
        await unlockTuyaLock(config);
      } catch (error) {
        logger.warn(`Dashboard unlock failed: ${clearTuyaCredentialsFromError(error)}`);
        throw new Error(
          'Tuya no ha confirmado el desbloqueo. Comprueba los logs y la compatibilidad del dispositivo.',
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

  [FLEET_WIDGET_KEY]: {
    async get() {
      const devices = getTuyaDeviceSummaries();
      if (devices.length === 0) {
        return {
          ttl_seconds: 30,
          components: [
            {
              type: 'text',
              variant: 'body',
              text: 'Configura el UID de Smart Life en Tuya IoT y ejecuta Descubrir para importar tus dispositivos.',
            },
          ],
        };
      }

      const items = devices.slice(0, 8).map((device) => {
        const details = [];
        if (device.featureCount > 0) details.push(`${device.featureCount} funciones`);
        if (device.battery !== undefined) details.push(`Batería ${device.battery}%`);
        return {
          title: device.name,
          subtitle: typeLabel(device.kind),
          badge: {
            text: device.online === false ? 'Fuera de línea' : 'Detectado',
            color: device.online === false ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
          },
          description:
            details.join(' · ') ||
            'Dispositivo detectado; las funciones dependen de su especificación Tuya.',
        };
      });

      return {
        ttl_seconds: 30,
        components: [
          { type: 'text', variant: 'heading', text: 'DISPOSITIVOS TUYA' },
          { type: 'card-list', display: 'list', items },
        ],
      };
    },
  },
};

export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) gladys.requestWidgetRefresh(key);
}
