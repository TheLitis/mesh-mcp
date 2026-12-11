import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { diaryUrl } from '../src/browser.mjs';
import { ExtensionMesh } from '../src/extension-mesh.mjs';

const serverPath = fileURLToPath(new URL('../src/server.mjs', import.meta.url));

const screens = {
  '/diary/': '<main><h1>Не удалось загрузить</h1><p>Пожалуйста, обновите страницу чуть позже</p></main>',
  '/diary/schedules': '<a href="/homework">Задания</a><main><h1>Четверг, 10 декабря</h1><p>09:00 История</p>' +
    '<h1>Пятница, 11 декабря</h1><p>09:00 Физика</p></main>',
  '/homework': '<main><h1>История</h1><p>Прочитать параграф</p>' +
    '<h1>Физика</h1><p>Электромагнитные колебания</p><a href="/task">Открыть ЦДЗ</a></main>',
  '/task': `<main><h1>Физика</h1><button onclick="setTimeout(() => window.open('/quiz'), 200)">Перейти</button></main>`,
  '/quiz': `<main>
    <h1>Тренировочный тест по физике</h1>
    <form action="/result" onsubmit="return document.querySelector('#inductance').checked && document.querySelector('#capacitance').checked && document.querySelector('#unit').value === 'Гц' && document.querySelector('#type').value === 'frequency'">
      <section id="first">
        <fieldset><legend>Какие параметры определяют период LC-контура?</legend>
          <label><input id="inductance" type="checkbox">Индуктивность</label>
          <label><input id="capacitance" type="checkbox">Ёмкость</label>
        </fieldset>
        <button type="button" onclick="this.hidden = true; document.querySelector('#next').hidden = false">Ответить</button>
        <button id="next" type="button" hidden onclick="document.querySelector('#first').hidden = true; document.querySelector('#second').hidden = false">Следующий вопрос</button>
      </section>
      <section id="second" hidden>
        <h2>В каких единицах измеряется частота?</h2>
        <label>Единица частоты <input id="unit" placeholder="Единица частоты"></label>
        <label for="type">Величина</label>
        <select id="type">
          <option value="" disabled selected>Выберите величину</option>
          <option value="unavailable" hidden>Частота</option>
          <option value="frequency">Частота</option>
          <option value="period">Период</option>
        </select>
        <button type="button" onclick="document.querySelector('dialog').showModal()">Завершить тест</button>
      </section>
      <dialog><p>Завершить тестирование?</p><button>Подтвердить</button></dialog>
    </form>
  </main>`,
  '/result': '<main><h1>Результат теста</h1><p>3 из 3 баллов</p></main>',
};

function control(view, label, kind) {
  const found = view.controls.find(item => item.label === label && (!kind || item.kind === kind));
  assert.ok(found, 'Отсутствует элемент: ' + label);
  return found.id;
}

function clientTransport(localData) {
  return new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, '--devtools'],
    env: { ...process.env, LOCALAPPDATA: localData },
  });
}

