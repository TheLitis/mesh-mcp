import { meshDom } from './dom.js';
import { describeAssessment, describeGrading } from './assessment.js';
import { launchInPlace } from './launch.js';
import { collectQuestionMedia } from './media.js';

const endpoint = 'ws://127.0.0.1:48237/mesh';
const reconnectAlarm = 'mesh-mcp-reconnect';
const badges = {
  waiting: { text: '…', color: '#475569', title: 'Ожидает подключения Codex или Claude Code' },
  connected: { text: 'ON', color: '#166534', title: 'Подключён и готов' },
  running: { text: 'RUN', color: '#1d4ed8', title: 'Выполняет запрос в МЭШ' },
  error: { text: '!', color: '#b91c1c', title: 'Ошибка. Подробности в ответе MCP' },
};
const meshUrl = /^https:\/\/(?:[a-z\d-]+\.)*(?:school|dnevnik|uchebnik|journal|mesh)\.mos\.ru\//i;
const diaryUrl = /^https:\/\/school\.mos\.ru\/diary\//i;
const examMaterialUrl = /^https:\/\/uchebnik\.mos\.ru\/exam\/challenge\/\d+\/?$/i;
const isExam = url => /^https:\/\/(?:uchebnik|school)\.mos\.ru\/exam\/challenge\//i.test(url) ||
  examMaterialUrl.test(url?.split(/[?#]/)[0] ?? '');
const libraryUrl = /^https:\/\/uchebnik\.mos\.ru\/(?:catalogue|material\/(?:[a-f\d-]{36}|(?:atomic_object|test_specification)-\d+)|(?:my_materials\/)?material_view\/(?:test_specifications|atomic_objects)\/\d+)\/?$/i;
const routes = {
  Расписание: 'https://school.mos.ru/diary/schedules',
  Задания: 'https://school.mos.ru/diary/homeworks/homeworks',
};
let socket;
let connecting = false;
let tabId;
let diaryTabId;
let savedWorkspace;
let snapshot;
let busy = false;
let badgeTimer;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function mediaFromFrame(documentId, options) {
  let deadline;
  try {
    const [response] = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId, documentIds: [documentId] }, world: 'ISOLATED',
        func: collectQuestionMedia, args: [options] }),
      new Promise(resolve => { deadline = setTimeout(() => resolve([]), 6800); }),
    ]);
    return response?.result;
  } finally {
    clearTimeout(deadline);
  }
}

async function trackedTests() {
  const { backgroundTests = {} } = await chrome.storage.session.get('backgroundTests');
  return backgroundTests;
}

async function rememberTest(tab, finished = false) {
  const owned = await trackedTests();
  if (!Object.hasOwn(owned, tab.id) && tab.id !== diaryTabId && finished) return;
  if (owned[tab.id] === finished) return;
  owned[tab.id] = finished;
  await chrome.storage.session.set({ backgroundTests: owned });
}

async function useWorkspace(id) {
  diaryTabId = id;
  await chrome.storage.session.set({ backgroundDiaryTabId: id });
}

