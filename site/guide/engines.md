<!-- Choose how to translate Twitch chat · GGTranslate | Compare on-device translation, offline packs, your own AI model, Google, Azure and DeepL for Twitch chat, with what each costs and where messages go. -->
# Choose an engine

An engine is what does the translating. You can use one or several, in any order.

## Compare them

| Engine | Good for | You need | Messages go to |
|---|---|---|---|
| [On-device translator](on-device.md) | Private translation in Chrome | A language pack for each language | Nowhere |
| [Offline packs](offline-packs.md) | 44 languages into English | 11–38 MB per pack | Nowhere |
| [Local LLM](local-llm.md) | Slang and context | A model running in LM Studio, Ollama or similar | Your own server |
| [Free Google](google.md) | Starting straight away | Nothing | Google |
| [Google Cloud](google.md#google-cloud) | Busy chats | An API key | Google |
| [Azure Translator](azure.md) | Busy chats | An API key | Microsoft |
| [DeepL](deepl.md) | People with a paid API plan | A small helper program | DeepL |

## Set the order

Open **Engines** in settings. GGTranslate tries the first engine. If that one can’t handle a message, fails or reaches a limit, the same message goes to the next. Use the arrows to move an engine, **Remove** to stop using it, then save. After a brief fault, GGTranslate tries the message once more before it gives up.

![The engine list with On-device translator first, then Free Google and Google Cloud, each with arrows and a Remove button](images/engines.webp)

A new installation checks whether your browser has its own translator. If it does, that comes first, then Free Google and Google Cloud. If it doesn’t, Free Google comes first. Chrome has one. Helium didn’t when we last checked, in version 159.

## Keep chat off the internet

Nothing goes to Google, Microsoft or DeepL until you agree. If you say no, those engines are skipped and the question stays at the top of **Engines** in case you change your mind.

**Local only**, under **Translation**, is stricter. It also blocks downloads and any Local LLM on another computer. Prepare your languages before you turn it on. Both choices apply to this browser only.

## Use a second engine in busy chats

Free Google has to wait between requests, and an engine on your computer can only do so much at once. **Busy chat backup** lets another engine in your list help:

- After **Free Google**, it takes messages during the wait between requests.
- After **offline packs**, the **on-device translator** or a **Local LLM**, it takes messages that would wait more than about four seconds. In quieter chat, everything stays with your first engine.

It’s off until you choose one under **Engines**, and the backup has to come later in your list than the engine it helps.

> [!IMPORTANT]
> If the backup is an online service, those messages are sent online. A paid service also uses more of your allowance. To keep all chat on your computer, leave this off.

The toolbar menu tells you when chat is faster than your engines.

## Test an engine

Save your changes, open **Usage & tests** and press **Test**. It sends a short greeting to that engine only, and counts towards its limits.

![The engine test page showing a successful Local LLM test with its response time](images/tests.webp)
