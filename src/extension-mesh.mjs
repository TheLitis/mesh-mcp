import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bridgePort, initializeExtension, readToken, startBridge } from './bridge.mjs';

const bridgePath = fileURLToPath(new URL('./bridge.mjs', import.meta.url));
const homeworkDate = /^(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье), \d{1,2} [а-яё]+\s*$/imu;
const homeworkEmpty = /^(?:(?:домашних )?заданий нет|нет (?:домашних )?заданий)\.?\s*$/imu;
const scheduleContent = /^(?:уроков и мероприятий (?:нет|на этот день не найдено)|\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2})\s*$/imu;

export class ExtensionMesh {
  #port;
  #connectionTimeout;
  #localBridge;
  #token;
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
    throw new Error('Локальный процесс МЭШ MCP не запустился.');
  }

  async #call(method, args = {}) {
    await this.#ensureBridge();
    const response = await this.#fetch('/call', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args, waitMs: this.#connectionTimeout }),
      signal: AbortSignal.timeout(59750),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    const { images = [], ...data } = payload.result;
    return { ...data, images: images.map(image => Buffer.from(image, 'base64')) };
  }

  openDiary() { return this.section('Расписание'); }

  async section(name) {
    let view = await this.#call('section', { name });
    const isHomework = name === 'Задания';
    const sectionPath = isHomework ? /^\/diary\/homeworks\/homeworks$/ : /^\/diary\/schedules(?:\/(?:day|week|month))?$/;

    const deadline = performance.now() + 3500;
    while (performance.now() < deadline) {
      const page = view.views[0];
      if (page && !sectionPath.test(new URL(page.url).pathname)) break;
      const body = page?.accessibility ?? '';
      if (isHomework ? homeworkDate.test(body) || homeworkEmpty.test(body) : scheduleContent.test(body)) break;
      await sleep(180);
      view = await this.inspect({ brief: false });
    }
    return view;
  }

  inspect(options) { return this.#call('read', options); }
  activate(snapshotId, id, finishing) {
    return this.#call(finishing ? 'finish' : 'open', { snapshotId, id });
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
