<!-- Twitch chat not translating? Fix GGTranslate | What to do when Twitch chat isn’t translated, an engine is paused or a translation looks wrong. Start with the GGTranslate icon in your toolbar. -->
# Fix a problem

Start with the GGTranslate icon in your toolbar. If it shows an exclamation mark, click it to see what’s wrong and when it’ll clear.

## Nothing is translated

1. Refresh the Twitch tab. This is needed after installing or updating.
2. Click the GGTranslate icon and check the channel is on.
3. Check the switch at the top of that menu is on. The [keyboard shortcut](chat.md#turn-everything-off-for-a-moment) turns it off too.
4. If it says **Needs your agreement**, answer the question at the top of **Engines**.
5. Open **Usage & tests** and test your engine.

## One message was missed

To see its translation, point at the message and [click the button at its end](chat.md#translate-a-message-that-was-missed).

To find out why it was missed, open **Usage & tests**, then **Would this message translate?**, and paste it in. It tells you whether a filter skipped it. The text isn’t saved or sent anywhere.

![The message checker explaining that a French message was skipped because French is in Languages I read](images/checker.webp)

## Free Google is paused

It reached a limit or Google blocked it. The toolbar panel shows when it’ll try again. For busy chats, add another engine below it, or put [one on your computer](engines.md) first.

## Chat is too fast

If the toolbar menu says chat is faster than your engines, some messages are skipped. Choose a [busy chat backup](engines.md#use-a-second-engine-in-busy-chats), or put a faster engine first.

## The language is wrong or missing

Short messages are easy to misread. Set a [hint for the channel](chat.md#help-with-short-messages). Messages already on screen are checked again.

## What I type isn’t translated

- Check **Translate what I type** is on in the toolbar menu, then pause for a moment after writing.
- If it asks for a language, click the small language button above the chat box.
- [Offline packs](offline-packs.md) only translate into English, and the on-device translator needs [the other direction](on-device.md#prepare-a-language) too.
- If the chat box doesn’t change when you press <kbd>Tab</kbd>, copy the translation instead and open an issue. Twitch may have changed its chat box.

## Local LLM doesn’t answer

- Check the server is running and the model is loaded, then press **Check server**.
- If it’s on another computer, check **Serve on Local Network** is on and that your browser allowed the address.
- If **Check server** says it refuses browser extensions, [let Ollama accept GGTranslate](local-llm.md#let-ollama-accept-ggtranslate).
- After a failed request, GGTranslate waits before it tries again, for up to 15 minutes if the server keeps failing. Your next engine takes over meanwhile. **Retry** in **Usage & tests** skips the wait.
- If it’s slow, choose a smaller model or one that doesn’t think first.

## On-device translator is unavailable

Your browser doesn’t include one, or the pack was removed to free up space. See [On-device translator](on-device.md#what-it-cant-do).

## Still stuck

[Report the problem](https://jayjay181818.github.io/GGTranslate/feedback.html#problem) and say which browser and version you use. You can open an issue on GitHub, or use a short form that needs no account. Issues are public, so leave out API keys and personal details.
