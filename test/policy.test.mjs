import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { renewLocalKey } from '../src/bridge.mjs';
import { imageRevision } from '../src/compact.mjs';
import { diarySummary } from '../extension/summary.js';

test('возраст ключа, сохранение привязки и атомарная ротация', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mesh-key-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = pathToFileURL(join(root, 'settings.json'));
  const settings = { token: 'a'.repeat(64), issuedAt: 1, autoConnect: true, storePair: { token: 'b'.repeat(64) } };
  assert.equal(await renewLocalKey(file, settings, 100), settings);
  const updated = await renewLocalKey(file, settings, 31 * 86400000);
  assert.notEqual(updated.token, settings.token);
  assert.deepEqual(updated.storePair, settings.storePair);
  assert.deepEqual(JSON.parse(await readFile(file)), updated);
});

test('повторно используются только совпадающие упорядоченные наборы PNG', () => {
  const images = ['AA==','AQ=='].map(base64 => ({ base64, mimeType: 'image/png' }));
  const { imagesRevision } = imageRevision(images, 'new');
  assert.equal(imageRevision(images, imagesRevision).reuseImages, true);
  assert.equal(imageRevision(images.reverse(), imagesRevision).reuseImages, undefined);
  assert.deepEqual(imageRevision(images, undefined), {});
  assert.deepEqual(imageRevision([{mimeType:'audio/wav'}], imagesRevision), {});
});

for (const mode of ['read','draft','full']) test('ограничения MCP ' + mode, async t => {
  const client = new Client({ name: 'policy-test', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({command: process.execPath, args:['src/server.mjs'],
    env: { ...process.env, MESH_ACCESS: mode }}));
  const names = (await client.listTools()).tools.map(tool => tool.name);
  assert.ok(names.includes('mesh_summary'));
  assert.equal(names.includes('mesh_finish'), mode === 'full');
  for (const name of ['mesh_answer','mesh_answer_question','mesh_open_element','mesh_open_library_material'])
    assert.equal(names.includes(name), mode !== 'read');
  if (mode !== 'full') {
    const result = await client.callTool({ name: 'mesh_finish', arguments: {} }).catch(() => ({ isError:true }));
    assert.ok(result.isError);
  }
  const invalid = await client.callTool({ name:'mesh_summary', arguments:{kind:'homework',from:'2026-12-19',to:'2026-12-10'} });
  assert.equal(invalid.isError, true);
});

test('недельная сводка не возвращает устаревшие ID и объединяет повторяющиеся строки', async () => {
  const today = new Date(Date.now() + 3 * 3600000);
  const date = new Intl.DateTimeFormat('ru', {day:'numeric', month:'long', timeZone:'UTC'}).format(today);
  let page = 0;
  const section = async () => ({
    views:[{url:'https://school.mos.ru/diary/homeworks/homeworks'}],
    controls:['Прошедшие','Ближайшие'].map((label,id)=>({kind:'button',label,id})) });
  const result = await diarySummary({kind:'homework',period:'week'}, {section, open: async ({id}) => { page=id; },
    read:async()=>({ snapshotId:String(page), views:[{url:'https://school.mos.ru/diary/homeworks/homeworks',
      accessibility:[date,'Физика','09:00 - 09:45','Практикум',...(page?[]:['История','10:00 - 10:45','Чтение'])].join('\n')}],
      controls:['Практикум','Чтение'].map((label,i)=>({label,id:1+page*10+i,url:'https://school.mos.ru/diary/homeworks/homeworks/'+(i+1)+'_normal'})) })});
  assert.equal(result.items.length,2);
  assert.equal(result.items[0].id,11);
  assert.equal(result.items[1].id,undefined);
});
