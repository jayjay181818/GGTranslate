// Optional integration test using real, previously downloaded Mozilla files.
// Point GGT_PACK_DIR at a directory of the .gz files, then run
// node tests/browser-packs.cjs helium chrome. No network access is needed.
const { launch, root, SLOW } = require('./browser-fixture.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A sentence rather than a greeting or one of the offline slang substitutions.
const questions = {
  sq: 'Kur fillon ndeshja tjetër?', az: 'Növbəti oyun nə vaxt başlayır?', eu: 'Noiz hasiko da hurrengo partida?',
  be: 'Калі пачнецца наступны матч?', bs: 'Kada počinje sljedeća utakmica?', ca: 'Quan comença el proper partit?',
  hr: 'U koliko sati počinje sljedeća utakmica?', gl: 'Cando comeza o seguinte partido?', is: 'Hvenær byrjar næsti leikur?',
  nn: 'Når byrjar den neste kampen?', sr: 'Када почиње следећа утакмица?',
  ar: 'متى تبدأ المباراة القادمة؟', bg: 'Кога започва следващият мач?', zh: '下一场比赛什么时候开始？',
  cs: 'Kdy začne další zápas?', da: 'Hvornår starter den næste kamp?', nl: 'Wanneer begint de volgende wedstrijd?',
  et: 'Millal järgmine mäng algab?', fi: 'Milloin seuraava peli alkaa?', fr: 'Quand commence le prochain match ?',
  de: 'Wann beginnt das nächste Spiel?', el: 'Πότε ξεκινάει ο επόμενος αγώνας;', he: 'מתי מתחיל המשחק הבא?',
  hi: 'अगला मैच कब शुरू होगा?', hu: 'Mikor kezdődik a következő meccs?', id: 'Kapan pertandingan berikutnya dimulai?',
  it: 'Quando inizia la prossima partita?', ja: '次の試合はいつ始まりますか？', ko: '다음 경기는 언제 시작하나요?',
  lv: 'Kad sākas nākamā spēle?', lt: 'Kada prasideda kitos rungtynės?', no: 'Når begynner neste kamp?',
  pl: 'Kiedy zaczyna się następny mecz?', pt: 'Quando começa o próximo jogo?', ro: 'Când începe următorul meci?',
  ru: 'Когда начнётся следующий матч?', sk: 'Kedy sa začne ďalší zápas?', sl: 'Kdaj se začne naslednja tekma?',
  es: '¿Cuándo empieza el próximo partido?', sv: 'När börjar nästa match?', th: 'การแข่งขันนัดต่อไปเริ่มเมื่อไหร่',
  tr: 'Bir sonraki maç ne zaman başlayacak?', uk: 'Коли почнеться наступна гра?', vi: 'Khi nào trận đấu tiếp theo bắt đầu?'
};

async function check(browser, directory) {
  const { page, worker, url, context, errors } = await launch(browser, process.env.GGT_EXTENSION || root);
  try {
    page.setDefaultTimeout(30000 * SLOW);
    await page.goto(url);
    await page.waitForFunction(() => !document.querySelector('#options').disabled);
    await page.click('nav [data-page=engines]');
    await page.click('#config-offline summary');
    const { host, files, names, sources } = await page.evaluate(() => ({
      host: PACK_HOST, files: Object.values(OFFLINE_PACKS).flat(),
      sources: packSources,
      names: Object.fromEntries(packCodes.map((code) => [code, packNames[code]]))
    }));
    assert.deepEqual(sources.sort(), Object.keys(questions).sort());
    assert.equal(Object.keys(names).length, 42);
    const paths = new Map(files.map((file) => {
      const local = path.join(directory, path.basename(file.path));
      assert.equal(fs.statSync(local).size, file.download, file.path);
      return [host + file.path, local];
    }));
    // Only simulate the permission prompt and transport. The extension must
    // unpack, verify, cache and load each file itself under its normal CSP.
    await page.route(host + '**', async (route) => {
      const request = route.request();
      const local = paths.get(request.url());
      assert.ok(local && request.method() === 'GET' && !request.postData());
      assert.ok(!request.headers().cookie && !request.headers().referer);
      paths.delete(request.url());
      await route.fulfill({ path: local, headers: { 'access-control-allow-origin': '*' } });
    });
    await page.evaluate(() => {
      window.hasAccess = false;
      chrome.permissions.request = async ({ origins }) => {
        if (hasAccess || origins.join() !== 'https://storage.googleapis.com/*') throw new Error('Unexpected access');
        window.hasAccess = true;
        return true;
      };
      chrome.permissions.remove = async () => { window.hasAccess = false; return true; };
    });
    for (const [code, name] of Object.entries(names)) {
      await page.fill('#offline-search', name);
      await page.click('#offline-' + code);
      await page.waitForFunction((code) => document.getElementById('offline-' + code).textContent !== 'Cancel', code);
      assert.equal(await page.textContent('#offline-' + code), 'Remove', name + ' ' + await page.textContent('#offline-status'));
      assert.equal(await page.evaluate(() => window.hasAccess), false);
    }
    assert.equal(paths.size, 0);
    await page.fill('#offline-search', '');
    await page.reload();
    await page.waitForFunction(() => !document.querySelector('#options').disabled);
    await page.click('nav [data-page=engines]');
    await page.click('#config-offline summary');
    await page.check('#offline-installed');
    assert.equal(await page.locator('#offline-packs .row:visible').count(), Object.keys(names).length);

    const lines = Object.entries(questions).map(([source, text]) => ({ source, text }));
    const answers = await worker.evaluate((lines) => translateOffline(lines, new AbortController().signal), lines);
    assert.equal(answers.length, lines.length);
    for (const [i, answer] of answers.entries()) {
      assert.match(answer.text, /\bnext\b/i, lines[i].source + ' ' + JSON.stringify(answer));
    }
    await page.fill('#offline-search', 'hrvatski');
    await page.click('#offline-hbs');
    await page.waitForFunction(() => document.querySelector('#offline-status').textContent.includes('removed'));
    assert.equal(await page.locator('#offline-packs .row:visible').count(), 0);
    assert.equal(await page.evaluate(async () => (await storedPacks()).size), Object.keys(names).length - 1);
    assert.equal(await page.evaluate(async () => await readPack('hbs') === null), true);
    assert.equal(await page.textContent('#offline-state'), '41 of 42 packs installed');
    await page.fill('#offline-search', 'beta');
    assert.equal(await page.locator('#offline-packs .row:visible .pack-beta').count(), 2);
    assert.deepEqual(errors, []);
    console.log(browser, Object.keys(names).length, 'packs installed and reloaded,', lines.length,
      'languages translated in one batch, shared pack removed');
  } finally {
    await context.close();
  }
}

(async () => {
  assert.ok(process.env.GGT_PACK_DIR, 'Set GGT_PACK_DIR to the folder containing the compressed pack files.');
  const browsers = process.argv.slice(2);
  for (const browser of browsers.length ? browsers : ['helium', 'chrome']) await check(browser, process.env.GGT_PACK_DIR);
})().catch((error) => { console.error(error); process.exitCode = 1; });
