const $ = selector => document.querySelector(selector);
const manifest = chrome.runtime.getManifest();
$('#version').textContent = 'v' + manifest.version;
$('#address').textContent = manifest.content_security_policy.extension_pages.match(/ws:\/\/([\d.:]+)/)[1];
$('#settings').hidden = !manifest.options_page;
const actions = {
  read: 'Читаем страницу', open: 'Переходим по ссылке', section: 'Открываем Дневник',
  schedule: 'Читаем расписание', homework: 'Читаем задания',
  answer: 'Заполняем ответ', answerQuestion: 'Отвечаем на вопрос', nextQuestion: 'Читаем следующий вопрос',
  finish: 'Завершаем тест', openLibraryMaterial: 'Открываем материал', request: 'Обрабатываем запрос',
};
const confirmations = {
  read: 'Данные получены', saved: 'Ответ сохранён', graded: 'Результат получен',
};
const states = {
  connected: ['Подключено', 'Спросите в чате, что задали на завтра.', 'Ждём запроса'],
  running: ['Идёт запрос', 'Работаем с МЭШ', 'В работе'],
  paused: ['На паузе', 'Новые запросы отключены до возобновления связи.', 'Пауза', 'Возобновить'],
  waiting: ['Нет связи', 'Проверьте, запущен ли МЭШ mcp на компьютере.', 'Автоповтор', 'Повторить'],
  unpaired: ['Нужен код', 'Откройте Pair.cmd из пакета для Windows и введите код в настройках.', 'Нет привязки', 'Ввести код'],
  connecting: ['Подключение', 'Проверяем связь с компьютером.', 'Проверка связи', 'Подключение…'],
  error: ['Сбой запроса', 'Проверьте ответ в чате перед повторной попыткой.', 'Ошибка'],
  setup: ['Нет настроек', 'Проверьте установку и перезагрузите расширение в Chrome.', 'Недоступно', 'Проверить снова'],
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
reduced.addEventListener('change', () => {
  if (reduced.matches) for (const animation of document.getAnimations()) animation.cancel();
});
let reset;
function render({ state, activity, confirmation }) {
  clearTimeout(reset);
  const [title, description, status, label] = states[state];
  const operation = state === 'running' && actions[activity];
  const done = state === 'connected' && confirmations[confirmation];
  const prompt = done || (operation ? operation + '…' : description);
  const previous = document.body.dataset.state;
  document.body.dataset.state = state;
  document.body.toggleAttribute('data-done', Boolean(done));
  if (previous !== state) $('h1 span').textContent = title;
  if ($('#description').textContent !== prompt) {
    $('#description').textContent = prompt;
    if (previous && !reduced.matches) {
      const target = previous === state ? $('#description') : $('section');
      target.animate([{ opacity: .42, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
        { duration: 250, easing: 'ease-out' });
    }
  }
  if (done) reset = setTimeout(() => render({ state }), 2100);
  $('#activity').textContent = done || operation || status;
  $('#notice').textContent = '';
  $('#diary').hidden = Boolean(label);
  $('#action').hidden = !label;
  $('#action').textContent = label || '';
  $('#action').disabled = state === 'connecting';
  $('#pause').hidden = ['paused', 'unpaired', 'setup'].includes(state);
  $('#pause').disabled = state === 'running';
}

let revision = 0;
async function request(type) {
  const id = ++revision;
  try {
    const response = await chrome.runtime.sendMessage({ type });
    if (revision !== id) return;
    render(response);
  } catch {
    if (revision !== id) return;
    render({ state: 'setup' });
    $('#notice').textContent = 'Нет ответа от расширения. Закройте панель и откройте снова.';
  }
}

// Subscribe before activation so even requests shorter than a polling interval
// have a visible result. Reconnecting the channel must never reselect a tab.
function subscribe() {
  const port = chrome.runtime.connect({ name: 'panel' });
  port.onMessage.addListener(update => {
    revision++;
    render(update);
  });
  port.onDisconnect.addListener(() => {
    render({ state: 'connecting' });
    setTimeout(() => {
      subscribe();
      request('status');
    }, 1000);
  });
}

$('#pause').onclick = () => request('pause');
$('#action').onclick = () => document.body.dataset.state === 'unpaired'
  ? chrome.runtime.openOptionsPage() : request('resume');
subscribe();
request('activate');
