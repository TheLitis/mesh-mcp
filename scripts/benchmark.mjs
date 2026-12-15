import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { getEncoding } from 'js-tiktoken';
import { compactView } from '../src/compact.mjs';

const enc = getEncoding('o200k_base');
const count = value => enc.encode(value, [], []).length;
const round = value => Math.round(value * 100) / 100;
if (!process.argv.includes('--live')) {
  const view = { snapshotId: '00000000-0000-4000-8000-000000000001', assessment: { number: 2 },
    controls: ['Зима', 'Весна', 'Лето', 'Осень'].map((label, i) => ({ id: i + 1, kind: 'radio', label })),
    views: [{ accessibility: 'ЗАДАНИЕ 2\nВыберите один вариант\nКогда начинается учебный год?\nЗима\nВесна\nЛето\nОсень\nОтветить' }] };
  const full = count(JSON.stringify(view));
  const start = performance.now();
  const compact = compactView(structuredClone(view), { since: 'new' });
  for (let i = 0; i < 1000; i++) compactView(structuredClone(view), { since: compact.revision });
  const ms = round((performance.now() - start) / 1001);
  const delta = compactView(structuredClone(view), { since: compact.revision });
  const tokens = count(JSON.stringify(delta));
  console.log({ full, compact: count(JSON.stringify(compactView(structuredClone(view)))), unchanged: tokens, meanMs: ms });
  if (!delta.unchanged || tokens >= full || tokens > 80) throw Error('Delta response budget exceeded');
} else {
  const client = new Client({ name: 'mesh-benchmark', version: '1' });
  const server = process.env.MESH_BENCH_SERVER || 'src/server.mjs';
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server, '--read-only'] }));
  try {
    const tools = (await client.listTools()).tools;
    console.log({ tools: tools.length, schemaTokens: count(JSON.stringify(tools)) });
    const run = async (name, args) => {
      const start = performance.now();
      const result = await client.callTool({ name, arguments: args });
      const ms = round(performance.now() - start);
      if (result.isError) throw Error(result.content[0].text);
      const text = result.content[0].text;
      const data = JSON.parse(text);
      console.log(JSON.stringify({ name, kind: args.kind, ms, input: count(JSON.stringify({ name, arguments: args })),
        textTokens: count(text), images: result.content.filter(c => c.type === 'image').length,
        items: data.items?.length, empty: data.emptyOrUnrecognized, truncated: data.truncated, reuse: data.reuseImages }));
      return data;
    };
    const ids = process.argv.slice(2).filter(s => /^\d+$/.test(s));
    if (ids.length) {
      for (const challengeId of ids) {
        const opts = { challengeId, includeImages: true };
        const first = await run('mesh_read', { ...opts, imagesSince: 'new' });
        await run('mesh_read', { ...opts, imagesSince: first.imagesRevision });
      }
    } else {
      for (const kind of ['grades','schedule','debts','homework']) {
        for (let i = 0; i < 2; i++) await run('mesh_summary', { kind });
        if (kind === 'homework') await run('mesh_summary', { kind, period:'week' });
        if (kind === 'homework' || kind === 'schedule') await run('mesh_' + kind, {});
      }
    }
  } finally { await client.close(); }
}
