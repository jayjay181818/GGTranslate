<!-- Translate Twitch chat with Google · GGTranslate | Use Free Google with no setup, or your own Google Cloud key for busy Twitch chats. See how they differ, their limits and what they can cost. -->
# Free Google and Google Cloud

Both use Google Translate. Free Google needs nothing from you but is unofficial. Google Cloud uses your own account and is dependable in busy chats.

## Free Google

There’s no key to enter. It’s an unofficial address that Google could change or block at any time, so GGTranslate goes gently:

- up to 99 requests an hour and 1,000 a day
- at least five seconds between requests, and longer after a burst of 20
- a 15-minute pause if Google blocks a request

Each request can carry up to 40 waiting messages. You can change these numbers under **Engines**, but a higher hourly limit makes a block more likely.

## Google Cloud

1. In your own Google Cloud project, [turn on billing](https://docs.cloud.google.com/billing/docs/how-to/modify-project). Google needs it even if you stay inside the free allowance, and refuses every request without it.
2. Turn on [Cloud Translation](https://cloud.google.com/translate) and create an API key.
3. Restrict the key to the Cloud Translation API, and set a quota there too.
4. In GGTranslate, open **Engines**, then **Google Cloud**, and paste the key.
5. Save, and [test it](engines.md#test-an-engine).

![The Google Cloud settings with a box for the key, Google’s translation notice and daily and monthly limits](images/google-cloud.webp)

The key stays in this browser. GGTranslate stops at 50,000 characters a day and 495,000 a month unless you change that. Check [Google’s prices](https://cloud.google.com/products/translate/pricing) for your account, and see [Limits and costs](limits.md).

## Google’s badge

Google asks for its “translated by Google” badge beside its translations. GGTranslate shows it on the newest message Google translated, so it doesn’t fill the chat.
