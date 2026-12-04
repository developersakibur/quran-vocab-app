import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  hasUnbalancedQuotes,
  normalizeArabicForSearch,
  repairInvertedAyahSegments,
  stripArabicDiacritics,
  stripUtf8Bom,
  validateAyahSegments,
  validateWordKey,
} from './quran-normalizer';
import { runQuranDataAudit } from './validate-quran-data';

test('stripUtf8Bom detects and removes leading U+FEFF without altering valid JSON', () => {
  const withBom = '\uFEFF{"surah":1}';
  const res1 = stripUtf8Bom(withBom);
  assert.equal(res1.hasBom, true);
  assert.equal(res1.content, '{"surah":1}');

  const clean = '{"surah":1}';
  const res2 = stripUtf8Bom(clean);
  assert.equal(res2.hasBom, false);
  assert.equal(res2.content, clean);
});

test('Arabic normalization strips diacritics and unifies letter forms without mutating original text', () => {
  const original = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ';
  const stripped = stripArabicDiacritics(original);
  const normalized = normalizeArabicForSearch(original);

  // Original remains untouched
  assert.equal(original, 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ');
  assert.equal(stripped.includes('ِ'), false);
  assert.equal(normalized, 'بسم الله الرحمن');

  // Alef Maksura, Ta Marbuta, and Tatweel normalization
  assert.equal(normalizeArabicForSearch('هُدًى'), normalizeArabicForSearch('هدي'));
  assert.equal(normalizeArabicForSearch('رَحْمَةٌ'), normalizeArabicForSearch('رحمه'));
  assert.equal(normalizeArabicForSearch('اللــــه'), 'الله');
});

test('validateWordKey enforces SURAH:AYAH:POSITION strictly', () => {
  assert.equal(validateWordKey('1:1:1', 1, 1, 1), true);
  assert.equal(validateWordKey('2:255:50', 2, 255, 50), true);
  assert.equal(validateWordKey('1:1:2', 1, 1, 1), false);
  assert.equal(validateWordKey('1:1', 1, 1, 1), false);
});

test('hasUnbalancedQuotes flags stray quotes while allowing balanced pairs', () => {
  assert.equal(hasUnbalancedQuotes('"নেই'), true);
  assert.equal(hasUnbalancedQuotes('"নেই"'), false);
  assert.equal(hasUnbalancedQuotes('সকল প্রশংসা'), false);
});

test('repairInvertedAyahSegments fixes all three real timestamp inversion patterns cleanly', () => {
  // Pattern 1: First segment starts after its end; timestamp_from precedes end
  const p1 = repairInvertedAyahSegments({
    timestamp_from: 669075,
    timestamp_to: 688549,
    segments: [
      [1, 670065, 669742],
      [2, 669742, 670802],
    ],
  });
  assert.equal(p1.changes, 1);
  assert.deepEqual(p1.repaired.segments[0], [1, 669075, 669742]);
  assert.equal(validateAyahSegments(p1.repaired, 2).length, 0);

  // Pattern 2: Duplicate negative tail segment for same word
  const p2 = repairInvertedAyahSegments({
    timestamp_from: 610970,
    timestamp_to: 645450,
    segments: [
      [20, 638793, 641053],
      [20, 641053, 640855],
      [21, 640855, 642135],
    ],
  });
  assert.equal(p2.changes, 1);
  assert.equal(p2.repaired.segments.length, 2);
  assert.deepEqual(p2.repaired.segments[0], [20, 638793, 640855]);
  assert.equal(validateAyahSegments(p2.repaired, 21).length, 0);

  // Pattern 3: Mid-ayah overshoot where prev.end > next.start
  const p3 = repairInvertedAyahSegments({
    timestamp_from: 715233,
    timestamp_to: 728392,
    segments: [
      [1, 716395, 717095],
      [2, 717095, 716380],
      [3, 716380, 717222],
    ],
  });
  assert.equal(p3.changes, 1);
  const errs = validateAyahSegments(p3.repaired, 3).filter((i) => i.severity === 'ERROR');
  assert.equal(errs.length, 0);
});

test('live repository dataset passes full integrity audit with zero blocking errors', () => {
  const report = runQuranDataAudit(path.resolve(process.cwd()));
  assert.equal(report.stats.surahMetaCount, 114);
  assert.equal(report.stats.surahContentFiles, 114);
  assert.equal(report.stats.totalAyahs, 6236);
  assert.equal(report.stats.totalWords, 77429);
  assert.equal(report.stats.duplicateWordKeys, 0);
  assert.equal(report.stats.invalidWordKeys, 0);
  assert.equal(report.stats.frequencyIndexTokenSum, 77429);
  assert.equal(report.stats.wordSummariesEntries, 77429);
  assert.equal(report.stats.segmentFiles, 114);
  assert.equal(report.stats.segmentAyahs, 6236);
  assert.equal(
    report.stats.errorCount,
    0,
    `Expected 0 blocking errors, found ${report.stats.errorCount}: ${JSON.stringify(
      report.issues.filter((i) => i.severity === 'ERROR').slice(0, 5)
    )}`
  );
});
