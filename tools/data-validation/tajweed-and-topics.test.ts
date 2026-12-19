import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const TajweedEngine = require(path.join(ROOT, 'js/tajweed-engine.js'));
const BookmarkFolders = require(path.join(ROOT, 'js/bookmark-folders.js'));

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}

test('TajweedEngine preserves 100% exact Uthmani characters across Surah Al-Fatiha & Al-Ikhlas', () => {
  for (const surahNum of [1, 112]) {
    const raw = fs.readFileSync(path.join(ROOT, `data/surah-content/${surahNum}.json`), 'utf8');
    const surah = JSON.parse(raw);
    for (const ayah of surah.ayahs) {
      const fullHtml = TajweedEngine.highlightTajweedHtml(ayah.arabic);
      assert.equal(
        stripHtmlTags(fullHtml),
        ayah.arabic,
        `Full ayah ${ayah.verse_key} text mutated by Tajweed highlighter`
      );

      const words = ayah.words || [];
      for (let i = 0; i < words.length; i++) {
        const nextAr = words[i + 1] ? words[i + 1].arabic : '';
        const wordHtml = TajweedEngine.highlightTajweedHtml(words[i].arabic, nextAr);
        assert.equal(
          stripHtmlTags(wordHtml),
          words[i].arabic,
          `Word ${words[i].key} text mutated by Tajweed highlighter`
        );
      }
    }
  }
});

test('TajweedEngine detects Ghunnah, Qalqalah, Madd, Silent Hamzat Wasl, Iqlab, Idgham & Ikhfa', () => {
  // Ghunnah on Noon/Meem with Shaddah
  assert.match(TajweedEngine.highlightTajweedHtml('إِنَّ'), /class="tj-ghunnah"/);
  assert.match(TajweedEngine.highlightTajweedHtml('ثُمَّ'), /class="tj-ghunnah"/);

  // Qalqalah on ق ط ب ج د with sukoon (both standard 0652 and Uthmani 06E1)
  assert.match(TajweedEngine.highlightTajweedHtml('لَمۡ يَلِدۡ'), /class="tj-qalqalah"/);
  assert.match(TajweedEngine.highlightTajweedHtml('خَلَقْ'), /class="tj-qalqalah"/);

  // Maddah
  assert.match(TajweedEngine.highlightTajweedHtml('ٱلضَّآلِّينَ'), /class="tj-madd"/);

  // Silent Hamzat Wasl
  assert.match(TajweedEngine.highlightTajweedHtml('ٱللَّهِ'), /class="tj-silent"/);

  // Iqlab (Noon Sakinah before Ba)
  assert.match(TajweedEngine.highlightTajweedHtml('مِن بَعۡدِ'), /class="tj-iqlab"/);

  // Idgham (Noon Sakinah before ي/ر/م/ل/و/ن)
  assert.match(TajweedEngine.highlightTajweedHtml('مِن رَّبِّهِمۡ'), /class="tj-idgham"/);

  // Ikhfa (Noon Sakinah before ت/ك/ف etc.)
  assert.match(TajweedEngine.highlightTajweedHtml('مِن تَحۡتِهَا'), /class="tj-ikhfa"/);
});

test('data/topics-index.json has 14 verified topics and every verse exists in surah-content', () => {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/topics-index.json'), 'utf8'));
  assert.ok(Array.isArray(doc.topics));
  assert.equal(doc.topics.length, 14);

  const surahCache = new Map<number, Set<number>>();
  let totalVerses = 0;

  for (const topic of doc.topics) {
    assert.ok(topic.id && topic.title_bn);
    assert.ok(Array.isArray(topic.verses) && topic.verses.length > 0);
    const seen = new Set<string>();
    for (const vk of topic.verses) {
      assert.ok(!seen.has(vk), `Duplicate verse ${vk} in topic ${topic.id}`);
      seen.add(vk);
      const [sStr, aStr] = String(vk).split(':');
      const sNum = Number(sStr);
      const aNum = Number(aStr);
      if (!surahCache.has(sNum)) {
        const sData = JSON.parse(fs.readFileSync(path.join(ROOT, `data/surah-content/${sNum}.json`), 'utf8'));
        surahCache.set(sNum, new Set(sData.ayahs.map((a: { ayah: number }) => Number(a.ayah))));
      }
      assert.ok(surahCache.get(sNum)!.has(aNum), `Verse ${vk} in topic ${topic.id} not found`);
      totalVerses++;
    }
  }
  assert.ok(totalVerses >= 150, `Expected >= 150 curated verses, got ${totalVerses}`);
});

