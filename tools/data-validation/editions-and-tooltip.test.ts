import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const QuranEditions = require(path.join(ROOT, 'js/quran-editions.js'));
const ReadingLayout = require(path.join(ROOT, 'js/reading-layout.js'));
const TafsirReader = require(path.join(ROOT, 'js/tafsir-reader.js'));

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

test('QuranEditions catalog includes all 7 Bengali translations and 5 Bengali tafsirs, plus dynamic registration', () => {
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

  const tafsirs = QuranEditions.getCatalog('tafsir');
  assert.equal(tafsirs.length, 5);
  assert.deepEqual(
    tafsirs.map((e: { id: string }) => e.id),
    [
      'bn_tafsir_kaseer',
      'bn_tafsir_fathul',
      'bn_tafsir_ahsanul',
      'bn_tafsir_zakaria',
      'bn_tafsir_mokhtasar',
    ]
  );

  for (const ed of tafsirs) {
    assert.ok(ed.title_bn && ed.sourceName && ed.sourceUrl && ed.provider);
    assert.ok(QuranEditions.PROVIDERS[ed.provider], `Missing tafsir provider ${ed.provider}`);
  }

  // Extensibility check: registering an extra tafsir keeps translations at 7
  assert.ok(QuranEditions.PROVIDERS['quran-com-tafsir']);
  assert.ok(QuranEditions.PROVIDERS['spa5k-tafsir']);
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

test('parseQuranComTafsirWithRanges & parseSpa5kTafsirSurahResponse handle grouped ranges and sanitize HTML', () => {
  // 1. Quran.com Fathul Majid pattern: preceding empty ayahs belong to the upcoming grouped commentary
  const qcomGrouped = QuranEditions.parseQuranComTafsirWithRanges({
    tafsirs: [
      { verse_key: '2:1', text: '<p>আলিফ-লাম-মীম।</p>' },
      { verse_key: '2:2', text: '<p>এ সেই কিতাব।</p>' },
      { verse_key: '2:3', text: '' },
      { verse_key: '2:4', text: '' },
      { verse_key: '2:5', text: '<p>৩-৫ নং আয়াতের তাফসীর।</p><p>দ্বিতীয় অনুচ্ছেদ।</p>' },
      { verse_key: '2:6', text: '' }, // trailing empty fallback attaches to 3-6 or previous
    ]
  });

  const a1 = QuranEditions.resolveTafsirForAyah(qcomGrouped, 1);
  assert.equal(a1?.isGrouped, false);
  assert.equal(a1?.text, 'আলিফ-লাম-মীম।');

  const a4 = QuranEditions.resolveTafsirForAyah(qcomGrouped, 4);
  assert.equal(a4?.isGrouped, true);
  assert.equal(a4?.fromAyah, 3);
  assert.equal(a4?.toAyah, 6);
  assert.ok(a4?.text.includes('৩-৫ নং আয়াতের তাফসীর।'));

  // 2. Clean 3-5 boundary when next ayah has its own text
  const qcomExact = QuranEditions.parseQuranComTafsirWithRanges({
    tafsirs: [
      { verse_key: '2:3', text: '' },
      { verse_key: '2:4', text: '' },
      { verse_key: '2:5', text: '<p>সম্মিলিত ব্যাখ্যা</p>' },
      { verse_key: '2:6', text: '<p>পরবর্তী একক আয়াত</p>' },
    ]
  });
  const exact4 = QuranEditions.resolveTafsirForAyah(qcomExact, 4);
  assert.equal(exact4?.isGrouped, true);
  assert.equal(exact4?.fromAyah, 3);
  assert.equal(exact4?.toAyah, 5);
  const exact6 = QuranEditions.resolveTafsirForAyah(qcomExact, 6);
  assert.equal(exact6?.isGrouped, false);
  assert.equal(exact6?.fromAyah, 6);

  // 3. spa5k consecutive identical texts (Ibn Kathir style) & XSS sanitization
  const spa5kParsed = QuranEditions.parseSpa5kTafsirSurahResponse([
    { surah: 2, ayah: 8, text: '<p>মুনাফিকদের বর্ণনা</p><script>evil()</script>' },
    { surah: 2, ayah: 9, text: '<p>মুনাফিকদের বর্ণনা</p>' },
    { surah: 2, ayah: 10, text: '<p>তাদের অন্তরে ব্যাধি রয়েছে।</p>' }
  ]);
  const s8 = QuranEditions.resolveTafsirForAyah(spa5kParsed, 8);
  const s9 = QuranEditions.resolveTafsirForAyah(spa5kParsed, 9);
  assert.equal(s8?.isGrouped, true);
  assert.equal(s8?.fromAyah, 8);
  assert.equal(s8?.toAyah, 9);
  assert.equal(s9?.fromAyah, 8);
  assert.equal(s8?.text.includes('<script>'), false);
  assert.equal(QuranEditions.resolveTafsirForAyah(spa5kParsed, 10)?.isGrouped, false);
});

test('QuranEditions Tafsir selection defaults to all 5 verified tafsirs and enforces minimum 1', () => {
  setupMockLocalStorage();

  const defaults = QuranEditions.getSelectedTafsirIds();
  assert.deepEqual(defaults, [
    'bn_tafsir_kaseer',
    'bn_tafsir_fathul',
    'bn_tafsir_ahsanul',
    'bn_tafsir_zakaria',
    'bn_tafsir_mokhtasar',
  ]);

  // Remove down to 1, then ensure removing last fails with minimum_one
  QuranEditions.setSelectedTafsirIds(['bn_tafsir_fathul']);
  assert.deepEqual(QuranEditions.getSelectedTafsirIds(), ['bn_tafsir_fathul']);

  const minErr = QuranEditions.toggleTafsirSelection('bn_tafsir_fathul');
  assert.equal(minErr.ok, false);
  assert.equal(minErr.reason, 'minimum_one_tafsir');

  // Toggle another on -> both stored in catalog order
  const added = QuranEditions.toggleTafsirSelection('bn_tafsir_kaseer');
  assert.equal(added.ok, true);
  assert.deepEqual(added.selected, ['bn_tafsir_kaseer', 'bn_tafsir_fathul']);
});

test('TafsirReader navigates accurately across Surah boundaries and escapes prose safely', () => {
  const surahsMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/surahs-meta.json'), 'utf8'));

  // Very first ayah of Quran (1:1)
  const first = TafsirReader.getAdjacentAyahRef(1, 1, surahsMeta);
  assert.equal(first.prev, null);
  assert.deepEqual(first.next, { surah: 1, ayah: 2 });

  // End of Al-Fatihah (1:7) -> next jumps to 2:1
  const endFatihah = TafsirReader.getAdjacentAyahRef(1, 7, surahsMeta);
  assert.deepEqual(endFatihah.prev, { surah: 1, ayah: 6 });
  assert.deepEqual(endFatihah.next, { surah: 2, ayah: 1 });

  // Start of Al-Baqarah (2:1) -> prev jumps back to 1:7
  const startBaqarah = TafsirReader.getAdjacentAyahRef(2, 1, surahsMeta);
  assert.deepEqual(startBaqarah.prev, { surah: 1, ayah: 7 });
  assert.deepEqual(startBaqarah.next, { surah: 2, ayah: 2 });

  // Very last ayah of Quran (114:6)
  const last = TafsirReader.getAdjacentAyahRef(114, 6, surahsMeta);
  assert.deepEqual(last.prev, { surah: 114, ayah: 5 });
  assert.equal(last.next, null);

  // Grouped notice text
  assert.equal(
    TafsirReader.resolveGroupBannerText({ isGrouped: true, fromAyah: 3, toAyah: 5 }),
    'এই ব্যাখ্যাটি আয়াত ৩–৫ পর্যন্ত সম্মিলিত তাফসীর'
  );
  assert.equal(TafsirReader.resolveGroupBannerText({ isGrouped: false, fromAyah: 1, toAyah: 1 }), '');

  // Safe paragraph HTML formatting
  const safeHtml = TafsirReader.formatTafsirParagraphsHtml('<img src=x onerror=alert(1)>\n\nদ্বিতীয় অনুচ্ছেদ');
  assert.ok(safeHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(safeHtml.includes('<p class="tafsir-para">দ্বিতীয় অনুচ্ছেদ</p>'));
});

