const ALLOWED_API_URLS = new Set([
  'https://openapi.tuyaeu.com',
  'https://openapi-weaz.tuyaeu.com',
  'https://openapi.tuyaus.com',
  'https://openapi-ueaz.tuyaus.com',
  'https://openapi.tuyacn.com',
  'https://openapi.tuyain.com',
  'https://openapi-sg.iotbing.com',
]);

export const DEFAULT_CONFIG = {
  client_id: '',
  client_secret: '',
  api_url: 'https://openapi.tuyaeu.com',
  device_id: '',
  poll_frequency: 300,
};

export function normalizeConfig(raw = {}) {
  const apiUrl = String(raw.api_url ?? DEFAULT_CONFIG.api_url).replace(/\/$/, '');
  const pollFrequency = Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency);

  return {
    client_id: String(raw.client_id ?? DEFAULT_CONFIG.client_id).trim(),
    client_secret: String(raw.client_secret ?? DEFAULT_CONFIG.client_secret),
    api_url: ALLOWED_API_URLS.has(apiUrl) ? apiUrl : DEFAULT_CONFIG.api_url,
    device_id: String(raw.device_id ?? DEFAULT_CONFIG.device_id).trim(),
    poll_frequency: Number.isFinite(pollFrequency)
      ? Math.min(3600, Math.max(60, Math.round(pollFrequency)))
      : DEFAULT_CONFIG.poll_frequency,
  };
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

export function clearTuyaCredentialsFromError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\b[A-Fa-f0-9]{32,}\b/g, '[redacted]');
}

export { ALLOWED_API_URLS };
