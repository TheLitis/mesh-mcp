import { randomUUID } from 'node:crypto';
import { diaryUrl, isMesh, launchBrowser } from './browser.mjs';

const controls = [
  'button', 'a[href]', 'summary', '[role=button]', '[role=tab]', '[role=link]',
  'label:has(input)', 'input:not([type=hidden])', 'textarea', 'select',
  '[role=checkbox]', '[role=radio]', '[role=option]', '[contenteditable=true]',
].join(',');
const actionSelector = controls + ',[tabindex]:not([tabindex="-1"])';
const answerRoles = ['checkbox', 'radio', 'option'];
const diarySections = {
  Расписание: new URL('/diary/schedules', diaryUrl).href,
  Задания: new URL('/diary/homeworks/homeworks', diaryUrl).href,
};
const submission = /^(?:завершить(?: тест(?:ирование)?)?|закончить(?: тест(?:ирование)?)?|отправить(?: (?:тест|ответы|результат))?|сдать(?: тест)?|подтвердить|да(?:,? завершить)?)$/iu;
const scoreLine = /\b\d+(?:[.,]\d+)?\s*(?:\/|из)\s*\d+(?:[.,]\d+)?\s*балл|(?:балл|результат|оценка|правильн).{0,55}\d|\d.{0,30}(?:балл|правильн)/iu;

function publicPageUrl(value) {
  const { origin, pathname } = new URL(value);
  return origin + pathname;
}

// Runs inside the page. Return only rendered controls, with a way to recheck their identity.
function collectControls(elements) {
  function selector(element) {
    const path = [];
    while (element.parentElement) {
      const position = Array.prototype.indexOf.call(element.parentElement.children, element) + 1;
      path.unshift(':nth-child(' + position + ')');
      element = element.parentElement;
    }
    return 'html > ' + path.join(' > ');
  }
  return elements.flatMap(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!rect.width || !rect.height || style.visibility !== 'visible' ||
        element.closest('[inert], [aria-hidden=true]')) return [];
    const input = element instanceof HTMLInputElement ? element : element.querySelector('input');
    const kind = input?.type || element.getAttribute('role') || element.localName;
    if (['password', 'hidden', 'file'].includes(kind)) return [];
    const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.innerText).filter(Boolean).join(' ');
    const formLabel = Array.from((input || element).labels || [], item => item.innerText).join(' ');
    const label = (element.getAttribute('aria-label') || labelled || formLabel || element.innerText ||
      element.getAttribute('placeholder') || element.getAttribute('title') ||
      (kind === 'submit' ? element.value : '') || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const selected = element.getAttribute('aria-checked') ?? element.getAttribute('aria-selected') ??
      element.getAttribute('aria-pressed') ?? (['checkbox', 'radio'].includes(kind) ? input?.checked : undefined);
    const anchor = element.closest('a[href]');
    const href = anchor?.href;
    const editable = ['text', 'number', 'search', 'textarea'].includes(kind) || element.isContentEditable;
    const options = element instanceof HTMLSelectElement ? Array.from(element.options).flatMap((option, index) => {
      if (option.disabled || option.hidden || option.closest('optgroup')?.disabled) return [];
      return [{ label: option.label, selected: option.selected, index }];
    }) : undefined;
    return [{
      selector: selector(element), kind, label, href, opensTab: anchor?.target === '_blank',
      selected: selected === true || selected === 'true',
      editable, disabled: element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true',
      dialog: Boolean(element.closest('dialog, [role=dialog], [role=alertdialog]')),
      options,
    }];
  });
}

export class Mesh {
  #launch;
  #context;
  #page;
  #snapshot;
  #pending = Promise.resolve();

  constructor(launch = launchBrowser) {
    this.#launch = launch;
  }

  run(action) {
    const job = this.#pending.then(action);
    this.#pending = job.catch(() => {});
    return job;
  }

  async close() {
    await this.#context?.close();
    this.#context = undefined;
    this.#page = undefined;
    this.#snapshot = undefined;
  }

