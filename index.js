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
import {
  captureTuyaCameraImage,
  clearTuyaDeviceRegistry,
  discoverTuyaDevices,
  getTuyaCameraDevices,
  getTuyaCameraForWidgetImageKey,
  isManagedTuyaDevice,
  pollTuyaDevice,
  setTuyaDeviceValue,
} from './src/devices/tuyaDevices.js';
import { getDeviceStatus, clearTokenCache } from './src/tuyaCloud.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';
import { localizeWidgetContent } from './src/i18n.js';

const gladys = new GladysIntegration();
let config = normalizeConfig();
const pollDevice = createPoller();
let cameraSnapshotTimer;
let cameraSnapshotCycleActive = false;

async function publishTuyaCameraSnapshots() {
  if (cameraSnapshotCycleActive) return;
  const cameras = getTuyaCameraDevices();
  if (cameras.length === 0) return;
  cameraSnapshotCycleActive = true;
  try {
    // Capture cameras concurrently so later devices are not perpetually stale
    // when an account contains several cameras.
    await Promise.allSettled(
      cameras.map(async (camera) => {
        try {
          const image = await captureTuyaCameraImage(config, camera);
          await gladys.publishCameraImage(camera.external_id, image);
        } catch (error) {
          logger.warn(
            `Tuya camera snapshot failed for device ${camera.id.slice(0, 6)}: ${clearTuyaCredentialsFromError(error)}`,
          );
        }
      }),
    );
  } finally {
    cameraSnapshotCycleActive = false;
  }
}

function restartTuyaCameraSnapshots() {
  if (cameraSnapshotTimer) clearInterval(cameraSnapshotTimer);
  cameraSnapshotTimer = undefined;
  if (getTuyaCameraDevices().length === 0) return;
  // A snapshot is pushed on startup and then every 30 seconds. This is well
  // under Gladys' limit of 12 images/minute/camera and keeps the camera widget fresh.
  void publishTuyaCameraSnapshots();
  cameraSnapshotTimer = setInterval(() => void publishTuyaCameraSnapshots(), 30_000);
  cameraSnapshotTimer.unref?.();
}

async function publishDiscovery() {
  const lockDevices = buildDiscoveredDevices(gladys, config);
  let otherDevices = [];
  try {
    otherDevices = await discoverTuyaDevices(gladys, config, logger);
    logger.info(`Tuya discovery prepared ${otherDevices.length} additional device(s).`);
  } catch (error) {
    logger.warn(`Tuya account discovery failed: ${clearTuyaCredentialsFromError(error)}`);
  }
  await gladys.publishDiscoveredDevices([...lockDevices, ...otherDevices]);
  restartTuyaCameraSnapshots();
  refreshWidgets(gladys);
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

gladys.onGetImage(async (device) => captureTuyaCameraImage(config, device));

gladys.onWidgetGetImage(async (imageKey) => {
  const camera = getTuyaCameraForWidgetImageKey(imageKey);
  if (!camera)
    throw new Error('La imagen corresponde a una cámara Tuya que ya no está descubierta.');
  const dataUri = await captureTuyaCameraImage(config, camera);
  const separator = dataUri.indexOf(',');
  if (separator < 0) throw new Error('La captura de la cámara no devolvió un JPEG válido.');
  return dataUri.slice(separator + 1);
});

gladys.onPoll(async (device) => {
  if (isManagedTuyaDevice(device)) {
    await pollTuyaDevice(gladys, device, config);
    refreshWidgets(gladys);
    return;
  }
  const blueprint = findBlueprintByDevice(gladys, device, config);
  if (!blueprint || typeof blueprint.onPoll !== 'function') return;
  await pollDevice(gladys, device, config);
  refreshWidgets(gladys);
});

gladys.onSetValue(async (device, feature, value) => {
  if (isManagedTuyaDevice(device)) {
    await setTuyaDeviceValue(gladys, device, feature, value, config);
    return;
  }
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
    en: `Tuya connection OK. The lock returned ${count} status code(s). No lock command was sent.`,
    es: `Conexión Tuya correcta. La cerradura devolvió ${count} códigos de estado. No se envió ninguna orden.`,
    fr: `Connexion Tuya OK. La serrure a renvoyé ${count} code(s) d'état. Aucune commande n'a été envoyée.`,
  };
});

for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(widgetKey, async (request) =>
    localizeWidgetContent(await widget.get(gladys, { ...request, config }), config.language),
  );
  if (typeof widget.action === 'function') {
    gladys.onWidgetAction(widgetKey, async (actionKey, params, { settings }) =>
      localizeWidgetContent(
        await widget.action(gladys, { actionKey, params, settings, config }),
        config.language,
      ),
    );
  }
}

gladys.onConfigUpdated(async (newConfig) => {
  config = normalizeConfig(newConfig);
  clearTokenCache();
  clearLatestTuyaLockStatus();
  clearTuyaDeviceRegistry();
  await publishDiscovery();
  try {
    if (hasTuyaCredentials(config)) {
      await testConnection();
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, {
        en: 'Configure the Tuya credentials and lock device ID.',
        es: 'Configura las credenciales de Tuya y el ID de la cerradura.',
        fr: 'Configurez les identifiants Tuya et l’ID de la serrure.',
      });
    }
  } catch (error) {
    logger.warn(`Tuya connection test failed: ${clearTuyaCredentialsFromError(error)}`);
    await gladys.setConnectionStatus(false, {
      en: 'Tuya API connection failed. Check the integration logs and configuration.',
      es: 'Falló la conexión con Tuya. Revisa la configuración y los registros.',
      fr: 'Échec de la connexion Tuya. Vérifiez la configuration et les logs.',
    });
  }
});

gladys.on('connected', async () => {
  try {
    config = normalizeConfig(await gladys.getConfig());
    clearLatestTuyaLockStatus();
    clearTuyaDeviceRegistry();
    await publishDiscovery();
    if (hasTuyaCredentials(config)) {
      await testConnection();
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, {
        en: 'Configure the Tuya credentials and lock device ID.',
        es: 'Configura las credenciales de Tuya y el ID de la cerradura.',
        fr: 'Configurez les identifiants Tuya et l’ID de la serrure.',
      });
    }
  } catch (error) {
    logger.warn(`Tuya initialization failed: ${clearTuyaCredentialsFromError(error)}`);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed. Check the integration configuration and logs.',
        es: 'Falló la inicialización. Revisa la configuración y los registros.',
        fr: 'Échec de l’initialisation. Vérifiez la configuration et les logs.',
      })
      .catch(() => {});
  }
});

gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal}; shutting down cleanly`);
  if (cameraSnapshotTimer) clearInterval(cameraSnapshotTimer);
  cameraSnapshotTimer = undefined;
  clearTokenCache();
  clearTuyaDeviceRegistry();
});

logger.info('Starting Zakro Tuya Home integration');
gladys.connect().catch((error) => {
  logger.error(`Initial SDK connection failed: ${clearTuyaCredentialsFromError(error)}`);
  process.exit(1);
});
