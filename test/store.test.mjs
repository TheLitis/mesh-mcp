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
  for (const asset of ['brand.png', 'icons/brand.png']) {
    const png = await readFile(join(dir, asset));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [960, 200]);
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
  // Ask Chrome to open or reuse the settings page. A second page.goto()
  // here races its own navigation when the profile restores a blank tab.
  const background = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await background.evaluate(() => chrome.runtime.openOptionsPage());
  for (let i = 0; i < 80 && !findOptions(); i++) await sleep(100);
  const again = findOptions();
  assert.ok(again, 'Chrome did not reopen the connection page');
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
  // A standalone 376px fixture cannot catch Chrome's popup autosizing loop.
  // Read the actual toolbar window from another same-extension page.
  await popup.bringToFront();
  await background.evaluate(() => chrome.action.openPopup());
  await popup.waitForFunction(() => {
    const view = chrome.extension.getViews({ type:'popup' })[0];
    return view?.document.body?.dataset.state === 'connected' && view.innerWidth >= 340;
  }, null, {timeout:5000});
  const realSize = await popup.evaluate(() => {
    const view = chrome.extension.getViews({ type:'popup' })[0];
    const size = [view.innerWidth, view.innerHeight, view.document.body.scrollWidth];
    view.close();
    return size;
  });
  assert.ok(realSize[2] <= realSize[0] && realSize[1] > 200 && realSize[1] <= 600);
  for (const width of [225, 226, 304, 320, 344, 368]) {
    await popup.setViewportSize({ width, height:600 });
    const check = await popup.evaluate(() => {
      const details = document.querySelector('details');
      details.open = true;
      const container = document.body.getBoundingClientRect();
      const bounds = ['#diary','#pause','#address','footer','dl'].every(id => {
        const node = document.querySelector(id);
        const box = node.getBoundingClientRect();
        return box.right <= container.right && box.left >= 0 && node.scrollWidth <= node.clientWidth;
      });
      const sky = new Image();
      sky.src = 'sky.png';
      return sky.decode().then(() => ({
        width: document.documentElement.scrollWidth,
        bounds, artwork: sky.naturalWidth,
      }));
    });
    assert.deepEqual(check, {width, bounds:true, artwork:800});
  }
  await popup.locator('summary').click();
  // Keep the popup open across a successful read, an empty result and an
  // exception. Even calls shorter than a frame must publish both transitions.
  const fixture = await context.newPage();
  const exam = 'https://uchebnik.mos.ru/exam/challenge/555';
  await fixture.route(exam, route => route.fulfill({
    contentType: 'text/html', body: '<button>Private page label</button>',
  }));
  await fixture.goto(exam);
  await popup.bringToFront();
  await popup.emulateMedia({ reducedMotion: 'reduce' });
  await popup.evaluate(() => {
    window.states = [];
    new MutationObserver(() => window.states.push([
      document.body.dataset.state, document.body.hasAttribute('data-done'),
    ])).observe(document.body, { attributeFilter:['data-state'] });
  });
  const readExam = async challengeId => (await fetch(endpoint + '/call', {
    method:'POST', headers, body: JSON.stringify({method:'read', args:{challengeId}}),
  })).json();
  assert.equal((await readExam('555')).result.status, 'ok');
  await fixture.evaluate(() => document.body.replaceChildren());
  assert.equal((await readExam('555')).result.status, 'page_loading_or_empty');
  assert.ok((await readExam('bad')).error);
  await popup.locator('body[data-state=error]').waitFor({timeout:3000});
  assert.deepEqual(await popup.evaluate(() => window.states), [
    ['running',false], ['connected',true],
    ['running',false], ['connected',false],
    ['running',false], ['error',false],
  ]);
  assert.ok(!(await popup.locator('body').textContent()).includes('Private page label'));
  assert.equal(await popup.evaluate(() => document.getAnimations().length), 0);
  await fixture.close();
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
