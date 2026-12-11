import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
test('manifest declares the Zakro integration and versioned GHCR image', () => {
  assert.equal(manifest.manifest_version, 1);
  assert.equal(manifest.type, 'device');
  assert.equal(manifest.name, 'Zakro Tuya Bluetooth Lock');
  assert.equal(manifest.version, packageJson.version);
  assert.equal(
    manifest.docker_image,
    `ghcr.io/zakrogaming/zakro-gladys-tuya-lock:${manifest.version}`,
  );
  assert.ok(manifest.description.en.length >= 10 && manifest.description.en.length <= 100);
  assert.ok(manifest.description.fr.length >= 10 && manifest.description.fr.length <= 100);
});
test('manifest declares all Tuya dashboard cards with valid short descriptions', () => {
  const keys = new Set(manifest.widgets.map((widget) => widget.key));
  for (const key of [
    'tuya_lock_card',
    'tuya_devices_overview',
    'tuya_lighting',
    'tuya_plugs',
    'tuya_fans',
    'tuya_air_quality',
    'tuya_security',
    'tuya_cameras',
    'tuya_ir_rf',
    'tuya_sensors',
    'tuya_buttons',
  ])
    assert.ok(keys.has(key), `missing widget: ${key}`);
  for (const widget of manifest.widgets) {
    assert.match(widget.key, /^[a-z0-9_]{2,32}$/);
    for (const description of Object.values(widget.description))
      assert.ok(
        description.length >= 1 && description.length <= 100,
        `${widget.key} description length ${description.length}`,
      );
  }
  const configKeys = new Set(manifest.config_schema.map((field) => field.key));
  for (const key of [
    'client_id',
    'client_secret',
    'api_url',
    'device_id',
    'user_id',
    'device_overrides_json',
    'poll_frequency',
  ])
    assert.ok(configKeys.has(key));
});
test('required user documentation exists and is not empty', async () => {
  for (const language of ['en', 'fr', 'es']) {
    const doc = await readFile(new URL(`../docs/${language}.md`, import.meta.url), 'utf8');
    assert.ok(doc.length >= 300, `docs/${language}.md must contain at least 300 characters`);
  }
});
