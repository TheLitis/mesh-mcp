import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { describeAssessment, describeGrading } from '../extension/assessment.js';
import { meshDom } from '../extension/dom.js';

const instructions = [
  ['singleChoice', 'Выберите один из нескольких вариантов'],
  ['multipleChoice', 'Выберите несколько вариантов ответов'],
  ['number', 'Введите ответ в числовое поле'],
  ['text', 'Напишите ответ в строке (без учета регистра)'],
  ['multipleInputs', 'Множественный ввод'],
  ['textGaps', 'Ввод слов в тексте'],
  ['textGaps', 'Впишите в пропуски подходящее по смыслу слово'],
  ['dropdownGaps', 'Выберите верные характеристики в выпадающем списке'],
  ['dragGaps', 'Заполните пропуски подходящими по смыслу элементами'],
  ['table', 'Заполните пустые ячейки таблицы'],
  ['matching', 'Установите соответствие между объектами двух столбцов'],
  ['grouping', 'Распределите по группам утверждения'],
  ['ordering', 'Распределите объекты по порядку'],
  ['ordering', 'Упорядочивание элементов'],
  ['ordering', 'Расставьте этапы'],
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
  assert.deepEqual(describeAssessment(['ЗАДАНИЕ 1\nВыпадающий список на рисунке'],
    [{ kind: 'combobox', overlappingMarker: true, disabled: true }]).gaps,
    ['overlappingImageMarkers', 'noAnswerControls']);
  assert.deepEqual(describeAssessment(['ЗАДАНИЕ 3\nЗаполните пропуски подходящими по смыслу элементами'],
    [{ kind: 'div', label: 'Слово', matching: true }]).gaps, ['missingDropTargets']);
});

test('различает сохранение открытого ответа и ожидание проверки учителем', async t => {
  assert.deepEqual(describeGrading(['Тест пройден\nОжидает проверки']),
    { status: 'pending_manual_review', label: 'Ожидает проверки' });
  assert.deepEqual(describeGrading(['Тест пройден\n1\n/1\nбалл']), { status: 'graded', earned: 1, maximum: 1 });
  assert.equal(describeGrading(['Объясните, как выполняется проверка.']), undefined);
  assert.equal(describeGrading(['Вы уверены, что хотите выйти?\nТест завершён\nна 100%']), undefined);
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <main><p>ЗАДАНИЕ 1</p><p>Введите ответ в текстовое поле</p><textarea aria-label="Развёрнутый ответ"></textarea>
    <input type="file"><button onclick="this.textContent='Изменить ответ'">Ответить</button></main>` }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const reply = await page.evaluate(async () => {
    const snapshotId = 'response';
    const { controls } = await globalThis.fixtureMeshDom('read', { snapshotId });
    if (controls.some(control => control.kind === 'file')) throw new Error('Вложения управляются отдельно');
    const index = controls.findIndex(control => control.editable);
    return globalThis.fixtureMeshDom('answerQuestion', { snapshotId, answers: [{ index, value: 'Первая строка.\nВторая строка.' }] });
  });
  assert.deepEqual(reply, { applied: 1, saved: true, advanced: false });
  assert.equal(await page.locator('textarea').inputValue(), 'Первая строка.\nВторая строка.');
});

test('проверяет пакет целиком до первого клика и перед сохранением', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <p id="heading">ЗАДАНИЕ 1</p><p>Множественный ввод</p>
    <input type="number" onchange="this.value='0'">
    <input type="radio" onclick="event.preventDefault()">
    <input type="checkbox" id="first">
    <input type="checkbox" onchange="document.getElementById('first').checked=false">
    <select aria-label="Список"><option value="1">Один</option><option value="2">Два</option></select>
    <button id="next" onclick="document.querySelector('#heading').textContent='ЗАДАНИЕ 2'">Далее</button>
    <button id="save" onclick="this.textContent='Изменить ответ'">Ответить</button>` }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const run = answers => page.evaluate(async answers => {
    const snapshotId = crypto.randomUUID();
    await fixtureMeshDom('read', { snapshotId });
    return fixtureMeshDom('answerQuestion', { snapshotId, answers });
  }, answers);
  for (const [answers, expected] of [
    [[{ index: 0, value: '42' }], 0],
    [[{ index: 1 }], 0],
    [[{ index: 2, value: true }, { index: 5 }], 0],
    [[{ index: 2 }, { index: 4, value: 'Нет такого варианта' }], 0],
    [[{ index: 2 }, { index: 3, value: true }], 2],
  ]) {
    const result = await run(answers);
    assert.equal(result.saved, false, JSON.stringify(result));
    assert.equal(result.applied, expected);
    assert.equal(await page.locator('#save').innerText(), 'Ответить');
    assert.equal(await page.locator('#heading').innerText(), 'ЗАДАНИЕ 1');
    assert.equal(await page.locator('#first').isChecked(), false);
  }
  assert.equal((await run([{ index: 4, value: 'Два' }])).saved, true);
  assert.equal(await page.locator('select').inputValue(), '2');
});

