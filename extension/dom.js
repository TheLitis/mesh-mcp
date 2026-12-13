// This function runs in Chrome's isolated extension world.
export async function meshDom(method, args) {
  const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const laidOut = element => {
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.visibility === 'visible' &&
      !element.closest('[inert]');
  };
  const painted = element => laidOut(element) && Number(getComputedStyle(element).opacity) > 0;
  const visible = element => laidOut(element) && !element.closest('[aria-hidden=true]');
  const selector = 'a[href],button,summary,input,textarea,select,label:has(input),[role=button],' +
    '[role=tab],[role=link],[role=checkbox],[role=radio],[role=option],[role=combobox],[aria-haspopup=listbox],' +
    '[contenteditable=true],[contenteditable=""],[contenteditable=plaintext-only],' +
    '[tabindex]:not([tabindex="-1"])';
  const submission = /^(?:завершить(?: (?:досрочно|тест(?:ирование)?|попытку|прохождение))?|закончить(?: (?:тест(?:ирование)?|попытку|прохождение))?|отправить(?: (?:тест|ответы|результат))?|сдать(?: тест)?|подтвердить|да(?:,? завершить)?)$/iu;
  const choices = ['checkbox', 'radio', 'option'];
  const site = /^https:\/\/(?:[a-z\d-]+\.)*(?:school|dnevnik|uchebnik|journal|mesh)\.mos\.ru\//i;
  if (!site.test(location.href)) throw new Error('Вкладка находится за пределами МЭШ.');
  if (!globalThis.meshMcpInput) {
    const input = { revision: 0 };
    globalThis.meshMcpInput = input;
    const onUserInput = event => {
      if (event.isTrusted) input.revision++;
    };
    // A scripted click on a native checkbox also emits a trusted input event.
    for (const event of ['pointerdown', 'keydown', 'wheel']) {
      document.addEventListener(event, onUserInput, { capture: true, passive: true });
    }
  }
  const inputRevision = () => globalThis.meshMcpInput.revision;
  const interrupted = 'Вы начали работать во вкладке МЭШ. Обновите снимок перед продолжением.';
  const taskText = document.body?.innerText ?? '';
  const matching = /Установите соответствие|Сопоставьте|Распределите по группам|Распределение элементов по группам|Один к одному/iu.test(taskText);
  const timeline = /(?:^|\n)(?:Лента времени|Расположите события на ленте времени|Распределите события по времени|Расстановка дат на временной ленте)/iu.test(taskText);
  const ordering = /Распределите объекты по порядку|Упорядочивание элементов|Расставьте этапы/iu.test(taskText);
  const fill = /Заполните пропуски подходящими|Подстановка (?:слов|элементов)/iu.test(taskText);
  const table = /Заполните пустые ячейки таблицы|Заполнение таблицы/iu.test(taskText);
  const dropdownGaps = /(?:^|\n)(?:Выпадающий список|Выберите.*в выпадающ.+списк)/iu.test(taskText);
  const catalogueFilters = location.pathname === '/catalogue' ?
    ',[class*="_dropdownLabel_"]' : '';
  const handles = '[draggable=true],[data-rbd-draggable-id],[data-rbd-droppable-id],' +
    '[data-rfd-draggable-id],[data-rfd-droppable-id]';
  const displayModal = document.querySelector('[aria-modal=true],dialog:modal');
  const settleEvent = () => scheduler.postTask(() => {}, { priority: 'user-visible' });
  // Chrome coalesces timers in background documents. Keep the same minimum
  // animation interval while measuring it in the extension's worker.
  const wait = async ms => {
    if (document.hidden && globalThis.chrome?.runtime?.id) {
      try {
        if (await chrome.runtime.sendMessage({ dragDelay: ms }) === true) return;
      } catch { /* An extension reload may invalidate this context. */ }
    }
    await new Promise(resolve => setTimeout(resolve, ms));
  };
  const relationPoint = '.RelationsPoint-inner';
  const relationGroup = '.RelationsPoint-innerRelatedGroup';
  const relationAnswer = '.RelationsPoint-innerRelatedAnswer';
  const relationOver = '.RelationsPoint-innerDraggingOver';
  const center = element => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };

  function fillTarget(element) {
    if (!fill || !element.matches('div,span,p,li,td,[role=button]') ||
        normalize(element.innerText) || element.matches('input,textarea,select')) return false;
    const { width, height } = element.getBoundingClientRect();
    return width >= 8 && height >= 8 && height <= 155 &&
      (/drop|empty|placeholder|gap|blank|slot|target|answer/i.test(element.getAttribute('class') || '') ||
        /\u00a0|\u200b/.test(element.textContent) || element.hasAttribute('data-placeholder') ||
        element.hasAttribute('aria-dropeffect'));
  }

  function timelineTarget(element) {
    if (!timeline || !element.matches('div,span,li,td,[role=button]') || element.matches('[draggable=true]')) return false;
    return element.matches('.PlayerTimelineDesktop-droppableBox,[data-timeline-slot],[data-timeline-date],[data-date][aria-dropeffect]');
  }

  function timelineDate(element) {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.querySelectorAll('.PlayerTimelineDesktop-droppableBox').length > 1) break;
      const date = node.querySelector('.PlayerTimelineItem-text');
      if (date?.innerText.trim()) return date.innerText.trim();
    }
    const explicit = element.getAttribute('data-timeline-date');
    if (explicit) return explicit;
    const pool = Array.from(document.querySelectorAll('.PlayerTimelineDesktop-droppableBox'));
    const dates = [...new Set(taskText.split('\n').map(normalize).filter(line => /^\d{1,4}\s*г\.$/iu.test(line)))];
    return pool.length === dates.length ? dates[pool.indexOf(element)] : undefined;
  }

  function targetVisible(element) {
    return visible(element) || (fillTarget(element) && painted(element) &&
      (!displayModal || displayModal.contains(element)));
  }

  function matchingTarget(element) {
    if ((ordering || timeline) && (element.matches('[aria-roledescription=sortable], [data-rbd-draggable-id], [data-rfd-draggable-id]') ||
        element.matches('button,[role=button]') && /^\d+\.\s/u.test(normalize(element.innerText)))) return true;
    if (fillTarget(element) || timelineTarget(element)) return true;
    if ((!matching && !fill && !timeline) || !(element instanceof HTMLElement || element instanceof SVGElement) ||
        element.matches('a,button,input,textarea,select,header *,nav *') ||
        element.closest('a,button,header,nav')) return false;
    if (element.matches(handles)) return true;
    const cursor = getComputedStyle(element).cursor;
    if (!['pointer', 'grab', 'grabbing', 'move'].includes(cursor)) return false;
    return getComputedStyle(element.parentElement).cursor !== cursor ||
      /(?:draggable|droppable|matching|connection|relation|connector|columnitem|blank|placeholder)/i.test(element.getAttribute('class') || '');
  }

  function mediaUrls(root) {
    const result = [];
    for (const media of root.querySelectorAll('img,svg image,object,audio,video,[style*="background"],[role=img]')) {
      if (!painted(media) || (displayModal && !displayModal.contains(media))) continue;
      const background = getComputedStyle(media).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
      const source = media.currentSrc || media.getAttribute('src') || media.getAttribute('href') ||
        media.getAttribute('xlink:href') || media.getAttribute('data') || background;
      if (!source) continue;
      try {
        const url = new URL(source, location.href);
        if (site.test(url.href) && /\.(?:png|jpe?g|gif|webp|svg|mp3|wav|ogg|mp4|webm|m4a)$/i.test(url.pathname)) {
          result.push(url.origin + url.pathname);
        }
      } catch { /* A CSS placeholder need not resolve to a URL. */ }
    }
    return [...new Set(result)].slice(0, 15);
  }

  const choiceSelector = 'input[type=radio],[role=radio],[role=option]';
  function optionText(element) {
    // Tables and image menus place visible text next to an unlabelled radio.
    // Never use a container that contains several choices.
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (node !== element && node.querySelectorAll(choiceSelector).length !== 1) break;
      const text = normalize(node.getAttribute('aria-label') || node.innerText);
      if (text) return text;
    }
    return '';
  }
  function openCombo(element) {
    const target = element.matches('td,[role=cell]')
      ? element.querySelector('[role=combobox], [aria-haspopup], [tabindex], button, select') ||
        element.firstElementChild || element
      : element;
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    target.click();
  }
  const markerSelector = '.PlayerPage-testBody img ~ div:has(> svg)';
  function imagePoint(element) {
    if (!dropdownGaps || !element.matches(markerSelector)) return;
    const style = getComputedStyle(element);
    if (style.position !== 'absolute' || style.cursor !== 'pointer') return;
    const image = element.parentElement.querySelector(':scope > img')?.getBoundingClientRect();
    if (!image?.width || !image.height) return;
    const box = element.getBoundingClientRect();
    const x = (box.left + box.width / 2 - image.left) / image.width;
    const y = (box.top + box.height / 2 - image.top) / image.height;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x: Math.round(x * 100), y: Math.round(y * 100) };
  }
  function describe(element) {
    const point = imagePoint(element);
    const input = element instanceof HTMLInputElement ? element : element.querySelector('input');
    const kind = input?.type || element.getAttribute('role') || element.localName;
    if (['hidden', 'password', 'file'].includes(kind)) return;
    if (element instanceof HTMLLabelElement && !choices.includes(kind)) return;
    const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.innerText).filter(Boolean).join(' ');
    const formLabel = Array.from((input || element).labels || [], label => label.innerText).join(' ');
    const isMatch = matchingTarget(element);
    const placeholder = fillTarget(element);
    const dropTarget = timelineTarget(element);
    const visualChoice = choices.includes(kind) && (!formLabel || formLabel === 'Ответ без названия');
    const rect = isMatch || (args.includeImages || args.includeGeometry) && visualChoice ? element.getBoundingClientRect() : undefined;
    const cell = table ? element.closest('td, [role=cell]') : undefined;
    const rowLabel = cell && normalize(cell.parentElement.firstElementChild?.innerText);
    const column = cell?.closest('table')?.tHead?.rows[0]?.cells[cell.cellIndex];
    const fieldLabel = cell && [cell !== cell.parentElement.firstElementChild && rowLabel,
      normalize(column?.innerText)].filter(Boolean).join(' · ');
    const nativeField = element.matches('input,textarea,select') || element.isContentEditable;
    const dropdown = cell && !nativeField && !choices.includes(kind) &&
      cell !== cell.parentElement.firstElementChild &&
      !element.querySelector('input,textarea,select,[contenteditable=true],[role=combobox],[aria-haspopup=listbox]') &&
      (kind === 'combobox' || element.hasAttribute('aria-haspopup') ||
        element.hasAttribute('aria-expanded') || (element === cell &&
          /^(?:Ответ не указан[.…]*)?$/iu.test(normalize(cell.innerText))) ||
        getComputedStyle(element).cursor === 'pointer');
    const label = [
      dropTarget ? timelineDate(element) : '', element.getAttribute('aria-label'), labelled, formLabel,
      nativeField ? fieldLabel : '', element.innerText,
      (table || dropdownGaps) && element.matches(choiceSelector) ? optionText(element) : '',
      element.getAttribute('placeholder'), element.title, kind === 'submit' ? element.value : '',
      point ? `Метка на рисунке (${point.x}% слева, ${point.y}% сверху)` : '',
      dropdown ? rowLabel : '', isMatch ? element.getAttribute('alt') : '',
      isMatch ? element.querySelector('img')?.getAttribute('alt') : '',
      dropTarget ? element.getAttribute('data-timeline-date') || 'Место на ленте времени' :
        placeholder ? 'Место для ответа' : isMatch ? 'Элемент соответствия' : '',
    ].map(normalize).find(Boolean)?.slice(0, 300) ?? '';
    const editable = (element === input && ['text', 'number', 'search', 'tel'].includes(kind)) ||
      kind === 'textarea' || element.isContentEditable;
    const options = element instanceof HTMLSelectElement ? Array.from(element.options).flatMap((option, index) =>
      option.hidden || option.disabled || option.closest('optgroup')?.disabled
        ? [] : [{ label: option.label, selected: option.selected, index }]) : undefined;
    if (!label && !editable && !options && !choices.includes(kind)) return;
    const checked = element.getAttribute('aria-checked') ?? element.getAttribute('aria-selected') ??
      element.getAttribute('aria-pressed') ?? input?.checked;
    const anchor = element.closest('a[href]');
    const media = args.includeImages && choices.includes(kind)
      ? mediaUrls(element.closest('label,[role=radio],[role=checkbox]') ?? element.parentElement)
      : [];
    return {
      label, kind: (point || dropdown || (dropdownGaps && kind === 'button' &&
        (/^Ответ не указан[.…]*$/iu.test(label) || element.matches('[aria-haspopup=listbox]')))) &&
        !['select', 'option'].includes(kind) ? 'combobox' : kind,
      editable, options, selected: checked === true || checked === 'true',
      disabled: element.matches(':disabled,[aria-readonly=true]') || Boolean(input?.disabled || element.readOnly) ||
        element.getAttribute('aria-disabled') === 'true',
      dialog: Boolean(element.closest('dialog, [role=dialog], [role=alertdialog]')),
      href: anchor?.href, opensTab: anchor?.target === '_blank',
      ...(isMatch && { matching: true }),
      ...(point && { imagePoint: point }),
      ...(placeholder && { placeholder: true }),
      ...(dropTarget && { dropTarget: true }),
      ...(rect && { x: Math.round(rect.left), y: Math.round(rect.top),
        width: Math.round(rect.width), height: Math.round(rect.height) }),
      ...(media.length && { mediaUrls: media }),
    };
  }

  if (method === 'read') {
    const extra = matching || ordering || fill || timeline ? ',div,span,p,li,td,img,svg,[draggable]' :
      table ? ',td,td div,td span,[role=cell]' : '';
    const candidates = document.querySelectorAll(selector + extra + catalogueFilters + (dropdownGaps ? ',' + markerSelector : ''));
    let entries = Array.from(candidates).flatMap(element => {
      if (!targetVisible(element)) return [];
      const data = describe(element);
      return data && (element.matches(selector + catalogueFilters) || data.matching || data.kind === 'combobox') ? [{ element, data }] : [];
    });
    if (fill || timeline) {
      const placeholders = entries.filter(entry => entry.data.placeholder || entry.data.dropTarget);
      entries = entries.filter(entry => !(entry.data.placeholder || entry.data.dropTarget) || !placeholders.some(other =>
        other !== entry && entry.element.contains(other.element)));
    }
    globalThis.meshMcpSnapshot = { url: location.href, id: args.snapshotId, entries, inputRevision: inputRevision() };
    if (args.reader) {
      const recent = globalThis.meshMcpReaders ??= new Map();
      recent.delete(args.reader);
      recent.set(args.reader, globalThis.meshMcpSnapshot);
      if (recent.size > 8) recent.delete(recent.keys().next().value);
    }
    let crop;
    if (args.includeGeometry && window === top && location.pathname.startsWith('/exam/')) {
      // Only a positively identified question may be captured. Never fall back
      // to the full tab if the heading or the submit boundary is off screen.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        if (!/^ЗАДАНИЕ\s+\d+$/iu.test(normalize(node.parentElement?.innerText))) continue;
        const heading = node.parentElement.getBoundingClientRect();
        const submit = entries.find(e => /^(?:Ответить|Изменить ответ)$/u.test(e.data.label));
        const bottom = submit?.element.getBoundingClientRect().top;
        if (heading.width && heading.top >= 0 && bottom > heading.bottom && bottom <= innerHeight) {
          const header = [...document.querySelectorAll('header,[role=banner]')].some(el => {
            const box = el.getBoundingClientRect();
            return box.height && box.bottom > heading.top && box.top < bottom;
          });
          if (!header) crop = { top: Math.ceil(heading.top), bottom: Math.floor(bottom), height: innerHeight };
          break;
        }
      }
    }
    const body = taskText;
    const lines = body.split('\n').map(line => line.trim()).filter(Boolean);
    const score = /(?:балл|результат|оценка|правильн).{0,55}\d|\d.{0,30}(?:балл|правильн)/iu;
    const scoreCandidates = lines.flatMap((line, index) => {
      const next = lines[index + 1] ?? '';
      const after = lines[index + 2] ?? '';
      if (/^\d+$/.test(line) && /^\/\d+$/.test(next) && /^балл/iu.test(after)) {
        return [line + next + ' ' + after];
      }
      if (score.test(line)) return [line];
      if (score.test(line + ' ' + next)) return [line + ' ' + next];
      return [];
    }).slice(0, 30);
    const illustrations = Array.from(document.querySelectorAll('img[alt], math, svg[role=img], [role=math]'))
      .filter(visible).map(element => normalize(element.getAttribute('aria-label') ||
        element.getAttribute('alt') || element.textContent))
      .filter(label => label && !label.startsWith('data:')).slice(0, 70);
    const images = [];
    if (args.includeImages) {
      for (const media of document.querySelectorAll('img,canvas,svg')) {
        if (!painted(media) || (displayModal && !displayModal.contains(media)) || images.length >= 5) continue;
        const { width, height } = media.getBoundingClientRect();
        if (width < 32 || height < 25 || width * height > 900000) continue;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          let raster = media;
          if (media instanceof SVGSVGElement) {
            const svg = media.cloneNode(true);
            svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
            svg.setAttribute('width', width);
            svg.setAttribute('height', height);
            raster = new Image();
            raster.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
            await raster.decode();
          }
          canvas.getContext('2d').drawImage(raster, 0, 0, width, height);
          const png = canvas.toDataURL('image/png').split(',')[1];
          if (png?.length < 500000) images.push(png);
        } catch { /* Chrome restricts extraction of cross-origin images. */ }
      }
    }
    return {
      url: location.origin + location.pathname,
      accessibility: [body.slice(0, 36000), ...illustrations,
        ...(args.includeImages ? mediaUrls(document) : [])].join('\n').slice(0, 38000),
      scoreCandidates, images, truncated: body.length > 36000,
      mediaHint: Array.from(document.querySelectorAll('img,canvas,svg[role=img],audio,video')).some(element => {
        if (!painted(element) || element.closest('nav,header,footer')) return false;
        if (element.matches('audio,video')) return true;
        const { width, height } = element.getBoundingClientRect();
        return width >= 32 && height >= 24;
      }),
      ...(args.includeGeometry && { crop, viewport: { width: innerWidth, height: innerHeight } }),
      ...(args.includeImages && { mediaUrls: mediaUrls(document),
        viewport: { width: window.innerWidth, height: window.innerHeight } }),
      controls: entries.map(({ data: { href, opensTab, ...data } }) => ({
        ...(href && /^https:\/\/(?:school\.mos\.ru\/diary\/homeworks\/homeworks\/\d+_normal|uchebnik\.mos\.ru\/material\/[a-f\d-]{36})(?:[?#]|$)/i.test(href) &&
          { url: href.split(/[?#]/)[0] }),
        ...data, options: data.options?.map(({ label, selected }) => ({ label, selected })),
      })),
    };
  }

  const snapshot = globalThis.meshMcpSnapshot?.id === args.snapshotId
    ? globalThis.meshMcpSnapshot : globalThis.meshMcpReaders?.get(args.reader);
  if (snapshot && method !== 'matchingPlan') globalThis.meshMcpReaders?.clear();
  if (method === 'matchingPlan') {
    if (!matching || snapshot?.id !== args.snapshotId || snapshot.url !== location.href) return {};
    if (snapshot.inputRevision !== inputRevision()) throw new Error(interrupted);
    const groups = new Map();
    for (const { index, pairIndex } of args.answers) {
      const handles = [snapshot.entries[index]?.element, snapshot.entries[pairIndex]?.element];
      if (!handles.every(element => element?.matches(relationPoint) && element.isConnected)) return {};
      const cards = handles.map(element => element.closest('[data-relations-item]'));
      if (cards.some(card => !card)) return {};
      const [group, answer] = cards.sort((a, b) => center(a).x - center(b).x);
      if (center(group).x === center(answer).x) return {};
      const label = normalize(group.innerText);
      const value = normalize(answer.innerText);
      if (!label || !value) return {};
      if (!groups.has(label)) groups.set(label, new Set());
      groups.get(label).add(value);
    }
    return { groups: [...groups].map(([label, values]) => [label, [...values]]), inputRevision: snapshot.inputRevision,
      question: taskText.match(/^ЗАДАНИЕ\s+(\d+)\s*$/imu)?.[1] };
  }

  if (method === 'compactMatching') {
    const groupSelector = '.GroupsEditMobile-selector';
    const answerSelector = '.GroupsEditMobile-answerBox';
    const optionSelector = '.PlayerSelectorWrapper-answer';
    let applied = 0;
    const fail = reason => ({ applied, saved: false, advanced: false, reason });
    const userIntervened = () => args.inputRevision !== inputRevision();
    const failOr = reason => fail(userIntervened() ? interrupted : reason);
    const questionNumber = () => document.body?.innerText.match(/^ЗАДАНИЕ\s+(\d+)\s*$/imu)?.[1];
    const sameQuestion = () => !questionNumber() || questionNumber() === args.question;
    const findUnique = (root, selector, matches) => {
      const elements = Array.from(root.querySelectorAll(selector)).filter(element => visible(element) && matches(element));
      return elements.length === 1 ? elements[0] : undefined;
    };
    const group = label => findUnique(document, groupSelector, element => normalize(element.firstElementChild?.innerText) === label);
    const listed = (element, label) => element && findUnique(element, answerSelector, node => normalize(node.innerText) === label);
    const button = (root, label) => findUnique(root, 'button', element => !element.disabled &&
      normalize(element.getAttribute('aria-label') || element.innerText) === label);
    const waitFor = (condition, keepWaiting = sameQuestion) => new Promise(resolve => {
      const observer = new MutationObserver(check);
      const timer = setTimeout(() => complete(), 1800);
      function complete(result) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(result);
      }
      function check() {
        if (userIntervened() || !keepWaiting()) return complete();
        const result = condition();
        if (result) complete(result);
      }
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      check();
    });
    const ready = () => args.groups.every(([label]) => group(label));
    let reopened = false;
    if (!args.question || questionNumber() !== args.question || userIntervened()) return failOr('Вопрос изменился до сохранения.');
    if (!ready() && !document.querySelector(relationAnswer) &&
        document.querySelector(relationPoint) && questionNumber() === args.question && !userIntervened()) {
      // The player chooses its matching layout when the question mounts.
      const previous = String(Number(args.question) - 1);
      const next = String(Number(args.question) + 1);
      const backButton = Number(previous) > 0 && button(document, 'Назад');
      const adjacent = backButton ? previous : next;
      const forwardButton = backButton || button(document, 'Далее');
      const returnLabel = backButton ? 'Далее' : 'Назад';
      const waitForQuestion = (number, from) => waitFor(() => questionNumber() === number,
        () => !questionNumber() || [number, from].includes(questionNumber()));
      forwardButton?.click();
      if (forwardButton && await waitForQuestion(adjacent, args.question)) {
        button(document, returnLabel)?.click();
        reopened = Boolean(await waitForQuestion(args.question, adjacent));
      }
    }
    if (!await waitFor(ready)) {
      const groups = document.querySelectorAll(groupSelector).length;
      return failOr(`Не удалось открыть список групп в МЭШ (групп ${groups}, задание ${questionNumber() ?? 'не определено'}, открыто повторно: ${reopened ? 'да' : 'нет'}).`);
    }
    for (const [label, values] of args.groups) {
      if (!sameQuestion() || userIntervened()) return failOr('Вопрос изменился до сохранения.');
      const section = group(label);
      if (!section) return fail('Группа изменилась до сохранения.');
      const missing = values.filter(value => !listed(section, value));
      if (missing.length) {
        const add = button(section, 'Добавить объект');
        if (!add) return fail('Кнопка добавления в группу недоступна.');
        add.click();
        const optionFor = value => findUnique(document, optionSelector, item => normalize(item.innerText) === value);
        const isSelected = value => optionFor(value)?.classList.contains('PlayerSelectorWrapper-selected');
        if (!await waitFor(() => missing.every(optionFor))) {
          if (!userIntervened()) button(document, 'Отменить')?.click();
          return failOr('МЭШ не показала все нужные варианты.');
        }
        for (const value of missing) {
          if (!isSelected(value)) optionFor(value)?.click();
          if (!await waitFor(() => isSelected(value))) {
            if (!userIntervened()) button(document, 'Отменить')?.click();
            return failOr('МЭШ не подтвердила выбор элемента.');
          }
        }
        const confirm = await waitFor(() => missing.every(isSelected) && button(document, 'Подтвердить'));
        if (!confirm) {
          if (!userIntervened()) button(document, 'Отменить')?.click();
          return failOr('МЭШ не подтвердила выбор элементов.');
        }
        confirm.click();
        if (!await waitFor(() => values.every(value => listed(group(label), value)))) {
          return failOr('МЭШ не отобразила все выбранные связи в группе.');
        }
      }
      applied += values.length;
    }
    if (userIntervened() || questionNumber() !== args.question || !args.groups.every(([label, values]) => values.every(value => listed(group(label), value)))) {
      return failOr('Одна из связей исчезла до сохранения.');
    }
    const snapshotId = crypto.randomUUID();
    await meshDom('read', { snapshotId });
    const outcome = await meshDom('answerQuestion', { snapshotId, answers: [], advance: args.advance });
    return { ...outcome, applied };
  }

  if (method === 'answerQuestion') {
    if (!snapshot || snapshot.id !== args.snapshotId || snapshot.url !== location.href) {
      throw new Error('Снимок устарел. Прочитайте текущий экран.');
    }
    if (snapshot.inputRevision !== inputRevision()) throw new Error(interrupted);
    const heading = () => document.body?.innerText.match(/^ЗАДАНИЕ\s+\d+\s*$/imu)?.[0].trim();
    const dirty = () => /^Вы не сохранили ответ\s*$/imu.test(document.body?.innerText ?? '');
    const original = heading();
    if (!original) throw new Error('Откройте вопрос теста.');
    const button = label => Array.from(document.querySelectorAll('button,[role=button]'))
      .find(node => visible(node) && !node.matches(':disabled,[aria-disabled=true]') &&
        normalize(node.getAttribute('aria-label') || node.innerText) === label);
    const finish = (applied, saved, advanced = false, reason) => {
      globalThis.meshMcpSnapshot = undefined;
      return { applied, saved, advanced, ...(reason && { reason }) };
    };
    const isConnector = entry => entry?.data.matching && entry.data.label === 'Элемент соответствия' &&
      entry.data.width <= 32 && entry.data.height <= 32;
    const hasConnectors = answer => matching && isConnector(snapshot.entries[answer.index]) &&
      isConnector(snapshot.entries[answer.pairIndex]);
    // Validate the entire batch before touching the page. A navigational button
    // can share the same snapshot with the answer controls.
    const ordinary = [];
    const tableCells = new Map();
    const cellSelector = 'td,[role=cell]';
    const cells = () => Array.from(document.querySelectorAll(cellSelector)).filter(targetVisible);
    for (const [position, answer] of args.answers.entries()) {
      const { index, pairIndex, value } = answer;
      const source = snapshot.entries[index];
      const data = source?.data;
      const valid = data && !data.disabled && !data.href && source.element.isConnected && targetVisible(source.element);
      let accepted = false;
      if (valid && pairIndex !== undefined) {
        const peer = snapshot.entries[pairIndex];
        accepted = value === undefined && index !== pairIndex && data.matching && peer?.data.matching &&
          !peer.data.disabled && peer.element.isConnected && targetVisible(peer.element) &&
          (fill || timeline || hasConnectors(answer));
      } else if (valid) {
        if (typeof value === 'string') {
          if (table && data.kind === 'combobox' && !data.editable && normalize(value)) {
            const cell = source.element.closest(cellSelector);
            const position = cells().indexOf(cell);
            if (position >= 0 && !Array.from(tableCells.values()).some(c => c.position === position)) {
              const row = normalize(cell.parentElement.firstElementChild?.innerText);
              const resolve = () => {
                const current = cells()[position];
                if (current && normalize(current.parentElement.firstElementChild?.innerText) === row) return current;
              };
              tableCells.set(index, { position, resolve });
              accepted = true;
            }
          } else {
            accepted = data.editable || data.options?.filter(option => option.label === value).length === 1;
          }
        } else {
          accepted = value === undefined ? choices.includes(data.kind) :
            typeof value === 'boolean' && data.kind === 'checkbox';
        }
        ordinary.push(answer);
      }
      if (!accepted) return finish(0, false, false, 'Недопустимый элемент или значение в ответе №' + (position + 1) + '.');
    }
    if (ordinary.length && ordinary.length !== args.answers.length) {
      return finish(0, false, false, 'Передайте пары отдельно от обычных ответов.');
    }
    // Text gaps can remount all inputs after a keystroke. Rebind only when
    // every field still has the same role, label and position in the question.
    const isField = entry => entry.data?.editable || entry.data?.options;
    const sameOptions = (before, after) => before?.length === after?.length &&
      (!before || before.every((option, i) => option.label === after[i].label && option.index === after[i].index));
    const fields = snapshot.entries.filter(isField);
    const rebindFields = () => {
      const live = Array.from(document.querySelectorAll(selector)).filter(targetVisible)
        .map(element => ({ element, data: describe(element) })).filter(isField);
      if (live.length !== fields.length || !live.every(({ element, data }, i) =>
        data.kind === fields[i].data.kind && data.label === fields[i].data.label &&
        data.disabled === fields[i].data.disabled && sameOptions(fields[i].data.options, data.options) &&
        (!fields[i].element.isConnected || fields[i].element === element))) return false;
      fields.forEach((field, i) => { field.element = live[i].element; });
      return true;
    };
    const confirmed = ({ index, value }) => {
      const entry = snapshot.entries[index];
      if (tableCells.has(index)) {
        const cell = tableCells.get(index).resolve();
        return Boolean(cell && normalize(cell.innerText) === normalize(value));
      }
      if (!entry.element.isConnected && (!isField(entry) || !rebindFields())) return false;
      const { element, data } = entry;
      if (data.options) {
        const expected = data.options.find(option => option.label === value);
        return element.selectedIndex === expected.index && element.options[expected.index]?.label === value;
      }
      if (data.editable) {
        const actual = element.isContentEditable ? element.innerText : element.value;
        return String(actual ?? '').replace(/\r\n?/g, '\n') === value.replace(/\r\n?/g, '\n');
      }
      const current = describe(element);
      return current?.kind === data.kind && current.selected === (value ?? true);
    };
    const closeTo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= 24;
    function connector(index) {
      const entry = snapshot.entries[index];
      if (entry.element.isConnected && targetVisible(entry.element)) return entry.element;
      const { x, y, width, height } = entry.data;
      const point = { x: x + width / 2, y: y + height / 2 };
      const candidates = Array.from(document.getElementsByTagName(entry.element.localName)).filter(element => {
        if (element.getAttribute('class') !== entry.element.getAttribute('class') || !targetVisible(element)) return false;
        const current = center(element);
        return Math.hypot(current.x - point.x, current.y - point.y) <= 4 &&
          isConnector({ data: describe(element) ?? {} });
      });
      if (candidates.length !== 1) throw new Error('Соединитель изменился. Прочитайте текущий вопрос.');
      entry.element = candidates[0];
      return entry.element;
    }
    function connectionExists({ index, pairIndex }) {
      const source = connector(index);
      const target = connector(pairIndex);
      if (source.matches(relationPoint) && target.matches(relationPoint)) {
        const [group, child] = target.matches(relationGroup) ? [target, source] : [source, target];
        if (!group.matches(relationGroup) || !child.matches(relationAnswer)) return false;
        // The player draws links on a canvas and assigns each linked child its parent's color.
        const color = getComputedStyle(group).backgroundColor;
        return color === getComputedStyle(child).borderTopColor &&
          !Array.from(document.querySelectorAll(relationGroup)).some(other =>
            other !== group && painted(other) && getComputedStyle(other).backgroundColor === color);
      }
      const start = center(source);
      const end = center(target);
      return Array.from(document.querySelectorAll('svg path,svg line,svg polyline')).some(line => {
        const matrix = line.getScreenCTM();
        if (!matrix || !painted(line)) return false;
        const length = line.getTotalLength();
        if (length < 16) return false;
        const first = line.getPointAtLength(0).matrixTransform(matrix);
        const last = line.getPointAtLength(length).matrixTransform(matrix);
        return (closeTo(first, start) && closeTo(last, end)) ||
          (closeTo(first, end) && closeTo(last, start));
      });
    }
    async function waitForConnection(answer) {
      const deadline = performance.now() + 450;
      while (snapshot.inputRevision === inputRevision() && heading() === original && location.href === snapshot.url) {
        if (connectionExists(answer)) return true;
        if (performance.now() >= deadline) break;
        await wait(45);
      }
      return false;
    }
    const apply = answer => {
      globalThis.meshMcpSnapshot = snapshot;
      return meshDom('answer', { ...answer, snapshotId: args.snapshotId });
    };
    const currentQuestion = () => heading() === original && location.href === snapshot.url &&
      snapshot.inputRevision === inputRevision();
    const waitForChange = (condition, timeout = 900) => new Promise(resolve => {
      const check = () => {
        if (!currentQuestion() || condition()) complete(currentQuestion());
      };
      const observer = new MutationObserver(check);
      const timer = setTimeout(() => complete(currentQuestion() && condition()), timeout);
      function complete(result) {
        clearTimeout(timer);
        observer.disconnect();
        resolve(result);
      }
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      check();
    });
    const selectTableValue = async answer => {
      if (confirmed(answer)) return;
      const cell = tableCells.get(answer.index).resolve();
      const entry = snapshot.entries[answer.index];
      const trigger = cell?.contains(entry.element) ? entry.element : cell;
      const live = trigger && describe(trigger);
      if (!live || live.kind !== 'combobox' || live.disabled || live.href || live.label !== entry.data.label) {
        throw new Error('Ячейка изменилась. Обновите снимок таблицы.');
      }
      const choices = () => Array.from(document.querySelectorAll(choiceSelector)).filter(targetVisible);
      const previous = new Map(choices().map(option => [option, optionText(option)]));
      const matches = () => choices().filter(option => {
        const text = optionText(option);
        return text === normalize(answer.value) && previous.get(option) !== text &&
          !option.matches(':disabled,[aria-disabled=true]') && !option.closest('a[href]');
      });
      openCombo(trigger);
      await settleEvent();
      if (!await waitForChange(() => matches().length > 0) || !currentQuestion()) {
        throw new Error('МЭШ не показала указанный вариант в списке ячейки.');
      }
      const options = matches();
      if (options.length !== 1) throw new Error('Вариант в списке ячейки неоднозначен.');
      options[0].click();
      if (!await waitForChange(() => confirmed(answer))) throw new Error('МЭШ не подтвердила выбор в ячейке.');
    };
    const move = async (source, target) => {
      const index = snapshot.entries.length;
      snapshot.entries.push({ element: source, data: describe(source) }, { element: target, data: describe(target) });
      try {
        await apply({ index, pairIndex: index + 1 });
      } finally {
        snapshot.entries.length = index;
      }
    };
    // The player finishes its drag animation before accepting another move or a save.
    const settlePlacement = () => wait(180);
    let verifyPlacement;
    const verified = [];
    let applied = 0;
    try {
      if (args.order) {
        if (!ordering && !timeline) throw new Error('В текущем вопросе нет списка для сортировки.');
        const items = args.order.map(index => snapshot.entries[index]?.element);
        const container = items[0]?.parentElement;
        const rowLabel = element => normalize(element?.innerText).replace(/^\d+\.\s*/u, '');
        const desired = items.map(rowLabel);
        const rows = () => Array.from(container?.children ?? []).filter(element =>
          targetVisible(element) && matchingTarget(element));
        const initial = rows();
        if (!container || new Set(desired).size !== items.length || desired.includes('') ||
            initial.length !== items.length || !items.every(item => initial.includes(item))) {
          throw new Error('Передайте все элементы одного списка с различимыми подписями.');
        }
        const prefix = length => rows().slice(0, length).every((item, index) => rowLabel(item) === desired[index]);
        for (const [position, label] of desired.entries()) {
          if (!currentQuestion()) throw new Error('Вопрос изменился до сохранения.');
          const live = rows();
          const source = live.find(item => rowLabel(item) === label);
          if (!source || live.length !== desired.length) throw new Error('Список изменился до сохранения.');
          if (source !== live[position]) {
            await move(source, live[position]);
            if (!await waitForChange(() => rows().length === desired.length && prefix(position + 1))) {
              throw new Error('МЭШ не подтвердила позицию элемента ' + (position + 1) + '.');
            }
            await settlePlacement();
            if (!prefix(position + 1)) throw new Error('МЭШ изменила позицию элемента ' + (position + 1) + '.');
          }
          applied++;
        }
        verifyPlacement = () => rows().length === desired.length && prefix(desired.length);
      } else if ((fill || timeline) && args.answers.some(answer => answer.pairIndex !== undefined)) {
        const isSlot = timeline ? timelineTarget : fillTarget;
        const placeholders = snapshot.entries.filter(entry => entry.data.placeholder || entry.data.dropTarget).map(entry => entry.element);
        const pairs = args.answers.map(({ index, pairIndex }) => {
          const source = snapshot.entries[index]?.element;
          const target = snapshot.entries[pairIndex]?.element;
          const label = normalize(source?.innerText || source?.getAttribute('aria-label') || source?.getAttribute('alt'));
          if (!label || !placeholders.includes(target) || placeholders.includes(source)) {
            throw new Error('Укажите подписанный элемент и пустой пропуск для каждой пары.');
          }
          return { source, target, label };
        });
        const address = element => {
          const path = [];
          for (let node = element; node !== document.body; node = node.parentElement) {
            path.unshift(Array.from(node.parentElement.children).indexOf(node));
          }
          return () => element.isConnected ? element : path.reduce((node, index) => node?.children[index], document.body);
        };
        const nested = (left, right) => left.contains(right) || right.contains(left);
        const moves = pairs.map(({ source, target, label }) => {
          let zone = target;
          while (!timeline && zone.parentElement && zone.parentElement !== document.body &&
            !pairs.some(pair => zone.parentElement.contains(pair.source) || pair.target !== target && zone.parentElement.contains(pair.target)) &&
            !placeholders.some(other => zone.parentElement.contains(other) && !nested(other, target))) {
            zone = zone.parentElement;
          }
          const timelineIndex = timeline ? placeholders.indexOf(zone) : -1;
          const getZone = timeline ? () => Array.from(document.querySelectorAll('.PlayerTimelineDesktop-droppableBox,' +
            '[data-timeline-slot],[data-timeline-date],[data-date][aria-dropeffect]')).filter(targetVisible)[timelineIndex] : address(zone);
          const targetLabel = node => normalize(node?.innerText || node?.getAttribute('aria-label') || node?.getAttribute('alt'));
          const getBank = address(source.parentElement);
          const getSource = () => {
            if (source.isConnected && targetLabel(source) === label && getBank()?.contains(source)) return source;
            if (timeline && target.matches('.PlayerTimelineDesktop-droppableBox')) {
              const found = Array.from(document.querySelectorAll('.PlayerTimelineDesktop-answerWrapper')).filter(node =>
                targetVisible(node) && targetLabel(node) === label &&
                node.closest('.PlayerTimelineDesktop-choiceColumn,.PlayerTimelineDesktop-droppableBox'));
              return found.length === 1 ? found[0] : undefined;
            }
            const candidates = Array.from(getBank()?.children ?? []).filter(node =>
              targetVisible(node) && matchingTarget(node) && targetLabel(node) === label);
            return candidates.length === 1 ? candidates[0] : undefined;
          };
          const filled = () => {
            const area = getZone();
            return Boolean(area && [area, ...area.querySelectorAll('div,span,li,button,img,[role=button]')]
              .some(node => targetVisible(node) && targetLabel(node) === label));
          };
          return { getZone, getSource, targetLabel, label, filled };
        });
        if (!timeline && moves.some(({ getZone }, i) => moves.slice(0, i).some(other => nested(other.getZone(), getZone())))) {
          throw new Error('Выберите отдельный пропуск для каждого элемента.');
        }
        let timelineRoot;
        if (timeline && pairs[0]?.target.matches('.PlayerTimelineDesktop-droppableBox')) {
          timelineRoot = pairs[0].target.parentElement;
          while (timelineRoot && !timelineRoot.querySelector('.PlayerTimelineDesktop-choiceColumn')) {
            timelineRoot = timelineRoot.parentElement;
          }
        }
        const originalZoom = timelineRoot?.style.zoom;
        const scroll = [scrollX, scrollY];
        const stop = timelineRoot?.getBoundingClientRect();
        const scrollParents = [];
        const growth = timelineRoot ? pairs.reduce((sum, pair) => sum + pair.source.getBoundingClientRect().height, 0) : 0;
        const shouldFit = stop && (stop.bottom + growth > innerHeight || stop.right > innerWidth || stop.top < 0 || stop.left < 0);
        if (shouldFit) {
          for (let node = timelineRoot.parentElement; node; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth) {
              scrollParents.push([node, node.scrollLeft, node.scrollTop]);
            }
          }
          const factor = Math.min(1, innerHeight * 0.75 / (stop.height + growth), innerWidth * 0.93 / stop.width);
          if (factor < 1) timelineRoot.style.zoom = String(factor);
          timelineRoot.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
        try {
          for (const [position, placement] of moves.entries()) {
            const { getZone, getSource, targetLabel, label, filled } = placement;
            if (!currentQuestion()) throw new Error('Вопрос изменился до сохранения.');
            for (let attempt = 0; !filled() && attempt < (timelineRoot ? 3 : 1); attempt++) {
              const zone = getZone();
              const source = getSource();
              const candidates = zone ? [zone, ...zone.querySelectorAll('div,span,p,li,td,[role=button]')] : [];
              const targets = candidates.filter(node => targetVisible(node) && isSlot(node));
              const target = timeline ? zone : targets.findLast(node => !targets.some(other => node !== other && node.contains(other)));
              if (!source || targetLabel(source) !== label || !target || !currentQuestion()) {
                throw new Error('Элемент или пропуск ' + (position + 1) + ' изменился.');
              }
              await move(source, target);
              await waitForChange(filled, timelineRoot ? 350 : 900);
              if (timelineRoot) await settlePlacement();
            }
            if (!filled() || !currentQuestion()) {
              throw new Error('МЭШ не подтвердила заполнение пропуска ' + (position + 1) + '.');
            }
            applied++;
          }
          // Desktop timeline drops animate after the visible label has moved.
          // Preserve a full paint/commit interval before the single save click.
          if (timelineRoot) await wait(1000);
          else await settlePlacement();
        } finally {
          if (timelineRoot && currentQuestion()) {
            timelineRoot.style.zoom = originalZoom;
            if (shouldFit) {
              for (const [node, x, y] of scrollParents) node.scrollTo(x, y);
              scrollTo(...scroll);
            }
          }
        }
        verifyPlacement = () => moves.every(placement => placement.filled());
      }
    } catch (error) {
      return finish(applied, false, false, snapshot.inputRevision !== inputRevision() ? interrupted : error.message);
    }
    // Let the player release its post-drag click guard before rechecking the
    // layout and clicking Save once. Never retry a potentially accepted save.
    // Use the page's timer queue here: a worker delay can finish before the
    // player's throttled cleanup callbacks run in a background tab.
    if (verifyPlacement) await new Promise(resolve => setTimeout(resolve, 180));
    for (const answer of verifyPlacement ? [] : args.answers) {
      if (snapshot.inputRevision !== inputRevision()) return finish(applied, false, false, interrupted);
      if (heading() !== original || location.href !== snapshot.url) {
        return finish(applied, false, false, 'Вопрос изменился. Проверьте уже выполненные действия.');
      }
      try {
        if (hasConnectors(answer)) {
          let confirmed = connectionExists(answer);
          for (let attempt = 0; !confirmed && attempt < 2; attempt++) {
            if (snapshot.inputRevision !== inputRevision()) return finish(applied, false, false, interrupted);
            if (heading() !== original || location.href !== snapshot.url) break;
            await apply(answer);
            confirmed = await waitForConnection(answer);
          }
          if (!confirmed) return finish(applied, false, false, snapshot.inputRevision !== inputRevision()
            ? interrupted : 'МЭШ не отобразила связь. Ответ не сохранён.');
          verified.push(answer);
        } else if (tableCells.has(answer.index)) {
          await selectTableValue(answer);
        } else {
          const entry = snapshot.entries[answer.index];
          if (isField(entry) && !entry.element.isConnected && !rebindFields()) {
            return finish(applied, false, false, 'Состав полей изменился. Прочитайте текущий вопрос.');
          }
          await apply(answer);
        }
      } catch (error) {
        return finish(applied, false, false, error.message);
      }
      applied++;
      await settleEvent();
      if (snapshot.inputRevision !== inputRevision()) return finish(applied, false, false, interrupted);
      if (answer.pairIndex === undefined && !confirmed(answer)) {
        return finish(applied - 1, false, false, 'МЭШ не подтвердила значение ответа №' + applied + '.');
      }
    }
    if (snapshot.inputRevision !== inputRevision()) return finish(applied, false, false, interrupted);
    if (heading() !== original || location.href !== snapshot.url) {
      return finish(applied, false, false, 'Вопрос изменился до сохранения.');
    }
    try {
      const changed = ordinary.findIndex(answer => !confirmed(answer));
      if (changed !== -1) return finish(applied, false, false, 'Ответ №' + (changed + 1) + ' изменился до сохранения.');
      if (verifyPlacement && !verifyPlacement()) {
        return finish(applied, false, false, 'МЭШ изменила размещение до сохранения.');
      }
      if (!verified.every(connectionExists)) {
        return finish(applied, false, false, 'Одна из связей исчезла до сохранения. Ответ не сохранён.');
      }
    } catch (error) {
      return finish(applied, false, false, error.message);
    }
    const confirmSave = save => new Promise(resolve => {
      const check = () => {
        if (snapshot.inputRevision !== inputRevision()) return complete(false);
        const title = heading();
        if (title && (title !== original || button('Изменить ответ') && !dirty())) complete(true);
      };
      const observer = new MutationObserver(check);
      const timer = setTimeout(() => complete(false), 3500);
      function complete(value) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(value);
      }
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      save.click();
      check();
    });
    const saveButton = () => button('Ответить') || (verifyPlacement && dirty() && button('Изменить ответ'));
    const save = saveButton();
    if (!save) return finish(applied, false, false, 'Кнопка «Ответить» недоступна.');
    const saved = await confirmSave(save);
    if (snapshot.inputRevision !== inputRevision()) return finish(applied, false, false, interrupted);
    if (!saved) return finish(applied, false, false, 'МЭШ пока не подтвердила сохранение.');
    if (heading() !== original) return finish(applied, true, true);
    const next = args.advance && button('Далее');
    if (next) {
      next.click();
      await new Promise(resolve => {
        const check = () => { if (heading() && heading() !== original) complete(); };
        const observer = new MutationObserver(check);
        const timer = setTimeout(complete, 900);
        function complete() { clearTimeout(timer); observer.disconnect(); resolve(); }
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        check();
      });
    }
    if (snapshot.inputRevision !== inputRevision()) return finish(applied, true, false, interrupted);
    return finish(applied, true, Boolean(heading() && heading() !== original));
  }
  const entry = snapshot?.entries[args.index];
  if (!entry || snapshot.id !== args.snapshotId || snapshot.url !== location.href ||
      !entry.element.isConnected || !targetVisible(entry.element)) {
    throw new Error('Снимок устарел. Прочитайте текущий экран.');
  }
  if (snapshot.inputRevision !== inputRevision()) throw new Error(interrupted);
  const { element, data } = entry;
  const current = describe(element);
  if (!current || current.disabled || current.kind !== data.kind || current.label !== data.label ||
      current.href !== data.href) throw new Error('Элемент изменился или недоступен.');
  if (current.href && !site.test(current.href)) throw new Error('Ссылка находится за пределами МЭШ.');
  globalThis.meshMcpSnapshot = undefined;

  if (method === 'markLaunch') {
    const launchLabel = args.library ? 'Запустить' : 'Перейти';
    if (current.kind !== 'button' || current.label !== launchLabel) throw new Error('Выберите кнопку «' + launchLabel + '».');
    element.setAttribute('data-mesh-launch', args.marker);
    return {};
  }

  if (method === 'answer') {
    if (args.pairIndex !== undefined) {
      const peer = snapshot.entries[args.pairIndex];
      if (!current.matching || !peer?.element.isConnected || !targetVisible(peer.element) ||
          !describe(peer.element)?.matching) throw new Error('Пара элементов изменилась.');
      const target = peer.element;
      if (element.draggable) {
        const dataTransfer = new DataTransfer();
        const send = (type, node) => node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
        send('dragstart', element);
        send('dragenter', target);
        send('dragover', target);
        send('drop', target);
        send('dragend', element);
      } else if (ordering || timeline || fill || current.width <= 32 && describe(target).width <= 32) {
        const from = center(element);
        const to = center(target);
        const relationCard = target.matches(relationPoint) && target.closest('[data-relations-item]');
        const timelineSlot = timeline && target.matches('.PlayerTimelineDesktop-droppableBox');
        const card = relationCard || (timelineSlot && target);
        const over = () => relationCard ? Boolean(relationCard.querySelector(relationOver)) :
          timelineSlot && target.classList.contains('PlayerTimelineDesktop-isDraggingOver');
        if (relationCard) {
          const rect = card.getBoundingClientRect();
          to.x = Math.min(rect.right - 10, Math.max(rect.left + 10, to.x));
        }
        const send = (phase, node, { x, y }, buttons) => {
          const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons };
          node.dispatchEvent(new PointerEvent('pointer' + phase, {
            ...init, pointerType: 'mouse', pointerId: 1, isPrimary: true,
          }));
          node.dispatchEvent(new MouseEvent('mouse' + phase, init));
        };
        send('down', element, from, 1);
        await settleEvent();
        const dragSteps = timelineSlot ? [0, 1] : [0.15, 0.5, 0.85, 1];
        for (const fraction of dragSteps) {
          if (snapshot.inputRevision !== inputRevision()) {
            send('cancel', element, from, 0);
            throw new Error(interrupted);
          }
          const point = timelineSlot
            ? fraction === 0 ? { x: from.x + 12, y: from.y } : center(target)
            : { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
          const node = document.elementFromPoint(point.x, point.y) || (fraction === 1 ? target : document.body);
          // Other matching controls may receive their pointer events on the handle itself.
          if (!card && fraction === 1) send('move', target, point, 1);
          else send('move', node, point, 1);
          await settleEvent();
        }
        if (card) {
          const deadline = performance.now() + 450;
          while (snapshot.inputRevision === inputRevision() && !over() && performance.now() < deadline) {
            await wait(45);
            if (snapshot.inputRevision !== inputRevision()) break;
            const point = timelineSlot ? center(target) : to;
            send('move', document.elementFromPoint(point.x, point.y) || card, point, 1);
          }
          if (!over()) {
            send('cancel', card, to, 0);
            return {};
          }
        }
        if (snapshot.inputRevision !== inputRevision()) {
          send('cancel', element, from, 0);
          throw new Error(interrupted);
        }
        send('up', target, timelineSlot ? center(target) : to, 0);
      } else {
        const click = node => {
          if (typeof node.click === 'function') node.click();
          else node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        };
        click(element);
        if (target.isConnected) click(target);
      }
      return {};
    }
    if (typeof args.value === 'string') {
      if (current.options) {
        const matches = current.options.filter(option => option.label === args.value);
        if (matches.length !== 1) throw new Error('Выберите однозначный доступный вариант из списка.');
        element.selectedIndex = matches[0].index;
      } else {
        if (!current.editable) throw new Error('Выберите редактируемое поле.');
        if (table) element.focus({ preventScroll: true });
        const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype
          : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : undefined;
        if (prototype) Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, args.value);
        else element.innerText = args.value;
      }
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      if (table && current.editable) element.blur();
      return {};
    }
    if (current.kind === 'checkbox' && typeof args.value === 'boolean') {
      if (current.selected !== args.value) element.click();
      return {};
    }
    if (args.value !== undefined || current.editable || current.options || current.href ||
        submission.test(current.label)) throw new Error('Выберите видимый вариант или передайте текст для поля.');
    if (!current.selected) element.click();
    if (dropdownGaps && choices.includes(current.kind) && displayModal?.contains(element)) {
      await settleEvent();
      if (displayModal.isConnected && visible(displayModal)) {
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        await settleEvent();
      }
    }
    return {};
  }

  if (!['open', 'finish'].includes(method) || current.editable || current.options ||
      choices.includes(current.kind) || (method === 'finish') !== submission.test(current.label)) {
    throw new Error('Выберите инструмент, который соответствует действию.');
  }
  if (current.opensTab) return { url: current.href };
  if (current.kind === 'combobox') {
    openCombo(element);
    return {};
  }
  element.click();
  await settleEvent();
  return {};
}
