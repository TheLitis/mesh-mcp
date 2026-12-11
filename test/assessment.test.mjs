import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { describeAssessment } from '../extension/assessment.js';
import { meshDom } from '../extension/dom.js';

const instructions = [
  ['singleChoice', 'Выберите один из нескольких вариантов'],
  ['multipleChoice', 'Выберите несколько вариантов ответов'],
  ['number', 'Введите ответ в числовое поле'],
  ['text', 'Напишите ответ в строке (без учета регистра)'],
  ['multipleInputs', 'Множественный ввод'],
  ['textGaps', 'Ввод слов в тексте'],
  ['dropdownGaps', 'Выберите верные характеристики в выпадающем списке'],
  ['dragGaps', 'Заполните пропуски подходящими по смыслу элементами'],
  ['table', 'Заполните пустые ячейки таблицы'],
  ['matching', 'Установите соответствие между объектами двух столбцов'],
  ['grouping', 'Распределите по группам утверждения'],
  ['ordering', 'Распределите объекты по порядку'],
  ['timeline', 'Лента времени'],
  ['openResponse', 'Дайте развёрнутый ответ'],
];

test('определяет опубликованные форматы по инструкциям плеера', () => {
  for (const [format, instruction] of instructions) {
    const result = describeAssessment(['ЗАДАНИЕ 3\n\n' + instruction], []);
    assert.equal(result.number, 3);
    assert.equal(result.format, format);
  }
  assert.equal(describeAssessment([
    'ЗАДАНИЕ 3\nУстановите соответствие между объектами двух столбцов\nРаспределите по группам утверждения.',
  ], []).format, 'grouping');
  assert.equal(describeAssessment(['Расписание\nФизика'], []), undefined);
});

test('сообщает об анонимных вариантах и недостающих местах вставки', () => {
  const choice = ['ЗАДАНИЕ 1\nВыберите один из нескольких вариантов'];
  const controls = [{ kind: 'radio', label: 'Ответ без названия' }];
  assert.deepEqual(describeAssessment(choice, controls).gaps, ['unreadChoiceMedia']);
  assert.equal(describeAssessment(choice, controls, { screenshot: true }).gaps, undefined);
  assert.deepEqual(describeAssessment(['ЗАДАНИЕ 3\nЗаполните пропуски подходящими по смыслу элементами'],
    [{ kind: 'div', label: 'Слово', matching: true }]).gaps, ['missingDropTargets']);
});

test('читает нарисованные варианты и сохраняет пару с визуальным пропуском', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/figure.svg') {
      return route.fulfill({ contentType: 'image/svg+xml', body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="70" height="50"><rect width="70" height="50" fill="blue"/></svg>' });
    }
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: path.endsWith('/1') ? `
        <main><p>ЗАДАНИЕ 1</p><p>Выберите один из нескольких вариантов</p>
        <label><input type="radio" style="opacity:0" aria-label="Ответ без названия"><img aria-hidden="true" src="/figure.svg" width="70" height="50"></label>
        </main>` : `
        <main><p>ЗАДАНИЕ 2</p><p>Заполните пропуски подходящими по смыслу элементами</p>
        <div class="draggable" style="cursor: grab; width: 100px">Слово</div>
        <span class="blank" aria-hidden="true" style="display:inline-block;width:120px;height:24px"
          onpointerup="this.textContent='Ответ записан'">&nbsp;</span></main>`,
    });
  });
  const run = (method, args) => page.evaluate(([operation, params]) =>
    globalThis.fixtureMeshDom(operation, params), [method, args]);
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const visual = await run('read', { snapshotId: 'visual', includeImages: true });
  assert.deepEqual(visual.mediaUrls, ['https://uchebnik.mos.ru/figure.svg']);
  assert.equal(visual.images.length, 1);
  const radio = visual.controls.findIndex(control => control.kind === 'radio');
  assert.notEqual(radio, -1);
  await run('answer', { snapshotId: 'visual', index: radio });
  assert.equal(await page.locator('input').isChecked(), true);
  await page.goto('https://uchebnik.mos.ru/exam/challenge/2');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const matching = await run('read', { snapshotId: 'matching' });
  const index = matching.controls.findIndex(control => control.label === 'Слово');
  const pairIndex = matching.controls.findIndex(control => control.placeholder);
  assert.notEqual(index, -1);
  assert.notEqual(pairIndex, -1);
  await run('answer', { snapshotId: 'matching', index, pairIndex });
  assert.match(await page.locator('main').innerText(), /Ответ записан/);
});
