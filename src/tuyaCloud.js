import { createHash, createHmac, randomUUID } from 'node:crypto';

const tokenCache = new Map();
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmac(secret, value) {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex').toUpperCase();
}

export function buildStringToSign(method, pathAndQuery, body = '') {
  const bodyHash = body ? sha256(body) : EMPTY_SHA256;
  return `${method.toUpperCase()}\n${bodyHash}\n\n${pathAndQuery}`;
}

export function createTuyaSignature({
  clientId,
  clientSecret,
  accessToken = '',
  timestamp,
  nonce,
  method,
  pathAndQuery,
  body = '',
}) {
  const stringToSign = buildStringToSign(method, pathAndQuery, body);
  const signContent = `${clientId}${accessToken}${timestamp}${nonce}${stringToSign}`;
  return hmac(clientSecret, signContent);
}

function tokenCacheKey(config) {
  return `${config.api_url}|${config.client_id}|${sha256(config.client_secret)}`;
}

function signedHeaders(config, method, pathAndQuery, body, accessToken = '') {
  const timestamp = Date.now().toString();
  const nonce = randomUUID().replaceAll('-', '');
  const headers = {
    client_id: config.client_id,
    sign: createTuyaSignature({
      clientId: config.client_id,
      clientSecret: config.client_secret,
      accessToken,
      timestamp,
      nonce,
      method,
      pathAndQuery,
      body,
    }),
    sign_method: 'HMAC-SHA256',
    t: timestamp,
    nonce,
    lang: 'en',
  };
  if (accessToken) headers.access_token = accessToken;
  if (body) headers['Content-Type'] = 'application/json';
  return headers;
}

