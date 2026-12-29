const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read, createWorld, startBackground } = require('./helpers');

const only = (engine) => ({ priority1: engine, priority2: 'none', priority3: 'none' });
async function send(world, worker, text = 'こんにちは') {
  const pending = worker.translate(text);
  await world.run();
  return pending;
}

const shared = vm.createContext({ URL });
for (const file of ['text.js', 'languages.js', 'shared.js']) vm.runInContext(read(file), shared);
const run = (name, ...args) => vm.runInContext(name, shared)(...args);
const PC = 'http://100.101.102.103:1234/v1/chat/completions';
const ORIGIN = 'http://100.101.102.103/*';

test('only this computer and private or Tailscale addresses are accepted', () => {
  for (const host of ['10.0.0.5', '172.16.0.1', '172.31.255.1', '192.168.1.20', '100.64.0.1', '100.127.9.9', 'desktop.tail1234.ts.net', 'desktop.local']) {
    assert.ok(run('isAllowedLocalUrl', `http://${host}:1234/v1`), host);
    assert.ok(run('isNetworkServer', `http://${host}:1234/v1`), host);
  }
  for (const host of ['localhost', '127.0.0.1']) {
    assert.ok(run('isAllowedLocalUrl', `http://${host}:1234/`));
    assert.equal(run('isNetworkServer', `http://${host}:1234/`), false);
  }
  for (const url of ['http://8.8.8.8', 'http://172.15.0.1', 'http://172.32.0.1', 'http://100.63.0.1', 'http://100.128.0.1', 'http://192.169.1.1',
    'http://10.example.org', 'http://192.168.1.20.example.org', 'http://ts.net.example.org', 'http://example.org', 'http://desktop',
    'https://192.168.1.20', 'http://user:pass@192.168.1.20', 'http://192.168.1.20@example.org', 'ftp://10.0.0.1', '', 'nonsense']) {
    assert.equal(run('isAllowedLocalUrl', url), false, url);
  }
});

test('a short server address is completed and a full one is kept', () => {
  for (const text of ['http://100.101.102.103:1234/v1', ' 100.101.102.103:1234 ', 'http://100.101.102.103:1234/', 'http://100.101.102.103:1234/v1/']) {
    assert.equal(run('completeLocalUrl', text), PC);
  }
  assert.equal(run('completeLocalUrl', 'localhost:1234'), 'http://localhost:1234/v1/chat/completions');
  assert.equal(run('completeLocalUrl', 'http://localhost:1234/custom/chat'), 'http://localhost:1234/custom/chat');
  assert.equal(run('completeLocalUrl', '  '), '');
});

test('a network server is contacted only while this device allows its exact address', async () => {
  const world = createWorld({ sync: { ...only('local'), localUrl: PC } });
  const worker = startBackground(world, () => ({}));
  assert.match((await send(world, worker)).error, /allow access to your server/);
  worker.permit('http://192.168.1.20/*', true);
  assert.match((await send(world, worker)).error, /allow access to your server/);
  assert.equal(worker.requests.length, 0);
  worker.permit(ORIGIN, true);
  assert.ok((await send(world, worker)).success);
  assert.equal(worker.requests[0].url, PC);
  assert.equal(worker.requests[0].options.redirect, 'manual');
  worker.permit(ORIGIN, false);
  assert.match((await send(world, worker, '別のメッセージ')).error, /allow access to your server/);
  assert.equal(worker.requests.length, 1);
});

test('access survives a restart, and Local only blocks a server on another computer', async () => {
  const world = createWorld({ sync: { ...only('local'), localUrl: PC } });
  world.origins = [ORIGIN];
  const worker = startBackground(world, () => ({}));
  assert.ok((await send(world, worker)).success);
  await worker.setLocal({ offlineOnly: true });
  assert.match((await send(world, worker, '別のメッセージ')).error, /Local only/);
  assert.match((await worker.send({ type: 'engine_test', engine: 'local' })).error, /Local only/);
  assert.equal(worker.requests.length, 1);
  await worker.set({ localUrl: 'http://127.0.0.1:1234/v1/chat/completions' });
  assert.ok((await send(world, worker, '別のメッセージ')).success);
});
