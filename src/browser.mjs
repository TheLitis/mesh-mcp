import { chromium } from 'playwright';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const diaryUrl = 'https://school.mos.ru/';
export const profilePath = join(process.env.LOCALAPPDATA || homedir(), 'MeshMcp', 'Chrome');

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

if (process.argv.includes('--sign-in')) {
  const context = await launchBrowser();
  await (context.pages()[0] || await context.newPage()).goto(diaryUrl, {
    waitUntil: 'domcontentloaded',
  });
  console.log('Chrome для входа в МЭШ открыт. Закройте это окно после входа.');
  await new Promise(resolve => context.once('close', resolve));
}
