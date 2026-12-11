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
    assert.ok(requests.some((request) => request.url.includes('from=sharing')));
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

test('HLS live URL requests use UID, camera device ID and HTTPS result', async () => {
  const { getCameraLiveStreamUrl } = await import('../src/tuyaCloud.js');
  const originalFetch = globalThis.fetch;
  clearTokenCache();
  const urls = [];
  globalThis.fetch = async (url, options = {}) => {
    urls.push({ url: String(url), method: options.method, body: options.body });
    if (String(url).endsWith('/v1.0/token?grant_type=1'))
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, result: { access_token: 'token', expire_time: 7200 } }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        result: { url: 'https://stream.example.test/live.m3u8?signature=temporary' },
      }),
    };
  };
  try {
    const config = {
      client_id: 'client',
      client_secret: 'secret',
      api_url: 'https://openapi.tuyaeu.com',
      device_id: 'lock',
      user_id: 'uid-123',
    };
    const url = await getCameraLiveStreamUrl(config, 'camera-id');
    assert.equal(url, 'https://stream.example.test/live.m3u8?signature=temporary');
    assert.ok(
      urls.some((entry) =>
        entry.url.includes('/v1.0/users/uid-123/devices/camera-id/stream/actions/allocate'),
      ),
    );
    assert.ok(urls.some((entry) => entry.body === '{"type":"hls"}'));
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});

test('camera stream API falls back to the device-ID endpoint when the UID endpoint says CAMERA_NOT_FOUND', async () => {
  const { getCameraLiveStreamUrl } = await import('../src/tuyaCloud.js');
  const originalFetch = globalThis.fetch;
  clearTokenCache();
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = String(url);
    requests.push({ url: requestUrl, method: options.method, body: options.body });
    if (requestUrl.endsWith('/v1.0/token?grant_type=1')) {
      return okJson({ access_token: 'camera-fallback-token', expire_time: 7200 });
    }
    if (requestUrl.endsWith('/v1.0/users/uid-123/devices/camera-id/stream/actions/allocate')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: false, code: 'CAMERA_NOT_FOUND', msg: 'Camera not found' }),
      };
    }
    if (requestUrl.endsWith('/v1.0/devices/camera-id/stream/actions/allocate')) {
      return okJson({ url: 'https://stream.example.test/fallback.m3u8?temporary=1' });
    }
    throw new Error('Unexpected mocked Tuya URL: ' + requestUrl);
  };

  try {
    const url = await getCameraLiveStreamUrl(
      {
        client_id: 'camera-fallback-client',
        client_secret: 'camera-fallback-secret',
        api_url: 'https://openapi.tuyaeu.com',
        user_id: 'uid-123',
      },
      'camera-id',
    );
    assert.equal(url, 'https://stream.example.test/fallback.m3u8?temporary=1');
    assert.ok(
      requests.some((entry) =>
        entry.url.endsWith('/v1.0/users/uid-123/devices/camera-id/stream/actions/allocate'),
      ),
    );
    assert.ok(
      requests.some((entry) =>
        entry.url.endsWith('/v1.0/devices/camera-id/stream/actions/allocate'),
      ),
    );
    assert.ok(
      requests.every((entry) => entry.body === undefined || entry.body === '{"type":"hls"}'),
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});

test('camera allocator accepts an RTSP URL when RTSP is requested', async () => {
  const { getCameraLiveStreamUrl } = await import('../src/tuyaCloud.js');
  const originalFetch = globalThis.fetch;
  clearTokenCache();
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = String(url);
    if (requestUrl.endsWith('/v1.0/token?grant_type=1')) {
      return okJson({ access_token: 'camera-rtsp-token', expire_time: 7200 });
    }
    requests.push({ url: requestUrl, method: options.method, body: options.body });
    return okJson({ url: 'rtsp://stream.example.test/live' });
  };

  try {
    const url = await getCameraLiveStreamUrl(
      {
        client_id: 'camera-rtsp-client',
        client_secret: 'camera-rtsp-secret',
        api_url: 'https://openapi.tuyaeu.com',
        user_id: 'uid-123',
      },
      'camera-id',
      'rtsp',
    );
    assert.equal(url, 'rtsp://stream.example.test/live');
    assert.equal(requests[0].body, '{"type":"rtsp"}');
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});

test('IR key command only sends a key returned by Tuya for the selected remote', async () => {
  const { sendInfraredKey } = await import('../src/tuyaCloud.js');
  const originalFetch = globalThis.fetch;
  clearTokenCache();
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const entry = { url: String(url), method: options.method, body: options.body };
    requests.push(entry);
    if (entry.url.endsWith('/v1.0/token?grant_type=1'))
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, result: { access_token: 'token', expire_time: 7200 } }),
      };
    if (entry.url.endsWith('/v2.0/infrareds/hub/remotes'))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ remote_id: 'remote-1', category_id: 2, remote_name: 'Tele' }],
        }),
      };
    if (entry.url.endsWith('/v2.0/infrareds/hub/remotes/remote-1/keys'))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ key_id: 1, key: 'power', key_name: 'Power' }],
        }),
      };
    if (entry.url.endsWith('/v2.0/infrareds/hub/remotes/remote-1/raw/command'))
      return { ok: true, status: 200, json: async () => ({ success: true, result: true }) };
    throw new Error(`Unexpected mocked URL: ${entry.url}`);
  };
  try {
    const config = {
      client_id: 'client',
      client_secret: 'secret',
      api_url: 'https://openapi.tuyaeu.com',
      device_id: 'lock',
      user_id: 'uid-123',
    };
    assert.equal(
      await sendInfraredKey(config, {
        infraredId: 'hub',
        remoteId: 'remote-1',
        categoryId: 2,
        keyId: '1',
        key: 'power',
      }),
      true,
    );
    const command = requests.find((entry) => entry.url.endsWith('/raw/command'));
    assert.deepEqual(JSON.parse(command.body), { category_id: 2, key_id: 1, key: 'power' });
    await assert.rejects(
      sendInfraredKey(config, {
        infraredId: 'hub',
        remoteId: 'remote-1',
        categoryId: 2,
        keyId: '99',
        key: 'not-a-real-key',
      }),
      /does not exist|not exist|no existe/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
  }
});
