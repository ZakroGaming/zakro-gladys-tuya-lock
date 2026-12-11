import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStringToSign,
  clearTokenCache,
  createTuyaSignature,
  getUserDevices,
  unlockTuyaLock,
} from '../src/tuyaCloud.js';

function okJson(result) {
  return { ok: true, status: 200, json: async () => ({ success: true, result }) };
}

test('remote unlock obtains a temporary ticket and uses the Bluetooth lock unlock API', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  clearTokenCache();
  globalThis.fetch = async (url, options = {}) => {
    const request = { url: String(url), method: options.method, body: options.body };
    requests.push(request);
    if (request.url.endsWith('/v1.0/token?grant_type=1')) {
      return okJson({ access_token: 'test-access-token', expire_time: 7200 });
    }
    if (request.url.endsWith('/door-lock/password-ticket')) {
      return okJson({ ticket_id: 'temporary-ticket', expire_time: 360 });
    }
    if (request.url.endsWith('/door-lock/password-free/open-door')) return okJson(true);
    throw new Error(`Unexpected mocked Tuya URL: ${request.url}`);
  };

  try {
    const config = {
      client_id: 'test-unlock-client',
      client_secret: 'test-unlock-secret',
      api_url: 'https://openapi.tuyaeu.com',
      device_id: 'cabinet-lock-test-id',
    };
    assert.equal(await unlockTuyaLock(config), true);
    assert.equal(requests.length, 3);
    assert.equal(requests[1].method, 'POST');
    assert.ok(
      requests[1].url.endsWith('/v1.0/devices/cabinet-lock-test-id/door-lock/password-ticket'),
    );
    assert.equal(requests[2].method, 'POST');
    assert.ok(
      requests[2].url.endsWith(
        '/v1.0/devices/cabinet-lock-test-id/door-lock/password-free/open-door',
      ),
    );
    assert.deepEqual(JSON.parse(requests[2].body), { ticket_id: 'temporary-ticket' });
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});

test('linked-account device list is sanitized and does not expose local keys', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  clearTokenCache();
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), method: options.method });
    if (String(url).endsWith('/v1.0/token?grant_type=1')) {
      return okJson({ access_token: 'test-access-token', expire_time: 7200 });
    }
    if (String(url).includes('/v1.0/users/test-user/devices?page_no=1&page_size=50')) {
      return okJson([
        { id: 'device-1', name: 'Plug', category: 'cz', online: true, local_key: 'do-not-return' },
      ]);
    }
    throw new Error(`Unexpected mocked Tuya URL: ${String(url)}`);
  };

  try {
    const result = await getUserDevices({
      client_id: 'test-client',
      client_secret: 'test-secret',
      api_url: 'https://openapi.tuyaeu.com',
      user_id: 'test-user',
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].id, 'device-1');
    assert.equal(Object.hasOwn(result[0], 'local_key'), false);
    assert.ok(requests.some((request) => request.url.includes('/v1.0/users/test-user/devices')));
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});

test('Tuya string-to-sign includes method, body hash, empty signed headers and path', () => {
  assert.equal(
    buildStringToSign('GET', '/v1.0/token?grant_type=1'),
    'GET\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\n\n/v1.0/token?grant_type=1',
  );
});

test('Tuya signatures are deterministic for the same request values', () => {
  const request = {
    clientId: 'client',
    clientSecret: 'secret',
    accessToken: 'token',
    timestamp: '1700000000000',
    nonce: 'nonce',
    method: 'GET',
    pathAndQuery: '/v1.0/iot-03/devices/device-id/status',
  };
  const first = createTuyaSignature(request);
  const second = createTuyaSignature(request);
  assert.equal(first, second);
  assert.match(first, /^[A-F0-9]{64}$/);
});
