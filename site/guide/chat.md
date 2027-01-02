<!-- Choose which Twitch chats to translate · GGTranslate | Turn GGTranslate on or off for a Twitch channel, ignore bots, skip languages you read and give a channel a language hint for short messages. -->
# Channels and languages

Choose which channels, people and languages are translated.

## Change one channel

Open a Twitch channel and click the GGTranslate icon. Turn **Translate #channel** off or on. It applies at once.

![The toolbar menu on a Twitch channel, with switches for the channel, display and typing, and today’s totals](images/toolbar.webp "The menu also shows which engines are ready. An exclamation mark on the icon means nothing can translate.")

To manage a list, open **Channels & chat** in settings. Choose **All except listed** or **Only listed**, and enter channel names.

## Ignore someone

Add names under **Ignored chatters**, one on each line. It’s useful for bots such as Nightbot.

![The channel rules and ignored chatters settings, with an example channel and two bots](images/channels.webp)

## Skip languages you read

Under **Translation**, open **Languages I read** and tick them. The language you translate into is always skipped.

![The language settings, with the target language, languages to skip and plain Latin detection](images/languages.webp)

**Detect plain Latin text** covers messages such as “hola amigos”, which use the same letters as English. It’s on for new installations. A message that’s hard to place, including some English, can still be sent to your engine.

## Help with short messages

A few letters can be too little to recognise. If a channel’s chat is mostly in one language, click the GGTranslate icon there and choose it under **If unclear, assume**. This helps with phrases shared by Norwegian Bokmål and Nynorsk, for example. Clear evidence in a message takes priority. For an unclear message, online engines are told the language you chose. **Free Google** puts several messages in one request, so it’s only told when they all need the same language.

Bosnian, Croatian and Serbian have separate hints and filters even though they share an offline pack. If a phrase could be any of the three and you already read one of them, GGTranslate skips it. A channel hint can identify which language to use.

## Translate a message that was missed

1. Point at the message with your mouse.
2. Click the small button at its end.

![A French chat message that was skipped, with a small translate button at its end](images/ask.webp)

With the keyboard, press <kbd>Tab</kbd> until you reach the message, and keep going past its name and buttons. The translate button comes next.

This works for languages you read and for messages that a filter skipped. It goes to your engines like any other message, and ahead of the rest. If there’s nothing to show, a short note says why. Links, commands and lines with only emotes have no button, and neither do chatters you ignore.

To hide the button, turn off **Translate a missed message** under **Translation** in settings.

## Turn everything off for a moment

Press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>G</kbd> on Twitch to turn translation off, and again to turn it back on. On a Mac, use <kbd>Option</kbd> instead of <kbd>Alt</kbd>. The switch at the top of the toolbar menu does the same.

To pick other keys, choose **Change** beside **Keyboard shortcut** under **Translation** in settings. If it says **Not set**, something else in your browser already uses those keys.

## Change how translations look

Click the GGTranslate icon to change these at any time. Chat updates at once and nothing is sent again.

- **Show it** puts translations beside or below the message.
- **Keep original** can be turned off to show only the translation. Names, emotes and links stay.
- **Language badge** adds a small flag and code for the message’s language.

![Chat with each translation on its own line below the message, with a flag and language code](images/below.webp)

Under **Translation** in settings you can also pick a colour and show engine names. Point at any translation to see its language, its engine and how long it took.

## Which messages are translated

When you open a chat, GGTranslate starts with the ten newest messages, then follows along. In a very fast chat, the oldest waiting messages are dropped to keep up, and the toolbar menu says so. A [busy chat backup](engines.md#use-a-second-engine-in-busy-chats) helps. Nothing is translated while the tab is hidden.
