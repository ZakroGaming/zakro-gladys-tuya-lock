const ALLOWED_API_URLS = new Set([
  'https://openapi.tuyaeu.com',
  'https://openapi-weaz.tuyaeu.com',
  'https://openapi.tuyaus.com',
  'https://openapi-ueaz.tuyaus.com',
  'https://openapi.tuyacn.com',
  'https://openapi.tuyain.com',
  'https://openapi-sg.iotbing.com',
]);

export const TUYA_DEVICE_TYPES = new Set([
  'auto',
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
  'smoke',
  'alarm',
  'air_quality',
  'leak',
  'motion',
  'contact',
  'sensor',
  'camera',
  'ir_rf',
  'button',
  'ignore',
]);

export const DEFAULT_CONFIG = {
  client_id: '',
  client_secret: '',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: '',
  language: 'es',
  user_id: '',
  alarm_pin: '',
  device_overrides_json: '{}',
  poll_frequency: 300,
};

export function normalizeConfig(raw = {}) {
  const apiUrl = String(raw.api_url ?? DEFAULT_CONFIG.api_url).replace(/\/$/, '');
  const pollFrequency = Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency);
  const rawLanguage = String(raw.language ?? DEFAULT_CONFIG.language)
    .trim()
    .toLowerCase();
  const language = ['es', 'en', 'fr'].includes(rawLanguage) ? rawLanguage : 'es';

  return {
    client_id: String(raw.client_id ?? DEFAULT_CONFIG.client_id).trim(),
    client_secret: String(raw.client_secret ?? DEFAULT_CONFIG.client_secret),
    api_url: ALLOWED_API_URLS.has(apiUrl) ? apiUrl : DEFAULT_CONFIG.api_url,
    device_id: String(raw.device_id ?? DEFAULT_CONFIG.device_id).trim(),
    language,
    user_id: String(raw.user_id ?? DEFAULT_CONFIG.user_id).trim(),
    alarm_pin: String(raw.alarm_pin ?? DEFAULT_CONFIG.alarm_pin).trim(),
    device_overrides_json:
      String(raw.device_overrides_json ?? DEFAULT_CONFIG.device_overrides_json).trim() || '{}',
    poll_frequency: Number.isFinite(pollFrequency)
      ? Math.min(3600, Math.max(60, Math.round(pollFrequency)))
      : DEFAULT_CONFIG.poll_frequency,
  };
}

export function parseDeviceOverrides(input) {
  let parsed = input;
  if (typeof input === 'string') {
    if (!input.trim()) return {};
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error('device_overrides_json must contain valid JSON.');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('device_overrides_json must be a JSON object keyed by Tuya device ID.');
  }

  const overrides = {};
  for (const [deviceId, rawValue] of Object.entries(parsed)) {
    if (!deviceId.trim()) continue;
    const value = typeof rawValue === 'string' ? { type: rawValue } : rawValue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const type = String(value.type ?? 'auto')
      .trim()
      .toLowerCase();
    if (!TUYA_DEVICE_TYPES.has(type)) {
      throw new Error(`Unknown override type "${type}" for Tuya device ${deviceId}.`);
    }
    const name = typeof value.name === 'string' ? value.name.trim().slice(0, 100) : '';
    const controls = {};
    if (value.controls && typeof value.controls === 'object' && !Array.isArray(value.controls)) {
      for (const [code, role] of Object.entries(value.controls)) {
        if (
          /^[a-zA-Z0-9_-]{1,64}$/.test(code) &&
          [
            'light',
            'plug',
            'switch',
            'fan',
            'television',
            'speaker',
            'humidifier',
            'dehumidifier',
            'display',
          ].includes(role)
        ) {
          controls[code] = role;
        }
      }
    }
    overrides[deviceId] = { type, name, controls };
  }
  return overrides;
}

export function hasTuyaCredentials(config) {
  return Boolean(
    config &&
    config.client_id &&
    config.client_secret &&
    ALLOWED_API_URLS.has(config.api_url) &&
    config.device_id,
  );
}

export function hasTuyaAccount(config) {
  return Boolean(
    config &&
    config.client_id &&
    config.client_secret &&
    ALLOWED_API_URLS.has(config.api_url) &&
    config.user_id,
  );
}

export function clearTuyaCredentialsFromError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\b[A-Fa-f0-9]{32,}\b/g, '[redacted]');
}

export { ALLOWED_API_URLS };
