# Install and update

GGTranslate works in Chrome, Helium and other Chromium browsers on a computer. You load it from a folder, so keep that folder somewhere it won’t be moved.

## Install

1. Download the ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the **GGTranslate** folder, the one with `manifest.json` in it.
4. Settings open by themselves. Answer the question about online translation.
5. Refresh any Twitch tabs you already had open.

![GGTranslate asking whether it can send chat online, with a button to agree and a button to say no](images/question.webp "Nothing is sent online unless you agree. You can change your answer later under Engines.")

## Update

1. Close GGTranslate’s settings.
2. Replace the files in your existing folder with the new ones. Keep the same folder, because your browser ties your settings to it.
3. Open `chrome://extensions` and press reload on GGTranslate once.
4. Refresh your Twitch tabs.

Your settings, keys, counts and engine order are kept. The [changelog](https://github.com/jayjay181818/GGTranslate/blob/main/CHANGELOG.md) says what’s new in each version.

If you used a version before 0.9.0, online translation stays on when you update.

## Use your settings on another computer

Chrome can carry your settings over for you. Sign in to the same Google account on both computers and turn on sync, including extensions. GGTranslate then shares your languages, engine order, limits, channel rules and [corrections](corrections.md).

These stay on each computer:

- API keys
- usage counts
- your answer about online translation
- language packs and offline packs

> [!NOTE]
> Sync only works between copies your browser sees as the same extension. A copy loaded from a folder usually counts as a different one on each computer. Helium has no Google sync, so set it up once on each computer.

## Open settings

Click the GGTranslate icon in your toolbar, then **All settings**. Press **Save changes** or <kbd>Ctrl</kbd> <kbd>S</kbd> to apply what you change.
