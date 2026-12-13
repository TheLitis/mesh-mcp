const state = document.querySelector('#state');
const form = document.querySelector('form');
const code = document.querySelector('#code');
const info = document.querySelector('#info');
async function refresh() {
  const { connected } = await chrome.runtime.sendMessage({ type: 'status' });
  state.textContent = connected ? 'Подключено' : 'Нет связи';
  state.classList.toggle('online', connected);
  form.hidden = connected;
  if (connected) info.textContent = '';
}
function exchange(pairCode) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:48237/mesh');
    const timer = setTimeout(() => ws.close(), 5000);
    ws.onopen = () => ws.send(JSON.stringify({ pairCode }));
    ws.onmessage = event => {
      const { paired } = JSON.parse(event.data);
      if (/^[a-f0-9]{64}$/.test(paired)) resolve(paired);
      ws.close();
    };
    ws.onclose = () => {
      clearTimeout(timer);
      reject(new Error('Не удалось подключиться. Запустите Pair.cmd и введите новый код.'));
    };
  });
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  form.querySelector('button').disabled = true;
  info.textContent = '';
  try {
    const storeToken = await exchange(code.value.toLowerCase());
    await chrome.storage.local.set({ storeToken, enabled: true });
    state.textContent = 'Проверяем связь';
  } catch (error) {
    info.textContent = error.message;
  } finally {
    form.reset();
    form.querySelector('button').disabled = false;
  }
});
await refresh();
setInterval(refresh, 1500);
