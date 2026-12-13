import { chromium } from 'playwright';
import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function buildStore(out) {
  const pkg = join(out, 'extension');
  await mkdir(pkg, { recursive: false });
  // An allowlist deliberately excludes the installed profile's connection.json.
  for (const file of ['dom.js', 'worker.js', 'assessment.js', 'launch.js', 'media.js']) {
    await copyFile(join(root, 'extension', file), join(pkg, file));
  }
  for (const file of ['connect.html','connect.css','connect.js']) {
    await copyFile(join(root, 'store', file), join(pkg, file));
  }
  const manifest = JSON.parse(await readFile(join(root, 'extension/manifest.json'), 'utf8'));
  delete manifest.key;
  manifest.options_page = 'connect.html';
  manifest.name = 'МЭШ MCP — локальный коннектор';
  manifest.description = 'Соединяет Codex и Claude Code с Дневником МЭШ в вашем Chrome. Требуется локальный сервер МЭШ MCP для Windows.';
  manifest.icons = {};
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
    const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="100%" height="100%"><rect width="96" height="96" rx="22" fill="#304bcb"/><g stroke="white" fill="none" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 69V27L48 52L74 27V69"/></g><circle cx="48" cy="69" r="6" fill="#64f4d0"/></svg>';
    for (const size of [16, 32, 48, 128]) {
      const file = 'icon' + size + '.png';
      manifest.icons[size] = file;
      await page.setContent('<style>body{margin:0}div{box-sizing:border-box;padding:' +
        (size === 128 ? 16 : 0) + 'px;width:' + size + 'px;height:' + size + 'px}</style><div>' + mark + '</div>');
      await page.locator('div').screenshot({ path: join(pkg, file), omitBackground: true });
    }
    await page.setContent('<style>body{margin:0;padding:36px;font:20px/1.35 "Segoe UI",sans-serif;background:#142747;color:#dae5ff}h1{font-size:38px;margin:18px 0 8px;color:white}div{width:66px;height:66px}</style><div>' + mark + '</div><h1>МЭШ MCP</h1>Дневник и тесты МЭШ<br>в Codex и Claude Code');
    await page.screenshot({path:join(out, 'promo.png')});
  } finally { await browser.close(); }
  await writeFile(join(pkg,'manifest.json'), JSON.stringify(manifest,null,2));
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
    await page.getByText('Нет связи').waitFor();
    await page.screenshot({ path: join(out, 'setup.png') });
  } finally { await context.close(); }
  console.log(out);
}
