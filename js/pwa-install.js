/* ============================================================
   PWA INSTALL PROMPT & OFFLINE CONNECTIVITY INDICATOR
   - Captures beforeinstallprompt for one-tap install in sidebar.
   - Auto-hides when already running in standalone mode.
   - Provides guided instructions modal for iOS Safari users.
   - Displays a subtle non-intrusive banner when offline.
   ============================================================ */
(function () {
  let deferredPrompt = null;
  let isInstalled = false;
  let isIOS = false;

  function detectEnvironment() {
    isInstalled =
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;

    const ua = (window.navigator.userAgent || '').toLowerCase();
    isIOS = /iphone|ipad|ipod/.test(ua);
  }

  function updateInstallButtonUI() {
    const btn = document.getElementById('sidebar-install-btn');
    if (!btn) return;

    const labelEl = document.getElementById('sidebar-install-label');
    const subEl = document.getElementById('sidebar-install-sub');
    const badgeEl = document.getElementById('sidebar-install-badge');

    if (isInstalled) {
      btn.style.display = 'none';
      return;
    }

    if (deferredPrompt) {
      btn.style.display = 'flex';
      if (labelEl) labelEl.textContent = 'অ্যাপ ইনস্টল করুন';
      if (subEl) subEl.textContent = 'অফলাইনে দ্রুত ওপেন করতে হোম স্ক্রিনে রাখুন';
      if (badgeEl) badgeEl.textContent = 'ইনস্টল';
      return;
    }

    if (isIOS) {
      btn.style.display = 'flex';
      if (labelEl) labelEl.textContent = 'হোম স্ক্রিনে যোগ করুন';
      if (subEl) subEl.textContent = 'iPhone/iPad-এ অ্যাপ হিসেবে ব্যবহার করুন';
      if (badgeEl) badgeEl.textContent = 'iOS';
      return;
    }

    btn.style.display = 'none';
  }

  function updateNetworkIndicators() {
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

    const topbarOfflineBtn = document.getElementById('topbar-offline-indicator');
    if (topbarOfflineBtn) {
      topbarOfflineBtn.style.display = online ? 'none' : 'inline-flex';
      topbarOfflineBtn.setAttribute('aria-hidden', online ? 'true' : 'false');
    }

    const sidebarBadge = document.getElementById('sidebar-network-badge');
    const sidebarLabel = document.getElementById('sidebar-network-label');
    if (sidebarBadge) {
      sidebarBadge.classList.toggle('is-online', online);
      sidebarBadge.classList.toggle('is-offline', !online);
    }
    if (sidebarLabel) {
      sidebarLabel.textContent = online ? 'অনলাইন' : 'অফলাইন';
    }
  }

  async function triggerInstall() {
    if (isInstalled) return false;

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          isInstalled = true;
          deferredPrompt = null;
          updateInstallButtonUI();
          if (window.UIOverlay && typeof window.UIOverlay.toast === 'function') {
            window.UIOverlay.toast({ message: 'অ্যাপটি সফলভাবে ইনস্টল হচ্ছে', type: 'success' });
          }
          return true;
        }
      } catch (e) {}
      return false;
    }

    if (isIOS) {
      if (window.UIOverlay && typeof window.UIOverlay.alert === 'function') {
        window.UIOverlay.alert({
          title: 'iPhone / iPad-এ ইনস্টল করুন',
          message: '১. Safari ব্রাউজারের নিচের Share বাটনে ট্যাপ করুন।\n২. নিচে স্ক্রল করে "Add to Home Screen" বাছাই করুন।\n৩. উপরে "Add" বাটনে ট্যাপ করুন।',
          type: 'info'
        });
      }
      return false;
    }

    return false;
  }

  function init() {
    detectEnvironment();
    updateInstallButtonUI();
    updateNetworkIndicators();

    const btn = document.getElementById('sidebar-install-btn');
    if (btn && !btn.dataset.pwaBound) {
      btn.dataset.pwaBound = '1';
      btn.addEventListener('click', () => {
        triggerInstall();
      });
    }

    const topbarOfflineBtn = document.getElementById('topbar-offline-indicator');
    if (topbarOfflineBtn && !topbarOfflineBtn.dataset.offlineBound) {
      topbarOfflineBtn.dataset.offlineBound = '1';
      topbarOfflineBtn.addEventListener('click', () => {
        if (window.UIOverlay && typeof window.UIOverlay.toast === 'function') {
          window.UIOverlay.toast({
            message: 'আপনি এখন অফলাইনে আছেন — সংরক্ষিত ডাটা ব্যবহৃত হচ্ছে',
            type: 'info',
            duration: 2400
          });
        }
      });
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateInstallButtonUI();
  });

  window.addEventListener('appinstalled', () => {
    isInstalled = true;
    deferredPrompt = null;
    updateInstallButtonUI();
  });

  window.addEventListener('online', updateNetworkIndicators);
  window.addEventListener('offline', updateNetworkIndicators);

  window.PWAInstall = {
    init,
    triggerInstall,
    syncUI: () => {
      detectEnvironment();
      updateInstallButtonUI();
      updateNetworkIndicators();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
