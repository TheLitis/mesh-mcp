import { chromium } from 'playwright';
import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function buildStore(out) {
  const pkg = join(out, 'extension');
  await mkdir(pkg, { recursive: false });
  await mkdir(join(pkg, 'icons'));
  // An allowlist deliberately excludes the installed profile's connection.json.
  for (const file of ['dom.js', 'worker.js', 'assessment.js', 'launch.js', 'media.js', 'worker-helpers.js', 'diary.js', 'summary.js',
    'sky.png', 'horizon.png', 'popup.html', 'popup.js', 'popup.css', 'icons/icon16.png', 'icons/icon32.png',
    'icons/icon48.png', 'icons/icon128.png', 'icons/brand.png']) {
    await copyFile(join(root, 'extension', file), join(pkg, file));
  }
  for (const file of ['brand.png', 'connect.html', 'connect.css', 'connect.js']) {
    await copyFile(join(root, 'store', file), join(pkg, file));
  }
  const manifest = JSON.parse(await readFile(join(root, 'extension/manifest.json'), 'utf8'));
  delete manifest.key;
  manifest.options_page = 'connect.html';
  manifest.name = 'МЭШ mcp — локальный коннектор';
  manifest.description = 'Соединяет Codex и Claude Code с Дневником МЭШ в вашем Chrome. Требуется локальный сервер МЭШ mcp для Windows.';
  await writeFile(join(pkg, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return pkg;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = join(root, 'output', 'webstore', String(Date.now()));
  await mkdir(out, { recursive: true });
  const dir = await buildStore(out);
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
    viewport: { width: 1280, height: 800 },
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(new URL('connect.html', worker.url()).href);
    await page.getByText('Нужен код', { exact: true }).waitFor();
    await page.screenshot({ path: join(out, 'setup.png'), animations: 'disabled' });
    const promo = await context.newPage();
    await promo.setViewportSize({ width: 440, height: 280 });
    const mark = await readFile(join(root, 'docs/media/wordmark.svg'), 'utf8');
    const sky = (await readFile(join(dir, 'sky.png'))).toString('base64');
    await promo.setContent(`<style>
      body { background:linear-gradient(90deg,#091a41 12%,#091a41ec 44%,transparent 71%),
        url("data:image/png;base64,${sky}") 44px center / auto 100% no-repeat #091a41;
        margin:0; color:white; font:16px/1.35 "Segoe UI",sans-serif; padding:28px }
      svg { width:168px; height:35px }
      header { display:flex; align-items:center; gap:10px; font-size:20px; font-weight:700 }
      h1 { margin:35px 0 17px; font-size:31px; letter-spacing:-1.3px; line-height:1.1 }
      strong { color:#70efd1; font-weight:700 }
    </style><header>${mark}</header><h1>Домашние<br>задания <strong>в чате</strong></h1>Codex · Claude Code`);
    await promo.screenshot({ path: join(out, 'promo.png') });
  } finally { await context.close(); }
  console.log(out);
}
