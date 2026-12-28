<!-- Translate Twitch chat offline in 44 languages · GGTranslate | Download packs that translate Twitch chat from 44 languages into English on your own computer. They work in Chrome and Helium with no key or request limit. -->
# Offline packs

Offline packs translate 44 languages into English on your computer. They work in Helium and Chrome, with no key and no request limit. Choose from 42 downloads, including one shared pack for Bosnian, Croatian and Serbian.

> [!NOTE]
> You need GGTranslate 0.11.0 or later for all 44 languages. Version 0.9.1 only has Japanese and Korean. Your version is shown at `chrome://extensions`, and the store can be [a version behind](install.md#update).

## Download a pack

1. Set **Translate into** to **English**. Download packs before you turn on **Local only**, which blocks new downloads.
2. Open **Engines**, then **Offline packs**. Search in English or in the language itself. Try “svenska”, “norsk”, “dansk”, “română”, “euskara” or “српски”. You can leave out accents.
3. Press **Download** beside a language and keep settings open. If your browser asks, allow access to storage.googleapis.com, where Mozilla publishes the models. GGTranslate gives up that access after the download.
4. Add **Offline packs** to your engine order, move it to the top and press **Save changes**. To block online fallback, turn on **Local only** under **Translation** and save.

![Offline packs with search, an Installed only filter, download sizes and a Beta label on Azerbaijani](images/offline-packs.webp)

No chat is part of a download. Each file is checked before use. If you cancel, completed files are kept for the next attempt.

## Available languages

Search **Beta** to see the two experimental packs. Their translations can be less accurate. Search **Norsk** for both Norwegian options. If you already had Norwegian installed, that pack is Bokmål.

| Approximate download | Languages |
|---|---|
| 11 MB | Norwegian Nynorsk (Beta) |
| 15–16 MB each | Albanian, Azerbaijani (Beta), Danish, Greek, Hebrew, Hindi, Indonesian, Latvian, Lithuanian, Norwegian Bokmål, Romanian, Slovak, Swedish, Turkish, Ukrainian, Vietnamese |
| 25–26 MB each | Arabic, Basque, Belarusian, Bulgarian, Catalan, Czech, Dutch, Estonian, Finnish, French, Galician, German, Hungarian, Icelandic, Italian, Polish, Portuguese, Russian, Slovenian, Spanish, Thai |
| 26 MB shared | Bosnian, Croatian and Serbian |
| 37–38 MB each | Chinese (Simplified), Japanese, Korean |

## Manage your packs

Tick **Installed only** to see your downloads and the space each uses once unpacked. Press **Remove** to delete a pack from this browser. Removing the shared pack removes offline translation for Bosnian, Croatian and Serbian together. Your other packs and engine order stay the same. Downloads stay on this device even if your settings sync.

## What to expect

- Short messages and slang can be misread. A [language hint](chat.md#help-with-short-messages) helps with unclear messages in a channel. Keep **Detect plain Latin text** on for chat such as “Hej alle sammen”.
- The engine loads one language at a time and releases its memory after two quiet minutes. It can use about 800 MB while translating.
- Messages without a matching pack can go to the next engine in your list. **Local only** blocks online engines.

The engine is [Bergamot](https://github.com/browsermt/bergamot-translator), with models from [Mozilla’s Firefox Translations](https://github.com/mozilla/translations). GGTranslate isn’t affiliated with Mozilla.
