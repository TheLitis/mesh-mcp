import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { launchInPlace } from '../extension/launch.js';
import { meshDom } from '../extension/dom.js';

const chromeOnly = { skip: !existsSync(chromium.executablePath()) && 'Установите Chromium через playwright install chromium' };

test('рабочая вкладка привязана к документу и не переиспользуется после вмешательства', chromeOnly, async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'mesh-tabs-'));
  const extension = join(tmp, 'extension');
  let context;
  t.after(async () => {
    await context?.close();
    await rm(tmp, { recursive: true, force: true });
  });
  await mkdir(extension);
  // No connection.json, autostart, or live bridge in this isolated profile.
  await cp(new URL('../extension/icons/', import.meta.url), join(extension, 'icons'), { recursive: true });
  for (const file of ['manifest.json', 'dom.js', 'assessment.js', 'media.js', 'worker-helpers.js', 'diary.js', 'summary.js', 'launch.js', 'sky.png', 'popup.html', 'popup.js', 'popup.css']) {
    await copyFile(new URL('../extension/' + file, import.meta.url), join(extension, file));
  }
  const source = await readFile(new URL('../extension/worker.js', import.meta.url), 'utf8');
  await writeFile(join(extension, 'worker.js'), source + `
globalThis.readFixture = () => read({ includeImages: true });
globalThis.selectedFixture = () => tabId;
globalThis.cropFixture = cropQuestion;
globalThis.claim = async url => {
  const [tab] = await chrome.tabs.query({ url });
  tabId = tab.id;
  await useWorkspace(tabId);
  await read();
  return tab.id;
};
globalThis.canReuse = async id => canNavigateWorkspace(await chrome.tabs.get(id));
globalThis.recover = async () => {
  diaryTabId = savedWorkspace = undefined;
  await restoreWorkspace();
  return savedWorkspace?.id;
};
globalThis.prune = () => pruneTests(-1);
globalThis.counts = () => dispatch({ method: 'tabCounts', args: {} });
globalThis.resumeRead = () => {
  tabId = diaryTabId = savedWorkspace = snapshot = undefined;
  return dispatch({ method: 'read', args: {} });
};
`);
  context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
    channel: 'chromium', args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await context.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<button onclick="document.body.innerHTML=\'<p>ЗАДАНИЕ 1</p><p>0/4 отвечено</p>\'">Приступить</button>' }));
  const url = 'https://uchebnik.mos.ru/exam/challenge/555';
  const page = context.pages()[0];
  await page.goto(url);
  const id = await worker.evaluate(url => claim(url), url);
  assert.equal(await worker.evaluate(() => recover()), id);
  assert.equal(await worker.evaluate(id => canReuse(id), id), true);
  const resumed = await worker.evaluate(() => resumeRead());
  assert.equal(resumed.views[0].url, url);
  assert.equal(await worker.evaluate(() => selectedFixture()), id);
  await page.addStyleTag({ content: 'body{min-height:3200px}' });
  await page.mouse.wheel(0, 360);
  await page.waitForFunction(() => window.scrollY > 0);
  assert.equal(await worker.evaluate(id => canReuse(id), id), true);
  await page.evaluate(() => { document.querySelector('button').innerText = 'Проверка авторизации...'; });
  const waiting = await worker.evaluate(() => readFixture());
  assert.equal(waiting.status, 'page_loading_or_empty');
  assert.equal(waiting.launchStatus.status, 'authorizing');
  await page.evaluate(() => { document.querySelector('button').innerText = 'Приступить'; });

  await page.getByText('Приступить').click();
  assert.equal(await worker.evaluate(id => canReuse(id), id), false);
  assert.match(await page.innerText('body'), /ЗАДАНИЕ 1/);
  await page.evaluate(() => { document.body.innerHTML = '<button>Перепройти</button>'; });
  assert.equal(await worker.evaluate(id => canReuse(id), id), false, 'Сохраняем вкладку после ввода пользователя');

  await page.evaluate(() => {
    document.body.innerHTML = '<header>Имя профиля</header><h2>ЗАДАНИЕ 1</h2><p>Текст</p><button>Ответить</button>';
  });
  const bounds = await worker.evaluate(async () => (await readFixture()).views[0].crop);
  assert.ok(bounds.top > 18 && bounds.bottom > bounds.top);
  const clipped = await worker.evaluate(async () => {
    const canvas = new OffscreenCanvas(100, 100);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 100, 100);
    ctx.fillStyle = 'red';
    ctx.fillRect(0, 0, 100, 20);
    const data = await canvas.convertToBlob();
    const reader = new FileReader();
    const url = await new Promise(resolve => {
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(data);
    });
    const cropped = await cropFixture(url, { top: 20, bottom: 80, height: 100 });
    const pixels = await createImageBitmap(new Blob([Uint8Array.from(atob(cropped), c => c.charCodeAt(0))], { type: 'image/png' }));
    ctx.drawImage(pixels, 0, 0);
    return [pixels.height, ctx.getImageData(0, 0, 1, 1).data[1]];
  });
  assert.deepEqual(clipped, [60, 255]);
  const completed = await context.newPage();
  await completed.goto(url + '1');
  await completed.evaluate(() => { document.body.innerHTML =
    '<p>Тест пройден</p><button>Перепройти</button><p>Мои ответы</p><p>ЗАДАНИЕ 1</p>'; });
  const completedId = await worker.evaluate(url => claim(url), completed.url());
  assert.equal(await worker.evaluate(id => canReuse(id), completedId), true);
  await worker.evaluate(() => prune());
  assert.equal(completed.isClosed(), false, 'Нельзя закрывать выбранную вкладку');
  await completed.reload();
  const replaced = await context.newPage();
  await replaced.goto(url + '2');
  await worker.evaluate(url => claim(url), replaced.url());
  await replaced.goto('https://example.org/draft');
  const reusable = await context.newPage();
  await reusable.goto(url + '3');
  await worker.evaluate(url => claim(url), reusable.url());
  await page.bringToFront();
  const closed = reusable.waitForEvent('close', { timeout: 3000 });
  await worker.evaluate(() => prune());
  await closed;
  assert.equal(completed.isClosed(), false, 'Новый документ с тем же URL не принадлежит MCP');
  assert.equal(replaced.isClosed(), false, 'Вкладка с чужим сайтом остаётся открытой');
  const { events } = await worker.evaluate(() => counts());
  assert.ok(events.created >= 3 && events.activated >= 3 && events.removed >= 1);
  // Opening the real toolbar popup must still select the active test for media reads.
  assert.notEqual(await worker.evaluate(() => selectedFixture()), id);
  assert.equal(await worker.evaluate(async expected => {
    await chrome.action.openPopup();
    for (let i = 0; i < 50 && selectedFixture() !== expected; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return selectedFixture();
  }, id), id);
});

