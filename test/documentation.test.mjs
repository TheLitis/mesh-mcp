import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

test('illustrated guides link to the current ZIP and include local images and motion alternatives', async () => {
  const { version } = JSON.parse(await read('package.json'));
  const archive = '/releases/download/v' + version + '/Mesh-MCP-' + version + '-win-x64.zip';
  for (const file of ['README.md', 'docs/installation.md', 'PRIVACY.md', 'docs/demos.md']) {
    const source = await read(file);
    // Bare attachment URLs render as embedded players. Direct links can return 404 to anonymous readers.
    assert.doesNotMatch(source, /(?:\]\(|href=")https:\/\/github\.com\/user-attachments\//);
    if (file === 'README.md' || file === 'docs/installation.md') assert.ok(source.includes(archive), file + ': update the Windows download');
    for (const [, path] of source.matchAll(/(?:src|srcset)="(?!https:)([^"]+)"/g)) {
      const asset = new URL(path, new URL(file, root));
      assert.ok((await stat(asset)).size > 0, path);
    }
    for (const [image] of source.matchAll(/<img\b[^>]*>/g)) {
      assert.match(image, /alt="[^"]+"/, file + ': missing image description');
    }
  }
  const readme = await read('README.md');
  let bytes = 0;
  for (const name of ['diary', 'tabs']) {
    const stem = 'assets/motion/' + name;
    const picture = [...readme.matchAll(/<picture>[\s\S]*?<\/picture>/g)]
      .map(match => match[0]).find(block => block.includes(stem + '.webp'));
    assert.ok(picture?.includes('prefers-reduced-motion: reduce') && picture.includes(stem + '.png'), stem);
    bytes += (await stat(new URL(stem + '.webp', root))).size;
  }
  assert.ok(bytes < 6_000_000, 'README animations exceed the combined 6 MB budget');
});
