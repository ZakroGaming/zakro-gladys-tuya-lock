import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import {
  normalizeConfig,
  hasTuyaCredentials,
  clearTuyaCredentialsFromError,
} from './src/config.js';
import {
  buildDiscoveredDevices,
  createPoller,
  findBlueprintByDevice,
} from './src/devices/index.js';
import { clearLatestTuyaLockStatus, recordTuyaLockStatus } from './src/devices/tuyaLock.js';
import { getDeviceStatus, clearTokenCache } from './src/tuyaCloud.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();
let config = normalizeConfig();
const pollDevice = createPoller();

async function publishDiscovery() {
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, config));
}

async function testConnection() {
  if (!hasTuyaCredentials(config)) {
    throw new Error(
      'Completa Access ID, Access Secret, centro de datos e ID del dispositivo en la configuración.',
    );
  }
  const status = await getDeviceStatus(config);
  recordTuyaLockStatus(status);
  return status.length;
}

gladys.onScanRequest(async () => {
  logger.info('Discovery requested');
  await publishDiscovery();
});

gladys.onPoll(async (device) => {
  const blueprint = findBlueprintByDevice(gladys, device, config);
  if (!blueprint || typeof blueprint.onPoll !== 'function') return;
  await pollDevice(gladys, device, config);
});

gladys.onSetValue(async (device, feature, value) => {
  const blueprint = findBlueprintByDevice(gladys, device, config);
  if (!blueprint || typeof blueprint.onSetValue !== 'function') {
    throw new Error(`No command handler for ${device.external_id}`);
  }
  await blueprint.onSetValue(gladys, { device, feature, value, config });
});

gladys.onAction('test_connection', async () => {
  logger.info('Testing Tuya cloud API connection');
  const count = await testConnection();
  return {
    en: `Tuya connection OK. The device returned ${count} status code(s). No lock command was sent.`,
    fr: `Connexion Tuya OK. L'appareil a renvoyé ${count} code(s) d'état. Aucune commande de serrure n'a été envoyée.`,
  };
});

for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(widgetKey, (request) => widget.get(gladys, { ...request, config }));
  if (typeof widget.action === 'function') {
    gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
      widget.action(gladys, { actionKey, params, settings, config }),
    );
  }
}
gladys.onConfigUpdated(async (newConfig) => {
  config = normalizeConfig(newConfig);
  clearTokenCache();
  clearLatestTuyaLockStatus();
  await publishDiscovery();
  refreshWidgets(gladys);
  try {
    if (hasTuyaCredentials(config)) {
      await testConnection();
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, {
        en: 'Configure the Tuya credentials and device ID.',
        fr: "Configurez les identifiants Tuya et l'ID de l'appareil.",
      });
    }
  } catch (error) {
    logger.warn(`Tuya connection test failed: ${clearTuyaCredentialsFromError(error)}`);
    await gladys.setConnectionStatus(false, {
      en: 'Tuya API connection failed. Check the integration logs and configuration.',
      fr: "Échec de la connexion à l'API Tuya. Vérifiez la configuration et les logs.",
    });
  }
});

gladys.on('connected', async () => {
  try {
    config = normalizeConfig(await gladys.getConfig());
    clearLatestTuyaLockStatus();
    await publishDiscovery();
    refreshWidgets(gladys);
    if (hasTuyaCredentials(config)) {
      await testConnection();
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, {
        en: 'Configure the Tuya credentials and device ID.',
        fr: "Configurez les identifiants Tuya et l'ID de l'appareil.",
      });
    }
  } catch (error) {
    logger.warn(`Tuya initialization failed: ${clearTuyaCredentialsFromError(error)}`);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed. Check the integration configuration and logs.',
        fr: "Échec de l'initialisation. Vérifiez la configuration et les logs.",
      })
      .catch(() => {});
  }
});

gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal}; shutting down cleanly`);
  clearTokenCache();
});

logger.info('Starting Zakro Tuya Bluetooth Lock integration');
gladys.connect().catch((error) => {
  logger.error(`Initial SDK connection failed: ${clearTuyaCredentialsFromError(error)}`);
  process.exit(1);
});