test('BookmarkFolders supports folder CRUD, word assignments, filtering, and counts', () => {
  // In-memory localStorage mock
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

  const initial = BookmarkFolders.getFolders();
  assert.equal(initial.length, 3);

  const created = BookmarkFolders.createFolder('রমযান');
  assert.equal(created.ok, true);
  assert.equal(created.folder.name, 'রমযান');

  // Duplicate name rejected
  const dup = BookmarkFolders.createFolder('রমযান');
  assert.equal(dup.ok, false);

  // Assign words
  assert.equal(BookmarkFolders.toggleWordInFolder('1:1:1', created.folder.id), true);
  assert.equal(BookmarkFolders.toggleWordInFolder('1:1:2', 'difficult'), true);

  const sampleBookmarks = [
    { word_id: '1:1:1', arabic: 'بِسۡمِ', meaning_bn: 'নামে' },
    { word_id: '1:1:2', arabic: 'ٱللَّهِ', meaning_bn: 'আল্লাহর' },
    { word_id: '1:1:3', arabic: 'ٱلرَّحۡمَـٰنِ', meaning_bn: 'পরম করুণাময়' },
  ];

  const counts = BookmarkFolders.countWordsPerFolder(sampleBookmarks);
  assert.equal(counts.all, 3);
  assert.equal(counts[created.folder.id], 1);
  assert.equal(counts.difficult, 1);

  const filtered = BookmarkFolders.filterBookmarksByFolder(sampleBookmarks, created.folder.id);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].word_id, '1:1:1');

  // Deleting system folder is rejected; deleting custom folder succeeds and cleans assignments
  assert.equal(BookmarkFolders.deleteFolder('difficult'), false);
  assert.equal(BookmarkFolders.deleteFolder(created.folder.id), true);
  assert.deepEqual(BookmarkFolders.getWordFolderIds('1:1:1'), []);
});

test('ReadingLayout persists Card/Normal mode, classifies taps, and clamps tooltips inside viewport', () => {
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

  const ReadingLayout = require(path.join(ROOT, 'js/reading-layout.js'));

  assert.equal(ReadingLayout.getLayout(), 'card');
  assert.equal(ReadingLayout.isNormalMode(), false);

  ReadingLayout.setLayout('normal');
  assert.equal(ReadingLayout.getLayout(), 'normal');
  assert.equal(ReadingLayout.isNormalMode(), true);

  // Unknown values fall back safely to 'card'
  ReadingLayout.setLayout('invalid-mode');
  assert.equal(ReadingLayout.getLayout(), 'card');

  // Tap classification: single vs fast double tap vs click detail >= 2
  assert.equal(ReadingLayout.classifyWordTap(0, 1000, 1), 'single');
  assert.equal(ReadingLayout.classifyWordTap(1000, 1220, 1), 'double');
  assert.equal(ReadingLayout.classifyWordTap(1000, 1500, 1), 'single');
  assert.equal(ReadingLayout.classifyWordTap(1000, 1500, 2), 'double');

  // Tooltip clamping near right edge and near topbar
  const nearTopRight = ReadingLayout.computeTooltipPosition({
    wordRect: { left: 340, right: 382, top: 70, bottom: 108, width: 42, height: 38 },
    tooltipWidth: 180,
    tooltipHeight: 48,
    viewportWidth: 390,
    viewportHeight: 844,
    topbarBottom: 64,
  });
  assert.equal(nearTopRight.placement, 'bottom');
  assert.ok(nearTopRight.left + 180 <= 390 - 12);
  assert.ok(nearTopRight.left >= 12);

  // Tooltip placed above when sufficient room exists
  const middleWord = ReadingLayout.computeTooltipPosition({
    wordRect: { left: 160, right: 220, top: 260, bottom: 300, width: 60, height: 40 },
    tooltipWidth: 140,
    tooltipHeight: 46,
    viewportWidth: 390,
    viewportHeight: 844,
    topbarBottom: 64,
  });
  assert.equal(middleWord.placement, 'top');
  assert.ok(middleWord.top < 260);

  // Hide-meanings persistence
  assert.equal(ReadingLayout.getHideMeanings(), false);
  ReadingLayout.setHideMeanings(true);
  assert.equal(ReadingLayout.getHideMeanings(), true);
  assert.equal(store.get(ReadingLayout.HIDE_MEANINGS_KEY), '1');
  ReadingLayout.setHideMeanings(false);
  assert.equal(ReadingLayout.getHideMeanings(), false);
});

