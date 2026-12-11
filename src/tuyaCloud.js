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

async function getAccessToken(config) {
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

export async function getDeviceStatus(config) {
  if (!config?.client_id || !config?.client_secret || !config?.device_id || !config?.api_url) {
    throw new Error('Configure Tuya Access ID, Access Secret, data center, and device ID first.');
  }

  const accessToken = await getAccessToken(config);
  const deviceId = encodeURIComponent(config.device_id);
  const status = await callTuya(
    config,
    'GET',
    `/v1.0/iot-03/devices/${deviceId}/status`,
    '',
    accessToken,
  );

  if (!Array.isArray(status)) {
    throw new Error('Tuya returned an unexpected device status payload.');
  }
  return status;
}

/**
 * Request a one-time, password-free remote unlock via Tuya's documented smart-lock API.
 * This deliberately supports UNLOCK only. Tuya documents remote locking via this API
 * only for all-in-one Wi-Fi locks, not Bluetooth cabinet locks.
 */
export async function unlockTuyaLock(config) {
  if (!config?.client_id || !config?.client_secret || !config?.device_id || !config?.api_url) {
    throw new Error('Configure Tuya Access ID, Access Secret, data center, and device ID first.');
  }

  const accessToken = await getAccessToken(config);
  const deviceId = encodeURIComponent(config.device_id);
  const ticket = await callTuya(
    config,
    'POST',
    `/v1.0/smart-lock/devices/${deviceId}/password-ticket`,
    '',
    accessToken,
  );

  if (!ticket || typeof ticket.ticket_id !== 'string' || ticket.ticket_id.length === 0) {
    throw new Error('Tuya did not return a temporary unlock ticket for this lock.');
  }

  const result = await callTuya(
    config,
    'POST',
    `/v1.0/smart-lock/devices/${deviceId}/password-free/door-operate`,
    JSON.stringify({ ticket_id: ticket.ticket_id, open: true }),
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
