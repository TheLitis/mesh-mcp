// Run only for the selected launcher in an extension-owned diary tab.
export async function launchInPlace(marker, library = false) {
  if (library ? location.origin !== 'https://uchebnik.mos.ru' || !location.pathname.startsWith('/material/') :
      location.origin !== 'https://school.mos.ru' || !location.pathname.startsWith('/diary/')) return {};
  const button = document.querySelector('[data-mesh-launch="' + CSS.escape(marker) + '"]');
  if (!button || (button.getAttribute('aria-label') || button.innerText).trim() !== (library ? 'Запустить' : 'Перейти')) return {};
  button.removeAttribute('data-mesh-launch');

  const launcher = address => {
    let url;
    try { url = new URL(address, location.href); } catch { return undefined; }
    if (url.origin === location.origin && url.pathname === '/api/launcher/v1/launch') return url;
    if (library && url.origin === location.origin && /^\/cms\/materials\/[a-f\d-]{36}\/launch\/?$/i.test(url.pathname)) return url;
    if (url.origin === 'https://uchebnik.mos.ru' && /^\/exam\/challenge\/\d+\/?$/.test(url.pathname)) return url;
  };
  const nativeOpen = window.open;
  const nativeSubmit = HTMLFormElement.prototype.submit;
  const nativeClick = HTMLAnchorElement.prototype.click;
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  let intercepted = false;
  let closed = false;
  let clicking = false;
  let redirected;
  const userEvents = ['pointerdown', 'keydown', 'click', 'auxclick', 'beforeinput', 'input', 'drop'];
  const locationProxy = {
    assign(value) { intercept(value); },
    replace(value) { intercept(value); },
    get href() { return 'about:blank'; },
    set href(value) { intercept(value); },
  };
  const proxy = {
    get closed() { return closed; },
    close() { closed = true; },
    focus() {},
    get location() { return locationProxy; },
    set location(value) { intercept(value); },
  };
  function intercept(address) {
    const url = launcher(address);
    if (intercepted || closed) return;
    if (!url) {
      try {
        const rejected = new URL(address, location.href);
        if (rejected.protocol === 'https:') resolve({ blockedPath: rejected.origin + rejected.pathname });
      } catch { /* Popup placeholders have no usable destination. */ }
      return;
    }
    intercepted = true;
    resolve({ url: url.href });
  }
  function redirectForm(form) {
    if (!launcher(form.action) || intercepted || closed) return false;
    intercepted = true;
    redirected = { form, target: form.getAttribute('target') };
    form.target = '_self';
    resolve({ submitted: true });
    return true;
  }
  function onSubmit(event) {
    const form = event.target;
    if (form instanceof HTMLFormElement && form.target && form.target !== '_self' &&
        (clicking || launcher(form.action)) && !redirectForm(form)) event.preventDefault();
  }
  function onLink(event) {
    const anchor = event.target instanceof Element && event.target.closest('a[href][target]');
    if (anchor && anchor.target !== '_self' && (clicking || launcher(anchor.href))) {
      event.preventDefault();
      intercept(anchor.href);
    }
  }
  function open(address, ...args) {
    if (!clicking && !launcher(address)) return nativeOpen.call(window, address, ...args);
    if (address && address !== 'about:blank') intercept(address);
    return proxy;
  }
  function submit() {
    if (!clicking && !launcher(this.action)) return nativeSubmit.call(this);
    if (redirectForm(this)) return nativeSubmit.call(this);
  }
  function click() {
    if (this.target && this.target !== '_self' && (clicking || launcher(this.href))) return intercept(this.href);
    return nativeClick.call(this);
  }
  function interrupt(event) {
    if (!event.isTrusted) return;
    // A touch pan begins with pointerdown. A tap also emits a trusted click.
    if (event.type === 'pointerdown' && (event.pointerType === 'touch' ||
        event.clientX >= document.documentElement.clientWidth ||
        event.clientY >= document.documentElement.clientHeight)) return;
    // Scripted checkbox clicks also emit trusted input events. Track native
    // edits to fields (including wheel changes to a number), not wheel motion.
    if (event.type === 'input' && !event.target.matches?.('input[type=number],input[type=range],select')) return;
    if (event.type === 'keydown') {
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return;
      const scrollKey = ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key);
      const control = 'input,textarea,select,[contenteditable=true],[contenteditable=""],[draggable=true],' +
        '[role=radio],[role=checkbox],[role=combobox],[role=listbox],[role=option],[role=slider],[role=tab],[role=textbox]';
      if (scrollKey && !event.target.closest?.(control) &&
          !(event.key === ' ' && event.target.closest?.('button,summary,[role=button]'))) return;
    }
    // Restore synchronously before the page processes the user's real click.
    restore();
    resolve({ interrupted: true });
  }
  window.open = open;
  HTMLFormElement.prototype.submit = submit;
  if (library) HTMLAnchorElement.prototype.click = click;
  document.addEventListener('click', onLink, true);
  document.addEventListener('submit', onSubmit, true);
  for (const event of userEvents) window.addEventListener(event, interrupt, true);
  // Some cards receive their launch URL asynchronously after several seconds.
  // While waiting, only known launch destinations are intercepted.
  const timeout = setTimeout(() => resolve({}), 8000);
  try {
    clicking = true;
    button.click();
    clicking = false;
    return await promise;
  } finally {
    restore();
  }
  function restore() {
    closed = true;
    clearTimeout(timeout);
    for (const event of userEvents) window.removeEventListener(event, interrupt, true);
    document.removeEventListener('click', onLink, true);
    document.removeEventListener('submit', onSubmit, true);
    if (redirected?.form.target === '_self') {
      if (redirected.target === null) redirected.form.removeAttribute('target');
      else redirected.form.target = redirected.target;
    }
    if (window.open === open) window.open = nativeOpen;
    if (HTMLFormElement.prototype.submit === submit) HTMLFormElement.prototype.submit = nativeSubmit;
    if (HTMLAnchorElement.prototype.click === click) HTMLAnchorElement.prototype.click = nativeClick;
  }
}
