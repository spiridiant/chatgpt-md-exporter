# ChatGPT Markdown Exporter

One-click exporter for ChatGPT conversations (`/c/...`, including GPTs and Project chats `/g/.../c/...`) and public share links (`/share/...`) to clean Markdown.

Instead of scraping ChatGPT's changing DOM, it fetches the active conversation branch directly from ChatGPT's backend JSON endpoints (`/backend-api/conversation/...` and `/backend-api/share/...`) in your existing browser session, so long conversations, code blocks, and attachment metadata export reliably.

Available in two minimal, zero-dependency formats:

- **Userscript** (`userscript/chatgpt-md-exporter.user.js`) — works with Tampermonkey or Violentmonkey across Chrome, Edge, Brave, Vivaldi, Firefox, and Safari.
- **Chromium Extension** (`extension/`) — Manifest V3 browser extension for Chrome, Edge, Brave, and Vivaldi.

## Features

- Exports the active conversation branch in chronological order (via `linear_conversation` or walking `mapping` from `current_node`).
- Supports standard chats, Custom GPT chats, Project chats, and logged-out public `/share/` links.
- Includes local-time `Created` / `Updated` conversation metadata and per-message timestamps (toggleable in the userscript menu).
- Strips ChatGPT internal citation sentinel characters (`\uE200`–`\uE2FF`) and preserves attachment metadata lines.
- Excludes hidden/tool/commentary status turns by default (with an optional toggle in the userscript menu to include commentary messages).
- Sanitizes conversation titles into safe cross-platform `.md` filenames.
- Runs 100% locally in your browser — no external servers, no API keys, no telemetry.

## Option 1: Install the Userscript (Tampermonkey / Violentmonkey)

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. **[Click here to install `chatgpt-md-exporter.user.js`](https://raw.githubusercontent.com/spiridiant/chatgpt-md-exporter/main/userscript/chatgpt-md-exporter.user.js)** (Tampermonkey/Violentmonkey will prompt to install automatically — or install via Greasy Fork).
3. Open any ChatGPT chat (`/c/...`) or share link (`/share/...`).
4. Click the floating **Export MD** button in the bottom-right corner, or open the Tampermonkey/Violentmonkey toolbar menu and click **Export Conversation to Markdown**.

### Userscript Menu Options

From your userscript manager's toolbar menu on `chatgpt.com`:

- **Export Conversation to Markdown** — triggers an immediate `.md` download.
- **Floating Export Button: ON / OFF** — toggles the bottom-right floating button.
- **Include Timestamps: ON / OFF** — toggles `Created` / `Updated` header metadata and per-message local timestamps (on by default).
- **Include Commentary Messages: OFF / ON** — toggles whether assistant `commentary` status updates (e.g., *"I'll check those files..."*) are included in the Markdown output.

## Option 2: Install the Browser Extension (Chrome / Edge / Brave / Vivaldi)

1. Clone or download this repository.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, `vivaldi://extensions`).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension/` folder inside this repository.
5. Pin **ChatGPT Markdown Exporter** to your toolbar.
6. Open any ChatGPT chat (`/c/...`) or share page (`/share/...`) and click the toolbar icon.

### Extension Permissions

- `activeTab` + `scripting` + `downloads`: only executes on the active tab when you click the toolbar icon, and saves the generated `.md` directly through your browser's download manager.

## Output Format

```markdown
# Conversation Title

- **URL:** https://chatgpt.com/c/...
- **Created:** 2026-11-28 03:40:00
- **Updated:** 2026-11-28 03:45:12
- **Exported:** 2026-11-28 03:50:00

---

## 001 — User
*2026-11-28 03:40:05*

Your prompt here.

---

## 002 — Assistant
*2026-11-28 03:40:19*

ChatGPT's response here.
```

## Project Structure

```text
chatgpt-md-exporter/
├── extension/                       # Manifest V3 Chromium extension
│   ├── manifest.json
│   ├── background.js
│   ├── exporter.js
│   └── icons/
├── userscript/
│   └── chatgpt-md-exporter.user.js  # Standalone Tampermonkey / Greasy Fork userscript
├── LICENSE
└── README.md
```

## License

[MIT](LICENSE)
