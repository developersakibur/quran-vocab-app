import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require(path.join(process.cwd(), 'js/audio-download-manager.js'));

const Core = (globalThis as unknown as {
  AudioDownloadCore: Record<string, (...args: unknown[]) => unknown>;
}).AudioDownloadCore;

test('parseCacheAudioUrl recognizes both .opus and legacy .mp3 Tarteel Surah URLs and WBW word audio', () => {
  assert.deepEqual(
    Core.parseCacheAudioUrl('https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/001.opus'),
    { type: 'ayah', surah: 1, format: 'opus' }
  );
  assert.deepEqual(
    Core.parseCacheAudioUrl('https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/114.mp3'),
    { type: 'ayah', surah: 114, format: 'mp3' }
  );
  assert.deepEqual(
    Core.parseCacheAudioUrl('https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/039.opus?v=2'),
    { type: 'ayah', surah: 39, format: 'opus' }
  );
  assert.deepEqual(
    Core.parseCacheAudioUrl('https://audio.qurancdn.com/wbw/001_001_001.mp3'),
    { type: 'word', surah: 1, format: 'mp3' }
  );
  assert.equal(Core.parseCacheAudioUrl('https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/999.opus'), null);
  assert.equal(Core.parseCacheAudioUrl('https://example.com/other.mp3'), null);
});

test('supportsOpusAudio and getSurahAudioCandidateUrls select Opus when supported and MP3 fallback otherwise', () => {
  const opusProbe = { canPlayType: (m: string) => (m.includes('opus') ? 'probably' : '') };
  const legacyProbe = { canPlayType: (m: string) => (m.includes('mpeg') ? 'probably' : '') };

  assert.equal(Core.supportsOpusAudio(opusProbe), true);
  assert.equal(Core.supportsOpusAudio(legacyProbe), false);
  assert.equal(Core.getPreferredSurahAudioFormat(opusProbe), 'opus');
  assert.equal(Core.getPreferredSurahAudioFormat(legacyProbe), 'mp3');

  assert.deepEqual(Core.getSurahAudioCandidateUrls(39, 'opus'), [
    'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/039.opus',
    'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/039.mp3',
  ]);
  assert.deepEqual(Core.getSurahAudioCandidateUrls(39, 'mp3'), [
    'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/039.mp3',
    'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/039.opus',
  ]);
});

test('pickOfflineSurahPlaybackUrl prioritizes cached offline Opus, falls back to cached legacy MP3, and uses Opus online', () => {
  // 1. Newly downloaded Opus offline cache wins
  assert.deepEqual(
    Core.pickOfflineSurahPlaybackUrl({
      sNum: 112,
      segAudioUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      preferOpus: true,
      cachedFormats: { opus: true, mp3: true },
    }),
    {
      url: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/112.opus',
      fallbackUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      cachedFormat: 'opus',
      isOfflineCached: true,
    }
  );

  // 2. Legacy MP3 still cached offline works offline until deleted
  assert.deepEqual(
    Core.pickOfflineSurahPlaybackUrl({
      sNum: 112,
      segAudioUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      preferOpus: true,
      cachedFormats: { opus: false, mp3: true },
    }),
    {
      url: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      fallbackUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/112.opus',
      cachedFormat: 'mp3',
      isOfflineCached: true,
    }
  );

  // 3. After deletion (nothing cached offline), streams updated Opus online with MP3 fallback
  assert.deepEqual(
    Core.pickOfflineSurahPlaybackUrl({
      sNum: 112,
      segAudioUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      preferOpus: true,
      cachedFormats: { opus: false, mp3: false },
    }),
    {
      url: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/opus/112.opus',
      fallbackUrl: 'https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/112.mp3',
      cachedFormat: null,
      isOfflineCached: false,
    }
  );
});

test('estimateSurahFallbackBytes and reconcileManifestWithCacheScan accurately reflect Opus savings and deletions', () => {
  const opusEst = Core.estimateSurahFallbackBytes({ surah: 39, total_words: 1172 }, 'opus', 1628) as number;
  const mp3Est = Core.estimateSurahFallbackBytes({ surah: 39, total_words: 1172 }, 'mp3', 1628) as number;
  assert.ok(opusEst > 14_000_000 && opusEst < 16_000_000, `Expected Opus ~15.4MB, got ${opusEst}`);
  assert.ok(mp3Est > 25_000_000 && mp3Est < 27_000_000, `Expected MP3 ~26MB, got ${mp3Est}`);
  assert.ok(opusEst < mp3Est * 0.65);

  const initialManifest = Core.parseAudioManifest({
    version: 1,
    surahAudio: {
      1: { bytes: 744584, savedAt: 1000, format: 'mp3' },
      112: { bytes: 119778, savedAt: 2000, format: 'opus' },
    },
    wordAudio: {},
    reconciledAt: 1000,
  });

  // Simulate Surah 1 deleted from CacheStorage while Surah 112 Opus remains
  const res = Core.reconcileManifestWithCacheScan(
    initialManifest,
    {
      surahCounts: { 112: 1 },
      surahFormats: { 112: 'opus' },
      surahBytes: { 112: 119778 },
      wordCounts: {},
    },
    [
      { surah: 1, total_words: 29 },
      { surah: 112, total_words: 15 },
    ],
    5000
  ) as { manifest: { surahAudio: Record<string, { bytes: number; format?: string }> }; changed: boolean };

  assert.equal(res.changed, true);
  assert.equal(res.manifest.surahAudio[1], undefined);
  assert.equal(res.manifest.surahAudio[112].bytes, 119778);
  assert.equal(res.manifest.surahAudio[112].format, 'opus');
});

test('computeStreamPercent computes accurate live download percentages and guards edge cases', () => {
  assert.equal(Core.computeStreamPercent(0, 474713), 0);
  assert.equal(Core.computeStreamPercent(237356, 474713), 50);
  assert.equal(Core.computeStreamPercent(474713, 474713), 99);
  assert.equal(Core.computeStreamPercent(500000, 474713), 99);
  assert.equal(Core.computeStreamPercent(1024, 0), 0);
  assert.equal(Core.computeStreamPercent(-10, 474713), 0);
  assert.equal(Core.computeStreamPercent(NaN, NaN), 0);
});
