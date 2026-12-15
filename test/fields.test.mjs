import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { describeAssessment } from '../extension/assessment.js';
import { meshDom } from '../extension/dom.js';

// Each synthetic player is served entirely by this route in a disposable browser.
async function fixture(t, format, instruction, content) {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <p>ЗАДАНИЕ 1</p><p>${instruction}</p>
    ${content}
    <button id="save" onclick="window.saved++; this.textContent='Изменить ответ'">Ответить</button>
    <button onclick="document.querySelector('p').textContent='ЗАДАНИЕ 2'">Далее</button>
    <script>window.saved = 0</script>
  ` }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  let snapshotId;
  const invoke = (method, args) => page.evaluate(([op, options]) => fixtureMeshDom(op, options),
    [method, { snapshotId, ...args }]);
  const read = async () => {
    snapshotId = crypto.randomUUID();
    const { controls, accessibility } = await invoke('read');
    const info = describeAssessment([accessibility], controls);
    assert.equal(info.format, format);
    return controls.map((control, index) => ({ ...control, index }));
  };
  const submit = async answers => {
    const outcome = await invoke('answerQuestion', { answers, advance: true });
    assert.deepEqual(outcome, { applied: answers.length, saved: true, advanced: true });
    assert.equal(await page.evaluate(() => window.saved), 1);
    assert.equal(await page.locator('p').first().innerText(), 'ЗАДАНИЕ 2');
  };
  return { page, read, invoke, submit };
}

test('множественный ввод запрещает изменение образца до первого действия', async t => {
  const { page, read, invoke, submit } = await fixture(t, 'multipleInputs', 'Введите ответы в нескольких полях', `
    <input aria-label="Длина" type="number"><input aria-label="Образец" readonly value="5">
    <textarea aria-label="Единица измерения"></textarea>`);
  const [length, sample, unit] = await read();
  const answers = [{ index: length.index, value: '12' }, { index: sample.index, value: '99' }];
  const rejected = await invoke('answerQuestion', { answers });
  assert.equal(rejected.saved, false);
  assert.equal(rejected.applied, 0);
  assert.equal(await page.locator('input').first().inputValue(), '');
  assert.equal(await page.locator('[readonly]').inputValue(), '5');
  await read();
  await submit([answers[0], { index: unit.index, value: 'м' }]);
  assert.equal(await page.locator('textarea').inputValue(), 'м');
});

test('ждёт проверки двух полей и не сохраняет сброшенное значение', async t => {
  const { page, read, invoke, submit } = await fixture(t, 'multipleInputs', 'Введите ответы в нескольких полях',
    '<textarea aria-label="Первое"></textarea><textarea aria-label="Второе"></textarea>');
  await page.evaluate(() => {
    const [first, second] = document.querySelectorAll('textarea');
    const save = document.querySelector('#save');
    second.oninput = () => {
      save.disabled = true;
      setTimeout(() => {
        if (first.value === '2') first.value = '';
        save.disabled = false;
      }, 240);
    };
  });
  const [a, b] = await read();
  const answers = [{ index: a.index, value: '2' }, { index: b.index, value: '1' }];
  const result = await invoke('answerQuestion', { answers });
  assert.equal(result.saved, false);
  assert.match(result.reason, /изменился до сохранения/);
  assert.equal(await page.evaluate(() => window.saved), 0);
  await page.locator('textarea').last().fill('');
  await read();
  await submit([{ index: a.index, value: '1' }, answers[1]]);
});

test('слова в тексте сохраняются в нужных пропусках после замены полей', async t => {
  const { page, read, submit } = await fixture(t, 'textGaps', 'Впишите в пропуски подходящее по смыслу слово', `
    <section>День сменяется <input>, весна сменяется <input>.</section>
    <script>
      document.querySelector('section').oninput = () => {
        for (const field of document.querySelectorAll('input')) field.replaceWith(field.cloneNode(true));
      };
    </script>`);
  const [first, second] = await read();
  await submit([{ index: second.index, value: 'летом' }, { index: first.index, value: 'ночью' }]);
  assert.deepEqual(await page.locator('input').evaluateAll(fields => fields.map(f => f.value)), ['ночью', 'летом']);
});

test('выбор варианта ждёт доступности кнопки без повторного нажатия', async t => {
  const { page, read, submit } = await fixture(t, 'dropdownGaps', 'Выберите один вариант в выпадающем списке',
    '<label><input type="radio" name="choice">А</label><label><input type="radio" name="choice">Б</label>');
  await page.evaluate(() => {
    const save = document.querySelector('#save');
    save.disabled = true;
    window.clicks = 0;
    document.querySelector('input').onclick = () => {
      window.clicks++;
      setTimeout(() => { save.disabled = false; }, 250);
    };
  });
  const [first] = await read();
  await submit([{ index: first.index }]);
  assert.equal(await page.evaluate(() => window.clicks), 1);
});

test('списки в тексте распознаются до общего выбора и переживают перерисовку', async t => {
  const { page, read, submit } = await fixture(t, 'dropdownGaps', 'Выберите один вариант в выпадающем списке', `
    <section>Север <select aria-label="А"><option>Тепло</option><option>Холодно</option></select>
      Юг <select aria-label="Б"><option>Холодно</option><option>Тепло</option></select></section>
    <script>
      document.querySelector('section').onchange = () => {
        for (const list of document.querySelectorAll('select')) {
          const next = list.cloneNode(true);
          next.selectedIndex = list.selectedIndex;
          list.replaceWith(next);
        }
      };
    </script>`);
  const [first, second] = await read();
  await submit([{ index: first.index, value: 'Холодно' }, { index: second.index, value: 'Тепло' }]);
  assert.deepEqual(await page.locator('select').evaluateAll(lists => lists.map(l => l.value)), ['Холодно', 'Тепло']);
});

test('выпадающий список открывается по mousedown и закрывается после выбора', async t => {
  const { page, read, invoke } = await fixture(t, 'dropdownGaps', 'Выпадающий список в тексте', `
    <button id="field" aria-haspopup="listbox" onmousedown="document.querySelector('dialog').showModal()">Ответ не указан</button>
    <dialog onkeydown="if(event.key==='Escape')this.close()">
      <div role="option" onclick="document.querySelector('#field').textContent=this.textContent">лето</div>
    </dialog>`);
  const field = (await read()).find(c => c.kind === 'combobox');
  await invoke('open', { index: field.index });
  const option = (await read()).find(c => c.kind === 'option');
  await invoke('answer', { index: option.index });
  assert.equal(await page.locator('#field').innerText(), 'лето');
  assert.equal(await page.locator('dialog').isVisible(), false);
});

test('смешанная таблица различает поле, список и обычные ячейки', async t => {
  const { page, read, submit } = await fixture(t, 'table', 'Заполните пустые ячейки таблицы', `
    <table><thead><tr><th>Тело</th><th>Масса</th><th>Единицы</th></tr></thead>
      <tbody><tr><th>Куб</th><td><input type="number" onblur="window.blurred=true"></td>
      <td><select><option>м</option><option>кг</option></select></td></tr>
      <tr><th>Шар</th><td>12</td><td>кг</td></tr></tbody></table>`);
  const fields = (await read()).filter(c => c.editable || ['combobox', 'select'].includes(c.kind));
  assert.deepEqual(fields.map(c => c.kind), ['number', 'select']);
  assert.deepEqual(fields.map(c => c.label), ['Куб · Масса', 'Куб · Единицы']);
  await submit([{ index: fields[0].index, value: '4' }, { index: fields[1].index, value: 'кг' }]);
  assert.equal(await page.evaluate(() => window.blurred), true);
  assert.equal(await page.locator('input').inputValue(), '4');
  assert.equal(await page.locator('select').inputValue(), 'кг');
});

test('четыре списка таблицы принимают подписи из соседнего с радио текстового узла', async t => {
  const { page, read, invoke, submit } = await fixture(t, 'table', 'Заполните пустые ячейки таблицы', `
    <style>td{width:120px;height:24px;cursor:pointer}</style>
    <table><tbody></tbody></table><aside></aside>
    <script>
      const state = ['', '', '', ''];
      const redraw = () => {
        const body = document.querySelector('tbody');
        body.innerHTML = state.map((s, i) => '<tr><th>Строка ' + i + '</th><td><span>' + s + '</span></td></tr>').join('');
        body.querySelectorAll('td').forEach((cell, i) => cell.onmousedown = () => {
          const popover = document.querySelector('aside');
          const labels = ['Первый', 'Второй', 'Третий', 'Четвёртый'];
          if (window.duplicates) labels.push('Первый');
          popover.innerHTML = labels.map(label => '<div><input type="radio" name="item"><span>' + label + '</span></div>').join('');
          popover.querySelectorAll('input').forEach((input, j) => input.onchange = () => {
            state[i] = labels[j];
            if (window.reset && i === 3) state[0] = '';
            redraw();
          });
        });
      };
      redraw();
    </script>`);
  const batch = async () => {
    const controls = await read();
    return ['Первый', 'Второй', 'Третий', 'Четвёртый'].map((value, i) =>
      ({ index: controls.find(c => c.kind === 'combobox' && c.label === 'Строка ' + i).index, value }));
  };
  await page.evaluate(() => { window.duplicates = true; });
  const ambiguous = await invoke('answerQuestion', { answers: await batch() });
  assert.equal(ambiguous.saved, false);
  assert.equal(ambiguous.applied, 0);
  await page.evaluate(() => { window.duplicates = false; window.reset = true; });
  const reset = await invoke('answerQuestion', { answers: await batch() });
  assert.equal(reset.saved, false);
  assert.equal(reset.applied, 4, JSON.stringify(reset));
  assert.equal(await page.evaluate(() => window.saved), 0);
  await page.evaluate(() => { window.reset = false; state.fill(''); redraw(); });
  await submit(await batch());
  assert.deepEqual(await page.locator('td').allTextContents(), ['Первый', 'Второй', 'Третий', 'Четвёртый']);
});
