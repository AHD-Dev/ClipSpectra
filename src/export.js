import { detectType } from './transformers.js';

const VALID_THEMES = ['light', 'dark', 'system'];
let currentTheme = 'system';
let clips = [];

const closeBtn = document.getElementById('close-btn');
const exportCount = document.getElementById('export-count');
const exportSize = document.getElementById('export-size');
const exportCards = document.querySelectorAll('.export-card');
const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toast-msg');

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.clipSpectraHistory) {
    clips = Array.isArray(changes.clipSpectraHistory.newValue)
      ? changes.clipSpectraHistory.newValue
      : [];
    renderStats();
  }
  if (changes.clipSpectraSettings) {
    const savedTheme = changes.clipSpectraSettings.newValue?.theme;
    currentTheme = VALID_THEMES.includes(savedTheme) ? savedTheme : 'system';
    applyTheme(currentTheme);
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
}

function applyTheme(theme) {
  const chosen = VALID_THEMES.includes(theme) ? theme : 'system';
  const effective = chosen === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : chosen;

  document.documentElement.setAttribute('data-theme', effective);
  document.body.setAttribute('data-theme', effective);
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (currentTheme === 'system') {
    applyTheme('system');
  }
});

async function loadClips() {
  try {
    const res = await chrome.runtime.sendMessage({ action: 'GET_VAULT' });
    if (res?.ok && Array.isArray(res.clips)) {
      clips = res.clips;
      renderStats();
      return;
    }
  } catch {
    // Fallback below
  }

  const data = await chrome.storage.local.get(['clipSpectraHistory']);
  clips = Array.isArray(data.clipSpectraHistory) ? data.clipSpectraHistory : [];
  renderStats();
}

function renderStats() {
  if (exportCount) {
    exportCount.textContent = `${clips.length} clip${clips.length === 1 ? '' : 's'}`;
  }
  if (exportSize) {
    const bytes = new Blob([JSON.stringify(clips)]).size;
    exportSize.textContent = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
  }
}

closeBtn?.addEventListener('click', () => window.close());

exportCards.forEach((card) => {
  card.addEventListener('click', () => {
    if (!clips.length) {
      showToast('Vault is empty!');
      return;
    }
    const format = card.dataset.format;
    exportVault(format);
  });
});

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeUrl(url) {
  return /^(https?|ftp|mailto):/i.test(String(url || '').trim());
}