async function callTuya(config, method, pathAndQuery, body = '', accessToken = '') {
  const response = await fetch(`${config.api_url}${pathAndQuery}`, {
    method,
    headers: signedHeaders(config, method, pathAndQuery, body, accessToken),
    ...(body ? { body } : {}),
    signal: AbortSignal.timeout(15000),
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Tuya API returned a non-JSON response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.success !== true) {
    const code = payload?.code ?? response.status;
    const message = payload?.msg ?? payload?.message ?? response.statusText ?? 'Unknown error';
    throw new Error(`Tuya API error ${code}: ${String(message).slice(0, 240)}`);
  }
  return payload.result;
}

function assertCloudConfig(config) {
  if (!config?.client_id || !config?.client_secret || !config?.api_url) {
    throw new Error('Configure Tuya Access ID, Access Secret, and data center first.');
  }
}

async function getAccessToken(config) {
  assertCloudConfig(config);
  const key = tokenCacheKey(config);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.accessToken;

  const result = await callTuya(config, 'GET', '/v1.0/token?grant_type=1');
  if (!result?.access_token || !Number.isFinite(Number(result.expire_time))) {
    throw new Error('Tuya token response did not contain access_token and expire_time.');
  }

  tokenCache.set(key, {
    accessToken: result.access_token,
    expiresAt: Date.now() + Number(result.expire_time) * 1000,
  });
  return result.access_token;
}

export async function getDeviceStatus(config, deviceId = config?.device_id) {
  assertCloudConfig(config);
  if (!deviceId) throw new Error('A Tuya device ID is required to read device status.');

  const accessToken = await getAccessToken(config);
  const encodedId = encodeURIComponent(deviceId);
  const status = await callTuya(
    config,
    'GET',
    `/v1.0/iot-03/devices/${encodedId}/status`,
    '',
    accessToken,
  );

  if (!Array.isArray(status)) {
    throw new Error('Tuya returned an unexpected device status payload.');
  }
  return status;
}

export async function getDeviceSpecification(config, deviceId) {
  assertCloudConfig(config);
  if (!deviceId) throw new Error('A Tuya device ID is required to read device specifications.');
  const accessToken = await getAccessToken(config);
  const result = await callTuya(
    config,
    'GET',
    `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/specification`,
    '',
    accessToken,
  );
  if (!result || typeof result !== 'object') {
    throw new Error('Tuya returned an unexpected device specification payload.');
  }
  return {
    category: typeof result.category === 'string' ? result.category : '',
    functions: Array.isArray(result.functions) ? result.functions : [],
    status: Array.isArray(result.status) ? result.status : [],
  };
}

export async function getUserDevices(config) {
  assertCloudConfig(config);
  if (!config.user_id) {
    throw new Error('Enter the Smart Life / Tuya IoT user UID to discover all linked devices.');
  }

  const accessToken = await getAccessToken(config);
  const userId = encodeURIComponent(config.user_id);
  const pageSize = 50;
  const allDevices = [];
  // The default listing covers the user's home. Add the explicitly shared list as well,
  // but do not make discovery fail if this account/API plan does not expose sharing.
  for (const source of [undefined, 'sharing']) {
    for (let page = 1; page <= 20; page += 1) {
      const sourceQuery = source ? '&from=sharing' : '';
      const path = `/v1.0/users/${userId}/devices?page_no=${page}&page_size=${pageSize}${sourceQuery}`;
      let result;
      try {
        result = await callTuya(config, 'GET', path, '', accessToken);
      } catch (error) {
        if (source === 'sharing') break;
        throw error;
      }
      const batch = Array.isArray(result)
        ? result
        : Array.isArray(result?.list)
          ? result.list
          : Array.isArray(result?.devices)
            ? result.devices
            : [];
      allDevices.push(...batch);
      if (batch.length < pageSize) break;
    }
  }

  // Dedupe home/shared entries and never return local_key or other secrets.
  const uniqueDevices = new Map();
  for (const device of allDevices) {
    if (
      device &&
      typeof device.id === 'string' &&
      device.id.length > 0 &&
      !uniqueDevices.has(device.id)
    ) {
      uniqueDevices.set(device.id, device);
    }
  }
  return [...uniqueDevices.values()].map((device) => ({
    id: device.id,
    name: typeof device.name === 'string' ? device.name : '',
    product_name: typeof device.product_name === 'string' ? device.product_name : '',
    product_id: typeof device.product_id === 'string' ? device.product_id : '',
    category: typeof device.category === 'string' ? device.category : '',
    icon: typeof device.icon === 'string' ? device.icon : '',
    online: typeof device.online === 'boolean' ? device.online : undefined,
    status: Array.isArray(device.status) ? device.status : [],
    sub: device.sub === true,
  }));
}

export async function sendDeviceCommands(config, deviceId, commands) {
  assertCloudConfig(config);
  if (!deviceId) throw new Error('A Tuya device ID is required to send a command.');
  if (!Array.isArray(commands) || commands.length === 0 || commands.length > 5) {
    throw new Error('Tuya commands must contain between 1 and 5 validated commands.');
  }
  for (const command of commands) {
    if (
      !command ||
      typeof command.code !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(command.code) ||
      !['string', 'number', 'boolean'].includes(typeof command.value)
    ) {
      throw new Error('A Tuya command contained an invalid code or value.');
    }
  }

  const accessToken = await getAccessToken(config);
  const body = JSON.stringify({ commands });
  return callTuya(
    config,
    'POST',
    `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/commands`,
    body,
    accessToken,
  );
}

/**
 * Request a one-time password-free unlock for supported Tuya smart locks.
 * Commands are issued only after a user explicitly presses the unlock button.
 */
export async function unlockTuyaLock(config) {
  assertCloudConfig(config);
  if (!config.device_id) throw new Error('Configure the Tuya lock device ID first.');

  const accessToken = await getAccessToken(config);
  const deviceId = encodeURIComponent(config.device_id);
  const ticket = await callTuya(
    config,
    'POST',
    `/v1.0/devices/${deviceId}/door-lock/password-ticket`,
    '',
    accessToken,
  );

  if (!ticket || typeof ticket.ticket_id !== 'string' || ticket.ticket_id.length === 0) {
    throw new Error('Tuya did not return a temporary unlock ticket for this lock.');
  }

  const result = await callTuya(
    config,
    'POST',
    `/v1.0/devices/${deviceId}/door-lock/password-free/open-door`,
    JSON.stringify({ ticket_id: ticket.ticket_id }),
    accessToken,
  );

  if (result !== true) {
    throw new Error('Tuya did not confirm the remote unlock request.');
  }
  return true;
}

/** Obtain a temporary HLS URL from Tuya IoT Video Live Stream.
 * Availability depends on the camera model and the Video Live Stream service permissions.
 */
export async function getCameraLiveStreamUrl(config, deviceId, protocol = 'hls') {
  assertCloudConfig(config);
  if (!deviceId) throw new Error('Se requiere el ID de la cámara.');

  const requestedProtocol = String(protocol).toLowerCase();
  if (!['hls', 'rtsp'].includes(requestedProtocol)) {
    throw new Error('El protocolo de cámara debe ser HLS o RTSP.');
  }

  const accessToken = await getAccessToken(config);
  const encodedId = encodeURIComponent(deviceId);
  const endpoints = [];
  if (config.user_id) {
    endpoints.push({
      label: 'UID',
      path:
        '/v1.0/users/' +
        encodeURIComponent(config.user_id) +
        '/devices/' +
        encodedId +
        '/stream/actions/allocate',
    });
  }
  endpoints.push({
    label: 'ID de dispositivo',
    path: '/v1.0/devices/' + encodedId + '/stream/actions/allocate',
  });

  const errors = [];
  for (const endpoint of endpoints) {
    try {
      const result = await callTuya(
        config,
        'POST',
        endpoint.path,
        JSON.stringify({ type: requestedProtocol }),
        accessToken,
      );
      const value = typeof result?.url === 'string' ? result.url : '';
      const parsed = new URL(value);
      const allowedProtocol =
        requestedProtocol === 'hls'
          ? parsed.protocol === 'https:'
          : ['https:', 'rtsp:', 'rtsps:'].includes(parsed.protocol);
      if (!allowedProtocol || parsed.username || parsed.password || !parsed.hostname) {
        throw new Error('Tuya no devolvió una URL de vídeo válida y segura.');
      }
      return value;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(endpoint.label + ': ' + detail.slice(0, 110));
    }
  }

  throw new Error(
    'Tuya no proporcionó un flujo ' +
      requestedProtocol.toUpperCase() +
      '. ' +
      errors.join(' | ').slice(0, 360),
  );
}

function normalizeTuyaList(result, keys) {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object') {
    for (const key of keys) if (Array.isArray(result[key])) return result[key];
  }
  return [];
}

