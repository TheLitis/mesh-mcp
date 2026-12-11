import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

const config = new URL('../extension/connection.json', import.meta.url);
const manifestFile = new URL('../extension/manifest.json', import.meta.url);
const port = 48237;

export async function initializeExtension() {
  try {
    await writeFile(config, JSON.stringify({ token: randomBytes(32).toString('hex') }) + '\n',
      { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

export class ExtensionMesh {
  #port;
  #connectionTimeout;
  #server;
  #socket;
  #pending;
  #queue = Promise.resolve();

  constructor({ port: localPort = port, connectionTimeout = 34000 } = {}) {
    this.#port = localPort;
    this.#connectionTimeout = connectionTimeout;
  }

  get listeningPort() {
    return this.#server?.address().port;
  }

  run(action) {
    const job = this.#queue.then(action);
    this.#queue = job.catch(() => {});
    return job;
  }

  async #listen() {
    if (this.#server) return;
    await initializeExtension();
    const { token } = JSON.parse(await readFile(config, 'utf8'));
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Некорректный ключ подключения расширения МЭШ.');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    const id = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
      .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
    const server = new WebSocketServer({
      host: '127.0.0.1', port: this.#port, path: '/mesh', maxPayload: 8 * 1024 * 1024,
      verifyClient: ({ origin }) => origin === 'chrome-extension://' + id,
    });
    server.on('connection', socket => {
      const deadline = setTimeout(() => socket.terminate(), 3000);
      socket.on('error', () => socket.terminate());
      socket.once('close', () => {
        clearTimeout(deadline);
        if (this.#socket !== socket) return;
        this.#socket = undefined;
        this.#pending?.reject(new Error('Расширение МЭШ отключилось. Проверьте текущий экран перед повтором действия.'));
      });
      socket.on('message', data => {
        let frame;
        try { frame = JSON.parse(data); } catch { socket.terminate(); return; }
        if (!frame || typeof frame !== 'object') { socket.terminate(); return; }
        if (socket !== this.#socket) {
          if (this.#socket || typeof frame.token !== 'string' || !/^[a-f0-9]{64}$/.test(frame.token) ||
              !timingSafeEqual(Buffer.from(frame.token), Buffer.from(token))) {
            socket.terminate();
            return;
          }
          clearTimeout(deadline);
          this.#socket = socket;
          socket.send(JSON.stringify({ connected: true }));
          server.emit('mesh-connected', socket);
          return;
        }
        if (frame.ping) { socket.send('{"pong":true}'); return; }
        if (!this.#pending || frame.id !== this.#pending.id) return;
        if (typeof frame.error === 'string') this.#pending.reject(new Error(frame.error));
        else this.#pending.resolve(frame.result);
      });
    });
    try {
      await once(server, 'listening');
    } catch (error) {
      if (error.code === 'EADDRINUSE') throw new Error('Порт MCP занят. Вызовите mesh_close в другом клиенте.');
      throw error;
    }
    this.#server = server;
    server.on('error', () => {});
  }

  async #call(method, args = {}) {
    await this.#listen();
    if (!this.#socket && this.#connectionTimeout) {
      try {
        await once(this.#server, 'mesh-connected', { signal: AbortSignal.timeout(this.#connectionTimeout) });
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
      }
    }
    const socket = this.#socket;
    if (!socket) {
      throw new Error('Chrome не подключился. Откройте Chrome и один раз нажмите значок «МЭШ MCP».');
    }
    const id = randomUUID();
    const { promise, resolve, reject } = Promise.withResolvers();
    this.#pending = { id, resolve, reject };
    const timeout = setTimeout(() => {
      reject(new Error('Chrome не ответил вовремя. Прочитайте экран перед повтором действия.'));
      socket.terminate();
    }, 25000);
    try {
      socket.send(JSON.stringify({ id, method, args }), error => { if (error) reject(error); });
      const { images = [], ...data } = await promise;
      return { ...data, images: images.map(image => Buffer.from(image, 'base64')) };
    } finally {
      clearTimeout(timeout);
      this.#pending = undefined;
    }
  }

  openDiary() { return this.#call('section', { name: 'Расписание' }); }
  section(name) { return this.#call('section', { name }); }
  inspect(options) { return this.#call('read', options); }
  activate(snapshotId, id, finishing) {
    return this.#call(finishing ? 'finish' : 'open', { snapshotId, id });
  }
  answer(snapshotId, id, value, targetId) {
    return this.#call('answer', { snapshotId, id, value, targetId });
  }
  answerQuestion(args) { return this.#call('answerQuestion', args); }

  async close() {
    const server = this.#server;
    this.#server = undefined;
    if (!server) return;
    for (const socket of server.clients) socket.terminate();
    await new Promise(resolve => server.close(resolve));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await initializeExtension();
}
