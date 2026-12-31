# <img src="icons/icon48.png" width="32" height="32" alt=""> GGTranslate

**Read Twitch chat in your own language.** GGTranslate is a free, open-source Twitch chat translator for Chrome, Helium and other Chromium browsers. Translations appear beside each message in live chat, 7TV chat and video replays.

**[Add to Chrome](https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=github&utm_medium=referral&utm_campaign=readme)** · [Website](https://jayjay181818.github.io/GGTranslate/) · [Guide](https://jayjay181818.github.io/GGTranslate/guide/) · [Releases](https://github.com/jayjay181818/GGTranslate/releases/latest)

![Twitch-style chat with pink translations beside messages in Japanese, Korean, Spanish and Russian](docs/images/1-chat.png)

- **Private where possible.** Uses your browser’s own translator first if it has one, so chat can stay on your computer.
- **Your choice of engine.** On-device, offline packs, your own AI model, Google, Azure or DeepL. Put them in order and the next one takes over if one fails.
- **Built for chat.** Knows common slang, skips languages you read, and tells your own AI model which game is on.
- **Shown your way.** Beside or below each message, with or without the original, and with a flag for its language.
- **Write back.** See what you type in another language, press Tab to use it and send it yourself. Off until you turn it on.
- **Click to correct.** Fix a translation once and it stays fixed. If a message was missed, point at it and click to translate it.
- **In your language.** Menus and settings are in English, Spanish, Brazilian Portuguese, German, French, Japanese and Korean. Chat can be translated into 45 languages.
- **Careful with limits.** Usage caps on this device help you stay inside a free allowance.

The GG is gaming slang, as in “good game”.

## Install

1. Open [GGTranslate in the Chrome Web Store](https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=github&utm_medium=referral&utm_campaign=readme) and choose **Add to Chrome**.
2. Settings open by themselves. Choose whether chat can be sent online and which languages you already read, then refresh your Twitch tabs.

The store copy updates by itself. Google checks each update first, so the store can be a version behind the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest).

### Install from a ZIP

1. Download the ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the **GGTranslate** folder.

To update a ZIP copy, replace the files in the same folder, press reload on the extension once and refresh Twitch. Your settings are kept. The store copy and a ZIP copy have separate settings, so [use one or the other](https://jayjay181818.github.io/GGTranslate/guide/install.html#install-from-a-zip).

## Choose an engine

| Engine | Good for | Needs | Chat leaves your computer? |
|---|---|---|---|
| **On-device translator** | Private translation in Chrome | A language pack for each language | No |
| **Offline packs** | 44 languages into English in Chrome and Helium | 11–38 MB per pack | No |
| **Local LLM** | Slang and context | [LM Studio](https://lmstudio.ai), [Ollama](https://ollama.com) or similar, on this or another of your computers | Only to your own server |
| **Free Google** | Starting straight away | Nothing. Unofficial and limited | Yes, to Google |
| **Google Cloud** | Busy chats | An API key | Yes, to Google |
| **Azure Translator** | Busy chats | An API key | Yes, to Microsoft |
| **DeepL** | Those with a paid API plan | A small helper program | Yes, to DeepL |

A new installation checks your browser. If it can translate on your computer, that comes first and Free Google covers languages you have not prepared. Otherwise Free Google is first. Nothing goes online until you agree. Turn on **Local only** to block every online engine.

To use **Offline packs**, search for a language under **Engines → Offline packs**, choose **Download**, then press **Use Offline packs first**. Download the languages you want before turning on **Local only**.

Bosnian, Croatian and Serbian share one download. Search **Beta** to find the experimental Azerbaijani and Norwegian Nynorsk packs.

![Settings, with the engine order](docs/images/5-engines.png)

The [guide](https://jayjay181818.github.io/GGTranslate/guide/) covers each engine, limits, chat rules and troubleshooting.

## Privacy

There is no GGTranslate server or account, and the extension contains no analytics or tracking. Online translation needs your agreement first, and messages only go to the engines you use. Usernames are not added to them, and your API keys stay in your browser. GGTranslate never posts in chat. Read the [privacy policy](PRIVACY.md) for exactly what is sent where.

Google shows the developer totals for visits to the Chrome Web Store page and installs. These never include your chat or how you use GGTranslate. See [what those statistics show](docs/store-statistics.md).

## Open source, nothing to hide

All of GGTranslate’s code is in this repository, under the [MIT licence](LICENSE). It is plain JavaScript with no build step, so the files you read here are the files that run in your browser. The bundled offline engine is an unmodified copy of Bergamot, with its [source and checksums](offline/NOTICE.md) listed.

## Help and development

[Open an issue](https://github.com/jayjay181818/GGTranslate/issues/new/choose) for a bug or an idea, or [send feedback without an account](https://jayjay181818.github.io/GGTranslate/feedback.html). Leave out API keys and personal details. The code is plain JavaScript with no build step. Corrections to the translated menus are very welcome too. See [how it works and how to test it](docs/development.md), and the [changelog](CHANGELOG.md).

## Credits

- GGTranslate is an independent project. It is not affiliated with, endorsed by or sponsored by Twitch, Google or Mozilla. Twitch is a trademark of Twitch Interactive, Inc. Google and Google Translate are trademarks of Google LLC.
- The Free Google and Google Cloud engines are powered by Google Translate. See [Cloud Translation](https://cloud.google.com/translate).
- Offline packs use [Bergamot](https://github.com/browsermt/bergamot-translator) and models from [Mozilla’s Firefox Translations](https://github.com/mozilla/translations), under the Mozilla Public License 2.0. See the [notice](offline/NOTICE.md).

This service may contain translations powered by Google. Google disclaims all warranties related to the translations, express or implied, including any warranties of accuracy, reliability, and any implied warranties of merchantability, fitness for a particular purpose and noninfringement.

GGTranslate’s own code is under the [MIT licence](LICENSE).
