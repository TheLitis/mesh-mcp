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
import { readToken } from '../src/bridge.mjs';

const serverPath = fileURLToPath(new URL('../src/server.mjs', import.meta.url));

const screens = {
  '/diary/': '<main><h1>Не удалось загрузить</h1><p>Пожалуйста, обновите страницу чуть позже</p></main>',
  '/diary/schedules': '<a href="/homework">Задания</a><main><h1>Четверг, 10 декабря</h1><p>09:00 История</p>' +
    '<h1>Пятница, 11 декабря</h1><p>09:00 Физика</p></main>',
  '/homework': '<main><h1>История</h1><p>Прочитать параграф</p>' +
    '<h1>Физика</h1><p>Электромагнитные колебания</p><a href="/task">Открыть ЦДЗ</a></main>',
  '/task': '<main><h1>Физика</h1><a href="/quiz" target="_blank">Перейти</a></main>',
  '/quiz': `<main>
    <h1>Тренировочный тест по физике</h1>
    <form action="/result" onsubmit="return document.querySelector('#inductance').checked && document.querySelector('#capacitance').checked && document.querySelector('#unit').value === 'Гц' && document.querySelector('#type').value === 'frequency'">
      <section id="first">
        <p>ЗАДАНИЕ 1</p><p>Выберите несколько вариантов ответов</p>
        <fieldset><legend>Какие параметры определяют период LC-контура?</legend>
          <label><input id="inductance" type="checkbox">Индуктивность</label>
          <label><input id="capacitance" type="checkbox">Ёмкость</label>
        </fieldset>
        <button type="button" onclick="this.hidden = true; document.querySelector('#next').hidden = false">Ответить</button>
        <button id="next" type="button" hidden onclick="document.querySelector('#first').hidden = true; document.querySelector('#second').hidden = false">Следующий вопрос</button>
      </section>
      <section id="second" hidden>
        <p>ЗАДАНИЕ 2</p><p>Напишите ответ в строке</p>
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
    'mesh_status', 'mesh_open_diary', 'mesh_schedule', 'mesh_homework', 'mesh_open_library_material', 'mesh_read',
    'mesh_open_element', 'mesh_answer', 'mesh_answer_question', 'mesh_finish', 'mesh_close',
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
  await writeFile(join(extension, 'connection.json'), JSON.stringify({ token: await readToken(), autoConnect: true }));
  for (const file of ['manifest.json', 'worker.js']) {
    const path = join(extension, file);
    const source = (await readFile(path, 'utf8')).replace('127.0.0.1:48237', '127.0.0.1:' + mesh.listeningPort);
    await writeFile(path, source + (file === 'worker.js' ? `
globalThis.selectFixture = tab => {
  tabId = tab.id;
  diaryTabId = tab.id;
};
globalThis.reconnectFixture = restoreReconnect;
globalThis.restoreWorkspaceFixture = async () => {
  diaryTabId = undefined;
  await chrome.storage.session.remove(['backgroundDiaryTabId', 'backgroundTests']);
};
const executeScriptFixture = chrome.scripting.executeScript.bind(chrome.scripting);
globalThis.countSnapshotsFixture = () => {
  globalThis.snapshotCountFixture = 0;
  chrome.scripting.executeScript = options => {
    if (options.func === meshDom && options.args?.[0] === 'read') globalThis.snapshotCountFixture++;
    return executeScriptFixture(options);
  };
};
` : ''));
  }
  context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
    channel: 'chromium', args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const routes = {
    ...screens,
    '/diary/schedules': screens['/diary/schedules'] + '<script>setTimeout(() => {\n' +
      'document.querySelector("main").insertAdjacentHTML("beforeend", "<p>09:00 - 09:45</p>"); }, 350)</script>',
    '/task': '<main><h1>Физика</h1><a href="/quiz">Перейти</a></main>',
    '/quiz': screens['/quiz'].replace('this.hidden = true;', "this.textContent = 'Изменить ответ';")
      .replace('Следующий вопрос', 'Далее'),
    '/diary/task-get': '<main><button onclick="window.open(\'/api/launcher/v1/launch?fixture=555\',\'_blank\').focus()">Перейти</button></main>',
    '/diary/task-fresh': '<main><button onclick="window.open(\'/api/launcher/v1/launch?fixture=557\',\'_blank\')">Перейти</button></main>',
    '/diary/task-material': '<main><button onclick="window.open(\'/api/launcher/v1/launch?fixture=999\',\'_blank\')">Перейти</button></main>',
    '/diary/task-picker': '<main><a href="/diary/task-get" target="_blank">Карточка</a></main>',
    '/diary/task-form': `<main><button onclick="window.open('', 'fixture'); document.querySelector('form').submit()">Перейти</button>
      <form hidden method="post" target="fixture" action="/api/launcher/v1/launch?fixture=556">
      <input name="fixture" value="556"></form></main>`,
    '/exam/challenge/555': `<main><p>Тест пройден</p><p>3 из 3 баллов</p><button>Перепройти</button>
      <button onclick="setTimeout(() => this.insertAdjacentHTML('afterend', '<p>Попытка №1</p>'), 350)">Открыть историю прохождений</button></main>`,
    '/exam/challenge/556': '<main><p>Цифровое домашнее задание</p><button>Продолжить прохождение: попытка № 1</button></main>',
    '/exam/challenge/557': `<main><button>Библиотека</button><p>Нужно немного подождать</p></main>
      <script>setTimeout(() => { document.querySelector('main').innerHTML =
        '<p>Цифровое домашнее задание</p><button>Приступить к прохождению</button>'; }, 600)</script>`,
    '/diary/homeworks/homeworks': `<main><button>Дневник</button><section></section></main>
      <script>document.querySelector('section').innerHTML = '<button>Прошедшие</button>';
        setTimeout(() => { document.querySelector('section').insertAdjacentHTML('beforeend',
          '<h2>Понедельник, 14 декабря</h2><p>Задание по физике</p>'); }, 500)</script>`,
  };
  await context.route(new URL(diaryUrl).origin + '/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/launcher/v1/launch') {
      const fixture = url.searchParams.get('fixture');
      if (fixture === '999') return route.fulfill({ contentType: 'text/html; charset=utf-8',
        body: '<script>history.replaceState(null, "", "/viewer/999")</script><button>Материал</button>' });
      if (['555', '557'].includes(fixture) && route.request().method() === 'GET' ||
          fixture === '556' && route.request().postData() === 'fixture=556') {
        const path = '/exam/challenge/' + fixture;
        return route.fulfill({ contentType: 'text/html; charset=utf-8',
          body: '<script>history.replaceState(null, "", ' + JSON.stringify(path) + ')</script>' + routes[path] });
      }
      return route.fulfill({ status: 400 });
    }
    if (path === '/quiz') await new Promise(resolve => setTimeout(resolve, 125));
    const body = routes[path];
    await route.fulfill({ status: body ? 200 : 404, contentType: 'text/html; charset=utf-8', body });
  });
  const diary = context.pages()[0];
  await diary.goto(new URL('/diary/schedules', diaryUrl).href);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const manualConnect = await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    for (let i = 0; i < 50; i++) {
      if (await chrome.action.getBadgeText({}) === 'ON') {
        globalThis.selectFixture(tab);
        return (await chrome.storage.local.get('enabled')).enabled;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Расширение не подключилось к MCP');
  }, diary.url());
  assert.equal(manualConnect, undefined);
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
  const peer = await fetch('http://127.0.0.1:' + mesh.listeningPort + '/call', {
    method: 'POST', headers: { authorization: 'Bearer ' + await readToken() },
    body: JSON.stringify({ method: 'read', session: 'second-client', args: {} }),
  });
  assert.equal(peer.status, 200);
  assert.notEqual((await peer.json()).result.snapshotId, filtered.snapshotId);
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
  const baseline = [];
  const started = performance.now();
  baseline.push(view = await act('answer', view, 'Индуктивность', 'checkbox', true));
  baseline.push(view = await act('answer', view, 'Ёмкость', 'checkbox', true));
  baseline.push(view = await act('open', view, 'Ответить'));
  baseline.push(view = await act('open', view, 'Далее'));
  const baselineMs = performance.now() - started;
  // Wait for the new document and its controls before taking a fresh snapshot.
  const resetQuiz = async () => {
    await diary.goto(new URL('/quiz', diaryUrl).href, { waitUntil: 'commit' });
    await diary.getByText('Индуктивность', { exact: true }).first().waitFor({ timeout: 5000 });
  };
  await resetQuiz();
  view = await mesh.inspect();
  const interrupted = await mesh.answerQuestion({ snapshotId: view.snapshotId, advance: true, answers: [
    { id: control(view, 'Индуктивность', 'checkbox'), value: true },
    { id: control(view, 'Ёмкость', 'checkbox'), value: 'не подходит' },
  ] });
  assert.equal(interrupted.answerOutcome.applied, 0);
  assert.equal(interrupted.answerOutcome.saved, false);
  assert.equal(interrupted.answerOutcome.advanced, false);
  assert.equal(interrupted.assessment.number, 1);
  await resetQuiz();
  view = await mesh.inspect();
  const batchStarted = performance.now();
  view = await mesh.answerQuestion({ snapshotId: view.snapshotId, advance: true, answers: [
    { id: control(view, 'Индуктивность', 'checkbox'), value: true },
    { id: control(view, 'Ёмкость', 'checkbox'), value: true },
  ] });
  const batchMs = performance.now() - batchStarted;
  assert.deepEqual(view.answerOutcome, { applied: 2, saved: true, advanced: true });
  assert.match(view.views[0].accessibility, /В каких единицах измеряется частота/);
  const baselineBytes = baseline.reduce((sum, item) => sum + Buffer.byteLength(JSON.stringify(item)), 0);
  const batchBytes = Buffer.byteLength(JSON.stringify(view));
  assert.ok(batchBytes < baselineBytes);
  if (process.env.MESH_BENCHMARK) {
    t.diagnostic(JSON.stringify({ baselineMs, batchMs, baselineBytes, batchBytes }));
  }
  if (process.env.MESH_BENCHMARK_FILE) {
    await writeFile(process.env.MESH_BENCHMARK_FILE,
      JSON.stringify({ separate: baseline.map(item => JSON.stringify(item)), batch: JSON.stringify(view) }));
  }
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

  // Give Playwright time to attach its fixture routes before the first navigation in a new tab.
  await worker.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create = options => create({ ...options, url: 'about:blank' });
  });
  const windowsState = () => worker.evaluate(async () => (await chrome.windows.getAll({ populate: true }))
    .map(window => ({ id: window.id, state: window.state, focused: window.focused,
      activeId: window.tabs.find(tab => tab.active)?.id })));
  assert.equal((await windowsState()).find(window => window.focused)?.activeId, personalId);
  const openPopup = async (card, path, workspace) => {
    const created = workspace ? Promise.resolve(workspace) : context.waitForEvent('page');
    const openingDiary = mesh.section('Расписание');
    const workPage = await created;
    if (!workspace) await workPage.goto(new URL('/diary/schedules', diaryUrl).href);
    const schedule = (await openingDiary).views[0].accessibility;
    assert.match(schedule, /Пятница, 11 декабря/);
    assert.match(schedule, /09:00 - 09:45/);
    await workPage.goto(new URL(card, diaryUrl).href);
    let task = await mesh.inspect();
    if (card === '/diary/task-picker') {
      const tabCount = context.pages().length;
      task = await act('open', task, 'Карточка');
      assert.equal(context.pages().length, tabCount);
      await workPage.bringToFront();
    }
    const beforePopup = await windowsState();
    const tabsBefore = context.pages().length;
    await worker.evaluate(() => {
      globalThis.popupFocusFixture = [];
      globalThis.recordPopupFocusFixture = id => globalThis.popupFocusFixture.push(id);
      chrome.windows.onFocusChanged.addListener(globalThis.recordPopupFocusFixture);
    });
    const screen = await act('open', task, 'Перейти');
    assert.ok(screen.views[0].url.endsWith(path));
    if (path === '/exam/challenge/557') assert.ok(control(screen, 'Приступить к прохождению'));
    const after = await windowsState();
    const focusEvents = await worker.evaluate(() => {
      chrome.windows.onFocusChanged.removeListener(globalThis.recordPopupFocusFixture);
      return globalThis.popupFocusFixture;
    });
    assert.equal(after.find(window => window.focused)?.activeId,
      beforePopup.find(window => window.focused)?.activeId, JSON.stringify({ beforePopup, after }));
    assert.equal(after.length, beforePopup.length);
    assert.ok(context.pages().length <= tabsBefore);
    assert.ok(focusEvents.every(id => id === beforePopup.find(window => window.focused)?.id));
    if (card === '/diary/task-picker') await personal.bringToFront();
    return workPage;
  };
  const completed = await openPopup('/diary/task-picker', '/exam/challenge/555');
  const completedView = await mesh.inspect();
  assert.ok(completedView.views[0].scoreCandidates.includes('3 из 3 баллов'));
  await worker.evaluate(() => globalThis.countSnapshotsFixture());
  const historyStarted = performance.now();
  const history = await act('open', completedView, 'Открыть историю прохождений');
  assert.match(history.views[0].accessibility, /Попытка №1/);
  const historySnapshots = await worker.evaluate(() => globalThis.snapshotCountFixture);
  assert.equal(historySnapshots, 1);
  if (process.env.MESH_BENCHMARK) {
    t.diagnostic(JSON.stringify({ historySnapshots, historyMs: Math.round(performance.now() - historyStarted) }));
  }
  await worker.evaluate(() => globalThis.restoreWorkspaceFixture());
  const previouslyOpened = context.pages().length;
  const unopened = await openPopup('/diary/task-fresh', '/exam/challenge/557', completed);
  assert.equal(unopened, completed);
  assert.equal(context.pages().length, previouslyOpened);
  const unfinished = await openPopup('/diary/task-form', '/exam/challenge/556', unopened);
  assert.equal(unfinished, completed);
  assert.equal(context.pages().length, previouslyOpened);
  assert.equal(unfinished.isClosed(), false);
  const duplicate = await openPopup('/diary/task-form', '/exam/challenge/556');
  if (!duplicate.isClosed()) await duplicate.waitForEvent('close', { timeout: 1500 });
  assert.equal(unfinished.isClosed(), false);
  assert.equal(personal.isClosed(), false);
  const diaryCreated = context.waitForEvent('page');
  await worker.evaluate(() => globalThis.countSnapshotsFixture());
  const diaryStarted = performance.now();
  const homework = mesh.section('Задания');
  const homeworkTab = await diaryCreated;
  await homeworkTab.goto(new URL('/diary/homeworks/homeworks', diaryUrl).href);
  const homeworkView = await homework;
  const diarySnapshots = await worker.evaluate(() => globalThis.snapshotCountFixture);
  // The pending attempt is checked once and the new diary is read once after its data arrives.
  assert.equal(diarySnapshots, 2);
  if (process.env.MESH_BENCHMARK) {
    t.diagnostic(JSON.stringify({ diarySnapshots, diaryMs: Math.round(performance.now() - diaryStarted) }));
  }
  assert.ok(homeworkView.controls.some(control => control.label === 'Прошедшие'));
  assert.match(homeworkView.views[0].accessibility, /Задание по физике/);
  await homeworkTab.evaluate(() => {
    const week = document.createElement('button');
    week.innerText = '07 дек – 13 дек 15 неделя';
    week.onclick = () => {
      const area = document.querySelector('section');
      area.replaceChildren();
      setTimeout(() => { area.innerHTML = '<h2>Понедельник, 7 декабря</h2><p>Задание по истории</p>'; }, 350);
    };
    document.body.append(week);
  });
  const previous = await act('open', await mesh.inspect(), '07 дек – 13 дек 15 неделя');
  assert.match(previous.views[0].accessibility, /Задание по истории/);
  const taskLabel = 'Повторить параграф 2 материала к ДЗ';
  await homeworkTab.evaluate(label => {
    const link = document.createElement('a');
    link.href = '/diary/homeworks/homeworks/123_normal';
    link.textContent = label;
    link.onclick = event => {
      event.preventDefault();
      history.pushState({}, '', link.href);
      document.body.innerHTML = '<h2>Домашнее задание</h2><p>К уроку История</p><button>Закрыть</button>';
      setTimeout(() => document.body.insertAdjacentHTML('beforeend',
        '<button>Перейти</button><button>Перейти</button>'), 1900);
    };
    document.body.append(link);
  }, taskLabel);
  const attached = await act('open', await mesh.inspect(), taskLabel);
  assert.equal(attached.controls.filter(c => c.label === 'Перейти').length, 2);
  await homeworkTab.evaluate(() => {
    history.pushState({}, '', '/diary/homeworks/homeworks/123_normal');
    document.body.innerHTML = '<h2>Домашнее задание</h2><button>Закрыть</button><div>Logo</div>';
  });
  assert.equal((await mesh.inspect()).status, 'page_loading_or_empty');
  await homeworkTab.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<button>Перейти</button>'));
  assert.equal((await mesh.inspect()).status, 'ok');
  assert.equal((await windowsState()).find(window => window.focused)?.activeId, personalId);
  const material = new URL('/diary/task-material', diaryUrl).href;
  await homeworkTab.goto(material);
  const materialCard = await mesh.inspect();
  const countBefore = context.pages().length;
  await assert.rejects(act('open', materialCard, 'Перейти'), /Вкладка возвращена к карточке/);
  assert.equal(homeworkTab.url(), material);
  assert.equal(context.pages().length, countBefore);
});
