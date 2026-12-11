import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localizeWidgetContent, normalizeLanguage, translateText } from '../src/i18n.js';

test('language selection supports Spanish, English and French and safely defaults to Spanish', () => {
  assert.equal(normalizeLanguage('es'), 'es');
  assert.equal(normalizeLanguage('EN'), 'en');
  assert.equal(normalizeLanguage('fr'), 'fr');
  assert.equal(normalizeLanguage('unsupported'), 'es');
});

test('widget text follows the selected language without changing action identifiers', () => {
  const source = {
    components: [
      { type: 'text', variant: 'heading', text: 'DISPOSITIVOS TUYA' },
      {
        type: 'button',
        label: 'Desbloquear',
        action: { key: 'unlock_tuya_lock', params: { deviceId: 'actual-id' } },
      },
      {
        type: 'select',
        label: { en: 'Encender / activar', es: 'Encender / activar', fr: 'Encender / activar' },
      },
    ],
  };
  const english = localizeWidgetContent(source, 'en');
  assert.equal(english.components[0].text, 'TUYA DEVICES');
  assert.equal(english.components[1].label, 'Unlock');
  assert.equal(english.components[1].action.key, 'unlock_tuya_lock');
  assert.equal(english.components[1].action.params.deviceId, 'actual-id');
  assert.deepEqual(english.components[2].label, {
    en: 'Turn on / activate',
    es: 'Turn on / activate',
    fr: 'Turn on / activate',
  });
  assert.equal(source.components[0].text, 'DISPOSITIVOS TUYA');
});

test('localized action results use the selected language', () => {
  const result = localizeWidgetContent(
    { en: 'Unlock confirmed', es: 'Desbloqueo confirmado', fr: 'Deverrouillage confirme' },
    'fr',
  );
  assert.deepEqual(result, {
    en: 'Deverrouillage confirme',
    es: 'Deverrouillage confirme',
    fr: 'Deverrouillage confirme',
  });
});

test('dynamic device summaries translate labels but preserve the reported value', () => {
  assert.equal(translateText('Batería: 85%', 'en'), 'Battery: 85%');
  assert.equal(
    translateText('Mostrando 2 de 8 dispositivos.', 'fr'),
    'Affichage de 2 appareils sur 8.',
  );
});
