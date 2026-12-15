import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

const config = new URL('../extension/connection.json', import.meta.url);
const manifestFile = new URL('../extension/manifest.json', import.meta.url);
export const bridgePort = 48237;

export async function initializeExtension() {
  try {
    await writeFile(config, JSON.stringify({ token: randomBytes(32).toString('hex'), issuedAt: Date.now() }) + '\n',
      { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

export async function readToken() {
  await initializeExtension();
  const { token } = JSON.parse(await readFile(config, 'utf8'));
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Некорректный ключ подключения расширения МЭШ.');
  return token;
}

function respond(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

export async function renewLocalKey(file, settings, now = Date.now()) {
  if (Number.isSafeInteger(settings.issuedAt) && settings.issuedAt <= now &&
      now - settings.issuedAt < 30 * 86400000) return settings;
  const next = { ...settings, issuedAt: now, token: randomBytes(32).toString('hex') };
  const temporary = new URL(file.href + '.' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, JSON.stringify(next) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
    return next;
  } finally { await unlink(temporary).catch(() => {}); }
}

export async function startBridge(port = bridgePort, settingsFile = config) {
  let token = await readToken();
  const authorized = (value, expected = token) => typeof value === 'string' && typeof expected === 'string' &&
    value.length === expected.length && Buffer.byteLength(value) === expected.length &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected));
  let settings = JSON.parse(await readFile(settingsFile, 'utf8'));
  let starting = true;
  let paired = settings.storePair;
  let invitation;
  let pairing = false;
  const extensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/;
  const invited = () => invitation && Date.now() < invitation.expires;
  async function savePair(next) {
    const temporary = new URL(settingsFile.href + '.' + randomUUID() + '.tmp');
    try {
      await writeFile(temporary, JSON.stringify({ ...settings, storePair: next }) + '\n',
        { flag: 'wx', mode: 0o600 });
      await rename(temporary, settingsFile);
      paired = next;
    } finally { await unlink(temporary).catch(() => {}); }
  }
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  const extensionId = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
    .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
  let browser;
  let pending;
  let extensionVersion;
  const server = createServer(async (request, response) => {
    if (starting) return respond(response, 503, { error: 'Мост запускается.' });
    if (request.headers.origin || !authorized(request.headers.authorization?.replace(/^Bearer /, ''))) {
      respond(response, 403, { error: 'Доступ к локальному МЭШ mcp запрещён.' });
      return;
    }
    if (request.method === 'GET' && request.url === '/status') {
      respond(response, 200, { protocol: 1, browserConnected: Boolean(browser), busy: Boolean(pending) || pairing,
        pid: process.pid, version: manifest.version, extensionVersion: browser ? extensionVersion : null });
      return;
    }
    if (request.method === 'POST' && request.url === '/pair') {
      if (browser || pairing) return respond(response, 409, { error: 'Сначала отключите прежнее расширение МЭШ mcp.' });
      invitation = { code: randomBytes(16).toString('hex'), expires: Date.now() + 120000 };
      return respond(response, 200, invitation);
    }
    if (request.method !== 'POST' || request.url !== '/call') {
      respond(response, 404, { error: 'Неизвестный маршрут МЭШ mcp.' });
      return;
    }
    try {
      let raw = '';
      request.setEncoding('utf8');
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 256000) {
          respond(response, 413, { error: 'Слишком большой запрос к МЭШ mcp.' });
          return;
        }
      }
      const { method, args, waitMs, session } = JSON.parse(raw);
      if (!browser && Number.isInteger(waitMs) && waitMs > 0) {
        try {
          await once(server, 'mesh-connected', { signal: AbortSignal.timeout(Math.min(waitMs, 34000)) });
        } catch (error) {
          if (error.name !== 'AbortError') throw error;
        }
      }
      if (!browser) {
        respond(response, 503, { error: 'Chrome не подключился. Откройте Chrome и один раз нажмите значок «МЭШ mcp».' });
        return;
      }
      if (pending) {
        respond(response, 409, { error: 'Расширение выполняет предыдущий запрос. Повторите вызов после его завершения.' });
        return;
      }
      const id = randomUUID();
      const timer = setTimeout(() => {
        pending = undefined;
        respond(response, 504, { error: 'Chrome не ответил вовремя. Прочитайте экран перед повтором действия.' });
        browser?.terminate();
      }, 25000);
      pending = { id, response, timer };
      browser.send(JSON.stringify({ id, method, args, session }), error => { if (error) browser?.terminate(); });
    } catch (error) {
      respond(response, 400, { error: error.message });
    }
  });
  const connections = new WebSocketServer({
    server, path: '/mesh', maxPayload: 8 * 1024 * 1024,
    verifyClient: ({ origin }) => !starting && extensionOrigin.test(origin) &&
      (origin === 'chrome-extension://' + extensionId || origin === paired?.origin || Boolean(invited())),
  });
  connections.on('connection', (socket, request) => {
    const origin = request.headers.origin;
    const deadline = setTimeout(() => socket.terminate(), 3000);
    socket.on('error', () => socket.terminate());
    socket.once('close', () => {
      clearTimeout(deadline);
      if (browser !== socket) return;
      browser = undefined;
      if (pending) {
        clearTimeout(pending.timer);
        respond(pending.response, 503, { error: 'Расширение МЭШ отключилось. Прочитайте экран перед повтором.' });
        pending = undefined;
      }
    });
    socket.on('message', data => {
      let frame;
      try { frame = JSON.parse(data); } catch { socket.terminate(); return; }
      if (!frame || typeof frame !== 'object') { socket.terminate(); return; }
      if (browser !== socket) {
        if (browser || pairing) { socket.terminate(); return; }
        if (frame.pairCode && invited() && authorized(frame.pairCode, invitation.code)) {
          invitation = undefined;
          pairing = true;
          const next = { origin, token: randomBytes(32).toString('hex') };
          void savePair(next).then(() => {
            socket.send(JSON.stringify({ paired: next.token }), () => socket.close());
          }).catch(() => socket.terminate()).finally(() => { pairing = false; });
          return;
        }
        const local = origin === 'chrome-extension://' + extensionId && authorized(frame.token);
        const store = origin === paired?.origin && /^[a-f0-9]{64}$/.test(paired.token) && authorized(frame.token, paired.token);
        if (!local && !store) { socket.terminate(); return; }
        invitation = undefined;
        clearTimeout(deadline);
        browser = socket;
        extensionVersion = typeof frame.version === 'string' ? frame.version : null;
        socket.send('{"connected":true}');
        server.emit('mesh-connected');
        return;
      }
      if (frame.ping) { socket.send('{"pong":true}'); return; }
      if (!pending || frame.id !== pending.id) return;
      clearTimeout(pending.timer);
      const response = pending.response;
      pending = undefined;
      if (typeof frame.error === 'string') respond(response, 422, { error: frame.error });
      else respond(response, 200, { result: frame.result });
    });
  });
  connections.on('error', () => {});
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  // Only the process that owns the production port may replace the shared key.
  try {
    if (port === bridgePort && settingsFile === config) {
      settings = await renewLocalKey(config, JSON.parse(await readFile(config, 'utf8')));
      token = settings.token;
      paired = settings.storePair;
    }
    starting = false;
  } catch (error) {
    server.close();
    throw error;
  }
  return {
    port: server.address().port,
    async close() {
      for (const socket of connections.clients) socket.terminate();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--reload-extension')) {
    const response = await fetch(`http://127.0.0.1:${bridgePort}/call`, {
      method: 'POST', headers: { authorization: 'Bearer ' + await readToken(), 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'reloadExtension', args: {}, waitMs: 1200 }),
      signal: AbortSignal.timeout(5000),
    });
    const payload = await response.json();
    if (!response.ok || !payload.result?.reloading) throw new Error(payload.error ?? 'Chrome не подтвердил перезагрузку.');
    console.log('Расширение МЭШ mcp перезагружается.');
  } else {
    await startBridge();
  }
}
