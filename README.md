# GGTranslate

GGTranslate adds English translations to Twitch chat in Chrome. It checks for letters outside plain A–Z, so even `草` or `sí` qualifies. Emoji, punctuation and invisible characters alone are skipped. This simple filter misses languages written entirely with plain A–Z and can pick up English words such as `café`.

## Install or update

1. Download the GGTranslate ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. For a new installation, choose **Load unpacked** and select the folder containing `manifest.json`. For an update, close GGTranslate settings, replace the files in your existing folder and click GGTranslate’s reload icon once.
4. Refresh your Twitch tabs. Click the GGTranslate toolbar icon on Twitch to open settings.

Upgrading from 0.1.0 moves your Google Cloud key to this computer. Enter it separately on other computers. See the [changelog](CHANGELOG.md) for details.

## Choose where messages go

Under **Engine Priority**, select up to three engines in order. If one is unavailable, fails or reaches its limit, GGTranslate can send the message to the next one. **None** leaves a slot empty. Click **Save Settings** to apply changes.

- **Fresh installations** try free Google first, then Google Cloud if a key is configured. The third slot is empty.
- **Existing installations** keep their engine order. If you used the defaults in 0.1.0 or 0.2.0, Local LLM stays third on that installation. Set that slot to **None** to remove it.
- **For local translation only**, select **Local LLM**, **None**, **None**. Engine choices sync across browsers. Check the address and model on each computer.

Switching off or changing engine settings cancels queued messages, waits and active requests. It prevents further fallback. A request already sent to a provider cannot be recalled and may still count towards your limits.

### Free Google Translate

The unofficial Google endpoint can change or stop working. Defaults are 99 attempts per rolling hour, 1,000 per local day and 12 per minute. A zero hourly or daily limit disables it. HTTP 403, 429 and 503 responses, redirects and HTML block pages trigger a 15-minute pause. Refused attempts count.

### Google Cloud

Enter a Cloud Translation API key in settings. The key and usage counts stay in this browser profile. GGTranslate reserves characters before sending and stops if it cannot save the count. Defaults are 50,000 characters per local day and 495,000 per month, with the monthly counter using Pacific Time. Set either limit to zero to disable this engine.

Other devices and applications can share the same Google billing allowance. Check [Google’s pricing](https://cloud.google.com/products/translate/pricing) and [set a project quota](https://docs.cloud.google.com/translate/quotas) to control total use. Google’s daily quota resets at midnight Pacific Time.

### Local LLM

Select **Local LLM** in a priority slot, enter the model name and supply an OpenAI-compatible chat completions URL, such as `http://127.0.0.1:1234/v1/chat/completions`. Only HTTP on `localhost` or `127.0.0.1` is accepted. Redirects are never followed. For Ollama, [allow the extension’s origin](https://docs.ollama.com/faq#how-can-i-allow-additional-web-origins-to-access-ollama) using `OLLAMA_ORIGINS`.

A local request has a 60-second timeout. If the server is unreachable, times out or returns an HTTP error, further local attempts pause for one minute. Truncated completions and unfinished reasoning blocks are withheld.

## Chat behaviour

- Set your translation colour and list ignored logins or display names separated by commas or line breaks. A leading `@` is optional.
- On joining chat, returning to a hidden tab or switching translation back on, GGTranslate checks the ten most recent lines.
- Repeated messages share an in-progress translation or use an in-memory cache of up to 500 results. Busy chats keep up to ten distinct waiting messages and skip stale work.
- If settings or usage cannot be loaded, no translation request is sent for that batch. The next message retries storage. If an error persists, reload the extension and refresh Twitch.

## Development

The Manifest V3 extension uses plain JavaScript. `content.js` watches Twitch, `background.js` handles the queue and network, and `shared.js` supplies defaults and usage helpers to the worker and settings page. Run `node --test "tests/*.test.js"` with Node.js 22 or later. No dependencies or live services are needed for these tests.

## License

[MIT](LICENSE)
