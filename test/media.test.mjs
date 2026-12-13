import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { collectQuestionMedia } from '../extension/media.js';
import { meshDom } from '../extension/dom.js';

test('выдаёт видимые медиа с привязкой к варианту и разрешёнными типами данных', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const wav = Buffer.alloc(44 + 64_000);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  await page.route('https://uchebnik.mos.ru/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/audio') return route.fulfill({ contentType: 'application/octet-stream', body: wav });
    if (url.pathname === '/wrong-type') return route.fulfill({ contentType: 'text/plain', body: 'private value' });
    if (url.pathname === '/captions') return route.fulfill({ contentType: 'text/vtt', body:
      'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nЭта реплика доступна в субтитрах.\n' });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
      <header><svg width="120" height="100"></svg></header>
      <main><p>ЗАДАНИЕ 1</p><p>Выберите один из нескольких вариантов</p>
        <label><input type="radio" aria-label="Ответ без названия"><svg width="100" height="55">
          <title>График</title><rect width="100" height="55" fill="#64c"/>
        </svg></label>
        <canvas width="80" height="40" aria-label="Иллюстрация к заданию"></canvas>
        <img hidden width="80" height="40" alt="Скрытая иллюстрация">
        <div><button aria-label="Play">Play</button><audio hidden src="/audio?token=internal-value"></audio></div>
        <audio controls src="/wrong-type?token=internal-value"></audio>
        <video controls width="240" height="120">
          <track kind="captions" src="/captions" srclang="ru">
        </video>
      </main>` });
  });
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  const snapshot = await page.evaluate(() => globalThis.fixtureMeshDom('read', { snapshotId: 'media' }));
  const metadata = await page.evaluate(collectQuestionMedia, { snapshotId: 'media' });
  assert.deepEqual(metadata.media.map(item => item.kind), ['image', 'image', 'audio', 'audio', 'video']);
  assert.equal(metadata.payloads.length, 0);
  assert.equal(snapshot.controls[metadata.media[0].controlIndex].kind, 'radio');
  assert.equal(metadata.media[1].controlIndex, undefined);
  const capture = await page.evaluate(collectQuestionMedia, { includePayloads: true, snapshotId: 'media' });
  assert.deepEqual(capture.payloads.map(payload => payload.mimeType), ['image/png', 'image/png', 'audio/wav']);
  for (const [index, item] of capture.media.slice(0, 3).entries()) assert.deepEqual(item.payloadIndexes, [index]);
  assert.equal(capture.media[3].reason, 'unsupportedMediaType');
  assert.equal(capture.media[4].captions, 'Эта реплика доступна в субтитрах.');
  assert.equal(capture.media[4].reason, 'captionsOnly');
  assert.doesNotMatch(JSON.stringify(capture), /internal-value|private value/);
  const excerpt = await page.evaluate(collectQuestionMedia, { includePayloads: true, snapshotId: 'media', audioOffset: 1 });
  assert.equal(excerpt.media[2].parts[0].startSeconds, 1);
  assert.equal(excerpt.media[2].parts[0].seconds, 1);
  assert.deepEqual(await page.evaluate(collectQuestionMedia, { includePayloads: true, snapshotId: 'stale' }),
    { media: [], payloads: [] });
});

test('связывает фоновые иллюстрации галереи с вариантами и открывает метки на рисунке', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://uchebnik.mos.ru/**', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: '<h1>ЗАДАНИЕ 1</h1><main></main>',
  }));
  await page.goto('https://uchebnik.mos.ru/exam/challenge/1');
  await page.addScriptTag({ content: 'globalThis.fixtureMeshDom = ' + meshDom.toString() });
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const src = canvas.toDataURL();
    document.querySelector('main').innerHTML = [1, 2].map(n => `
      <section><input type="radio" id="r${n}"><label for="r${n}">Ответ без названия</label>
      <div class="PlayerOptionCheckable-additionalMaterial">
        <div class="preview"><div class="PlayerMediaGalleryPreview-previewBox"></div></div>
      </div></section>`).join('');
    document.head.insertAdjacentHTML('beforeend', `<style>.preview{width:148px;height:100px;background-image:url("${src}")}</style>`);
  });
  const read = () => page.evaluate(() => globalThis.fixtureMeshDom('read', { snapshotId: 'fixture' }));
  const choices = await read();
  const result = await page.evaluate(collectQuestionMedia, { snapshotId: 'fixture', includePayloads: true });
  assert.equal(result.payloads.length, 2);
  assert.deepEqual(result.media.map(m => choices.controls[m.controlIndex].kind), ['radio', 'radio']);
  assert.notEqual(result.media[0].controlIndex, result.media[1].controlIndex);
  await page.evaluate(() => {
    document.querySelector('main').innerHTML = `
      <p>Выберите вариант в выпадающем списке на изображении</p>
      <div class="PlayerPage-testBody" style="position:relative">
        <img style="display:block;width:200px;height:100px">
        <div style="position:absolute;cursor:pointer;left:40px;top:15px;width:20px;height:20px"><svg></svg></div>
        <div style="position:absolute;left:0;top:0"><svg></svg></div>
      </div>`;
    document.querySelector('img + div').onclick = () => document.body.insertAdjacentHTML('beforeend',
      '<div><div><span><input type="radio"></span>Шкала</div><div><span><input type="radio"></span>Груз</div></div>');
  });
  const markers = await read();
  assert.equal(markers.controls.length, 1);
  assert.equal(markers.controls[0].kind, 'combobox');
  assert.deepEqual(markers.controls[0].imagePoint, { x: 25, y: 25 });
  await page.evaluate(() => globalThis.fixtureMeshDom('open', { index: 0, snapshotId: 'fixture' }));
  assert.deepEqual((await read()).controls.filter(c => c.kind === 'radio').map(c => c.label), ['Шкала', 'Груз']);
});