test('при запуске перехватывается только ожидаемый переход, ввод пользователя отменяет ожидание', chromeOnly, async t => {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<button data-mesh-launch="demo">Перейти</button><button id="user">Моя ссылка</button>' }));
  await page.goto('https://school.mos.ru/diary/card');
  await page.evaluate(() => {
    window.opened = [];
    window.open = window.fixtureOpen = url => window.opened.push(url);
    document.querySelector('#user').onclick = () => window.open('/api/launcher/v1/launch?user');
    document.querySelector('button').onclick = () => {
      setTimeout(() => window.open('/other'), 10);
      setTimeout(() => window.open('/api/launcher/v1/launch?test'), 2900);
    };
  });
  await page.addStyleTag({ content: 'body{min-height:3200px}' });
  const launch = page.evaluate(launchInPlace, 'demo');
  await page.waitForFunction(() => window.open !== window.fixtureOpen);
  await page.mouse.wheel(0, 320);
  await page.waitForFunction(() => scrollY > 0);
  await page.keyboard.press('PageDown');
  assert.deepEqual(await launch, { url: 'https://school.mos.ru/api/launcher/v1/launch?test' });
  assert.deepEqual(await page.evaluate(() => window.opened), ['/other']);
  await page.evaluate(() => {
    const button = document.querySelector('button');
    button.dataset.meshLaunch = 'demo';
    button.onclick = () => { window.waiting = true; };
  });
  const pending = page.evaluate(launchInPlace, 'demo');
  await page.waitForFunction(() => window.waiting);
  await page.locator('#user').click();
  assert.deepEqual(await pending, { interrupted: true });
  assert.deepEqual(await page.evaluate(() => window.opened), ['/other', '/api/launcher/v1/launch?user']);
  assert.equal(await page.evaluate(() => window.open === window.fixtureOpen), true);
});

test('прокрутка сохраняет снимок, ручной выбор и редактирование прерывают действие', chromeOnly, async t => {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><body style="height:5000px"><button>Далее</button><input type="checkbox"><input type="text"></body>' }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'window.runMesh = ' + meshDom.toString() });
  const read = () => page.evaluate(() => window.runMesh('read', { snapshotId: 'live' }));
  const open = () => page.evaluate(() => window.runMesh('open', { snapshotId: 'live', index: 0 }));
  await read();
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(() => scrollY > 0);
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Home');
  await open();
  await read();
  await page.locator('[type=checkbox]').click();
  await assert.rejects(open(), /Вы начали работать/);
  await page.locator('[type=text]').focus();
  await read();
  await page.keyboard.insertText('Текст');
  await assert.rejects(open(), /Вы начали работать/);
});

test('колесо во время ожидания подтверждения не отменяет сохранение', chromeOnly, async t => {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<!doctype html><main style="height:5000px"><p>ЗАДАНИЕ 1</p><p>Введите ответ в текстовое поле</p>' +
    '<textarea></textarea><button onclick="window.saving = true">Ответить</button></main>' }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'window.runMesh = ' + meshDom.toString() });
  const result = page.evaluate(async () => {
    const snapshotId = 'save';
    const { controls } = await window.runMesh('read', { snapshotId });
    const index = controls.findIndex(c => c.editable);
    return window.runMesh('answerQuestion', { snapshotId, answers: [{ index, value: '42' }] });
  });
  await page.waitForFunction(() => window.saving);
  await page.mouse.wheel(0, 480);
  await page.waitForFunction(() => scrollY > 0);
  await page.evaluate(() => { document.querySelector('button').textContent = 'Изменить ответ'; });
  assert.deepEqual(await result, { applied: 1, saved: true, advanced: false });
});
