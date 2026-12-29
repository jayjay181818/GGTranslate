# How GGTranslate works

## Twitch and the queue

1. `content.js` watches visible Twitch chat, replay and 7TV containers. It extracts text fragments, checks the channel and author, and issues a ticket for the current row contents. Per-row cancellation releases only the matching document and row. Late translations cannot overwrite a different message in a reused row. Failed rows can retry after a settings change. The notice groups failures so a countdown produces only one notification. A script left over from an earlier version shows a request to refresh the tab. `corrections.js` opens a small editor when a translation is clicked and saves the answer in the synced dictionary. A dictionary change only updates the rows it matches. `dress` applies the display options to a finished translation, so changing how it looks never sends chat again. `compose.js` handles **Translate what I type**. It reads Twitch’s Slate chat box after a pause, asks the worker for a translation and shows it above the box. Tab or a click pastes it in, because changing the page directly would leave Twitch with the old text. Nothing in it can send a message. `picker.js` and `flags.js` draw the language list and flags for Twitch, the toolbar and settings.
2. `languages.js` handles channel lists, exact dictionary matches, language codes, common greetings, distinctive scripts and confidence checks. Browser detection stays on the device. Faces are removed before checking scripts. A list of common English words recognises English chat, because Chromium's detector rarely does. Other uncertain lines go to an engine without a source language.
3. `background.js` loads settings, migrates older versions and enforces device-level decisions. A save that wakes the worker is compared with its previous values, so it can still lift a stored pause. It also maintains the toolbar badge and status. Only the standalone extension settings page can request engine status or a fixed test. The toolbar menu in `quick.html` asks the Twitch content script for the current channel. It saves each setting on its own and can open the options tab. The worker also counts translated, reused and failed messages for the day, without any text. `updateGoodbye` tells the browser which page to open after GGTranslate is removed. It clears that page unless someone agreed to online translation and Local only is off.
4. `queue.js` checks the dictionary and in-memory cache, merges duplicate waiters and dispatches runs. Free Google, Google Cloud, Azure and DeepL get batches. One main lane handles every engine with a budget. A local busy chat backup or a manual test of an on-device engine runs beside it. Lines waiting for a Free Google slot stay in the queue and share the next request. Languages reported by a provider can hide a translation the reader does not need. Each item tracks its own next engine. A draft from the chat box has its own target language, goes ahead of chat and skips the dictionary. One request only holds one target language. The waiting queue is separate from the batch already being processed. An optional device-only backup may take messages while Free Google is between requests.
5. `limits.js` checks configuration, access, cooldowns and available budget. It spreads Free Google requests over the hour after a burst of 20. It reserves usage before sending, rebooks across calendar boundaries, and removes any line cancelled before dispatch. After dispatch, cancelling one waiter leaves other items and their charges intact.
6. `providers.js` owns the network adapters. Each one builds its own headers and payload. No engine handles an unknown provider by default. Redirects are rejected. A missing or malformed batch cannot associate translations with the wrong rows. Local models report no language, so an answer that shares most of its words with the original counts as already readable. `games.js` turns the stream's category into one sentence for the local prompt, with hints for words that were wrong without them.
7. `browser-engine.js` sends on-device work to `models.html` and `models.js` in the extension origin. A prepared pair must still be available before a session can be created. The document caches at most three sessions, releases them after two idle minutes and closes itself. This also supports browser versions that only expose Translator in a document. On a new installation the worker asks it whether the browser can translate, then puts the on-device engine first on that device only and opens settings. An engine order that is already synced wins. `onlineAllowed` in local storage holds the answer about online translation. `limits.js` skips every online engine unless it is exactly `true`. Settings keep the list of prepared languages in local storage, so the worker can skip this engine for any other language.
8. `offline-packs.js` lists the offline models with fixed addresses, sizes and checksums, and downloads them from the settings page into Cache Storage. `offline-worker.js` runs the engine from `offline/` in a worker owned by `models.js`. It keeps one language loaded, because each needs over 500 MB of working memory. `offline-slang.js` handles laughter, abbreviations and common phrases before the engine sees a line. A stuck engine is ended after 14 seconds and replaced. The list of ready packs in local storage lets the background worker choose a route without opening the document.
9. `popup.html`, `settings.css`, `form.js` and `popup.js` implement the standalone settings page. `shared.js` defines synced defaults and usage periods. `tools/deepl-helper.cjs` is a separate, optional process. No browser script runs it automatically.

## Verification

The offline engine in `offline/` is the only bundled third-party code. Its files are unmodified. The test project uses Node.js 22 or later. From the source checkout, run the offline tests with:

