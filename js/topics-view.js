/* ============================================================
   THEMATIC QURAN AYAHS VIEW (বিষয়ভিত্তিক কুরআনের আয়াত)
   - Loads verified topics catalog from data/topics-index.json
   - Hydrates actual Uthmani Arabic, word-by-word tokens, and Bengali
     translations directly from offline-cached Surah files via QuranDB
   - Supports live Tajweed Color toggle, Ayah Copy, Canvas Share Card,
     word detail tap, and direct jump to Surah reading context
   ============================================================ */
(function (global) {
  'use strict';

  const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  let cachedCatalog = null;

  function toBn(val) {
    return String(val ?? '').replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
  }

  async function loadTopicsCatalog() {
    if (cachedCatalog) return cachedCatalog;
    const res = await fetch('data/topics-index.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    cachedCatalog = await res.json();
    return cachedCatalog;
  }

  async function renderTopicsView(container, options = {}) {
    if (!container) return;
    const Icons = global.Icons || {};
    const QuranDB = global.QuranDB;
    const selectedTopicId = options.topicId || null;
    const onSelectTopic = options.onSelectTopic || (() => {});
    const onBackToTopics = options.onBackToTopics || (() => {});
    const onOpenSurahAyah = options.onOpenSurahAyah || (() => {});
    const onOpenWord = options.onOpenWord || (() => {});
    const onPlayWordAudio = options.onPlayWordAudio || (() => {});

    container.innerHTML = '<div class="loading-spinner" style="margin:40px auto"></div>';

    let catalog;
    try {
      catalog = await loadTopicsCatalog();
    } catch (_err) {
      container.innerHTML = `
        <div class="card bookmarks-empty-card">
          <h3 class="bookmarks-empty-title">বিষয়ভিত্তিক তালিকা লোড করা যায়নি</h3>
          <p class="bookmarks-empty-desc">অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।</p>
        </div>
      `;
      return;
    }

    const topics = Array.isArray(catalog.topics) ? catalog.topics : [];

    // ----------------------------------------------------------
    // MODE A: TOPIC DIRECTORY GRID (বিষয় বাছাই)
    // ----------------------------------------------------------
    if (!selectedTopicId) {
      const totalVerses = topics.reduce((sum, t) => sum + (t.verses ? t.verses.length : 0), 0);
      let query = '';

      container.innerHTML = `
        <div class="topics-header-strip">
          <div class="topics-header-meta tabular-nums">
            <span>${toBn(topics.length)}টি বিষয়</span>
            <span aria-hidden="true">·</span>
            <span>${toBn(totalVerses)}টি নির্বাচিত আয়াত</span>
          </div>
          <div class="topics-search-wrap">
            <span class="topics-search-icon" aria-hidden="true">${Icons.search || ''}</span>
            <input
              type="text"
              class="topics-search-input"
              id="topics-search-input"
              placeholder="বিষয় খুঁজুন (যেমন: দোয়া, নামায, সাবর, পিতামাতা…)"
              autocomplete="off"
              aria-label="বিষয় খুঁজুন"
            >
          </div>
        </div>
        <div class="topics-grid" id="topics-grid"></div>
      `;

      const gridEl = container.querySelector('#topics-grid');
      const searchEl = container.querySelector('#topics-search-input');

      function drawGrid() {
        const q = query.trim().toLowerCase();
        const filtered = q
          ? topics.filter(
              (t) =>
                (t.title_bn || '').toLowerCase().includes(q) ||
                (t.subtitle_bn || '').toLowerCase().includes(q) ||
                (t.id || '').toLowerCase().includes(q)
            )
          : topics;

        if (filtered.length === 0) {
          gridEl.innerHTML = `
            <div class="card bookmarks-empty-card" style="grid-column:1/-1;padding:28px 16px">
              <h3 class="bookmarks-empty-title" style="font-size:0.96rem">কোনো বিষয় পাওয়া যায়নি</h3>
              <p class="bookmarks-empty-desc">অন্য শব্দ লিখে চেষ্টা করুন।</p>
            </div>
          `;
          return;
        }

        gridEl.innerHTML = filtered
          .map((t) => {
            const iconSvg = Icons[t.icon] || Icons.book || '';
            const count = t.verses ? t.verses.length : 0;
            return `
              <button type="button" class="topic-card" data-topic-id="${t.id}">
                <div class="topic-card-top">
                  <span class="topic-card-icon" aria-hidden="true">${iconSvg}</span>
                  <span class="topic-card-count tabular-nums">${toBn(count)} আয়াত</span>
                </div>
                <strong class="topic-card-title">${t.title_bn}</strong>
                <span class="topic-card-sub">${t.subtitle_bn || ''}</span>
              </button>
            `;
          })
          .join('');

        gridEl.querySelectorAll('.topic-card').forEach((btn) => {
          btn.onclick = () => {
            onSelectTopic(btn.dataset.topicId);
          };
        });
      }

      if (searchEl) {
        searchEl.oninput = (e) => {
          query = e.target.value || '';
          drawGrid();
        };
      }
      drawGrid();
      return;
    }

    // ----------------------------------------------------------
    // MODE B: TOPIC DETAIL AYAH READER (নির্বাচিত বিষয়ের আয়াতসমূহ)
    // ----------------------------------------------------------
    const topic = topics.find((t) => t.id === selectedTopicId);
    if (!topic) {
      onBackToTopics();
      return;
    }

    const surahMetaList = QuranDB && typeof QuranDB.getSurahsMeta === 'function'
      ? await QuranDB.getSurahsMeta()
      : [];
    const surahNameMap = new Map();
    (surahMetaList || []).forEach((s) => {
      surahNameMap.set(Number(s.surah), s.name_bn_script || s.name_transliteration || `সূরা ${toBn(s.surah)}`);
    });

    // Load only the unique surahs referenced by this topic
    const uniqueSurahs = Array.from(
      new Set((topic.verses || []).map((vk) => parseInt(String(vk).split(':')[0], 10)).filter(Boolean))
    );
    const surahDataMap = new Map();
    await Promise.all(
      uniqueSurahs.map(async (sNum) => {
        try {
          const data = await QuranDB.loadSurah(sNum);
          if (data && Array.isArray(data.ayahs)) {
            surahDataMap.set(sNum, data.ayahs);
          }
        } catch (_e) {}
      })
    );

    const resolvedAyahs = [];
    for (const vk of topic.verses || []) {
      const [sStr, aStr] = String(vk).split(':');
      const sNum = parseInt(sStr, 10);
      const aNum = parseInt(aStr, 10);
      const list = surahDataMap.get(sNum) || [];
      const found = list.find((item) => Number(item.ayah) === aNum);
      if (found) {
        resolvedAyahs.push({
          ...found,
          surahNameBn: surahNameMap.get(sNum) || `সূরা ${toBn(sNum)}`,
        });
      }
    }

    const Tajweed = global.TajweedEngine;
    let tajweedOn = Boolean(Tajweed && Tajweed.isEnabled());

    function renderTopicContent() {
      const legendHtml = tajweedOn && Tajweed ? Tajweed.renderLegendHtml() : '';

      container.innerHTML = `
        <div class="topic-detail-hero">
          <div class="topic-detail-hero-top">
            <button type="button" class="topic-back-inline-btn" id="btn-topic-back-list">
              <span class="icon" aria-hidden="true">${Icons.arrowLeft || ''}</span>
              <span>সব বিষয়</span>
            </button>
            <button
              type="button"
              class="tajweed-toggle-btn ${tajweedOn ? 'active' : ''}"
              id="btn-topic-tajweed-toggle"
              aria-pressed="${tajweedOn ? 'true' : 'false'}"
            >
              <span class="tajweed-toggle-dot" aria-hidden="true"></span>
              <span>তাজবীদ</span>
            </button>
          </div>
          <h2 class="topic-detail-title">${topic.title_bn}</h2>
          <p class="topic-detail-sub">${topic.subtitle_bn || ''} · <span class="tabular-nums">${toBn(resolvedAyahs.length)}টি আয়াত</span></p>
        </div>

        ${legendHtml}

        <div class="topic-ayah-list" id="topic-ayah-list"></div>
      `;

      const backBtn = container.querySelector('#btn-topic-back-list');
      if (backBtn) backBtn.onclick = onBackToTopics;

      const tjBtn = container.querySelector('#btn-topic-tajweed-toggle');
      if (tjBtn && Tajweed) {
        tjBtn.onclick = () => {
          tajweedOn = !tajweedOn;
          Tajweed.setEnabled(tajweedOn);
          renderTopicContent();
        };
      }

      const listMount = container.querySelector('#topic-ayah-list');
      resolvedAyahs.forEach((ayah) => {
        const card = document.createElement('article');
        card.className = 'ayah-card topic-ayah-card';

        const arabicHtml = tajweedOn && Tajweed
          ? Tajweed.highlightTajweedHtml(ayah.arabic)
          : String(ayah.arabic || '');

        card.innerHTML = `
          <div class="ayah-meta-header">
            <div class="ayah-badge tabular-nums">
              <span class="icon">${Icons.book || ''}</span>
              <span>${ayah.surahNameBn} · ${toBn(ayah.surah)}:${toBn(ayah.ayah)}</span>
            </div>
            <div class="ayah-actions">
              <button type="button" class="ayah-icon-btn btn-topic-copy" aria-label="আয়াত কপি করুন" title="আয়াত কপি করুন">
                <span class="icon">${Icons.copy || ''}</span>
              </button>
              <button type="button" class="ayah-icon-btn btn-topic-share" aria-label="আয়াত শেয়ার কার্ড" title="শেয়ার কার্ড তৈরি করুন">
                <span class="icon">${Icons.share || ''}</span>
              </button>
              <button type="button" class="ayah-quiz-btn btn-topic-jump" title="সম্পূর্ণ সূরায় এই আয়াতে যান">
                <span>সূরায় পড়ুন</span>
              </button>
            </div>
          </div>

          <div class="topic-ayah-arabic" dir="rtl">${arabicHtml}</div>
          <div class="ayah-translation-box">
            <p class="ayah-translation-text">${ayah.translation_bn || ''}</p>
          </div>

          <details class="topic-wbw-details">
            <summary class="topic-wbw-summary">শব্দে শব্দে অর্থ দেখুন (${toBn((ayah.words || []).length)} শব্দ)</summary>
            <div class="ayah-words-flow topic-wbw-flow"></div>
          </details>
        `;

        const payload = {
          surah: ayah.surah,
          ayah: ayah.ayah,
          surahNameBn: ayah.surahNameBn,
          arabic: ayah.arabic,
          translationBn: ayah.translation_bn,
        };

        const copyBtn = card.querySelector('.btn-topic-copy');
        if (copyBtn && global.AyahShareCard) {
          copyBtn.onclick = async () => {
            const ok = await global.AyahShareCard.copyAyahText(payload);
            if (ok) {
              copyBtn.classList.add('is-copied');
              copyBtn.innerHTML = `<span class="icon">${Icons.check || '✓'}</span>`;
              setTimeout(() => {
                copyBtn.classList.remove('is-copied');
                copyBtn.innerHTML = `<span class="icon">${Icons.copy || ''}</span>`;
              }, 1500);
            }
          };
        }

        const shareBtn = card.querySelector('.btn-topic-share');
        if (shareBtn && global.AyahShareCard) {
          shareBtn.onclick = () => {
            global.AyahShareCard.open(payload);
          };
        }

        const jumpBtn = card.querySelector('.btn-topic-jump');
        if (jumpBtn) {
          jumpBtn.onclick = () => {
            onOpenSurahAyah(ayah.surah, ayah.ayah);
          };
        }

        // Lazy-populate word-by-word tokens only when user expands <details>
        const detailsEl = card.querySelector('.topic-wbw-details');
        const wbwFlow = card.querySelector('.topic-wbw-flow');
        if (detailsEl && wbwFlow) {
          let populated = false;
          detailsEl.addEventListener('toggle', () => {
            if (!detailsEl.open || populated) return;
            populated = true;
            const words = (ayah.words || []).slice().sort((a, b) => a.position - b.position);
            words.forEach((w, idx) => {
              const token = document.createElement('button');
              token.type = 'button';
              let typeClass = 'type-noun';
              if (w.word_type === 'VERB') typeClass = 'type-verb';
              else if (w.word_type === 'ADJECTIVE') typeClass = 'type-adjective';
              else if (w.word_type === 'PARTICLE') typeClass = 'type-particle';
              token.className = `word-token ${typeClass}`;
              const nextAr = words[idx + 1] ? words[idx + 1].arabic : '';
              const wordArHtml = tajweedOn && Tajweed
                ? Tajweed.highlightTajweedHtml(w.arabic, nextAr)
                : w.arabic;
              token.innerHTML = `
                <span class="word-token-ar">${wordArHtml}</span>
                <span class="word-token-bn">${w.meaning_bn || ''}</span>
              `;
              token.onclick = () => onOpenWord(w.key);
              token.oncontextmenu = (e) => {
                e.preventDefault();
                onPlayWordAudio(w.key, token);
              };
              wbwFlow.appendChild(token);
            });
          });
        }

        listMount.appendChild(card);
      });
    }

    renderTopicContent();
  }

  global.TopicsView = {
    loadTopicsCatalog,
    render: renderTopicsView,
  };
})(typeof window !== 'undefined' ? window : globalThis);
