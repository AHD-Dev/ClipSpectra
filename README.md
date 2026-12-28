<p align="center">
  <img src="assets/logo/logo.png" width="96" height="96" alt="ClipSpectra Logo" />
</p>

<h1 align="center">ClipSpectra</h1>

<p align="center">
  Local, offline-first <strong>browser extension</strong> and clipboard vault for Chromium browsers (Edge, Chrome, Brave, Opera, Vivaldi) with instant copy capture, score-based content intelligence, live text transforms, persistent themes, and 6 structured export formats.
</p>


<p align="center">
  <img src="https://img.shields.io/badge/version-1.0.0-blue" alt="Version 1.0.0" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-green" alt="License: Apache 2.0" /></a>
  <img src="https://img.shields.io/badge/manifest-v3-orange" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/offline-100%25-brightgreen" alt="100% Offline" />
</p>

---

## 📸 Preview

<table>
  <tr>
    <td align="center"><b>Light Theme</b></td>
    <td align="center"><b>Dark Theme</b></td>
  </tr>
  <tr>
    <td><img src="assets/preview/preview-light.png" alt="ClipSpectra Light Theme Preview" width="100%" /></td>
    <td><img src="assets/preview/preview-dark.png" alt="ClipSpectra Dark Theme Preview" width="100%" /></td>
  </tr>
  <tr>
    <td align="center"><b>Settings Dashboard</b></td>
    <td align="center"><b>Export Vault</b></td>
  </tr>
  <tr>
    <td><img src="assets/preview/preview-settings.png" alt="ClipSpectra Settings Dashboard Preview" width="100%" /></td>
    <td><img src="assets/preview/preview-export.png" alt="ClipSpectra Export Vault Preview" width="100%" /></td>
  </tr>
</table>

---

## ✨ Features

### 📋 Capture & Storage
- ⚡ **Instant Multi-Event Capture:** `src/content.js` listens on `window` (`copy` and `cut` in capture + bubble phases, `Ctrl/Cmd+C`, `Ctrl/Cmd+X`, `Ctrl/Cmd+Insert`, plus a `MAIN`-world `navigator.clipboard.writeText` bridge) across standard selections, `<input>` / `<textarea>`, `contentEditable`, and open Shadow DOM elements (`100ms` dedup, `100,000`-char cap, automatic retry on `sendMessage`, and self-cleanup on extension reload).
- 🧩 **Automatic Open-Tab Injection:** On install, startup, and page updates, `src/background.js` injects capture hooks across open HTTP/HTTPS tabs and frames via `chrome.scripting`.
- 🖱️ **Context Menu Save:** Registers **Save to ClipSpectra Vault** (`contexts: ["selection"]`).
- 🔒 **Browser-Isolated Unlimited Local Vault:** Stores clips locally in `chrome.storage.local` under `clipSpectraHistory` using the `unlimitedStorage` permission (including pre-computed `type`, `url`, and `pageTitle` metadata) with serialized write queuing (`writeQueue`) and line-ending normalization (`\r\n` -> `\n`). No OS clipboard polling is performed—keeping Edge and Chrome vaults strictly isolated. Re-copying an existing clip updates and moves it to the top of its pinned/unpinned section while preserving `pinned` state.

### 🧠 Classification, Search & Transforms
- 🎯 **Smart Content Intelligence:** `detectType()` in `src/transformers.js` classifies clips at capture time as `link` (`http`, `https`, `ftp`, `mailto`, `www.`), `color` (`HEX`, comma/space `RGB/RGBA` & `HSL/HSLA`, `oklch`, `oklab`, `lch`, `lab`, `hwb`, `color()` with color swatch preview), `code`, or `text`.
- 🔎 **Icon Filter Bar, Live Timestamps & Card Actions:** Filter by `All`, `Pinned`, `Code`, `Links`, or `Colors` (with crisp inline SVG icons), search text in real time with `shown / total clips` counter, view live-updating relative + formatted timestamps (with full date/time tooltip), pin/unpin, copy, delete, or open `link` clips in a new tab.
- 🪄 **7 Live-Preview Text Transforms:** `Clean Text` (strips HTML/scripts/styles/invisible chars and decodes entities), `UPPERCASE`, `lowercase`, `Title Case`, `camelCase`, `slug-case`, and `Format JSON` (with strict validation, double-encoded JSON unwrapping, and hover live preview before copying).

### ⚙️ Settings, Themes & Export
- 🌓 **Persistent Theme System:** Defaults to **`System`** (`clipSpectraSettings.theme`), mirrors to `localStorage` (`clipSpectraTheme`) via `src/theme-init.js` for flicker-free initial render, follows OS dark/light changes live when set to `System`, and syncs across Popup, Settings, and Export pages.
- 📊 **Settings Dashboard:** Displays total clips, storage size in bytes/KB, pinned count, and total characters; supports clearing unpinned clips or wiping all clips with a two-step in-page confirmation modal.
- 📦 **6 Clean Export Formats:** Download `JSON` (structured schema + summary), `Markdown` (metrics table + language-hinted code fences), `HTML` (self-contained responsive report with summary cards & color swatches), `CSV` (RFC 4180 UTF-8 with BOM), `Plain Text` (structured blocks), or `Google Docs` (rich inline-styled HTML). Stored `url` and `pageTitle` fields are omitted from exported files.

---

## 🔧 How It Works

### Copy Capture Flow

