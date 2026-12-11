import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { diaryUrl } from '../src/browser.mjs';
import { Mesh } from '../src/mesh.mjs';

const screens = {
  '/': '<a href="/schedule">Расписание</a> <a href="/homework">Задания</a>',
  '/schedule': '<a href="/homework">Задания</a><main><h1>Пятница, 11 декабря</h1><p>09:00 Физика</p></main>',
  '/homework': '<main><h1>Физика</h1><p>Электромагнитные колебания</p><a href="/task">Открыть ЦДЗ</a></main>',
  '/task': '<main><h1>Физика</h1><a href="/quiz" target="_blank">Перейти</a></main>',
  '/quiz': `<main>
    <h1>Тренировочный тест по физике</h1>
    <form action="/result" onsubmit="return document.querySelector('#inductance').checked && document.querySelector('#capacitance').checked && document.querySelector('#unit').value === 'Гц'">
      <fieldset><legend>Какие параметры определяют период LC-контура?</legend>
        <label><input id="inductance" type="checkbox">Индуктивность</label>
        <label><input id="capacitance" type="checkbox">Ёмкость</label>
      </fieldset>
      <label>Единица частоты <input id="unit" placeholder="Единица частоты"></label>
      <button type="button" onclick="document.querySelector('dialog').showModal()">Завершить тест</button>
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

test('расписание, карточка, новая вкладка теста, ответы, подтверждение и балл', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route(new URL(diaryUrl).origin + '/**', async route => {
    const body = screens[new URL(route.request().url()).pathname];
    await route.fulfill({ status: body ? 200 : 404, contentType: 'text/html; charset=utf-8', body });
  });
  const mesh = new Mesh(() => Promise.resolve(context));
  const schedule = await mesh.section('Расписание');
  assert.match(schedule.views[0].accessibility, /Пятница, 11 декабря.*\n.*09:00 Физика/);
  let view = await mesh.section('Задания');
  assert.match(view.views[0].accessibility, /Электромагнитные колебания/);
  view = await mesh.activate(view.snapshotId, control(view, 'Открыть ЦДЗ'));
  view = await mesh.activate(view.snapshotId, control(view, 'Перейти'));
  assert.match(view.views[0].accessibility, /параметры определяют период LC-контура/);
  const stale = view;
  view = await mesh.answer(view.snapshotId, control(view, 'Индуктивность', 'checkbox'), true);
  await assert.rejects(mesh.answer(stale.snapshotId, control(stale, 'Ёмкость', 'checkbox'), true), /устарел/);
  view = await mesh.answer(view.snapshotId, control(view, 'Ёмкость', 'checkbox'), true);
  view = await mesh.answer(view.snapshotId, control(view, 'Единица частоты', 'text'), 'Гц');
  const submitId = control(view, 'Завершить тест');
  await assert.rejects(mesh.activate(view.snapshotId, submitId), /отдельные инструменты/);
  view = await mesh.activate(view.snapshotId, submitId, true);
  assert.deepEqual(view.views[0].scoreCandidates, []);
  view = await mesh.activate(view.snapshotId, control(view, 'Подтвердить'), true);
  assert.deepEqual(view.views[0].scoreCandidates, ['3 из 3 баллов']);
});

test('сервер принимает MCP initialize и возвращает список инструментов по stdio', async t => {
  const client = new Client({ name: 'mesh-smoke-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/server.mjs', import.meta.url))],
  });
  t.after(() => client.close());
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name), [
    'mesh_open_diary', 'mesh_schedule', 'mesh_homework', 'mesh_read',
    'mesh_open_element', 'mesh_answer', 'mesh_finish', 'mesh_close',
  ]);
});
