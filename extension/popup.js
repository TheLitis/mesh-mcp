const $ = selector => document.querySelector(selector);
const manifest = chrome.runtime.getManifest();
$('#version').textContent = 'v' + manifest.version;
$('#address').textContent = manifest.content_security_policy.extension_pages.match(/ws:\/\/([\d.:]+)/)[1];
$('#settings').hidden = !manifest.options_page;
const actions = {
  read: 'Чтение страницы', open: 'Переход', section: 'Открытие раздела',
  answer: 'Заполнение ответа', answerQuestion: 'Ответ на вопрос',
  finish: 'Завершение теста', openLibraryMaterial: 'Открытие материала', request: 'Запрос клиента',
};
const states = {
  connected: ['Подключено', 'Попросите Codex или Claude Code показать расписание или задания на сегодня.', 'Ждём запроса', 'M37 50l9 9 17-18'],
  running: ['Идёт запрос', 'Дождитесь результата в клиенте. После этого можно поставить связь на паузу.', '', 'M32 50h9l5-12 8 24 5-12h9'],
  paused: ['На паузе', 'Запросы отключены. Пауза сохранится даже после перезапуска Chrome.', 'Остановлена', 'M44 40v20M56 40v20', 'Возобновить'],
  waiting: ['Нет связи', 'Запустите МЭШ MCP в Windows. Убедитесь, что другая копия расширения отключена.', 'Автоповтор', 'M50 38v14m0 9v1', 'Повторить сейчас'],
  unpaired: ['Нужен код', 'Запустите Pair.cmd из пакета для Windows. Введите код на странице подключения.', 'Нет привязки', 'M51 46a7 7 0 1 1 4 5L43 63l-5-5 5-5', 'Настроить подключение'],
  connecting: ['Подключение', 'Ждём подтверждения от сервера на этом компьютере.', 'Проверка связи', 'M38 50h1m11 0h1m11 0h1', 'Подключение…'],
  error: ['Сбой запроса', 'Связь с сервером есть. Откройте ответ в клиенте и проверьте состояние страницы.', 'Ошибка', 'M40 40l20 20m0-20L40 60'],
  setup: ['Нет настроек', 'Проверьте установку МЭШ MCP и перезагрузите расширение в Chrome.', 'Недоступна', 'M50 38v14m0 9v1', 'Проверить снова'],
};

function render({ state, activity }) {
  const [title, description, status, symbol, label] = states[state];
  document.body.dataset.state = state;
  if ($('h1').textContent !== title) {
    $('h1').textContent = title;
    $('#description').textContent = description;
    $('#symbol').setAttribute('d', symbol);
  }
  $('#activity').textContent = actions[activity] || status;
  $('#diary').hidden = Boolean(label);
  $('#action').hidden = !label;
  $('#action').textContent = label || '';
  $('#action').disabled = state === 'connecting';
  $('#pause').hidden = ['paused', 'unpaired', 'setup'].includes(state);
  $('#pause').disabled = state === 'running';
}

let timer;
let revision = 0;
async function request(type) {
  clearTimeout(timer);
  const id = ++revision;
  try {
    const response = await chrome.runtime.sendMessage({ type });
    if (revision !== id) return;
    render(response);
    $('#notice').textContent = '';
  } catch {
    $('#notice').textContent = 'Нет ответа от расширения. Закройте панель и откройте снова.';
  }
  if (revision === id) timer = setTimeout(() => request('status'), 800);
}

$('#pause').onclick = () => request('pause');
$('#action').onclick = () => document.body.dataset.state === 'unpaired'
  ? chrome.runtime.openOptionsPage() : request('resume');
request('activate');
