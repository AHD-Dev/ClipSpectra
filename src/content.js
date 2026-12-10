(() => {
  if (typeof window.__clipSpectraCleanup === 'function') {
    window.__clipSpectraCleanup();
  }

  const MAX_CLIP_LENGTH = 100000;
  const MIN_GAP_MS = 100;

  let lastText = '';
  let lastTime = 0;
  let capturedSelection = '';
  let keySelection = '';
  let copyFallbackTimer = null;
  let keyFallbackTimer = null;
  let cleanedUp = false;

  function isContextValid() {
    if (cleanedUp) return false;
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(copyFallbackTimer);
    clearTimeout(keyFallbackTimer);
    window.removeEventListener('copy', onCopyOrCutCapture, true);
    window.removeEventListener('copy', onCopyOrCutBubble, false);
    window.removeEventListener('cut', onCopyOrCutCapture, true);
    window.removeEventListener('cut', onCopyOrCutBubble, false);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('message', onWindowMessage, false);
  }

  function normalizeText(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  }

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function getShadowSelectionText() {
    let active = document.activeElement;
    while (active && active.shadowRoot) {
      if (typeof active.shadowRoot.getSelection === 'function') {
        const sel = active.shadowRoot.getSelection();
        if (sel && sel.rangeCount > 0) {
          const txt = sel.toString();
          if (txt && txt.trim()) return txt;
        }
      }
      active = active.shadowRoot.activeElement;
    }
    return '';
  }

  function getSelectedText() {
    const active = getDeepActiveElement();

    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      const start = active.selectionStart;
      const end = active.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && start !== end) {
        const val = active.value.slice(start, end);
        if (val && val.trim()) return val;
      }
    }

    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const text = selection.toString();
      if (text && text.trim()) return text;
    }

    const shadowText = getShadowSelectionText();
    if (shadowText) return shadowText;

    if (active && active.isContentEditable && selection) {
      const text = selection.toString();
      if (text && text.trim()) return text;
    }

    return '';
  }

  function dispatchMessage(payload, attempt = 0) {
    if (!isContextValid()) {
      cleanup();
      return;
    }

    try {
      chrome.runtime.sendMessage({
        action: 'CLIP_CAPTURED',
        payload
      }).then((res) => {
        if (!res?.ok && attempt < 2 && isContextValid()) {
          setTimeout(() => dispatchMessage(payload, attempt + 1), 100 * (attempt + 1));
        }
      }).catch((err) => {
        const msg = String(err?.message || err || '').toLowerCase();
        if (msg.includes('invalidated') || !isContextValid()) {
          cleanup();
          return;
        }
        if (attempt < 2) {
          setTimeout(() => dispatchMessage(payload, attempt + 1), 100 * (attempt + 1));
        }
      });
    } catch {
      cleanup();
    }
  }

  function sendCapture(rawText) {
    if (!isContextValid()) {
      cleanup();
      return;
    }

    const text = normalizeText(rawText);
    if (!text || text.length > MAX_CLIP_LENGTH) return;

    const now = Date.now();
    if (text === lastText && now - lastTime < MIN_GAP_MS) {
      return;
    }

    lastText = text;
    lastTime = now;

    dispatchMessage({
      text,
      url: window.location?.href || '',
      pageTitle: document.title || 'Web Page',
      timestamp: now
    });
  }

  function onCopyOrCutCapture() {
    try {
      if (!isContextValid()) {
        cleanup();
        return;
      }

      clearTimeout(keyFallbackTimer);
      clearTimeout(copyFallbackTimer);

      capturedSelection = getSelectedText() || keySelection;
      keySelection = '';

      if (capturedSelection) {
        copyFallbackTimer = setTimeout(() => {
          if (!isContextValid()) {
            cleanup();
            return;
          }
          const fallbackText = capturedSelection;
          capturedSelection = '';
          if (fallbackText) {
            sendCapture(fallbackText);
          }
        }, 15);
      }
    } catch {
      cleanup();
    }
  }

  function onCopyOrCutBubble(event) {
    try {
      if (!isContextValid()) {
        cleanup();
        return;
      }

      clearTimeout(keyFallbackTimer);
      clearTimeout(copyFallbackTimer);

      const clipData = event.clipboardData?.getData('text/plain');
      const chosen = (clipData && clipData.trim())
        ? clipData
        : (capturedSelection || getSelectedText() || keySelection);

      capturedSelection = '';
      keySelection = '';

      if (chosen) {
        sendCapture(chosen);
      }
    } catch {
      cleanup();
    }
  }

  function onKeyDown(event) {
    try {
      if (!isContextValid()) {
        cleanup();
        return;
      }

      if (event.repeat) return;
      const key = String(event.key || '').toLowerCase();
      const isCopyOrCut = (event.ctrlKey || event.metaKey) && !event.altKey && (
        key === 'c' ||
        key === 'x' ||
        event.code === 'KeyC' ||
        event.code === 'KeyX' ||
        event.key === 'Insert'
      );

      if (!isCopyOrCut) return;

      const selected = getSelectedText();
      if (!selected) return;

      keySelection = selected;
      clearTimeout(keyFallbackTimer);
      keyFallbackTimer = setTimeout(() => {
        if (!isContextValid()) {
          cleanup();
          return;
        }
        const pending = keySelection;
        keySelection = '';
        if (pending) {
          sendCapture(pending);
        }
      }, 30);
    } catch {
      cleanup();
    }
  }

  function onWindowMessage(event) {
    try {
      if (!isContextValid()) {
        cleanup();
        return;
      }
      if (event.source !== window) return;
      const data = event.data;
      if (data && data.__clipSpectraCopy === true && typeof data.text === 'string') {
        sendCapture(data.text);
      }
    } catch {
      cleanup();
    }
  }

  window.addEventListener('copy', onCopyOrCutCapture, true);
  window.addEventListener('copy', onCopyOrCutBubble, false);
  window.addEventListener('cut', onCopyOrCutCapture, true);
  window.addEventListener('cut', onCopyOrCutBubble, false);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('message', onWindowMessage, false);

  window.__clipSpectraCleanup = cleanup;
})();