// Optional companion process, separate from the MV3 extension. Node 22+.
// Uses only DeepL's paid endpoint. Never expose the key to the browser.
const http = require('node:http');
const PORT = 17863;

function createHelper({ extensionId, apiKey, request = fetch }) {
  if (!/^[a-p]{32}$/.test(extensionId || '')) throw new Error('Supply the GGTranslate extension ID shown in settings.');
  if (!apiKey || apiKey.endsWith(':fx')) throw new Error('Set DEEPL_AUTH_KEY for a suitable paid API account.');
  const origin = 'chrome-extension://' + extensionId;
  return http.createServer(async (req, res) => {
    function reply(status, data = {}) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    }
    if (req.headers.origin !== origin || req.url !== '/translate') return reply(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return reply(204);
    }
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(400);

    let payload;
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 32768) return reply(413);
        chunks.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return reply(400);
    }
    const { text, target_lang, source_lang } = payload || {};
    if (!Array.isArray(text) || !text.length || text.length > 10 || !text.every((s) => typeof s === 'string' && s.length) ||
        text.join('').length > 5000 || typeof target_lang !== 'string' || !/^[A-Z]{2}(-[A-Z]{2,4})?$/.test(target_lang) ||
        (source_lang !== undefined && !/^[A-Z]{2}$/.test(source_lang))) {
      return reply(400);
    }

    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await request('https://api.deepl.com/v2/translate', {
        method: 'POST', signal: controller.signal, redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'DeepL-Auth-Key ' + apiKey },
        body: JSON.stringify({ text, target_lang, source_lang })
      });
      if (!response.ok) return reply(response.status);
      const { translations } = await response.json();
      if (!Array.isArray(translations) || translations.length !== text.length) return reply(502);
      return reply(200, { translations: translations.map(({ text: translated, detected_source_language }) => ({ text: translated, detected_source_language })) });
    } catch {
      if (!res.destroyed) reply(502);
    } finally {
      clearTimeout(timeout);
    }
  });
}

if (require.main === module) {
  try {
    const service = createHelper({ extensionId: process.argv[2], apiKey: process.env.DEEPL_AUTH_KEY });
    delete process.env.DEEPL_AUTH_KEY;
    service.on('error', () => {
      console.error('Could not open the GGTranslate helper port. Is another instance running?');
      process.exitCode = 1;
    });
    service.listen(PORT, '127.0.0.1', () => console.log('GGTranslate DeepL helper ready on this computer. Press Ctrl+C to stop.'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { createHelper };
