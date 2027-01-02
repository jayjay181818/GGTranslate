# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.15.0] - Unreleased

### Added

- **Translate a message that was missed.** Point at it in chat and click the small button at its end, or get there with <kbd>Tab</kbd>. This also works for languages you read, and for messages a filter skipped. You can turn the button off under **Translation**.
- **Traditional Chinese** is now a language you can translate into. For what you type, GGTranslate looks at how a channel writes Chinese. If you use the on-device translator for that, prepare Chinese again to add Traditional.
- **Save your settings to a file** under **Translation**, and load them in another browser. The file leaves out your API keys and the choices that stay on one device, such as **Local only**.
- A keyboard shortcut turns translation on or off while you’re on Twitch. It’s <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>G</kbd> unless something else already uses it, and you can change it.
- **Busy chat backup** now also works when offline packs, the on-device translator or a Local LLM comes first. Messages that would wait more than about four seconds go to your backup. It’s still off until you choose one.
- Setup asks whether you read other languages, so those messages can stay as they are.

### Changed

- The toolbar menu says when chat is faster than your engines, and when only the languages you’ve prepared are translated.
- When nothing can translate until you change something, the warning in chat stays until you close it. **Check settings** in it opens the settings of the engine with the problem.
- After you download or prepare a language, one click puts that engine first.
- The chat dictionary has room for about six times as many entries.

## [0.14.2] - Unreleased

### Fixed

In chat:

- Short messages in other languages were often taken for English and skipped, because many everyday words look the same. German “was”, Spanish “he” and Polish “to” are examples. The language you set for a channel now helps to decide too.
- **One brief connection error no longer loses messages.** GGTranslate tries once more before it moves to your next engine. When an engine is back after a pause, the newest messages it missed are tried again, up to twice each.
- A Local LLM that stops answering no longer holds up the whole chat. Other messages go to your next engine while it’s stuck.
- Typing with **Translate what I type** could use up **Free Google** for chat. Typing now has its own share of the hourly limit, and chat slows down a little instead of stopping.
- Deleted messages, and lines Twitch uses again for another message, could keep an old translation.
- Your chat dictionary now covers every line, even when chat moves too fast to translate everything.
- The language you choose for a channel is now sent to Google, Azure and DeepL, so they no longer have to guess it. Free Google is told when all messages in a request need the same language. Norwegian and Serbian use the codes each service knows.
- Lines of nothing but abbreviations, such as “gg wp lol”, are no longer sent for translation.
- Punctuation in Arabic and Hebrew translations was on the wrong side.
- The pop-out Mod View used the wrong channel’s rules.
- A chat hidden by 7TV could be read instead of the one on screen.

While typing:

- **Tab** finishes a 7TV emote first. Before, it could replace your message with the translation instead.
- You can select and copy the translation. Emotes at the start or end of your message stay as they are.
- GGTranslate now tells you if Twitch cut the translation short in the chat box.
- Typing in Japanese, Chinese or Korean waits until you’ve finished a word.
- Nothing you type is sent for translation while the tab is out of sight.
- The Google label was cut off.

In settings:

- **An old settings tab can no longer turn Local only off** or bring back other old choices. **Save changes** now saves only what you changed in that tab.
- The agreement about online translation could name the wrong company. It now names every service in your list.
- Typing an address for a Local LLM lost the cursor after one letter.
- Every language in the list can be reached with the arrow keys after a search.
- **Check server** now notices when Ollama refuses browser extensions, and shows the setting that fixes it.
- Stopping an offline pack download by closing the tab left the permission to download in place. It’s now given back.
- Saying that something is too long to save now names the setting.
- The DeepL text and guide explain where to get the helper. The new helper also passes on the message’s language.
- **Escape** no longer closes the whole settings tab.

### Changed

- The toolbar menu fits in every language, also with **Translate what I type** on. Click an engine in it to open its settings.
- The correction box closes when you click elsewhere, unless you’ve typed something in it.
- Offline packs translate more of a busy chat on slower computers.
- Someone who installs GGTranslate in another language starts with an empty chat dictionary, because the example entries are in English.
- GGTranslate now needs Chrome 105 or later, or a browser based on it. Chrome 105 came out in August 2022.
- The guide explains that Google Cloud needs billing turned on, and that recent translations are forgotten after about half a minute without chat.