test('полный цикл по MCP в открытом Chrome и сохранение исходной вкладки', async t => {
  const localData = await mkdtemp(join(tmpdir(), 'mesh-mcp-browser-'));
  const client = new Client({ name: 'mesh-cycle-test', version: '1.0.0' });
  let context;
  t.after(async () => {
    await client.close();
    await context?.close();
    await rm(localData, { recursive: true, force: true });
  });
  context = await chromium.launchPersistentContext(join(localData, 'Google', 'Chrome', 'User Data'), {
    channel: 'chrome', args: ['--remote-debugging-port=0'],
  });
  await context.route(new URL(diaryUrl).origin + '/**', async route => {
    const body = screens[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, contentType: 'text/html; charset=utf-8', body });
  });
  const diary = context.pages()[0];
  await diary.goto(new URL('/diary/', diaryUrl).href);
  await client.connect(clientTransport(localData));
  async function call(tool, args = {}) {
    const result = await client.callTool({ name: 'mesh_' + tool, arguments: args });
    if (result.isError) throw new Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  function act(tool, view, label, kind, value) {
    return call(tool, { snapshotId: view.snapshotId, id: control(view, label, kind), value });
  }
  const schedule = await call('schedule');
  assert.match(schedule.views[0].accessibility, /Четверг, 10 декабря.*\n.*09:00 История/);
  assert.match(schedule.views[0].accessibility, /Пятница, 11 декабря.*\n.*09:00 Физика/);
  let view = await call('homework');
  assert.match(view.views[0].accessibility, /История.*\n.*Прочитать параграф/);
  assert.match(view.views[0].accessibility, /Электромагнитные колебания/);
  view = await act('open_element', view, 'Открыть ЦДЗ');
  view = await act('open_element', view, 'Перейти');
  assert.match(view.views[0].accessibility, /параметры определяют период LC-контура/);
  const stale = view;
  view = await act('answer', view, 'Индуктивность', 'checkbox', true);
  await assert.rejects(act('answer', stale, 'Ёмкость', 'checkbox', true), /устарел/);
  view = await act('answer', view, 'Ёмкость', 'checkbox', true);
  view = await act('open_element', view, 'Ответить');
  view = await act('open_element', view, 'Следующий вопрос');
  view = await call('read');
  assert.match(view.views[0].accessibility, /В каких единицах измеряется частота/);
  view = await act('answer', view, 'Единица частоты', 'text', 'Гц');
  const dropdownId = control(view, 'Величина', 'select');
  assert.deepEqual(view.controls.find(item => item.id === dropdownId).options, [
    { label: 'Частота', selected: false }, { label: 'Период', selected: false },
  ]);
  await assert.rejects(act('answer', view, 'Величина', 'select', 'Выберите величину'), /доступный вариант/);
  view = await act('answer', view, 'Величина', 'select', 'Частота');
  assert.deepEqual(view.controls.find(item => item.label === 'Величина').options, [
    { label: 'Частота', selected: true }, { label: 'Период', selected: false },
  ]);
  await assert.rejects(act('open_element', view, 'Завершить тест'), /отдельные инструменты/);
  view = await act('finish', view, 'Завершить тест');
  assert.deepEqual(view.views[0].scoreCandidates, []);
  view = await act('finish', view, 'Подтвердить');
  assert.deepEqual(view.views[0].scoreCandidates, ['3 из 3 баллов']);
  assert.equal((await call('close')).status, 'closed');
  assert.equal(diary.isClosed(), false);
  assert.match(diary.url(), /\/task$/);
});

test('сервер принимает MCP initialize и возвращает список инструментов по stdio', async t => {
  const localData = await mkdtemp(join(tmpdir(), 'mesh-mcp-test-'));
  const client = new Client({ name: 'mesh-smoke-test', version: '1.0.0' });
  t.after(async () => {
    await client.close();
    await rm(localData, { recursive: true, force: true });
  });
  await client.connect(clientTransport(localData));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name), [
    'mesh_open_diary', 'mesh_schedule', 'mesh_homework', 'mesh_read',
    'mesh_open_element', 'mesh_answer', 'mesh_finish', 'mesh_close',
  ]);
  const schedule = await client.callTool({ name: 'mesh_schedule', arguments: {} });
  assert.equal(schedule.isError, true);
  assert.match(schedule.content[0].text, /chrome:\/\/inspect\/#remote-debugging/);
});

