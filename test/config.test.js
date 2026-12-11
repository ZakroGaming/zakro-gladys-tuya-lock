import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, hasTuyaCredentials, ALLOWED_API_URLS } from '../src/config.js';

test('configuration defaults to central Europe and five-minute polling', () => {
  const config = normalizeConfig();
  assert.equal(config.api_url, 'https://openapi.tuyaeu.com');
  assert.equal(config.poll_frequency, 300);
  assert.equal(config.language, 'es');
  assert.equal(config.client_id, '');
  assert.equal(config.device_id, '');
  assert.equal(hasTuyaCredentials(config), false);
});

test('configuration normalizes refresh interval and trims identifiers', () => {
  const config = normalizeConfig({
    client_id: ' access-id ',
    device_id: ' device-id ',
    poll_frequency: '1',
  });
  assert.equal(config.client_id, 'access-id');
  assert.equal(config.device_id, 'device-id');
  assert.equal(config.poll_frequency, 60);
  assert.equal(normalizeConfig({ language: 'fr' }).language, 'fr');
  assert.equal(normalizeConfig({ language: 'invalid' }).language, 'es');
});

test('unknown API hosts are rejected to prevent arbitrary outbound requests', () => {
  assert.equal(
    normalizeConfig({ api_url: 'https://example.com' }).api_url,
    'https://openapi.tuyaeu.com',
  );
  assert.equal(ALLOWED_API_URLS.has('https://openapi.tuyaeu.com'), true);
});

test('complete credentials enable the Tuya client', () => {
  assert.equal(
    hasTuyaCredentials(
      normalizeConfig({
        client_id: 'id',
        client_secret: 'secret',
        api_url: 'https://openapi.tuyaeu.com',
        device_id: 'id123',
      }),
    ),
    true,
  );
});
