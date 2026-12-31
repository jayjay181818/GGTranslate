<!-- Common questions about translating Twitch chat · GGTranslate | Does it work on a phone, in Edge or on Kick? Is it free? Can the streamer see it? Short answers about translating Twitch chat with GGTranslate. -->
# Common questions

Short answers, with links to more.

## Is it free?

Yes. There are no adverts, no account and nothing to buy. Google Cloud, Azure and DeepL can charge you if you choose to use them, so GGTranslate [stops at a limit you set](limits.md).

## Does it work on a phone or tablet?

No. Twitch’s own app can’t run extensions, and neither can Chrome on a phone. A few Android browsers can, but GGTranslate isn’t made for them. See [other ways to translate a message](translate-twitch-chat.md#translate-one-message-or-use-a-phone).

## Which browsers does it work in?

It’s tested in Chrome, Microsoft Edge and Helium. Brave, Opera and Vivaldi are built on the same base and can use the Chrome Web Store, but we haven’t tested it there.

There’s no version for Firefox or Safari.

## Does it work on Kick or YouTube?

No, only on Twitch. It covers Twitch’s own chat and [7TV](https://7tv.app)’s.

## Does it work in pop-out chat and replays?

Yes. It translates live chat, pop-out chat and the chat beside a replay. It also works in [Stream Manager and Mod View](streamers.md). Chat that’s shown inside another website isn’t translated.

## Can the streamer or other viewers see the translations?

No. They’re only on your screen. GGTranslate never posts in chat, and a message you [write with its help](typing.md) is only sent when you press <kbd>Enter</kbd>.

## Who can see the chat I translate?

That depends on the engine you choose. [On-device translation](on-device.md) and [offline packs](offline-packs.md) keep it on your computer. Online engines send the message text to Google, Microsoft or DeepL, and only after you agree. There’s no GGTranslate server, so the developer never sees it. The [privacy policy](https://jayjay181818.github.io/GGTranslate/privacy.html) has the details.

## Which languages can it translate?

You can translate into any of 45 languages, including Spanish, Portuguese, German, French, Japanese, Korean, Russian and both Simplified and Traditional Chinese. [Offline packs](offline-packs.md) only translate into English.

GGTranslate’s own menus are in English, Spanish, Brazilian Portuguese, German, French, Japanese and Korean. They follow your browser’s language.

## Why wasn’t a message translated?

It’s usually on purpose. Links, commands, emotes, single words and languages you read are skipped. You can [translate it with one click](chat.md#translate-a-message-that-was-missed), [find out why it was missed](problems.md#one-message-was-missed), or see [what to do when nothing is translated](problems.md#nothing-is-translated).

## Why is a translation wrong?

Chat is short and full of slang, which is hard for any translator. Click the translation to [correct it](corrections.md), or try [another engine](engines.md).

## Can I use my own AI model?

Yes. GGTranslate works with LM Studio, Ollama and other servers of the same kind, on [your own computer or network](local-llm.md).

## How do I remove it?

Right-click its icon in your toolbar and choose **Remove from Chrome**. This also deletes its settings and language packs. A page then asks what went wrong. It doesn’t open if you said no to online translation or use **Local only**.
