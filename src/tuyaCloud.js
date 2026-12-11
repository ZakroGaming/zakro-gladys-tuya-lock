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
  for (let page = 1; page <= 20; page += 1) {
    const path = `/v1.0/users/${userId}/devices?page_no=${page}&page_size=${pageSize}`;
    const result = await callTuya(config, 'GET', path, '', accessToken);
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

  // Do not return or log local_key or other secrets from Tuya's device-list response.
  return allDevices
    .filter((device) => device && typeof device.id === 'string' && device.id.length > 0)
    .map((device) => ({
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

export function clearTokenCache() {
  tokenCache.clear();
}
