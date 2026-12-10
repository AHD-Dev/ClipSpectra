# Third-Party Notices and Platform APIs

This document covers external dependencies and browser platform APIs used by **ClipSpectra**.

## 1. Zero External Dependencies

ClipSpectra bundles no third-party runtime libraries:

- No npm packages or `node_modules`
- No external CDNs, analytics scripts, or remote API calls
- 100% offline vanilla JavaScript, HTML, and CSS

## 2. Browser & Extension APIs Used

- **`chrome.storage.local` & `chrome.storage.onChanged`:** Store and synchronize `clipSpectraHistory` and `clipSpectraSettings` locally on the device.
- **`localStorage` (`clipSpectraTheme`):** Cache the selected theme mode (`system`, `light`, `dark`) for flicker-free initial paint in `src/theme-init.js`.
- **`chrome.scripting`:** Inject `content.js` and the `MAIN`-world `navigator.clipboard.writeText` capture hook into open HTTP/HTTPS tabs and frames.
- **`chrome.contextMenus`:** Register and handle the **Save to ClipSpectra Vault** selection menu item.
- **`chrome.runtime`:** Handle message passing (`CLIP_CAPTURED`, `SAVE_DIRECT_CLIP`, `GET_VAULT`, `PIN_CLIP`, `DELETE_CLIP`, `CLEAR_UNPINNED`, `NUKE_VAULT`), lifecycle events, and manifest inspection.
- **`chrome.tabs`:** Open Settings/Export pages and saved `link` clips in new tabs, and query tabs during script injection.
- **`navigator.clipboard` (`writeText`):** Copy clips or transformed output to the OS clipboard and capture page-initiated `writeText` calls.
- **`URL.createObjectURL` / `URL.revokeObjectURL`:** Trigger local file downloads from `export.js`.

## 3. License

Copyright 2026 **Maseer Ahamed (AHD-Dev)**. Licensed under the **Apache License, Version 2.0**.
