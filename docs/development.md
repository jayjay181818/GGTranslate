# How GGTranslate works

## Twitch and the queue

1. `content.js` watches visible Twitch chat, replay and 7TV containers. It extracts text fragments, checks the channel and author, and issues a ticket for the current row contents. Per-row cancellation releases only the matching document and row. Late translations cannot overwrite a different message in a reused row. Failed rows retry after a settings change, and the newest ones when their engine’s pause or limit ends, at most twice each. The notice groups failures so a countdown, or an engine that fails again soon after a new try, produces only one notification. Deleted and reused rows lose their old translation even while translation is paused or the tab is hidden. A script left over from an earlier version shows a request to refresh the tab. `ask.js` shows a button at the end of a message that wasn’t translated, and sends that one message past the language filters. With the keyboard the button belongs to the focused row: Tab reaches it after the row’s own buttons and then goes on in chat. The worker keeps one job for a line, however it was asked for. Each waiting row remembers whether it was clicked, so the filters can hide an answer in one tab and show it in another. `corrections.js` opens a small editor when a translation is clicked and saves the answer in the synced dictionary. The dictionary is one text in settings but up to six items in browser sync, because each item can only hold 8 KB. `splitDictionary` divides it. A dictionary change only updates the rows it matches. `dress` applies the display options to a finished translation, so changing how it looks never sends chat again. `compose.js` handles **Translate what I type**. It reads Twitch’s Slate chat box after a pause, asks the worker for a translation and shows it above the box. Tab or a click pastes it in, because changing the page directly would leave Twitch with the old text. It lets 7TV see Tab first and only goes on if the draft is still the same. It reads the box afterwards, to notice a translation Twitch cut short. Nothing in it can send a message. `picker.js` and `flags.js` draw the language list and flags for Twitch, the toolbar and settings.
2. `languages.js` handles channel lists, exact dictionary matches, language codes, common greetings, distinctive scripts and confidence checks. Browser detection stays on the device. Faces are removed before checking scripts. Lists of common words recognise English chat, because Chromium's detector rarely does. A word that other languages share, such as “was”, counts half, a word of another language cancels an English one, and the language set for a channel outweighs both. `tests/chat-lines.js` has lines in many languages to check a change against. Other uncertain lines go to an engine without a source language.
3. `background.js` loads settings, migrates older versions and enforces device-level decisions. A save that wakes the worker is compared with its previous values, so it can still lift a stored pause. It also maintains the toolbar badge and status. Only the standalone extension settings page can request engine status or a fixed test. The toolbar menu in `quick.html` asks the Twitch content script for the current channel. It saves each setting on its own and can open the options tab. The worker also counts translated, reused and failed messages for the day, without any text. `updateGoodbye` tells the browser which page to open after GGTranslate is removed. It clears that page unless someone agreed to online translation and Local only is off.
4. `queue.js` checks the dictionary and in-memory cache, merges duplicate waiters and dispatches runs. Free Google, Google Cloud, Azure and DeepL get batches. One main lane handles every engine with a budget. The busy chat backup or a manual test of an on-device engine runs beside it, with at most one online request at a time. A line lost to a brief fault, such as a dropped connection, gets a second try after four seconds if no other engine can take it. After a failure, one line finds out whether an engine that takes one at a time is back, while the others go to the next engine. Offline packs get as many lines at once as they last managed in five seconds. Lines waiting for a Free Google slot stay in the queue and share the next request. Languages reported by a provider can hide a translation the reader does not need. Each item tracks its own next engine. A draft from the chat box has its own target language, goes ahead of chat and skips the dictionary. One request only holds one target language. The waiting queue is separate from the batch already being processed. With a busy chat backup, `busyBackup` works out how long a line would wait for an earlier engine. A line goes to the backup at once when Free Google is between requests, or when an engine on the device would need more than four seconds.
5. `limits.js` checks configuration, access, cooldowns and available budget. It spreads Free Google requests over the hour after a burst of 20. Typing can use 30% of the hour once chat needs the rest. An engine that keeps failing rests longer each time. It reserves usage before sending, rebooks across calendar boundaries, and removes any line cancelled before dispatch. After dispatch, cancelling one waiter leaves other items and their charges intact.
6. `providers.js` owns the network adapters. Each one builds its own headers and payload. No engine handles an unknown provider by default. Redirects are rejected. A missing or malformed batch cannot associate translations with the wrong rows. Local models report no language, so an answer that shares most of its words with the original counts as already readable. `games.js` turns the stream's category into one sentence for the local prompt, with hints for words that were wrong without them.
7. `browser-engine.js` sends on-device work to `models.html` and `models.js` in the extension origin. A prepared pair must still be available before a session can be created. The document caches at most three sessions, releases them after two idle minutes and closes itself. This also supports browser versions that only expose Translator in a document. On a new installation the worker asks it whether the browser can translate, then puts the on-device engine first on that device only and opens settings. An engine order that is already synced wins. `onlineAllowed` in local storage holds the answer about online translation. `limits.js` skips every online engine unless it is exactly `true`. Settings keep the list of prepared languages in local storage, so the worker can skip this engine for any other language.
8. `offline-packs.js` lists the offline models with fixed addresses, sizes and checksums, and downloads them from the settings page into Cache Storage. A download holds a Web Lock. When nothing holds it, the worker gives back the permission for the download address. `offline-worker.js` runs the engine from `offline/` in a worker owned by `models.js`. It keeps one language loaded, because each needs over 500 MB of working memory. `offline-slang.js` handles laughter, abbreviations and common phrases before the engine sees a line. A stuck engine is ended after 14 seconds and replaced. The list of ready packs in local storage lets the background worker choose a route without opening the document.
9. `popup.html`, `settings.css`, `form.js` and `popup.js` implement the standalone settings page. Saving writes only the fields that were changed in that tab, so an old tab can’t bring back old choices. Fields that only make sense together, such as the engine order, are saved together. `shared.js` defines synced defaults and usage periods. Traditional Chinese is `zh-Hant` everywhere except in browser sync, which holds `zh` and a separate script (`toSync` and `fromSync` in `languages.js`), because versions before 0.15.0 translate nothing into a language they don’t know. `tools/deepl-helper.cjs` is a separate, optional process. No browser script runs it automatically.
10. `text.js` translates the extension’s own text. See [Languages](#languages).

## Languages

Text is written in English where it’s used, as `t('Settings saved')` or `t('$1 of $2 packs installed', 3, 42)`. `t()` makes a key from the English words, such as `settings_saved`, and Chrome looks it up in the `_locales` folder for the browser’s language. Text without a translation stays in English. `popup.html` and `quick.html` are translated by `translatePage()`. A sentence with links or bold words in it is marked `data-text` and kept as one piece, as in `Read the <1>privacy policy</1>.`

Chrome’s translations can’t be reached from `models.html`. `models.js` and `offline-worker.js` report problems in English, and `browser-engine.js` translates them.

`node scripts/interface-text.mjs` lists every text with its key and the files that use it. After changing English text, change its key and translation in all six languages. The tests fail if a language lacks a text, has one that is no longer used, or has lost a value or a link.

To add a language, for example Italian:

1. `_locales/it/messages.json` holds the store name and summary, `language` with the language’s code, and every text from the list.
2. `site/languages/it.json` and `it.md` hold the words around each page and the page itself. The build finds them and links them from every other page.
3. `tests/store-text/it.json` holds the words in the store’s pictures. `node tests/store-images.cjs it` draws them into `output/store/it/`, along with the picture for the website. Without a name it redraws the English ones.
4. Add the page’s label to [Chrome Web Store statistics](store-statistics.md), and the language to the README, `site/guide/questions.md` and the lists in `tests/text.test.js` and `tests/site.test.js`.
5. Ask someone who speaks it to read the result. No native speaker has checked the first six translations yet.

## Verification

The offline engine in `offline/` is the only bundled third-party code. Its files are unmodified. The test project uses Node.js 22 or later. From the source checkout, run the offline tests with:

```sh
node --test "tests/*.test.js"
```

Browser checks use Playwright Core, installed separately from the extension. On Windows, set `HELIUM_PATH` and `CHROME_PATH` if your executables are outside their usual locations. Point `NODE_PATH` at a directory containing `playwright-core` if it is installed outside Node's module search path.

```sh
node tests/browser-smoke.cjs helium chrome
node tests/browser-chat.cjs helium
node tests/browser-settings.cjs helium
node tests/browser-menu.cjs chrome
node tests/browser-upgrades.cjs helium chrome
node tests/browser-site.cjs
```

These scripts run the extension in disposable profiles. They use fake chat and a local simulated provider. `browser-chat.cjs` covers deleted messages, right-to-left text, missed messages and typing. `browser-settings.cjs` covers setup, the dictionary’s limits, the settings file and the keyboard shortcut. `browser-menu.cjs` checks that the toolbar menu and settings fit in every language, or only in those you name after the browser. The upgrade check also needs the Git tags from v0.1.0 to v0.14.1. Optional environment variables:

- `GGT_EXTENSION` selects an extracted package instead of the source tree.
- `GGT_PREVIOUS_EXTENSION` adds an unpacked build such as 0.10.0 to the upgrade checks. For 0.10.0 the test seeds all 33 sets of cache keys and checks that the original Norwegian selection still means Bokmål.
- `GGT_TEST_OUTPUT` changes the directory for temporary upgrade copies and Playwright screenshots.
- `TAGS` limits the upgrade check to a comma-separated list, such as `v0.5.0`.
- `PART=main` or `PART=removal` runs one half of the smoke test, so both can run at the same time.
- `GGT_SLOW=6` waits six times as long before giving up, for a busy computer.
- `GGT_LONG_TEST=1` includes a 40-second simulated local model response.
- `GGT_RELAY_TEST=1` exercises the helper on port 17863 with a simulated DeepL response. Stop any existing helper first or omit this option.

### Checking real offline packs

The catalogue in `offline-packs.js` pins the model, lexical shortlist and shared vocabulary for each download. Match a model in [Mozilla’s registry](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json) to the [Firefox model records](https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records) by the unpacked model hash. Use the same language, version and architecture for all three files. Verify each unpacked size and SHA-256 against the record. The compressed size is for download progress. Chinese, Japanese and Korean use the single-vocabulary, memory-optimised models.

The 42 packs cover 44 languages. The Norwegian code `no` still uses Mozilla’s `nb` model. Azerbaijani (`az`) and Norwegian Nynorsk (`nn`) use Nightly models marked Beta. All other packs use released models. The three Firefox records for Bosnian (`bs`), Croatian (`hr`) and Serbian (`sr`) have matching hashes for each file. The corresponding registry entry is `hbs-en`. Settings store one `hbs` entry, and `offlinePackFor` maps all three codes to that model after filtering. A shared phrase with no more specific hint can use `hbs` directly.

To exercise real translations, put the original `.gz` files from the pinned addresses in a separate directory, keeping their filenames. Set `GGT_PACK_DIR` to that directory and run `node tests/browser-packs.cjs helium chrome`. The 126 files total about 936 MB. The test simulates permission approval and serves these files in disposable profiles. The extension verifies each download, reloads the list, translates a mixed batch with the bundled worker and removes the shared pack. Neither the normal tests nor this test download any models.

`node tests/store-images.cjs` redraws the pictures in `docs/images/` from the real extension, with invented chat.

## Packages

`node scripts/build-package.mjs` packs the last commit into `dist/`, once for the Chrome Web Store and once for the release page. The version comes from `manifest.json`. A new folder that the extension needs has to be added to the list in that script.

## Website

`node scripts/build-site.mjs` builds the website into `site-dist/`, which is ignored by Git. The home page is `site/home.html`, with its scripts, styles and fonts in `site/home/`. Its chat, its list of languages and the people in the game are written in the page itself, so it can be read without scripts. The build adds the extension’s own `flags.js`, and quotes the lines about online translation from `limits.js`. [`site/home/NOTICE.txt`](../site/home/NOTICE.txt) covers the two fonts and Matter.js, which only the website uses. `site/feedback.html` and `site/goodbye.html`, the page that opens after removal, share their links to GitHub and the Google Form through `<!-- send: topic | issue form -->` comments. A topic has to match one of the form's choices exactly, or the form won't fill it in. The guide's pages are the Markdown files in `site/guide/`, and the privacy page comes from `PRIVACY.md`. A link or picture that goes nowhere stops the build. The first line of the home page and of each guide page is a comment with its search title and description, `<!-- title | description -->`. The build also writes `sitemap.xml`, link previews and a description of the extension for search engines. `site/googled684daa5b49473e6.html` proves to Google Search Console who owns the website, so it has to stay. Links to the Chrome Web Store carry a label that says which page they are on, listed in [Chrome Web Store statistics](store-statistics.md). Pushing a change to `main` publishes it through `.github/workflows/pages.yml`. `node scripts/capture-guide.cjs` retakes the guide's pictures from the real extension, with invented chat.

## Test output

Screenshots go to `output/playwright/`, which is ignored by Git. The checks do not install GGTranslate into personal profiles. For a live test use **Usage & tests** and select only a service you intend to contact. Tests use normal limits.
