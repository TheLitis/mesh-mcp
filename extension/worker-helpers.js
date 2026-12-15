import { collectQuestionMedia } from './media.js';

export async function mediaFromFrame(tabId, documentId, options) {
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

export async function cropQuestion(screenshot, bounds) {
  // The service worker's connect-src disallows fetching even a data: URL.
  const bytes = Uint8Array.from(atob(screenshot.split(',')[1]), c => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);
  try {
    const top = Math.ceil(bounds.top * bitmap.height / bounds.height);
    const height = Math.floor(bounds.bottom * bitmap.height / bounds.height) - top;
    if (height <= 0 || top < 0 || top + height > bitmap.height) return;
    const canvas = new OffscreenCanvas(bitmap.width, height);
    canvas.getContext('2d').drawImage(bitmap, 0, -top);
    const image = await canvas.convertToBlob({ type: 'image/png' });
    if (image.size >= 3000000) return;
    const reader = new FileReader();
    return await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(image);
    });
  } finally { bitmap.close(); }
}

export function waitForPageText(path, pattern, timeout) {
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

export function setMatchingViewport(compact) {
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

export function confirmationFor(method, view) {
  if (method === 'answerQuestion' && view.answerOutcome?.saved) return 'saved';
  if (method === 'finish' && view.result?.status === 'graded') return 'graded';
  if (['read', 'section'].includes(method) && view.status === 'ok') return 'read';
}