function formatLocalTimestamp(ts) {
  if (!ts) return 'Unknown';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function inferCodeLanguage(text) {
  const t = text.trim();
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try {
      JSON.parse(t);
      return 'json';
    } catch {
      // Not strict JSON
    }
  }
  if (/^\s*<!doctype\s+html/i.test(t) || /^\s*<[a-z][\s\S]*<\/[a-z]+>\s*$/i.test(t)) return 'html';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(t)) return 'sql';
  if (/^\s*(def\s+\w+\s*\(|from\s+\w+\s+import\s+)/m.test(t)) return 'python';
  if (/[.#]?[\w-]+\s*\{[^{}]*:[^;{}]+;?[^{}]*\}/.test(t) || /^\s*--[\w-]+\s*:/m.test(t)) return 'css';
  if (/^\s*(\$\s+)?(npm|npx|yarn|pnpm|git|docker|kubectl|curl)\s+/m.test(t)) return 'bash';
  if (/\b(const|let|var|function|import|export|interface|type)\b|=>/.test(t)) return 'javascript';
  return '';
}

function buildNormalizedPayload() {
  const sorted = [...clips].sort((a, b) => {
    const aPinned = Boolean(a?.pinned);
    const bPinned = Boolean(b?.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return (b?.timestamp || 0) - (a?.timestamp || 0);
  });

  return sorted.map((clip, index) => {
    const text = String(clip.text || '');
    const ts = typeof clip.timestamp === 'number' ? clip.timestamp : null;
    return {
      index: index + 1,
      id: clip.id || `clip_${index + 1}`,
      type: detectType(text),
      pinned: Boolean(clip.pinned),
      timestamp: ts,
      isoDate: ts ? new Date(ts).toISOString() : null,
      localDate: ts ? formatLocalTimestamp(ts) : '',
      charCount: text.length,
      lineCount: text ? text.split(/\r?\n/).length : 0,
      text
    };
  });
}

function buildSummary(items) {
  const counts = { total: items.length, pinned: 0, code: 0, link: 0, color: 0, text: 0, totalChars: 0 };
  items.forEach((item) => {
    if (item.pinned) counts.pinned += 1;
    if (Object.prototype.hasOwnProperty.call(counts, item.type)) {
      counts[item.type] += 1;
    }
    counts.totalChars += item.charCount;
  });
  return counts;
}

function exportVault(format) {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const exportedAt = new Date().toISOString();
  const normalized = buildNormalizedPayload();
  const summary = buildSummary(normalized);

  let content = '';
  let filename = '';
  let mimeType = 'text/plain;charset=utf-8';

  switch (format) {
    case 'json': {
      content = JSON.stringify({
        schemaVersion: '1.0',
        generator: 'ClipSpectra',
        version: '1.0.0',
        exportedAt,
        summary,
        clips: normalized
      }, null, 2);
      filename = `clipspectra-vault-${dateStamp}.json`;
      mimeType = 'application/json;charset=utf-8';
      break;
    }

    case 'md': {
      const lines = [
        '# ClipSpectra Vault Export',
        '',
        `> **Exported At:** ${exportedAt}  `,
        `> **Local Time:** ${formatLocalTimestamp(Date.now())}`,
        '',
        '## Summary',
        '',
        '| Metric | Value |',
        '| :--- | :--- |',
        `| Total Clips | ${summary.total} |`,
        `| Pinned | ${summary.pinned} |`,
        `| Code | ${summary.code} |`,
        `| Links | ${summary.link} |`,
        `| Colors | ${summary.color} |`,
        `| Text | ${summary.text} |`,
        `| Total Characters | ${summary.totalChars} |`,
        '',
        '---',
        '',
        '## Clips',
        ''
      ];

      normalized.forEach((item) => {
        const pinLabel = item.pinned ? ' — Pinned' : '';
        lines.push(`### ${item.index}. [${item.type.toUpperCase()}]${pinLabel}`);
        lines.push('');
        lines.push(`- **Captured:** ${item.localDate || item.isoDate || 'Unknown'} (\`${item.charCount} chars\`)`);
        lines.push('');

        if (item.type === 'code') {
          const lang = inferCodeLanguage(item.text);
          const fence = item.text.includes('```') ? '````' : '```';
          lines.push(`${fence}${lang}`);
          lines.push(item.text);
          lines.push(fence);
        } else if (item.type === 'link' && isSafeUrl(item.text)) {
          lines.push(`[${item.text}](${item.text})`);
        } else if (item.type === 'color') {
          lines.push(`Color Value: \`${item.text}\``);
        } else {
          lines.push(item.text);
        }

        lines.push('');
        lines.push('---');
        lines.push('');
      });

      content = lines.join('\n');
      filename = `clipspectra-vault-${dateStamp}.md`;
      mimeType = 'text/markdown;charset=utf-8';
      break;
    }

    case 'csv': {
      const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
      const headers = [
        'Index',
        'ID',
        'Type',
        'Pinned',
        'Timestamp (ISO)',
        'Local Time',
        'Characters',
        'Content'
      ];
      const rows = [headers.map(csvEscape).join(',')];

      normalized.forEach((item) => {
        rows.push([
          item.index,
          item.id,
          item.type,
          item.pinned ? 'Yes' : 'No',
          item.isoDate || '',
          item.localDate,
          item.charCount,
          item.text
        ].map(csvEscape).join(','));
      });

      content = `\uFEFF${rows.join('\r\n')}`;
      filename = `clipspectra-vault-${dateStamp}.csv`;
      mimeType = 'text/csv;charset=utf-8';
      break;
    }

    case 'txt': {
      const header = [
        'CLIPSPECTRA VAULT EXPORT',
        `Exported At : ${exportedAt}`,
        `Total Clips : ${summary.total} (Pinned: ${summary.pinned}, Code: ${summary.code}, Links: ${summary.link}, Colors: ${summary.color}, Text: ${summary.text})`,
        `Total Chars : ${summary.totalChars}`,
        '========================================================================'
      ].join('\n');

      const blocks = normalized.map((item) => {
        return [
          `#${item.index} | TYPE: ${item.type.toUpperCase()}${item.pinned ? ' | PINNED' : ''} | ${item.charCount} chars`,
          `Date : ${item.localDate || item.isoDate || 'Unknown'}`,
          '------------------------------------------------------------------------',
          item.text
        ].join('\n');
      });

      content = `${header}\n\n${blocks.join('\n\n========================================================================\n\n')}\n`;
      filename = `clipspectra-vault-${dateStamp}.txt`;
      mimeType = 'text/plain;charset=utf-8';
      break;
    }

    case 'html': {
      content = buildStyledHtml(normalized, summary, exportedAt, false);
      filename = `clipspectra-vault-${dateStamp}.html`;
      mimeType = 'text/html;charset=utf-8';
      break;
    }

    case 'docs': {
      content = buildStyledHtml(normalized, summary, exportedAt, true);
      filename = `clipspectra-docs-${dateStamp}.html`;
      mimeType = 'text/html;charset=utf-8';
      break;
    }

    default:
      showToast('Unsupported export format');
      return;
  }

  triggerDownload(content, filename, mimeType);
  showToast(`Exported ${format.toUpperCase()}!`);
}

function getTypeStyle(type) {
  switch (type) {
    case 'code':
      return 'background:#e0f2fe;color:#0369a1;';
    case 'link':
      return 'background:#ede9fe;color:#6d28d9;';
    case 'color':
      return 'background:#dcfce7;color:#15803d;';
    default:
      return 'background:#f1f5f9;color:#475569;';
  }
}

function buildStyledHtml(items, summary, exportedAt, docsMode) {
  const cardsHtml = items.map((item) => {
    const escapedText = escapeHtml(item.text).replace(/\r?\n/g, '<br />');
    const pinBadge = item.pinned
      ? '<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:700;margin-left:6px;">PINNED</span>'
      : '';
    const typeBadge = `<span style="display:inline-block;padding:2px 8px;border-radius:999px;${getTypeStyle(item.type)}font-size:11px;font-weight:700;text-transform:uppercase;">${escapeHtml(item.type)}</span>`;

    let bodyHtml = '';
    if (item.type === 'code') {
      const preStyle = docsMode
        ? 'margin:0;padding:12px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;color:#0f172a;font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap;'
        : 'margin:0;padding:14px;border-radius:8px;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;line-height:1.55;overflow-x:auto;white-space:pre-wrap;';
      bodyHtml = `<pre style="${preStyle}"><code>${escapeHtml(item.text)}</code></pre>`;
    } else if (item.type === 'color') {
      bodyHtml = `
        <div style="display:flex;align-items:center;gap:10px;font-size:14px;color:#0f172a;font-family:Consolas,monospace;">
          <span style="display:inline-block;width:18px;height:18px;border-radius:4px;border:1px solid #cbd5e1;background:${escapeHtml(item.text.trim())};"></span>
          <span>${escapeHtml(item.text)}</span>
        </div>`;
    } else if (item.type === 'link' && isSafeUrl(item.text)) {
      bodyHtml = `<div style="font-size:14px;line-height:1.6;word-break:break-word;"><a href="${escapeHtml(item.text.trim())}" target="_blank" rel="noopener noreferrer" style="color:#4f46e5;">${escapeHtml(item.text)}</a></div>`;
    } else {
      bodyHtml = `<div style="font-size:14px;line-height:1.65;color:#0f172a;word-break:break-word;">${escapedText}</div>`;
    }

    return `
      <article style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px;margin-bottom:14px;page-break-inside:avoid;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid #f1f5f9;">
          <div>
            <strong style="color:#0f172a;margin-right:6px;">#${item.index}</strong>
            ${typeBadge}
            ${pinBadge}
          </div>
          <span style="font-size:12px;color:#64748b;">${escapeHtml(item.localDate || item.isoDate || '')} &bull; ${item.charCount} chars</span>
        </div>
        ${bodyHtml}
      </article>
    `;
  }).join('\n');

  if (docsMode) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>ClipSpectra Vault (Google Docs)</title>
</head>
<body style="font-family:Arial,Helvetica,sans-serif;max-width:820px;margin:28px auto;padding:16px;color:#111827;background:#ffffff;">
  <h1 style="margin:0 0 6px;font-size:24px;color:#111827;">ClipSpectra Vault Export</h1>
  <p style="margin:0 0 16px;font-size:13px;color:#4b5563;">Exported: ${escapeHtml(formatLocalTimestamp(Date.now()))} (${escapeHtml(exportedAt)})</p>
  <table style="width:100%;border-collapse:collapse;margin-bottom:22px;font-size:13px;">
    <tr>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Total</th>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Pinned</th>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Code</th>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Links</th>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Colors</th>
      <th style="text-align:left;padding:8px;border:1px solid #e5e7eb;background:#f9fafb;">Text</th>
    </tr>
    <tr>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.total}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.pinned}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.code}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.link}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.color}</td>
      <td style="padding:8px;border:1px solid #e5e7eb;">${summary.text}</td>
    </tr>
  </table>
  ${cardsHtml}
