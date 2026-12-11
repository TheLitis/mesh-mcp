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
