import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('manifest declares the Zakro lock integration and versioned GHCR image', () => {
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

test('manifest includes device discovery options and short widget descriptions', async () => {
  const keys = new Set(manifest.config_schema.map((field) => field.key));
  for (const key of [
    'client_id',
    'client_secret',
    'api_url',
    'device_id',
    'user_id',
    'device_overrides_json',
    'poll_frequency',
  ]) {
    assert.ok(keys.has(key));
  }
  assert.ok(manifest.widgets.length >= 2);
  for (const widget of manifest.widgets) {
    for (const description of Object.values(widget.description)) {
      assert.ok(
        description.length >= 1 && description.length <= 100,
        `widget description too long: ${description}`,
      );
    }
  }
  const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(source, /onAction\('test_connection'/);
});

test('required user documentation exists and is not empty', async () => {
  for (const language of ['en', 'fr', 'es']) {
    const doc = await readFile(new URL(`../docs/${language}.md`, import.meta.url), 'utf8');
    assert.ok(doc.length >= 300, `docs/${language}.md must contain at least 300 characters`);
  }
});
