# Default Model Switcher for Gemini & Google AI

English | [简体中文](README.zh-CN.md)

A zero-dependency native Chrome / Edge **Manifest V3** extension that silently switches **Gemini Web** and **Google Search AI Mode** to your preferred default model and thinking level.

## Features

- **Gemini Web (`gemini.google.com`)**
  - Silently applies your configured default model and thinking level (default: `Neon` + `Medium`) to **newly started chats** (`/app`, `/gem/<id>`, and "New chat").
  - **Preserves existing conversations**: opening historical chats never alters their original model or thinking level; skips unsupported `/agent` pages; silently completes model-only switching in modes without a thinking level (such as Tasks).
  - **Automatic busy-fallback recovery**: if Google automatically downgrades your model due to high traffic, the extension silently switches back to your conversation's previous model and thinking level—while always respecting manual model changes made by you.
- **Google Search AI Mode (`www.google.com`)**
  - Works across explicit AI Mode pages (`udm=50` / `/aimode`), the Google homepage search box, and the dynamically shown `+` menu on the Search "All" results tab, silently selecting your target model (default: `Neon`).
- **Stealth Switching, Bilingual UI & Minimal Permissions**
  - Temporarily hides popup menus and disables transition animations during automated switching to avoid visual flicker.
  - Supports **English** and **Simplified Chinese** (`_locales/en` & `_locales/zh_CN`), auto-following your browser language with a one-click `EN / 中文` toggle in the popup.
  - Popup includes per-site switches, free-text model input (ready for future models), clickable recently scanned model chips, Gemini thinking level selector, and collapsible activity logs with one-click JSON copy.
  - Requests only the minimal `storage` permission with zero external network requests. See [Privacy Policy](docs/PRIVACY.md).

## Repository Layout

```text
├── extension/                 # Clean extension runtime directory (load unpacked or zip directly)
│   ├── _locales/              # Chrome i18n messages (en, zh_CN)
│   ├── adapters/              # Site-specific DOM adapters (gemini.js, google-ai-mode.js)
│   ├── icons/                 # 16 / 48 / 128 PNG icons
│   ├── popup/                 # Settings popup UI
│   ├── shared/                # i18n, config, DOM utilities & centered shadow-DOM toast
│   ├── content.js             # SPA route watcher, serial scheduler & busy-fallback guard
│   └── manifest.json          # Manifest V3 manifest
├── tests/                     # Zero-dependency Node.js built-in unit tests
├── scripts/                   # Zero-dependency POSIX-path .zip packager
├── docs/                      # Privacy policy & store listing templates
├── LICENSE
├── README.md
└── README.zh-CN.md
```

## Installation (Unpacked)

1. Clone this repository or download & extract the release `.zip` from Releases.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the **`extension/`** directory (or the extracted release directory).
4. Pin the extension from the toolbar puzzle icon to configure your target model, thinking level, or language.

## Development, Testing & Packaging

Requires Node.js 24+ (no `npm install` needed):

```bash
# Run all unit tests
node --test tests/extension.test.js

# Build a clean store-ready .zip package in dist/
node scripts/package.js
```

Output archive: `dist/gemini-default-model-v<version>.zip`.

## License

[MIT](LICENSE)