test('восстанавливает поля после перерисовки и не принимает ручной переход за сохранение', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <p id="heading">ЗАДАНИЕ 1</p><p>Ввод слов в тексте</p>
    <section><input aria-label="Заполните пропуск"><input aria-label="Заполните пропуск"></section>
    <button id="save" onclick="this.textContent=location.search?'Ошибка':'Изменить ответ'">Ответить</button>
    <button id="next" onclick="document.querySelector('#heading').textContent='ЗАДАНИЕ 2'">Далее</button>
    <script>
      document.querySelector('section').onchange = event => {
        const area = event.currentTarget;
        area.replaceChildren(...Array.from(area.children, child => child.cloneNode(true)));
      };
    </script>` }));
  for (const mode of ['normal', 'manual', 'redirect']) {
    const manual = mode === 'manual';
    await page.goto('https://uchebnik.mos.ru/exam/challenge/1' + (manual ? '?manual' : ''));
    if (mode === 'redirect') {
      await page.evaluate(() => {
        document.querySelector('#save').onclick = () => {
          history.replaceState(null, '', '/exam/challenge/2');
          document.querySelector('#heading').textContent = 'ЗАДАНИЕ 2';
        };
      });
    }
    await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
    const pending = page.evaluate(async () => {
      const snapshotId = 'gaps';
      await fixtureMeshDom('read', { snapshotId });
      return fixtureMeshDom('answerQuestion', { snapshotId, answers: [
        { index: 0, value: 'лето' }, { index: 1, value: 'зима' },
      ] });
    });
    if (manual) {
      await page.getByText('Ошибка', { exact: true }).waitFor({ timeout: 3000 });
      await page.locator('#next').click();
    }
    const result = await pending;
    assert.equal(result.saved, mode === 'normal', JSON.stringify(result));
    assert.equal(result.advanced, false);
    if (manual) assert.match(result.reason, /Вы начали работать/);
    assert.deepEqual(await page.locator('input').evaluateAll(nodes => nodes.map(node => node.value)), ['лето', 'зима']);
  }
});

test('привязывает события к указанным датам и проверяет каждое размещение', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <main><p>ЗАДАНИЕ 1</p><p>Распределите события по времени</p>
      <div id="timeline"><div data-timeline-slot="1" data-timeline-date="1302 г."></div>
      <div data-timeline-slot="2" data-timeline-date="1309 г."></div></div>
      <div id="pool"><div draggable="true">Переезд</div><div draggable="true">Первый созыв</div></div>
      <button onclick="this.textContent='Изменить ответ'">Ответить</button>
    </main><style>[data-timeline-slot] {min-height: 48px; min-width: 120px; border: 1px solid}</style>
    <script>
      let carried;
      document.ondragstart = event => { carried = event.target; };
      document.ondrop = event => { event.target.append(carried); };
    </script>` }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const reply = await page.evaluate(async () => {
    const snapshotId = 'timeline';
    const { controls } = await globalThis.fixtureMeshDom('read', { snapshotId });
    const index = label => controls.findIndex(control => control.label === label);
    return globalThis.fixtureMeshDom('answerQuestion', { snapshotId, answers: [
      { index: index('Переезд'), pairIndex: index('1309 г.') },
      { index: index('Первый созыв'), pairIndex: index('1302 г.') },
    ] });
  });
  assert.deepEqual(reply, { applied: 2, saved: true, advanced: false });
  assert.deepEqual(await page.locator('[data-timeline-slot]').allInnerTexts(), ['Первый созыв', 'Переезд']);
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
      </main>` : path.endsWith('/3') ? `
        <main><p>ЗАДАНИЕ 3</p><p>Выберите подходящий вариант в выпадающем списке</p>
        <button onmousedown="document.querySelector('[role=option]').hidden=false">Ответ не указан...</button>
        <div role="option" hidden>тюрьмы</div></main>` : `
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
  await run('read', { snapshotId: 'before-user-input' });
  await page.getByText('ЗАДАНИЕ 1', { exact: true }).click();
  await assert.rejects(run('answer', { snapshotId: 'before-user-input', index: radio }), /Вы начали работать/);
  await page.goto('https://uchebnik.mos.ru/exam/challenge/2');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const matching = await run('read', { snapshotId: 'matching' });
  const index = matching.controls.findIndex(control => control.label === 'Слово');
  const pairIndex = matching.controls.findIndex(control => control.placeholder);
  assert.notEqual(index, -1);
  assert.notEqual(pairIndex, -1);
  await run('answer', { snapshotId: 'matching', index, pairIndex });
  assert.match(await page.locator('main').innerText(), /Ответ записан/);
  await page.goto('https://uchebnik.mos.ru/exam/challenge/3');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const dropdown = await run('read', { snapshotId: 'dropdown' });
  const dropdownIndex = dropdown.controls.findIndex(control => control.kind === 'combobox');
  assert.notEqual(dropdownIndex, -1);
  await run('open', { snapshotId: 'dropdown', index: dropdownIndex });
  assert.equal(await page.getByRole('option', { name: 'тюрьмы' }).isVisible(), true);
});

