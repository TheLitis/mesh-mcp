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
  connected: ['Подключено', 'Спросите в чате, что задали на завтра.', 'Ждём запроса'],
  running: ['Идёт запрос', 'Работаем с МЭШ', 'В работе'],
  paused: ['На паузе', 'Новые запросы отключены до возобновления связи.', 'Пауза', 'Возобновить'],
  waiting: ['Нет связи', 'Проверьте, запущен ли МЭШ MCP на компьютере.', 'Автоповтор', 'Повторить'],
  unpaired: ['Нужен код', 'Откройте Pair.cmd из пакета для Windows и введите код в настройках.', 'Нет привязки', 'Ввести код'],
  connecting: ['Подключение', 'Проверяем связь с компьютером.', 'Проверка связи', 'Подключение…'],
  error: ['Сбой запроса', 'Проверьте ответ в чате перед повторной попыткой.', 'Ошибка'],
  setup: ['Нет настроек', 'Проверьте установку и перезагрузите расширение в Chrome.', 'Недоступно', 'Проверить снова'],
};

function render({ state, activity }) {
  const [title, description, status, label] = states[state];
  const operation = actions[activity];
  const prompt = state === 'running' && operation ? operation + '…' : description;
  if (document.body.dataset.state !== state) {
    document.body.dataset.state = state;
    $('h1').textContent = title;
  }
  if ($('#description').textContent !== prompt) $('#description').textContent = prompt;
  $('#activity').textContent = operation || status;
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
