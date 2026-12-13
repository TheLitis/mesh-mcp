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
  for (const file of ['dom.js', 'worker.js', 'assessment.js', 'launch.js', 'media.js',
    'popup.html', 'popup.js', 'popup.css', 'icons/icon16.png', 'icons/icon32.png',
    'icons/icon48.png', 'icons/icon128.png']) {
    await copyFile(join(root, 'extension', file), join(pkg, file));
  }
  for (const file of ['connect.html', 'connect.css', 'connect.js']) {
    await copyFile(join(root, 'store', file), join(pkg, file));
  }
  const manifest = JSON.parse(await readFile(join(root, 'extension/manifest.json'), 'utf8'));
  delete manifest.key;
  manifest.options_page = 'connect.html';
  manifest.name = 'МЭШ MCP — локальный коннектор';
  manifest.description = 'Соединяет Codex и Claude Code с Дневником МЭШ в вашем Chrome. Требуется локальный сервер МЭШ MCP для Windows.';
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
    await page.screenshot({ path: join(out, 'setup.png') });
    const promo = await context.newPage();
    await promo.setViewportSize({ width: 440, height: 280 });
    const mark = await readFile(join(root, 'docs/media/logo.svg'), 'utf8');
    await promo.setContent(`<style>
      body { background:#0b152d; margin:0; color:white; font:21px/1.36 "Segoe UI",sans-serif; padding:33px }
      svg { width:62px; height:62px }
      h1 { margin:16px 0 5px; font-size:42px; letter-spacing:-1.5px }
      strong { color:#70efd1; font-weight:600 }
      aside { position:absolute; width:310px; height:310px; top:-190px; right:-185px; border:2px dashed #70efd173;
        border-radius:50%; box-shadow:0 0 0 27px #0b152d, 0 0 0 28px #70efd150, 0 0 0 56px #0b152d, 0 0 0 57px #70efd133 }
    </style><aside></aside>${mark}<h1>МЭШ MCP</h1>Дневник и тесты МЭШ<br>в <strong>Codex</strong> и <strong>Claude Code</strong>`);
    await promo.screenshot({ path: join(out, 'promo.png') });
  } finally { await context.close(); }
  console.log(out);
}
