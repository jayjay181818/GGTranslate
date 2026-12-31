<!-- Translate Twitch chat with Chrome’s built-in translator | Set up Chrome’s built-in translator for Twitch chat in GGTranslate. It’s private, has no request limit and works once you’ve prepared each language. -->
# On-device translator

Chrome has a translator built in. It’s private, has no request limit and works for many languages, once you’ve prepared each one.

## Prepare a language

1. Open **Engines**, then **On-device translator**.
2. Choose a language you often see in chat.
3. Press **Prepare pack** and wait for the ready message. Your browser may download the pack.
4. If it isn’t your first engine yet, press **Use On-device translator first**.
5. Repeat for other languages.

![The On-device translator settings with a language menu and a Prepare pack button](images/on-device.webp)

To use it for [what you type](typing.md), tick the box about that before you press **Prepare pack**. It prepares the other direction too. For Chinese, that covers both Simplified and Traditional.

Chat never starts a download by itself. If you change the language you translate into, prepare the pairs again.

## What it can’t do

- It only handles languages you’ve prepared. Others go to your next engine.
- It needs to know which language a message is in. Very short messages can be too unclear. A [language hint](chat.md#help-with-short-messages) for the channel helps.
- Your browser can remove a pack to free up space. Prepare it again if that happens.

If it says it’s unavailable, your browser doesn’t include a translator. Use [Offline packs](offline-packs.md) or a [Local LLM](local-llm.md) instead.
