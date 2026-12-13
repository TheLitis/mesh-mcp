const state = document.querySelector('#state');
const form = document.querySelector('form');
const code = document.querySelector('#code');
const info = document.querySelector('#info');
const messages = {
  unpaired: ['Нужен код', 'Первое подключение', ''],
  waiting: ['Нет связи', 'Сервер не отвечает', 'Проверьте, запущен ли МЭШ mcp. Если сервер переустановлен, создайте новый код.'],
  connecting: ['Подключение', 'Проверяем связь', 'Ждём подтверждения от локального сервера.'],
  paused: ['На паузе', 'Связь приостановлена', 'Нажмите значок МЭШ mcp в Chrome и выберите «Возобновить».'],
  connected: ['Подключено', 'Связь с сервером установлена', 'Войдите в Дневник в этом профиле Chrome. Затем попросите Codex или Claude Code показать расписание.'],
  running: ['Идёт запрос', 'Сервер выполняет запрос', 'Дождитесь результата в клиенте.'],
  error: ['Сбой запроса', 'Связь с сервером есть', 'Откройте ответ в клиенте и проверьте состояние страницы.'],
  setup: ['Ошибка', 'Проверьте расширение', 'Перезагрузите МЭШ mcp в Chrome и откройте настройки снова.'],
  pairing: ['Проверяем код', 'Подключение к серверу', ''],
};

let revision = 0;
function render(status) {
  if (document.body.dataset.state === status) return;
  const [label, heading, detail] = messages[status];
  const previous = document.body.dataset.state;
  document.body.dataset.state = status;
  state.textContent = label;
  document.querySelector('#heading').textContent = heading;
  document.querySelector('#detail').textContent = detail;
  document.querySelector('#pairing').hidden = !['unpaired', 'waiting', 'pairing'].includes(status);
  document.querySelector('#diary').hidden = status !== 'connected';
  if (previous && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelector('#heading').animate(
      [{ transform: 'translateY(4px)', opacity: .4 }, { transform: 'none', opacity: 1 }],
      { duration: 250, easing: 'ease-out' });
  }
  if (status === 'connected') {
    form.reset();
    info.textContent = '';
  }
}

async function refresh(type = 'status') {
  const id = ++revision;
  try {
    const response = await chrome.runtime.sendMessage({ type });
    if (revision === id) render(response.state);
  } catch {
    if (revision === id) render('setup');
  }
}

function exchange(pairCode) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:48237/mesh');
    const timer = setTimeout(() => ws.close(), 5000);
    ws.onopen = () => ws.send(JSON.stringify({ pairCode }));
    ws.onmessage = event => {
      try {
        const { paired } = JSON.parse(event.data);
        if (/^[a-f0-9]{64}$/.test(paired)) resolve(paired);
      } catch {
        reject(new Error('Некорректный ответ сервера.'));
      } finally { ws.close(); }
    };
    ws.onclose = () => {
      clearTimeout(timer);
      reject(new Error('Не удалось подключиться. Запустите Pair.cmd и введите новый код.'));
    };
  });
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (code.disabled) return;
  ++revision;
  code.disabled = form.querySelector('button').disabled = true;
  info.textContent = '';
  render('pairing');
  try {
    const storeToken = await exchange(code.value.toLowerCase());
    await chrome.storage.local.set({ storeToken });
    await refresh('resume');
  } catch {
    await refresh('status');
    info.textContent = 'Не удалось подключиться. Запустите Pair.cmd и введите новый код.';
  } finally {
    form.reset();
    code.disabled = form.querySelector('button').disabled = false;
  }
});
await refresh();
setInterval(() => { if (!code.disabled) void refresh(); }, 1500);