## [0.14.1] - 2026-12-31

### Fixed
- The first messages in a chat could take five seconds longer than they should. Twitch often draws a chat twice as it opens, and GGTranslate dropped the translation it had already asked for and started again. It now keeps that answer, which also saves a request to your translation service.
- When several messages arrived together, **Free Google** translated the first alone and the rest five seconds later. They now share one request.

## [0.14.0] - 2026-12-30

### Added
- **GGTranslate in six more languages.** The toolbar menu, settings and messages in chat are now also in Spanish, Brazilian Portuguese, German, French, Japanese and Korean. They follow your browser’s language, and nothing is downloaded for them.
- **Rate** in the toolbar menu and **Rate GGTranslate** in settings. They open the reviews in the Chrome Web Store. GGTranslate never asks you for one.

### Changed
- A new installation translates into your browser’s language instead of always into English, if GGTranslate can translate into it. Your choice stays as it is if you update or already use GGTranslate on another computer.
- The name in the Chrome Web Store and on the browser’s extensions page is now “GGTranslate – Twitch Chat Translator”.

### Fixed
- In the settings for the on-device translator, two labels touched the menu and the checkbox beside them.

## [0.13.0] - 2026-12-29

### Added
- **Report a problem** and **Suggest a feature** in settings, and **Feedback** in the toolbar menu. You can use GitHub, or a short form that needs no account.
- A page that asks what went wrong if you remove GGTranslate, with a likely fix for each reason. Its address is the same for everyone and says nothing about you. It doesn’t open if you said no to online translation or use **Local only**.

### Changed
- The privacy policy now explains the totals Google shows the developer about the Chrome Web Store page, the labels on store links, and what GitHub records. The extension still contains no analytics or tracking.
- Links to the Chrome Web Store say which page they were on, in the same way for everyone. See [Chrome Web Store statistics](docs/store-statistics.md).

## [0.12.0] - 2026-12-28

### Added
- **More ways to show translations.** Put them beside or below each message, hide the original text, and add a small flag for the message’s language. Changes apply to chat at once and nothing is sent again.
- **Translate what I type.** See your message in another language above Twitch’s chat box, press Tab to use it and send it yourself. It is off until you turn it on, and GGTranslate never sends a message for you. While it is on, unsent text goes to your engines each time you pause.
- **A fuller toolbar menu**, with the language you translate into, display and typing options, which engines are ready and today’s totals.
- A searchable language list with flags and each language’s own name.
- The on-device translator can prepare both directions of a language, for what you type.

### Changed
- Pointing at a translation also shows the language it came from.
- A clearer summary in the Chrome Web Store and on the browser's extensions page.
- The chat dictionary is read once for each settings change instead of for every message.

## [0.11.0] - 2026-12-28

### Added
- **44 offline languages across 42 packs.** Added Albanian, Basque, Belarusian, Catalan, Galician and Icelandic. Bosnian, Croatian and Serbian share one download. Azerbaijani and Norwegian Nynorsk are available as optional Beta packs.

### Changed
- Improved local detection of short chat messages, including Belarusian, Ukrainian, Bulgarian and Russian. Norwegian Bokmål and Nynorsk have separate settings. Existing downloads and engine choices are kept.

## [0.10.0] - Not released separately

### Added
- **33 offline languages into English.** Download individual packs for 31 more languages, including Danish, Norwegian Bokmål, Romanian and Swedish. Your existing Japanese and Korean packs still work.
- Search by English or local language name, see download sizes, and tick **Installed only** to check disk usage or remove a pack.
- Recognise common short greetings and chat phrases in Danish, Norwegian, Romanian and Swedish when the browser has trouble telling them apart.

### Upgrading
- Your engine order and installed packs are kept. To use offline translation first, download a language under **Engines → Offline packs**, add **Offline packs** to the top of the engine order and save. **Local only** blocks new downloads.

## [0.9.1] - 2026-12-26

