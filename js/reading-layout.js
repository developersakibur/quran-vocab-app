(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ReadingLayout = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const STORAGE_KEY = 'quran-reading-layout-v1';
  const HIDE_MEANINGS_KEY = 'quran-hide-meanings-v1';
  const VALID_LAYOUTS = new Set(['card', 'normal']);

  function normalizeLayout(value) {
    return value === 'normal' ? 'normal' : 'card';
  }

  function getLayout() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return normalizeLayout(localStorage.getItem(STORAGE_KEY));
      }
    } catch (_err) {}
    return 'card';
  }

  function setLayout(nextLayout) {
    const normalized = normalizeLayout(nextLayout);
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(STORAGE_KEY, normalized);
      }
    } catch (_err) {}
    return normalized;
  }

  function isNormalMode(layout) {
    return normalizeLayout(layout !== undefined ? layout : getLayout()) === 'normal';
  }

  function getHideMeanings() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage.getItem(HIDE_MEANINGS_KEY) === '1';
      }
    } catch (_err) {}
    return false;
  }

  function setHideMeanings(enabled) {
    const next = Boolean(enabled);
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(HIDE_MEANINGS_KEY, next ? '1' : '0');
      }
    } catch (_err) {}
    return next;
  }

  /**
   * Classify a word token tap as 'single' or 'double'.
   * Uses both browser click detail (>=2) and timestamp delta for reliable mobile touch & mouse double-tap.
   */
  function classifyWordTap(prevTapTs, nowTs, clickDetail, thresholdMs = 340) {
    const detail = Number(clickDetail) || 1;
    if (detail >= 2) return 'double';
    const prev = Number(prevTapTs) || 0;
    const now = Number(nowTs) || 0;
    if (prev > 0 && now >= prev && (now - prev) <= thresholdMs) {
      return 'double';
    }
    return 'single';
  }

  /**
   * Compute viewport-clamped position for the floating word meaning tooltip.
   * Prefers placing tooltip above the word; flips below if near the sticky topbar.
   */
  function computeTooltipPosition(input) {
    const {
      wordRect,
      tooltipWidth,
      tooltipHeight,
      viewportWidth,
      viewportHeight,
      topbarBottom = 64,
      margin = 12,
      gap = 10
    } = input || {};

    const wRect = wordRect || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    const safeW = Math.max(48, Number(tooltipWidth) || 140);
    const safeH = Math.max(34, Number(tooltipHeight) || 44);
    const vpW = Math.max(safeW + margin * 2, Number(viewportWidth) || 390);
    const vpH = Math.max(safeH + margin * 2, Number(viewportHeight) || 844);

    const anchorX = (Number(wRect.left) || 0) + ((Number(wRect.width) || 0) / 2);
    const minLeft = margin;
    const maxLeft = Math.max(margin, vpW - safeW - margin);
    const left = Math.min(maxLeft, Math.max(minLeft, Math.round(anchorX - safeW / 2)));

    const spaceAbove = (Number(wRect.top) || 0) - topbarBottom - gap;
    const placeBelow = spaceAbove < safeH + 6;

    let top;
    if (placeBelow) {
      top = Math.min(vpH - safeH - margin, Math.round((Number(wRect.bottom) || 0) + gap));
    } else {
      top = Math.max(topbarBottom + 6, Math.round((Number(wRect.top) || 0) - safeH - gap));
    }

    // Keep the rotated 10x10 arrow strictly inside the straight border segment (away from 9px rounded corners)
    const cornerSafePad = Math.min(Math.floor(safeW / 2), 16);
    const rawArrowOffset = Math.round(anchorX - left);
    const arrowLeft = Math.min(safeW - cornerSafePad, Math.max(cornerSafePad, rawArrowOffset));

    return {
      left,
      top,
      placement: placeBelow ? 'bottom' : 'top',
      arrowLeft
    };
  }

  function syncUI(viewEl) {
    const layout = getLayout();
    const normal = layout === 'normal';
    const hideMeanings = getHideMeanings();

    if (typeof document !== 'undefined') {
      const targetView = viewEl || document.getElementById('view-ayahs');
      if (targetView) {
        targetView.classList.toggle('reading-layout-normal', normal);
        targetView.classList.toggle('hide-meanings-mode', hideMeanings);
      }

      const isWordByWord = !normal;
      const wbwBtn = document.getElementById('sidebar-toggle-word-by-word');
      if (wbwBtn) {
        wbwBtn.classList.toggle('active', isWordByWord);
        wbwBtn.setAttribute('aria-checked', isWordByWord ? 'true' : 'false');
      }

      const hideBtn = document.getElementById('sidebar-toggle-hide-meanings');
      if (hideBtn) {
        hideBtn.classList.toggle('active', hideMeanings);
        hideBtn.setAttribute('aria-checked', hideMeanings ? 'true' : 'false');
      }
    }

    return layout;
  }

  return {
    STORAGE_KEY,
    HIDE_MEANINGS_KEY,
    VALID_LAYOUTS: Array.from(VALID_LAYOUTS),
    normalizeLayout,
    getLayout,
    setLayout,
    isNormalMode,
    getHideMeanings,
    setHideMeanings,
    classifyWordTap,
    computeTooltipPosition,
    syncUI
  };
});
