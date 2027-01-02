# GGTranslate privacy policy

Last updated: 31 December 2026. Applies to GGTranslate 0.9.0 and later. **Translate what I type** and today’s totals are new in 0.12.0, and the page that opens after removal is new in 0.13.0.

GGTranslate translates Twitch chat in your browser. There is no GGTranslate server and no account. The developer does not receive, collect or sell your chat, what you type, your settings or information about how you use GGTranslate. The extension contains no analytics, adverts or tracking.

Google shows the developer totals for visits to the Chrome Web Store page and installs. [That part is explained below](#the-chrome-web-store-and-this-website).

Some translation engines are online services run by other companies. When you use one, chat messages are sent to that company. This page explains what goes where.

## What GGTranslate reads

On twitch.tv only, it reads:

- the text of chat messages, to translate them
- the name of the channel, for your channel rules
- the names of chatters, only to skip the people you chose to ignore
- the name of the game being streamed, for the Local LLM
- what you type in the chat box and the stream’s tags, only while **Translate what I type** is on

It does not read your Twitch account, password, cookies, private messages or other websites.

## Where messages go

**Nothing is sent to an online service until you agree.** After a new installation, GGTranslate opens its settings and asks. If you say no, only translators on your computer or your own Local LLM server are used. You can agree later under **Engines**. The answer is kept in that browser only. If you used a version before 0.9.0, online translation stays on when you upgrade. To stop it, turn on **Local only** or remove the online engines.

Each message goes to the first engine in your list that can handle it. If that engine fails or reaches a limit, the same message can go to the next one. You choose the engines and their order, and you can remove any of them.

| Engine | Where the message goes | What is sent |
|---|---|---|
| On-device translator | Stays on your computer | Nothing |
| Offline packs | Stays on your computer | Nothing |
| Local LLM | The server address you enter, on this computer or your own network | The message, your target language, the model name, your prompt and the game being streamed |
| Free Google | Google Translate (translate.googleapis.com) | The message and your target language |
| Google Cloud | Google Cloud Translation (translation.googleapis.com) | The message, your target language and your API key |
| Azure Translator | Microsoft (api.cognitive.microsofttranslator.com) | The message, your target language, your API key and its region |
| DeepL | A helper program you run yourself, which forwards it to DeepL (api.deepl.com) | The message and your target language. The helper adds your API key. |

**Busy chat backup** is off until you choose an engine for it. In a fast chat, messages that would wait too long for your first engine then go to that one. If it is an online service, they are sent online even though your first engine works on your computer. It still needs your agreement, and **Local only** blocks it.

When you click the button beside a message that was not translated, that message goes to your engines by the same rules, even if a filter had skipped it.

If you set **If unclear, assume** for a channel, online engines are also told that language for unclear messages. Free Google is only told when every message in a request needs the same one.

On a new installation, GGTranslate checks whether your browser has its own translator. If it does, the on-device translator is first, Free Google is second and Google Cloud is third. If it doesn't, Free Google is first and Google Cloud is second. Google Cloud, Azure and DeepL do nothing until you set them up. The on-device translator needs a language pack for each language. **If you agreed to online translation, messages are sent to Google through Free Google until you prepare one, and for any language you have not prepared.**

Usernames, channel names and your Twitch identity are not added to these requests. A name that someone types inside a message can be sent as part of it. Online services also see your IP address and ordinary browser details, as any website does. Their own policies cover what they do with this: [Google](https://policies.google.com/privacy), [Google Cloud](https://cloud.google.com/terms/cloud-privacy-notice), [Microsoft](https://privacy.microsoft.com/privacystatement), [DeepL](https://www.deepl.com/privacy).

Online services are contacted over HTTPS. A Local LLM uses ordinary HTTP, which is not encrypted. On another computer, use a network you trust, or an encrypted one such as Tailscale. GGTranslate cannot control what that server does with a message.

**Local only** blocks every online engine, the DeepL helper and any Local LLM on another computer.

## What you type

**Translate what I type** is off until you turn it on. While it is on, the unsent text in Twitch’s chat box is sent to your engines each time you pause, to show it in another language. **This includes text you never post.** It follows the same rules as chat: nothing goes online without your agreement, and **Local only** covers it. An engine gets the same details as in the table above, with the language you write in instead of the one you read. Names at the start of a message, such as @name, are left out. Commands that start with / are never sent.

GGTranslate never sends a chat message. It can put the translation in the chat box when you press Tab or click it. Only you can post it.

## Downloads

- Pressing **Prepare pack** lets your browser download a language pack from its maker.
- Pressing **Download** under Offline packs gets files from Mozilla's public storage, hosted by Google at storage.googleapis.com. Access to that address is given up when the download ends. If you close settings during a download, it is given up when GGTranslate next runs.

No chat is part of either download.

## If you remove GGTranslate

Your browser opens [a page on this website](https://jayjay181818.github.io/GGTranslate/goodbye.html) that asks what went wrong. You can close it. Its address is the same for everyone, so it doesn’t say who you are, which version you had or how you used GGTranslate. GitHub hosts the page and sees your IP address, [as it does for the rest of this website](#the-chrome-web-store-and-this-website).

It doesn’t open if you said no to online translation, never answered that question or turned on **Local only**.

## Feedback

The feedback page and the page after removal link to two places. Nothing is sent unless you send it.

- **GitHub issues** are public and show your GitHub username.
- **A Google Form** asks what went wrong or what you’d like. It doesn’t ask for your name, email address or a sign-in. The answers are kept in the developer’s Google account and are used only to improve GGTranslate. [Google’s privacy policy](https://policies.google.com/privacy) covers what Google itself keeps.

Please leave out personal details, API keys and other people’s names.

## The Chrome Web Store and this website

This part is about web pages, not the extension. None of it includes your chat, what you type, your keys, your settings or how you use GGTranslate.

**The store page.** Google runs the Chrome Web Store and measures visits to it with Google Analytics. The developer has turned on Google’s reports for GGTranslate’s page. They show totals, such as how many people visited and how many installed GGTranslate, by country, type of device and the link they followed. Google removes identifiers, turns off reports about individual people and can hide small numbers. The store’s own dashboard also shows how many browsers have GGTranslate installed, by version, country, language and operating system. [Google’s privacy policy](https://policies.google.com/privacy) covers what Google itself keeps.

**Links to the store.** Links in the README and on the website end in a label, such as `utm_source=github`. It says which page the link was on, and it is the same for everyone. [All the labels are listed here](docs/store-statistics.md).

**The website and GitHub.** The website has no analytics, cookies or adverts. GitHub hosts it, and records visitors’ IP addresses for security. GitHub also shows the developer totals for visits to the project and downloads of each release. See [GitHub’s privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

**Google Search.** Google Search Console shows the developer how the website does in Google’s search results. It gives totals, such as which searches the website appeared in and how many people clicked through, by country and type of device. Google counts these on its own results pages and leaves out rare searches, and nothing was added to the website to track visits.

## What is stored

| Where | What |
|---|---|
| Browser sync, shared between your own browsers if you have sync turned on | Preferences, including how translations look and the language you write in, engine order and limits, channel rules, language hints, ignored chatters, chat dictionary (including messages you corrected), Local LLM address, model and prompt |
| This browser only | Google Cloud and Azure keys, usage counts, how many messages were translated, reused or failed today, your answer about online translation, Local only, busy chat backup, DeepL helper permission, the list of prepared languages, downloaded offline packs |
| Memory, until about 30 seconds after GGTranslate last had something to do | Up to 500 recent translations, including of what you typed |
| Memory, until the browser or extension restarts | Response times and error types, the last channel you opened settings from |

**Save file** under **Translation** puts your preferences in a file on your computer. It includes the names in your channel rules and ignored chatters, your corrections and your Local LLM address and prompt. It leaves out your API keys, anything after a question mark in that address, usage counts, **Local only**, **Busy chat backup**, the DeepL helper permission and your answer about online translation. GGTranslate does not send the file anywhere, and reads one only when you choose it.

GGTranslate does not keep a history of chat or of what you type. **Clear** in the toolbar menu resets today’s totals and forgets recent translations. API keys are stored in your browser's extension storage, which is not a password vault, and are sent only to the service they belong to.

You can change or clear preferences and keys in settings. Removing the extension deletes what is stored in that browser. Copies in browser sync are managed by your browser.

## Permissions

| Permission | Why |
|---|---|
| twitch.tv | Read chat and show translations with it. If you turn on **Translate what I type**, also read the chat box and fill it when you ask. |
| Storage | Save your settings |
| Offscreen document | Run the on-device translator and offline packs, which need a hidden page |
| translate.googleapis.com, translation.googleapis.com | Free Google and Google Cloud |
| localhost and 127.0.0.1 | A Local LLM or the DeepL helper on this computer |
| Microsoft's translator, storage.googleapis.com, an address on your own network | Optional. Your browser asks only when you turn on Azure, download an offline pack or enter that server. |

## Limited use

GGTranslate's use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements. Messages and what you type are used only to translate them for you. They are never sold, used for advertising or credit decisions, or read by the developer.

## Changes and questions

Changes to this policy are listed in the [changelog](CHANGELOG.md), and earlier versions stay in the project's history on GitHub. For questions, [open an issue](https://github.com/jayjay181818/GGTranslate/issues). Issues are public, so leave out API keys and personal details.