### Added
- A [website](https://jayjay181818.github.io/GGTranslate/) with an illustrated, searchable [guide](https://jayjay181818.github.io/GGTranslate/guide/). It replaces the single guide page.

### Changed
- Links in settings open the website's guide and privacy policy. The DeepL settings link to their own instructions.

## [0.9.0] - 2026-12-26

### Added
- **On-device by default.** A new installation checks whether your browser has its own translator. If it does, that engine is first and Free Google covers languages you have not prepared. If it doesn't, Free Google is first as before.
- **Asks before sending chat online.** After a new installation, settings open and ask whether chat can be sent to online services such as Google. Nothing is sent online until you agree. You can say no and use only translators on this computer or your own Local LLM server.
- A [privacy policy](PRIVACY.md), linked from settings.
- Google's "translated by Google" badge on the newest message it translated, and its disclaimer beside the Google Cloud settings.
- A note in settings that GGTranslate is not affiliated with Twitch or Google.

### Changed
- Lines in a language you have not prepared skip the on-device translator straight away. Preparing one language no longer shortens the waiting list for the others.
- The README is shorter. Setup details moved to the [guide](docs/guide.md).

### Upgrading
- Your engine order does not change, and online translation stays on. To use the on-device translator, add it under **Engines** and move it to the top.
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch.

## [0.8.0] - 2026-12-26

### Added
- **Correct a translation from chat.** Click it, type the right one and press Enter. It is saved in your chat dictionary and used whenever that exact message appears again. Saving a correction turns the dictionary on.
- **Local LLM** is told which game the stream is showing, so names such as Kayn or Wolverine survive. For eleven popular games it also gets a short list of words that models get wrong, such as “漁夫” in Apex Legends (third party, not fisherman). Pop-out chat does not show a game, so it is not used there.
- **Restore default prompt** button for the Local LLM. Your own prompt can use `{game}`.
- Testing a Local LLM warns you when the model thinks before it answers, which is slow for chat.

### Changed
- The default Local LLM prompt no longer invites the model to add slang, swearing or laughter that a message does not have. It was tested on real chat from live streams in six languages, translated into English with Hy-MT3-7B.
- An English message that a Local LLM only repeats back is no longer shown as a translation.
- Changing the chat dictionary updates only the matching lines, instead of translating the visible chat again.

### Fixed
- Some local answers repeated the original line above the translation.
- Settings no longer refuse a second save of channel rules that ended in a space or a blank line.

### Privacy
- The game’s name goes only to your Local LLM, never to an online engine. Corrections are stored in browser sync with the rest of your dictionary.

### Upgrading
- If you never edited the system prompt, you get the new one automatically. A prompt you changed stays as it is until you press **Restore default prompt**.
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch. Your settings and engine order are preserved.

## [0.7.1] - 2026-12-25

### Changed
- **Local LLM** has a new default system prompt, written for Twitch chat. Slang such as “草”, “チーター” and “катка” is translated by meaning, and messages already in your language are left alone. Tested most with Hy-MT3-7B, translating into English.
- TranslateGemma models keep the previous short prompt, because they can repeat a long one in the translation.

### Upgrading
- If you never edited the system prompt, you get the new one automatically. A prompt you changed stays as it is.
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch. Your settings and engine order are preserved.

## [0.7.0] - 2026-12-25

### Added
- **Local LLM** can use a server on another of your computers, such as LM Studio on a desktop PC. Enter its private network or Tailscale address under **Engines → Local LLM**. Public addresses are still refused.
- A short server address, such as `192.168.1.20:1234` or one ending in `/v1`, is completed for you.

### Security and privacy
- Your browser asks for access to that one address when you check the server or save. GGTranslate gives it up when you save a different address. A synced address does nothing on another device until you allow it there.
- **Local only** still means this computer, so it blocks a server on another one.
- Messages to another computer are not encrypted on an ordinary network. Tailscale encrypts them.

### Upgrading
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch. Your settings and engine order are preserved.

## [0.6.0] - 2026-12-24

### Added
- **Offline packs** translate Japanese and Korean into English on this computer, with no account, request limit or server. They work in Helium and Chrome. Download a language once (about 38 MB) under **Engines → Offline packs**, then add the engine to your order.
- Chat laughter, abbreviations and common stream phrases, such as “www”, “ㅋㅋㅋ” and “ㄱㅅ”, have fixed translations in offline packs. Other slang can still come out wrong.

### Security and privacy
- A download needs access to storage.googleapis.com, where Mozilla publishes its models. Your browser asks when you choose **Download**, and GGTranslate gives the access up afterwards. Every file is checked before use. No chat is part of the download.
- Extension pages can now run the bundled WebAssembly engine. Remote scripts are still blocked.

### Upgrading
- Replace files in the same unpacked folder, including the new **offline** folder. Reload the extension once and refresh Twitch. Your settings and engine order are preserved. Offline packs are off until you add them.
- The engine can use up to about 800 MB of memory while it is translating. This is released after two quiet minutes.

## [0.5.0] - 2026-12-24

### Added
- Free Google now sends up to 40 waiting messages in one request. After a burst of 20 requests, it spreads the rest over the hour so a busy chat keeps translating instead of stopping. In a very busy chat, a message can wait up to about 46 seconds.
- The toolbar panel shows which engine is ready and how many Free Google requests are left. If nothing can translate, the toolbar icon shows **!** and the panel explains why and when translation resumes.
- After GGTranslate is updated, open Twitch tabs show a message asking you to refresh them.

### Changed
- **Detect plain Latin text** now recognises most Spanish, Portuguese, French, German and similar chat. It is on by default for new installations. It skips likely English on your device, but an unclear message, including some English, can go to your chosen engine. Upgrades keep their previous choice.
- Google, Azure and DeepL report the language they find. GGTranslate uses it to hide translations of languages you already read.
- Up to 40 messages can wait when the next engine accepts batches, and Google Cloud and Azure take up to 40 at a time. Engines that translate one message at a time keep the ten newest.
- The default translation colour is darker on Twitch’s light theme.

### Fixed
- Correcting a key or engine setting now lifts its pause and retries recent failed lines even if the extension was asleep when you saved.
- A slow local model used as **Busy chat backup** no longer holds up Free Google. It is skipped when it was slower last time than waiting for the next request. Testing a slow local engine no longer blocks chat.
- English messages containing a text face or an accented word, such as “I love Pokémon”, are usually skipped without using a request.

### Upgrading
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch. Keys, usage, limits and engine order are preserved. To translate more Latin-script chat, turn on **Detect plain Latin text** under **Translation**.

## [0.4.0] - 2026-12-23

### Added
- Use the toolbar to turn translation on or off for the current Twitch channel. Optionally choose a source-language hint for ambiguous messages. The toolbar saves these changes immediately. Choose **All settings** to open the full extension page.
- **Busy chat backup** is off by default. With Free Google first, you can choose a specific additional engine on this device to handle messages between Free Google requests. Online backups send text to that provider and can incur charges. Existing limits, Local only and normal failure handling still apply.
- **Local LLM** has LM Studio and Ollama address presets and a manual model-list check. Select an available model, save and test it with a sample greeting.
- **Usage & tests** can explain language filtering and dictionary matches without sending your example to a translation engine.

### Upgrading
- Extract **GGTranslate-0.4.0.zip**. Replace files in the same unpacked folder, reload GGTranslate once and refresh Twitch. Existing engine order and usage are preserved. New installations can load the extracted GGTranslate folder from the browser’s extensions page with Developer mode enabled.

## [0.3.1] - 2026-12-23

### Fixed
- Repeated errors now produce one temporary chat notice per outage, with a retry time for pauses and hourly or daily limits. Recent failed lines can recover after changing the engine setup.
- Busy Free Google queues favour recent chat. Removed or replaced rows cancel their own pending work without affecting another viewer of the same text. Hover over a translation to see time spent waiting.
- Known skipped languages, commands and mentions no longer crowd useful messages out of live bursts. Chat redraws restore successful translations and separated text tokens keep their word boundaries.
- Improved Japanese and mixed-language hints, short chat phrases and text-face filtering. Longer strings of shared Chinese and Japanese characters no longer imply Chinese by length alone.
- Local prompts follow the selected target even after adding instructions to the old default. Unsaved engine changes now explain why tests are disabled.

### Upgrading
- Replace files in the same unpacked folder, reload the extension once and refresh Twitch. Existing engine order, usage and limits stay in place. Busy queues do not automatically send overflow to a paid service.

## [0.3.0] - 2026-12-23

### Upgrading
- Close the old settings overlay, replace the files in the same folder, reload GGTranslate once in Helium or Chrome and refresh Twitch. Existing engine choices, limits, keys and counts are preserved. The three new priority slots start empty.
- Open the toolbar button on any tab to reach settings. On Twitch, you can also change the current channel's rule there.
- On-device packs, Azure, the DeepL helper, Latin-script detection and the editable slang dictionary are optional. Choose the engines you trust and save. **Local only** is specific to this device and blocks all online translation routes, including the DeepL helper.

### Added
- Six ordered engines, including Chrome's on-device translator with manual language preparation, Azure Translator and an optional DeepL helper. A TranslateGemma preset works with compatible local servers.
- Target and skipped languages, local language detection with short-message rules, channel allow or exclude lists, and editable exact-match translations for chat slang.
- Live chat, 7TV and replay layouts, with protection against reused message rows and replay seek bursts.
- Per-engine status, fixed-sample tests, usage indicators, timing and optional engine names in chat.

### Changed
- Google Cloud, Azure and DeepL group waiting messages into separate array entries. Responses must have the right number of entries. Cancelled lines are removed before dispatch and billed work remains counted.
- Settings open in their own extension tab. Twitch no longer embeds the form. The new Azure host permission is requested only on demand.

## [0.2.1] - 2026-12-23

### Upgrading
- Close GGTranslate settings, replace the files in the same folder, reload GGTranslate once on `chrome://extensions`, then refresh open Twitch tabs. If upgrading directly from 0.1.0, also see the key and limit changes below.
- Your saved engine order stays in place. If you used the default order in 0.1.0 or 0.2.0, Local LLM stays third on that installation. Choose **None** in its slot to turn it off.

### Changed
- Fresh installations leave the third slot empty. Select **Local LLM** to use a server on this computer. Unreachable or unresponsive local servers get a one-minute pause.
- A single letter outside A–Z, including an accented letter or a character such as 草, can trigger translation. The ignore list accepts both commas and line breaks.
- Save and status messages stay in view as you scroll. Settings fit narrow windows, use higher-contrast help text and close with Escape.

### Fixed
- Free Google pauses for 15 minutes on redirects and HTML block pages as well as HTTP 403, 429 and 503. The extension does not follow translation redirects.
- Switching off or changing engine settings cancels queued work, rate-limit waits and active requests. A cancelled request cannot fall back to another engine or restore an old cached result. Anything already sent cannot be recalled.
- If settings or usage fail to load, translation stops for that batch. The next message retries storage without replacing existing counts with zero.
- Cached translations skip the queue. Identical messages share one pending request. Cancelling one tab still lets other tabs receive the result.
- A quick tab switch can pick up unfinished lines again. Cancelling the last copy of a slow request releases the queue for other tabs.
- Clock corrections no longer extend request spacing by hours or reset a daily or monthly allowance twice. Requests that wait across midnight count towards the new day.
- Google Cloud refusals still pause the engine when saving the adjusted usage count fails. An already dispatched request stays counted if cancelled.
- The worker rejects non-local server addresses, including ones saved by older versions. It withholds truncated completions and incomplete reasoning blocks from chat.
- A blocked legacy address no longer prevents saving other settings. The form warns before clearing it and reports partial saves separately.

### Corrections to 0.2.0
- The earlier block handling covered HTTP 403, 429 and 503. A redirect to a block page could still leave the engine sending requests.
- The earlier cancellation removed queued messages. Work already in progress could still finish or try the next engine.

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
- The free engine pauses for 15 minutes on HTTP 403, 429 and 503. Refused requests count toward your limits. Redirects were missed until 0.2.1.
- Switching the extension off, hiding the tab or closing it removes queued messages. A request in progress could still fall back to another engine until 0.2.1.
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
