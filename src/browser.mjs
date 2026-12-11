import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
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
  const chromeData = join(process.env.LOCALAPPDATA || homedir(), 'Google', 'Chrome', 'User Data');
  let connectionFile;
  try {
    connectionFile = await readFile(join(chromeData, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('Включите удалённую отладку в Chrome (chrome://inspect/#remote-debugging) и повторите вызов.');
  }
  const [port, path] = connectionFile.trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      !/^\/devtools\/browser\/[a-z\d-]+$/i.test(path ?? '')) {
    throw new Error('Chrome вернул некорректный адрес отладки. Выключите и снова включите отладку в Chrome.');
  }
  const browser = await chromium.connectOverCDP(`ws://127.0.0.1:${port}${path}`, {
    timeout: 55_000,
    noDefaults: true,
  }).catch(() => {
    throw new Error('Не удалось подключиться к Chrome. Проверьте, что отладка включена, и разрешите подключение в диалоге Chrome.');
  });
  return connectedContext(browser);
}

export async function connectChromeExtension() {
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
  return connectedContext(browser);
}

async function connectedContext(browser) {
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close();
    throw new Error('Подключение не предоставило доступ к профилю Chrome. Откройте вкладку МЭШ и повторите вызов.');
  }
  const ownedPages = new Set();
  return {
    pages: () => context.pages().filter(page => isMesh(page.url())),
    newPage: async () => {
      const page = await context.newPage();
      ownedPages.add(page);
      return page;
    },
    once: (event, listener) => browser.once(event === 'close' ? 'disconnected' : event, listener),
    close: async () => {
      await Promise.allSettled([...ownedPages].map(page => page.close({ reason: 'МЭШ MCP отключён' })));
      await browser.close();
    },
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
