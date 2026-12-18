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
      subtitle_bn: 'ঐতিহ্যবাহী ও ধ্রুপদী বাংলা অনুবাদ',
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
      subtitle_bn: 'তাওহীদ পাবলিকেশন · সহজ বাংলা',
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
      subtitle_bn: 'দারুসসালাম · স্পষ্ট ও প্রামাণ্য অনুবাদ',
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
      title_bn: 'ড. আবু বকর যাকারিয়া',
      subtitle_bn: 'কিং ফাহাদ · তাফসীরসম্মত অনুবাদ',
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
      subtitle_bn: 'বায়ান ফাউন্ডেশন · বিশুদ্ধ গদ্য',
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
      subtitle_bn: 'সংক্ষিপ্ত ও শব্দের কাছাকাছি অনুবাদ',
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
      subtitle_bn: 'পরিচ্ছন্ন ও সহজবোধ্য বাংলা অনুবাদ',
      provider: 'quranenc',
      editionKey: 'bengali_rwwad',
      isBuiltIn: false,
      sourceName: 'QuranEnc API v1',
      sourceUrl: 'https://quranenc.com/api/v1/translation/sura/bengali_rwwad/{surah}',
      surahUrlTemplate: 'https://quranenc.com/api/v1/translation/sura/bengali_rwwad/{surah}',
      estimatedBytes: 1750000
    },
    // ============================================================
    // 5 VERIFIED BENGALI TAFSIRS (EXTENSIBLE TAFSIR CATALOG)
    // ============================================================
    {
      id: 'bn_tafsir_kaseer',
      kind: 'tafsir',
      language: 'bn',
      title_bn: 'তাফসীর ইবনে কাসীর',
      subtitle_bn: 'তাওহীদ পাবলিকেশন · বিশদ ও প্রামাণ্য',
      provider: 'spa5k-tafsir',
      slug: 'bn-tafseer-ibn-e-kaseer',
      isBuiltIn: false,
      sourceName: 'Tafsir API CDN (Ibn Kathir)',
      sourceUrl: 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/bn-tafseer-ibn-e-kaseer/{surah}.json',
      estimatedBytes: 24500000
    },
    {
      id: 'bn_tafsir_fathul',
      kind: 'tafsir',
      language: 'bn',
      title_bn: 'তাফসীর ফাতহুল মাজীদ',
      subtitle_bn: 'আলে-শাইখ · প্রাঞ্জল ও সম্মিলিত ব্যাখ্যা',
      provider: 'quran-com-tafsir',
      resourceId: 381,
      isBuiltIn: false,
      sourceName: 'Quran.com API v4',
      sourceUrl: 'https://api.quran.com/api/v4/tafsirs/381/by_chapter/{surah}?per_page=300',
      estimatedBytes: 9800000
    },
    {
      id: 'bn_tafsir_ahsanul',
      kind: 'tafsir',
      language: 'bn',
      title_bn: 'তাফসীর আহসানুল বায়ান',
      subtitle_bn: 'বায়ান ফাউন্ডেশন · নির্ভরযোগ্য সংক্ষিপ্ত',
      provider: 'spa5k-tafsir',
      slug: 'bn-tafsir-ahsanul-bayaan',
      isBuiltIn: false,
      sourceName: 'Tafsir API CDN (Ahsanul Bayaan)',
      sourceUrl: 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/bn-tafsir-ahsanul-bayaan/{surah}.json',
      estimatedBytes: 11200000
    },
    {
      id: 'bn_tafsir_zakaria',
      kind: 'tafsir',
      language: 'bn',
      title_bn: 'তাফসীর আবু বকর যাকারিয়া',
      subtitle_bn: 'কিং ফাহাদ কমপ্লেক্স · প্রামাণ্য তাফসীর',
      provider: 'spa5k-tafsir',
      slug: 'bn-tafsir-abu-bakr-zakaria',
      isBuiltIn: false,
      sourceName: 'Tafsir API CDN (Abu Bakr Zakaria)',
      sourceUrl: 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/bn-tafsir-abu-bakr-zakaria/{surah}.json',
      estimatedBytes: 13800000
    },
    {
      id: 'bn_tafsir_mokhtasar',
      kind: 'tafsir',
      language: 'bn',
      title_bn: 'তাফসীর আল-মুখতাসার',
      subtitle_bn: 'সহজ ও সংক্ষিপ্ত আয়াতভিত্তিক ব্যাখ্যা',
      provider: 'spa5k-tafsir',
      slug: 'bengali-mokhtasar',
      isBuiltIn: false,
      sourceName: 'Tafsir API CDN (Al-Mukhtasar)',
      sourceUrl: 'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/bengali-mokhtasar/{surah}.json',
      estimatedBytes: 4200000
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

  /**
   * Deduplicates & maps both individual and grouped/range-ayah Tafsirs
   * (e.g., Fathul Majid preceding empty ayahs -> 3-5, or Ibn Kathir consecutive identical texts -> 8-9).
   * Returns `{ groups: { [key]: { from, to, text } }, map: { [ayahStr]: key } }`.
   */
  function buildGroupedTafsirSurah(entries) {
    const list = (Array.isArray(entries) ? entries : [])
      .filter((e) => e && Number(e.ayah) > 0)
      .slice()
      .sort((a, b) => Number(a.ayah) - Number(b.ayah));

    const finalizedGroups = [];
    let pendingEmptyAyahs = [];

    for (let i = 0; i < list.length; i++) {
      const ayahNum = Number(list[i].ayah);
      const text = String(list[i].text || '').trim();

      if (!text) {
        pendingEmptyAyahs.push(ayahNum);
        continue;
      }

      if (pendingEmptyAyahs.length > 0) {
        // Grouped pattern where preceding ayahs share the upcoming commentary (e.g. Fathul Majid)
        const fromAyah = pendingEmptyAyahs[0];
        const toAyah = ayahNum;
        finalizedGroups.push({ from: fromAyah, to: toAyah, text });
        pendingEmptyAyahs = [];
      } else if (
        finalizedGroups.length > 0 &&
        finalizedGroups[finalizedGroups.length - 1].text === text &&
        finalizedGroups[finalizedGroups.length - 1].to === ayahNum - 1
      ) {
        // Grouped pattern where consecutive ayahs carry identical duplicated text (e.g. Ibn Kathir)
        finalizedGroups[finalizedGroups.length - 1].to = ayahNum;
      } else {
        finalizedGroups.push({ from: ayahNum, to: ayahNum, text });
      }
    }

    // Attach any trailing empty ayahs to the last available group so no ayah is orphaned
    if (pendingEmptyAyahs.length > 0 && finalizedGroups.length > 0) {
      finalizedGroups[finalizedGroups.length - 1].to = pendingEmptyAyahs[pendingEmptyAyahs.length - 1];
    }

    const groups = {};
    const map = {};
    for (let i = 0; i < finalizedGroups.length; i++) {
      const g = finalizedGroups[i];
      const key = g.from === g.to ? String(g.from) : `${g.from}-${g.to}`;
      groups[key] = { from: g.from, to: g.to, text: g.text };
      for (let a = g.from; a <= g.to; a++) {
        map[String(a)] = key;
      }
    }

    return { groups, map };
  }

  function resolveTafsirForAyah(surahTafsirData, ayahNum) {
    const aKey = String(parseInt(ayahNum, 10) || 1);
    if (!surahTafsirData || typeof surahTafsirData !== 'object') return null;

    if (surahTafsirData.groups && surahTafsirData.map) {
      const groupKey = surahTafsirData.map[aKey];
      if (!groupKey || !surahTafsirData.groups[groupKey]) return null;
      const g = surahTafsirData.groups[groupKey];
      const fromAyah = Number(g.from) || Number(aKey);
      const toAyah = Number(g.to) || fromAyah;
      return {
        text: g.text || '',
        fromAyah,
        toAyah,
        isGrouped: toAyah > fromAyah
      };
    }

    // Backward-compatible flat ayah map fallback
    const direct = surahTafsirData[aKey];
    if (typeof direct === 'string' && direct.trim()) {
      const n = Number(aKey);
      return { text: direct, fromAyah: n, toAyah: n, isGrouped: false };
    }
    return null;
  }

  function parseQuranComTafsirWithRanges(json) {
    const list = json && Array.isArray(json.tafsirs) ? json.tafsirs : [];
    const entries = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      let ayahNum = i + 1;
      if (item && item.verse_key && String(item.verse_key).includes(':')) {
        const parsedAyah = parseInt(String(item.verse_key).split(':')[1], 10);
        if (parsedAyah > 0) ayahNum = parsedAyah;
      }
      entries.push({
        ayah: ayahNum,
        text: sanitizeTafsirHtml(item && item.text ? item.text : '')
      });
    }
    return buildGroupedTafsirSurah(entries);
  }

  function parseSpa5kTafsirSurahResponse(json) {
    const rawList = Array.isArray(json)
      ? json
      : (json && Array.isArray(json.ayahs) ? json.ayahs : []);
    const entries = [];
    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i] || {};
      const ayahNum = parseInt(item.ayah, 10) || (i + 1);
      entries.push({
        ayah: ayahNum,
        text: sanitizeTafsirHtml(item.text || '')
      });
    }
    return buildGroupedTafsirSurah(entries);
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

    // Tafsir Adapter (Quran.com Tafsir API v4 — handles single & multi-ayah grouped ranges cleanly)
    'quran-com-tafsir': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://api.quran.com/api/v4/tafsirs/${edition.resourceId}/by_chapter/${surahNum}?per_page=300`;
        let attempt = 0;
        while (attempt < 3) {
          const res = await fetch(url, { signal: opts.signal });
          if (res.status === 429 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
            attempt++;
            continue;
          }
          if (!res.ok) throw new Error(`Quran.com Tafsir HTTP ${res.status}`);
          const json = await res.json();
          return parseQuranComTafsirWithRanges(json);
        }
        throw new Error('Quran.com Tafsir rate limited');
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
        const CONCURRENCY = 4;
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

    // Static CDN Tafsir Adapter (spa5k/tafsir_api via jsDelivr — fast parallel download & grouped-ayah dedup)
    'spa5k-tafsir': {
      async fetchSurah(edition, surahNum, opts = {}) {
        const url = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${encodeURIComponent(edition.slug)}/${surahNum}.json`;
        const res = await fetch(url, { signal: opts.signal });
        if (!res.ok) throw new Error(`Tafsir CDN HTTP ${res.status}`);
        const json = await res.json();
        return parseSpa5kTafsirSurahResponse(json);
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
        const CONCURRENCY = 8;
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

  function getDefaultTafsirIds() {
    return getCatalog('tafsir')
      .filter((e) => !String(e.id || '').startsWith('test_'))
      .map((e) => e.id);
  }

  function getSelectedTafsirIds() {
    const validIds = new Set(getCatalog('tafsir').map((e) => e.id));
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(TAFSIR_SELECTION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = Array.from(new Set(parsed.filter((id) => validIds.has(id))));
            if (filtered.length > 0) return filtered;
          }
        }
      }
    } catch (_e) {}
    return getDefaultTafsirIds();
  }

  function setSelectedTafsirIds(ids) {
    const catalogTafsirs = getCatalog('tafsir');
    const validSet = new Set(catalogTafsirs.map((e) => e.id));
    const inputSet = new Set(Array.isArray(ids) ? ids.filter((id) => validSet.has(id)) : []);
    const ordered = catalogTafsirs.map((e) => e.id).filter((id) => inputSet.has(id));
    const fallback = getDefaultTafsirIds();
    const finalIds = ordered.length > 0 ? ordered : (fallback.length > 0 ? [fallback[0]] : []);

    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(TAFSIR_SELECTION_STORAGE_KEY, JSON.stringify(finalIds));
      }
    } catch (_e) {}

    notifyChange();
    return finalIds;
  }

  function toggleTafsirSelection(editionId) {
    const current = getSelectedTafsirIds();
    const exists = current.includes(editionId);
    if (exists && current.length <= 1) {
      return { ok: false, reason: 'minimum_one_tafsir', selected: current };
    }
    const next = exists
      ? current.filter((id) => id !== editionId)
      : current.concat(editionId);
    const saved = setSelectedTafsirIds(next);
    return { ok: true, selected: saved };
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
        const supportsChunkResume = edition.provider === 'quranenc'
          || edition.provider === 'quran-com-tafsir'
          || edition.provider === 'spa5k-tafsir';
        const existingSurahs = supportsChunkResume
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

        if (supportsChunkResume) {
          await refreshEditionMetaFromDB(editionId);
        } else if (surahMap && surahMap.size > 0) {
          await saveFullEditionToDB(editionId, surahMap);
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

  function getSummaryStats(kind = 'translation') {
    const targetKind = kind === 'tafsir' ? 'tafsir' : 'translation';
    const list = getCatalog(targetKind).filter((e) => !String(e.id || '').startsWith('test_'));
    const selected = targetKind === 'tafsir' ? getSelectedTafsirIds() : getSelectedTranslationIds();
    let downloadedCount = 0;
    let totalOfflineBytes = 0;
    list.forEach((ed) => {
      const st = getEditionDownloadStatus(ed.id);
      if (st.isComplete) downloadedCount++;
      if (!ed.isBuiltIn && st.totalBytes > 0) totalOfflineBytes += st.totalBytes;
    });
    return {
      kind: targetKind,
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
    const stats = getSummaryStats('translation');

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
      sidebarDlSub.textContent = `${toBn(stats.downloadedCount)}/${toBn(stats.totalCount)}টি অফলাইনে আছে`;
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

    // Tafsir external sidebar indicators
    const tafsirStats = getSummaryStats('tafsir');
    const sidebarTafsirDlSub = document.getElementById('sidebar-tafsirs-dl-status');
    if (sidebarTafsirDlSub) {
      sidebarTafsirDlSub.textContent = `${toBn(tafsirStats.downloadedCount)}/${toBn(tafsirStats.totalCount)}টি অফলাইনে আছে`;
    }

    const sidebarTafsirDlBadge = document.getElementById('sidebar-tafsirs-dl-badge');
    if (sidebarTafsirDlBadge) {
      sidebarTafsirDlBadge.textContent = tafsirStats.downloadedCount >= tafsirStats.totalCount ? 'সম্পূর্ণ' : 'ম্যানেজ';
      sidebarTafsirDlBadge.classList.toggle('done', tafsirStats.downloadedCount >= tafsirStats.totalCount);
    }
  }

  // ============================================================
  // COMPACT EDITION PICKER & OFFLINE DOWNLOAD MODAL (TRANSLATION / TAFSIR)
  // ============================================================
  let activeModalBackdrop = null;
  let activeModalKind = 'translation';

  function toast(message, type = 'info') {
    if (global && global.UIOverlay && typeof global.UIOverlay.toast === 'function') {
      global.UIOverlay.toast({ message, type });
    }
  }

  function renderManagerModalBody(modalBox, kind = activeModalKind) {
    if (!modalBox) return;
    const targetKind = kind === 'tafsir' ? 'tafsir' : 'translation';
    const Icons = (global && global.Icons) || {};
    const list = getCatalog(targetKind).filter((e) => !String(e.id || '').startsWith('test_'));
    const selectedIds = new Set(targetKind === 'tafsir' ? getSelectedTafsirIds() : getSelectedTranslationIds());
    const stats = getSummaryStats(targetKind);

    const rowsHtml = list.map((ed) => {
      const isSelected = selectedIds.has(ed.id);
      const st = getEditionDownloadStatus(ed.id);

      let sizeLabel = '';
      let actionHtml = '';

      if (ed.isBuiltIn) {
        sizeLabel = formatBytesBn(ed.estimatedBytes);
        actionHtml = `
          <span class="ed-row-status-icon is-saved" title="বিল্ট-ইন সংরক্ষিত" aria-label="বিল্ট-ইন সংরক্ষিত">
            <span class="icon" aria-hidden="true">${Icons.checkCircle || Icons.check || ''}</span>
          </span>
        `;
      } else if (st.isDownloading) {
        sizeLabel = `${toBn(st.percent)}%`;
        actionHtml = `
          <button type="button" class="ed-row-icon-btn is-downloading tabular-nums" data-ed-stop="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} ডাউনলোড থামান" title="থামান">
            <span class="ed-row-pct">${toBn(st.percent)}%</span>
          </button>
        `;
      } else if (st.isComplete) {
        sizeLabel = formatBytesBn(st.totalBytes || ed.estimatedBytes);
        actionHtml = `
          <button type="button" class="ed-row-icon-btn is-delete" data-ed-delete="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} অফলাইন ডাটা মুছুন" title="মুছুন">
            <span class="icon" aria-hidden="true">${Icons.trash || ''}</span>
          </button>
        `;
      } else {
        sizeLabel = `~${formatBytesBn(ed.estimatedBytes)}`;
        actionHtml = `
          <button type="button" class="ed-row-icon-btn is-download" data-ed-download="${escapeHtml(ed.id)}" aria-label="${escapeHtml(ed.title_bn)} অফলাইনে ডাউনলোড করুন" title="ডাউনলোড">
            <span class="icon" aria-hidden="true">${Icons.download || ''}</span>
          </button>
        `;
      }

      const progressBarHtml = st.isDownloading
        ? `
          <div class="ed-row-progress" aria-label="ডাউনলোড অগ্রগতি">
            <div class="ed-row-progress-fill" style="width:${Math.max(4, st.percent)}%"></div>
          </div>
        `
        : '';

      return `
        <div class="ed-row ${isSelected ? 'is-selected' : ''} ${st.isDownloading ? 'is-downloading' : ''}" data-ed-card="${escapeHtml(ed.id)}">
          <div class="ed-row-main">
            <button type="button" class="ed-row-toggle" data-ed-toggle="${escapeHtml(ed.id)}" role="checkbox" aria-checked="${isSelected ? 'true' : 'false'}" aria-label="${escapeHtml(ed.title_bn)} প্রদর্শনের জন্য নির্বাচন করুন">
              <span class="ed-check-box ${isSelected ? 'checked' : ''}" aria-hidden="true">
                ${isSelected ? (Icons.check || '✓') : ''}
              </span>
              <span class="ed-row-text">
                <strong class="ed-row-title">${escapeHtml(ed.title_bn)}</strong>
                <span class="ed-row-sub">${escapeHtml(ed.subtitle_bn)}</span>
              </span>
            </button>
            <div class="ed-row-right">
              <span class="ed-row-size tabular-nums">${sizeLabel}</span>
              ${actionHtml}
            </div>
          </div>
          ${progressBarHtml}
        </div>
      `;
    }).join('');

    const listEl = modalBox.querySelector('#ed-list-body');
    const summaryEl = modalBox.querySelector('#ed-modal-summary');

    if (summaryEl) {
      summaryEl.textContent = `${toBn(stats.selectedCount)}টি নির্বাচিত · ${toBn(stats.downloadedCount)}/${toBn(stats.totalCount)}টি অফলাইনে`;
    }
    if (listEl) {
      listEl.innerHTML = rowsHtml;
      wireModalCardEvents(modalBox, targetKind);
    }
  }

  function wireModalCardEvents(modalBox, kind = activeModalKind) {
    const isTafsir = kind === 'tafsir';

    modalBox.querySelectorAll('[data-ed-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.edToggle;
        const res = isTafsir ? toggleTafsirSelection(id) : toggleTranslationSelection(id);
        if (!res.ok) {
          toast(isTafsir ? 'অন্তত ১টি বাংলা তাফসীর নির্বাচিত থাকতে হবে।' : 'অন্তত ১টি বাংলা অনুবাদ নির্বাচিত থাকতে হবে।', 'warning');
          return;
        }
        renderManagerModalBody(modalBox, kind);
        if (global && global.QuranApp) {
          if (isTafsir && typeof global.QuranApp.onTafsirsChanged === 'function') {
            global.QuranApp.onTafsirsChanged(res.selected);
          } else if (!isTafsir && typeof global.QuranApp.onTranslationsChanged === 'function') {
            global.QuranApp.onTranslationsChanged(res.selected);
          }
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
            if (global && global.QuranApp) {
              if (ed.kind === 'tafsir' && typeof global.QuranApp.onTafsirsChanged === 'function') {
                global.QuranApp.onTafsirsChanged(getSelectedTafsirIds());
              } else if (ed.kind !== 'tafsir' && typeof global.QuranApp.onTranslationsChanged === 'function') {
                global.QuranApp.onTranslationsChanged(getSelectedTranslationIds());
              }
            }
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
        if (global && global.QuranApp && ed) {
          if (ed.kind === 'tafsir' && typeof global.QuranApp.onTafsirsChanged === 'function') {
            global.QuranApp.onTafsirsChanged(getSelectedTafsirIds());
          } else if (ed.kind !== 'tafsir' && typeof global.QuranApp.onTranslationsChanged === 'function') {
            global.QuranApp.onTranslationsChanged(getSelectedTranslationIds());
          }
        }
      };
    });
  }

  function openManagerModal(kind = 'translation') {
    if (typeof document === 'undefined') return;
    const targetKind = kind === 'tafsir' ? 'tafsir' : 'translation';
    if (activeModalBackdrop && activeModalBackdrop.isConnected) {
      if (activeModalKind === targetKind && activeModalBackdrop.classList.contains('visible')) return;
      activeModalBackdrop.remove();
      activeModalBackdrop = null;
      activeModalKind = null;
    }
    document.querySelectorAll('.ed-modal-backdrop').forEach((el) => el.remove());
    activeModalKind = targetKind;

    const Icons = (global && global.Icons) || {};
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-modal-backdrop ed-modal-backdrop';
    backdrop.dataset.edKind = targetKind;

    const modalBox = document.createElement('div');
    modalBox.className = 'ed-modal-box';
    modalBox.setAttribute('role', 'dialog');
    modalBox.setAttribute('aria-modal', 'true');
    modalBox.setAttribute('aria-labelledby', 'ed-modal-title');

    const modalTitle = targetKind === 'tafsir' ? 'বাংলা তাফসীর' : 'বাংলা অনুবাদ';

    modalBox.innerHTML = `
      <div class="ed-modal-header">
        <div class="ed-modal-title-wrap">
          <h3 class="ed-modal-title" id="ed-modal-title">${modalTitle}</h3>
          <p class="ed-modal-summary tabular-nums" id="ed-modal-summary"></p>
        </div>
        <button type="button" class="ed-modal-close" id="ed-modal-close" aria-label="বন্ধ করুন">
          <span class="icon">${Icons.close || ''}</span>
        </button>
      </div>
      <div class="ed-modal-body" id="ed-list-body"></div>
    `;

    backdrop.appendChild(modalBox);
    document.body.appendChild(backdrop);
    document.body.classList.add('overlay-open');
    activeModalBackdrop = backdrop;

    const closeModal = () => {
      unsubscribe();
      backdrop.classList.remove('visible');
      document.removeEventListener('keydown', onEsc);
      if (activeModalBackdrop === backdrop) {
        activeModalBackdrop = null;
        activeModalKind = null;
      }
      setTimeout(() => {
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (!document.querySelector('.ui-modal-backdrop.visible') && !document.getElementById('left-sidebar')?.classList.contains('open')) {
          document.body.classList.remove('overlay-open');
        }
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

    const unsubscribe = onChange(() => {
      if (activeModalBackdrop === backdrop && modalBox.isConnected) {
        renderManagerModalBody(modalBox, activeModalKind);
      }
    });

    renderManagerModalBody(modalBox, targetKind);
    requestAnimationFrame(() => backdrop.classList.add('visible'));
  }

  function openTafsirManagerModal() {
    openManagerModal('tafsir');
  }

  // Reconcile metadata on browser boot
  if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
    reconcileIndex();
  }

  return {
    DB_NAME,
    DB_VERSION,
    SELECTION_STORAGE_KEY,
    TAFSIR_SELECTION_STORAGE_KEY,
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
    buildGroupedTafsirSurah,
    resolveTafsirForAyah,
    parseQuranComTafsirWithRanges,
    parseSpa5kTafsirSurahResponse,
    splitFullQuranFlatVersesToSurahs,
    parseQuranComSurahResponse,
    parseAlQuranCloudSurahResponse,
    parseAlQuranCloudFullResponse,
    parseQuranEncSurahResponse,
    getSelectedTranslationIds,
    setSelectedTranslationIds,
    toggleTranslationSelection,
    getSelectedTafsirIds,
    setSelectedTafsirIds,
    toggleTafsirSelection,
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
    openManagerModal,
    openTafsirManagerModal
  };
});
