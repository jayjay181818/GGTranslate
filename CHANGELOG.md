# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-23

### Upgrading
- After replacing the files, click the reload icon for GGTranslate on `chrome://extensions`, then refresh any open Twitch tabs. Restarting Chrome alone can leave the old version running.
- Your Google Cloud API key moves from synced storage to this computer only. If you use GGTranslate on several computers, enter the key again on the others.
- A monthly Google Cloud limit of 500,000 (the old default) becomes 495,000.

### Added
- Hourly limit for free Google Translate in settings, with a usage bar. The limit of 99 an hour existed before but wasn't shown.
- "None" option in the engine order, to stop using an engine.
- Recent translations are remembered, so repeated messages don't use up your limits.
- The last 10 messages are translated when you join a chat, return to a hidden tab or switch the extension back on.
- Warning when the monthly Google Cloud limit is above the free 500,000 characters.
- Extension icon, MIT licence file and automated tests.

### Changed
- In busy chats only the 10 newest waiting messages are kept, and none waits longer than a minute. Before, translations could arrive several minutes late.
- The default monthly Google Cloud limit is 495,000 characters, which leaves a safety margin below the free 500,000.
- Usage is counted separately on each computer.
- Error messages name the engine and the real cause. Before, you saw the last engine's error, such as "Failed to fetch".
- Local LLM answers are limited to 1,024 tokens and 60 seconds.

### Fixed
- English messages containing an emoji, curly quotes or invisible characters are no longer translated.
- Translation keeps working after Twitch replaces the chat panel, such as when you change channel.
- The hourly limit is no longer forgotten when Chrome puts the extension to sleep.
- Google Cloud usage could be undercounted in fast chats, which let it pass your limits. Characters are now counted before they are sent.
- Entering 0 as a limit now turns the engine off instead of restoring the default.
- When Google blocks requests, the free engine pauses for 15 minutes instead of continuing to send. Refused requests now count toward your limits.
- Switching the extension off, hiding the tab or closing it now stops messages that are still waiting.
- "Settings saved" is only shown when the settings were saved.
- Ignored users are matched by login name as well as display name.
- Clearing the local server address now stays cleared.
- Text such as `&lt;` in Google Cloud translations is no longer altered.

### Security
- The Google Cloud API key is no longer readable from the Twitch page's content script, and is sent in a header instead of the web address.
- Raw server errors are no longer shown in chat.
- Other scripts on the page can no longer close the settings window.

## [0.1.0] - 2025-12-15

### Added
- **Smart Filtering System**:
  - Linguistic filter to ignore purely ASCII/English messages.
  - Page Visibility API integration to pause processing when the tab is hidden.
  - Configurable "Ignored Users" list to block bots or specific users.
- **Hybrid Translation Architecture**:
  - **Engine 1 (GTX)**: Free Google Translate endpoint with configurable rate limiting (RPM).
  - **Engine 2 (Google Official)**: Google Cloud Translation API with "Zero-Bill" safety quotas (Daily/Monthly limits).
  - **Engine 3 (Local LLM)**: Support for local OpenAI-compatible endpoints (e.g., Ollama, LM Studio).
- **Modern UI/UX**:
  - Dark mode settings overlay (16:9 aspect ratio) injected directly into the page.
  - Real-time usage statistics and visual progress bars.
  - Custom translation text color (Default: Hot Pink `#ff69b4`).
- **Security**:
  - Manifest V3 compliance, using Chrome's default Content Security Policy.
  - `storage.sync` persistence for all user settings.

### Changed
- Project renamed from "Twitch Smart Translator" to **GGTranslate**.
- Refactored settings menu from extension popup to a central web-accessible overlay.
