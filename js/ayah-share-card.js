/* ============================================================
   FULL AYAH COPY & HIGH-DPI CANVAS SHARE CARD GENERATOR
   - Formats and copies Uthmani Arabic + Bengali translation + Surah ref
   - Renders 1080x1080 Islamic editorial share card in 4 selectable themes
   - Native mobile Web Share API (files + caption) with PNG download fallback
   ============================================================ */
(function (global) {
  'use strict';

  const TEMPLATE_KEY = 'quran-ayah-share-template-v1';
  const CARD_SIZE = 1080;
  const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

  function toBn(val) {
    return String(val ?? '').replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
  }

  const TEMPLATES = [
    {
      id: 'emerald',
      labelBn: 'এমেরাল্ড',
      swatchBg: 'linear-gradient(135deg, #105A3B 0%, #051F14 100%)',
      swatchBorder: '#D9B45A',
      bgStops: [
        [0, '#125F3E'],
        [0.55, '#0A3B26'],
        [1, '#051E13'],
      ],
      outerBorder: 'rgba(217, 180, 90, 0.72)',
      innerBorder: 'rgba(217, 180, 90, 0.28)',
      ornament: '#D9B45A',
      arabicColor: '#FFFBF0',
      translationColor: '#E7F3EC',
      refColor: '#F3D68A',
      panelBg: 'rgba(255, 255, 255, 0.065)',
      panelBorder: 'rgba(217, 180, 90, 0.30)',
      brandColor: 'rgba(214, 236, 224, 0.72)',
    },
    {
      id: 'parchment',
      labelBn: 'ক্রিম',
      swatchBg: 'linear-gradient(135deg, #FCF9F2 0%, #EFE6D5 100%)',
      swatchBorder: '#0D5C3A',
      bgStops: [
        [0, '#FDFBF5'],
        [0.6, '#F7F1E4'],
        [1, '#EDE4D1'],
      ],
      outerBorder: 'rgba(13, 92, 58, 0.68)',
      innerBorder: 'rgba(186, 148, 61, 0.42)',
      ornament: '#0D5C3A',
      arabicColor: '#073822',
      translationColor: '#1E3129',
      refColor: '#0D5C3A',
      panelBg: 'rgba(255, 255, 255, 0.82)',
      panelBorder: 'rgba(13, 92, 58, 0.20)',
      brandColor: '#566A60',
    },
    {
      id: 'midnight',
      labelBn: 'মিডনাইট',
      swatchBg: 'linear-gradient(135deg, #172531 0%, #0A1117 100%)',
      swatchBorder: '#E2C174',
      bgStops: [
        [0, '#1A2A38'],
        [0.55, '#101B24'],
        [1, '#080E14'],
      ],
      outerBorder: 'rgba(226, 193, 116, 0.65)',
      innerBorder: 'rgba(226, 193, 116, 0.26)',
      ornament: '#E2C174',
      arabicColor: '#FAF7F0',
      translationColor: '#DDE7F0',
      refColor: '#EBD08A',
      panelBg: 'rgba(255, 255, 255, 0.055)',
      panelBorder: 'rgba(226, 193, 116, 0.28)',
      brandColor: 'rgba(191, 208, 222, 0.70)',
    },
    {
      id: 'burgundy',
      labelBn: 'মেরুন',
      swatchBg: 'linear-gradient(135deg, #561728 0%, #240810 100%)',
      swatchBorder: '#E6C275',
      bgStops: [
        [0, '#5A192B'],
        [0.55, '#3A0E1B'],
        [1, '#20060E'],
      ],
      outerBorder: 'rgba(230, 194, 117, 0.68)',
      innerBorder: 'rgba(230, 194, 117, 0.28)',
      ornament: '#E6C275',
      arabicColor: '#FFF9F0',
      translationColor: '#F6E8EC',
      refColor: '#F3D48B',
      panelBg: 'rgba(255, 255, 255, 0.06)',
      panelBorder: 'rgba(230, 194, 117, 0.30)',
      brandColor: 'rgba(240, 212, 220, 0.72)',
    },
  ];

  function getSavedTemplateId() {
    try {
      const saved = global.localStorage && global.localStorage.getItem(TEMPLATE_KEY);
      if (saved && TEMPLATES.some((t) => t.id === saved)) return saved;
    } catch (_e) {}
    return 'emerald';
  }

  function saveTemplateId(id) {
    try {
      if (global.localStorage) global.localStorage.setItem(TEMPLATE_KEY, id);
    } catch (_e) {}
  }

  function formatAyahCopyText(payload) {
    const surahName = payload.surahNameBn || `সূরা ${toBn(payload.surah)}`;
    const ref = `${surahName} (${toBn(payload.surah)}:${toBn(payload.ayah)})`;
    const parts = [payload.arabic || ''];
    if (payload.translationBn) {
      parts.push('', `“${payload.translationBn}”`);
    }
    parts.push('', `— আল-কুরআন · ${ref}`);
    return parts.join('\n').trim();
  }

  async function copyAyahText(payload) {
    const text = formatAyahCopyText(payload);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_e) {
      return false;
    }
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (let i = 0; i < words.length; i++) {
      const test = current ? `${current} ${words[i]}` : words[i];
      if (ctx.measureText(test).width <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
        if (maxLines && lines.length >= maxLines - 1) {
          const rest = words.slice(i + 1).join(' ');
          const finalLine = rest ? `${current} ${rest}` : current;
          lines.push(finalLine.length > 90 ? `${finalLine.slice(0, 88)}…` : finalLine);
          return lines;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderCanvas(canvas, payload, templateId) {
    const tpl = TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0];
    canvas.width = CARD_SIZE;
    canvas.height = CARD_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, CARD_SIZE, CARD_SIZE);
    tpl.bgStops.forEach(([stop, color]) => bgGrad.addColorStop(stop, color));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);

    // 2. Subtle radial glow
    const glow = ctx.createRadialGradient(540, 420, 40, 540, 420, 520);
    glow.addColorStop(0, 'rgba(255,255,255,0.06)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);

    // 3. Double manuscript borders
    ctx.strokeStyle = tpl.outerBorder;
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 42, 42, CARD_SIZE - 84, CARD_SIZE - 84, 28);
    ctx.stroke();

    ctx.strokeStyle = tpl.innerBorder;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, 58, 58, CARD_SIZE - 116, CARD_SIZE - 116, 20);
    ctx.stroke();

    // 4. Top reference kicker
    const surahNameBn = payload.surahNameBn || `সূরা ${toBn(payload.surah)}`;
    const refText = `সূরা ${surahNameBn}  ·  আয়াত ${toBn(payload.surah)}:${toBn(payload.ayah)}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tpl.refColor;
    ctx.font = '600 28px "Hind Siliguri", "Noto Sans Bengali", sans-serif';
    ctx.fillText(refText, CARD_SIZE / 2, 126);

    // Subtle ornament divider under header
    ctx.strokeStyle = tpl.innerBorder;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(310, 162);
    ctx.lineTo(770, 162);
    ctx.stroke();
    ctx.fillStyle = tpl.ornament;
    ctx.beginPath();
    ctx.arc(CARD_SIZE / 2, 162, 5, 0, Math.PI * 2);
    ctx.fill();

    // 5. Arabic Ayah (auto-scaled to fit cleanly)
    const arabicStr = String(payload.arabic || '').trim();
    let arFontSize = arabicStr.length > 180 ? 40 : arabicStr.length > 110 ? 48 : arabicStr.length > 60 ? 58 : 68;
    const maxArWidth = 860;
    ctx.direction = 'rtl';
    ctx.font = `400 ${arFontSize}px "Amiri Quran", "KFGQPC Uthmanic Script HAFS", "Amiri", serif`;
    let arLines = wrapLines(ctx, arabicStr, maxArWidth, 6);
    while (arLines.length > 5 && arFontSize > 34) {
      arFontSize -= 4;
      ctx.font = `400 ${arFontSize}px "Amiri Quran", "KFGQPC Uthmanic Script HAFS", "Amiri", serif`;
      arLines = wrapLines(ctx, arabicStr, maxArWidth, 6);
    }

    const arLineHeight = Math.round(arFontSize * 1.85);
    const arBlockHeight = arLines.length * arLineHeight;

    // 6. Bengali Translation
    const bnStr = String(payload.translationBn || '').trim();
    const bnFontSize = bnStr.length > 210 ? 27 : bnStr.length > 120 ? 30 : 34;
    ctx.direction = 'ltr';
    ctx.font = `500 ${bnFontSize}px "Hind Siliguri", "Noto Sans Bengali", sans-serif`;
    const bnLines = bnStr ? wrapLines(ctx, `“${bnStr}”`, 820, 6) : [];
    const bnLineHeight = Math.round(bnFontSize * 1.55);
    const bnBlockHeight = bnLines.length * bnLineHeight;

    // Vertically balance Arabic + Translation inside [195..925]
    const availableTop = 205;
    const availableBottom = 915;
    const panelPadY = 30;
    const gapBetween = 36;
    const bnPanelH = bnLines.length > 0 ? bnBlockHeight + panelPadY * 2 : 0;
    const totalContentH = arBlockHeight + (bnPanelH ? gapBetween + bnPanelH : 0);
    let cursorY = availableTop + Math.max(0, (availableBottom - availableTop - totalContentH) / 2);

    // Draw Arabic lines
    ctx.direction = 'rtl';
    ctx.fillStyle = tpl.arabicColor;
    ctx.font = `400 ${arFontSize}px "Amiri Quran", "KFGQPC Uthmanic Script HAFS", "Amiri", serif`;
    for (let i = 0; i < arLines.length; i++) {
      ctx.fillText(arLines[i], CARD_SIZE / 2, cursorY + arLineHeight * i + arLineHeight / 2);
    }
    cursorY += arBlockHeight + gapBetween;

    // Draw Bengali translation panel
    if (bnLines.length > 0) {
      ctx.direction = 'ltr';
      const panelX = 96;
      const panelW = CARD_SIZE - 192;
      ctx.fillStyle = tpl.panelBg;
      drawRoundedRect(ctx, panelX, cursorY, panelW, bnPanelH, 20);
      ctx.fill();
      ctx.strokeStyle = tpl.panelBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = tpl.translationColor;
      ctx.font = `500 ${bnFontSize}px "Hind Siliguri", "Noto Sans Bengali", sans-serif`;
      for (let i = 0; i < bnLines.length; i++) {
        ctx.fillText(bnLines[i], CARD_SIZE / 2, cursorY + panelPadY + bnLineHeight * i + bnLineHeight / 2);
      }
    }

    // 7. Clean bottom footer branding
    ctx.direction = 'ltr';
    ctx.fillStyle = tpl.brandColor;
    ctx.font = '600 22px "Hind Siliguri", "Noto Sans Bengali", sans-serif';
    ctx.fillText('কুরআন ভোকাবুলারি  ·  শব্দে শব্দে কুরআন শিক্ষা', CARD_SIZE / 2, 982);
  }

  let activeModalEl = null;

  function closeModal() {
    if (activeModalEl && activeModalEl.parentNode) {
      activeModalEl.parentNode.removeChild(activeModalEl);
    }
    activeModalEl = null;
    document.body.classList.remove('overlay-open');
  }

  async function openAyahShareModal(payload) {
    closeModal();
    let selectedTemplate = getSavedTemplateId();

    const backdrop = document.createElement('div');
    backdrop.className = 'ayah-share-backdrop';
    backdrop.id = 'ayah-share-modal';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'আয়াত শেয়ার কার্ড');

    const swatchHtml = TEMPLATES.map(
      (t) => `
        <button
          type="button"
          class="ayah-share-swatch ${t.id === selectedTemplate ? 'active' : ''}"
          data-template="${t.id}"
          aria-pressed="${t.id === selectedTemplate ? 'true' : 'false'}"
        >
          <span class="ayah-share-swatch-dot" style="background:${t.swatchBg};border-color:${t.swatchBorder}"></span>
          <span>${t.labelBn}</span>
        </button>
      `
    ).join('');

    const Icons = global.Icons || {};
    backdrop.innerHTML = `
      <div class="ayah-share-sheet">
        <div class="ayah-share-header">
          <div>
            <h3>আয়াত শেয়ার কার্ড</h3>
            <p class="ayah-share-sub">সূরা ${payload.surahNameBn || toBn(payload.surah)} · আয়াত ${toBn(payload.surah)}:${toBn(payload.ayah)}</p>
          </div>
          <button type="button" class="ayah-share-close" id="btn-close-ayah-share" aria-label="বন্ধ করুন">
            <span class="icon">${Icons.close || '✕'}</span>
          </button>
        </div>

        <div class="ayah-share-preview-wrap">
          <canvas id="ayah-share-canvas" class="ayah-share-canvas"></canvas>
        </div>

        <div class="ayah-share-themes" role="group" aria-label="কার্ড থিম বাছাই করুন">
          ${swatchHtml}
        </div>

        <div class="ayah-share-actions">
          <button type="button" class="ayah-share-btn-secondary" id="btn-ayah-copy-text">
            <span class="icon">${Icons.copy || ''}</span>
            <span>টেক্সট কপি</span>
          </button>
          <button type="button" class="ayah-share-btn-secondary" id="btn-ayah-download-png">
            <span class="icon">${Icons.download || ''}</span>
            <span>ছবি সেভ</span>
          </button>
          <button type="button" class="ayah-share-btn-primary" id="btn-ayah-native-share">
            <span class="icon">${Icons.share || ''}</span>
            <span>শেয়ার</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);
    document.body.classList.add('overlay-open');
    activeModalEl = backdrop;

    const canvas = backdrop.querySelector('#ayah-share-canvas');
    async function redraw() {
      if (document.fonts && document.fonts.ready) {
        try {
          await document.fonts.ready;
        } catch (_e) {}
      }
      renderCanvas(canvas, payload, selectedTemplate);
    }
    redraw();

    backdrop.onclick = (e) => {
      if (e.target === backdrop) closeModal();
    };
    const closeBtn = backdrop.querySelector('#btn-close-ayah-share');
    if (closeBtn) closeBtn.onclick = closeModal;

    const escHandler = (e) => {
      if (e.key === 'Escape') {
        document.removeEventListener('keydown', escHandler);
        closeModal();
      }
    };
    document.addEventListener('keydown', escHandler);

    backdrop.querySelectorAll('.ayah-share-swatch').forEach((btn) => {
      btn.onclick = () => {
        selectedTemplate = btn.dataset.template || 'emerald';
        saveTemplateId(selectedTemplate);
        backdrop.querySelectorAll('.ayah-share-swatch').forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
        redraw();
      };
    });

    const copyBtn = backdrop.querySelector('#btn-ayah-copy-text');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const ok = await copyAyahText(payload);
        if (ok) {
          copyBtn.innerHTML = `<span class="icon">${Icons.check || '✓'}</span><span>কপি হয়েছে</span>`;
          setTimeout(() => {
            if (copyBtn.isConnected) {
              copyBtn.innerHTML = `<span class="icon">${Icons.copy || ''}</span><span>টেক্সট কপি</span>`;
            }
          }, 1600);
        }
      };
    }

    const dlBtn = backdrop.querySelector('#btn-ayah-download-png');
    if (dlBtn) {
      dlBtn.onclick = () => {
        const link = document.createElement('a');
        link.download = `quran-ayah-${payload.surah}-${payload.ayah}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
      };
    }

    const shareBtn = backdrop.querySelector('#btn-ayah-native-share');
    if (shareBtn) {
      shareBtn.onclick = async () => {
        const caption = formatAyahCopyText(payload);
        try {
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
          if (blob && navigator.canShare && navigator.share) {
            const file = new File([blob], `quran-ayah-${payload.surah}-${payload.ayah}.png`, {
              type: 'image/png',
            });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file], text: caption, title: `আল-কুরআন ${payload.surah}:${payload.ayah}` });
              return;
            }
          }
          if (navigator.share) {
            await navigator.share({ text: caption, title: `আল-কুরআন ${payload.surah}:${payload.ayah}` });
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
        // Desktop fallback: download PNG + copy caption
        const link = document.createElement('a');
        link.download = `quran-ayah-${payload.surah}-${payload.ayah}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        await copyAyahText(payload);
        if (typeof global.showToast === 'function') {
          global.showToast('কার্ড ডাউনলোড ও আয়াত কপি হয়েছে');
        }
      };
    }
  }

  global.AyahShareCard = {
    open: openAyahShareModal,
    close: closeModal,
    copyAyahText,
    formatAyahCopyText,
  };
})(typeof window !== 'undefined' ? window : globalThis);
