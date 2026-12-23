# GGTranslate

A powerful Chrome Extension that automatically translates foreign language Twitch chat messages into English. It features a smart filtering system, hybrid translation engines (Local LLM, Free Google, Official Google Cloud), and a seamless dark-mode UI.

## Features

- **Automatic Translation**: Detects messages with non-English letters (Korean, Japanese, Russian, accented text and so on) and translates them in real-time.
- **Smart Filtering**: Ignores plain A-Z messages, emojis, and specific users to save resources. Languages typed without accents, such as unaccented Spanish, are not detected.
- **Hybrid Engines**:
  - **GTX**: Free Google Translate endpoint (99 requests an hour by default).
  - **Official**: Google Cloud Translation API (Reliable, high-volume). Google charges above 500,000 characters a month.
  - **Local LLM**: Connect to local AI models (Ollama, LM Studio) for free, unlimited translation.
- **Safety Quotas**: Built-in "Accountant" to set daily/monthly character limits for the Official API.
- **Native UI**: Translations appear inline (default: Hot Pink) and match Twitch's dark theme.

## Installation

1.  **Download/Clone** this repository to your local machine.
2.  Open Chrome and navigate to `chrome://extensions`.
3.  Enable **Developer Mode** (toggle in the top-right corner).
4.  Click **Load unpacked**.
5.  Select the folder containing `manifest.json`.
6.  Pin the "GGTranslate" icon to your toolbar for easy access.

## Configuration

Click the extension icon while on a Twitch page to open the Settings Overlay.

### 1. General Settings
*   **Enable Translation**: Toggle the entire extension on/off.
*   **Translation Color**: Choose the text color for translated messages (Default: Hot Pink).
*   **Ignored Users**: Comma-separated list of usernames to skip (e.g., `Nightbot, StreamElements`).

### 2. Engine Priority
Engines are tried in order: by default free Google, then Google Cloud, then the local LLM. If one fails or reaches its limit, the next is tried. Choose **None** to stop using an engine.

### 3. Engine Setup
*   **GTX (Free)**: Works out of the box, using an unofficial Google address that could change or be blocked at any time.
    *   Limits: 99 requests an hour, 1,000 a day and 12 a minute by default. Raising them makes a temporary block by Google more likely.
    *   If Google blocks requests, this engine pauses for 15 minutes.
*   **Local LLM**:
    *   Set URL to your local endpoint (e.g., `http://127.0.0.1:1234/v1/chat/completions`).
    *   Set Model Name (e.g., `llama-3-8b`).
    *   The server must run on the same computer (`localhost` or `127.0.0.1`).
    *   **Ollama** refuses browser extensions by default. Start it with `OLLAMA_ORIGINS=chrome-extension://*`.
*   **Google Official**:
    *   Requires a Google Cloud API Key.
    *   **Daily/Monthly Limits**: Set character limits to control costs. The default is 495,000 a month; 0 turns the engine off.
    *   Usage is counted separately on each computer. For a hard stop, also set a daily quota in the Google Cloud console: 16,000 characters a day stays within the free tier.
    *   The API key is stored on this computer only and is not synced.

## Troubleshooting

*   **Settings window not opening?**
    *   Ensure you are on a Twitch page (`twitch.tv`).
    *   Refresh the page and try again.
    *   If you just updated the extension, go to `chrome://extensions` and click the reload (circular arrow) icon.
*   **Translations not appearing?**
    *   Check that the message has at least two letters outside plain A-Z.
    *   Check the "Ignored Users" list.
    *   Open Settings to see if your Hourly or Daily Limit has been reached.
    *   In busy chats, older waiting messages are skipped to keep up.

## Development

*   **Manifest V3**: Uses modern Chrome Extension architecture.
*   **Service Worker**: `background.js` handles API calls to avoid CORS issues.
*   **MutationObserver**: `content.js` efficiently watches the DOM for new messages.
*   **Shared code**: `shared.js` holds the default settings and usage helpers for the service worker and settings page.
*   **Tests**: Run `node --test "tests/*.test.js"` (Node.js 22 or later, nothing to install).

## License

[MIT](LICENSE)
