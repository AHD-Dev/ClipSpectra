import { detectType, Transformers } from './transformers.js';

const VALID_THEMES = ['light', 'dark', 'system'];
const MAX_CLIP_LENGTH = 100000;
const BATCH_SIZE = 20;

let currentTheme = 'system';
let clips = [];
let currentFilter = 'all';
let searchQuery = '';
let activeClipForTransform = null;

let renderedCount = 0;
let filteredClipsCache = [];
let searchDebounceTimer = null;

const shortDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
});

const yearDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
});

const fullDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit'
});

const clipsList = document.getElementById('clips-list');
const emptyState = document.getElementById('empty-state');
const searchInput = document.getElementById('search-input');
const searchClearBtn = document.getElementById('search-clear-btn');
const filterChips = document.querySelectorAll('.chip');
const clearAllBtn = document.getElementById('clear-all-btn');
const settingsBtn = document.getElementById('settings-btn');
const exportBtn = document.getElementById('export-btn');
const clipCountEl = document.getElementById('clip-count');
const toast = document.getElementById('toast');
const transformModal = document.getElementById('transform-modal');
const transformPreview = document.getElementById('transform-preview');
const transformPreviewLabel = document.getElementById('transform-preview-label');
const modalCloseBtn = document.getElementById('modal-close-btn');
const transformBtns = document.querySelectorAll('.transform-btn');