```text
User copy / cut / shortcut / site Copy button (any tab or frame)
  -> content.js extracts normalized selection (100ms dedup, retries if SW waking)
  -> chrome.runtime.sendMessage({ action: "CLIP_CAPTURED" })
  -> background.js detects type, serializes via writeQueue into chrome.storage.local
  -> popup.js reads clipSpectraHistory directly & batches 20 cards per scroll chunk
```

### Score-Based Code Detection (`src/transformers.js`)

Validated URLs (`link`), CSS colors (`color`), and common code filenames (`code`) match first. Remaining text is scored:

| Signal | Points |
| :--- | :--- |
| Strict JSON (`{...}` / `[...]`) or fenced Markdown code block | Immediate `code` |
| HTML / XML / JSX tags & `<!doctype html` | `+2` to `+4` |
| JS / TS keywords, arrow functions, strict operators, assignments | `+2` to `+3` |
| CSS rules, declarations, custom properties, `@media` / `@keyframes` | `+2` to `+4` |
| Python / Go / Rust / C / Java / SQL patterns | `+4` |
| CLI / Shell commands (`npm`, `git`, `docker`, `curl`, etc.) | `+3` |
| Balanced brackets, indentation, `;` / `{` line endings | `+1` to `+2` |
| Natural-language prose guard (`>= 4` words, avg length `< 8`, no strong syntax) | `-4` |

Text with score `>= 3` is classified as `code`; otherwise `text`.

### 🎨 Theme Variables (`src/popup.css`)

```css
:root {
  --bg-space: #08090f;
  --neon-cyan: #00d2ff;
  --neon-violet: #8b5cf6;
}

[data-theme="light"] {
  --bg-space: #f1f5f9;
  --neon-cyan: #6d4aff;
  --neon-violet: #6d4aff;
}
```

---

## 📥 Installation (Developer Mode)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/AHD-Dev/ClipSpectra.git
   ```
2. Open `chrome://extensions`, `edge://extensions`, `brave://extensions`, `opera://extensions`, or `vivaldi://extensions`.
3. Enable **Developer Mode**.
4. Click **Load unpacked** and select the folder containing `manifest.json`.

---

## ⚠️ Known Limitations

- **Sensitive input & retention:** ClipSpectra does not poll the OS clipboard (copies inside standalone desktop password managers are not captured unless copied/pasted on a webpage). However, there is no explicit `input[type="password"]` check, no sensitive-site exclusion list, no automatic clip expiry (TTL), and no total vault byte cap/auto-pruning (relies on `unlimitedStorage` and a 100,000-character per-clip cap).
- **Page capture bridge:** The `MAIN`-world `navigator.clipboard.writeText` hook (`window.__clipSpectraMainHooked`) and `window.postMessage` bridge can be detected or spoofed by scripts on visited pages.
- **CSV formula injection:** HTML and Google Docs HTML exports escape all snippets via `escapeHtml()` and validate URL protocols, while CSV export uses RFC 4180 quote-escaping without prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters.

---

## 🛠️ Debugging

- **Popup:** Right-click the extension icon and select **Inspect popup**.
- **Background worker:** Open `chrome://extensions` or `edge://extensions` and click **Service worker** under ClipSpectra.
- **Content script:** Right-click any page, select **Inspect**, and check **Console**.

---

## 📂 Project Structure

```text
ClipSpectra/
├── assets/
│   ├── icons/
│   │   ├── icon-16.png
│   │   ├── icon-32.png
│   │   ├── icon-48.png
│   │   └── icon-128.png
│   ├── logo/
│   │   └── logo.png
│   └── preview/
│       ├── preview-dark.png
│       ├── preview-export.png
│       ├── preview-light.png
│       └── preview-settings.png
├── src/
│   ├── background.js       # Tab script injection, MAIN clipboard hook, writeQueue, storage
│   ├── content.js          # Window capture/bubble copy/cut/keydown/Shadow DOM listener
│   ├── popup.html          # Popup UI markup & SVG filter icons
│   ├── popup.css           # Popup dark/light styles & scrollbars
│   ├── popup.js            # Direct vault read, live timestamps, 20-card batching, filters, transforms
│   ├── theme-init.js       # Flicker-free initial theme boot script
│   ├── transformers.js     # detectType() classifier & 7 accurate text transforms
│   ├── settings.html       # Settings page markup
│   ├── settings.css        # Settings page styles
│   ├── settings.js         # Persistent System/Light/Dark theme, stats, clear & wipe
│   ├── export.html         # Export page markup
│   ├── export.css          # Export page styles
│   └── export.js           # Clean JSON, MD, HTML, CSV, TXT, Google Docs exports
├── manifest.json           # MV3 manifest (storage, unlimitedStorage, contextMenus, clipboardWrite, tabs, scripting)
├── LICENSE
├── CONTRIBUTING.md
├── THIRDPARTY.md
└── README.md
```

---

## 📌 Project Status & Community Maintenance

Released as **feature-complete (`v1.0.0`)** under the **Apache License 2.0**.

- The original author does not actively maintain this repository or respond to issues or pull requests.
- Community forks are welcome under the terms in [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Acknowledgments

- Inline Lucide-style SVG icons (no external icon library bundled).

## Development Disclosure

Architected and built by **Maseer Ahamed (AHD-Dev)** using AI-assisted development workflows.

## 📄 License

Apache License, Version 2.0. See [LICENSE](LICENSE).