async function restoreWorkspace() {
  if (diaryTabId !== undefined) return;
  ({ backgroundDiaryTabId: diaryTabId } = await chrome.storage.session.get('backgroundDiaryTabId'));
  if (diaryTabId !== undefined) return;
  const { workspace } = await chrome.storage.local.get('workspace');
  if (!workspace) return;
  const frame = await chrome.webNavigation.getFrame({ tabId: workspace.id, frameId: 0 }).catch(() => undefined);
  if (!frame || frame.documentId !== workspace.documentId ||
      !(diaryUrl.test(frame.url) || isExam(frame.url) || libraryUrl.test(frame.url.split(/[?#]/)[0]))) return;
  savedWorkspace = workspace;
  await useWorkspace(workspace.id);
  if (isExam(frame.url)) await rememberTest({ id: workspace.id }, workspace.finished);
}

async function saveWorkspace(id, documentId, finished) {
  if (id !== diaryTabId || !documentId) return;
  if (savedWorkspace?.id === id && savedWorkspace.documentId === documentId && savedWorkspace.finished === finished) return;
  savedWorkspace = { id, documentId, finished };
  await chrome.storage.local.set({ workspace: savedWorkspace });
}

async function pruneTests(keep) {
  const owned = await trackedTests();
  for (const [id, finished] of Object.entries(owned)) {
    if (Number(id) === keep) continue;
    const tab = await chrome.tabs.get(Number(id)).catch(() => undefined);
    if (!tab) delete owned[id];
    else if (finished && !tab.active) {
      await chrome.tabs.remove(tab.id).catch(() => {});
      delete owned[id];
    }
  }
  await chrome.storage.session.set({ backgroundTests: owned });
}

async function reuseQuiz(launched) {
  if (launched.active) return false;
  const owned = await trackedTests();
  const tabs = await Promise.all(Object.keys(owned).filter(id => Number(id) !== launched.id)
    .map(id => chrome.tabs.get(Number(id)).catch(() => undefined)));
  const existing = tabs.find(tab => tab?.url === launched.url);
  if (!existing) return false;
  await chrome.tabs.remove(launched.id).catch(() => {});
  delete owned[launched.id];
  await chrome.storage.session.set({ backgroundTests: owned });
  tabId = existing.id;
  await useWorkspace(tabId);
  return true;
}

function showBadge(state, next) {
  clearTimeout(badgeTimer);
  const { text, color, title } = badges[state];
  void chrome.action.setBadgeBackgroundColor({ color }).catch(() => {});
  void chrome.action.setBadgeText({ text }).catch(() => {});
  void chrome.action.setTitle({ title: 'МЭШ MCP · ' + title }).catch(() => {});
  if (next) badgeTimer = setTimeout(() => showBadge(next), 4000);
}

async function settled(tab) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const current = await chrome.tabs.get(tab);
    if (!current.pendingUrl && meshUrl.test(current.url ?? '')) return current;
    await delay(150);
  }
  const current = await chrome.tabs.get(tab);
  if (!meshUrl.test(current.url ?? '')) throw new Error('Вкладка МЭШ не загрузилась.');
  return current;
}

async function runDom(documentId, method, args) {
  const [response] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    world: 'ISOLATED',
    func: meshDom,
    args: [method, args],
  });
  if (!response?.result) throw new Error('Действие недоступно. Прочитайте текущий экран.');
  return response.result;
}

async function read({ start = 0, limit = 100, includeImages = false, includeMedia, audioOffset = 0, query = '', includeText = true, brief = false } = {}) {
  if (!Number.isInteger(audioOffset) || audioOffset < 0 || audioOffset > 3600) throw new Error('Некорректное смещение аудио.');
  if (tabId === undefined) return section('Расписание', { start, limit, includeImages, includeMedia, audioOffset, query, includeText, brief });
  const tab = await settled(tabId);
  const frames = (await chrome.webNavigation.getAllFrames({ tabId }))
    .filter(frame => meshUrl.test(frame.url)).sort((a, b) => a.frameId - b.frameId);
  const snapshotId = crypto.randomUUID();
  const views = [];
  const assessmentTexts = [];
  const controls = [];
  const images = [];
  const mediaPayloads = [];
  let screenshotCaptured = false;
  for (const frame of frames) {
    let response;
    try {
      response = await runDom(frame.documentId, 'read', { snapshotId, includeGeometry: includeImages });
    } catch (error) {
      if (frame.frameId === 0) throw error;
      continue;
    }
    const { controls: entries, images: frameImages, mediaHint, ...view } = response;
    assessmentTexts.push(view.accessibility);
    if (!includeText) delete view.accessibility;
    views.push(view);
    images.push(...frameImages.slice(0, 5 - images.length));
    const baseId = controls.length + 1;
    for (const [index, control] of entries.entries()) {
      controls.push({ ...control, index, documentId: frame.documentId, id: controls.length + 1 });
    }
    const anonymousChoices = entries.some(control => ['radio', 'checkbox', 'option'].includes(control.kind) &&
      /^(?:ответ без названия)?$/iu.test(control.label));
    if (frame.url.startsWith('https://uchebnik.mos.ru/') && (isExam(frame.url) || /\/exam\//.test(frame.url)) &&
        (includeImages || includeMedia === true || mediaHint || anonymousChoices)) {
      try {
        const { media = [], payloads = [] } = await mediaFromFrame(frame.documentId, {
          snapshotId, audioOffset, includePayloads: !mediaPayloads.length &&
            (includeImages || includeMedia === true || includeMedia !== false && anonymousChoices),
        }) ?? {};
        if (media.length) view.media = media.map(({ controlIndex, payloadIndexes, parts, ...item }) => {
          const contentIndex = index => index + mediaPayloads.length + 1;
          return { ...item, ...(Number.isInteger(controlIndex) && { controlId: baseId + controlIndex }),
            ...(payloadIndexes?.length && { contentIndexes: payloadIndexes.map(contentIndex) }),
            ...(parts?.length && { parts: parts.map(({ payloadIndex, ...part }) =>
              ({ ...part, ...(Number.isInteger(payloadIndex) && { contentIndex: contentIndex(payloadIndex) }) })) }) };
        });
        mediaPayloads.push(...payloads);
      } catch { /* Media from a replaced frame can be read on the next snapshot. */ }
    }
  }
  const anonymous = controls.filter(control => !control.disabled && ['radio', 'checkbox', 'option'].includes(control.kind) &&
    /^(?:ответ без названия)?$/iu.test(control.label));
  const readMedia = views.flatMap(view => view.media ?? []);
  const visualReady = anonymous.length > 0 && anonymous.every(control => readMedia.some(item =>
    item.controlId === control.id && item.contentIndexes?.length));
  if (includeImages && tab.active && (!mediaPayloads.length || anonymous.length && !visualReady)) {
    try {
      const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      const [active] = await chrome.tabs.query({ windowId: tab.windowId, active: true });
      if (active?.id === tabId && meshUrl.test(active.url ?? '')) {
        const png = screenshot.split(',')[1];
        if (png?.length < 4000000) {
          images.unshift(png);
          screenshotCaptured = true;
        }
      }
    } catch { /* The user can grant activeTab by clicking the extension on this tab. */ }
  }
  snapshot = { tabId, url: tab.url, snapshotId, controls };
  const search = query.trim().toLocaleLowerCase('ru');
  const isDiary = new URL(tab.url).pathname.startsWith('/diary/');
  const assessment = !isDiary && describeAssessment(assessmentTexts, controls, {
    screenshot: screenshotCaptured,
    media: visualReady,
  });
  snapshot.question = assessment?.number;
  snapshot.format = assessment?.format;
  let matchingControls = search
    ? controls.filter(control => control.label.toLocaleLowerCase('ru').includes(search))
    : controls;
  if (brief && assessment && !search) {
    matchingControls = matchingControls.filter(control => control.editable || control.matching ||
      ['checkbox', 'radio', 'option', 'select', 'combobox'].includes(control.kind) ||
      /^(?:Ответить|Изменить ответ|Далее|Завершить(?: досрочно)?)$/u.test(control.label) || control.dialog);
    for (const view of views) {
      if (!view.accessibility) continue;
      const startAt = view.accessibility.search(/^ЗАДАНИЕ\s+\d+\s*$/imu);
      if (startAt >= 0) view.accessibility = view.accessibility.slice(startAt)
        .split('\n').filter(line => line.trim() && !/^(?:Ваш ответ отправлен|Draggable item\b)/u.test(line)).join('\n');
    }
  }
  const examLoading = isExam(tab.url) &&
    assessmentTexts.some(body => /^Нужно немного подождать\s*$/imu.test(body ?? ''));
  const result = isExam(tab.url) ? describeGrading(assessmentTexts) : undefined;
  if (isExam(tab.url)) {
    const canResume = controls.some(control => !control.disabled && /^Продолжить прохождение/iu.test(control.label));
    const isLanding = controls.some(control => !control.disabled && /^(?:Приступить|Перепройти)/iu.test(control.label));
    const finished = Boolean(result) || assessmentTexts.some(body => /^Запрошенная страница не существует\s*$/imu.test(body ?? ''));
    const inProgress = canResume || Boolean(assessment?.progress);
    const owned = await trackedTests();
    let reusable = owned[tab.id] === true;
    if ((Object.hasOwn(owned, tab.id) || tab.id === diaryTabId) && (inProgress || isLanding || finished)) {
      reusable = !inProgress;
      await rememberTest(tab, reusable);
    }
    await saveWorkspace(tab.id, frames.find(frame => frame.frameId === 0)?.documentId, reusable);
  } else if (diaryUrl.test(tab.url) || libraryUrl.test(tab.url.split(/[?#]/)[0])) {
    await saveWorkspace(tab.id, frames.find(frame => frame.frameId === 0)?.documentId, false);
  }
  return {
    status: !examLoading && (controls.length || views.some(view => view.scoreCandidates.length)) ? 'ok' : 'page_loading_or_empty',
    snapshotId, views, images, mediaPayloads, totalControls: controls.length,
    ...(assessment && { assessment }),
    ...(result && { result }),
    ...(search && { matchingControls: matchingControls.length }),
    controls: matchingControls.slice(start, start + limit).map(({ index, documentId, ...control }) =>
      Object.fromEntries(Object.entries(control).filter(([, value]) => value !== false))),
  };
}

function waitForPageText(path, pattern, timeout) {
  const expectedPath = new RegExp(path);
  const expectedText = new RegExp(pattern, 'imu');
  const ready = () => !expectedPath.test(location.pathname) || expectedText.test(document.body?.innerText ?? '');
  if (ready()) return true;
  return new Promise(resolve => {
    const observer = new MutationObserver(() => { if (ready()) complete(true); });
    const timer = setTimeout(() => complete(false), timeout);
    function complete(result) {
      clearTimeout(timer);
      observer.disconnect();
      resolve(result);
    }
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  });
}

async function waitForPage(path, pattern, timeout) {
  await settled(tabId);
  const frame = await chrome.webNavigation.getFrame({ tabId, frameId: 0 }).catch(() => undefined);
  if (!frame?.documentId || !meshUrl.test(frame.url)) return;
  let deadline;
  try {
    await Promise.race([
      chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, world: 'ISOLATED',
        func: waitForPageText, args: [path.source, pattern.source, timeout] }).catch(() => {}),
      new Promise(resolve => { deadline = setTimeout(resolve, timeout); }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
}

function waitForDiary(name) {
  if (name === 'Задания') {
    return waitForPage(/^\/diary\/homeworks\/homeworks$/,
      /^(?:(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье), \d{1,2} [а-яё]+|(?:домашних )?заданий нет|нет (?:домашних )?заданий)\.?\s*$/imu,
      3500);
  }
  return waitForPage(/^\/diary\/schedules(?:\/(?:day|week|month))?$/,
    /^(?:уроков и мероприятий (?:нет|на этот день не найдено)|\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2})\s*$/imu,
    3500);
}

async function section(name, options) {
  if (!Object.hasOwn(routes, name)) throw new Error('Неизвестный раздел Дневника.');
  await restoreWorkspace();
  const diary = diaryTabId === undefined ? undefined : await chrome.tabs.get(diaryTabId).catch(() => undefined);
  const onExam = diary && isExam(diary.url);
  let reusable = onExam && (await trackedTests())[diary.id] === true;
  if (onExam && !reusable) {
    tabId = diary.id;
    const exam = await read();
    if (exam.status === 'page_loading_or_empty') throw new Error('Плеер ещё загружается. Повторите вызов Дневника после загрузки.');
    reusable = (await trackedTests())[diary.id] === true;
  }
  if (diary && (diaryUrl.test(diary.url ?? '') || libraryUrl.test(diary.url?.split(/[?#]/)[0] ?? '') || reusable)) {
    tabId = diary.id;
    const url = new URL(diary.url);
    const sectionUrl = url.origin + url.pathname;
    const current = name === 'Расписание'
      ? ['', '/day', '/week', '/month'].map(suffix => routes[name] + suffix).includes(sectionUrl)
      : sectionUrl === routes[name];
    if (!current) {
      await chrome.tabs.update(tabId, { url: routes[name] });
      if (reusable) {
        const owned = await trackedTests();
        delete owned[tabId];
        await chrome.storage.session.set({ backgroundTests: owned });
      }
    }
  } else {
    tabId = (await chrome.tabs.create({ url: routes[name], active: false })).id;
    await useWorkspace(tabId);
  }
  await waitForDiary(name);
  return readAfterNavigation(options);
}

async function readAfterNavigation(options, retries = 4, ready = view => view.status !== 'page_loading_or_empty') {
  const withMedia = options?.includeMedia === true || options?.includeImages === true;
  const probe = withMedia ? { ...options, includeImages: false, includeMedia: false } : options;
  let view = await read(probe);
  for (let i = 0; !ready(view) && i < retries; i++) {
    await delay(250);
    view = await read(probe);
  }
  if (withMedia && ready(view)) return read(options);
  return view;
}

async function openLibraryMaterial(material, search) {
  if (typeof material !== 'string' || (!libraryUrl.test(material) && !examMaterialUrl.test(material))) {
    throw new Error('Укажите ссылку на нативный материал Библиотеки МЭШ без параметров.');
  }
  const uri = new URL(material);
  if (search !== undefined) {
    if (uri.pathname.replace(/\/$/, '') !== '/catalogue' || typeof search !== 'string' || !search.trim() || search.length > 120) {
      throw new Error('Запрос поиска можно передать только для каталога Библиотеки.');
    }
    uri.searchParams.set('search', search.trim());
  }
  await restoreWorkspace();
  const workspace = diaryTabId === undefined ? undefined : await chrome.tabs.get(diaryTabId).catch(() => undefined);
  const originPath = workspace?.url?.split(/[?#]/)[0] ?? '';
  if (workspace && workspace.url === uri.href) {
    tabId = workspace.id;
  } else if (workspace && !workspace.active && (libraryUrl.test(originPath) || diaryUrl.test(originPath) ||
      isExam(originPath) && (await trackedTests())[workspace.id] === true)) {
    tabId = workspace.id;
    await chrome.tabs.update(tabId, { url: uri.href });
    const owned = await trackedTests();
    delete owned[tabId];
    await chrome.storage.session.set({ backgroundTests: owned });
  } else {
    tabId = (await chrome.tabs.create({ url: uri.href, active: false })).id;
    await useWorkspace(tabId);
  }
  if (!isExam(uri.href)) {
    await waitForPage(/^\/(?:material\/|catalogue)/, /^(?:Описание|ДОПОЛНИТЕЛЬНАЯ ИНФОРМАЦИЯ|Запрошенная страница не существует|По релевантности)\s*$/imu, 1700);
  }
  return readAfterNavigation(undefined, 12);
}

async function openTestFromCard(tab, item, args, library = false) {
  if (tab.id !== diaryTabId) {
    throw new Error('Откройте карточку через MCP, чтобы тест запустился в фоновой вкладке.');
  }
  const marker = crypto.randomUUID();
  await runDom(item.documentId, 'markLaunch', { snapshotId: args.snapshotId, index: item.index, marker, library });
  let launch;
  try {
    [launch] = await chrome.scripting.executeScript({
      target: { tabId, documentIds: [item.documentId] }, world: 'MAIN', func: launchInPlace, args: [marker, library],
    });
  } catch (error) {
    const current = await chrome.tabs.get(tab.id);
    if (!current.pendingUrl && current.url === tab.url) throw error;
  }
  if (launch?.result?.url) await chrome.tabs.update(tab.id, { url: launch.result.url });
  if (launch?.result?.blockedPath) {
    const target = new URL(launch.result.blockedPath);
    if (target.hostname === 'uchebnik.mos.ru') {
      return { ...(await read()), launchStatus: { status: 'unrecognized_player', path: target.pathname } };
    }
    throw new Error('Материал открывается в другом плеере (' + target.hostname + ').');
  }
  if (!launch?.result?.url && !launch?.result?.submitted) {
    const current = await chrome.tabs.get(tab.id);
    if (!current.pendingUrl && current.url === tab.url) {
      throw new Error('Переход из карточки не распознан. Всплывающее окно не открывалось.');
    }
  }
  await rememberTest(tab);
  let view;
  try {
    view = await readAfterNavigation(undefined, 18);
    for (let i = 0; i < 12 && !view.views.some(v => isExam(v.url)); i++) {
      await delay(200);
      view = await readAfterNavigation();
    }
  } catch (error) {
    if ((await chrome.tabs.get(tab.id).catch(() => undefined))?.id !== tab.id) throw error;
  }
  if (!view?.views.some(v => isExam(v.url))) {
    const frame = await chrome.webNavigation.getFrame({ tabId: tab.id, frameId: 0 }).catch(() => undefined);
    const host = frame?.url.startsWith('https://') ? new URL(frame.url).hostname : undefined;
    await chrome.tabs.update(tab.id, { url: tab.url });
    const owned = await trackedTests();
    delete owned[tab.id];
    await chrome.storage.session.set({ backgroundTests: owned });
    await readAfterNavigation();
    throw new Error(`Материал не открылся в плеере тестов МЭШ${host ? ` (${host})` : ''}. Вкладка возвращена к карточке.`);
  }
  if (await reuseQuiz(await chrome.tabs.get(tabId))) view = await readAfterNavigation();
  await pruneTests(tabId);
  return view;
}

async function act(method, args) {
  const tab = await chrome.tabs.get(tabId);
  const item = snapshot?.controls[args.id - 1];
  if (!item || snapshot.tabId !== tabId || snapshot.url !== tab.url || snapshot.snapshotId !== args.snapshotId) {
    throw new Error('Снимок устарел. Прочитайте текущий экран.');
  }
  const pair = args.targetId === undefined ? undefined : snapshot.controls[args.targetId - 1];
  if (args.targetId !== undefined &&
      (!pair || !item.matching || !pair.matching || pair.documentId !== item.documentId || pair.id === item.id)) {
    throw new Error('Выберите два видимых элемента задания на соответствие.');
  }
  const diaryLaunch = method === 'open' && item.kind === 'button' && item.label === 'Перейти' &&
    diaryUrl.test(tab.url);
  const libraryLaunch = method === 'open' && item.kind === 'button' && item.label === 'Запустить' &&
    libraryUrl.test(tab.url.split(/[?#]/)[0]);
  const question = snapshot.question;
  const dropdownSelection = method === 'answer' && snapshot.format === 'dropdownGaps' &&
    ['radio', 'checkbox', 'option'].includes(item.kind);
  snapshot = undefined;
  if (diaryLaunch || libraryLaunch) return openTestFromCard(tab, item, args, libraryLaunch);
  const result = await runDom(item.documentId, method, { ...args, index: item.index, pairIndex: pair?.index });
  if (result.url) {
    if (tab.id === diaryTabId && (diaryUrl.test(result.url) || libraryUrl.test(result.url.split(/[?#]/)[0]))) {
      await chrome.tabs.update(tab.id, { url: result.url });
    } else {
      const opened = await chrome.tabs.create({ url: result.url, windowId: tab.windowId, active: false });
      tabId = opened.id;
      if (isExam(result.url)) await rememberTest(opened);
    }
  }
  if (method === 'finish') await delay(100);
  if (method === 'open' && item.label === 'Открыть историю прохождений' && isExam(tab.url)) {
    await waitForPage(/^\/exam\/challenge\//, /^(?:Попытка №|Нет (?:попыток|прохождений))/imu, 1250);
    return readAfterNavigation();
  }
  if (method === 'open' && isExam(tab.url) && /^(?:Приступить|Продолжить прохождение|Перепройти)/u.test(item.label)) {
    return readAfterNavigation({ brief: true, includeMedia: args.includeMedia }, 12,
      view => Boolean(view.assessment && !view.assessment.gaps?.includes('noAnswerControls')));
  }
  if (method === 'open' && question && /^(?:\d+|Далее|Назад)$/u.test(item.label)) {
    const target = item.label === 'Далее' ? question + 1 : item.label === 'Назад' ? question - 1 : Number(item.label);
    return readAfterNavigation({ includeMedia: args.includeMedia }, 4, view => view.assessment?.number === target &&
      (!view.assessment.gaps?.includes('noAnswerControls') || view.controls.some(control => control.label === 'Изменить ответ')));
  }
  if (dropdownSelection) return readAfterNavigation({ brief: true }, 4, view =>
    view.controls.some(control => control.kind === 'combobox' || control.label === 'Ответить'));
  return readAfterNavigation({ brief: method === 'answer' && isExam(tab.url), includeMedia: args.includeMedia });
}

function setMatchingViewport(compact) {
  if (location.origin !== 'https://uchebnik.mos.ru' || !location.pathname.startsWith('/exam/challenge/')) return false;
  const key = Symbol.for('mesh.mcp.matchingViewport');
  if (!compact) {
    window[key]?.();
    return true;
  }
  if (window[key]) return true;
  const original = window.matchMedia;
  const queries = new Set();
  let enabled = true;
  function matchMedia(query) {
    const result = original.call(window, query);
    if (!/^\(min-width:\s*(?:900|1280)px\)$/.test(result.media)) return result;
    queries.add(result);
    return new Proxy(result, { get(target, property) {
      if (property === 'matches' && enabled) return false;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
  }
  window.matchMedia = matchMedia;
  const restore = () => {
    clearTimeout(deadline);
    enabled = false;
    if (window.matchMedia === matchMedia) window.matchMedia = original;
    delete window[key];
    for (const query of queries) {
      query.dispatchEvent(new MediaQueryListEvent('change', { matches: query.matches, media: query.media }));
    }
  };
  const deadline = setTimeout(restore, 20000);
  window[key] = restore;
  return true;
}

async function answerQuestion(args) {
  const tab = await chrome.tabs.get(tabId);
  if (!snapshot || snapshot.tabId !== tabId || snapshot.url !== tab.url || snapshot.snapshotId !== args.snapshotId) {
    throw new Error('Снимок устарел. Прочитайте текущий вопрос.');
  }
  const documentId = snapshot.controls[(args.order?.[0] ?? args.answers[0].id) - 1]?.documentId;
  const order = args.order?.map(id => {
    const item = snapshot.controls[id - 1];
    if (!item?.matching || item.disabled || item.documentId !== documentId) {
      throw new Error('Передайте ID элементов одного списка из последнего снимка.');
    }
    return item.index;
  });
  const answers = (args.answers ?? []).map(answer => {
    const item = snapshot.controls[answer.id - 1];
    if (!item || item.disabled || item.documentId !== documentId) {
      throw new Error('Используйте элементы одного вопроса из последнего снимка.');
    }
    if (answer.targetId === undefined) return { index: item.index, value: answer.value };
    const pair = snapshot.controls[answer.targetId - 1];
    if (answer.value !== undefined || !item.matching || !pair?.matching || item.id === pair.id ||
        pair.documentId !== documentId) throw new Error('Используйте два подходящих элемента из одного вопроса.');
    return { index: item.index, pairIndex: pair.index };
  });
  snapshot = undefined;
  const plan = answers.length && answers.every(answer => answer.pairIndex !== undefined)
    ? await runDom(documentId, 'matchingPlan', { snapshotId: args.snapshotId, answers })
    : {};
  let outcome;
  if (plan.groups?.length && plan.question) {
    const viewport = compact => chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [documentId] }, world: 'MAIN', func: setMatchingViewport, args: [compact],
    });
    const [mode] = await viewport(true);
    if (mode?.result) {
      try {
        outcome = await runDom(documentId, 'compactMatching', { ...plan, advance: args.advance });
      } finally {
        // A navigation replaces the document and its temporary media-query override.
        await viewport(false).catch(() => {});
      }
    }
  }
  outcome ??= await runDom(documentId, 'answerQuestion', { ...args, answers, order });
  const options = { brief: true, includeText: !outcome.saved || outcome.advanced,
    ...(outcome.advanced && { includeMedia: args.includeMedia }) };
  const view = outcome.advanced
    ? await readAfterNavigation(options, 4, next => Boolean(next.assessment && !next.assessment.gaps?.includes('noAnswerControls')))
    : await readAfterNavigation(options);
  return { ...view, answerOutcome: outcome };
}

async function dispatch({ method, args }) {
  if (method === 'reloadExtension') {
    setTimeout(() => chrome.runtime.reload(), 150);
    return { reloading: true };
  }
  if (method === 'tabCounts') {
    await restoreWorkspace();
    const [tabs, exams] = await Promise.all([chrome.tabs.query({}), trackedTests()]);
    const managed = tabs.filter(tab => tab.id === diaryTabId || Object.hasOwn(exams, tab.id));
    return { total: tabs.length, managed: managed.length };
  }
  if (method === 'read') {
    if (args.challengeId) {
      if (!/^\d{1,15}$/.test(args.challengeId)) throw new Error('Некорректный номер теста.');
      const base = 'https://uchebnik.mos.ru/exam/challenge/' + args.challengeId;
      const candidates = (await chrome.tabs.query({ url: base + '*' }))
        .filter(tab => tab.url && new URL(tab.url).pathname === new URL(base).pathname);
      const selected = candidates.sort((a, b) => (b.lastAccessed ?? b.id) - (a.lastAccessed ?? a.id))[0];
      if (!selected) throw new Error('Вкладка этого теста пока не открыта.');
      tabId = selected.id;
      snapshot = undefined;
    }
    return read({ brief: true, ...args });
  }
  if (method === 'section') return section(args.name);
  if (method === 'openLibraryMaterial') return openLibraryMaterial(args.url, args.search);
  if (method === 'answerQuestion') return answerQuestion(args);
  if (['answer', 'open', 'finish'].includes(method)) return act(method, args);
  throw new Error('Неизвестная операция MCP.');
}

async function connectionSettings() {
  const response = await fetch(chrome.runtime.getURL('connection.json'));
  return response.json();
}

async function connect() {
  if (socket || connecting) return;
  connecting = true;
  let token;
  try {
    ({ token } = await connectionSettings());
  } finally {
    connecting = false;
  }
  const current = new WebSocket(endpoint);
  socket = current;
  let keepalive;
  current.addEventListener('open', () => current.send(JSON.stringify({ token })));
  current.addEventListener('close', () => {
    socket = undefined;
    snapshot = undefined;
    clearInterval(keepalive);
    showBadge('waiting');
  });
  current.addEventListener('message', async event => {
    const frame = JSON.parse(event.data);
    if (frame.connected) {
      showBadge('connected');
      keepalive = setInterval(() => current.send('{"ping":true}'), 20000);
      return;
    }
    if (frame.pong || busy) return;
    busy = true;
    showBadge('running');
    const { id } = frame;
    let failed = false;
    try {
      const result = await dispatch(frame);
      if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ id, result }));
    } catch (error) {
      failed = true;
      if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ id, error: error.message }));
    } finally {
      busy = false;
      if (socket === current && current.readyState === WebSocket.OPEN) {
        if (failed) showBadge('error', 'connected');
        else showBadge('connected');
      }
    }
  });
}

async function enableReconnect() {
  if (!await chrome.alarms.get(reconnectAlarm)) {
    await chrome.alarms.create(reconnectAlarm, { periodInMinutes: 0.5 });
  }
  if (!socket) showBadge('waiting');
  await connect();
}

async function restoreReconnect() {
  const { enabled } = await chrome.storage.local.get('enabled');
  const autoConnect = enabled ?? ((await connectionSettings()).autoConnect === true);
  if (autoConnect) await enableReconnect();
}

chrome.runtime.onStartup.addListener(() => { void restoreReconnect().catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { void restoreReconnect().catch(() => {}); });
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === reconnectAlarm) void restoreReconnect().catch(() => {});
});
chrome.action.onClicked.addListener(tab => {
  if (!busy && meshUrl.test(tab.url ?? '')) {
    tabId = tab.id;
    snapshot = undefined;
  }
  void chrome.storage.local.set({ enabled: true }).then(enableReconnect).catch(() => {
    showBadge('error', 'waiting');
  });
});
