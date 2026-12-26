# GGTranslate guide

Everything GGTranslate can do, and how to set up each engine. For a quick start, see the [README](../README.md). For what is sent where, see the [privacy policy](../PRIVACY.md).

- [Install or upgrade](#install-or-upgrade)
- [Quick controls](#quick-controls)
- [Choose where chat goes](#choose-where-chat-goes)
- [Engine setup](#engine-setup): [Free Google](#free-google), [Offline packs](#offline-packs), [On-device translator](#on-device-translator), [Azure](#azure-translator), [Google Cloud](#google-cloud), [Local LLM](#local-llm-and-translategemma), [DeepL](#deepl-through-the-optional-helper)
- [Limits and batching](#limits-and-batching)
- [Chat rules](#chat-rules)

## Install or upgrade

1. Download the ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and extract it.
2. In Helium or Chrome, open `chrome://extensions` and enable **Developer mode**.
3. For a new installation, choose **Load unpacked** and select the **GGTranslate** folder containing `manifest.json`. For an update, close old settings, replace the files in your existing folder and click the extension’s reload icon **once**. Keeping the same folder preserves the extension ID and device settings.
4. Refresh Twitch tabs. Click the GGTranslate toolbar icon on any page and select **All settings** to open the settings tab. **Save changes** or Ctrl+S applies your choices.

Upgrades retain the existing order, keys, usage and limits. The old default third engine, Local LLM, remains active on devices upgraded from 0.1.0 or 0.2.0 unless you removed it. An old synced Google key moves to this profile only. See the [changelog](../CHANGELOG.md) for details.

## Quick controls

Click the toolbar icon to see whether an engine is ready and, for Free Google, how many requests are left this hour. An **!** on the icon means nothing can translate. The panel explains why and, for a limit or pause, when it ends. On a Twitch channel or replay, **Translate #channel** changes that channel’s rule immediately, preserving the rest of your allow or exclude list. The global translation switch still takes precedence. Select **Auto-detect** to remove a language hint.

A channel hint supplies a source language for otherwise ambiguous text, such as short Japanese messages. It does not override a confident detection, language exclusions or the plain Latin switch. A hint for a language with its own script is ignored for lines written only in Latin letters. It is most useful with the on-device translator or TranslateGemma. An online engine can still detect the source independently.

## Choose where chat goes

On a new installation, GGTranslate checks whether your browser has its own translator. If it does, **On-device translator** is first, then **Free Google** and **Google Cloud**. If it doesn’t, **Free Google** is first and **Google Cloud** is second. Google Cloud requires a key. The target is English. An upgrade keeps the order you had.

Nothing is sent to Google, Azure or DeepL until you press **I agree, translate online**. After a new installation, settings open and ask. If you say no, those engines are skipped on this device and the question stays at the top of **Engines**, so you can change your mind. Upgrading from a version before 0.9.0 keeps online translation on.

A new engine is added at the end. Under **Engines**, use the up and down arrows to move it, or **Remove** to exclude it. An unavailable engine, a failed request or a limit can send the same text to the next configured engine. A successful translation ends the process.

- **Helium.** The tested Helium 159 build supports the local language filter. Its on-device Translator API was unavailable. A new installation starts with Free Google. Put **Offline packs** first for Japanese and Korean. Azure or Google Cloud give shorter waits for other languages in busy chats.
- **Chrome.** Prepare the languages you see most under **Engines → On-device translator**. After an upgrade, add that engine and move it to the top first. A language you have not prepared goes to your next engine.
- **Local only.** This switch is specific to this device. It blocks Google, Azure and the DeepL helper, including their test buttons. It leaves offline packs, installed browser packs, the local dictionary and your configured loopback LLM available. Download packs first and use a server you trust. GGTranslate cannot control whether another program forwards text online.
- **Busy chat backup.** Off by default. Under **Engines**, put Free Google first and choose one of your other selected engines as the backup. While waiting for the next Free Google time slot, GGTranslate can send eligible text to that engine. A local model works beside Free Google, one message at a time. A backup is skipped if its last response took longer than waiting would. This can send messages online and increase paid usage. The choice stays on this device. Limits, Local only and the usual order on failures still apply. Set it to **Off** to return to normal spacing.
- **Check filters.** In **Usage & tests**, expand **Would this message translate?** to try an example against the current filters, dictionary and any current channel hint. This check does not save the text or contact a translation provider. It cannot guarantee a working engine or remaining quota.
- **Usage & tests.** Save changes, choose a test language and press **Test**. A fixed sample greeting goes only to that engine and counts towards its limits. A paused engine can be retried here, except during a Free Google block. Last response times and attempts cover the current browser session.

Disabling translation, changing a route or switching on Local only cancels pending work. Already dispatched requests may still count. Counters apply to this browser profile. Other apps and profiles can share your provider allowance. Set provider-side budgets or quotas as well.

## Engine setup

### Free Google

This unofficial Google Translate endpoint needs no API key and can change or stop working. Defaults are 99 attempts per rolling hour, 1,000 per local day and 12 per minute. Requests are at least five seconds apart at this speed. After a burst of 20, they are spread out so the hourly cap lasts the whole hour, about 46 seconds apart by default. A higher hourly cap shortens that wait but makes a block more likely. Caps below 80 are used up without spreading. Blocks, redirects and HTML error pages cause a 15-minute pause. Refused attempts count. Each request carries up to 40 waiting messages, up to 5,000 characters in total.

### Offline packs

These translate Japanese and Korean into English on your computer, in any supported browser. There is no key or request limit.

1. Open **Engines → Offline packs** and choose **Download** beside a language. Each is about 38 MB, or 55 MB once unpacked.
2. Your browser asks for access to storage.googleapis.com, where Mozilla publishes its translation models. GGTranslate gives this access up when the download ends. Files that don’t match their expected checksum are rejected.
3. Add **Offline packs**, move it to the top and save. Messages in other languages, or too short to identify, go to your next engine. A toolbar language hint helps with short Japanese messages.

Quality is good for ordinary sentences and weaker for slang. Common laughter and stream phrases have fixed translations. The engine can use up to about 800 MB of memory while translating and releases it after two quiet minutes. If both languages appear in a chat, it switches between them, which takes about a quarter of a second. Use **Remove** to delete a pack.

The engine is [Bergamot](https://github.com/browsermt/bergamot-translator), with models from [Mozilla’s Firefox Translations project](https://github.com/mozilla/translations). Both use the Mozilla Public License 2.0. See [offline/NOTICE.md](../offline/NOTICE.md). GGTranslate is not affiliated with Mozilla.

### On-device translator

Open **Engines → On-device translator** in a [supported desktop browser](https://developer.chrome.com/docs/ai/translator-api). Select a source language for your target and click **Prepare pack**. Wait for the ready message. Repeat for other source languages and when changing target. Preparation may download a model. Only explicit preparation can initiate a pack download. If Local only is on, you can confirm an already available pack.

Chat uses a prepared pair when it recognises the source language. Unknown or unsupported pairs skip to the next configured engine. A browser can evict a pack to reclaim space. Prepare it again if needed.

### Azure Translator

Add **Azure Translator** and click **Allow Azure** to grant access to Microsoft’s endpoint. Enter a Translator key and, for regional or multi-service resources, the resource region (for example `uksouth`). Leave it blank for a global single-service resource. Save and test.

Defaults are 100,000 characters per local day and 1,990,000 per UTC calendar month. These are GGTranslate’s own counters. Check your [Azure pricing and resource limits](https://azure.microsoft.com/en-us/pricing/details/translator/) and [authentication requirements](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/authentication).

### Google Cloud

[Google Cloud Translation](https://cloud.google.com/translate) uses Google Translate through your own account. Enter a Cloud Translation Basic key. Defaults are 50,000 characters per local day and 495,000 per month, with the monthly counter using Pacific time. Google’s daily quota resets at midnight Pacific time. Check [Google’s pricing](https://cloud.google.com/products/translate/pricing) and [project quotas](https://docs.cloud.google.com/translate/quotas).

### Local LLM and TranslateGemma

1. Start an OpenAI-compatible chat completions server. For LM Studio the usual URL is `http://127.0.0.1:1234/v1/chat/completions`. For Ollama use `http://127.0.0.1:11434/v1/chat/completions`. For a server on another of your computers, use its private network or Tailscale address, such as `http://192.168.1.20:1234`, and turn on **Serve on Local Network** in LM Studio. Your browser asks for access to that address. Messages are not encrypted on an ordinary network. Public addresses, HTTPS and redirects are rejected.
2. Add **Local LLM** and choose **Use LM Studio** or **Use Ollama**, or enter a custom address. **Check server** reads only the server’s /v1/models endpoint. Select an available chat model or type its identifier. A listed model may still need to load. If Ollama rejects the browser origin, [allow your extension’s origin](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama).
3. For general models use **Chat completions**. The default system prompt is written for Twitch chat. You can replace it. `{target}` stands for the selected language and `{game}` for a sentence about the game being streamed. **Restore default prompt** brings the original back. [Hy-MT3-7B](https://huggingface.co/tencent/Hy-MT3-7B-GGUF) is a good first choice for a graphics card with about 7 GB of free memory. For a compatible [Ollama TranslateGemma](https://ollama.com/library/translategemma) model choose **TranslateGemma** and use its identifier, such as `translategemma:4b`. This preset uses a single user message and requires a recognised source language.
4. Move the engine into place, save and test. The test warns you if the model thinks before it answers, because that is slow for chat. Use **Local only** if you want to block online fallbacks. It also blocks a server on another computer.

No language model is bundled. The local timeout is 60 seconds. After connection, timeout or HTTP failures, further attempts pause for one minute. Truncated completions and unfinished reasoning blocks are withheld.

### DeepL through the optional helper

DeepL [does not support direct browser calls](https://developers.deepl.com/docs/best-practices/cors-requests). The bundled Node.js helper forwards text to the paid DeepL endpoint and keeps the API key outside the extension. It **sends chat online**. Use an appropriate paid API account and review [DeepL’s terms](https://www.deepl.com/en/pro-license) before enabling it. The Developer plan disallows processing personal data, which chat may contain.

1. Install Node.js 22 or later. In **Engines → DeepL**, copy your extension ID. This identifies the browser origin the helper accepts.
2. In a terminal opened in the GGTranslate folder, provide the paid key as the `DEEPL_AUTH_KEY` environment variable for the helper process. Keep secrets out of files, command arguments and shell history. This PowerShell 7 example prompts for the key without displaying it.

```powershell
$extensionId = Read-Host 'GGTranslate extension ID'
$env:DEEPL_AUTH_KEY = Read-Host 'DeepL API key' -MaskInput
try {
    node .\tools\deepl-helper.cjs $extensionId
} finally {
    Remove-Item Env:DEEPL_AUTH_KEY -ErrorAction SilentlyContinue
}
```

3. Keep that terminal open. The helper listens on `127.0.0.1:17863`, accepts translation requests from that extension origin and sends only the text array and target code to DeepL. Local processes can imitate a browser origin, so run it only on a trusted computer. Stop it with Ctrl+C.
4. Enable **Allow the DeepL helper on this device**, add DeepL, set a total character cap, save and test. The default cap of 100,000 characters is cumulative. It does not reset automatically or when a key changes. Raise it deliberately if your account permits more.

### Limits and batching

Set an hourly, daily, monthly or total cap to zero to turn off the associated engine. GGTranslate reserves quota before dispatch and stops that engine if the write fails. For conservative counting it uses JavaScript string lengths, so some characters may count twice. The counters are estimates, not a billing statement.

Free Google, Google Cloud and Azure can group up to 40 waiting messages and 5,000 characters when they reach the same provider. DeepL groups up to ten. Each message has its own entry. Batching saves round trips. Providers still count the text. A response with the wrong number of entries is rejected. Offline packs also take up to 40 messages at a time. The on-device translator and local models translate individual messages.

## Chat rules

- **Language detection.** With an English target, a letter outside plain A–Z qualifies, including a single character such as `草`. **Detect plain Latin text** adds phrases like `hola amigos`. It is on for new installations, while an upgrade keeps its earlier choice. Likely English, text faces and single plain words are skipped on your device. An unclear line, including some English, can go to your engine. If Google, Azure or DeepL reports a language you already read, its translation is hidden. Other targets also check English. The extension uses local script and phrase rules, Chromium’s detector and an installed browser detector where available. Short and mixed messages can be ambiguous. **Languages I read** skips recognised languages, and the target language is skipped automatically.
- **Channels & chat.** Open the toolbar button from Twitch to toggle that channel, or use **All except listed** or **Only listed** with comma- or line-separated logins. With a nonempty list, unknown channels wait for identification. Only listed with an empty list translates no channels. Add ignored logins or display names with optional `@` prefixes.
- **Chat dictionary.** Enable matching for a chosen target language. Enter one `phrase = translation` per line, for example `8888 = applause`. The whole message must match, ignoring case. Dictionary matches avoid network requests. To correct a translation, click it in chat, type the right one and press Enter. That exact message then uses your version, and the dictionary is turned on.
- **Visibility.** Joining or returning to a chat checks the ten most recent rows. Hidden tabs cancel pending work. Repeats share requests and up to 500 answers are kept in worker memory. The queue keeps the 40 newest messages, or ten when the next engine translates one at a time, and stops starting attempts after one minute. Excess messages can be dropped. Busy chat backup requires explicit selection.
- **Display.** Choose a translation colour and whether to show engine names. Google’s own badge appears on the newest message it translated, as its rules require. The default pink is darker on Twitch’s light theme. Hover over a translation to see the engine, response time and wait before the successful attempt, or cache status.
- **Interruptions.** A temporary notice explains a provider failure, including when a pause or hourly or daily limit clears. Save a corrected engine setup to retry recent failed lines. After an update, refresh open Twitch tabs when asked. Rows that disappear or change release their pending requests. Work that has already reached a provider may still count.
