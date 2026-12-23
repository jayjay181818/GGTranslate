# GGTranslate - Functionality Summary

## 1. Overview
GGTranslate is a Chrome Extension (Manifest V3) designed to automatically translate non-English Twitch chat messages into English in real-time. It focuses on efficiency, cost-safety, and seamless integration, utilizing a "Smart Filter" system to only translate relevant messages and a "Hybrid Engine" architecture to balance free and paid translation resources.

## 2. Core Features

### A. Smart Filtering (The "Brain")
To minimize API usage and visual clutter, the extension analyzes every chat message before attempting translation:
*   A single letter outside plain A–Z qualifies, including an accented letter. Emoji and symbols alone do not count.
*   The ignore list accepts logins and display names separated by commas or line breaks.
*   **Visibility Optimization**: Uses the Page Visibility API to pause when the Twitch tab is in the background. Waiting messages are cancelled, and the last 10 are translated when you return.
*   Matching messages share a pending request. The worker caches up to 500 answers in memory and clears them when engine settings change.

### B. Hybrid Translation Engine
The three priority slots can contain any engine or **None**. A fresh installation uses free Google first and Google Cloud second if configured. The third slot starts empty. Upgrades preserve the previous order.
1.  **Engine 1: GTX (Google Translate X)**
    *   Uses a specialized endpoint for free translations.
    *   **Limits**: Rate-limited to prevent IP bans (configurable RPM, Hourly and Daily Limits).
2.  **Engine 2: Google Cloud Official API (Fallback)**
    *   Uses the official paid Google Translate API.
    *   **Safety**: Daily and Monthly character limits, counted on each computer. The default of 495,000 a month stays within Google's free tier.
3.  **Engine 3: Local LLM (Optional)**
    *   Connects to a local OpenAI-compatible endpoint (e.g., LM Studio, Ollama).
    *   Requires a local server. The worker rejects remote addresses and redirects and pauses for one minute after connection failures.

### C. Modern Overlay UI
*   **Centralized Settings**: Replaces the standard extension popup with a large overlay injected directly into the Twitch page.
*   **Dark Mode**: Fully themed to match Twitch's native dark aesthetic.
*   **Visual Feedback**:
    *   Real-time usage bars for Daily/Monthly quotas.
    *   Color-coded status indicators for API limits.
*   **Customization**: Users can change the translation text color (Default: Hot Pink `#ff69b4`).

## 3. Technical Architecture

### Content Script (`content.js`)
*   **Observer**: Uses `MutationObserver` to watch the Twitch chat container for new nodes.
*   **Injector**: Appends translations directly into the message line as a `<span>` element.
*   **Bridge**: Communicates with the background script via Chrome Runtime messaging.
*   **UI Manager**: Injects the settings iframe when the extension icon is clicked.

### Background Service Worker (`background.js`)
*   The worker holds up to ten distinct waiting messages. Each tab can cancel its own copy. Switching off or changing engines also stops active work and prevents further fallback.
*   **Rate Limiter**: Enforces strict timing between requests (Debounce/RPM) to avoid HTTP 429 errors.
*   **Quota Accountant**: Counts free requests and Google Cloud characters before they are sent, and saves them to `chrome.storage.local`.
*   **Failover Logic**: If the Primary engine fails or hits a limit, it automatically attempts the next engine in the priority list.

### Storage & Persistence
*   Uses `chrome.storage.sync` for preferences and the ignored user list, shared across devices.
*   Uses `chrome.storage.local` for the API key and usage counts. These stay on one computer, and the content script can't read them.
