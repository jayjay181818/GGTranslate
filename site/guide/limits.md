<!-- Twitch chat translation limits and costs · GGTranslate | GGTranslate is free, but Google Cloud, Azure and DeepL can charge you. See what counts towards a limit and how to set your own cap. -->
# Limits and costs

GGTranslate is free. Google Cloud, Azure and DeepL can charge you, so GGTranslate counts what it sends and stops at your limit.

## The starting limits

| Engine | Limit |
|---|---|
| Free Google | 99 requests an hour, 1,000 a day |
| Google Cloud | 50,000 characters a day, 495,000 a month |
| Azure Translator | 100,000 characters a day, 1,990,000 a month |
| DeepL | 100,000 characters in total |

If you [translate what you type](typing.md), part of Free Google’s hourly limit is kept for chat. Once 70% of the hour’s requests are used, typing waits if it has already had 30%.

Change the limits in each engine’s settings under **Engines**. A limit of zero turns that engine off. On-device, offline and Local LLM engines have no limit.

## See what you’ve used

Click the GGTranslate icon for today’s totals. **Reused** means the answer was already known, so nothing was sent. For each engine’s limits, open **Usage & tests**.

![Usage bars for Free Google and Google Cloud](images/usage.webp)

> [!WARNING]
> These counts are for this browser only. They don’t include your other computers or apps that use the same account, and they aren’t your bill. Set a budget or quota with the provider as well.

## When counts start again

- Daily counts start again at midnight where you are.
- Google Cloud’s month follows Pacific time, as Google’s does.
- Azure’s month follows UTC.
- DeepL’s count never starts again. Raise the limit when you’re ready.

Sending several messages together saves requests, but every character still counts. If you use more than one computer, share the limit between them.
