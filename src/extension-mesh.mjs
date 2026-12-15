import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bridgePort, initializeExtension, readToken, startBridge } from './bridge.mjs';

const bridgePath = fileURLToPath(new URL('./bridge.mjs', import.meta.url));

export class ExtensionMesh {
  #port;
  #connectionTimeout;
  #localBridge;
  #token;
  #session = crypto.randomUUID();
  #queue = Promise.resolve();

  constructor({ port, connectionTimeout = 34000 } = {}) {
    this.#port = port;
    this.#connectionTimeout = connectionTimeout;
  }

  get listeningPort() {
    return this.#localBridge?.port;
  }

  run(action) {
    const job = this.#queue.then(action);
    this.#queue = job.catch(() => {});
    return job;
  }

  async #fetch(path, options = {}) {
    const localPort = this.#localBridge?.port ?? bridgePort;
    return fetch(`http://127.0.0.1:${localPort}${path}`, {
      ...options, headers: { authorization: 'Bearer ' + this.#token, ...options.headers },
    });
  }

  async #available() {
    let response;
    try { response = await this.#fetch('/status', { signal: AbortSignal.timeout(700) }); }
    catch { return false; }
    if (response.status === 503) return false;
    if (response.status === 403) {
      const current = await readToken();
      if (current !== this.#token) {
        this.#token = current;
        response = await this.#fetch('/status', { signal: AbortSignal.timeout(700) });
      }
    }
    if (!response.ok || (await response.json()).protocol !== 1) {
      throw new Error('Порт MCP занят другим процессом или локальный ключ изменился.');
    }
    return true;
  }

  async #ensureBridge() {
    this.#token ??= await readToken();
    if (this.#port !== undefined) {
      this.#localBridge ??= await startBridge(this.#port);
      return;
    }
    if (await this.#available()) return;
    const child = spawn(process.execPath, [bridgePath], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      if (await this.#available()) return;
    }
    throw new Error('Локальный процесс МЭШ mcp не запустился.');
  }

  async #call(method, args = {}) {
    await this.#ensureBridge();
    const response = await this.#fetch('/call', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args, session: this.#session, waitMs: this.#connectionTimeout }),
      signal: AbortSignal.timeout(59750),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    const { images = [], mediaPayloads = [], ...data } = payload.result;
    return { ...data, mediaPayloads, images: images.map(image => Buffer.from(image, 'base64')) };
  }

  async status() {
    await this.#ensureBridge();
    const response = await this.#fetch('/status', { signal: AbortSignal.timeout(1500) });
    const { browserConnected, version, extensionVersion, busy } = await response.json();
    return { browserConnected, bridge: version ?? 'unknown', extension: extensionVersion ?? 'unknown', busy };
  }

  openDiary() { return this.section('Расписание'); }

  section(name) { return this.#call('section', { name }); }
  summary(options) { return this.#call('summary', options); }

  inspect(options) { return this.#call('read', options); }
  openLibraryMaterial(url, search) { return this.#call('openLibraryMaterial', { url, search }); }
  activate(snapshotId, id, finishing, includeMedia) {
    return this.#call(finishing ? 'finish' : 'open', { snapshotId, id, includeMedia });
  }
  answer(snapshotId, id, value, targetId) {
    return this.#call('answer', { snapshotId, id, value, targetId });
  }
  answerQuestion(args) { return this.#call('answerQuestion', args); }

  async close() {
    const bridge = this.#localBridge;
    this.#localBridge = undefined;
    await bridge?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await initializeExtension();
}
