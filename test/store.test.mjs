import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { buildStore } from '../scripts/build-store.mjs';
import { startBridge, readToken } from '../src/bridge.mjs';

test('Store build pairs once without a bundled secret and reconnects on restart', {timeout: 45000}, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'mesh-store-'));
  const config = pathToFileURL(join(temp, 'connection.json'));
  let context, bridge;
  t.after(async () => {
    await context?.close();
    await bridge?.close();
    await rm(temp, {recursive:true,force:true});
  });
  const dir = await buildStore(temp);
  assert.ok(!(await readdir(dir)).includes('connection.json'));
  const manifest = JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
  assert.equal(manifest.key, undefined);
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.equal(manifest.action.default_popup, 'popup.html');
  for (const [size, file] of Object.entries(manifest.icons)) {
    const bytes = await readFile(join(dir,file));
    assert.equal(bytes.readUInt32BE(16), Number(size));
    assert.equal(bytes.readUInt32BE(20), Number(size));
  }
  const token = await readToken();
  await writeFile(config, JSON.stringify({ token }));
  bridge = await startBridge(0, config);
  const port = bridge.port;
  const endpoint = 'http://127.0.0.1:' + port;
  const headers = {authorization: 'Bearer ' + token};
  const getCode = async () => (await (await fetch(endpoint + '/pair', {method:'POST', headers})).json()).code;
  const status = async () => (await fetch(endpoint + '/status', {headers})).json();
  assert.equal((await fetch(endpoint + '/pair', {method:'POST'})).status,403);
  const expired = await getCode();
  const valid = await getCode();
  for (const file of ['manifest.json', 'worker.js', 'connect.js']) {
    const path = join(dir, file);
    const original = await readFile(path, 'utf8');
    assert.ok(!original.includes(token));
    await writeFile(path, original.replace('127.0.0.1:48237','127.0.0.1:' + port));
  }
  const launch = () => chromium.launchPersistentContext(join(temp,'profile'), {
    channel: 'chromium', args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  });
  context = await launch();
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const options = new URL('connect.html', worker.url()).href;
  // The install handler opens this page itself. Navigating another blank
  // tab concurrently can race Chrome's openOptionsPage().
  // Chrome can reuse its initial tab and emit no new 'page' event. Inspect
  // committed URLs, including tabs which were blank at creation time.
  const findOptions = () => context.pages().find(tab => tab.url() === options);
  for (let i = 0; i < 150 && !findOptions(); i++) await sleep(100);
  const page = findOptions();
  assert.ok(page, 'The install handler did not open the connection page');
  await page.getByText('Нужен код', {exact:true}).waitFor();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height:800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.locator('#code').fill(expired);
  await page.locator('button').click();
  await page.getByText(/Не удалось подключиться/).waitFor({timeout:6000});
  assert.equal((await status()).browserConnected,false);
  await page.locator('#code').fill(valid);
  await page.locator('button').click();
  await page.getByText('Подключено',{exact:true}).waitFor({timeout:6000});
  assert.ok((await status()).browserConnected);
  assert.equal((await fetch(endpoint + '/pair', {method:'POST',headers})).status,409);
  const stored = JSON.parse(await readFile(config,'utf8'));
  assert.notEqual(stored.storePair.token,token);
  assert.equal(stored.token,token);
  await context.close();
  await bridge.close();
  bridge = await startBridge(port,config);
  context = await launch();
  // Chrome can restore the settings tab itself during profile startup.
  const again = findOptions() ?? await context.newPage();
  if (again.url() !== options) await again.goto(options, { waitUntil: 'commit' });
  await again.getByText('Подключено',{exact:true}).waitFor({timeout:8000});
  assert.ok((await status()).browserConnected);

  const panel = async () => {
    const popup = await context.newPage();
    await popup.setViewportSize({ width:376, height:600 });
    await popup.goto(new URL('popup.html',options).href);
    return popup;
  };
  const popup = await panel();
  await popup.getByRole('heading', { name:'Подключено' }).waitFor({timeout:5000});
  assert.equal(await popup.locator('#address').textContent(), '127.0.0.1:' + port);
  assert.ok(await popup.evaluate(() => document.body.scrollHeight <= 600 && document.body.scrollWidth <= 376));
  assert.equal(await popup.locator('#version').textContent(), 'v' + manifest.version);
  assert.equal(await popup.locator('#diary').getAttribute('href'), 'https://school.mos.ru/diary/schedules');
  assert.ok(!(await popup.locator('body').textContent()).includes(stored.storePair.token));
  // Only the toolbar panel can pause. The pairing page gets read and resume only.
  await again.evaluate(() => chrome.runtime.sendMessage({type:'pause'}).catch(() => undefined));
  assert.ok((await status()).browserConnected);
  await popup.getByRole('button', { name:'Пауза' }).press('Enter');
  await again.getByText('На паузе',{exact:true}).waitFor({timeout:5000});
  assert.equal((await status()).browserConnected,false);
  await context.close();
  context = await launch();
  const reopened = await panel();
  await reopened.getByRole('heading', { name:'На паузе' }).waitFor({timeout:5000});
  assert.equal((await status()).browserConnected,false);
  await reopened.getByRole('button', { name:'Возобновить' }).click();
  await reopened.getByRole('heading', { name:'Подключено' }).waitFor({timeout:5000});
  assert.ok((await status()).browserConnected);
});
