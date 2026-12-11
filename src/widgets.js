import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { clearTuyaCredentialsFromError, hasTuyaCredentials } from './config.js';
import { getLatestTuyaLockStatus } from './devices/tuyaLock.js';
import { unlockTuyaLock } from './tuyaCloud.js';

const logger = createLogger({ name: 'tuya-lock-card' });
const WIDGET_KEY = 'tuya_lock_card';
const UNLOCK_ACTION = 'unlock_tuya_lock';
const DEVICE_TYPE = 'tuya-bluetooth-lock';

function formatAutoLock(snapshot) {
  if (!snapshot || snapshot.automaticLock === undefined) return 'Sin datos';
  return snapshot.automaticLock === 1 ? 'Activado' : 'Desactivado';
}

function formatLowBattery(snapshot) {
  if (!snapshot || snapshot.batteryLow === undefined) return 'Sin datos';
  return snapshot.batteryLow === 1 ? 'Sí' : 'No';
}

function isSnapshotFresh(snapshot, config) {
  if (!snapshot || !Number.isFinite(snapshot.receivedAt)) return false;
  const intervalMs = Math.max(60, Number(config.poll_frequency) || 300) * 1000;
  return Date.now() - snapshot.receivedAt <= Math.max(intervalMs * 2, 10 * 60 * 1000);
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(gladys, { config }) {
      if (!hasTuyaCredentials(config)) {
        return {
          ttl_seconds: 30,
          components: [
            {
              type: 'text',
              variant: 'body',
              text: 'Configura las credenciales de Tuya y el ID de la cerradura en la integración.',
            },
          ],
        };
      }

      const snapshot = getLatestTuyaLockStatus();
      const fresh = isSnapshotFresh(snapshot, config);
      const ids = gladys.externalIds(DEVICE_TYPE, config.device_id);
      const rows = [
        {
          label: 'Estado de puerta',
          icon: 'lock',
          value: 'No disponible en la API de estados',
          color: WIDGET_COLORS.NEUTRAL,
        },
        {
          label: 'Pasarela',
          icon: 'wifi',
          value: 'Estado no expuesto por la API',
          color: WIDGET_COLORS.NEUTRAL,
        },
        {
          label: 'Conexión Tuya Cloud',
          icon: 'cloud',
          value: fresh ? 'En línea' : 'Sin datos recientes',
          color: fresh ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
        },
        {
          label: 'Bloqueo automático',
          icon: 'key-round',
          value: fresh ? formatAutoLock(snapshot) : 'Sin datos recientes',
          color: fresh ? WIDGET_COLORS.INFO : WIDGET_COLORS.NEUTRAL,
        },
        {
          label: 'Batería baja',
          icon: 'alert-triangle',
          value: fresh ? formatLowBattery(snapshot) : 'Sin datos recientes',
          color: fresh && snapshot.batteryLow === 1 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
        },
        {
          label: 'Último acceso',
          icon: 'clock',
          value: 'No disponible en la API de estados',
          color: WIDGET_COLORS.NEUTRAL,
        },
      ];

      return {
        ttl_seconds: 30,
        components: [
          {
            type: 'text',
            variant: 'heading',
            text: 'CERRADURA TUYA',
          },
          {
            type: 'value',
            label: 'Batería',
            icon: 'battery-charging',
            device_feature: ids.feature('battery'),
            color: WIDGET_COLORS.INFO,
          },
          {
            type: 'status',
            items: rows,
          },
          {
            type: 'button',
            label: 'Desbloquear',
            icon: 'unlock',
            style: 'primary',
            action: {
              key: UNLOCK_ACTION,
              confirm: true,
            },
          },
        ],
      };
    },

    async action(gladys, { actionKey, config }) {
      if (actionKey !== UNLOCK_ACTION) {
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      if (!hasTuyaCredentials(config)) {
        throw new Error('Configura primero la conexión con Tuya.');
      }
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
};

export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
