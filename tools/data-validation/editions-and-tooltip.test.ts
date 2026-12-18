import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const QuranEditions = require(path.join(ROOT, 'js/quran-editions.js'));
const ReadingLayout = require(path.join(ROOT, 'js/reading-layout.js'));

function setupMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  return store;
}

test('QuranEditions catalog includes all 7 Bengali translations and supports registering future tafsirs', () => {
  const translations = QuranEditions.getCatalog('translation');
  assert.equal(translations.length, 7);

  const ids = translations.map((e: { id: string }) => e.id);
  assert.deepEqual(ids, [
    'bn_muhiuddin',
    'bn_taisirul',
    'bn_mujibur',
    'bn_zakaria',
    'bn_rawai',
    'bn_hoque',
    'bn_rowwad',
  ]);

  for (const ed of translations) {
    assert.ok(ed.title_bn && ed.sourceName && ed.sourceUrl && ed.provider);
    assert.ok(QuranEditions.PROVIDERS[ed.provider], `Missing provider adapter ${ed.provider}`);
  }

  // Extensibility check: future tafsir adapter exists and registers cleanly without mutating translations
  assert.ok(QuranEditions.PROVIDERS['quran-com-tafsir']);
  assert.ok(QuranEditions.PROVIDERS['local-json']);

  const tafsir = QuranEditions.registerEdition({
    id: 'test_bn_tafsir_sample',
    kind: 'tafsir',
    title_bn: 'নমুনা তাফসীর',
    subtitle_bn: 'টেস্ট',
    provider: 'quran-com-tafsir',
    resourceId: 164,
    sourceName: 'Quran.com Tafsir API',
    sourceUrl: 'https://api.quran.com/api/v4/tafsirs/164/by_chapter/{surah}',
  });
  assert.equal(tafsir.kind, 'tafsir');
  assert.equal(QuranEditions.getCatalog('translation').length, 7);
  assert.ok(QuranEditions.getCatalog('tafsir').some((e: { id: string }) => e.id === 'test_bn_tafsir_sample'));
});

test('QuranEditions cleanTranslationText & splitFullQuranFlatVersesToSurahs normalize all formats cleanly', () => {
  assert.equal(
    QuranEditions.cleanTranslationText('১. সকল ‘হাম্‌দ’ [১] আল্লাহ্‌র [২] , যিনি সৃষ্টিকুলের [৩] রব <sup foot_note="9">9</sup> ।'),
    'সকল ‘হাম্‌দ’ আল্লাহ্‌র, যিনি সৃষ্টিকুলের রব।'
  );

  assert.equal(
    QuranEditions.sanitizeTafsirHtml('<p>প্রথম অংশ</p><script>alert(1)</script><p onclick="evil()">দ্বিতীয় অংশ</p>'),
    'প্রথম অংশ\n\nদ্বিতীয় অংশ'
  );

  const surahsMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/surahs-meta.json'), 'utf8'));
  const totalExpected = surahsMeta.reduce((sum: number, s: { total_ayahs: number }) => sum + s.total_ayahs, 0);
  assert.equal(totalExpected, 6236);

  const fakeFlat = Array.from({ length: 6236 }, (_v, i) => ({
    text: `আয়াত ${i + 1} [১]`
  }));
  const mapped = QuranEditions.splitFullQuranFlatVersesToSurahs(fakeFlat, surahsMeta, 'translation');
  assert.equal(mapped.size, 114);
  assert.equal(Object.keys(mapped.get(1)).length, 7);
  assert.equal(Object.keys(mapped.get(2)).length, 286);
  assert.equal(Object.keys(mapped.get(114)).length, 6);
  assert.equal(mapped.get(1)['1'], 'আয়াত 1');
  assert.equal(mapped.get(2)['1'], 'আয়াত 8');

  const quranComSurah = QuranEditions.parseQuranComSurahResponse({
    translations: [
      { text: 'প্রথম আয়াত [১]' },
      { text: 'দ্বিতীয় আয়াত' }
    ]
  });
  assert.deepEqual(quranComSurah, { '1': 'প্রথম আয়াত', '2': 'দ্বিতীয় আয়াত' });

  const quranEncSurah = QuranEditions.parseQuranEncSurahResponse({
    result: [
      { aya: '1', translation: 'আলিফ-লাম-মীম।[১]' },
      { aya: '2', translation: 'এ সেই কিতাব [২]।' }
    ]
  });
  assert.deepEqual(quranEncSurah, { '1': 'আলিফ-লাম-মীম।', '2': 'এ সেই কিতাব।' });
});

