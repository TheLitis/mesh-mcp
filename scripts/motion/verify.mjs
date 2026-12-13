import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { statSync, copyFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const out = 'output/motion12/';
const loops = ['diary', 'tabs'];
for (const name of [...loops, 'homework']) {
  const file = out + name + '.mp4';
  const info = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }),
  );
  const [v, s] = info.streams;
  assert.deepEqual(
    [v.width, v.height, v.avg_frame_rate, v.codec_name, s.codec_name, s.channels],
    [1920, 1080, '60/1', 'h264', 'aac', 2],
  );
  assert.equal(+v.duration, name === 'homework' ? 30 : 10);
  assert.ok(Math.abs(+v.duration - Number(s.duration)) < 0.04);
  assert.ok(statSync(file).size < 10_000_000);
  console.log(name, v.nb_frames, 'frames,', v.duration, 's');
}
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage();
  let total = 0;
  for (const name of loops) {
    total += statSync(out + name + '.webp').size;
    await page.goto(pathToFileURL(out + name + '.webp').href);
    const sizes = await page.locator('img').evaluate((i) => [i.naturalWidth, i.naturalHeight]);
    assert.deepEqual(sizes, [960, 540]);
    const img = await page.goto(pathToFileURL(out + name + '.png').href);
    assert.ok(img.ok());
    assert.deepEqual(
      await page.locator('img').evaluate((i) => [i.naturalWidth, i.naturalHeight]),
      [1200, 675],
    );
  }
  assert.ok(total < 6_000_000);
  console.log(total, 'bytes of WebP');
  if (process.argv.includes('--publish-assets')) {
    for (const n of loops)
      for (const ext of ['png', 'webp']) {
        copyFileSync(out + n + '.' + ext, 'assets/motion/' + n + '.' + ext);
      }
  }
} finally {
  await browser.close();
}
