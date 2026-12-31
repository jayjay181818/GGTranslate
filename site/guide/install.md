<!-- Install GGTranslate, a Twitch chat translator for Chrome | Add GGTranslate to Chrome, Helium or another Chromium browser from the Chrome Web Store or a ZIP. Then keep it up to date and sync your settings. -->
# Install and update

GGTranslate works in Chrome, Helium and other Chromium browsers on a computer. The Chrome Web Store is the easiest way to get it, and that copy updates by itself.

## Install

1. Open [GGTranslate in the Chrome Web Store](https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=website&utm_medium=referral&utm_campaign=install-guide) and choose **Add to Chrome**.
2. Settings open by themselves. Answer the question about online translation, then tick any other languages you read.
3. Refresh any Twitch tabs you already had open.
4. Click the puzzle piece in your browser’s toolbar and pin GGTranslate, so its button stays in view.

![GGTranslate asking whether it can send chat online, with a button to agree and a button to say no](images/question.webp "Nothing is sent online unless you agree. You can change your answer later under Engines.")

## Update

Your browser updates the store copy for you. Refresh your Twitch tabs afterwards.

Google checks each update before it reaches the store, so the store can be a version behind the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest). The [changelog](https://github.com/jayjay181818/GGTranslate/blob/main/CHANGELOG.md) says what’s new in each version.

Your settings, keys, counts and engine order are kept. If you used a version before 0.9.0, online translation stays on when you update.

## Install from a ZIP

Use this if you want a new version before it reaches the store. You load it from a folder, so keep that folder somewhere it won’t be moved.

1. Download the ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the **GGTranslate** folder, the one with `manifest.json` in it.
4. Settings open by themselves. Answer the question about online translation.
5. Refresh any Twitch tabs you already had open.

A ZIP copy doesn’t update by itself. To update it:

1. Close GGTranslate’s settings.
2. Replace the files in your existing folder with the new ones. Keep the same folder, because your browser ties your settings to it.
3. Open `chrome://extensions` and press reload on GGTranslate once.
4. Refresh your Twitch tabs.

> [!IMPORTANT]
> Your browser treats a ZIP copy and the store copy as two different extensions, so settings, keys and offline packs don’t move between them. To switch, [save your settings to a file](#move-your-settings-with-a-file) and load it in the new copy. Then turn off the old one so chat isn’t translated twice. Removing a copy deletes its settings.

## Use your settings on another computer

Chrome can carry your settings over for you. Install GGTranslate from the Chrome Web Store on both computers. Sign in to the same Google account on both and turn on sync, including extensions. GGTranslate then shares your languages, engine order, limits, channel rules and [corrections](corrections.md).

These stay on each computer:

- API keys
- usage counts
- your answer about online translation
- language packs and offline packs

> [!NOTE]
> Sync only works between copies your browser sees as the same extension, such as two store copies. A copy loaded from a folder usually counts as a different one on each computer. Helium has no Google sync, so use a file instead.

## Move your settings with a file

1. In the old browser, open **Translation** in settings and press **Save file**, near the end of the page.
2. In the new one, open the same page, press **Choose file** and pick that file.
3. Look through your settings, then press **Save changes**. Nothing changes until you do.

The file has your languages, engine order, limits, channel rules, ignored chatters, corrections and Local LLM settings. It leaves out your API keys and the choices that stay on one device: **Local only**, **Busy chat backup**, the DeepL helper and your answer about online translation. Set those again, and download your language packs again too.

![The settings file panel, with a button to save a file and a button to choose one](images/settings-file.webp)

It stays on your computer unless you share it. Anyone who opens it can read the names and corrections in it.

## Open settings

Click the GGTranslate icon in your toolbar, then **All settings**. Press **Save changes** or <kbd>Ctrl</kbd> <kbd>S</kbd> to apply what you change.
