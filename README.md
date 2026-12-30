# acsai-downloader

A dedicated Manifest V3 browser extension that scans [https://circus.francescodb.me](https://circus.francescodb.me) — the student portal for the **Sapienza University** course **ACSAI (Applied Computer Science and Artificial Intelligence – 33502)** — to find downloadable attachments and save them as a single ZIP archive.

## Requirements

- Node.js 20+
- npm 9+

## Install, build, and test

```bash
npm ci
npm run build
npm run lint
npm test
```

This produces a `dist/` folder with the MV3 extension bundle.

## Load the extension

### Chrome / Edge (Chromium-based)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.

### Firefox (temporary add-on)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Select `dist/manifest.json`.

## Permissions rationale

- `https://circus.francescodb.me/*`: limits content script injection and host access strictly to the ACSAI portal.
- `activeTab` and `scripting`: lets the popup scan and inject the attachment finder into already-open portal tabs after installation or reload.
- `downloads`: saves the generated ZIP archive via the browser's download dialog.

## Features

- Preserves exact styled-components selectors with structural fallbacks if the portal markup changes.
- Click, keyboard, or drag-select multiple attachments.
- Deduplicates and sanitizes ZIP filenames and reports partial or failed downloads accurately.
- Respects system light/dark mode with an optional manual override.

## Security & privacy

- No analytics, telemetry, or remote backend.
- Content script runs only on `https://circus.francescodb.me/*` and exposes no web-accessible extension resources.

## License

This project is licensed under the MIT License. See [LICENSE](./LICENSE) for details.
