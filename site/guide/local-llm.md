<!-- Translate Twitch chat with Ollama or LM Studio · GGTranslate | Connect GGTranslate to your own AI model in LM Studio, Ollama or a similar server. It’s told how Twitch chat works and which game is on. -->
# Local LLM

Use an AI model you run yourself, in LM Studio, Ollama or anything else with an OpenAI-compatible chat server. It’s the best choice for slang, because it’s told how Twitch chat works and which game is on.

## Set it up

1. Load a model and start the server in LM Studio or Ollama.
2. In GGTranslate, open **Engines** and add **Local LLM**.
3. Under its settings, press **Use LM Studio** or **Use Ollama**.
4. Press **Check server** and choose your model. If it says the server refuses browser extensions, see [Let Ollama accept GGTranslate](#let-ollama-accept-ggtranslate).
5. Move the engine where you want it, save, and [test it](engines.md#test-an-engine).

![The Local LLM settings with buttons for LM Studio and Ollama, the server address, the model and the prompt](images/local-llm.webp)

## Pick a model

[Hy-MT3-7B](https://huggingface.co/tencent/Hy-MT3-7B-GGUF) is a good first choice for a graphics card with about 7 GB of free memory. Avoid models that think before they answer, because that’s too slow for chat. The test warns you if yours does.

For a [TranslateGemma](https://ollama.com/library/translategemma) model in Ollama, set **Prompt format** to **TranslateGemma**.

## Keep up with a busy chat

A model translates one message at a time, so a fast chat can leave it behind. If you don’t mind some messages going to another service, choose a [busy chat backup](engines.md#use-a-second-engine-in-busy-chats). It only takes messages that would wait too long.

## Use another computer

1. On the other computer, allow connections from your network. In LM Studio, turn on **Serve on Local Network**.
2. In GGTranslate, enter that computer’s private network or Tailscale address, such as `http://192.168.1.20:1234`.
3. Save, and allow access when your browser asks.

> [!IMPORTANT]
> Messages to a server on an ordinary network aren’t encrypted. Use a network you trust, or an encrypted one such as Tailscale. Public addresses are refused.

## Change the prompt

The default prompt is written for Twitch chat. In your own, `{target}` becomes the language you translate into and `{game}` becomes a sentence about the game being streamed. **Restore default prompt** brings the original back.

## Let Ollama accept GGTranslate

Ollama turns browser extensions away until you allow them. **Check server** tells you when this happens and shows the line you need, with the ID of your copy of GGTranslate. For the Chrome Web Store copy it is:

```
OLLAMA_ORIGINS=chrome-extension://kiohbbhbcbhlidgggckkekihlpccakgg
```

On Windows:

1. Quit Ollama from its icon beside the clock.
2. Open PowerShell and run the line below. If **Check server** showed another ID, use that one.
3. Start Ollama again from the Start menu, then press **Check server** once more.

```
setx OLLAMA_ORIGINS "chrome-extension://kiohbbhbcbhlidgggckkekihlpccakgg"
```

On a Mac, run `launchctl setenv OLLAMA_ORIGINS "chrome-extension://kiohbbhbcbhlidgggckkekihlpccakgg"` in Terminal and restart Ollama. On Linux, or if you already allow other addresses, see [Ollama’s own instructions](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama).
