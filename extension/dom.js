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
  const taskText = document.body?.innerText ?? '';
  const matching = /Установите соответствие|Сопоставьте|Распределите по группам/iu.test(taskText);
  const ordering = /Распределите объекты по порядку|Расставьте этапы|Лента времени|Расположите события на ленте времени/iu.test(taskText);
  const fill = /Заполните пропуски подходящими|Подстановка (?:слов|элементов)/iu.test(taskText);
  const table = /Заполните пустые ячейки таблицы/iu.test(taskText);
  const handles = '[draggable=true],[data-rbd-draggable-id],[data-rbd-droppable-id],' +
    '[data-rfd-draggable-id],[data-rfd-droppable-id]';
  const displayModal = document.querySelector('[aria-modal=true],dialog:modal');
  const settleEvent = () => scheduler.postTask(() => {}, { priority: 'user-visible' });

  function fillTarget(element) {
    if (!fill || !element.matches('div,span,p,li,td,[role=button]') ||
        normalize(element.innerText) || element.matches('input,textarea,select')) return false;
    const { width, height } = element.getBoundingClientRect();
    return width >= 8 && height >= 8 && height <= 155 &&
      (/drop|empty|placeholder|gap|blank|slot|target|answer/i.test(element.getAttribute('class') || '') ||
        /\u00a0|\u200b/.test(element.textContent) || element.hasAttribute('data-placeholder') ||
        element.hasAttribute('aria-dropeffect'));
  }

  function targetVisible(element) {
    return visible(element) || (fillTarget(element) && painted(element) &&
      (!displayModal || displayModal.contains(element)));
  }

  function matchingTarget(element) {
    if (ordering && (element.matches('[aria-roledescription=sortable], [data-rbd-draggable-id], [data-rfd-draggable-id]') ||
        element.matches('button,[role=button]') && /^\d+\.\s/u.test(normalize(element.innerText)))) return true;
    if (fillTarget(element)) return true;
    if ((!matching && !fill) || !(element instanceof HTMLElement || element instanceof SVGElement) ||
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

  function describe(element) {
    const input = element instanceof HTMLInputElement ? element : element.querySelector('input');
    const kind = input?.type || element.getAttribute('role') || element.localName;
    if (['hidden', 'password', 'file'].includes(kind)) return;
    if (element instanceof HTMLLabelElement && !choices.includes(kind)) return;
    const labelled = element.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.innerText).filter(Boolean).join(' ');
    const formLabel = Array.from((input || element).labels || [], label => label.innerText).join(' ');
    const isMatch = matchingTarget(element);
    const placeholder = fillTarget(element);
    const visualChoice = choices.includes(kind) && (!formLabel || formLabel === 'Ответ без названия');
    const rect = isMatch || args.includeImages && visualChoice ? element.getBoundingClientRect() : undefined;
    const cell = table ? element.closest('td, [role=cell]') : undefined;
    const rowLabel = cell && normalize(cell.parentElement.firstElementChild?.innerText);
    const dropdown = cell && cell !== cell.parentElement.firstElementChild &&
      (kind === 'combobox' || element.hasAttribute('aria-haspopup') ||
        element.hasAttribute('aria-expanded') || element === cell ||
        getComputedStyle(element).cursor === 'pointer');
    const label = [
      element.getAttribute('aria-label'), labelled, formLabel, element.innerText,
      element.getAttribute('placeholder'), element.title, kind === 'submit' ? element.value : '',
      dropdown ? rowLabel : '', isMatch ? element.getAttribute('alt') : '',
      isMatch ? element.querySelector('img')?.getAttribute('alt') : '',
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
      label, kind: dropdown && !['select', 'option'].includes(kind) ? 'combobox' : kind,
      editable, options, selected: checked === true || checked === 'true',
      disabled: element.matches(':disabled') || Boolean(input?.disabled) ||
        element.getAttribute('aria-disabled') === 'true',
      dialog: Boolean(element.closest('dialog, [role=dialog], [role=alertdialog]')),
      href: anchor?.href, opensTab: anchor?.target === '_blank',
      ...(isMatch && { matching: true }),
      ...(placeholder && { placeholder: true }),
      ...(rect && { x: Math.round(rect.left), y: Math.round(rect.top),
        width: Math.round(rect.width), height: Math.round(rect.height) }),
      ...(media.length && { mediaUrls: media }),
    };
  }

  if (method === 'read') {
    const extra = matching || ordering || fill ? ',div,span,p,li,td,img,svg,[draggable]' :
      table ? ',td,td div,td span,[role=cell]' : '';
    const candidates = document.querySelectorAll(selector + extra);
    const entries = Array.from(candidates).flatMap(element => {
      if (!targetVisible(element)) return [];
      const data = describe(element);
      return data && (element.matches(selector) || data.matching || data.kind === 'combobox') ? [{ element, data }] : [];
    });
    globalThis.meshMcpSnapshot = { url: location.href, id: args.snapshotId, entries };
    const body = document.body?.innerText ?? '';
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
      ...(args.includeImages && { mediaUrls: mediaUrls(document),
        viewport: { width: window.innerWidth, height: window.innerHeight } }),
      controls: entries.map(({ data: { href, opensTab, ...data } }) => ({
        ...data, options: data.options?.map(({ label, selected }) => ({ label, selected })),
      })),
    };
  }

  const snapshot = globalThis.meshMcpSnapshot;
  if (method === 'answerQuestion') {
    if (!snapshot || snapshot.id !== args.snapshotId || snapshot.url !== location.href) {
      throw new Error('Снимок устарел. Прочитайте текущий экран.');
    }
    const heading = () => document.body?.innerText.match(/^ЗАДАНИЕ\s+\d+\s*$/imu)?.[0].trim();
    const original = heading();
    if (!original) throw new Error('Откройте вопрос теста.');
    const button = label => Array.from(document.querySelectorAll('button,[role=button]'))
      .find(node => visible(node) && !node.matches(':disabled,[aria-disabled=true]') &&
        normalize(node.getAttribute('aria-label') || node.innerText) === label);
    const finish = (applied, saved, advanced = false, reason) => {
      globalThis.meshMcpSnapshot = undefined;
      return { applied, saved, advanced, ...(reason && { reason }) };
    };
    let applied = 0;
    for (const answer of args.answers) {
      if (heading() !== original || location.href !== snapshot.url) {
        return finish(applied, false, false, 'Вопрос изменился. Проверьте уже выполненные действия.');
      }
      globalThis.meshMcpSnapshot = snapshot;
      try {
        await meshDom('answer', { ...answer, snapshotId: args.snapshotId });
      } catch (error) {
        return finish(applied, false, false, error.message);
      }
      applied++;
      await settleEvent();
      const element = snapshot.entries[answer.index]?.element;
      if (typeof answer.value === 'boolean' &&
          (!element?.isConnected || describe(element)?.selected !== answer.value)) {
        return finish(applied - 1, false, false, 'МЭШ не подтвердила состояние флажка.');
      }
    }
    if (heading() !== original || location.href !== snapshot.url) {
      return finish(applied, false, false, 'Вопрос изменился до сохранения.');
    }
    const save = button('Ответить');
    if (!save) return finish(applied, false, false, 'Кнопка «Ответить» недоступна.');
    const saved = await new Promise(resolve => {
      const current = () => heading() !== original || Boolean(button('Изменить ответ'));
      const observer = new MutationObserver(() => { if (current()) complete(true); });
      const timer = setTimeout(() => complete(current()), 3500);
      function complete(value) {
        observer.disconnect();
        clearTimeout(timer);
        resolve(value);
      }
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      save.click();
      if (current()) complete(true);
    });
    if (!saved) return finish(applied, false, false, 'МЭШ пока не подтвердила сохранение.');
    if (heading() !== original) return finish(applied, true, true);
    const next = args.advance && button('Далее');
    if (next) {
      next.click();
      await settleEvent();
    }
    return finish(applied, true, heading() !== original);
  }
  const entry = snapshot?.entries[args.index];
  if (!entry || snapshot.id !== args.snapshotId || snapshot.url !== location.href ||
      !entry.element.isConnected || !targetVisible(entry.element)) {
    throw new Error('Снимок устарел. Прочитайте текущий экран.');
  }
  const { element, data } = entry;
  const current = describe(element);
  if (!current || current.disabled || current.kind !== data.kind || current.label !== data.label ||
      current.href !== data.href) throw new Error('Элемент изменился или недоступен.');
  if (current.href && !site.test(current.href)) throw new Error('Ссылка находится за пределами МЭШ.');
  globalThis.meshMcpSnapshot = undefined;

  if (method === 'markLaunch') {
    if (current.kind !== 'button' || current.label !== 'Перейти') throw new Error('Выберите кнопку «Перейти».');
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
      } else if (ordering || fill || current.width <= 32 && describe(target).width <= 32) {
        const center = node => {
          const rect = node.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        };
        const from = center(element);
        const to = center(target);
        const send = (phase, node, { x, y }, buttons) => {
          const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons };
          node.dispatchEvent(new PointerEvent('pointer' + phase, {
            ...init, pointerType: 'mouse', pointerId: 1, isPrimary: true,
          }));
          node.dispatchEvent(new MouseEvent('mouse' + phase, init));
        };
        send('down', element, from, 1);
        await settleEvent();
        for (const fraction of [0.15, 0.5, 0.85, 1]) {
          const point = { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
          const node = fraction === 1 ? target : document.elementFromPoint(point.x, point.y) || document.body;
          send('move', node, point, 1);
          await settleEvent();
        }
        send('up', target, to, 0);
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
        const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype
          : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : undefined;
        if (prototype) Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, args.value);
        else element.textContent = args.value;
      }
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return {};
    }
    if (current.kind === 'checkbox' && typeof args.value === 'boolean') {
      if (current.selected !== args.value) element.click();
      return {};
    }
    if (args.value !== undefined || current.editable || current.options || current.href ||
        submission.test(current.label)) throw new Error('Выберите видимый вариант или передайте текст для поля.');
    if (!current.selected) element.click();
    return {};
  }

  if (!['open', 'finish'].includes(method) || current.editable || current.options ||
      choices.includes(current.kind) || (method === 'finish') !== submission.test(current.label)) {
    throw new Error('Выберите инструмент, который соответствует действию.');
  }
  if (current.opensTab) return { url: current.href };
  if (current.kind === 'combobox') {
    const target = element.matches('td,[role=cell]')
      ? element.querySelector('[role=combobox], [aria-haspopup], [tabindex], button, select') ||
        element.firstElementChild || element
      : element;
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    target.click();
    return {};
  }
  element.click();
  await settleEvent();
  return {};
}