/** List configured IR remotes exposed by a Tuya universal infrared hub. */
export async function getInfraredRemotes(config, infraredId) {
  assertCloudConfig(config);
  if (!infraredId) throw new Error('Se requiere el ID del hub infrarrojo.');
  const accessToken = await getAccessToken(config);
  const result = await callTuya(
    config,
    'GET',
    `/v2.0/infrareds/${encodeURIComponent(infraredId)}/remotes`,
    '',
    accessToken,
  );
  return normalizeTuyaList(result, ['remotes', 'list'])
    .map((remote) => ({
      remote_id: String(remote.remote_id ?? remote.id ?? ''),
      category_id: Number(remote.category_id),
      remote_name: String(
        remote.remote_name ?? remote.name ?? remote.brand_name ?? 'Mando IR',
      ).slice(0, 60),
      brand_name: String(remote.brand_name ?? ''),
      brand_id: remote.brand_id === undefined ? undefined : String(remote.brand_id),
      remote_index: remote.remote_index === undefined ? undefined : Number(remote.remote_index),
    }))
    .filter((remote) => remote.remote_id && Number.isFinite(remote.category_id));
}

/** List the real keys/commands supported by one configured IR remote. */
export async function getInfraredRemoteKeys(config, infraredId, remoteId) {
  assertCloudConfig(config);
  if (!infraredId || !remoteId) throw new Error('Se requiere el hub IR y el mando.');
  const accessToken = await getAccessToken(config);
  const result = await callTuya(
    config,
    'GET',
    `/v2.0/infrareds/${encodeURIComponent(infraredId)}/remotes/${encodeURIComponent(remoteId)}/keys`,
    '',
    accessToken,
  );
  return normalizeTuyaList(result, ['key_list', 'keys', 'list'])
    .map((entry) => ({
      key_id:
        entry.key_id === undefined && entry.id === undefined
          ? ''
          : String(entry.key_id ?? entry.id),
      key: String(entry.key ?? entry.name ?? ''),
      key_name: String(entry.key_name ?? entry.name ?? entry.key ?? 'Botón IR').slice(0, 40),
    }))
    .filter((entry) => entry.key_id !== '' || entry.key !== '');
}

/** Send only a key that Tuya itself lists for the selected remote. */
export async function sendInfraredKey(config, { infraredId, remoteId, categoryId, keyId, key }) {
  assertCloudConfig(config);
  if (
    !infraredId ||
    !remoteId ||
    !Number.isFinite(Number(categoryId)) ||
    (keyId === undefined && !key)
  ) {
    throw new Error('El comando IR está incompleto.');
  }
  const remotes = await getInfraredRemotes(config, infraredId);
  const remote = remotes.find((item) => item.remote_id === String(remoteId));
  if (!remote || remote.category_id !== Number(categoryId)) {
    throw new Error('El mando IR seleccionado ya no coincide con la lista de Tuya.');
  }
  const keys = await getInfraredRemoteKeys(config, infraredId, remoteId);
  const selected = keys.find((item) => {
    const idMatches =
      keyId === undefined || keyId === null || String(item.key_id) === String(keyId);
    const keyMatches = !key || item.key === String(key);
    return idMatches && keyMatches;
  });
  if (!selected) throw new Error('El botón no existe en la lista de comandos devuelta por Tuya.');

  const accessToken = await getAccessToken(config);
  const body = JSON.stringify({
    category_id: remote.category_id,
    ...(selected.key_id !== '' ? { key_id: Number(selected.key_id) } : {}),
    ...(selected.key ? { key: selected.key } : {}),
  });
  const result = await callTuya(
    config,
    'POST',
    `/v2.0/infrareds/${encodeURIComponent(infraredId)}/remotes/${encodeURIComponent(remoteId)}/raw/command`,
    body,
    accessToken,
  );
  if (result !== true) throw new Error('Tuya no confirmó el envío del comando infrarrojo.');
  return true;
}

export function clearTokenCache() {
  tokenCache.clear();
}