  async browser() {
    if (!this.#context) {
      this.#context = await this.#launch();
      this.#context.once('close', () => {
        this.#context = undefined;
        this.#page = undefined;
        this.#snapshot = undefined;
      });
    }
    if (!this.#page || this.#page.isClosed()) {
      const pages = this.#context.pages();
      const meshPages = pages.filter(page => isMesh(page.url()));
      const visible = await Promise.all(meshPages.map(page =>
        page.evaluate(() => document.visibilityState === 'visible').catch(() => false)));
      this.#page = meshPages.find((_, index) => visible[index]) || meshPages[0] ||
        pages[0] || await this.#context.newPage();
      if (this.#page.url() === 'about:blank') await this.goto(diaryUrl);
    }
    return this.#page;
  }

  async goto(url) {
    await this.#page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    this.#snapshot = undefined;
  }

  async openDiary() {
    await this.browser();
    if (!this.#page.url().startsWith(diaryUrl + 'diary/') || new URL(this.#page.url()).pathname === '/diary/') {
      await this.goto(diarySections.Расписание);
    }
    return this.inspect();
  }

  async section(name) {
    const view = await this.inspect();
    if (view.status === 'page_loading_or_empty' && isMesh(this.#page.url()) &&
        new URL(this.#page.url()).pathname === '/diary/') {
      await this.goto(diarySections[name]);
      return this.inspect();
    }
    if (view.status !== 'ok') return view;
    const entries = this.#snapshot.entries;
    const candidates = entries.flatMap((item, index) =>
      item.label.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru') && !item.disabled
        ? [index + 1] : []);
    if (candidates.length === 1) return this.activate(view.snapshotId, candidates[0]);
    if (candidates.length === 0 && this.#page.url() !== diarySections[name]) {
      await this.goto(diarySections[name]);
      return this.inspect();
    }
    return { ...view, section: name, sectionControls: candidates };
  }

  async inspect({ start = 0, limit = 100, includeImages = false, query = '', includeText = true } = {}) {
    const page = await this.browser();
    if (isMesh(page.url()) && new URL(page.url()).pathname.startsWith('/diary/')) {
      await Promise.race([
        page.getByRole('link', { name: /^(Расписание|Задания)$/ }).first()
          .waitFor({ timeout: 3500 }).catch(() => {}),
        page.waitForURL(url => !url.pathname.startsWith('/diary/'), { timeout: 3500 }).catch(() => {}),
      ]);
    }
    if (isMesh(page.url()) && new URL(page.url()).pathname === '/') {
      await page.getByText('Загрузка конфигурации', { exact: true })
        .waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
      if (await page.getByText('Войти', { exact: true }).first().isVisible()) {
        this.#snapshot = undefined;
        return { status: 'login_required', host: new URL(page.url()).hostname,
          message: 'МЭШ показывает форму входа. Войдите в открытом Chrome и прочитайте страницу снова.' };
      }
    }
    if (!isMesh(page.url())) {
      this.#snapshot = undefined;
      return { status: 'login_required', host: new URL(page.url()).hostname,
        message: 'Войдите в МЭШ в открытом окне Chrome, затем снова прочитайте страницу.' };
    }
    const views = [];
    const images = [];
    const entries = [];
    for (const frame of page.frames().filter(item => isMesh(item.url()))) {
      const root = frame.locator('body');
      if (!(await root.count())) continue;
      await frame.getByText('Загрузка конфигурации', { exact: true })
        .waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
      const aria = (await root.ariaSnapshot({ timeout: 5000 }))
        .split('\n').filter(line => !/^\s*- \/url:/.test(line)).join('\n');
      const text = await root.innerText();
      views.push({
        url: publicPageUrl(frame.url()),
        ...(includeText && { accessibility: aria.slice(0, 38000) }),
        truncated: aria.length > 38000,
        scoreCandidates: text.split('\n').map(line => line.trim()).filter(line => scoreLine.test(line)).slice(0, 30),
      });
      const elements = await frame.locator(actionSelector).evaluateAll(collectControls);
      for (const item of elements) {
        if (!item.label && !item.editable && !item.options && !answerRoles.includes(item.kind)) continue;
        entries.push({ ...item, frame, frameUrl: frame.url() });
      }
      if (includeImages) {
        const media = frame.locator('main img:visible, article img:visible, main canvas:visible, [role=img]:visible');
        for (const image of (await media.all()).slice(0, 8 - images.length)) {
          const box = await image.boundingBox();
          if (box && box.width >= 32 && box.height >= 25 && box.width * box.height <= 1_500_000) {
            images.push(await image.screenshot({ timeout: 2500 }));
          }
        }
      }
    }
    if (!entries.length && !views.some(view => view.scoreCandidates.length)) {
      this.#snapshot = undefined;
      return { status: 'page_loading_or_empty', views, images };
    }
    const snapshotId = randomUUID();
    this.#snapshot = { snapshotId, page, entries };
    const search = query.trim().toLocaleLowerCase('ru');
    const indexed = entries.map((entry, index) => ({ entry, id: index + 1 }));
    const matches = search ? indexed.filter(({ entry }) => entry.label.toLocaleLowerCase('ru').includes(search)) : indexed;
    return {
      status: 'ok', snapshotId, views,
      totalControls: entries.length,
      ...(search && { matchingControls: matches.length }),
      controls: matches.slice(start, start + limit).map(({ entry, id }) => ({
        id, label: entry.label, kind: entry.kind,
        ...(entry.selected && { selected: true }),
        ...(entry.editable && { editable: true }),
        ...(entry.options && { options: entry.options.map(({ label, selected }) => ({ label, selected })) }),
        ...(entry.disabled && { disabled: true }),
        ...(entry.dialog && { dialog: true }),
      })),
      images,
    };
  }

  async target(snapshotId, id) {
    const snapshot = this.#snapshot;
    const item = snapshot?.entries[id - 1];
    if (!item || snapshot.snapshotId !== snapshotId || snapshot.page !== this.#page ||
        !isMesh(this.#page.url()) || item.frame.url() !== item.frameUrl) {
      throw new Error('Снимок устарел. Прочитайте текущую страницу и используйте новый ID.');
    }
    const locator = item.frame.locator(item.selector);
    const [current] = await locator.evaluateAll(collectControls);
    if (!current || current.kind !== item.kind || current.label !== item.label ||
        current.href !== item.href || current.dialog !== item.dialog || current.disabled) {
      throw new Error('Элемент изменился или недоступен. Прочитайте страницу заново.');
    }
    if (current.href && !isMesh(current.href)) {
      throw new Error('Ссылка ведёт за пределы сервисов МЭШ.');
    }
    return { current, locator };
  }

  async activate(snapshotId, id, finishing = false) {
    const { current, locator } = await this.target(snapshotId, id);
    if (current.editable || current.options || answerRoles.includes(current.kind) ||
        (finishing ? !submission.test(current.label) : submission.test(current.label))) {
      throw new Error(finishing ? 'Выберите видимую кнопку завершения или подтверждения.' :
        'Для ответов и завершения используйте отдельные инструменты.');
    }
    const popupTimeout = current.opensTab ? 8000 : current.label === 'Перейти' ? 3500 : 0;
    return this.mutate(() => locator.click(), popupTimeout);
  }

  async answer(snapshotId, id, value) {
    const { current, locator } = await this.target(snapshotId, id);
    if (typeof value === 'string') {
      if (current.options) {
        const matches = current.options.filter(option => option.label === value);
        if (matches.length !== 1) throw new Error('Выберите однозначный доступный вариант из списка.');
        if (matches[0].selected) return this.inspect();
        return this.mutate(() => locator.selectOption({ index: matches[0].index }));
      }
      if (!current.editable) throw new Error('Выберите поле, в которое можно ввести текст.');
      return this.mutate(() => locator.fill(value));
    }
    if (typeof value === 'boolean' && current.kind === 'checkbox') {
      if (current.selected === value) return this.inspect();
      return this.mutate(() => locator.click());
    }
    if (value !== undefined || current.editable || current.options || submission.test(current.label) || current.href) {
      throw new Error('Передайте текст для поля или выберите видимый вариант ответа.');
    }
    if (current.selected) return this.inspect();
    return this.mutate(() => locator.click());
  }

  async mutate(action, popupTimeout = 0) {
    const pages = new Set(this.#context.pages());
    const previous = this.#page;
    this.#snapshot = undefined;
    const pendingPopup = popupTimeout ? previous.waitForEvent('popup', { timeout: popupTimeout })
      .catch(error => {
        if (error.name !== 'TimeoutError') throw error;
      }) : undefined;
    const [opened] = await Promise.all([pendingPopup, action()]);
    const popup = opened || this.#context.pages().find(page => !pages.has(page));
    if (popup) {
      await popup.waitForURL(url => url.protocol === 'https:', { timeout: 8000 });
      if (!isMesh(popup.url())) throw new Error('Открылась вкладка за пределами сервисов МЭШ.');
      await popup.waitForLoadState('domcontentloaded');
      this.#page = popup;
    }
    if (previous.isClosed() && !popup) this.#page = this.#context.pages().find(page => isMesh(page.url()));
    return this.inspect();
  }
}
