import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

test('illustrated guides link to the current ZIP and include local images and motion alternatives', async () => {
  const version = (await read('stable-version.txt')).trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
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
    const webp = await readFile(new URL(stem + '.webp', root));
    bytes += webp.length;
    assert.equal(webp.toString('ascii', 8, 12), 'WEBP');
    // RIFF chunks are word-aligned. Frame durations alternate 33/34 ms at 30 fps.
    let frames = 0, milliseconds = 0;
    for (let at = 12; at + 8 <= webp.length;) {
      const kind = webp.toString('ascii', at, at + 4);
      const size = webp.readUInt32LE(at + 4);
      assert.ok(at + 8 + size <= webp.length, stem + ': truncated chunk');
      if (kind === 'VP8X') {
        assert.equal(webp.readUIntLE(at + 12, 3) + 1, 960);
        assert.equal(webp.readUIntLE(at + 15, 3) + 1, 540);
      }
      if (kind === 'ANMF') {
        frames++;
        milliseconds += webp.readUIntLE(at + 20, 3);
      }
      at += 8 + size + (size & 1);
    }
    assert.equal(frames, 300, stem);
    assert.ok(Math.abs(milliseconds - 10_000) <= 1, stem);
  }
  assert.ok(bytes < 6_000_000, 'README animations exceed the combined 6 MB budget');
});
