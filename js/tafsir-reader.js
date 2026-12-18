/* ============================================================
   SINGLE-PAGE AYAH TAFSIR READER (তাফসীর রিডার)
   ------------------------------------------------------------
   - Pure helper exports (UMD) for Prev/Next Ayah calculation,
     grouped range notice text, and XSS-safe multi-paragraph prose.
   - Collapsible accordion view for selected Bangla Tafsirs with
     lazy offline-first IndexedDB loading & instant Prev/Next Ayah
     navigation across Surahs.
   ============================================================ */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TafsirReader = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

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

  /**
   * Formats sanitized plain Tafsir prose into clean, XSS-safe paragraphs.
   */
  function formatTafsirParagraphsHtml(rawText) {
    const cleaned = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
    if (!cleaned) return '';
    const blocks = cleaned
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    if (blocks.length === 0) return '';
    return blocks
      .map((block) => `<p class="tafsir-para">${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
      .join('');
  }

  /**
   * Resolves grouped-ayah range banner copy when multiple ayahs share one commentary.
   */
  function resolveGroupBannerText(resolved) {
    if (!resolved || !resolved.isGrouped) return '';
    const fromNum = Number(resolved.fromAyah);
    const toNum = Number(resolved.toAyah);
    if (!fromNum || !toNum || toNum <= fromNum) return '';
    return `এই ব্যাখ্যাটি আয়াত ${toBn(fromNum)}–${toBn(toNum)} পর্যন্ত সম্মিলিত তাফসীর`;
  }

  /**
   * Computes exact adjacent Ayah coordinates across Surah boundaries.
   */
  function getAdjacentAyahRef(surahNum, ayahNum, surahsMeta) {
    const sNum = parseInt(surahNum, 10) || 1;
    const aNum = parseInt(ayahNum, 10) || 1;
    const list = Array.isArray(surahsMeta) ? surahsMeta : [];
    const bySurah = new Map();
    list.forEach((s) => {
      if (s && s.surah) bySurah.set(Number(s.surah), Number(s.total_ayahs) || 1);
    });

    const curTotal = bySurah.get(sNum) || aNum;

    let prev = null;
    if (aNum > 1) {
      prev = { surah: sNum, ayah: aNum - 1 };
    } else if (sNum > 1) {
      const prevSurahTotal = bySurah.get(sNum - 1) || 1;
      prev = { surah: sNum - 1, ayah: prevSurahTotal };
    }

    let next = null;
    if (aNum < curTotal) {
      next = { surah: sNum, ayah: aNum + 1 };
    } else if (sNum < 114) {
      next = { surah: sNum + 1, ayah: 1 };
    }

    return { prev, next, totalAyahs: curTotal };
  }

  // Persist user's expanded accordion choices across Ayah Prev/Next navigation in this session
  const expandedTafsirIds = new Set();
  let activeRenderSeq = 0;

  async function render(container, opts = {}) {
    if (!container) return { prev: null, next: null };

    const seq = ++activeRenderSeq;
    const surahNum = parseInt(opts.surah, 10) || 1;
    const ayahNum = parseInt(opts.ayah, 10) || 1;
    const onNavigateAyah = typeof opts.onNavigateAyah === 'function' ? opts.onNavigateAyah : () => {};
    const onPlayAyahAudio = typeof opts.onPlayAyahAudio === 'function' ? opts.onPlayAyahAudio : null;
    const onOpenManager = typeof opts.onOpenManager === 'function'
      ? opts.onOpenManager
      : () => {
          if (global.QuranEditions && typeof global.QuranEditions.openTafsirManagerModal === 'function') {
            global.QuranEditions.openTafsirManagerModal();
          }
        };

    const QuranDB = global.QuranDB;
    const Editions = global.QuranEditions;
    const Tajweed = global.TajweedEngine;
    const Icons = (global && global.Icons) || {};

    container.innerHTML = '<div class="loading-spinner" style="margin:40px auto"></div>';

    let surahsMeta = [];
    let surahData = null;
    try {
      [surahsMeta, surahData] = await Promise.all([
        QuranDB.getSurahsMeta(),
        QuranDB.loadSurah(surahNum)
      ]);
    } catch (_err) {
      if (seq !== activeRenderSeq) return { prev: null, next: null };
      container.innerHTML = '<div class="card error-box">আয়াতের তথ্য লোড করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।</div>';
      return { prev: null, next: null };
    }

    if (seq !== activeRenderSeq) return { prev: null, next: null };

    const ayahs = (surahData && Array.isArray(surahData.ayahs)) ? surahData.ayahs : [];
    const safeAyahObj = ayahs.find((a) => Number(a.ayah) === ayahNum) || ayahs[0];
    if (!safeAyahObj) {
      container.innerHTML = '<div class="card error-box">আয়াতটি খুঁজে পাওয়া যায়নি।</div>';
      return { prev: null, next: null };
    }

    const actualAyahNum = Number(safeAyahObj.ayah);
    const adj = getAdjacentAyahRef(surahNum, actualAyahNum, surahsMeta);
    const surahMeta = (surahsMeta || []).find((s) => Number(s.surah) === surahNum);
    const surahNameBn = surahMeta
      ? (surahMeta.name_bn_script || surahMeta.name_transliteration || `সূরা ${toBn(surahNum)}`)
      : `সূরা ${toBn(surahNum)}`;

    // Sync topbar title & eyebrow cleanly
    const topTitleEl = document.getElementById('topbar-title');
    const topEyebrowEl = document.getElementById('topbar-eyebrow');
    if (topTitleEl) topTitleEl.textContent = `তাফসীর · ${toBn(surahNum)}:${toBn(actualAyahNum)}`;
    if (topEyebrowEl) topEyebrowEl.textContent = `${surahNameBn} · আয়াত ${toBn(actualAyahNum)}/${toBn(adj.totalAyahs)}`;

    const tajweedOn = Boolean(Tajweed && Tajweed.isEnabled());
    const arabicHtml = tajweedOn && Tajweed
      ? Tajweed.highlightTajweedHtml(safeAyahObj.arabic)
      : escapeHtml(safeAyahObj.arabic || '');

    const selectedTranslationIds = Editions && typeof Editions.getSelectedTranslationIds === 'function'
      ? Editions.getSelectedTranslationIds()
      : ['bn_muhiuddin'];

    const selectedTafsirIds = Editions && typeof Editions.getSelectedTafsirIds === 'function'
      ? Editions.getSelectedTafsirIds()
      : [];

    const tafsirEditions = selectedTafsirIds
      .map((id) => (Editions ? Editions.getEdition(id) : null))
      .filter(Boolean);

    function renderTranslationsHtml(editionsList) {
      const showAuthors = selectedTranslationIds.length > 1 || (selectedTranslationIds[0] && selectedTranslationIds[0] !== 'bn_muhiuddin');
      return selectedTranslationIds.map((id) => {
        const ed = Editions ? Editions.getEdition(id) : null;
        const title = ed ? ed.title_bn : 'মাওলানা মুহিউদ্দীন খান';
        let text = '';
        if (Array.isArray(editionsList)) {
          const match = editionsList.find((it) => it.edition && it.edition.id === id);
          if (match && match.ayahs && match.ayahs[String(actualAyahNum)]) {
            text = match.ayahs[String(actualAyahNum)];
          }
        }
        if (!text && id === 'bn_muhiuddin') {
          text = safeAyahObj.translation_bn || '';
        }
        const authorHtml = showAuthors ? `<div class="ayah-trans-author">${escapeHtml(title)}</div>` : '';
        const bodyHtml = text
          ? `<p class="ayah-translation-box-text">${escapeHtml(text)}</p>`
          : `<p class="ayah-translation-box-text ayah-trans-loading">অনুবাদ লোড হচ্ছে…</p>`;
        return `<div class="ayah-trans-item">${authorHtml}${bodyHtml}</div>`;
      }).join('');
    }

    const accordionHtml = tafsirEditions.map((ed) => {
      const st = Editions ? Editions.getEditionDownloadStatus(ed.id) : { isComplete: false };
      const isExpanded = expandedTafsirIds.has(ed.id);
      const offlineText = st.isComplete ? 'অফলাইন সংরক্ষিত' : 'অনলাইন';
      return `
        <section class="tafsir-acc-item ${isExpanded ? 'is-open' : ''}" data-tafsir-id="${escapeHtml(ed.id)}">
          <button type="button" class="tafsir-acc-trigger" id="tafsir-trigger-${escapeHtml(ed.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}" aria-controls="tafsir-panel-${escapeHtml(ed.id)}">
            <span class="tafsir-acc-meta">
              <strong class="tafsir-acc-title">${escapeHtml(ed.title_bn)}</strong>
              <span class="tafsir-acc-sub">${escapeHtml(ed.subtitle_bn)} · <span class="tafsir-acc-source ${st.isComplete ? 'is-offline' : ''}">${offlineText}</span></span>
            </span>
            <span class="tafsir-acc-chevron" aria-hidden="true">${Icons.chevronDown || ''}</span>
          </button>
          <div class="tafsir-acc-panel" id="tafsir-panel-${escapeHtml(ed.id)}" aria-labelledby="tafsir-trigger-${escapeHtml(ed.id)}" ${isExpanded ? '' : 'hidden'}>
            <div class="tafsir-acc-content"></div>
          </div>
        </section>
      `;
    }).join('');

    container.innerHTML = `
      <div class="word-nav-bar tafsir-nav-bar">
        <button type="button" class="word-nav-btn" id="tafsir-prev-ayah-btn" ${!adj.prev ? 'disabled' : ''} aria-label="পূর্ববর্তী আয়াত">
          <span class="icon">${Icons.arrowLeft || ''}</span>
          <span>পূর্ববর্তী</span>
        </button>
        <div class="word-nav-info">
          <span class="nav-surah-name">${escapeHtml(surahNameBn)}</span>
          <span class="nav-pos-badge tabular-nums">আয়াত ${toBn(actualAyahNum)} / ${toBn(adj.totalAyahs)}</span>
        </div>
        <button type="button" class="word-nav-btn" id="tafsir-next-ayah-btn" ${!adj.next ? 'disabled' : ''} aria-label="পরবর্তী আয়াত">
          <span>পরবর্তী</span>
          <span class="icon">${Icons.arrowRight || ''}</span>
        </button>
      </div>

      <article class="ayah-card tafsir-ayah-card">
        <div class="ayah-meta-header">
          <div class="ayah-badge tabular-nums">
            <span class="icon">${Icons.book || ''}</span>
            <span>আয়াত ${toBn(surahNum)}:${toBn(actualAyahNum)}</span>
          </div>
          <div class="ayah-actions">
            ${onPlayAyahAudio ? `
              <button type="button" class="ayah-audio-btn" id="tafsir-play-ayah-btn" aria-label="আয়াত তিলাওয়াত শুনুন" title="আয়াত তিলাওয়াত শুনুন">
                <span class="icon">${Icons.speaker || ''}</span>
              </button>
            ` : ''}
          </div>
        </div>
        <div class="tafsir-ayah-arabic" dir="rtl">${arabicHtml}</div>
        <div class="ayah-translation-box" id="tafsir-ayah-translations-box">
          ${renderTranslationsHtml(null)}
        </div>
      </article>

      <div class="tafsir-section-head">
        <div class="tafsir-section-meta">
          <h2 class="tafsir-section-title">তাফসীরসমূহ</h2>
          <span class="tafsir-section-sub tabular-nums">${toBn(tafsirEditions.length)}টি তাফসীর · ক্লিক করে পড়ুন</span>
        </div>
        <button type="button" class="tafsir-manage-btn" id="btn-tafsir-reader-manage" aria-label="বাংলা তাফসীর ডাউনলোড ও নির্বাচন করুন">
          <span class="icon" aria-hidden="true">${Icons.download || ''}</span>
          <span>তাফসীর ম্যানেজ</span>
        </button>
      </div>

      <div class="tafsir-accordion-list" id="tafsir-accordion-list">
        ${accordionHtml}
      </div>
    `;

    // Wire Navigation
    const prevBtn = container.querySelector('#tafsir-prev-ayah-btn');
    const nextBtn = container.querySelector('#tafsir-next-ayah-btn');
    if (prevBtn && adj.prev) {
      prevBtn.onclick = () => onNavigateAyah(adj.prev.surah, adj.prev.ayah);
    }
    if (nextBtn && adj.next) {
      nextBtn.onclick = () => onNavigateAyah(adj.next.surah, adj.next.ayah);
    }

    const playBtn = container.querySelector('#tafsir-play-ayah-btn');
    if (playBtn && onPlayAyahAudio) {
      playBtn.onclick = () => onPlayAyahAudio(surahNum, actualAyahNum);
    }

    const manageBtn = container.querySelector('#btn-tafsir-reader-manage');
    if (manageBtn) {
      manageBtn.onclick = () => onOpenManager();
    }

    // Load active translations asynchronously into Ayah reference card
    if (Editions && typeof Editions.loadSelectedTranslationsForSurah === 'function') {
      Editions.loadSelectedTranslationsForSurah(surahNum, ayahs).then((list) => {
        if (seq !== activeRenderSeq) return;
        const box = container.querySelector('#tafsir-ayah-translations-box');
        if (box) box.innerHTML = renderTranslationsHtml(list);
      }).catch(() => {});
    }

    // Accordion loader helper
    async function loadAccordionContent(itemEl, tafsirId, forceRetry = false) {
      if (!itemEl || !Editions) return;
      const contentEl = itemEl.querySelector('.tafsir-acc-content');
      if (!contentEl) return;
      if (!forceRetry && itemEl.dataset.loaded === '1') return;

      contentEl.innerHTML = `
        <div class="tafsir-acc-loading">
          <div class="loading-spinner loading-spinner-sm"></div>
          <span>তাফসীর লোড হচ্ছে…</span>
        </div>
      `;

      try {
        const surahTafsirData = await Editions.loadSurahEdition(tafsirId, surahNum);
        if (seq !== activeRenderSeq || !itemEl.isConnected) return;

        const resolved = Editions.resolveTafsirForAyah(surahTafsirData, actualAyahNum);
        if (!resolved || !resolved.text) {
          itemEl.dataset.loaded = '0';
          contentEl.innerHTML = `
            <div class="tafsir-acc-empty">
              <p>এই আয়াতের জন্য তাফসীর পাওয়া যায়নি।</p>
            </div>
          `;
          return;
        }

        const rangeBannerText = resolveGroupBannerText(resolved);
        const bannerHtml = rangeBannerText
          ? `
            <div class="tafsir-range-banner" role="note">
              <span class="icon" aria-hidden="true">${Icons.layers || Icons.book || ''}</span>
              <span>${escapeHtml(rangeBannerText)}</span>
            </div>
          `
          : '';

        const bodyHtml = formatTafsirParagraphsHtml(resolved.text);
        itemEl.dataset.loaded = '1';
        contentEl.innerHTML = `${bannerHtml}<div class="tafsir-acc-prose">${bodyHtml}</div>`;
      } catch (_err) {
        if (seq !== activeRenderSeq || !itemEl.isConnected) return;
        itemEl.dataset.loaded = '0';
        contentEl.innerHTML = `
          <div class="tafsir-acc-error">
            <p>অফলাইনে সংরক্ষিত নেই — ইন্টারনেট চালু করুন অথবা অফলাইনে ডাউনলোড করুন।</p>
            <div class="tafsir-acc-error-actions">
              <button type="button" class="tafsir-inline-btn" data-tafsir-retry="${escapeHtml(tafsirId)}">পুনরায় চেষ্টা করুন</button>
              <button type="button" class="tafsir-inline-btn primary" data-tafsir-dl-open="1">অফলাইনে ডাউনলোড করুন</button>
            </div>
          </div>
        `;
        const retryBtn = contentEl.querySelector('[data-tafsir-retry]');
        if (retryBtn) {
          retryBtn.onclick = () => loadAccordionContent(itemEl, tafsirId, true);
        }
        const dlBtn = contentEl.querySelector('[data-tafsir-dl-open]');
        if (dlBtn) {
          dlBtn.onclick = () => onOpenManager();
        }
      }
    }

    // Wire collapsible accordion triggers + auto-load any already-expanded Tafsirs
    container.querySelectorAll('.tafsir-acc-item').forEach((itemEl) => {
      const id = itemEl.dataset.tafsirId;
      const trigger = itemEl.querySelector('.tafsir-acc-trigger');
      const panel = itemEl.querySelector('.tafsir-acc-panel');
      if (!trigger || !panel || !id) return;

      if (expandedTafsirIds.has(id)) {
        loadAccordionContent(itemEl, id, false);
      }

      trigger.onclick = () => {
        const willOpen = !itemEl.classList.contains('is-open');
        itemEl.classList.toggle('is-open', willOpen);
        trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) {
          panel.removeAttribute('hidden');
          expandedTafsirIds.add(id);
          loadAccordionContent(itemEl, id, false);
        } else {
          panel.setAttribute('hidden', '');
          expandedTafsirIds.delete(id);
        }
      };
    });

    return { prev: adj.prev, next: adj.next };
  }

  return {
    formatTafsirParagraphsHtml,
    resolveGroupBannerText,
    getAdjacentAyahRef,
    render
  };
});
