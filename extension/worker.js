import { meshDom } from './dom.js';

const endpoint = 'ws://127.0.0.1:48237/mesh';
const meshUrl = /^https:\/\/(?:[a-z\d-]+\.)*(?:school|dnevnik|uchebnik|journal|mesh)\.mos\.ru\//i;
const routes = {
  Расписание: 'https://school.mos.ru/diary/schedules',
  Задания: 'https://school.mos.ru/diary/homeworks/homeworks',
};
let socket;
let tabId;
let snapshot;
let busy = false;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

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

async function read({ start = 0, limit = 100, includeImages = false } = {}) {
  const tab = await settled(tabId);
  const frames = (await chrome.webNavigation.getAllFrames({ tabId }))
    .filter(frame => meshUrl.test(frame.url)).sort((a, b) => a.frameId - b.frameId);
  const snapshotId = crypto.randomUUID();
  const views = [];
  const controls = [];
  const images = [];
  for (const frame of frames) {
    let response;
    try {
      response = await runDom(frame.documentId, 'read', { snapshotId, includeImages: includeImages && images.length < 5 });
    } catch (error) {
      if (frame.frameId === 0) throw error;
      continue;
    }
    const { controls: entries, images: frameImages, ...view } = response;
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
        if (png?.length < 4000000) images.unshift(png);
      }
    } catch { /* The user can grant activeTab by clicking the extension on this tab. */ }
  }
  snapshot = { tabId, url: tab.url, snapshotId, controls };
  return {
    status: controls.length || views.some(view => view.scoreCandidates.length) ? 'ok' : 'page_loading_or_empty',
    snapshotId, views, images, totalControls: controls.length,
    controls: controls.slice(start, start + limit).map(({ index, documentId, ...control }) => control),
  };
}

async function section(name) {
  if (!Object.hasOwn(routes, name)) throw new Error('Неизвестный раздел Дневника.');
  const tabs = await chrome.tabs.query({ url: 'https://school.mos.ru/diary/*' });
  const diary = tabs.find(tab => tab.id === tabId) ?? tabs[0];
  if (diary) {
    tabId = diary.id;
    const url = new URL(diary.url);
    const sectionUrl = url.origin + url.pathname;
    const current = name === 'Расписание'
      ? ['', '/day', '/week', '/month'].map(suffix => routes[name] + suffix).includes(sectionUrl)
      : sectionUrl === routes[name];
    if (!current) await chrome.tabs.update(tabId, { url: routes[name], active: true });
  } else {
    tabId = (await chrome.tabs.create({ url: routes[name] })).id;
  }
  return readAfterNavigation();
}

async function readAfterNavigation() {
  let view = await read();
  for (let i = 0; view.status === 'page_loading_or_empty' && i < 4; i++) {
    await delay(250);
    view = await read();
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
    if (result.url) newTab = (await chrome.tabs.create({ url: result.url, openerTabId: source })).id;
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
  if (method === 'read') return read(args);
  if (method === 'section') return section(args.name);
  if (['answer', 'open', 'finish'].includes(method)) return act(method, args);
  throw new Error('Неизвестная операция MCP.');
}

async function connect(tab) {
  if (!meshUrl.test(tab.url ?? '')) {
    await chrome.action.setBadgeText({ text: 'МЭШ' });
    await chrome.action.setTitle({ title: 'Откройте вкладку МЭШ и нажмите ещё раз' });
    return;
  }
  if (busy) return;
  tabId = tab.id;
  snapshot = undefined;
  if (socket) return;
  const response = await fetch(chrome.runtime.getURL('connection.json'));
  const { token } = await response.json();
  const current = new WebSocket(endpoint);
  socket = current;
  let keepalive;
  current.addEventListener('open', () => current.send(JSON.stringify({ token })));
  current.addEventListener('close', () => {
    socket = undefined;
    snapshot = undefined;
    clearInterval(keepalive);
    void chrome.action.setBadgeText({ text: 'OFF' });
    void chrome.action.setTitle({ title: 'Вызовите MCP и нажмите ещё раз для подключения' });
  });
  current.addEventListener('message', async event => {
    const frame = JSON.parse(event.data);
    if (frame.connected) {
      await chrome.action.setBadgeText({ text: 'ON' });
      await chrome.action.setTitle({ title: 'МЭШ MCP подключён. Щелчок выбирает вкладку МЭШ' });
      keepalive = setInterval(() => current.send('{"ping":true}'), 20000);
      return;
    }
    if (frame.pong || busy) return;
    busy = true;
    const { id } = frame;
    try {
      const result = await dispatch(frame);
      if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ id, result }));
    } catch (error) {
      if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ id, error: error.message }));
    } finally {
      busy = false;
    }
  });
}

chrome.action.onClicked.addListener(tab => {
  void connect(tab).catch(() => {
    void chrome.action.setBadgeText({ text: 'OFF' });
    void chrome.action.setTitle({ title: 'Проверьте установку МЭШ MCP и повторите подключение' });
  });
});
