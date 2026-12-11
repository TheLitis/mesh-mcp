import { chromium } from 'playwright';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const diaryUrl = 'https://school.mos.ru/';
export const profilePath = join(process.env.LOCALAPPDATA || homedir(), 'MeshMcp', 'Chrome');

export function isMesh(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['school.mos.ru', 'dnevnik.mos.ru', 'uchebnik.mos.ru',
      'journal.mos.ru', 'mesh.mos.ru'].some(host => url.hostname === host || url.hostname.endsWith('.' + host));
  } catch {
    return false;
  }
}

export async function launchBrowser(options = {}) {
  const context = await chromium.launchPersistentContext(profilePath, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    ...options,
  });
  context.setDefaultTimeout(5000);
  return context;
}

export async function connectExistingChrome() {
  const endpoint = new URL('extension://chrome');
  if (process.env.MESH_CHROME_PROFILE) {
    endpoint.pathname = '/' + encodeURIComponent(process.env.MESH_CHROME_PROFILE);
  }
  const browser = await chromium.connectOverCDP(endpoint.href, {
    headers: {
      'x-playwright-extension-client-name': 'МЭШ MCP',
      'x-playwright-extension-tab-group': 'false',
    },
    timeout: 55_000,
    noDefaults: true,
  });
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close();
    throw new Error('В расширении Chrome выберите вкладку МЭШ.');
  }
  return {
    pages: () => context.pages().filter(page => isMesh(page.url())),
    newPage: () => context.newPage(),
    once: (event, listener) => browser.once(event === 'close' ? 'disconnected' : event, listener),
    close: () => browser.close(),
  };
}

if (process.argv.includes('--sign-in')) {
  const context = await launchBrowser();
  await (context.pages()[0] || await context.newPage()).goto(diaryUrl, {
    waitUntil: 'domcontentloaded',
  });
  console.log('Chrome для входа в МЭШ открыт. Закройте это окно после входа.');
  await new Promise(resolve => context.once('close', resolve));
}
