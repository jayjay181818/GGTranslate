// Optional integration harness. Launch only temporary browser profiles, with
// a synthetic Twitch page and no access to remote providers.
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const output = process.env.GGT_TEST_OUTPUT || path.join(root, 'output', 'playwright');
fs.mkdirSync(output, { recursive: true });

// GGT_SLOW=6 waits six times as long, for a busy computer.
const SLOW = Number(process.env.GGT_SLOW) || 1;

async function launch(name, extension = root, options = {}) {
  const binaries = {
    helium: process.env.HELIUM_PATH || path.join(process.env.LOCALAPPDATA || '', 'imput/Helium/Application/chrome.exe'),
    chrome: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    chromium: process.env.CHROMIUM_PATH
  };
  const branded = name === 'chrome';
  const context = await chromium.launchPersistentContext('', {
    executablePath: binaries[name], headless: true,
    // With the screen asleep, Windows tells browsers to draw once a second. The tests shouldn't wait for that.
    args: ['--no-first-run', '--disable-gpu-vsync', '--disable-frame-rate-limit', ...(options.args || []),
      ...(!options.downloads ? ['--disable-background-networking', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : []),
      ...(branded ? ['--enable-unsafe-extension-debugging'] : ['--disable-extensions-except=' + extension, '--load-extension=' + extension])],
    ignoreDefaultArgs: ['--disable-extensions', ...(options.downloads ? ['--disable-background-networking', '--disable-component-update'] : [])],
    viewport: { width: 1240, height: 910 }, deviceScaleFactor: options.scale
  });
  try {
    if (branded) {
      const session = await context.browser().newBrowserCDPSession();
      await session.send('Extensions.loadUnpacked', { path: extension });
      await session.detach();
    }
    const isExtension = (w) => w.url().endsWith('/background.js');
    const worker = context.serviceWorkers().find(isExtension) ||
      await context.waitForEvent('serviceworker', { predicate: isExtension, timeout: 12000 * SLOW });
    const url = worker.url().replace('background.js', 'popup.html');
    const page = context.pages()[0];
    const errors = [];
    page.setDefaultTimeout(5000 * SLOW);
    context.on('weberror', (event) => errors.push(`${event.page()?.url()}: ${event.error().stack || event.error()}`));
    page.on('pageerror', (e) => errors.push(e.message));
    return { page, url, context, worker, errors };
  } catch (error) {
    await context.close();
    throw error;
  }
}

module.exports = { launch, output, root, SLOW };
