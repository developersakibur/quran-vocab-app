/* ============================================================
   UTHMANI TAJWEED COLOR ENGINE
   - Deterministic, rule-based highlighter for Uthmani Quranic script
   - 100% character-preserving: stripping HTML tags returns the exact
     byte-for-byte original Uthmani string (never alters Quran text)
   - Only applies inline color classes so Arabic cursive ligatures stay intact
   ============================================================ */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'quran-tajweed-mode-v1';

  // Unicode combining marks / diacritics in Uthmani script
  const COMBINING_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/;
  const SUKOON_RE = /[\u0652\u06E1]/; // Standard sukoon + Uthmani small khah
  const SHADDAH = '\u0651';
  const TANWEEN_RE = /[\u064B\u064C\u064D]/;
  const MADDAH_RE = /[\u0653\u06E4]/;
  const IQLAB_MARK_RE = /[\u06E2\u06ED]/; // Small high/low meem
  const SILENT_MARK_RE = /[\u06DF\u06E0]/; // Small high rounded/upright zero

  const QALQALAH_LETTERS = new Set(['ق', 'ط', 'ب', 'ج', 'د']);
  const IDGHAM_GHUNNAH_LETTERS = new Set(['ي', 'ن', 'م', 'و']);
  const IDGHAM_NO_GHUNNAH_LETTERS = new Set(['ل', 'ر']);
  const IKHFA_LETTERS = new Set([
    'ت', 'ث', 'ج', 'د', 'ذ', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ف', 'ق', 'ك',
  ]);

  const LEGEND_ITEMS = [
    { id: 'ghunnah', cls: 'tj-ghunnah', labelBn: 'গুন্নাহ', descBn: 'নুন/মীম তাশদীদ (২ হারাকাত)' },
    { id: 'ikhfa', cls: 'tj-ikhfa', labelBn: 'ইখফা', descBn: 'নুন সাকিন/তানবীন গোপন উচ্চারণ' },
    { id: 'idgham', cls: 'tj-idgham', labelBn: 'ইদগাম', descBn: 'মিলিয়ে পড়া (ইয়ারমালুন)' },
    { id: 'iqlab', cls: 'tj-iqlab', labelBn: 'ইকলাব', descBn: 'নুন/তানবীন মীমে রূপান্তর' },
    { id: 'qalqalah', cls: 'tj-qalqalah', labelBn: 'কলকলাহ', descBn: 'প্রতিধ্বনি (ক্বুতুবু জাদ্দিন)' },
    { id: 'madd', cls: 'tj-madd', labelBn: 'মাদ্দ', descBn: 'দীর্ঘ টান (৪–৬ হারাকাত)' },
    { id: 'silent', cls: 'tj-silent', labelBn: 'অনুচ্চারিত', descBn: 'হামযাতুল ওয়াসল / নীরব অক্ষর' },
  ];

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Splits an Uthmani string into base-character clusters (base char + its following combining marks).
   * Concatenating cluster.raw across all clusters reproduces the exact original string.
   */
  function tokenizeClusters(text) {
    const clusters = [];
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (COMBINING_RE.test(ch) && clusters.length > 0) {
        const last = clusters[clusters.length - 1];
        last.marks += ch;
        last.raw += ch;
      } else {
        clusters.push({ base: ch, marks: '', raw: ch });
      }
    }
    return clusters;
  }

  function findNextLetterCluster(clusters, fromIndex) {
    for (let j = fromIndex + 1; j < clusters.length; j++) {
      const b = clusters[j].base;
      if (b === ' ' || b === '\u00A0' || b === '\u200C' || b === '\u200D') continue;
      // Skip standalone Quranic stop signs
      if (/[\u06D6-\u06ED]/.test(b)) continue;
      return { index: j, cluster: clusters[j] };
    }
    return null;
  }

  /**
   * Classifies each cluster with an optional Tajweed CSS class.
   * Works on both single words (with optional nextWordFirstChar) and full ayah strings.
   */
  function highlightTajweedHtml(arabicText, nextWordArabic) {
    const str = String(arabicText || '');
    if (!str) return '';

    const clusters = tokenizeClusters(str);
    const nextClusters = nextWordArabic ? tokenizeClusters(nextWordArabic) : null;
    const classes = new Array(clusters.length).fill(null);

    function getNextLetter(i) {
      const inWord = findNextLetterCluster(clusters, i);
      if (inWord) return inWord.cluster;
      if (nextClusters && nextClusters.length > 0) {
        // First actual letter of next word (skipping Hamzat Wasl if followed by Lam/letter)
        for (let k = 0; k < nextClusters.length; k++) {
          const b = nextClusters[k].base;
          if (b === ' ' || /[\u06D6-\u06ED]/.test(b)) continue;
          return nextClusters[k];
        }
      }
      return null;
    }

    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const base = c.base;
      const marks = c.marks;

      if (base === ' ' || base === '\u00A0') continue;

      // 1. Hamzat Wasl or Silent zero-marked letter (e.g., silent Alef in واْ)
      if (base === '\u0671' || SILENT_MARK_RE.test(marks)) {
        classes[i] = 'tj-silent';
        continue;
      }

      // 2. Maddah (long madd 4-6 counts)
      if (MADDAH_RE.test(marks) || base === '\u0622') {
        classes[i] = 'tj-madd';
        continue;
      }

      // 3. Iqlab explicit Uthmani small high/low meem mark
      if (IQLAB_MARK_RE.test(marks)) {
        classes[i] = 'tj-iqlab';
        continue;
      }

      // 4. Ghunnah: Noon or Meem with Shaddah
      if ((base === 'ن' || base === 'م') && marks.includes(SHADDAH)) {
        classes[i] = 'tj-ghunnah';
        continue;
      }

      // 5. Qalqalah: ق ط ب ج د with Sukoon
      if (QALQALAH_LETTERS.has(base) && SUKOON_RE.test(marks)) {
        classes[i] = 'tj-qalqalah';
        continue;
      }

      // 6. Meem Sakinah rules (م with sukoon or bare م before ب / م)
      const isMeemSakinah = base === 'م' && (SUKOON_RE.test(marks) || marks === '');
      if (isMeemSakinah) {
        const nextL = getNextLetter(i);
        if (nextL) {
          if (nextL.base === 'ب') {
            classes[i] = 'tj-ikhfa'; // Ikhfa Shafawi
            continue;
          }
          if (nextL.base === 'م') {
            classes[i] = 'tj-idgham'; // Idgham Shafawi
            continue;
          }
        }
      }

      // 7. Noon Sakinah (ن with sukoon or bare Uthmani ن) or Tanween
      const isNoonSakinah = base === 'ن' && (SUKOON_RE.test(marks) || marks === '');
      const hasTanween = TANWEEN_RE.test(marks);
      if (isNoonSakinah || hasTanween) {
        const nextL = getNextLetter(i);
        if (nextL) {
          const nb = nextL.base;
          if (nb === 'ب') {
            classes[i] = 'tj-iqlab';
            continue;
          }
          if (IDGHAM_GHUNNAH_LETTERS.has(nb) || IDGHAM_NO_GHUNNAH_LETTERS.has(nb)) {
            classes[i] = 'tj-idgham';
            continue;
          }
          if (IKHFA_LETTERS.has(nb)) {
            classes[i] = 'tj-ikhfa';
            continue;
          }
        }
      }
    }

    // Merge consecutive clusters with the same class into minimal spans
    let html = '';
    let idx = 0;
    while (idx < clusters.length) {
      const cls = classes[idx];
      let chunk = clusters[idx].raw;
      let j = idx + 1;
      while (j < clusters.length && classes[j] === cls) {
        chunk += clusters[j].raw;
        j++;
      }
      if (cls) {
        html += `<span class="${cls}">${escapeHtml(chunk)}</span>`;
      } else {
        html += escapeHtml(chunk);
      }
      idx = j;
    }

    return html;
  }

  function isEnabled() {
    try {
      return global.localStorage && global.localStorage.getItem(STORAGE_KEY) === '1';
    } catch (_e) {
      return false;
    }
  }

  function setEnabled(enabled) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
      }
    } catch (_e) {
      // Ignore storage errors
    }
    return Boolean(enabled);
  }

  function renderLegendHtml() {
    const itemsHtml = LEGEND_ITEMS.map(
      (item) => `
        <span class="tajweed-legend-item" title="${item.descBn}">
          <span class="tajweed-legend-swatch ${item.cls}" aria-hidden="true">●</span>
          <span>${item.labelBn}</span>
        </span>
      `
    ).join('');
    return `
      <div class="tajweed-legend-bar" id="tajweed-legend-bar" aria-label="তাজবীদ রঙের নির্দেশিকা">
        <span class="tajweed-legend-title">তাজবীদ:</span>
        <div class="tajweed-legend-items">${itemsHtml}</div>
      </div>
    `;
  }

  function syncUI() {
    const enabled = isEnabled();
    if (typeof document !== 'undefined') {
      const switchBtn = document.getElementById('sidebar-toggle-tajweed');
      if (switchBtn) {
        switchBtn.classList.toggle('active', enabled);
        switchBtn.setAttribute('aria-checked', enabled ? 'true' : 'false');
      }
    }
    return enabled;
  }

  const TajweedEngine = {
    LEGEND_ITEMS,
    highlightTajweedHtml,
    isEnabled,
    setEnabled,
    syncUI,
    renderLegendHtml,
  };

  global.TajweedEngine = TajweedEngine;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TajweedEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
