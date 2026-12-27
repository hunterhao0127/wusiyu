import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createReadingSettingsRecord,
  hasLegacyReaderSettings,
  normalizeReaderSettings,
  readingProgress,
  sameReaderSettings,
} from '../../shared/core/reader/settings.js';
import { exportBackup, mergeBackup, parseBackup } from '../../shared/core/sync/backup.js';

test('reader settings normalize platform-independent display rules', () => {
  assert.deepEqual(normalizeReaderSettings({
    theme: 'dark', readingMode: 'scroll', twoColumn: true,
    fontSize: 99, lineHeight: 0, pageMargin: 31, paragraphSpacing: -2,
  }), {
    theme: 'dark', fontSize: 28, lineHeight: 1.4, wordbookTheme: 'classic',
    readingMode: 'scroll', twoColumn: true, pageMargin: 31, paragraphSpacing: 0,
  });
});

test('reader settings record and progress use stable shared shapes', () => {
  const record = createReadingSettingsRecord({ readingMode: 'scroll' }, { now: 123, deviceId: 'web' });
  assert.equal(record.id, 'reading-settings:default');
  assert.equal(record.payload.readingMode, 'scroll');
  assert.equal(readingProgress(4, 9), 0.5);
  assert.equal(readingProgress(8, 9), 1);
});

test('fresh defaults do not shadow restored settings or refresh unchanged settings', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null };
  assert.equal(hasLegacyReaderSettings(storage), false);
  const migrated = parseBackup({ format: 'wusiyu-learning-backup', version: 1,
    data: { settings: hasLegacyReaderSettings(storage) ? normalizeReaderSettings() : null } }, { now: 200, deviceId: 'fresh' });
  assert.deepEqual(migrated, []);
  assert.equal(sameReaderSettings(normalizeReaderSettings(), undefined), true);
  const saved = createReadingSettingsRecord({ fontSize: 22, pageMargin: 28, twoColumn: true }, { now: 100, deviceId: 'old' });
  const restored = mergeBackup(migrated, exportBackup([saved], { deviceId: 'old' }), { now: 200, deviceId: 'fresh' });
  assert.deepEqual(restored, [saved]);
  assert.equal(sameReaderSettings({ ...saved.payload }, restored[0].payload), true);
  assert.equal(sameReaderSettings({ ...saved.payload, fontSize: 24 }, restored[0].payload), false);
  values.set('wusiyu_fontSize', '18');
  assert.equal(hasLegacyReaderSettings(storage), true);
});
