<!-- Translate Twitch chat with DeepL · GGTranslate | Use DeepL for Twitch chat in GGTranslate. You need a paid DeepL API plan, Node.js and a small helper program on your computer. -->
# DeepL

DeepL [doesn’t accept requests straight from a browser](https://developers.deepl.com/docs/best-practices/cors-requests), so a small helper program on your computer passes them on. You need a paid DeepL API plan and Node.js 22 or later.

> [!IMPORTANT]
> Check [DeepL’s terms](https://www.deepl.com/en/pro-license) for your plan first. The Developer plan doesn’t allow personal data, which chat can contain.

## Get the helper

The Chrome Web Store copy of GGTranslate doesn’t include the helper. Download the ZIP from the [latest release](https://github.com/jayjay181818/GGTranslate/releases/latest) and extract it. The helper is `deepl-helper.cjs` in its `tools` folder. You don’t need to load that copy into your browser.

If you already use the helper, replace it with the one from version 0.15.0 or later. Older ones don’t pass on which language DeepL found, so messages in **Languages I read** could still be translated.

## Start the helper

1. In GGTranslate, open **Engines**, then **DeepL**, and copy the extension ID.
2. Open PowerShell 7 in the **GGTranslate** folder you extracted and run this. It asks for the ID and your key, and doesn’t show the key.

```
$extensionId = Read-Host 'GGTranslate extension ID'
$env:DEEPL_AUTH_KEY = Read-Host 'DeepL API key' -MaskInput
try {
    node .\tools\deepl-helper.cjs $extensionId
} finally {
    Remove-Item Env:DEEPL_AUTH_KEY -ErrorAction SilentlyContinue
}
```

Keep that window open. Press <kbd>Ctrl</kbd> <kbd>C</kbd> to stop the helper.

On a Mac or Linux, put the key in the `DEEPL_AUTH_KEY` environment variable and run the same `node` command.

## Turn it on

1. In the DeepL settings, turn on **Allow the DeepL helper on this device**.
2. Add **DeepL** to your engine list and set a character limit. The default is 100,000 in total. It never resets by itself.
3. Save, and [test it](engines.md#test-an-engine).

The helper only listens on your own computer, and your key never enters the browser. Another program on the same computer could pretend to be the extension and use it, so only run the helper on a computer you trust.
