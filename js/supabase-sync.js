/* ============================================================
   SUPABASE SYNC & AUTH MANAGER
   Handles cloud user authentication and bi-directional sync
   between local IndexedDB / LocalStorage and Supabase.
   ============================================================ */
(function (global) {
  const CACHED_AUTH_USER_KEY = 'quran-app:cached-auth-user-v1';
  let client = null;
  let currentUser = null;
  let authListeners = [];
  let readingHistorySyncTimer = null;
  let explicitSignOutInProgress = false;
  let onlineListenerBound = false;

  function isBrowserOnline() {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
        return navigator.onLine;
      }
    } catch (e) {}
    return true;
  }

  function sanitizeCachedUser(user) {
    if (!user || typeof user !== 'object' || !user.id) return null;
    const meta = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};
    return {
      id: String(user.id),
      email: typeof user.email === 'string' ? user.email : '',
      user_metadata: {
        full_name: typeof meta.full_name === 'string' ? meta.full_name : '',
        name: typeof meta.name === 'string' ? meta.name : ''
      },
      cachedAt: Date.now()
    };
  }

  function readSupabaseStoredSessionUser() {
    try {
      if (typeof localStorage === 'undefined') return null;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const sessionObj = parsed && (parsed.currentSession || parsed);
        if (sessionObj && sessionObj.user && sessionObj.user.id) {
          return sanitizeCachedUser(sessionObj.user);
        }
      }
    } catch (e) {}
    return null;
  }

  function hasStoredSupabaseRefreshToken() {
    try {
      if (typeof localStorage === 'undefined') return false;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const sessionObj = parsed && (parsed.currentSession || parsed);
        if (sessionObj && typeof sessionObj.refresh_token === 'string' && sessionObj.refresh_token.trim()) {
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function readCachedAuthUser() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(CACHED_AUTH_USER_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const clean = sanitizeCachedUser(parsed);
          if (clean) return clean;
        }
      }
    } catch (e) {}
    return readSupabaseStoredSessionUser();
  }

  function writeCachedAuthUser(user) {
    const clean = sanitizeCachedUser(user);
    if (!clean) return null;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CACHED_AUTH_USER_KEY, JSON.stringify(clean));
      }
    } catch (e) {}
    return clean;
  }

  function clearCachedAuthUser() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(CACHED_AUTH_USER_KEY);
      }
    } catch (e) {}
  }

  function resolveOfflineAuthUser(params) {
    const {
      event,
      sessionUser,
      cachedUser,
      isOnline,
      explicitSignOut,
      hasRefreshToken
    } = params || {};

    if (explicitSignOut) {
      return { user: null, shouldClearCache: true, shouldPersistCache: false };
    }
    if (sessionUser && sessionUser.id) {
      return { user: sessionUser, shouldClearCache: false, shouldPersistCache: true };
    }
    if (!isOnline && cachedUser && cachedUser.id) {
      return { user: cachedUser, shouldClearCache: false, shouldPersistCache: false };
    }
    if (event === 'SIGNED_OUT' && isOnline) {
      return { user: null, shouldClearCache: true, shouldPersistCache: false };
    }
    if (event === 'INITIAL_SESSION' && cachedUser && cachedUser.id && (!isOnline || hasRefreshToken)) {
      return { user: cachedUser, shouldClearCache: false, shouldPersistCache: false };
    }
    return { user: null, shouldClearCache: false, shouldPersistCache: false };
  }

  // Hydrate cached user immediately so offline launch renders signed-in state without flicker
  currentUser = readCachedAuthUser();

  function getAuthRedirectUrl() {
    try {
      if (!global.location || !global.location.origin) return undefined;
      const cleanOrigin = String(global.location.origin || '').trim();
      if (!/^https?:\/\/[^/\s]+$/i.test(cleanOrigin)) {
        return undefined;
      }
      const cleanPath = String(global.location.pathname || '/').trim() || '/';
      return `${cleanOrigin}${cleanPath.startsWith('/') ? cleanPath : '/' + cleanPath}`;
    } catch (e) {
      return undefined;
    }
  }

  function detectAuthRedirectIntent() {
    try {
      const hash = (global.location && global.location.hash) || '';
      const search = (global.location && global.location.search) || '';
      const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
      const hashRaw = hash.startsWith('#') ? hash.slice(1) : hash;
      const hashParams = new URLSearchParams(hashRaw.includes('=') ? hashRaw : '');
      const getParam = (key) => (hashParams.get(key) || searchParams.get(key) || '').trim();

      const error = getParam('error');
      const errorCode = getParam('error_code');
      const errorDescription = getParam('error_description');
      const type = getParam('type').toLowerCase();
      const hasTokenOrCode = Boolean(
        getParam('access_token') ||
        getParam('refresh_token') ||
        getParam('code') ||
        getParam('token_hash')
      );

      if (error || errorCode || errorDescription) {
        return {
          kind: 'error',
          isAuthCallback: false,
          hasError: true,
          errorCode: errorCode || error,
          errorDescription: errorDescription || error || 'Verification link invalid or expired'
        };
      }

      if (type === 'recovery') {
        return {
          kind: 'recovery',
          isAuthCallback: true,
          hasError: false,
          errorCode: '',
          errorDescription: ''
        };
      }

      if (type === 'signup' || type === 'email' || type === 'magiclink' || hasTokenOrCode) {
        return {
          kind: 'signup',
          isAuthCallback: true,
          hasError: false,
          errorCode: '',
          errorDescription: ''
        };
      }

      return null;
    } catch (e) {
      return null;
    }
  }

  let pendingAuthCallback = null;
  let passwordRecoveryMode = false;
  let bufferedAuthRedirectDetail = null;

  function emitAuthRedirect(detail) {
    bufferedAuthRedirectDetail = detail;
    if (typeof global.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      global.dispatchEvent(new CustomEvent('quran-auth-redirect', { detail }));
    }
  }

  function consumePendingAuthRedirect() {
    const detail = bufferedAuthRedirectDetail;
    bufferedAuthRedirectDetail = null;
    return detail;
  }

  function isPasswordRecoveryMode() {
    return passwordRecoveryMode;
  }

  function clearPasswordRecoveryMode() {
    passwordRecoveryMode = false;
  }

  function bindReconnectSync() {
    if (onlineListenerBound || typeof global.addEventListener !== 'function') return;
    onlineListenerBound = true;
    global.addEventListener('online', async () => {
      if (!client) init();
      if (!client) return;
      try {
        const { data } = await client.auth.getSession();
        if (data && data.session && data.session.user) {
          currentUser = data.session.user;
          writeCachedAuthUser(currentUser);
          notifyAuthListeners('SIGNED_IN', currentUser);
          if (!passwordRecoveryMode) {
            await syncToCloud();
            await syncFromCloud();
          }
        }
      } catch (e) {
        console.warn('[Supabase] Online reconnect refresh notice:', e && e.message ? e.message : e);
      }
    });
  }

  function init() {
    bindReconnectSync();
    if (!currentUser) {
      currentUser = readCachedAuthUser();
    }
    if (client) return client;
    if (!global.supabase || !global.supabase.createClient) {
      console.warn('[Supabase] SDK bundle not loaded yet.');
      return null;
    }
    const config = global.SUPABASE_CONFIG;
    if (!config || !config.url || !config.anonKey) {
      console.warn('[Supabase] Missing configuration.');
      return null;
    }

    pendingAuthCallback = detectAuthRedirectIntent();
    if (pendingAuthCallback && pendingAuthCallback.kind === 'recovery') {
      passwordRecoveryMode = true;
    }

    try {
      client = global.supabase.createClient(config.url, config.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });

      if (pendingAuthCallback && pendingAuthCallback.hasError) {
        const errDetail = {
          status: 'error',
          errorCode: pendingAuthCallback.errorCode,
          message: pendingAuthCallback.errorDescription
        };
        pendingAuthCallback = null;
        emitAuthRedirect(errDetail);
      }

      // Listen for auth state changes (offline-safe)
      client.auth.onAuthStateChange(async (event, session) => {
        const cached = readCachedAuthUser() || currentUser;
        const decision = resolveOfflineAuthUser({
          event,
          sessionUser: session ? session.user : null,
          cachedUser: cached,
          isOnline: isBrowserOnline(),
          explicitSignOut: explicitSignOutInProgress,
          hasRefreshToken: hasStoredSupabaseRefreshToken()
        });

        currentUser = decision.user;
        if (decision.shouldPersistCache && currentUser) {
          writeCachedAuthUser(currentUser);
        } else if (decision.shouldClearCache) {
          clearCachedAuthUser();
        }

        console.log('[Supabase Auth]', event, currentUser ? currentUser.email : 'Signed Out');

        if (event === 'PASSWORD_RECOVERY') {
          passwordRecoveryMode = true;
          pendingAuthCallback = null;
          notifyAuthListeners(event, currentUser);
          emitAuthRedirect({
            status: 'recovery',
            user: currentUser,
            email: currentUser ? currentUser.email : ''
          });
          return;
        }

        if (event === 'SIGNED_OUT' && !currentUser) {
          passwordRecoveryMode = false;
        }

        notifyAuthListeners(currentUser ? (event === 'SIGNED_OUT' ? 'SIGNED_IN' : event) : event, currentUser);

        if (currentUser && isBrowserOnline() && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
          if (pendingAuthCallback && pendingAuthCallback.kind === 'recovery') {
            passwordRecoveryMode = true;
            pendingAuthCallback = null;
            emitAuthRedirect({
              status: 'recovery',
              user: currentUser,
              email: currentUser.email || ''
            });
            return;
          }

          if (pendingAuthCallback && pendingAuthCallback.isAuthCallback && !pendingAuthCallback.hasError) {
            pendingAuthCallback = null;
            emitAuthRedirect({ status: 'verified', user: currentUser });
          }

          if (!passwordRecoveryMode) {
            await syncFromCloud();
          }
        }
      });

      // Check current session without logging user out while offline
      client.auth.getSession().then(({ data }) => {
        if (data && data.session && data.session.user) {
          currentUser = data.session.user;
          writeCachedAuthUser(currentUser);
          notifyAuthListeners('INITIAL_SESSION', currentUser);
        } else if (!isBrowserOnline()) {
          const cached = readCachedAuthUser();
          if (cached) {
            currentUser = cached;
            notifyAuthListeners('INITIAL_SESSION', currentUser);
          }
        }
      }).catch((e) => {
        console.warn('[Supabase] Session check warning:', e);
        const cached = readCachedAuthUser();
        if (cached) {
          currentUser = cached;
          notifyAuthListeners('INITIAL_SESSION', currentUser);
        }
      });

      return client;
    } catch (err) {
      console.error('[Supabase] Initialization failed:', err);
      return null;
    }
  }

  function getClient() {
    if (!client) init();
    return client;
  }

  function getUser() {
    if (!currentUser) {
      currentUser = readCachedAuthUser();
    }
    return currentUser;
  }

  function onAuthState(callback) {
    if (typeof callback === 'function') {
      authListeners.push(callback);
      if (currentUser !== undefined) {
        callback(currentUser ? 'SIGNED_IN' : 'SIGNED_OUT', currentUser);
      }
    }
  }

  function notifyAuthListeners(event, user) {
    authListeners.forEach((fn) => {
      try {
        fn(event, user);
      } catch (e) {
        console.error(e);
      }
    });
  }

  // --- Auth Methods ---
  async function signUp(email, password, fullName = '') {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const emailRedirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        ...(emailRedirectTo ? { emailRedirectTo } : {}),
        data: {
          full_name: fullName.trim(),
          name: fullName.trim()
        }
      }
    });
    if (error) throw error;

    if (data && data.user) {
      try {
        await sb.from('profiles').upsert({
          id: data.user.id,
          email: email,
          display_name: fullName.trim(),
          updated_at: new Date().toISOString()
        });
      } catch (profileErr) {
        console.warn('[Supabase Profile Upsert notice]:', profileErr.message);
      }
    }
    return data;
  }

  async function resendVerification(email) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const emailRedirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.resend({
      type: 'signup',
      email: email,
      ...(emailRedirectTo ? { options: { emailRedirectTo } } : {})
    });
    if (error) throw error;
    return data;
  }

  async function signIn(email, password) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (data && data.user) {
      currentUser = data.user;
      writeCachedAuthUser(currentUser);
      notifyAuthListeners('SIGNED_IN', currentUser);
    }
    return data;
  }

  async function resetPassword(email) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const cleanEmail = String(email || '').trim();
    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await sb.auth.resetPasswordForEmail(
      cleanEmail,
      redirectTo ? { redirectTo } : undefined
    );
    if (error) throw error;
    return data;
  }

  async function updatePassword(newPassword) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client unavailable');
    const { data, error } = await sb.auth.updateUser({
      password: String(newPassword || '')
    });
    if (error) throw error;
    passwordRecoveryMode = false;
    if (data && data.user) {
      currentUser = data.user;
      writeCachedAuthUser(currentUser);
    }
    notifyAuthListeners('USER_UPDATED', currentUser);
    return data;
  }

  async function signOut() {
    explicitSignOutInProgress = true;
    passwordRecoveryMode = false;
    currentUser = null;
    clearCachedAuthUser();
    try {
      const sb = getClient();
      if (sb) {
        if (isBrowserOnline()) {
          await sb.auth.signOut().catch(() => sb.auth.signOut({ scope: 'local' }));
        } else {
          await sb.auth.signOut({ scope: 'local' }).catch(() => {});
        }
      }
    } finally {
      explicitSignOutInProgress = false;
      notifyAuthListeners('SIGNED_OUT', null);
    }
  }

  async function deleteCloudBookmark(wordId) {
    if (!currentUser || !wordId || !isBrowserOnline()) return false;
    const sb = getClient();
    if (!sb) return false;
    try {
      await sb
        .from('user_bookmarks')
        .delete()
        .eq('user_id', currentUser.id)
        .eq('word_id', wordId);
      return true;
    } catch (err) {
      console.warn('[Supabase Sync] Bookmark delete notice:', err.message);
      return false;
    }
  }

  // --- Data Synchronization ---
  async function syncToCloud() {
    if (!currentUser || !isBrowserOnline()) return false;
    const sb = getClient();
    if (!sb) return false;

    try {
      // 1. Sync Bookmarks
      if (global.QuranDB && global.QuranDB.getBookmarksList) {
        const localBookmarks = await global.QuranDB.getBookmarksList();
        if (localBookmarks && localBookmarks.length > 0) {
          const rows = localBookmarks.map((b) => ({
            user_id: currentUser.id,
            word_id: b.word_id,
            arabic: b.arabic || '',
            meaning_bn: b.meaning_bn || '',
            root: b.root || '',
            verse_key: b.verse_key || '',
            added_at: b.addedAt || Date.now()
          }));
          await sb.from('user_bookmarks').upsert(rows, { onConflict: 'user_id,word_id' });
        }
      }

      // 2. Sync Word Progress (unified from IndexedDB word_progress + StorageManager progress-v1)
      let progressMap = {};
      if (global.QuranDB && typeof global.QuranDB.getAllWordProgressMap === 'function') {
        progressMap = await global.QuranDB.getAllWordProgressMap();
      } else if (global.StorageManager) {
        progressMap = global.StorageManager.get('progress-v1', {});
      }

      const wordKeys = Object.keys(progressMap).filter((k) => k.includes(':'));
      if (wordKeys.length > 0) {
        // Keep StorageManager mirrored cleanly for fast access
        if (global.StorageManager) {
          const localP = global.StorageManager.get('progress-v1', {});
          wordKeys.forEach((k) => {
            const item = progressMap[k];
            if (!item) return;
            const prev = localP[k] || {};
            localP[k] = {
              word_id: k,
              box: item.box || 1,
              repetitions: item.repetitions || 0,
              intervalDays: item.intervalDays || item.interval || 1,
              easeFactor: item.easeFactor || 2.5,
              nextReview: item.nextReview || 0,
              lastReviewed: item.lastReviewed || 0,
              status: item.status || 'learning',
              correctCount: item.correctCount || prev.correctCount || 0,
              wrongCount: item.wrongCount || prev.wrongCount || 0,
              learnedInQuiz: item.learnedInQuiz !== undefined ? Boolean(item.learnedInQuiz) : prev.learnedInQuiz,
              learnedAt: item.learnedAt !== undefined ? item.learnedAt : (prev.learnedAt || null),
              flashcardRating: item.flashcardRating !== undefined ? item.flashcardRating : (prev.flashcardRating ?? null),
              flashcardLastReviewed: item.flashcardLastReviewed || prev.flashcardLastReviewed || null,
              flashcardReviewCount: item.flashcardReviewCount || prev.flashcardReviewCount || 0,
              arabic: item.arabic || prev.arabic || '',
              meaning_bn: item.meaning_bn || prev.meaning_bn || '',
              root: item.root || prev.root || '',
              verse_key: item.verse_key || prev.verse_key || ''
            };
          });
          global.StorageManager.set('progress-v1', localP);
        }

        const rows = wordKeys.map((k) => {
          const item = progressMap[k];
          return {
            user_id: currentUser.id,
            word_id: k,
            box: item.box || 1,
            repetitions: item.repetitions || 0,
            interval_days: item.intervalDays || item.interval || 1,
            ease_factor: item.easeFactor || 2.5,
            next_review: item.nextReview || 0,
            last_reviewed: item.lastReviewed || 0,
            status: item.status || 'learning'
          };
        });
        await sb.from('user_progress').upsert(rows, { onConflict: 'user_id,word_id' });
      }

      // 3. Sync Reading & Listening History (isolated so missing table never blocks bookmarks/progress)
      await syncReadingHistoryToCloud();

      console.log('[Supabase Sync] Successfully pushed local data to cloud.');
      return true;
    } catch (err) {
      console.warn('[Supabase Sync] Sync to cloud notice (check if tables created):', err.message);
      return false;
    }
  }

  async function syncReadingHistoryToCloud() {
    if (!currentUser) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    const sb = getClient();
    if (!sb) return false;
    if (!global.QuranDB || typeof global.QuranDB.getAllReadingHistory !== 'function') return false;

    try {
      const localHistory = await global.QuranDB.getAllReadingHistory();
      if (!Array.isArray(localHistory) || localHistory.length === 0) return true;

      const rows = localHistory
        .filter((h) => h && h.activity_date && h.surah)
        .map((h) => ({
          user_id: currentUser.id,
          activity_date: String(h.activity_date).slice(0, 10),
          surah: Math.max(1, Math.min(114, Math.floor(Number(h.surah)))),
          read_word_keys: Array.isArray(h.read_word_keys) ? h.read_word_keys : [],
          listen_word_keys: Array.isArray(h.listen_word_keys) ? h.listen_word_keys : [],
          read_count: Math.max(0, Math.floor(Number(h.read_count || 0))),
          listen_count: Math.max(0, Math.floor(Number(h.listen_count || 0))),
          surah_listen_count: Math.max(0, Math.floor(Number(h.surah_listen_count || 0))),
          read_seconds: Math.max(0, Math.floor(Number(h.read_seconds || 0))),
          listen_seconds: Math.max(0, Math.floor(Number(h.listen_seconds || 0))),
          total_seconds: Math.max(0, Math.floor(Number(h.total_seconds || 0))),
          last_ayah: Math.max(1, Math.floor(Number(h.last_ayah || 1))),
          updated_at: Math.max(0, Math.floor(Number(h.updated_at || Date.now())))
        }));

      if (rows.length === 0) return true;

      const { error } = await sb
        .from('user_reading_history')
        .upsert(rows, { onConflict: 'user_id,activity_date,surah' });
      if (error) {
        console.warn('[Supabase Sync] Reading history push notice:', error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[Supabase Sync] Reading history push notice:', err && err.message ? err.message : err);
      return false;
    }
  }

  function scheduleReadingHistorySync(delayMs = 30_000) {
    if (!currentUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    clearTimeout(readingHistorySyncTimer);
    readingHistorySyncTimer = setTimeout(() => {
      syncReadingHistoryToCloud();
    }, delayMs);
  }

  async function syncFromCloud() {
    if (!currentUser || !isBrowserOnline()) return false;
    const sb = getClient();
    if (!sb) return false;

    try {
      // 1. Fetch Cloud Bookmarks & merge into IndexedDB (skip re-upload loop)
      const { data: cloudBookmarks, error: bmErr } = await sb
        .from('user_bookmarks')
        .select('*')
        .eq('user_id', currentUser.id);

      if (!bmErr && Array.isArray(cloudBookmarks) && cloudBookmarks.length > 0) {
        if (global.QuranDB && global.QuranDB.toggleBookmark) {
          for (const cb of cloudBookmarks) {
            const isAlready = await global.QuranDB.isBookmarked(cb.word_id);
            if (!isAlready) {
              await global.QuranDB.toggleBookmark(
                cb.word_id,
                {
                  arabic: cb.arabic,
                  meaning_bn: cb.meaning_bn,
                  root: cb.root,
                  verse_key: cb.verse_key,
                  addedAt: cb.added_at
                },
                true
              );
            }
          }
        }
      }

      // 2. Fetch Cloud Progress & merge into both StorageManager & IndexedDB word_progress
      const { data: cloudProgress, error: prgErr } = await sb
        .from('user_progress')
        .select('*')
        .eq('user_id', currentUser.id);

      if (!prgErr && Array.isArray(cloudProgress) && cloudProgress.length > 0) {
        if (global.StorageManager) {
          const localProgress = global.StorageManager.get('progress-v1', {});
          cloudProgress.forEach((cp) => {
            if (!cp || !cp.word_id) return;
            const prev = localProgress[cp.word_id];
            const prevLast = prev ? Number(prev.lastReviewed || 0) : -1;
            const cloudLast = Number(cp.last_reviewed || 0);
            if (!prev || cloudLast > prevLast || (cloudLast === prevLast && Number(cp.repetitions || 0) >= Number(prev.repetitions || 0))) {
              localProgress[cp.word_id] = {
                word_id: cp.word_id,
                box: cp.box || 1,
                repetitions: cp.repetitions || 0,
                intervalDays: cp.interval_days || 1,
                easeFactor: cp.ease_factor || 2.5,
                nextReview: cp.next_review || 0,
                lastReviewed: cloudLast,
                status: cp.status || 'learning',
                correctCount: prev ? Number(prev.correctCount || 0) : 0,
                wrongCount: prev ? Number(prev.wrongCount || 0) : 0
              };
            }
          });
          global.StorageManager.set('progress-v1', localProgress);
        }

        if (global.QuranDB && typeof global.QuranDB.mergeCloudWordProgress === 'function') {
          await global.QuranDB.mergeCloudWordProgress(cloudProgress);
        }
      }

      // 3. Fetch Cloud Reading & Listening History & merge conflict-free into IndexedDB
      try {
        const { data: cloudHistory, error: histErr } = await sb
          .from('user_reading_history')
          .select('*')
          .eq('user_id', currentUser.id);

        if (!histErr && Array.isArray(cloudHistory) && cloudHistory.length > 0) {
          if (global.QuranDB && typeof global.QuranDB.mergeCloudReadingHistory === 'function') {
            await global.QuranDB.mergeCloudReadingHistory(cloudHistory);
          }
        }
        // Push any local-only offline history back up after pull
        await syncReadingHistoryToCloud();
      } catch (histSyncErr) {
        console.warn('[Supabase Sync] Reading history pull notice:', histSyncErr && histSyncErr.message ? histSyncErr.message : histSyncErr);
      }

      if (typeof global.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        global.dispatchEvent(new CustomEvent('quran-cloud-synced', { detail: { userId: currentUser.id } }));
      }

      console.log('[Supabase Sync] Cloud data merged to local storage.');
      return true;
    } catch (err) {
      console.warn('[Supabase Sync] Sync from cloud notice:', err.message);
      return false;
    }
  }

  global.SupabaseSync = {
    init,
    getClient,
    getUser,
    signUp,
    signIn,
    signOut,
    resendVerification,
    resetPassword,
    updatePassword,
    isPasswordRecoveryMode,
    clearPasswordRecoveryMode,
    consumePendingAuthRedirect,
    syncToCloud,
    syncFromCloud,
    syncReadingHistoryToCloud,
    scheduleReadingHistorySync,
    deleteCloudBookmark,
    onAuthState
  };
})(window);