```sh
node --test "tests/*.test.js"
```

Browser checks use Playwright Core, installed separately from the extension. On Windows, set `HELIUM_PATH` and `CHROME_PATH` if your executables are outside their usual locations. Point `NODE_PATH` at a directory containing `playwright-core` if it is installed outside Node's module search path.

```sh
node tests/browser-smoke.cjs helium chrome
node tests/browser-upgrades.cjs helium chrome
node tests/browser-site.cjs
```

These scripts run the extension in disposable profiles. They use fake chat and a local simulated provider. The upgrade check also needs the Git tags from v0.1.0 to v0.12.0. Optional environment variables:

- `GGT_EXTENSION` selects an extracted package instead of the source tree.
- `GGT_PREVIOUS_EXTENSION` adds an unpacked build such as 0.10.0 to the upgrade checks. For 0.10.0 the test seeds all 33 sets of cache keys and checks that the original Norwegian selection still means Bokmål.
- `GGT_TEST_OUTPUT` changes the directory for temporary upgrade copies and Playwright screenshots.
- `TAGS` limits the upgrade check to a comma-separated list, such as `v0.5.0`.
- `GGT_SLOW=6` waits six times as long before giving up, for a busy computer.
- `GGT_LONG_TEST=1` includes a 40-second simulated local model response.
- `GGT_RELAY_TEST=1` exercises the helper on port 17863 with a simulated DeepL response. Stop any existing helper first or omit this option.

### Checking real offline packs

The catalogue in `offline-packs.js` pins the model, lexical shortlist and shared vocabulary for each download. Match a model in [Mozilla’s registry](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json) to the [Firefox model records](https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records) by the unpacked model hash. Use the same language, version and architecture for all three files. Verify each unpacked size and SHA-256 against the record. The compressed size is for download progress. Chinese, Japanese and Korean use the single-vocabulary, memory-optimised models.

The 42 packs cover 44 languages. The Norwegian code `no` still uses Mozilla’s `nb` model. Azerbaijani (`az`) and Norwegian Nynorsk (`nn`) use Nightly models marked Beta. All other packs use released models. The three Firefox records for Bosnian (`bs`), Croatian (`hr`) and Serbian (`sr`) have matching hashes for each file. The corresponding registry entry is `hbs-en`. Settings store one `hbs` entry, and `offlinePackFor` maps all three codes to that model after filtering. A shared phrase with no more specific hint can use `hbs` directly.

To exercise real translations, put the original `.gz` files from the pinned addresses in a separate directory, keeping their filenames. Set `GGT_PACK_DIR` to that directory and run `node tests/browser-packs.cjs helium chrome`. The 126 files total about 936 MB. The test simulates permission approval and serves these files in disposable profiles. The extension verifies each download, reloads the list, translates a mixed batch with the bundled worker and removes the shared pack. Neither the normal tests nor this test download any models.

`node tests/store-images.cjs` redraws the pictures in `docs/images/` from the real extension, with invented chat.

## Website

`node scripts/build-site.mjs` builds the website into `site-dist/`, which is ignored by Git. The home page is `site/home.html`, with its scripts, styles and fonts in `site/home/`. Its chat, its list of languages and the people in the game are written in the page itself, so it can be read without scripts. The build adds the extension’s own `flags.js`, and quotes the lines about online translation from `limits.js`. [`site/home/NOTICE.txt`](../site/home/NOTICE.txt) covers the two fonts and Matter.js, which only the website uses. `site/feedback.html` and `site/goodbye.html`, the page that opens after removal, share their links to GitHub and the Google Form through `<!-- send: topic | issue form -->` comments. A topic has to match one of the form's choices exactly, or the form won't fill it in. The guide's pages are the Markdown files in `site/guide/`, and the privacy page comes from `PRIVACY.md`. A link or picture that goes nowhere stops the build. The first line of the home page and of each guide page is a comment with its search title and description, `<!-- title | description -->`. The build also writes `sitemap.xml`, link previews and a description of the extension for search engines. `site/googled684daa5b49473e6.html` proves to Google Search Console who owns the website, so it has to stay. Links to the Chrome Web Store carry a label that says which page they are on, listed in [Chrome Web Store statistics](store-statistics.md). Pushing a change to `main` publishes it through `.github/workflows/pages.yml`. `node scripts/capture-guide.cjs` retakes the guide's pictures from the real extension, with invented chat.

## Test output

Screenshots go to `output/playwright/`, which is ignored by Git. The checks do not install GGTranslate into personal profiles. For a live test use **Usage & tests** and select only a service you intend to contact. Tests use normal limits.
