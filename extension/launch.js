// Run only for the selected launcher in an extension-owned diary tab.
export async function launchInPlace(marker) {
  if (location.origin !== 'https://school.mos.ru' || !location.pathname.startsWith('/diary/')) return {};
  const button = document.querySelector('[data-mesh-launch="' + CSS.escape(marker) + '"]');
  if (!button || (button.getAttribute('aria-label') || button.innerText).trim() !== 'Перейти') return {};
  button.removeAttribute('data-mesh-launch');

  const launcher = address => {
    let url;
    try { url = new URL(address, location.href); } catch { return undefined; }
    if (url.origin === location.origin && url.pathname === '/api/launcher/v1/launch') return url;
    if (url.origin === 'https://uchebnik.mos.ru' && /^\/exam\/challenge\/\d+\/?$/.test(url.pathname)) return url;
  };
  const nativeOpen = window.open;
  const nativeSubmit = HTMLFormElement.prototype.submit;
  const { promise, resolve } = Promise.withResolvers();
  let intercepted = false;
  let closed = false;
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
    if (!url || intercepted || closed) return;
    intercepted = true;
    resolve({ url: url.href });
  }
  function redirectForm(form) {
    if (!launcher(form.action) || intercepted || closed) return false;
    intercepted = true;
    form.target = '_self';
    resolve({ submitted: true });
    return true;
  }
  function onSubmit(event) {
    const form = event.target;
    if (form instanceof HTMLFormElement && form.target && form.target !== '_self' &&
        !redirectForm(form)) event.preventDefault();
  }
  function onLink(event) {
    const anchor = event.target instanceof Element && event.target.closest('a[href][target]');
    if (anchor && anchor.target !== '_self') {
      event.preventDefault();
      intercept(anchor.href);
    }
  }
  const open = address => {
    if (address && address !== 'about:blank') intercept(address);
    return proxy;
  };
  function submit() {
    if (redirectForm(this)) return nativeSubmit.call(this);
  }
  window.open = open;
  HTMLFormElement.prototype.submit = submit;
  document.addEventListener('click', onLink, true);
  document.addEventListener('submit', onSubmit, true);
  const timeout = setTimeout(() => resolve({}), 2800);
  try {
    button.click();
    return await promise;
  } finally {
    clearTimeout(timeout);
    document.removeEventListener('click', onLink, true);
    document.removeEventListener('submit', onSubmit, true);
    if (window.open === open) window.open = nativeOpen;
    if (HTMLFormElement.prototype.submit === submit) HTMLFormElement.prototype.submit = nativeSubmit;
  }
}
