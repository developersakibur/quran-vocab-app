/* ============================================================
   QURAN EDITIONS ENGINE (MULTI-TRANSLATION & FUTURE TAFSIR)
   ------------------------------------------------------------
   Unified, offline-first registry for Bengali Quran translations
   with extensible provider adapters designed for future Tafsir
   integrations.

   HOW TO ADD A FUTURE TAFSIR (বা ভবিষ্যতে নতুন অনুবাদ/তাফসির যোগ):
   1. Add an entry inside `EDITIONS_CATALOG` with:
      - `id`: unique slug (e.g. 'bn_tafsir_zakaria')
      - `kind`: 'tafsir'   (use 'translation' for translations)
      - `provider`: 'quran-com-tafsir' | 'local-json' | 'quran-com-translation' | ...
      - `resourceId` or `urlTemplate` + `title_bn`, `subtitle_bn`, `sourceName`, `sourceUrl`
   2. That's it! Indexing, IndexedDB offline caching (`QuranEditionsDB`),
      batch download queue, storage sizing, and `loadSurahEdition()`
      all work automatically for both `kind: 'translation'` and `kind: 'tafsir'`.
   ============================================================ */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.QuranEditions = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  const DB_NAME = 'QuranEditionsDB';
  const DB_VERSION = 1;
  const SELECTION_STORAGE_KEY = 'quran-selected-translations-v1';
  const TAFSIR_SELECTION_STORAGE_KEY = 'quran-selected-tafsirs-v1';
  const META_INDEX_STORAGE_KEY = 'quran-edition-download-index-v1';
  const DEFAULT_TRANSLATION_ID = 'bn_muhiuddin';
  const TOTAL_QURAN_AYAHS = 6236;
  const TOTAL_SURAHS = 114;

  const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

  function toBn(val) {
    return String(val ?? '').replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytesBn(bytes) {
    const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    if (safe === 0) return '০ কেবি';
    const kb = safe / 1024;
    if (kb < 1024) return `${toBn(Math.max(1, Math.round(kb)))} কেবি`;
    const mb = safe / (1024 * 1024);
    return `${toBn(mb >= 10 ? mb.toFixed(1) : mb.toFixed(2))} এমবি`;
  }

  // ============================================================
  // EXTENSIBLE EDITIONS CATALOG (7 VERIFIED BENGALI TRANSLATIONS)
  // ============================================================
  const EDITIONS_CATALOG = [
    {
      id: 'bn_muhiuddin',
      kind: 'translation',
      language: 'bn',
      title_bn: 'মাওলানা মুহিউদ্দীন খান',
      subtitle_bn: 'ঐতিহ্যবাহী ও বহুল পঠিত ধ্রুপদী অনুবাদ',
      provider: 'built-in',
      isBuiltIn: true,
      sourceName: 'বিল্ট-ইন অফলাইন ডাটাবেস',
      sourceUrl: 'data/surah-content/{surah}.json',
      estimatedBytes: 1850000
    },
    {
      id: 'bn_taisirul',
      kind: 'translation',
      language: 'bn',
      title_bn: 'তাইসীরুল কুরআন',
      subtitle_bn: 'তাওহীদ পাবলিকেশন · সহজ ও সাবলীল আধুনিক বাংলা',
      provider: 'quran-com-translation',
      resourceId: 161,
      isBuiltIn: false,
      sourceName: 'Quran.com API v4',
      sourceUrl: 'https://api.quran.com/api/v4/quran/translations/161',
      surahUrlTemplate: 'https://api.quran.com/api/v4/quran/translations/161?chapter_number={surah}',
      estimatedBytes: 1650000
    },
    {
      id: 'bn_mujibur',
      kind: 'translation',
      language: 'bn',
      title_bn: 'শাইখ মুজিবুর রহমান',
      subtitle_bn: 'দারুসসালাম পাবলিকেশন · স্পষ্ট ও প্রামাণ্য অনুবাদ',
      provider: 'quran-com-translation',
      resourceId: 163,
      isBuiltIn: false,
      sourceName: 'Quran.com API v4',
      sourceUrl: 'https://api.quran.com/api/v4/quran/translations/163',
      surahUrlTemplate: 'https://api.quran.com/api/v4/quran/translations/163?chapter_number={surah}',
      estimatedBytes: 1620000
    },
    {
      id: 'bn_zakaria',
      kind: 'translation',
      language: 'bn',
      title_bn: 'ড. আবু বকর মুহাম্মাদ যাকারিয়া',
      subtitle_bn: 'কিং ফাহাদ কমপ্লেক্স · আকীদা ও তাফসীরসম্মত অনুবাদ',
      provider: 'quran-com-translation',
      resourceId: 213,
      isBuiltIn: false,
      sourceName: 'Quran.com API v4',
      sourceUrl: 'https://api.quran.com/api/v4/quran/translations/213',
      surahUrlTemplate: 'https://api.quran.com/api/v4/quran/translations/213?chapter_number={surah}',
      estimatedBytes: 1950000
    },
    {
      id: 'bn_rawai',
      kind: 'translation',
      language: 'bn',
      title_bn: 'রাওয়াইউল বায়ান',
      subtitle_bn: 'বায়ান ফাউন্ডেশন · সাহিত্যিক ও বিশুদ্ধ গদ্য',
      provider: 'quran-com-translation',
      resourceId: 162,
      isBuiltIn: false,
      sourceName: 'Quran.com API v4',
      sourceUrl: 'https://api.quran.com/api/v4/quran/translations/162',
      surahUrlTemplate: 'https://api.quran.com/api/v4/quran/translations/162?chapter_number={surah}',
      estimatedBytes: 1680000
    },
    {
      id: 'bn_hoque',
      kind: 'translation',
      language: 'bn',
      title_bn: 'ড. জহুরুল হক',
      subtitle_bn: 'সংক্ষিপ্ত ও আরবি শব্দের কাছাকাছি সহজ অনুবাদ',
      provider: 'alquran-cloud',
      editionKey: 'bn.hoque',
      isBuiltIn: false,
      sourceName: 'AlQuran.cloud API',
      sourceUrl: 'https://api.alquran.cloud/v1/quran/bn.hoque',
      surahUrlTemplate: 'https://api.alquran.cloud/v1/surah/{surah}/bn.hoque',
      estimatedBytes: 1580000
    },
    {
      id: 'bn_rowwad',
      kind: 'translation',
      language: 'bn',
      title_bn: 'রোওয়াদ ট্রান্সলেশন সেন্টার',
      subtitle_bn: 'পরিচ্ছন্ন ও সহজবোধ্য আন্তর্জাতিক অনুবাদ প্রজেক্ট',
      provider: 'quranenc',
      editionKey: 'bengali_rwwad',
      isBuiltIn: false,
      sourceName: 'QuranEnc API v1',
      sourceUrl: 'https://quranenc.com/api/v1/translation/sura/bengali_rwwad/{surah}',
      surahUrlTemplate: 'https://quranenc.com/api/v1/translation/sura/bengali_rwwad/{surah}',
      estimatedBytes: 1750000
    }
  ];

  // Runtime mutable registry so future tafsir modules can call `registerEdition(...)`
  const editionsCatalog = EDITIONS_CATALOG.slice();
  const editionById = new Map(editionsCatalog.map((e) => [e.id, e]));

  function registerEdition(config) {
    if (!config || !config.id || !config.provider) {
      throw new Error('Edition config requires id and provider');
    }
    const normalized = {
      kind: 'translation',
      language: 'bn',
      isBuiltIn: false,
      ...config
    };
    const existingIdx = editionsCatalog.findIndex((e) => e.id === normalized.id);
    if (existingIdx >= 0) {
      editionsCatalog[existingIdx] = normalized;
    } else {
      editionsCatalog.push(normalized);
    }
    editionById.set(normalized.id, normalized);
    return normalized;
  }

  function getCatalog(kindFilter) {
    if (!kindFilter) return editionsCatalog.slice();
    return editionsCatalog.filter((e) => e.kind === kindFilter);
  }

  function getEdition(editionId) {
    return editionById.get(editionId) || null;
  }

  // ============================================================
  // PURE PAYLOAD CLEANERS & NORMALIZERS (UNIT TESTED)
  // ============================================================
  function cleanTranslationText(raw) {
    if (!raw) return '';
    let text = String(raw);
    // Strip footnote tags with inner numbers like <sup foot_note=123>1</sup>
    text = text.replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '');
    // Strip any remaining HTML tags
    text = text.replace(/<[^>]+>/g, '');
    // Decode common HTML entities
    text = text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
    // Strip inline bracketed footnote numbers like [১], [2], [১২]
    text = text.replace(/\s*\[[০-৯0-9]+\]/g, '');
    // Strip accidental leading ayah number prefix (e.g. "১. আলিফ- লাম- মিম")
    text = text.replace(/^[০-৯0-9]+\.\s+/, '');
    // Normalize whitespace & orphaned spacing before Bengali/English punctuation
    text = text.replace(/\s+/g, ' ').trim();
    text = text.replace(/\s+([,।;?!:])/g, '$1');
    return text;
  }

  function sanitizeTafsirHtml(raw) {
    if (!raw) return '';
    let text = String(raw);
    text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    text = text.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
    text = text.replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '');
    text = text.replace(/<\/?(p|div|br)\s*\/?>/gi, '\n');
    text = text.replace(/<[^>]+>/g, '');
    text = text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
    return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function resolveSurahAyahCounts(surahsMeta) {
    const list = Array.isArray(surahsMeta) && surahsMeta.length === TOTAL_SURAHS
      ? surahsMeta
      : (global && Array.isArray(global.SURAHS_META) && global.SURAHS_META.length === TOTAL_SURAHS
          ? global.SURAHS_META
          : null);
    if (!list) return null;
    const sorted = list
      .slice()
      .map((s) => ({ surah: Number(s.surah || s.number), total_ayahs: Number(s.total_ayahs) }))
      .sort((a, b) => a.surah - b.surah);
    return sorted;
  }

  function splitFullQuranFlatVersesToSurahs(flatVerses, surahsMeta, kind = 'translation') {
    const counts = resolveSurahAyahCounts(surahsMeta);
    if (!counts) {
      throw new Error('Surah metadata (114 surahs) unavailable for verse mapping');
    }
    if (!Array.isArray(flatVerses) || flatVerses.length < TOTAL_QURAN_AYAHS) {
      throw new Error(`Expected ${TOTAL_QURAN_AYAHS} verses, received ${Array.isArray(flatVerses) ? flatVerses.length : 0}`);
    }

    const cleaner = kind === 'tafsir' ? sanitizeTafsirHtml : cleanTranslationText;
    const surahsMap = new Map();
    let cursor = 0;

    for (let i = 0; i < counts.length; i++) {
      const sNum = counts[i].surah;
      const ayahCount = counts[i].total_ayahs;
      const ayahDict = {};
      for (let a = 1; a <= ayahCount; a++) {
        const entry = flatVerses[cursor++];
        const rawText = entry && typeof entry === 'object' ? (entry.text ?? entry.translation ?? '') : String(entry || '');
        ayahDict[String(a)] = cleaner(rawText);
      }
      surahsMap.set(sNum, ayahDict);
    }

    return surahsMap;
  }

  function parseQuranComSurahResponse(json, kind = 'translation') {
    const list = json && Array.isArray(json.translations)
      ? json.translations
      : (json && Array.isArray(json.tafsirs) ? json.tafsirs : []);
    const cleaner = kind === 'tafsir' ? sanitizeTafsirHtml : cleanTranslationText;
    const dict = {};
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      let ayahNum = i + 1;
      if (item && item.verse_key && String(item.verse_key).includes(':')) {
        const parsedAyah = parseInt(String(item.verse_key).split(':')[1], 10);
        if (parsedAyah > 0) ayahNum = parsedAyah;
      }
      dict[String(ayahNum)] = cleaner(item && item.text ? item.text : '');
    }
    return dict;
  }

  function parseAlQuranCloudSurahResponse(json) {
    const ayahs = json && json.data && Array.isArray(json.data.ayahs) ? json.data.ayahs : [];
    const dict = {};
    for (let i = 0; i < ayahs.length; i++) {
      const item = ayahs[i];
      const num = parseInt(item && item.numberInSurah, 10) || (i + 1);
      dict[String(num)] = cleanTranslationText(item && item.text ? item.text : '');
    }
    return dict;
  }

  function parseAlQuranCloudFullResponse(json) {
    const surahs = json && json.data && Array.isArray(json.data.surahs) ? json.data.surahs : [];
    if (surahs.length < TOTAL_SURAHS) {
      throw new Error(`AlQuran.cloud expected 114 surahs, got ${surahs.length}`);
    }
    const map = new Map();
    for (let i = 0; i < surahs.length; i++) {
      const s = surahs[i];
      const sNum = parseInt(s && s.number, 10);
      if (!sNum) continue;
      const dict = {};
      const list = Array.isArray(s.ayahs) ? s.ayahs : [];
      for (let j = 0; j < list.length; j++) {
        const item = list[j];
        const aNum = parseInt(item && item.numberInSurah, 10) || (j + 1);
        dict[String(aNum)] = cleanTranslationText(item && item.text ? item.text : '');
      }
      map.set(sNum, dict);
    }
    return map;
  }

  function parseQuranEncSurahResponse(json) {
    const list = json && Array.isArray(json.result) ? json.result : [];
    const dict = {};
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const aNum = parseInt(item && item.aya, 10) || (i + 1);
      dict[String(aNum)] = cleanTranslationText(item && item.translation ? item.translation : '');
    }
    return dict;
  }

  // ============================================================
  // EXTENSIBLE PROVIDER ADAPTERS (TRANSLATIONS + FUTURE TAFSIRS)
  // ============================================================
  const PROVIDERS = {
    'built-in': {
      async fetchSurah(_edition, surahNum) {
        let contentData = null;
        if (global && global.QuranDB && typeof global.QuranDB.loadSurah === 'function') {
          contentData = await global.QuranDB.loadSurah(surahNum);
        } else {
          const res = await fetch(`data/surah-content/${surahNum}.json`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          contentData = await res.json();
        }
        const dict = {};
        (contentData && Array.isArray(contentData.ayahs) ? contentData.ayahs : []).forEach((a) => {
          dict[String(a.ayah)] = cleanTranslationText(a.translation_bn || '');
        });
        return dict;
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        const signal = opts.signal;
        if (global && global.QuranDB && typeof global.QuranDB.downloadAllOfflineData === 'function') {
          await global.QuranDB.downloadAllOfflineData((p) => {
            onProgress({ done: p.done, total: p.total, percent: p.percent });
          });
          return null; // Already persisted directly in QuranVocabDB
        }
        const map = new Map();
        for (let s = 1; s <= TOTAL_SURAHS; s++) {
          if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const dict = await this.fetchSurah(edition, s, opts);
          map.set(s, dict);
          onProgress({ done: s, total: TOTAL_SURAHS, percent: Math.round((s / TOTAL_SURAHS) * 100) });
        }
        return map;
      }
    },

    'quran-com-translation': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://api.quran.com/api/v4/quran/translations/${edition.resourceId}?chapter_number=${surahNum}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Quran.com HTTP ${res.status}`);
        const json = await res.json();
        return parseQuranComSurahResponse(json, edition.kind);
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        onProgress({ done: 0, total: TOTAL_SURAHS, percent: 8 });
        const url = `https://api.quran.com/api/v4/quran/translations/${edition.resourceId}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Quran.com HTTP ${res.status}`);
        onProgress({ done: 57, total: TOTAL_SURAHS, percent: 60 });
        const json = await res.json();
        const surahsMeta = opts.surahsMeta || await resolveSurahsMetaAsync();
        const map = splitFullQuranFlatVersesToSurahs(json.translations, surahsMeta, edition.kind);
        onProgress({ done: TOTAL_SURAHS, total: TOTAL_SURAHS, percent: 95 });
        return map;
      }
    },

    'alquran-cloud': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://api.alquran.cloud/v1/surah/${surahNum}/${encodeURIComponent(edition.editionKey)}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`AlQuran.cloud HTTP ${res.status}`);
        const json = await res.json();
        return parseAlQuranCloudSurahResponse(json);
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        onProgress({ done: 0, total: TOTAL_SURAHS, percent: 8 });
        const url = `https://api.alquran.cloud/v1/quran/${encodeURIComponent(edition.editionKey)}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`AlQuran.cloud HTTP ${res.status}`);
        onProgress({ done: 57, total: TOTAL_SURAHS, percent: 60 });
        const json = await res.json();
        const map = parseAlQuranCloudFullResponse(json);
        onProgress({ done: TOTAL_SURAHS, total: TOTAL_SURAHS, percent: 95 });
        return map;
      }
    },

    'quranenc': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://quranenc.com/api/v1/translation/sura/${encodeURIComponent(edition.editionKey)}/${surahNum}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`QuranEnc HTTP ${res.status}`);
        const json = await res.json();
        return parseQuranEncSurahResponse(json);
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        const signal = opts.signal;
        const map = new Map();
        const existingSurahs = opts.existingSurahs instanceof Set ? opts.existingSurahs : new Set();

        const missing = [];
        for (let s = 1; s <= TOTAL_SURAHS; s++) {
          if (!existingSurahs.has(s)) missing.push(s);
        }

        let completed = TOTAL_SURAHS - missing.length;
        onProgress({ done: completed, total: TOTAL_SURAHS, percent: Math.round((completed / TOTAL_SURAHS) * 100) });

        let cursor = 0;
        const CONCURRENCY = 6;
        const workers = [];
        for (let w = 0; w < Math.min(CONCURRENCY, missing.length); w++) {
          workers.push((async () => {
            while (cursor < missing.length) {
              if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const sNum = missing[cursor++];
              const dict = await this.fetchSurah(edition, sNum, opts);
              map.set(sNum, dict);
              if (typeof opts.onSurahChunk === 'function') {
                await opts.onSurahChunk(sNum, dict);
              }
              completed++;
              onProgress({
                done: completed,
                total: TOTAL_SURAHS,
                percent: Math.min(99, Math.round((completed / TOTAL_SURAHS) * 100))
              });
            }
          })());
        }
        await Promise.all(workers);
        return map;
      }
    },

    // Future Tafsir Adapter (Quran.com Tafsir API v4) — pluggable with 1 config object in EDITIONS_CATALOG
    'quran-com-tafsir': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://api.quran.com/api/v4/tafsirs/${edition.resourceId}/by_chapter/${surahNum}`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Quran.com Tafsir HTTP ${res.status}`);
        const json = await res.json();
        return parseQuranComSurahResponse(json, 'tafsir');
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        const signal = opts.signal;
        const map = new Map();
        for (let s = 1; s <= TOTAL_SURAHS; s++) {
          if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const dict = await this.fetchSurah(edition, s, opts);
          map.set(s, dict);
          if (typeof opts.onSurahChunk === 'function') {
            await opts.onSurahChunk(s, dict);
          }
          onProgress({ done: s, total: TOTAL_SURAHS, percent: Math.round((s / TOTAL_SURAHS) * 100) });
        }
        return map;
      }
    },

    // Future Local JSON Adapter (e.g. data/tafsir/{id}/{surah}.json)
    'local-json': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const tpl = edition.urlTemplate || `data/${edition.kind || 'tafsir'}/${edition.id}/{surah}.json`;
        const url = tpl.replace('{surah}', String(surahNum));
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Local JSON HTTP ${res.status}`);
        const json = await res.json();
        const rawMap = json.ayahs || json.data || json;
        const cleaner = edition.kind === 'tafsir' ? sanitizeTafsirHtml : cleanTranslationText;
        const out = {};
        if (Array.isArray(rawMap)) {
          rawMap.forEach((row, idx) => {
            const key = String(row.ayah || (idx + 1));
            out[key] = cleaner(row.text || row.tafsir || row.translation_bn || '');
          });
        } else if (rawMap && typeof rawMap === 'object') {
          Object.entries(rawMap).forEach(([k, v]) => {
            out[String(k)] = cleaner(v);
          });
        }
        return out;
      },
      async fetchAllSurahs(edition, opts = {}) {
        const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
        const signal = opts.signal;
        const map = new Map();
        for (let s = 1; s <= TOTAL_SURAHS; s++) {
          if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const dict = await this.fetchSurah(edition, s, opts);
          map.set(s, dict);
          onProgress({ done: s, total: TOTAL_SURAHS, percent: Math.round((s / TOTAL_SURAHS) * 100) });
        }
        return map;
      }
    }
  };

  async function resolveSurahsMetaAsync() {
    if (global && Array.isArray(global.SURAHS_META) && global.SURAHS_META.length === TOTAL_SURAHS) {
      return global.SURAHS_META;
    }
    if (global && global.QuranDB && typeof global.QuranDB.getSurahsMeta === 'function') {
      return global.QuranDB.getSurahsMeta();
    }
    if (typeof fetch === 'function') {
      const res = await fetch('data/surahs-meta.json');
      if (res.ok) return res.json();
    }
    return null;
  }

  // ============================================================
  // SELECTION STATE (MULTI-SELECT, PERSISTENT)
  // ============================================================
  function getSelectedTranslationIds() {
    const validIds = new Set(getCatalog('translation').map((e) => e.id));
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(SELECTION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = Array.from(new Set(parsed.filter((id) => validIds.has(id))));
            if (filtered.length > 0) return filtered;
          }
        }
      }
    } catch (_e) {}
    return [DEFAULT_TRANSLATION_ID];
  }

  function setSelectedTranslationIds(ids) {
    const catalogTranslations = getCatalog('translation');
    const validSet = new Set(catalogTranslations.map((e) => e.id));
    const inputSet = new Set(Array.isArray(ids) ? ids.filter((id) => validSet.has(id)) : []);
    // Preserve clean catalog ordering so ayah cards stay consistent
    const ordered = catalogTranslations.map((e) => e.id).filter((id) => inputSet.has(id));
    const finalIds = ordered.length > 0 ? ordered : [DEFAULT_TRANSLATION_ID];

    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(finalIds));
      }
    } catch (_e) {}

    notifyChange();
    return finalIds;
  }

  function toggleTranslationSelection(editionId) {
    const current = getSelectedTranslationIds();
    const exists = current.includes(editionId);
    if (exists && current.length <= 1) {
      return { ok: false, reason: 'minimum_one', selected: current };
    }
    const next = exists
      ? current.filter((id) => id !== editionId)
      : current.concat(editionId);
    const saved = setSelectedTranslationIds(next);
    return { ok: true, selected: saved };
  }

  function getSelectedTafsirIds() {
    const validIds = new Set(getCatalog('tafsir').map((e) => e.id));
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(TAFSIR_SELECTION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return Array.from(new Set(parsed.filter((id) => validIds.has(id))));
          }
        }
      }
    } catch (_e) {}
    return [];
  }

  // ============================================================
  // INDEXEDDB CACHE & INSTANT MANIFEST INDEX
  // ============================================================
  let dbPromise = null;
  const surahRamCache = new Map(); // `${editionId}:${surahNum}` -> ayahDict
  const inFlightSurahFetches = new Map();
  let metaIndex = loadMetaIndexFromStorage();
  const activeDownloads = new Map(); // editionId -> { controller, percent, done, total, error }
  const changeListeners = new Set();

  function loadMetaIndexFromStorage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(META_INDEX_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      }
    } catch (_e) {}
    return {};
  }

  function saveMetaIndexToStorage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(META_INDEX_STORAGE_KEY, JSON.stringify(metaIndex));
      }
    } catch (_e) {}
  }

  function openDatabase() {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('edition_surahs')) {
          const store = db.createObjectStore('edition_surahs', { keyPath: 'id' });
          store.createIndex('edition_id', 'edition_id', { unique: false });
        }
        if (!db.objectStoreNames.contains('edition_meta')) {
          db.createObjectStore('edition_meta', { keyPath: 'id' });
        }
      };
      req.onsuccess = (event) => {
        const db = event.target.result;
        db.onversionchange = () => {
          try { db.close(); } catch (_e) {}
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = (event) => reject(event.target.error);
    });

    return dbPromise;
  }

  function wrapReq(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function estimateDictBytes(dict) {
    try {
      const json = JSON.stringify(dict);
      if (typeof Blob !== 'undefined') return new Blob([json]).size;
      return json.length * 2;
    } catch (_e) {
      return 12000;
    }
  }

  async function saveSurahToDB(editionId, surahNum, ayahDict) {
    const recId = `${editionId}:${surahNum}`;
    surahRamCache.set(recId, ayahDict);

    if (typeof indexedDB === 'undefined') return;
    const db = await openDatabase();
    const byteSize = estimateDictBytes(ayahDict);
    const tx = db.transaction('edition_surahs', 'readwrite');
    tx.objectStore('edition_surahs').put({
      id: recId,
      edition_id: editionId,
      surah: Number(surahNum),
      ayahs: ayahDict,
      byteSize,
      savedAt: Date.now()
    });
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  }

  async function saveFullEditionToDB(editionId, surahMap) {
    if (typeof indexedDB === 'undefined') return { count: surahMap.size, totalBytes: 0 };
    const db = await openDatabase();
    const now = Date.now();
    let totalBytes = 0;

    const tx = db.transaction(['edition_surahs', 'edition_meta'], 'readwrite');
    const surahStore = tx.objectStore('edition_surahs');
    const metaStore = tx.objectStore('edition_meta');

    for (const [sNum, ayahDict] of surahMap.entries()) {
      const recId = `${editionId}:${sNum}`;
      surahRamCache.set(recId, ayahDict);
      const byteSize = estimateDictBytes(ayahDict);
      totalBytes += byteSize;
      surahStore.put({
        id: recId,
        edition_id: editionId,
        surah: Number(sNum),
        ayahs: ayahDict,
        byteSize,
        savedAt: now
      });
    }

    const metaRec = {
      id: editionId,
      downloadedSurahsCount: surahMap.size,
      totalSurahs: TOTAL_SURAHS,
      totalBytes,
      isComplete: surahMap.size >= TOTAL_SURAHS,
      updatedAt: now
    };
    metaStore.put(metaRec);

    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });

    metaIndex[editionId] = metaRec;
    saveMetaIndexToStorage();
    return metaRec;
  }

  async function refreshEditionMetaFromDB(editionId) {
    if (typeof indexedDB === 'undefined') return metaIndex[editionId] || null;
    try {
      const db = await openDatabase();
      const tx = db.transaction(['edition_surahs', 'edition_meta'], 'readwrite');
      const idx = tx.objectStore('edition_surahs').index('edition_id');
      const rows = await wrapReq(idx.getAll(IDBKeyRange.only(editionId)));
      let totalBytes = 0;
      const surahSet = new Set();
      (rows || []).forEach((r) => {
        if (r && r.surah) surahSet.add(Number(r.surah));
        totalBytes += Number(r && r.byteSize) || 0;
      });
      const rec = {
        id: editionId,
        downloadedSurahsCount: surahSet.size,
        totalSurahs: TOTAL_SURAHS,
        totalBytes,
        isComplete: surahSet.size >= TOTAL_SURAHS,
        updatedAt: Date.now()
      };
      tx.objectStore('edition_meta').put(rec);
      metaIndex[editionId] = rec;
      saveMetaIndexToStorage();
      return rec;
    } catch (_e) {
      return metaIndex[editionId] || null;
    }
  }

  async function getSurahFromDB(editionId, surahNum) {
    const recId = `${editionId}:${surahNum}`;
    if (surahRamCache.has(recId)) return surahRamCache.get(recId);
    if (typeof indexedDB === 'undefined') return null;
    try {
      const db = await openDatabase();
      const rec = await wrapReq(db.transaction('edition_surahs', 'readonly').objectStore('edition_surahs').get(recId));
      if (rec && rec.ayahs) {
        surahRamCache.set(recId, rec.ayahs);
        return rec.ayahs;
      }
    } catch (_e) {}
    return null;
  }

  async function getCachedSurahNumbersForEdition(editionId) {
    const set = new Set();
    if (typeof indexedDB === 'undefined') return set;
    try {
      const db = await openDatabase();
      const idx = db.transaction('edition_surahs', 'readonly').objectStore('edition_surahs').index('edition_id');
      const rows = await wrapReq(idx.getAll(IDBKeyRange.only(editionId)));
      (rows || []).forEach((r) => {
        if (r && r.surah) set.add(Number(r.surah));
      });
    } catch (_e) {}
    return set;
  }

  // ============================================================
  // PUBLIC DATA LOADING API (PER SURAH & BULK)
  // ============================================================
  async function loadSurahEdition(editionId, surahNum, opts = {}) {
    const sNum = parseInt(surahNum, 10);
    const edition = getEdition(editionId);
    if (!edition || !sNum || sNum < 1 || sNum > TOTAL_SURAHS) return null;

    const recId = `${editionId}:${sNum}`;
    if (surahRamCache.has(recId)) {
      return surahRamCache.get(recId);
    }

    if (edition.provider === 'built-in') {
      const fallbackAy = Array.isArray(opts.builtInAyahs) ? opts.builtInAyahs : null;
      if (fallbackAy && fallbackAy.length > 0) {
        const dict = {};
        fallbackAy.forEach((a) => {
          dict[String(a.ayah)] = cleanTranslationText(a.translation_bn || '');
        });
        surahRamCache.set(recId, dict);
        return dict;
      }
      const dict = await PROVIDERS['built-in'].fetchSurah(edition, sNum, opts);
      surahRamCache.set(recId, dict);
      return dict;
    }

    // Check IndexedDB first (works 100% offline!)
    const dbCached = await getSurahFromDB(editionId, sNum);
    if (dbCached) return dbCached;

    // Deduplicate concurrent fetches for same edition + surah
    if (inFlightSurahFetches.has(recId)) {
      return inFlightSurahFetches.get(recId);
    }

    const provider = PROVIDERS[edition.provider];
    if (!provider || typeof provider.fetchSurah !== 'function') return null;

    const promise = (async () => {
      try {
        const dict = await provider.fetchSurah(edition, sNum, opts);
        if (dict && Object.keys(dict).length > 0) {
          await saveSurahToDB(editionId, sNum, dict);
          return dict;
        }
        return null;
      } finally {
        inFlightSurahFetches.delete(recId);
      }
    })();

    inFlightSurahFetches.set(recId, promise);
    return promise;
  }

  /**
   * Load all currently selected translations for a single Surah.
   * Built-in returns immediately; downloaded editions return from IndexedDB in ~1ms;
   * non-downloaded online editions fetch just this Surah cleanly.
   */
  async function loadSelectedTranslationsForSurah(surahNum, builtInAyahs = null) {
    const selectedIds = getSelectedTranslationIds();
    const results = await Promise.all(
      selectedIds.map(async (id) => {
        const edition = getEdition(id);
        if (!edition) return null;
        try {
          const dict = await loadSurahEdition(id, surahNum, { builtInAyahs });
          return {
            edition,
            ayahs: dict,
            error: !dict
          };
        } catch (err) {
          return {
            edition,
            ayahs: null,
            error: true,
            errorMessage: err && err.message ? err.message : 'লোড করা যায়নি'
          };
        }
      })
    );
    return results.filter(Boolean);
  }

  // Future Tafsir hook (clean entry point when tafsir entries are added)
  async function loadSelectedTafsirsForSurah(surahNum) {
    const selectedIds = getSelectedTafsirIds();
    if (selectedIds.length === 0) return [];
    const results = await Promise.all(
      selectedIds.map(async (id) => {
        const edition = getEdition(id);
        if (!edition) return null;
        try {
          const dict = await loadSurahEdition(id, surahNum);
          return { edition, ayahs: dict, error: !dict };
        } catch (_err) {
          return { edition, ayahs: null, error: true };
        }
      })
    );
    return results.filter(Boolean);
  }

  // ============================================================
  // OFFLINE DOWNLOAD & BATCH MULTI-DOWNLOAD QUEUE
  // ============================================================
  async function downloadEditionOffline(editionId) {
    const edition = getEdition(editionId);
    if (!edition) return false;
    if (activeDownloads.has(editionId)) return false;

    const provider = PROVIDERS[edition.provider];
    if (!provider || typeof provider.fetchAllSurahs !== 'function') return false;

    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {});
    }

    const controller = new AbortController();
    const dlState = {
      editionId,
      controller,
      percent: 2,
      done: 0,
      total: TOTAL_SURAHS
    };
    activeDownloads.set(editionId, dlState);
    notifyChange();

    try {
      if (edition.provider === 'built-in') {
        await provider.fetchAllSurahs(edition, {
          signal: controller.signal,
          onProgress: (p) => {
            dlState.done = p.done;
            dlState.total = p.total;
            dlState.percent = p.percent;
            notifyChange();
          }
        });
        metaIndex[editionId] = {
          id: editionId,
          downloadedSurahsCount: TOTAL_SURAHS,
          totalSurahs: TOTAL_SURAHS,
          totalBytes: edition.estimatedBytes || 1850000,
          isComplete: true,
          updatedAt: Date.now()
        };
        saveMetaIndexToStorage();
      } else {
        const existingSurahs = edition.provider === 'quranenc'
          ? await getCachedSurahNumbersForEdition(editionId)
          : new Set();

        const surahMap = await provider.fetchAllSurahs(edition, {
          signal: controller.signal,
          existingSurahs,
          onSurahChunk: async (sNum, dict) => {
            await saveSurahToDB(editionId, sNum, dict);
          },
          onProgress: (p) => {
            dlState.done = p.done;
            dlState.total = p.total;
            dlState.percent = p.percent;
            notifyChange();
          }
        });

        if (surahMap && surahMap.size > 0) {
          if (edition.provider === 'quranenc' && existingSurahs.size > 0) {
            await refreshEditionMetaFromDB(editionId);
          } else {
            await saveFullEditionToDB(editionId, surahMap);
          }
        }
      }

      dlState.percent = 100;
      dlState.done = TOTAL_SURAHS;
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        await refreshEditionMetaFromDB(editionId).catch(() => {});
        return false;
      }
      throw err;
    } finally {
      activeDownloads.delete(editionId);
      notifyChange();
    }
  }

  async function downloadMultipleEditions(editionIds) {
    const ids = Array.from(new Set(Array.isArray(editionIds) ? editionIds : []))
      .filter((id) => {
        const ed = getEdition(id);
        return ed && !activeDownloads.has(id) && !getEditionDownloadStatus(id).isComplete;
      });

    if (ids.length === 0) return { completed: 0, failed: 0 };

    let completed = 0;
    let failed = 0;
    // Run up to 3 edition downloads concurrently so bulk downloads finish fast without choking mobile networks
    const CONCURRENCY = 3;
    let cursor = 0;
    const workers = [];

    for (let w = 0; w < Math.min(CONCURRENCY, ids.length); w++) {
      workers.push((async () => {
        while (cursor < ids.length) {
          const id = ids[cursor++];
          try {
            const ok = await downloadEditionOffline(id);
            if (ok) completed++;
          } catch (_e) {
            failed++;
          }
        }
      })());
    }

    await Promise.all(workers);
    return { completed, failed };
  }

  function stopEditionDownload(editionId) {
    const dl = activeDownloads.get(editionId);
    if (dl && dl.controller) {
      dl.controller.abort();
    }
  }

  async function deleteEditionOffline(editionId) {
    const edition = getEdition(editionId);
    if (!edition || edition.isBuiltIn) return false;
    stopEditionDownload(editionId);

    for (const key of Array.from(surahRamCache.keys())) {
      if (key.startsWith(`${editionId}:`)) {
        surahRamCache.delete(key);
      }
    }

    if (typeof indexedDB !== 'undefined') {
      try {
        const db = await openDatabase();
        const tx = db.transaction(['edition_surahs', 'edition_meta'], 'readwrite');
        const idx = tx.objectStore('edition_surahs').index('edition_id');
        const keys = await wrapReq(idx.getAllKeys(IDBKeyRange.only(editionId)));
        const store = tx.objectStore('edition_surahs');
        (keys || []).forEach((k) => store.delete(k));
        tx.objectStore('edition_meta').delete(editionId);
        await new Promise((resolve) => {
          tx.oncomplete = resolve;
          tx.onerror = resolve;
        });
      } catch (_e) {}
    }

    delete metaIndex[editionId];
    saveMetaIndexToStorage();
    notifyChange();
    return true;
  }

  function getEditionDownloadStatus(editionId) {
    const edition = getEdition(editionId);
    if (!edition) {
      return { isBuiltIn: false, isComplete: false, isDownloading: false, downloadedSurahsCount: 0, totalSurahs: TOTAL_SURAHS, totalBytes: 0, percent: 0 };
    }
    const active = activeDownloads.get(editionId);
    if (active) {
      return {
        isBuiltIn: edition.isBuiltIn,
        isComplete: false,
        isDownloading: true,
        downloadedSurahsCount: active.done || 0,
        totalSurahs: TOTAL_SURAHS,
        totalBytes: 0,
        percent: active.percent || 0
      };
    }

    if (edition.isBuiltIn) {
      return {
        isBuiltIn: true,
        isComplete: true,
        isDownloading: false,
        downloadedSurahsCount: TOTAL_SURAHS,
        totalSurahs: TOTAL_SURAHS,
        totalBytes: edition.estimatedBytes || 1850000,
        percent: 100
      };
    }

    const cached = metaIndex[editionId];
    if (cached) {
      const cnt = Number(cached.downloadedSurahsCount) || 0;
      const isComplete = Boolean(cached.isComplete || cnt >= TOTAL_SURAHS);
      return {
        isBuiltIn: false,
        isComplete,
        isDownloading: false,
        downloadedSurahsCount: cnt,
        totalSurahs: TOTAL_SURAHS,
        totalBytes: Number(cached.totalBytes) || 0,
        percent: isComplete ? 100 : Math.round((cnt / TOTAL_SURAHS) * 100)
      };
    }

    return {
      isBuiltIn: false,
      isComplete: false,
      isDownloading: false,
      downloadedSurahsCount: 0,
      totalSurahs: TOTAL_SURAHS,
      totalBytes: 0,
      percent: 0
    };
  }

  function getSummaryStats() {
    const list = getCatalog('translation');
    const selected = getSelectedTranslationIds();
    let downloadedCount = 0;
    let totalOfflineBytes = 0;
    list.forEach((ed) => {
      const st = getEditionDownloadStatus(ed.id);
      if (st.isComplete) downloadedCount++;
      if (!ed.isBuiltIn && st.totalBytes > 0) totalOfflineBytes += st.totalBytes;
    });
    return {
      totalCount: list.length,
      selectedIds: selected,
      selectedCount: selected.length,
      downloadedCount,
      totalOfflineBytes
    };
  }

  // Reconcile IndexedDB metadata quietly on load
  async function reconcileIndex() {
    if (typeof indexedDB === 'undefined') return;
    try {
      const db = await openDatabase();
      const allMeta = await wrapReq(db.transaction('edition_meta', 'readonly').objectStore('edition_meta').getAll());
      const next = {};
      (allMeta || []).forEach((m) => {
        if (m && m.id) next[m.id] = m;
      });
      metaIndex = next;
      saveMetaIndexToStorage();
      notifyChange();
    } catch (_e) {}
  }

  function onChange(cb) {
    if (typeof cb === 'function') changeListeners.add(cb);
    return () => changeListeners.delete(cb);
  }

  function notifyChange() {
    changeListeners.forEach((cb) => {
      try { cb(); } catch (_e) {}
    });
    syncExternalSummaryUI();
  }

  function syncExternalSummaryUI() {
    if (typeof document === 'undefined') return;
    const selected = getSelectedTranslationIds();
    const names = selected.map((id) => {
      const ed = getEdition(id);
      return ed ? ed.title_bn : id;
    });
    const stats = getSummaryStats();

    const sidebarSummary = document.getElementById('sidebar-translations-summary');
    if (sidebarSummary) {
      sidebarSummary.textContent = selected.length === 1
        ? names[0]
        : `${toBn(selected.length)}টি নির্বাচিত · ${names[0]}`;
    }

    const sidebarBadge = document.getElementById('sidebar-translations-badge');
    if (sidebarBadge) {
      sidebarBadge.textContent = `${toBn(selected.length)}টি`;
    }

    const sidebarDlSub = document.getElementById('sidebar-translations-dl-status');
    if (sidebarDlSub) {
      sidebarDlSub.textContent = `${toBn(stats.downloadedCount)}/${toBn(stats.totalCount)}টি অফলাইনে আছে • একসাথে নামান`;
    }

    const sidebarDlBadge = document.getElementById('sidebar-translations-dl-badge');
    if (sidebarDlBadge) {
      sidebarDlBadge.textContent = stats.downloadedCount >= stats.totalCount ? 'সম্পূর্ণ' : 'ম্যানেজ';
      sidebarDlBadge.classList.toggle('done', stats.downloadedCount >= stats.totalCount);
    }

    const surahBtnLabel = document.getElementById('cta-translations-surah-label');
    if (surahBtnLabel) {
      surahBtnLabel.textContent = selected.length > 1
        ? `অনুবাদ (${toBn(selected.length)})`
        : 'অনুবাদ';
    }
  }

  // ============================================================
  // DEDICATED TRANSLATION PICKER & MULTI-DOWNLOAD MODAL UI
  // ============================================================
  let activeModalBackdrop = null;
  let batchQueueSelection = new Set();

  function toast(message, type = 'info') {
    if (global && global.UIOverlay && typeof global.UIOverlay.toast === 'function') {
      global.UIOverlay.toast({ message, type });
    }
  }

  function renderManagerModalBody(modalBox) {
    if (!modalBox) return;
    const Icons = (global && global.Icons) || {};
    const list = getCatalog('translation');
    const selectedIds = new Set(getSelectedTranslationIds());
    const stats = getSummaryStats();

    // Auto-check downloadable items that aren't downloaded yet if batchQueueSelection is empty
    const notDownloadedIds = list
      .filter((ed) => !ed.isBuiltIn && !getEditionDownloadStatus(ed.id).isComplete)
      .map((ed) => ed.id);

    const anyDownloading = activeDownloads.size > 0;
    const allDownloaded = notDownloadedIds.length === 0;
    const checkedForBatch = Array.from(batchQueueSelection).filter((id) => notDownloadedIds.includes(id));

    const cardsHtml = list.map((ed) => {
      const isSelected = selectedIds.has(ed.id);
      const st = getEditionDownloadStatus(ed.id);
      const isBatchChecked = batchQueueSelection.has(ed.id);

      let statusTagHtml = '';
      let actionHtml = '';

      if (ed.isBuiltIn) {
        statusTagHtml = `<span class="ed-status-badge is-saved">বিল্ট-ইন অফলাইন</span>`;
        actionHtml = `<span class="ed-builtin-note">সবসময় সংরক্ষিত</span>`;
      } else if (st.isDownloading) {
        statusTagHtml = `<span class="ed-status-badge is-downloading tabular-nums">ডাউনলোড হচ্ছে ${toBn(st.percent)}%</span>`;
        actionHtml = `
          <button type="button" class="ed-action-btn danger" data-ed-stop="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} ডাউনলোড থামান">
            <span>থামান</span>
          </button>
        `;
      } else if (st.isComplete) {
        statusTagHtml = `<span class="ed-status-badge is-saved tabular-nums">অফলাইন (${formatBytesBn(st.totalBytes || ed.estimatedBytes)})</span>`;
        actionHtml = `
          <button type="button" class="ed-action-btn danger-ghost" data-ed-delete="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} অফলাইন ডাটা মুছুন">
            <span class="icon" aria-hidden="true">${Icons.trash || ''}</span>
            <span>মুছুন</span>
          </button>
        `;
      } else {
        const partialInfo = st.downloadedSurahsCount > 0
          ? `আংশিক (${toBn(st.downloadedSurahsCount)}/${toBn(TOTAL_SURAHS)})`
          : `~${formatBytesBn(ed.estimatedBytes)}`;
        statusTagHtml = `<span class="ed-status-badge is-online tabular-nums">${partialInfo}</span>`;
        actionHtml = `
          <label class="ed-batch-pick" title="একসাথে ডাউনলোডের জন্য টিক দিন">
            <input type="checkbox" class="ed-batch-checkbox" data-ed-batch="${escapeHtml(ed.id)}" ${isBatchChecked ? 'checked' : ''} aria-label="${escapeHtml(ed.title_bn)} ব্যাচ ডাউনলোডের জন্য বাছুন">
            <span>ব্যাচ</span>
          </label>
          <button type="button" class="ed-action-btn primary" data-ed-download="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} অফলাইনে ডাউনলোড করুন">
            <span class="icon" aria-hidden="true">${Icons.download || ''}</span>
            <span>ডাউনলোড</span>
          </button>
        `;
      }

      const progressBarHtml = st.isDownloading
        ? `
          <div class="ed-progress-track" aria-label="ডাউনলোড অগ্রগতি">
            <div class="ed-progress-fill" style="width:${Math.max(4, st.percent)}%"></div>
          </div>
        `
        : '';

      return `
        <div class="ed-card ${isSelected ? 'is-selected' : ''}" data-ed-card="${escapeHtml(ed.id)}">
          <div class="ed-card-top">
            <button type="button" class="ed-select-toggle" data-ed-toggle="${escapeHtml(ed.id)}" role="checkbox" aria-checked="${isSelected ? 'true' : 'false'}" aria-label="${escapeHtml(ed.title_bn)} প্রদর্শনের জন্য নির্বাচন করুন">
              <span class="ed-check-box ${isSelected ? 'checked' : ''}" aria-hidden="true">
                ${isSelected ? (Icons.check || '✓') : ''}
              </span>
              <span class="ed-card-info">
                <strong class="ed-card-title">${escapeHtml(ed.title_bn)}</strong>
                <span class="ed-card-sub">${escapeHtml(ed.subtitle_bn)}</span>
              </span>
            </button>
          </div>
          ${progressBarHtml}
          <div class="ed-card-footer">
            <div class="ed-card-meta">
              ${statusTagHtml}
              <span class="ed-source-chip" title="${escapeHtml(ed.sourceUrl)}">${escapeHtml(ed.sourceName)}</span>
            </div>
            <div class="ed-card-actions">
              ${actionHtml}
            </div>
          </div>
          <div class="ed-source-url-line" title="ডাউনলোড উৎস লিংক">${escapeHtml(ed.sourceUrl)}</div>
        </div>
      `;
    }).join('');

    const batchBtnLabel = checkedForBatch.length > 0
      ? `নির্বাচিতগুলো ডাউনলোড (${toBn(checkedForBatch.length)})`
      : 'সবগুলো একসাথে ডাউনলোড';

    const bulkDownloadDisabled = allDownloaded || anyDownloading;

    const listEl = modalBox.querySelector('#ed-list-body');
    const summaryEl = modalBox.querySelector('#ed-modal-summary');
    const bulkBtn = modalBox.querySelector('#ed-bulk-download-btn');
    const selectAllBtn = modalBox.querySelector('#ed-select-all-btn');

    if (summaryEl) {
      summaryEl.textContent = `${toBn(stats.selectedCount)}টি অনুবাদ কার্ডে প্রদর্শিত হচ্ছে · ${toBn(stats.downloadedCount)}/${toBn(stats.totalCount)}টি অফলাইনে সংরক্ষিত`;
    }
    if (bulkBtn) {
      bulkBtn.disabled = bulkDownloadDisabled;
      const lbl = bulkBtn.querySelector('.ed-bulk-label');
      if (lbl) lbl.textContent = anyDownloading ? 'ডাউনলোড চলছে…' : (allDownloaded ? 'সব অনুবাদ অফলাইনে সংরক্ষিত' : batchBtnLabel);
    }
    if (selectAllBtn) {
      const allActive = selectedIds.size >= list.length;
      selectAllBtn.textContent = allActive ? 'শুধু ডিফল্ট রাখুন' : 'সবগুলো সিলেক্ট করুন';
      selectAllBtn.dataset.mode = allActive ? 'reset' : 'all';
    }
    if (listEl) {
      listEl.innerHTML = cardsHtml;
      wireModalCardEvents(modalBox);
    }
  }

  function wireModalCardEvents(modalBox) {
    modalBox.querySelectorAll('[data-ed-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.edToggle;
        const res = toggleTranslationSelection(id);
        if (!res.ok && res.reason === 'minimum_one') {
          toast('অন্তত ১টি বাংলা অনুবাদ নির্বাচিত থাকতে হবে।', 'warning');
          return;
        }
        renderManagerModalBody(modalBox);
        if (global && global.QuranApp && typeof global.QuranApp.onTranslationsChanged === 'function') {
          global.QuranApp.onTranslationsChanged(res.selected);
        }
      };
    });

    modalBox.querySelectorAll('[data-ed-batch]').forEach((cb) => {
      cb.onchange = () => {
        const id = cb.dataset.edBatch;
        if (cb.checked) batchQueueSelection.add(id);
        else batchQueueSelection.delete(id);
        const bulkBtn = modalBox.querySelector('#ed-bulk-download-btn .ed-bulk-label');
        if (bulkBtn && activeDownloads.size === 0) {
          const count = batchQueueSelection.size;
          bulkBtn.textContent = count > 0
            ? `নির্বাচিতগুলো ডাউনলোড (${toBn(count)})`
            : 'সবগুলো একসাথে ডাউনলোড';
        }
      };
    });

    modalBox.querySelectorAll('[data-ed-download]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.edDownload;
        const ed = getEdition(id);
        try {
          const ok = await downloadEditionOffline(id);
          if (ok && ed) {
            toast(`${ed.title_bn} অফলাইনে সংরক্ষিত হয়েছে`, 'success');
          }
        } catch (_err) {
          toast('ডাউনলোড করা যায়নি, ইন্টারনেট সংযোগ যাচাই করুন।', 'error');
        }
      };
    });

    modalBox.querySelectorAll('[data-ed-stop]').forEach((btn) => {
      btn.onclick = () => {
        stopEditionDownload(btn.dataset.edStop);
      };
    });

    modalBox.querySelectorAll('[data-ed-delete]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.edDelete;
        const ed = getEdition(id);
        await deleteEditionOffline(id);
        if (ed) toast(`${ed.title_bn}-এর অফলাইন কপি মুছে ফেলা হয়েছে`, 'info');
      };
    });
  }

  function openManagerModal() {
    if (typeof document === 'undefined') return;
    if (activeModalBackdrop && activeModalBackdrop.isConnected) return;

    const Icons = (global && global.Icons) || {};
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-modal-backdrop ed-modal-backdrop';

    const modalBox = document.createElement('div');
    modalBox.className = 'ed-modal-box';
    modalBox.setAttribute('role', 'dialog');
    modalBox.setAttribute('aria-modal', 'true');
    modalBox.setAttribute('aria-labelledby', 'ed-modal-title');

    modalBox.innerHTML = `
      <div class="ed-modal-header">
        <div class="ed-modal-title-wrap">
          <h3 class="ed-modal-title" id="ed-modal-title">বাংলা অনুবাদ ও অফলাইন ম্যানেজার</h3>
          <p class="ed-modal-summary tabular-nums" id="ed-modal-summary"></p>
        </div>
        <button type="button" class="ed-modal-close" id="ed-modal-close" aria-label="বন্ধ করুন">
          <span class="icon">${Icons.close || ''}</span>
        </button>
      </div>
      <div class="ed-modal-toolbar">
        <button type="button" class="ed-toolbar-btn" id="ed-select-all-btn">সবগুলো সিলেক্ট করুন</button>
        <button type="button" class="ed-toolbar-btn primary" id="ed-bulk-download-btn">
          <span class="icon" aria-hidden="true">${Icons.download || ''}</span>
          <span class="ed-bulk-label">সবগুলো একসাথে ডাউনলোড</span>
        </button>
      </div>
      <div class="ed-modal-body" id="ed-list-body"></div>
      <div class="ed-modal-footer-note">
        ভবিষ্যতে যেকোনো তাফসিরও এই একই অফলাইন সিস্টেমে যুক্ত করা যাবে।
      </div>
    `;

    backdrop.appendChild(modalBox);
    document.body.appendChild(backdrop);
    document.body.classList.add('overlay-open');
    activeModalBackdrop = backdrop;

    const closeModal = () => {
      unsubscribe();
      backdrop.classList.remove('visible');
      document.removeEventListener('keydown', onEsc);
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (!document.querySelector('.ui-modal-backdrop.visible') && !document.getElementById('left-sidebar')?.classList.contains('open')) {
          document.body.classList.remove('overlay-open');
        }
        if (activeModalBackdrop === backdrop) activeModalBackdrop = null;
      }, 180);
    };

    const onEsc = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEsc);

    const closeBtn = modalBox.querySelector('#ed-modal-close');
    if (closeBtn) closeBtn.onclick = closeModal;
    backdrop.onclick = (e) => {
      if (e.target === backdrop) closeModal();
    };

    const selectAllBtn = modalBox.querySelector('#ed-select-all-btn');
    if (selectAllBtn) {
      selectAllBtn.onclick = () => {
        const mode = selectAllBtn.dataset.mode;
        const nextIds = mode === 'reset'
          ? [DEFAULT_TRANSLATION_ID]
          : getCatalog('translation').map((e) => e.id);
        const saved = setSelectedTranslationIds(nextIds);
        renderManagerModalBody(modalBox);
        if (global && global.QuranApp && typeof global.QuranApp.onTranslationsChanged === 'function') {
          global.QuranApp.onTranslationsChanged(saved);
        }
      };
    }

    const bulkBtn = modalBox.querySelector('#ed-bulk-download-btn');
    if (bulkBtn) {
      bulkBtn.onclick = async () => {
        const list = getCatalog('translation');
        const pendingIds = list
          .filter((ed) => !ed.isBuiltIn && !getEditionDownloadStatus(ed.id).isComplete)
          .map((ed) => ed.id);
        const chosenBatch = Array.from(batchQueueSelection).filter((id) => pendingIds.includes(id));
        const targets = chosenBatch.length > 0 ? chosenBatch : pendingIds;
        if (targets.length === 0) return;

        const res = await downloadMultipleEditions(targets);
        batchQueueSelection.clear();
        if (res.completed > 0 && res.failed === 0) {
          toast(`${toBn(res.completed)}টি অনুবাদ অফলাইনে ডাউনলোড সম্পন্ন হয়েছে`, 'success');
        } else if (res.failed > 0) {
          toast(`${toBn(res.completed)}টি ডাউনলোড হয়েছে, ${toBn(res.failed)}টি ব্যর্থ হয়েছে`, 'warning');
        }
      };
    }

    const unsubscribe = onChange(() => {
      if (activeModalBackdrop === backdrop && modalBox.isConnected) {
        renderManagerModalBody(modalBox);
      }
    });

    renderManagerModalBody(modalBox);
    requestAnimationFrame(() => backdrop.classList.add('visible'));
  }

  // Reconcile metadata on browser boot
  if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
    reconcileIndex();
  }

  return {
    DB_NAME,
    DB_VERSION,
    SELECTION_STORAGE_KEY,
    DEFAULT_TRANSLATION_ID,
    TOTAL_QURAN_AYAHS,
    TOTAL_SURAHS,
    EDITIONS_CATALOG: editionsCatalog,
    PROVIDERS,
    getCatalog,
    getEdition,
    registerEdition,
    cleanTranslationText,
    sanitizeTafsirHtml,
    splitFullQuranFlatVersesToSurahs,
    parseQuranComSurahResponse,
    parseAlQuranCloudSurahResponse,
    parseAlQuranCloudFullResponse,
    parseQuranEncSurahResponse,
    getSelectedTranslationIds,
    setSelectedTranslationIds,
    toggleTranslationSelection,
    getSelectedTafsirIds,
    loadSurahEdition,
    loadSelectedTranslationsForSurah,
    loadSelectedTafsirsForSurah,
    downloadEditionOffline,
    downloadMultipleEditions,
    stopEditionDownload,
    deleteEditionOffline,
    getEditionDownloadStatus,
    getSummaryStats,
    reconcileIndex,
    onChange,
    syncExternalSummaryUI,
    openManagerModal
  };
});
