const VALID_THEMES = ['light', 'dark', 'system'];
let currentTheme = 'system';
let clips = [];
let pendingConfirmAction = null;

const themeCards = document.querySelectorAll('.theme-card');
const closeBtn = document.getElementById('close-btn');
const vaultSizeEl = document.getElementById('vault-size');
const storageUsedEl = document.getElementById('storage-used');
const pinnedCountEl = document.getElementById('pinned-count');
const totalCharsEl = document.getElementById('total-chars');
const exportAction = document.getElementById('export-action');
const clearAction = document.getElementById('clear-action');
const nukeAction = document.getElementById('nuke-action');

const confirmModal = document.getElementById('confirm-modal');
const confirmStepEl = document.getElementById('confirm-step');
const confirmTitleEl = document.getElementById('confirm-title');
const confirmMessageEl = document.getElementById('confirm-message');
const confirmCancelBtn = document.getElementById('confirm-cancel-btn');
const confirmProceedBtn = document.getElementById('confirm-proceed-btn');

const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toast-msg');

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;

  if (changes.clipSpectraHistory) {
    clips = Array.isArray(changes.clipSpectraHistory.newValue)
      ? changes.clipSpectraHistory.newValue
      : [];
    updateStats();
  }

  if (changes.clipSpectraSettings) {
    const savedTheme = changes.clipSpectraSettings.newValue?.theme;
    currentTheme = VALID_THEMES.includes(savedTheme) ? savedTheme : 'system';
    applyTheme(currentTheme);
    updateThemeUI();
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  await loadTheme();
  await loadClips();
});

async function loadTheme() {
  const data = await chrome.storage.local.get(['clipSpectraSettings']);
  const savedTheme = data.clipSpectraSettings?.theme;

  if (VALID_THEMES.includes(savedTheme)) {
    currentTheme = savedTheme;
  } else {
    currentTheme = 'system';
    await chrome.storage.local.set({
      clipSpectraSettings: { ...(data.clipSpectraSettings || {}), theme: 'system' }
    });
  }

  applyTheme(currentTheme);
  updateThemeUI();
}

function applyTheme(theme) {
  const chosen = VALID_THEMES.includes(theme) ? theme : 'system';
  const effective = chosen === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : chosen;

  document.documentElement.setAttribute('data-theme', effective);
  document.body.setAttribute('data-theme', effective);
  try {
    localStorage.setItem('clipSpectraTheme', chosen);
  } catch {}
}

function updateThemeUI() {
  themeCards.forEach((card) => {
    const isSelected = card.dataset.theme === currentTheme;
    card.classList.toggle('active', isSelected);
    card.setAttribute('aria-pressed', String(isSelected));
  });
}

themeCards.forEach((card) => {
  card.addEventListener('click', async () => {
    const selected = card.dataset.theme;
    if (!VALID_THEMES.includes(selected)) return;

    currentTheme = selected;
    applyTheme(currentTheme);
    updateThemeUI();

    const data = await chrome.storage.local.get(['clipSpectraSettings']);
    const nextSettings = {
      ...(data.clipSpectraSettings || {}),
      theme: currentTheme
    };
    await chrome.storage.local.set({ clipSpectraSettings: nextSettings });
    showToast(`Theme set to ${currentTheme.charAt(0).toUpperCase() + currentTheme.slice(1)}`);
  });
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (currentTheme === 'system') {
    applyTheme('system');
  }
});

closeBtn?.addEventListener('click', () => window.close());

async function loadClips() {
  try {
    const data = await chrome.storage.local.get(['clipSpectraHistory']);
    clips = Array.isArray(data.clipSpectraHistory) ? data.clipSpectraHistory : [];
    updateStats();
  } catch {
    clips = [];
    updateStats();
  }
}

function updateStats() {
  if (vaultSizeEl) {
    vaultSizeEl.textContent = `${clips.length} clip${clips.length === 1 ? '' : 's'}`;
  }
  if (storageUsedEl) {
    const bytes = new Blob([JSON.stringify(clips)]).size;
    storageUsedEl.textContent = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
  }
  if (pinnedCountEl) {
    pinnedCountEl.textContent = String(clips.filter((c) => c.pinned).length);
  }
  if (totalCharsEl) {
    const total = clips.reduce((sum, c) => sum + (typeof c.text === 'string' ? c.text.length : 0), 0);
    totalCharsEl.textContent = total >= 1000 ? `${(total / 1000).toFixed(1)}K` : String(total);
  }
}

function openConfirmDialog({ step, title, message, proceedLabel, onProceed }) {
  pendingConfirmAction = onProceed;
  confirmStepEl.textContent = step;
  confirmTitleEl.textContent = title;
  confirmMessageEl.textContent = message;
  confirmProceedBtn.textContent = proceedLabel;
  confirmModal.classList.remove('hidden');
}

function closeConfirmDialog() {
  confirmModal.classList.add('hidden');
  pendingConfirmAction = null;
}

confirmCancelBtn?.addEventListener('click', closeConfirmDialog);

confirmModal?.addEventListener('click', (e) => {
  if (e.target === confirmModal) {
    closeConfirmDialog();
  }
});

confirmProceedBtn?.addEventListener('click', async () => {
  const action = pendingConfirmAction;
  closeConfirmDialog();
  if (typeof action === 'function') {
    await action();
  }
});

exportAction?.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/export.html') });
});

clearAction?.addEventListener('click', () => {
  openConfirmDialog({
    step: 'Confirmation',
    title: 'Clear Unpinned Clips',
    message: 'All unpinned clips will be permanently removed. Pinned clips will remain safe in your vault.',
    proceedLabel: 'Clear Unpinned',
    onProceed: async () => {
      const pinned = clips.filter((c) => c.pinned);
      clips = pinned;
      updateStats();
      showToast('Unpinned clips cleared!');

      try {
        await chrome.runtime.sendMessage({ action: 'CLEAR_UNPINNED' });
      } catch {
        await chrome.storage.local.set({ clipSpectraHistory: pinned });
      }
    }
  });
});

nukeAction?.addEventListener('click', () => {
  openConfirmDialog({
    step: 'Step 1 of 2',
    title: 'Delete Entire Vault?',
    message: 'This will erase every clip in your vault, including pinned items.',
    proceedLabel: 'Continue',
    onProceed: () => {
      openConfirmDialog({
        step: 'Step 2 of 2 • Final Warning',
        title: 'Irreversible Action',
        message: 'Are you completely sure you want to wipe all saved clips? This cannot be undone.',
        proceedLabel: 'Delete Everything',
        onProceed: async () => {
          clips = [];
          updateStats();
          showToast('Vault cleared completely!');

          try {
            await chrome.runtime.sendMessage({ action: 'NUKE_VAULT' });
          } catch {
            await chrome.storage.local.set({ clipSpectraHistory: [] });
          }
        }
      });
    }
  });
});

let toastTimer;
function showToast(msg) {
  toastMsg.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2000);
}