test('QuranEditions supports selecting 1 up to all 7 translations and prevents empty selection', () => {
  setupMockLocalStorage();

  assert.deepEqual(QuranEditions.getSelectedTranslationIds(), ['bn_muhiuddin']);

  // Cannot deselect the very last translation
  const minCheck = QuranEditions.toggleTranslationSelection('bn_muhiuddin');
  assert.equal(minCheck.ok, false);
  assert.equal(minCheck.reason, 'minimum_one');

  // Multi-select several or all 7
  const allIds = QuranEditions.getCatalog('translation').map((e: { id: string }) => e.id);
  const savedAll = QuranEditions.setSelectedTranslationIds(allIds);
  assert.equal(savedAll.length, 7);
  assert.deepEqual(QuranEditions.getSelectedTranslationIds(), allIds);

  // Toggle one off cleanly while keeping remaining 6
  const afterToggle = QuranEditions.toggleTranslationSelection('bn_hoque');
  assert.equal(afterToggle.ok, true);
  assert.equal(afterToggle.selected.length, 6);
  assert.equal(afterToggle.selected.includes('bn_hoque'), false);
});

test('computeTooltipPosition keeps arrow strictly inside flat border bounds on extreme left & right edges', () => {
  // 1. Narrow tooltip (56px wide) on extreme RIGHT edge of 390px viewport
  const narrowRight = ReadingLayout.computeTooltipPosition({
    wordRect: { left: 364, right: 386, top: 240, bottom: 280, width: 22, height: 40 },
    tooltipWidth: 56,
    tooltipHeight: 40,
    viewportWidth: 390,
    viewportHeight: 844,
    topbarBottom: 64,
  });
  assert.ok(narrowRight.left >= 12);
  assert.ok(narrowRight.left + 56 <= 390 - 12);
  assert.ok(narrowRight.arrowLeft >= 16, `arrowLeft ${narrowRight.arrowLeft} collided with left corner`);
  assert.ok(narrowRight.arrowLeft <= 56 - 16, `arrowLeft ${narrowRight.arrowLeft} collided with right corner`);

  // 2. Narrow tooltip (56px wide) on extreme LEFT edge of 390px viewport
  const narrowLeft = ReadingLayout.computeTooltipPosition({
    wordRect: { left: 4, right: 26, top: 240, bottom: 280, width: 22, height: 40 },
    tooltipWidth: 56,
    tooltipHeight: 40,
    viewportWidth: 390,
    viewportHeight: 844,
    topbarBottom: 64,
  });
  assert.equal(narrowLeft.left, 12);
  assert.ok(narrowLeft.arrowLeft >= 16);
  assert.ok(narrowLeft.arrowLeft <= 56 - 16);

  // 3. Wide tooltip (230px wide) on extreme LEFT and RIGHT edges
  const wideRight = ReadingLayout.computeTooltipPosition({
    wordRect: { left: 362, right: 384, top: 240, bottom: 280, width: 22, height: 40 },
    tooltipWidth: 230,
    tooltipHeight: 44,
    viewportWidth: 390,
    viewportHeight: 844,
    topbarBottom: 64,
  });
  assert.equal(wideRight.left, 390 - 230 - 12);
  assert.ok(wideRight.arrowLeft >= 16);
  assert.ok(wideRight.arrowLeft <= 230 - 16);
});