test('сохраняет пакет сортировки и пропусков после перерисовки и отклоняет потерянный перенос', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <style>.blank { display:inline-block; width:120px; height:24px } button { display:block }</style>
    <main><p>ЗАДАНИЕ 1</p><p id="instruction"></p><section id="task"></section><button id="save">Ответить</button></main>
    <script>
      const task = document.querySelector('#task');
      const instruction = document.querySelector('#instruction');
      let blockedUntil = 0;
      for (const type of ['pointerup', 'drop']) {
        task.addEventListener(type, () => { blockedUntil = performance.now() + 100; });
      }
      document.querySelector('#save').onclick = event => {
        if (performance.now() >= blockedUntil) event.target.textContent = 'Изменить ответ';
      };
      const mode = location.pathname.split('/').pop();
      let carried;
      if (mode.startsWith('sort')) {
        instruction.textContent = { sort: 'Распределите объекты по порядку', sort2: 'Упорядочивание элементов',
          sort3: 'Расставьте этапы' }[mode];
        const order = ['В', 'Б', 'А'];
        const draw = () => task.innerHTML = order.map((item, index) =>
          '<button data-rbd-draggable-id="' + item + '">' + (index + 1) + '. ' + item + '</button>').join('');
        task.onpointerdown = event => { carried = event.target.dataset.rbdDraggableId; };
        task.onpointerup = event => {
          const position = order.indexOf(event.target.dataset.rbdDraggableId);
          order.splice(order.indexOf(carried), 1);
          order.splice(position, 0, carried);
          draw();
        };
        draw();
      } else {
        instruction.textContent = 'Заполните пропуски подходящими по смыслу элементами';
        const pool = ['Первое слово', 'Второе слово'];
        const values = ['', ''];
        const draw = () => task.innerHTML = '<div id="bank">' + pool.map(item =>
          '<div draggable="true">' + item + '</div>').join('') + '</div>' + values.map((value, i) =>
          '<p>Строка ' + (i + 1) + ' <span class="blank" data-slot="' + i + '">' + (value || '&nbsp;') + '</span></p>').join('');
        task.ondragstart = event => { carried = event.target.textContent; };
        task.ondrop = event => {
          const slot = event.target.dataset.slot;
          if (mode === 'reject' && slot === '1') return;
          values[slot] = carried;
          pool.splice(pool.indexOf(carried), 1);
          if (values.every(Boolean)) {
            const save = document.querySelector('#save');
            save.disabled = true;
            setTimeout(() => { save.disabled = false; }, 650);
          }
          draw();
        };
        draw();
      }
    </script>` }));
  for (const mode of ['sort', 'sort2', 'sort3', 'fill', 'reject']) {
    await page.goto('https://uchebnik.mos.ru/exam/challenge/' + mode);
    await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
    const outcome = await page.evaluate(async mode => {
      const snapshotId = 'layout';
      const { controls } = await globalThis.fixtureMeshDom('read', { snapshotId });
      const index = label => controls.findIndex(control => control.label === label);
      const targets = controls.flatMap((control, index) => control.placeholder ? [index] : []);
      const input = mode.startsWith('sort') ? { order: ['3. А', '2. Б', '1. В'].map(index), answers: [] } : {
        answers: ['Первое слово', 'Второе слово'].map((label, position) => ({ index: index(label), pairIndex: targets[position] })),
      };
      return globalThis.fixtureMeshDom('answerQuestion', { snapshotId, ...input });
    }, mode);
    assert.equal(outcome.saved, mode !== 'reject', JSON.stringify(outcome));
    assert.equal(outcome.applied, mode.startsWith('sort') ? 3 : { fill: 2, reject: 1 }[mode]);
    assert.equal(await page.locator('#save').innerText(), mode === 'reject' ? 'Ответить' : 'Изменить ответ');
    if (mode.startsWith('sort')) assert.deepEqual(await page.locator('#task button').allInnerTexts(), ['1. А', '2. Б', '3. В']);
  }
});

test('перепроверяет линии соответствия после каждого перетаскивания и перед сохранением', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: `
      <style>
        .connector { position: absolute; width: 16px; height: 16px; cursor: grab; background: gray }
        svg { position: absolute; inset: 0; pointer-events: none }
      </style>
      <main><p>ЗАДАНИЕ 7</p><p>Установите соответствие между объектами двух столбцов</p>
        <svg width="450" height="430"></svg>
        <div class="connector" id="from" style="left:80px;top:150px"></div>
        <div class="connector" id="first" style="left:280px;top:150px"></div>
        <div class="connector" id="second" style="left:280px;top:210px"></div>
        <button onclick="this.textContent='Изменить ответ'">Ответить</button>
      </main>
      <script>
        let origin;
        document.addEventListener('pointerdown', event => { origin = event.target; });
        window.drops = [];
        document.addEventListener('pointerup', event => {
          const target = event.target;
          if (!origin || !target.matches('.connector')) return;
          drops.push(target.id);
          if (target.id === 'first' && drops.length === 1) return;
          setTimeout(() => {
            const svg = document.querySelector('svg');
            if (location.search && target.id === 'second') svg.replaceChildren();
            const a = origin.getBoundingClientRect();
            const b = target.getBoundingClientRect();
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            const attrs = { x1:a.x+8, y1:a.y+8, x2:b.x+8, y2:b.y+8, stroke:'blue' };
            for (const [name,value] of Object.entries(attrs)) line.setAttribute(name,value);
            svg.append(line);
            if (origin.isConnected) origin.replaceWith(origin.cloneNode());
          }, 70);
        });
      </script>`,
  }));
  for (const losesConnection of [false, true]) {
    await page.goto('https://uchebnik.mos.ru/exam/challenge/7' + (losesConnection ? '?reset' : ''));
    await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
    const result = await page.evaluate(async () => {
      const snapshotId = 'matching';
      const view = await fixtureMeshDom('read', { snapshotId });
      const [index, first, second] = view.controls.flatMap((control, id) => control.matching ? [id] : []);
      return fixtureMeshDom('answerQuestion', { snapshotId, answers: [
        { index, pairIndex: first }, { index, pairIndex: second },
      ] });
    });
    assert.deepEqual(await page.evaluate(() => drops), ['first', 'first', 'second']);
    assert.equal(result.applied, 2);
    assert.equal(result.saved, !losesConnection);
    assert.equal(await page.getByRole('button').innerText(), losesConnection ? 'Ответить' : 'Изменить ответ');
  }
});

test('выбирает несколько элементов в группе и сверяет список до сохранения', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <p id="question">ЗАДАНИЕ 7</p><p>Установите соответствие между объектами двух столбцов</p>
    <div class="RelationsPoint-inner" hidden>Соединитель</div>
    <button onclick="question.textContent='ЗАДАНИЕ 6'">Назад</button>
    <button onclick="remount()">Далее</button>
    <section class="GroupsEditMobile-selector">
      <h2>Группа</h2><button onclick="dialog.showModal()">Добавить объект</button>
    </section>
    <dialog>
      <div class="PlayerSelectorWrapper-answer" onclick="select(this)">Первый</div>
      <div class="PlayerSelectorWrapper-answer" onclick="select(this)">Второй</div>
      <button onclick="dialog.close()">Отменить</button>
      <button onclick="confirmOptions()">Подтвердить</button>
    </dialog>
    <button onclick="this.textContent='Изменить ответ'">Ответить</button>
    <script>
      const dialog = document.querySelector('dialog');
      const selectedClass = 'PlayerSelectorWrapper-selected';
      const group = document.querySelector('section');
      if (location.search === '?remount') {
        group.remove();
        document.querySelector('.RelationsPoint-inner').hidden = false;
      }
      function remount() {
        question.textContent = 'ЗАДАНИЕ 7';
        document.body.append(group);
      }
      let selectedOptions = new Set();
      function select(option) {
        const next = new Set(selectedOptions);
        if (next.has(option)) next.delete(option); else next.add(option);
        queueMicrotask(() => {
          selectedOptions = next;
          for (const item of dialog.querySelectorAll('.PlayerSelectorWrapper-answer')) {
            item.classList.toggle(selectedClass, selectedOptions.has(item));
          }
        });
      }
      function confirmOptions() {
        dialog.close();
        const selected = [...dialog.querySelectorAll('.' + selectedClass)];
        for (const option of location.search === '?missing' ? selected.slice(0, 1) : selected) {
          const listed = document.createElement('div');
          listed.className = 'GroupsEditMobile-answerBox';
          listed.textContent = option.innerText;
          document.querySelector('section').append(listed);
        }
      }
    </script>`,
  }));
  for (const scenario of ['', '?missing', '?remount']) {
    const missing = scenario === '?missing';
    await page.goto('https://uchebnik.mos.ru/exam/challenge/7' + scenario);
    await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
    const outcome = await page.evaluate(() => fixtureMeshDom('compactMatching', {
      question: '7', inputRevision: 0, groups: [['Группа', ['Первый', 'Второй']]],
    }));
    assert.equal(outcome.saved, !missing);
    assert.equal(outcome.applied, missing ? 0 : 2);
    const save = page.getByRole('button', { name: missing ? 'Ответить' : 'Изменить ответ' });
    assert.equal(await save.count(), 1);
  }
});