</body>
</html>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ClipSpectra Vault Export</title>
  <style>
    body {
      margin: 0;
      padding: 32px 16px;
      background: #f8fafc;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .container {
      max-width: 860px;
      margin: 0 auto;
    }
    .header {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 22px 24px;
      margin-bottom: 18px;
    }
    .header h1 {
      margin: 0 0 6px;
      font-size: 22px;
    }
    .meta {
      font-size: 13px;
      color: #64748b;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .summary-box {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px;
      text-align: center;
    }
    .summary-num {
      display: block;
      font-size: 18px;
      font-weight: 700;
      color: #0f172a;
    }
    .summary-lbl {
      display: block;
      font-size: 11px;
      text-transform: uppercase;
      color: #64748b;
      margin-top: 2px;
    }
    @media (max-width: 640px) {
      .summary-grid { grid-template-columns: repeat(3, 1fr); }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>ClipSpectra Vault Export</h1>
      <div class="meta">Exported: ${escapeHtml(formatLocalTimestamp(Date.now()))} &bull; ${escapeHtml(exportedAt)}</div>
    </div>
    <div class="summary-grid">
      <div class="summary-box"><span class="summary-num">${summary.total}</span><span class="summary-lbl">Total</span></div>
      <div class="summary-box"><span class="summary-num">${summary.pinned}</span><span class="summary-lbl">Pinned</span></div>
      <div class="summary-box"><span class="summary-num">${summary.code}</span><span class="summary-lbl">Code</span></div>
      <div class="summary-box"><span class="summary-num">${summary.link}</span><span class="summary-lbl">Links</span></div>
      <div class="summary-box"><span class="summary-num">${summary.color}</span><span class="summary-lbl">Colors</span></div>
      <div class="summary-box"><span class="summary-num">${summary.text}</span><span class="summary-lbl">Text</span></div>
    </div>
    ${cardsHtml}
  </div>
</body>
</html>`;
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let toastTimer;
function showToast(msg) {
  toastMsg.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2000);
}