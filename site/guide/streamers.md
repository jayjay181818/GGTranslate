<!-- Translate Twitch chat in Stream Manager and Mod View | Use GGTranslate in Twitch’s Stream Manager, Mod View and pop-out chat. Read messages in other languages, answer them and check before you moderate. -->
# For streamers and moderators

GGTranslate translates chat on the pages you run a channel from, not only on the channel itself.

## Where it works

| Page | Chat is translated |
|---|---|
| Stream Manager, in the Creator Dashboard | Yes, in the **My Chat** panel |
| Mod View | Yes, in the **Chat** panel |
| Pop-out chat | Yes |
| AutoMod queue, mod actions and whispers | No |
| Chat inside OBS or another app | No, extensions only run in your browser |

There’s nothing to turn on for these pages. If one was open when you installed GGTranslate, refresh it.

## Who sees the translations

Only you. Viewers, other moderators and your stream don’t, unless you share the browser window itself on stream.

If you want everyone in chat to see translations, [add a bot to your channel](translate-twitch-chat.md#use-a-bot-in-your-own-channel) instead.

## Set it up for your channel

- **Say which language to expect.** If many of your viewers write in one language, click the GGTranslate icon and choose it under **If unclear, assume**. [Short messages](chat.md#help-with-short-messages) are then easier to recognise.
- **Ignore your bots.** Add them under [Ignored chatters](chat.md#ignore-someone), so their messages aren’t translated.
- **Keep chat on screen.** Translation pauses while the tab is hidden, the window is minimised or something covers it completely. When you come back, it starts with the ten newest messages.
- **Watch the limits.** A busy chat sends a lot of text. The [on-device translator](on-device.md) and [offline packs](offline-packs.md) have no limit and no bill.

## Before you time someone out

> [!IMPORTANT]
> A translation can be wrong. Slang, jokes and names can come out ruder than they are, or milder.

- Read the original as well. It stays beside the translation unless you turned off **Keep original**.
- Point at the translation to see which language and engine it came from. The wrong language usually means the wrong meaning.
- If you’re not sure, ask someone who speaks the language, or try [another engine](engines.md).

If it gets one of your channel’s own words wrong, [correct it once](corrections.md) and it’s remembered. Corrections are yours, so other moderators need to add them too.

## Answer in their language

Turn on [Translate what I type](typing.md), write your message and pause. Press <kbd>Tab</kbd> to use the translation, then <kbd>Enter</kbd> to send it from your own account. Commands such as `/timeout` are left alone.

GGTranslate never sends a message, deletes one or takes any other action in your channel.
