import { meshDom } from './dom.js';
import { describeAssessment } from './assessment.js';

const endpoint = 'ws://127.0.0.1:48237/mesh';
const reconnectAlarm = 'mesh-mcp-reconnect';
const badges = {
  waiting: { text: '…', color: '#475569', title: 'Ожидает подключения Codex или Claude Code' },
  connected: { text: 'ON', color: '#166534', title: 'Подключён и готов' },
  running: { text: 'RUN', color: '#1d4ed8', title: 'Выполняет запрос в МЭШ' },
  error: { text: '!', color: '#b91c1c', title: 'Ошибка. Подробности в ответе MCP' },
};
const meshUrl = /^https:\/\/(?:[a-z\d-]+\.)*(?:school|dnevnik|uchebnik|journal|mesh)\.mos\.ru\//i;
const routes = {
  Расписание: 'https://school.mos.ru/diary/schedules',
  Задания: 'https://school.mos.ru/diary/homeworks/homeworks',
};
let socket;
let connecting = false;
let tabId;
let diaryTabId;
let snapshot;
let busy = false;
let badgeTimer;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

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
    if (current.status === 'complete' && meshUrl.test(current.url ?? '')) return current;
    await delay(180);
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

async function read({ start = 0, limit = 100, includeImages = false, query = '', includeText = true } = {}) {
  if (tabId === undefined) return section('Расписание', { start, limit, includeImages, query, includeText });
  const tab = await settled(tabId);
  const frames = (await chrome.webNavigation.getAllFrames({ tabId }))
    .filter(frame => meshUrl.test(frame.url)).sort((a, b) => a.frameId - b.frameId);
  const snapshotId = crypto.randomUUID();
  const views = [];
  const assessmentTexts = [];
  const controls = [];
  const images = [];
  let screenshotCaptured = false;
  for (const frame of frames) {
    let response;
    try {
      response = await runDom(frame.documentId, 'read', { snapshotId, includeImages: includeImages && images.length < 5 });
    } catch (error) {
      if (frame.frameId === 0) throw error;
      continue;
    }
    const { controls: entries, images: frameImages, ...view } = response;
    assessmentTexts.push(view.accessibility);
    if (!includeText) delete view.accessibility;
    views.push(view);
    images.push(...frameImages.slice(0, 5 - images.length));
    for (const [index, control] of entries.entries()) {
      controls.push({ ...control, index, documentId: frame.documentId, id: controls.length + 1 });
    }
  }
  if (includeImages && tab.active) {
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
  const matchingControls = search
    ? controls.filter(control => control.label.toLocaleLowerCase('ru').includes(search))
    : controls;
  const assessment = describeAssessment(assessmentTexts, controls, {
    screenshot: screenshotCaptured,
    media: controls.some(control => control.mediaUrls?.length),
  });
  return {
    status: controls.length || views.some(view => view.scoreCandidates.length) ? 'ok' : 'page_loading_or_empty',
    snapshotId, views, images, totalControls: controls.length,
    ...(assessment && { assessment }),
    ...(search && { matchingControls: matchingControls.length }),
    controls: matchingControls.slice(start, start + limit).map(({ index, documentId, ...control }) =>
      Object.fromEntries(Object.entries(control).filter(([, value]) => value !== false))),
  };
}

async function section(name, options) {
  if (!Object.hasOwn(routes, name)) throw new Error('Неизвестный раздел Дневника.');
  if (diaryTabId === undefined) ({ diaryTabId } = await chrome.storage.session.get('diaryTabId'));
  const diary = diaryTabId === undefined ? undefined : await chrome.tabs.get(diaryTabId).catch(() => undefined);
  if (diary && /^https:\/\/school\.mos\.ru\/diary\//i.test(diary.url ?? '')) {
    tabId = diary.id;
    const url = new URL(diary.url);
    const sectionUrl = url.origin + url.pathname;
    const current = name === 'Расписание'
      ? ['', '/day', '/week', '/month'].map(suffix => routes[name] + suffix).includes(sectionUrl)
      : sectionUrl === routes[name];
    if (!current) await chrome.tabs.update(tabId, { url: routes[name] });
  } else {
    tabId = (await chrome.tabs.create({ url: routes[name], active: false })).id;
    diaryTabId = tabId;
    await chrome.storage.session.set({ diaryTabId });
  }
  return readAfterNavigation(options);
}

async function readAfterNavigation(options) {
  let view = await read(options);
  for (let i = 0; view.status === 'page_loading_or_empty' && i < 4; i++) {
    await delay(250);
    view = await read(options);
  }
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
  snapshot = undefined;
  let newTab;
  const source = tabId;
  const onCreated = details => {
    if (details.sourceTabId === source) newTab = details.tabId;
  };
  chrome.webNavigation.onCreatedNavigationTarget.addListener(onCreated);
  try {
    const result = await runDom(item.documentId, method, { ...args, index: item.index, pairIndex: pair?.index });
    if (result.url) {
      newTab = (await chrome.tabs.create({
        url: result.url, windowId: tab.windowId, openerTabId: source, active: false,
      })).id;
    }
    const attempts = item.label === 'Перейти' ? 18 : 1;
    for (let i = 0; !newTab && i < attempts; i++) await delay(150);
    if (newTab) {
      tabId = newTab;
      await delay(250);
    }
    const view = await readAfterNavigation();
    if (item.label === 'Перейти' && !newTab && (await chrome.tabs.get(tabId)).url === tab.url) {
      view.navigationHint = 'Вкладка теста не открылась. Нажмите «Перейти» в Дневнике и подключите расширение во вкладке теста.';
    }
    return view;
  } finally {
    chrome.webNavigation.onCreatedNavigationTarget.removeListener(onCreated);
  }
}

async function dispatch({ method, args }) {
  if (method === 'read') {
    if (args.challengeId) {
      if (!/^\d{1,15}$/.test(args.challengeId)) throw new Error('Некорректный номер теста.');
      const base = 'https://uchebnik.mos.ru/exam/challenge/' + args.challengeId;
      const candidates = (await chrome.tabs.query({ url: base + '*' }))
        .filter(tab => tab.url && new URL(tab.url).pathname === new URL(base).pathname);
      const selected = candidates.sort((a, b) => (b.lastAccessed ?? b.id) - (a.lastAccessed ?? a.id))[0];
      if (!selected) throw new Error('Вкладка этого теста пока не открыта.');
      if (args.focus) await chrome.tabs.update(selected.id, { active: true });
      tabId = selected.id;
      snapshot = undefined;
    }
    return read(args);
  }
  if (method === 'section') return section(args.name);
  if (['answer', 'open', 'finish'].includes(method)) return act(method, args);
  throw new Error('Неизвестная операция MCP.');
}

async function connect() {
  if (socket || connecting) return;
  connecting = true;
  let token;
  try {
    const response = await fetch(chrome.runtime.getURL('connection.json'));
    ({ token } = await response.json());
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
  if (enabled) await enableReconnect();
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
