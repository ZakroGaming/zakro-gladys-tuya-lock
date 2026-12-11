import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStringToSign, createTuyaSignature } from '../src/tuyaCloud.js';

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
