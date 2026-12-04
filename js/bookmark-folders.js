/* ============================================================
   CUSTOM BOOKMARK FOLDERS MANAGER (সংরক্ষিত শব্দে কাস্টম ফোল্ডার)
   - Stores user-created folders & word_id -> folder_ids mappings in localStorage
   - 100% backward-compatible with existing QuranDB bookmarks
   - Enables folder filtering and folder-scoped flashcard drills
   ============================================================ */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'quran-bookmark-folders-v1';

  const DEFAULT_FOLDERS = [
    { id: 'difficult', name: 'কঠিন শব্দ', system: true },
    { id: 'salah', name: 'নামাযের শব্দ', system: true },
    { id: 'dua', name: 'দোয়ার শব্দ', system: true },
  ];

  function loadState() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.folders) && parsed.assignments && typeof parsed.assignments === 'object') {
          return parsed;
        }
      }
    } catch (_e) {}
    return {
      folders: DEFAULT_FOLDERS.map((f) => ({ ...f })),
      assignments: {}, // { [wordId]: string[] }
    };
  }

  function saveState(stateObj) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(stateObj));
      }
    } catch (_e) {}
  }

  function getFolders() {
    return loadState().folders;
  }

  function createFolder(rawName) {
    const name = String(rawName || '').trim().slice(0, 32);
    if (!name) return { ok: false, reason: 'ফোল্ডারের নাম লিখুন' };
    const st = loadState();
    const exists = st.folders.some((f) => f.name.toLowerCase() === name.toLowerCase());
    if (exists) return { ok: false, reason: 'এই নামে ফোল্ডার আগেই আছে' };

    const id = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const folder = { id, name, system: false };
    st.folders.push(folder);
    saveState(st);
    return { ok: true, folder };
  }

  function deleteFolder(folderId) {
    const st = loadState();
    const target = st.folders.find((f) => f.id === folderId);
    if (!target || target.system) return false;
    st.folders = st.folders.filter((f) => f.id !== folderId);
    for (const [wid, list] of Object.entries(st.assignments)) {
      if (!Array.isArray(list)) continue;
      const next = list.filter((id) => id !== folderId);
      if (next.length > 0) st.assignments[wid] = next;
      else delete st.assignments[wid];
    }
    saveState(st);
    return true;
  }

  function getWordFolderIds(wordId) {
    const st = loadState();
    const list = st.assignments[wordId];
    return Array.isArray(list) ? list.slice() : [];
  }

  function toggleWordInFolder(wordId, folderId) {
    const st = loadState();
    const current = Array.isArray(st.assignments[wordId]) ? st.assignments[wordId].slice() : [];
    const idx = current.indexOf(folderId);
    let assigned = false;
    if (idx >= 0) {
      current.splice(idx, 1);
      assigned = false;
    } else {
      current.push(folderId);
      assigned = true;
    }
    if (current.length > 0) st.assignments[wordId] = current;
    else delete st.assignments[wordId];
    saveState(st);
    return assigned;
  }

  function filterBookmarksByFolder(bookmarks, folderId) {
    if (!folderId || folderId === 'all') return bookmarks;
    const st = loadState();
    return (bookmarks || []).filter((bm) => {
      const list = st.assignments[bm.word_id];
      return Array.isArray(list) && list.includes(folderId);
    });
  }

  function countWordsPerFolder(bookmarks) {
    const st = loadState();
    const counts = { all: (bookmarks || []).length };
    st.folders.forEach((f) => {
      counts[f.id] = 0;
    });
    for (const bm of bookmarks || []) {
      const list = st.assignments[bm.word_id];
      if (!Array.isArray(list)) continue;
      for (const fid of list) {
        if (counts[fid] != null) counts[fid]++;
      }
    }
    return counts;
  }

  const BookmarkFolders = {
    getFolders,
    createFolder,
    deleteFolder,
    getWordFolderIds,
    toggleWordInFolder,
    filterBookmarksByFolder,
    countWordsPerFolder,
  };

  global.BookmarkFolders = BookmarkFolders;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BookmarkFolders;
  }
})(typeof window !== 'undefined' ? window : globalThis);