function normalizeClipText(rawText) {
  if (typeof rawText !== 'string') return '';
  return rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function resolveOpenUrl(rawText) {
  const trimmed = rawText.trim();
  if (/^(https?|ftp|mailto):/i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  return '';
}

function getClipType(clip) {
  if (!clip.type) {
    clip.type = detectType(clip.text);
  }
  return clip.type;
}

function formatRelativeTime(timestamp, nowMs = Date.now()) {
  const diffMs = Math.max(0, nowMs - timestamp);
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? 'minute' : 'minutes'} ago`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} ${diffHour === 1 ? 'hour' : 'hours'} ago`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ${diffDay === 1 ? 'day' : 'days'} ago`;

  const now = new Date(nowMs);
  const past = new Date(timestamp);

  let months = (now.getFullYear() - past.getFullYear()) * 12 + (now.getMonth() - past.getMonth());
  if (now.getDate() < past.getDate()) {
    months -= 1;
  } else if (now.getDate() === past.getDate()) {
    const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const pastSec = past.getHours() * 3600 + past.getMinutes() * 60 + past.getSeconds();
    if (nowSec < pastSec) {
      months -= 1;
    }
  }

  if (months >= 12) {
    const years = Math.floor(months / 12);
    return `${years} ${years === 1 ? 'year' : 'years'} ago`;
  }

  if (months >= 1) {
    return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  }

  const weeks = Math.floor(diffDay / 7);
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
}

function formatTimeDisplay(timestamp) {
  if (!timestamp || typeof timestamp !== 'number') return '';
  const nowMs = Date.now();
  const relative = formatRelativeTime(timestamp, nowMs);
  const dateObj = new Date(timestamp);
  const sameYear = dateObj.getFullYear() === new Date(nowMs).getFullYear();
  const dateTimeStr = sameYear
    ? shortDateTimeFormatter.format(dateObj)
    : yearDateTimeFormatter.format(dateObj);
  return `${relative} • ${dateTimeStr}`;
}

function formatFullDateTime(timestamp) {
  if (!timestamp || typeof timestamp !== 'number') return '';
  return fullDateTimeFormatter.format(new Date(timestamp));
}

function refreshVisibleTimestamps() {
  if (!clipsList) return;
  const timeEls = clipsList.querySelectorAll('.clip-time[data-ts]');
  for (let i = 0; i < timeEls.length; i++) {
    const el = timeEls[i];
    const ts = Number(el.dataset.ts);
    if (!ts) continue;
    const nextText = formatTimeDisplay(ts);
    if (el.textContent !== nextText) {
      el.textContent = nextText;
    }
  }
}

const liveTimeTimer = setInterval(() => {
  if (!document.hidden) {
    refreshVisibleTimestamps();
  }
}, 5000);

window.addEventListener('unload', () => {
  clearInterval(liveTimeTimer);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.clipSpectraHistory) {
    clips = Array.isArray(changes.clipSpectraHistory.newValue)
      ? changes.clipSpectraHistory.newValue
      : [];
    resetAndRender();
  }
  if (changes.clipSpectraSettings) {
    const savedTheme = changes.clipSpectraSettings.newValue?.theme;
    currentTheme = VALID_THEMES.includes(savedTheme) ? savedTheme : 'system';
    applyTheme(currentTheme);
  }
});

function applyTheme(theme) {
  const chosen = VALID_THEMES.includes(theme) ? theme : 'system';
  const effective = chosen === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : chosen;

  document.documentElement.setAttribute('data-theme', effective);
  document.body.setAttribute('data-theme', effective);
  document.documentElement.style.backgroundColor = effective === 'light' ? '#f1f5f9' : '#08090f';
  try {
    localStorage.setItem('clipSpectraTheme', chosen);
  } catch {}
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (currentTheme === 'system') {
    applyTheme('system');
  }
});

async function initApp() {
  setupEventListeners();

  try {
    const data = await chrome.storage.local.get(['clipSpectraSettings', 'clipSpectraHistory']);

    const savedTheme = data.clipSpectraSettings?.theme;
    currentTheme = VALID_THEMES.includes(savedTheme) ? savedTheme : 'system';
    applyTheme(currentTheme);

    clips = Array.isArray(data.clipSpectraHistory) ? data.clipSpectraHistory : [];
    resetAndRender();
  } catch {
    clips = [];
    resetAndRender();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

window.addEventListener('focus', () => {
  void loadVault();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void loadVault();
  }
});

async function loadVault() {
  try {
    const data = await chrome.storage.local.get(['clipSpectraHistory']);
    clips = Array.isArray(data.clipSpectraHistory) ? data.clipSpectraHistory : [];
    resetAndRender();
  } catch {}
}

async function writeClipboardText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }

  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    el.style.userSelect = 'text';
    el.style.webkitUserSelect = 'text';
    document.body.appendChild(el);
    el.focus({ preventScroll: true });
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return Boolean(ok);
  } catch {
    return false;
  }
}

async function pushClipToVault(rawText, pageTitle = 'Clipboard') {
  const text = normalizeClipText(rawText);
  if (!text || text.length > MAX_CLIP_LENGTH) return false;

  try {
    const res = await chrome.runtime.sendMessage({
      action: 'SAVE_DIRECT_CLIP',
      payload: {
        text,
        url: '',
        pageTitle,
        timestamp: Date.now()
      }
    });
    await loadVault();
    return Boolean(res?.saved);
  } catch {
    return false;
  }
}

function applyTransform(type, input) {
  switch (type) {
    case 'clean':
      return { ok: true, value: Transformers.cleanText(input) };
    case 'upper':
      return { ok: true, value: Transformers.toUpper(input) };
    case 'lower':
      return { ok: true, value: Transformers.toLower(input) };
    case 'title':
      return { ok: true, value: Transformers.toTitle(input) };
    case 'camel':
      return { ok: true, value: Transformers.toCamel(input) };
    case 'slug':
      return { ok: true, value: Transformers.toSlug(input) };
    case 'json':
      return Transformers.formatJsonResult(input);
    default:
      return { ok: true, value: input };
  }
}

function computeFilteredClips() {
  return clips.filter((item) => {
    if (!item || typeof item.text !== 'string') return false;
    if (searchQuery && !item.text.toLowerCase().includes(searchQuery)) return false;

    if (currentFilter === 'all') return true;
    if (currentFilter === 'pinned') return Boolean(item.pinned);

    const itemType = getClipType(item);
    if (currentFilter === 'code') return itemType === 'code';
    if (currentFilter === 'link') return itemType === 'link';
    if (currentFilter === 'color') return itemType === 'color';
    return true;
  });
}

function updateFooterCount() {
  if (!clipCountEl) return;
  const total = clips.length;
  const shown = filteredClipsCache.length;

  if (currentFilter === 'all' && !searchQuery) {
    clipCountEl.textContent = `${total} clip${total === 1 ? '' : 's'}`;
  } else {
    clipCountEl.textContent = `${shown} / ${total} clip${total === 1 ? '' : 's'}`;
  }
}

function createCardElement(clip) {
  const type = getClipType(clip);
  const card = document.createElement('div');
  card.className = `clip-card ${type} ${clip.pinned ? 'pinned' : ''}`;
  card.dataset.id = clip.id;

  const header = document.createElement('div');
  header.className = 'clip-header';

  const pill = document.createElement('span');
  pill.className = `clip-pill ${type}`;
  pill.textContent = type;

  const time = document.createElement('span');
  time.className = 'clip-time';
  if (typeof clip.timestamp === 'number') {
    time.dataset.ts = String(clip.timestamp);
    time.textContent = formatTimeDisplay(clip.timestamp);
    time.title = formatFullDateTime(clip.timestamp);
  }

  header.appendChild(pill);
  header.appendChild(time);

  const body = document.createElement('div');
  body.className = 'clip-content';

  if (type === 'color') {
    const colorRow = document.createElement('div');
    colorRow.className = 'color-flex';
    const swatch = document.createElement('div');
    swatch.className = 'swatch-circle';
    swatch.style.backgroundColor = clip.text.trim();
    const label = document.createElement('span');
    label.textContent = clip.text;
    colorRow.appendChild(swatch);
    colorRow.appendChild(label);
    body.appendChild(colorRow);
  } else {
    body.textContent = clip.text;
  }

  const footer = document.createElement('div');
  footer.className = 'clip-foot';

  const meta = document.createElement('span');
  meta.className = 'meta-count';
  meta.textContent = `${clip.text.length} chars`;

  const actions = document.createElement('div');
  actions.className = 'action-row';

  if (type === 'link') {
    const targetUrl = resolveOpenUrl(clip.text);
    if (targetUrl) {
      const openBtn = document.createElement('button');
      openBtn.className = 'card-action';
      openBtn.dataset.action = 'open';
      openBtn.title = 'Open URL';
      openBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
      actions.appendChild(openBtn);
    }
  }

  const transformBtn = document.createElement('button');
  transformBtn.className = 'card-action';
  transformBtn.dataset.action = 'transform';
  transformBtn.title = 'Transform Text';
  transformBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
  actions.appendChild(transformBtn);

  const pinBtn = document.createElement('button');
  pinBtn.className = `card-action pin ${clip.pinned ? 'active' : ''}`;
  pinBtn.dataset.action = 'pin';
  pinBtn.title = clip.pinned ? 'Unpin' : 'Pin to top';
  pinBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="${clip.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  actions.appendChild(pinBtn);

  const copyBtn = document.createElement('button');
  copyBtn.className = 'card-action copy';
  copyBtn.dataset.action = 'copy';
  copyBtn.title = 'Copy';
  copyBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
  actions.appendChild(copyBtn);

  const delBtn = document.createElement('button');
  delBtn.className = 'card-action del';
  delBtn.dataset.action = 'delete';
  delBtn.title = 'Delete';
  delBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  actions.appendChild(delBtn);

  footer.appendChild(meta);
  footer.appendChild(actions);

  card.appendChild(header);
  card.appendChild(body);
  card.appendChild(footer);

  return card;
}

function renderNextBatch() {
  if (renderedCount >= filteredClipsCache.length) return;

  const fragment = document.createDocumentFragment();
  const nextSlice = filteredClipsCache.slice(renderedCount, renderedCount + BATCH_SIZE);

  for (let i = 0; i < nextSlice.length; i++) {
    fragment.appendChild(createCardElement(nextSlice[i]));
  }

  renderedCount += nextSlice.length;
  clipsList.appendChild(fragment);
}

function resetAndRender() {
  if (!clipsList || !emptyState) return;

  filteredClipsCache = computeFilteredClips();
  updateFooterCount();
  renderedCount = 0;
  clipsList.innerHTML = '';

  if (filteredClipsCache.length === 0) {
    emptyState.classList.remove('hidden');
    clipsList.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  clipsList.classList.remove('hidden');

  renderNextBatch();
}

function setupEventListeners() {
  settingsBtn?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/settings.html') });
  });

  exportBtn?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/export.html') });
  });

  searchInput?.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchQuery = e.target.value.toLowerCase().trim();
      searchClearBtn?.classList.toggle('hidden', searchQuery === '');
      resetAndRender();
    }, 80);
  });

  searchClearBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    searchQuery = '';
    searchClearBtn?.classList.add('hidden');
    resetAndRender();
  });

  filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      filterChips.forEach((c) => {
        c.classList.remove('active');
        c.setAttribute('aria-selected', 'false');
      });
      chip.classList.add('active');
      chip.setAttribute('aria-selected', 'true');
      currentFilter = chip.getAttribute('data-filter') || 'all';
      resetAndRender();
    });
  });

  clearAllBtn?.addEventListener('click', async () => {
    const pinnedOnly = clips.filter((c) => c.pinned);
    clips = pinnedOnly;
    resetAndRender();
    showToast('Unpinned clips cleared!');

    try {
      await chrome.runtime.sendMessage({ action: 'CLEAR_UNPINNED' });
    } catch {
      await chrome.storage.local.set({ clipSpectraHistory: pinnedOnly });
    }
  });

  clipsList?.addEventListener('scroll', () => {
    if (renderedCount < filteredClipsCache.length) {
      const { scrollTop, scrollHeight, clientHeight } = clipsList;
      if (scrollTop + clientHeight >= scrollHeight - 120) {
        renderNextBatch();
      }
    }
  }, { passive: true });

  clipsList?.addEventListener('click', (e) => {
    const card = e.target.closest('.clip-card');
    if (!card) return;

    const clipId = card.dataset.id;
    const clip = clips.find((c) => c.id === clipId);
    if (!clip) return;

    const actionBtn = e.target.closest('.card-action');
    if (actionBtn) {
      e.stopPropagation();
      const action = actionBtn.dataset.action;

      if (action === 'open') {
        const targetUrl = resolveOpenUrl(clip.text);
        if (targetUrl) chrome.tabs.create({ url: targetUrl });
      } else if (action === 'transform') {
        openTransformModal(clip);
      } else if (action === 'pin') {
        void togglePin(clip.id);
      } else if (action === 'copy') {
        void handleCopyClip(clip);
      } else if (action === 'delete') {
        void deleteClip(clip.id);
      }
      return;
    }

    void handleCopyClip(clip);
  });

  modalCloseBtn?.addEventListener('click', closeTransformModal);

  transformModal?.addEventListener('click', (e) => {
    if (e.target === transformModal) {
      closeTransformModal();
    }
  });

  transformBtns.forEach((btn) => {
    btn.addEventListener('mouseenter', () => {
      if (!activeClipForTransform || !transformPreview) return;
      const type = btn.getAttribute('data-transform');
      const label = btn.textContent?.trim() || 'Preview';
      const result = applyTransform(type, activeClipForTransform.text);
      if (transformPreviewLabel) {
        transformPreviewLabel.textContent = result.ok ? `Preview • ${label}` : `Invalid JSON`;
      }
      transformPreview.textContent = result.ok ? result.value : activeClipForTransform.text;
    });

    btn.addEventListener('mouseleave', () => {
      if (!activeClipForTransform || !transformPreview) return;
      if (transformPreviewLabel) {
        transformPreviewLabel.textContent = 'Original';
      }
      transformPreview.textContent = activeClipForTransform.text;
    });

    btn.addEventListener('click', async () => {
      if (!activeClipForTransform) {
        showToast('No clip selected!');
        return;
      }

      const type = btn.getAttribute('data-transform');
      const result = applyTransform(type, activeClipForTransform.text);

      if (!result.ok) {
        showToast('Invalid JSON — cannot format');
        return;
      }

      if (!result.value || !result.value.trim()) {
        showToast('Transformed text is empty!');
        return;
      }

      const copied = await writeClipboardText(result.value);
      if (copied) {
        await pushClipToVault(result.value, `Transform (${type})`);
        closeTransformModal();
        showToast('Transformed & copied!');
      } else {
        showToast('Copy failed!');
      }
    });
  });
}

function openTransformModal(clip) {
  activeClipForTransform = clip;
  if (transformPreviewLabel) {
    transformPreviewLabel.textContent = 'Original';
  }
  if (transformPreview) {
    transformPreview.textContent = clip.text;
  }
  transformModal?.classList.remove('hidden');
}

function closeTransformModal() {
  transformModal?.classList.add('hidden');
  activeClipForTransform = null;
}

async function handleCopyClip(clip) {
  const ok = await writeClipboardText(clip.text);
  if (ok) {
    showToast('Copied to clipboard!');
  } else {
    showToast('Unable to copy');
  }
}

async function togglePin(id) {
  const index = clips.findIndex((c) => c.id === id);
  if (index === -1) return;
  const nextState = !clips[index].pinned;
  clips[index].pinned = nextState;
  clips.sort((a, b) => (b.pinned === a.pinned ? b.timestamp - a.timestamp : b.pinned ? 1 : -1));
  resetAndRender();
  showToast(nextState ? 'Pinned to top!' : 'Unpinned');

  try {
    await chrome.runtime.sendMessage({ action: 'PIN_CLIP', id });
  } catch {
    await chrome.storage.local.set({ clipSpectraHistory: clips });
  }
}

async function deleteClip(id) {
  clips = clips.filter((c) => c.id !== id);
  resetAndRender();
  showToast('Clip deleted');

  try {
    await chrome.runtime.sendMessage({ action: 'DELETE_CLIP', id });
  } catch {
    await chrome.storage.local.set({ clipSpectraHistory: clips });
  }
}

let toastTimer;
function showToast(msg) {
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 1700);
}