test('TajweedEngine persists enabled state across localStorage reads', () => {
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

  assert.equal(TajweedEngine.isEnabled(), false);
  TajweedEngine.setEnabled(true);
  assert.equal(TajweedEngine.isEnabled(), true);
  TajweedEngine.setEnabled(false);
  assert.equal(TajweedEngine.isEnabled(), false);
});

function collectSelectorsUsingVar(css: string, varName: string): string[] {
  const lines = css.split('\n');
  const selectors: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(varName)) continue;
    let openIdx = -1;
    for (let j = i; j >= Math.max(0, i - 15); j--) {
      if (lines[j].includes('{')) {
        openIdx = j;
        break;
      }
    }
    if (openIdx === -1) {
      selectors.push('');
      continue;
    }
    const selParts: string[] = [];
    for (let k = openIdx; k >= Math.max(0, openIdx - 6); k--) {
      const trimmed = lines[k].trim();
      if (!trimmed || trimmed === '}' || trimmed.startsWith('/*')) break;
      selParts.unshift(trimmed);
      if (!trimmed.endsWith(',') && k < openIdx && !lines[k + 1].trim().startsWith(',')) {
        // Keep walking only if the previous line ended with a comma
        if (k === 0 || !lines[k - 1].trim().endsWith(',')) break;
      }
    }
    selectors.push(selParts.join(' '));
  }

  return selectors;
}

test('CSS --arabic-scale applies strictly inside Surah view (#view-ayahs) and sidebar preview', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
  const selectors = collectSelectorsUsingVar(css, '--arabic-scale');

  const allowedExact = new Set([
    '#view-ayahs .word-token-ar {',
    '#view-ayahs.reading-layout-normal .word-token-ar {',
    '.sidebar-font-preview-ar {',
  ]);

  assert.equal(
    selectors.length,
    allowedExact.size,
    `Expected exactly ${allowedExact.size} --arabic-scale rules, got ${selectors.length}: ${selectors.join(' | ')}`
  );
  for (const sel of selectors) {
    assert.ok(allowedExact.has(sel), `Unexpected selector scaling with --arabic-scale: ${sel}`);
  }
});

test('CSS --bangla-scale applies strictly to Surah view (#view-ayahs), Tafsir single page (#view-tafsir), tooltip, and sidebar preview', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
  const selectors = collectSelectorsUsingVar(css, '--bangla-scale');

  const allowedExact = new Set([
    '#view-ayahs .word-token-bn {',
    '#view-ayahs .ayah-translation-box, #view-tafsir .ayah-translation-box {',
    '.sidebar-font-preview-bn {',
    '.word-meaning-tooltip {',
    '#view-ayahs .ayah-translation-box-text, #view-tafsir .ayah-translation-box-text {',
    '#view-ayahs .ayah-translation-box .ayah-trans-missing, #view-tafsir .ayah-translation-box .ayah-trans-missing {',
    '.tafsir-acc-prose {',
  ]);

  assert.ok(selectors.length >= allowedExact.size, 'Expected all scoped --bangla-scale rules to be present');
  for (const sel of selectors) {
    assert.ok(allowedExact.has(sel), `Unexpected selector scaling with --bangla-scale: ${sel}`);
  }
});
