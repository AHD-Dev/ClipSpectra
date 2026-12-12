import { detectType } from './transformers.js';

const MAX_CLIP_LENGTH = 100000;
const MIN_GAP_MS = 100;

let lastRecorded = '';
let lastRecordedTime = 0;
let writeQueue = Promise.resolve();

function createClipId() {
  return `clip_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeClipText(rawText) {
  if (typeof rawText !== 'string') return '';
  return rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function sortVaultHistory(items) {
  return [...items].sort((a, b) => {
    const aPinned = Boolean(a?.pinned);
    const bPinned = Boolean(b?.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return (b?.timestamp || 0) - (a?.timestamp || 0);
  });
}

function enqueueWrite(task) {
  writeQueue = writeQueue.then(task).catch(() => ({ ok: false }));
  return writeQueue;
}

function saveToVault(rawItem) {
  if (!rawItem || typeof rawItem.text !== 'string') {
    return Promise.resolve(false);
  }

  const text = normalizeClipText(rawItem.text);
  if (!text || text.length > MAX_CLIP_LENGTH) {
    return Promise.resolve(false);
  }

  const now = Date.now();
  if (text === lastRecorded && now - lastRecordedTime < MIN_GAP_MS) {
    return Promise.resolve(false);
  }
  lastRecorded = text;
  lastRecordedTime = now;

  return enqueueWrite(async () => {
    const store = await chrome.storage.local.get(['clipSpectraHistory', 'clipSpectraSettings']);
    let history = Array.isArray(store.clipSpectraHistory) ? [...store.clipSpectraHistory] : [];

    if (!store.clipSpectraSettings) {
      await chrome.storage.local.set({
        clipSpectraSettings: { theme: 'system' }
      });
    }

    let wasPinned = false;
    const existingIndex = history.findIndex(
      (item) => item && normalizeClipText(item.text) === text
    );
    if (existingIndex !== -1) {
      wasPinned = Boolean(history[existingIndex].pinned);
      history.splice(existingIndex, 1);
    }

    const entry = {
      id: createClipId(),
      text,
      type: detectType(text),
      url: typeof rawItem.url === 'string' ? rawItem.url : '',
      pageTitle: typeof rawItem.pageTitle === 'string' && rawItem.pageTitle.trim()
        ? rawItem.pageTitle.trim()
        : 'Clipboard',
      timestamp: typeof rawItem.timestamp === 'number' ? rawItem.timestamp : Date.now(),
      pinned: wasPinned
    };

    if (wasPinned) {
      if (history.length === 0 || entry.timestamp >= (history[0]?.timestamp || 0)) {
        history.unshift(entry);
      } else {
        history.unshift(entry);
        history = sortVaultHistory(history);
      }
    } else {
      const firstUnpinnedIndex = history.findIndex((item) => !item?.pinned);
      if (firstUnpinnedIndex === -1) {
        history.push(entry);
      } else if (entry.timestamp >= (history[firstUnpinnedIndex]?.timestamp || 0)) {
        history.splice(firstUnpinnedIndex, 0, entry);
      } else {
        history.unshift(entry);
        history = sortVaultHistory(history);
      }
    }

    await chrome.storage.local.set({ clipSpectraHistory: history });
    return true;
  });
}

function installMainClipboardHook() {
  if (window.__clipSpectraMainHooked) return;
  window.__clipSpectraMainHooked = true;

  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return;
  const originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);

  navigator.clipboard.writeText = function (text) {
    try {
      if (typeof text === 'string' && text.trim()) {
        window.postMessage({ __clipSpectraCopy: true, text }, '*');
      }
    } catch {
      // Ignore postMessage issues
    }
    return originalWriteText(text);
  };
}

async function injectIntoTab(tabId) {
  if (!chrome.scripting?.executeScript || !tabId) return;

  const manifest = chrome.runtime.getManifest();
  const scriptDefs = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  const jsFiles = [...new Set(scriptDefs.flatMap((entry) => entry.js || []))];

  if (jsFiles.length > 0) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: jsFiles
      });
    } catch {
      // Ignore restricted pages (edge://, chrome://, store, etc.)
    }
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: installMainClipboardHook
    });
  } catch {
    // Ignore restricted pages
  }
}

async function injectContentScriptsToOpenTabs() {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) return;

  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }

  await Promise.allSettled(
    tabs
      .filter((tab) => tab?.id && (typeof tab.url !== 'string' || /^https?:\/\//i.test(tab.url)))
      .map((tab) => injectIntoTab(tab.id))
  );
}

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.create({
    id: 'clipspectra-save-selection',
    title: 'Save to ClipSpectra Vault',
    contexts: ['selection']
  }, () => {
    void chrome.runtime.lastError;
  });

  const store = await chrome.storage.local.get(['clipSpectraSettings', 'clipSpectraHistory']);
  const updates = {};
  if (!store.clipSpectraSettings || typeof store.clipSpectraSettings.theme !== 'string') {
    updates.clipSpectraSettings = { ...(store.clipSpectraSettings || {}), theme: 'system' };
  }
  if (!Array.isArray(store.clipSpectraHistory)) {
    updates.clipSpectraHistory = [];
  }
  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }

  await injectContentScriptsToOpenTabs();
});

chrome.runtime.onStartup.addListener(() => {
  void injectContentScriptsToOpenTabs();
});

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'loading' && changeInfo.status !== 'complete') return;
    if (typeof tab?.url === 'string' && !/^https?:\/\//i.test(tab.url)) return;
    if (!chrome.scripting?.executeScript) return;

    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: installMainClipboardHook
    }).catch(() => {});
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'clipspectra-save-selection' && info.selectionText) {
    void saveToVault({
      text: info.selectionText,
      url: tab?.url || '',
      pageTitle: tab?.title || 'Saved Selection',
      timestamp: Date.now()
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const safeReply = (payload) => {
    try {
      sendResponse(payload);
    } catch {
      // Sender closed before response
    }
  };

  if ((message?.action === 'CLIP_CAPTURED' || message?.action === 'SAVE_DIRECT_CLIP') && message.payload) {
    saveToVault(message.payload).then((saved) => {
      safeReply({ ok: true, saved: Boolean(saved) });
    });
    return true;
  }

  if (message?.action === 'GET_VAULT') {
    writeQueue.then(async () => {
      const store = await chrome.storage.local.get(['clipSpectraHistory']);
      const clips = Array.isArray(store.clipSpectraHistory) ? store.clipSpectraHistory : [];
      safeReply({ ok: true, clips });
    }).catch(() => safeReply({ ok: false, clips: [] }));
    return true;
  }

  if (message?.action === 'PIN_CLIP' && message.id) {
    enqueueWrite(async () => {
      const store = await chrome.storage.local.get(['clipSpectraHistory']);
      let history = Array.isArray(store.clipSpectraHistory) ? [...store.clipSpectraHistory] : [];
      const index = history.findIndex((c) => c.id === message.id);
      if (index === -1) return { ok: false, clips: history };
      const nextPinned = !history[index].pinned;
      history[index] = { ...history[index], pinned: nextPinned };
      history = sortVaultHistory(history);
      await chrome.storage.local.set({ clipSpectraHistory: history });
      return { ok: true, pinned: nextPinned, clips: history };
    }).then(safeReply);
    return true;
  }

  if (message?.action === 'DELETE_CLIP' && message.id) {
    enqueueWrite(async () => {
      const store = await chrome.storage.local.get(['clipSpectraHistory']);
      const history = (Array.isArray(store.clipSpectraHistory) ? store.clipSpectraHistory : [])
        .filter((c) => c.id !== message.id);
      await chrome.storage.local.set({ clipSpectraHistory: history });
      return { ok: true, clips: history };
    }).then(safeReply);
    return true;
  }

  if (message?.action === 'CLEAR_UNPINNED') {
    enqueueWrite(async () => {
      const store = await chrome.storage.local.get(['clipSpectraHistory']);
      const history = (Array.isArray(store.clipSpectraHistory) ? store.clipSpectraHistory : [])
        .filter((c) => Boolean(c.pinned));
      await chrome.storage.local.set({ clipSpectraHistory: history });
      return { ok: true, clips: history };
    }).then(safeReply);
    return true;
  }

  if (message?.action === 'NUKE_VAULT') {
    enqueueWrite(async () => {
      lastRecorded = '';
      lastRecordedTime = 0;
      await chrome.storage.local.set({ clipSpectraHistory: [] });
      return { ok: true, clips: [] };
    }).then(safeReply);
    return true;
  }

  return false;
});