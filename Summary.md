# How GGTranslate 0.4.0 works

## Twitch and the queue

1. `content.js` watches visible Twitch chat, replay and 7TV containers. It extracts text fragments, checks the channel and author, and issues a ticket for the current row contents. Per-row cancellation releases only the matching document and row. Late translations cannot overwrite a different message in a reused row. Failed rows can retry after a settings change. The notice groups failures so a countdown produces only one notification.
2. `languages.js` handles channel lists, exact dictionary matches, language codes, common greetings, distinctive scripts and confidence checks. Browser detection stays on the device. Uncertain plain Latin lines are normally skipped when translating to English.
3. `background.js` loads settings, migrates older versions and enforces device-level decisions. Only the standalone extension settings page can request engine status or a fixed test. The toolbar popup in quick.html asks the Twitch content script for the current channel. It updates just the relevant synced rule or source hint and can open the options tab.
4. `queue.js` checks the dictionary and in-memory cache, merges duplicate waiters and serialises dispatch. Paid providers get arrays when possible. Each item tracks its own next engine. The waiting queue is separate from the batch already being processed. An optional device-only backup may take messages while Free Google is between requests.
5. `limits.js` checks configuration, access, cooldowns and available budget. It reserves usage before sending, rebooks across calendar boundaries, and removes any line cancelled before dispatch. After dispatch, cancelling one waiter leaves other items and their charges intact.
6. `providers.js` owns the network adapters. Each one builds its own headers and payload. No engine handles an unknown provider by default. Redirects are rejected. A missing or malformed batch cannot associate translations with the wrong rows.
7. `browser-engine.js` sends on-device work to `models.html` and `models.js` in the extension origin. A prepared pair must still be available before a session can be created. The document caches at most three sessions, releases them after two idle minutes and closes itself. This also supports browser versions that only expose Translator in a document.
8. `popup.html`, `settings.css`, `form.js` and `popup.js` implement the standalone settings page. `shared.js` defines synced defaults and usage periods. `tools/deepl-helper.cjs` is a separate, optional process. No browser script runs it automatically.

## Verification

The extension has no runtime dependencies. The test project uses Node.js 22 or later. From the source checkout, run the offline tests with:

```sh
node --test "tests/*.test.js"
```

Browser checks use Playwright Core, installed separately from the extension. On Windows, set `HELIUM_PATH` and `CHROME_PATH` if your executables are outside their usual locations. Point `NODE_PATH` at a directory containing `playwright-core` if it is installed outside Node's module search path.

```sh
node tests/browser-smoke.cjs helium chrome
node tests/browser-upgrades.cjs helium chrome
```

These scripts run the extension in disposable profiles. They use fake chat and a local simulated provider. The upgrade check also needs the v0.1.0, v0.2.0, v0.2.1, v0.3.0 and v0.3.1 Git tags. Optional environment variables:

- `GGT_EXTENSION` selects an extracted package instead of the source tree.
- `GGT_LONG_TEST=1` includes a 40-second simulated local model response.
- `GGT_RELAY_TEST=1` exercises the helper on port 17863 with a simulated DeepL response. Stop any existing helper first or omit this option.

Screenshots go to `output/playwright/`, which is ignored by Git. The checks do not install GGTranslate into personal profiles. For a live test use **Usage & tests** and select only a service you intend to contact. Tests use normal limits.