test('расширение Chrome читает и отправляет тест через локальное соединение', {
  skip: !existsSync(chromium.executablePath()) && 'Установите Chromium через playwright install chromium',
}, async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'mesh-extension-'));
  const extension = join(tmp, 'extension');
  let mesh = new ExtensionMesh({ port: 0, connectionTimeout: 0 });
  let context;
  t.after(async () => {
    await mesh.close();
    await context?.close();
    await rm(tmp, { recursive: true, force: true });
  });
  await assert.rejects(mesh.inspect(), /нажмите значок/);
  await cp(fileURLToPath(new URL('../extension/', import.meta.url)), extension, { recursive: true });
  for (const file of ['manifest.json', 'worker.js']) {
    const path = join(extension, file);
    const source = (await readFile(path, 'utf8')).replace('127.0.0.1:48237', '127.0.0.1:' + mesh.listeningPort);
    await writeFile(path, source + (file === 'worker.js' ? `
globalThis.connectFixture = async tab => {
  tabId = tab.id;
  diaryTabId = tab.id;
  await chrome.storage.local.set({ enabled: true });
  await enableReconnect();
};
globalThis.reconnectFixture = restoreReconnect;
` : ''));
  }
  context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
    channel: 'chromium', args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const routes = {
    ...screens,
    '/task': '<main><h1>Физика</h1><a href="/quiz">Перейти</a></main>',
  };
  await context.route(new URL(diaryUrl).origin + '/**', async route => {
    const body = routes[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, contentType: 'text/html; charset=utf-8', body });
  });
  const diary = context.pages()[0];
  await diary.goto(new URL('/diary/schedules', diaryUrl).href);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    await globalThis.connectFixture(tab);
    for (let i = 0; i < 50; i++) {
      if (await chrome.action.getBadgeText({}) === 'ON') return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Расширение не подключилось к MCP');
  }, diary.url());
  const personal = await context.newPage();
  await personal.goto('about:blank#personal');
  await personal.bringToFront();
  const personalId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const act = async (tool, view, label, kind, value) => {
    const id = control(view, label, kind);
    try {
      if (tool === 'answer') return await mesh.answer(view.snapshotId, id, value);
      return await mesh.activate(view.snapshotId, id, tool === 'finish');
    } catch (error) {
      throw new Error(label + ': ' + error.message, { cause: error });
    }
  };
  let view = await mesh.inspect();
  assert.match(view.views[0].accessibility, /Пятница, 11 декабря/);
  const filtered = await mesh.inspect({ query: 'Задания', includeText: false });
  assert.equal(filtered.views[0].accessibility, undefined);
  assert.equal(filtered.matchingControls, 1);
  assert.equal(control(filtered, 'Задания'), control(view, 'Задания'));
  assert.ok(JSON.stringify(filtered).length < JSON.stringify(view).length);
  view = filtered;
  view = await act('open', view, 'Задания');
  assert.match(view.views[0].accessibility, /Электромагнитные колебания/);
  view = await act('open', view, 'Открыть ЦДЗ');
  const opening = act('open', view, 'Перейти');
  assert.equal(await worker.evaluate(async () => {
    for (let i = 0; i < 30; i++) {
      if (await chrome.action.getBadgeText({}) === 'RUN') return true;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return false;
  }), true);
  view = await opening;
  assert.match(view.views[0].accessibility, /параметры определяют период LC-контура/);
  view = await act('answer', view, 'Индуктивность', 'checkbox', true);
  view = await act('answer', view, 'Ёмкость', 'checkbox', true);
  view = await act('open', view, 'Ответить');
  view = await act('open', view, 'Следующий вопрос');
  view = await act('answer', view, 'Единица частоты', 'text', 'Гц');
  view = await act('answer', view, 'Величина', 'select', 'Частота');
  view = await act('finish', view, 'Завершить тест');
  view = await act('finish', view, 'Подтвердить');
  assert.ok(view.views[0].scoreCandidates.includes('3 из 3 баллов'));
  assert.equal(diary.isClosed(), false);
  assert.equal(await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id), personalId);

  const previousPort = mesh.listeningPort;
  await mesh.close();
  mesh = new ExtensionMesh({ port: previousPort, connectionTimeout: 1500 });
  const reconnected = mesh.inspect();
  await worker.evaluate(async () => {
    for (let i = 0; i < 10; i++) {
      if (await chrome.action.getBadgeText({}) !== 'ON') await globalThis.reconnectFixture();
      await new Promise(resolve => setTimeout(resolve, 75));
    }
  });
  assert.ok((await reconnected).views[0].scoreCandidates.includes('3 из 3 баллов'));
});
