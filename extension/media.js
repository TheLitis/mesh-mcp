// Executed in the extension's isolated world in the frame that owns the question.
export async function collectQuestionMedia({ includePayloads = false, snapshotId, audioOffset = 0 } = {}) {
  const empty = { media: [], payloads: [] };
  if (location.origin !== 'https://uchebnik.mos.ru') return empty;

  const question = root => root?.innerText.match(/^ЗАДАНИЕ\s+\d+\s*$/imu)?.[0].trim();
  const heading = question(document.body);
  if (!heading) return empty;
  const visible = node => {
    const style = getComputedStyle(node);
    return node.getClientRects().length > 0 && style.visibility === 'visible' && Number(style.opacity) > 0 &&
      !node.closest('[hidden],[inert]');
  };
  const main = document.querySelector('main,[role=main]');
  const dialog = Array.from(document.querySelectorAll('dialog:modal,[aria-modal=true]')).find(visible);
  const root = dialog ?? (question(main) ? main : document.body);
  const snapshot = globalThis.meshMcpSnapshot;
  if (snapshotId && (snapshot?.id !== snapshotId || snapshot.url !== location.href)) return empty;
  const choices = snapshot?.entries?.flatMap(({ element, data }, controlIndex) =>
    ['radio', 'checkbox', 'option'].includes(data.kind) && !data.disabled ? [{ element, controlIndex }] : []) ?? [];
  const choiceSelector = 'label:has(input[type=radio],input[type=checkbox]),[role=radio],[role=checkbox],[role=option]';
  const normalize = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
  const bounds = node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return Object.fromEntries(Object.entries({ x, y, width, height }).map(([name, value]) => [name, Math.round(value)]));
  };
  const maxImageBytes = 250_000;
  const maxAudioBytes = 1_600_000;
  const maxTotalBytes = 3_000_000;
  const maxVideoSampleSeconds = 25;
  // Keep the decoded PNG only while its original DOM node and source survive.
  // A canvas or inline SVG can change without changing its identity.
  const cache = globalThis.meshMcpImageCache ??= new WeakMap();
  async function cachedImage(node, source, rect) {
    if (!source || node.matches('svg,canvas,video')) return imagePayload(node, source, rect);
    const key = [location.href, heading, source, node.naturalWidth, node.naturalHeight].join('\n');
    const entry = cache.get(node);
    if (entry?.key === key && performance.now() < entry.expires) return entry.blob;
    const blob = await imagePayload(node, source, rect);
    if (blob && node.isConnected && trustedSource(sourceFor(node)) === source) {
      cache.set(node, { key, blob, expires: performance.now() + 30000 });
    }
    return blob;
  }
  const deadline = includePayloads ? AbortSignal.timeout(5500) : undefined;

  async function decodeAudio(context, input) {
    if (deadline.aborted) return;
    let cancel;
    try {
      const expiry = new Promise(resolve => {
        cancel = () => resolve(undefined);
        deadline.addEventListener('abort', cancel, { once: true });
      });
      return await Promise.race([context.decodeAudioData(await input.arrayBuffer()), expiry]);
    } finally {
      deadline.removeEventListener('abort', cancel);
    }
  }

  function trustedSource(value) {
    if (!value) return;
    try {
      const url = new URL(value, location.href);
      if (url.protocol === 'blob:' && url.origin === location.origin) return url.href;
      if (url.protocol === 'https:' && /(?:^|\.)mos\.ru$/i.test(url.hostname) && !url.username && !url.password) {
        return url.href;
      }
      if (/^data:(?:image\/(?:png|jpeg|webp|gif)|audio\/(?:mpeg|mp4|ogg|wav|webm));base64,/i.test(value) &&
          value.length <= maxAudioBytes * 1.4) return value;
    } catch { /* The URL may point to a built-in player icon. */ }
  }

  const backgroundSource = node => getComputedStyle(node).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/u)?.[1];
  function sourceFor(node) {
    return node.currentSrc || node.getAttribute('src') || node.querySelector('source[src]')?.getAttribute('src') ||
      node.getAttribute('data') || backgroundSource(node);
  }

  function mediaOption(node) {
    const option = node.closest(choiceSelector);
    const match = row => choices.filter(({ element }) => element === row || row.contains(element));
    if (option) {
      const linked = match(option);
      return { optionRect: bounds(option), ...(linked[0] && { controlIndex: linked[0].controlIndex }) };
    }
    for (let row = node.parentElement; row && row !== root; row = row.parentElement) {
      const linked = match(row);
      if (linked.length === 1) return { controlIndex: linked[0].controlIndex, optionRect: bounds(row) };
      if (linked.length > 1) break;
    }
    return {};
  }

  function canvasFor(width, height, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    return canvas;
  }

  async function rasterize(source, width, height, maxEdge = 1000) {
    if (!width || !height || deadline.aborted) return;
    try {
      const canvas = canvasFor(width, height, maxEdge);
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      const data = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (data?.size <= maxImageBytes) return data;
      if (maxEdge > 460) return rasterize(source, width, height, Math.round(maxEdge * 0.7));
    } catch { /* Exporting pixels from a cross-origin canvas may be restricted. */ }
  }

  async function loadImage(source) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.src = source;
    const abort = () => { image.removeAttribute('src'); };
    deadline.addEventListener('abort', abort, { once: true });
    try {
      await image.decode();
      return image;
    } finally {
      deadline.removeEventListener('abort', abort);
    }
  }

  async function imagePayload(node, source, rect) {
    if (node instanceof SVGSVGElement) {
      const svg = node.cloneNode(true);
      const original = [node, ...node.querySelectorAll('*')];
      const presentation = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'font-family', 'font-size', 'font-weight'];
      for (const [index, clone] of [svg, ...svg.querySelectorAll('*')].entries()) {
        if (index >= 500) break;
        const style = getComputedStyle(original[index]);
        for (const property of presentation) {
          const value = style.getPropertyValue(property);
          if (value && !value.includes('url(')) clone.style.setProperty(property, value);
        }
      }
      for (const resource of svg.querySelectorAll('script,foreignObject')) resource.remove();
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svg.setAttribute('width', String(rect.width));
      svg.setAttribute('height', String(rect.height));
      const data = new XMLSerializer().serializeToString(svg);
      if (data.length > 400_000) return;
      const image = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data));
      return rasterize(image, rect.width, rect.height);
    }
    if (node instanceof HTMLImageElement && node.complete && node.naturalWidth || node instanceof HTMLCanvasElement) {
      const original = await rasterize(node, node.naturalWidth || node.width, node.naturalHeight || node.height);
      if (original) return original;
    }
    if (source) {
      const blob = await fetchBlob(source, 2_500_000, /^image\/(?:png|jpeg|webp|gif|svg\+xml)$/u);
      if (!blob) return;
      // Image.decode() can stall on animated previews in a background tab.
      if (blob.type !== 'image/svg+xml') {
        const bitmap = await createImageBitmap(blob);
        try {
          return await rasterize(bitmap, bitmap.width, bitmap.height);
        } finally {
          bitmap.close();
        }
      }
      const objectUrl = URL.createObjectURL(blob);
      try {
        const image = await loadImage(objectUrl);
        return await rasterize(image, image.naturalWidth, image.naturalHeight);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  async function fetchBlob(source, limit, accepts, details) {
    const response = await fetch(source, {
      signal: deadline, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    const mimeType = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
    const declaredBytes = Number(response.headers.get('Content-Length'));
    if (details) {
      if (!response.ok) details.reason = 'mediaHttpError';
      else if (!accepts.test(mimeType)) details.reason = 'unsupportedMediaType';
      else if (declaredBytes > limit) details.reason = 'sourceTooLarge';
      if (declaredBytes > 0) details.sourceBytes = declaredBytes;
    }
    if (!response.ok || !response.body || !accepts.test(mimeType) || declaredBytes > limit) {
      await response.body?.cancel();
      return;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return new Blob(chunks, { type: mimeType });
        size += value.byteLength;
        if (size > limit) {
          if (details) details.reason = 'sourceTooLarge';
          return;
        }
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
  }

  async function audioPayload(source, details) {
    if (!source) return;
    const audio = await fetchBlob(source, 32_000_000,
      /^(?:audio\/(?:aac|flac|mp4|mpeg|ogg|wav|wave|webm|x-flac|x-m4a|x-wav|mp3)|application\/(?:octet-stream|ogg))$/u, details);
    if (!audio) return;
    let type = audio.type;
    if (type.startsWith('application/')) {
      const signature = new Uint8Array(await audio.slice(0, 12).arrayBuffer());
      const tag = new TextDecoder().decode(signature);
      if (tag.startsWith('RIFF') && tag.slice(8) === 'WAVE') type = 'audio/wav';
      else if (tag.startsWith('OggS')) type = 'audio/ogg';
      else if (tag.startsWith('fLaC')) type = 'audio/flac';
      else if (tag.startsWith('ID3') || signature[0] === 255 && (signature[1] & 224) === 224) type = 'audio/mpeg';
      else return;
    }
    const canonical = { 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/x-m4a': 'audio/mp4',
      'audio/x-flac': 'audio/flac', 'audio/mp3': 'audio/mpeg' };
    const normalized = audio.slice(0, audio.size, canonical[type] ?? type);
    if (normalized.size <= maxAudioBytes && audioOffset === 0) return { blob: normalized, role: 'soundtrack' };
    // Keep long recordings within the transport budget, while retaining speech.
    const context = new OfflineAudioContext(1, 1, 8000);
    try {
      const decoded = await decodeAudio(context, normalized);
      if (!decoded) { details.reason = 'mediaTimeout'; return; }
      return asWav(decoded, { rate: 8000, limit: 176, offset: audioOffset });
    } catch (error) {
      details.reason = 'decodeUnavailable';
      if (audioOffset === 0 && normalized.size <= maxTotalBytes) return { blob: normalized, role: 'soundtrack' };
    }
  }

  async function captionsFor(node) {
    const tracks = Array.from(node.querySelectorAll('track[kind=captions],track[kind=subtitles]'));
    for (const track of tracks) {
      const live = Array.from(track.track?.cues ?? []).map(cue => cue.text).join('\n');
      if (live) return normalize(live).slice(0, 4500);
      const source = trustedSource(track.getAttribute('src'));
      if (!source) continue;
      try {
        const blob = await fetchBlob(source, 50_000, /^text\/(?:vtt|plain)$/u);
        const text = await blob?.text();
        if (!text) continue;
        const captions = text.split(/\r?\n\s*\r?\n/u).flatMap(block => {
          const lines = block.split(/\r?\n/u);
          const timing = lines.findIndex(line => /^\s*[\d:.]+\s+-->\s+[\d:.]+/u.test(line));
          return timing < 0 ? [] : lines.slice(timing + 1);
        }).join(' ').replace(/<[^>]*>/gu, '');
        if (captions) return normalize(captions).slice(0, 4500);
      } catch { /* Captions may be blocked or unavailable for this source. */ }
    }
  }

  function waitForMedia(node, event, ready, action) {
    if (deadline.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      const success = () => finish(true);
      const failure = () => finish(false);
      const finish = result => {
        node.removeEventListener(event, success);
        node.removeEventListener('error', failure);
        deadline.removeEventListener('abort', failure);
        resolve(result);
      };
      node.addEventListener(event, success, { once: true });
      node.addEventListener('error', failure, { once: true });
      deadline.addEventListener('abort', failure, { once: true });
      action?.();
      if (ready()) finish(true);
    });
  }

  async function videoFrames(source) {
    if (!source) return [];
    const player = document.createElement('video');
    player.muted = true;
    player.preload = 'auto';
    player.crossOrigin = 'anonymous';
    try {
      if (!await waitForMedia(player, 'loadeddata', () => player.readyState >= 2, () => { player.src = source; })) return [];
      if (!Number.isFinite(player.duration) || !player.videoWidth || !player.videoHeight) return [];
      const times = player.duration < 1 ? [0] : [0.2, 0.55, 0.85].map(ratio => player.duration * ratio);
      const frames = [];
      for (const time of times) {
        if (time && !await waitForMedia(player, 'seeked', () => false, () => { player.currentTime = time; })) break;
        const seconds = Math.round(player.currentTime * 10) / 10;
        if (frames.at(-1)?.seconds === seconds) continue;
        const frame = await rasterize(player, player.videoWidth, player.videoHeight, 720);
        if (frame) frames.push({ blob: frame, role: 'frame', seconds });
      }
      return frames;
    } finally {
      player.removeAttribute('src');
      player.load();
    }
  }

  function asWav(buffer, { rate: targetRate = 16_000, limit = maxVideoSampleSeconds, offset = 0 } = {}) {
    const rate = buffer.sampleRate;
    const stride = Math.max(1, Math.ceil(rate / targetRate));
    const sampleRate = Math.round(rate / stride);
    const start = Math.floor(offset * rate);
    const length = Math.min(Math.floor((buffer.length - start) / stride), limit * sampleRate);
    if (length <= 0 || deadline.aborted) return;
    const data = new Uint8Array(44 + length * 2);
    const view = new DataView(data.buffer);
    data.set(new TextEncoder().encode('RIFF'), 0);
    view.setUint32(4, data.length - 8, true);
    data.set(new TextEncoder().encode('WAVEfmt '), 8);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    data.set(new TextEncoder().encode('data'), 36);
    view.setUint32(40, length * 2, true);
    const channels = Array.from({ length: Math.min(buffer.numberOfChannels, 2) }, (_, index) => buffer.getChannelData(index));
    for (let index = 0; index < length; index++) {
      const position = start + index * stride;
      const average = channels.length === 2 ? (channels[0][position] + channels[1][position]) / 2 : channels[0][position];
      view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, average)) * 32767, true);
    }
    return { blob: new Blob([data], { type: 'audio/wav' }), role: 'soundtrack', seconds: length / sampleRate,
      ...(offset && { startSeconds: offset }), ...(offset + length / sampleRate < buffer.duration - 0.1 && { preview: true }) };
  }

  async function videoSound(source) {
    if (!source) return;
    try {
      const video = await fetchBlob(source, 4_000_000, /^video\/(?:webm|mp4|ogg)$/u);
      if (!video || deadline.aborted) return;
      const audio = new OfflineAudioContext(1, 1, 16_000);
      const decoded = await decodeAudio(audio, video);
      if (decoded && !deadline.aborted) return asWav(decoded);
    } catch { /* Browser decoders do not expose an audio track for every video container. */ }
  }

  const selector = 'img,svg,canvas,audio,video,object[type^="image/"],[role=img],[style*="background"],' +
    '.PlayerOptionCheckable-additionalMaterial div:has(> .PlayerMediaGalleryPreview-previewBox),' +
    'label:has(input[type=radio],input[type=checkbox]) [class],:is([role=radio],[role=checkbox],[role=option]) [class]';
  function playerFor(node) {
    if (!node.matches('audio,video')) return undefined;
    for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (!visible(parent)) continue;
      const controls = parent.querySelectorAll('button,[role=button]');
      if (Array.from(controls).some(control => /^(?:play|pause|воспроизвести|пауза)$/iu.test(normalize(
        control.getAttribute('aria-label') || control.getAttribute('title') || control.innerText)) && visible(control))) return parent;
      if (parent.getBoundingClientRect().height > 500) break;
    }
  }
  const nodes = Array.from(root.querySelectorAll(selector)).flatMap(node => {
    if (node instanceof SVGSVGElement && snapshot?.entries?.some(entry =>
      entry.data.imagePoint && entry.element.contains(node))) return [];
    const player = visible(node) ? node : playerFor(node);
    if (!player || node.closest('header,nav,footer') && !dialog ||
        node.parentElement?.closest('svg,audio,video') || node.closest('button:not([role=option])') && !node.closest(choiceSelector)) return [];
    const rect = bounds(player);
    const kind = node instanceof HTMLAudioElement ? 'audio' : node instanceof HTMLVideoElement ? 'video' : 'image';
    const isVisual = node.matches('img,svg,canvas,object[type^="image/"]') || Boolean(backgroundSource(node));
    if (kind === 'image' && (!isVisual || rect.width < 28 || rect.height < 24)) return [];
    if (kind === 'image' && node.getAttribute('data-src') && !sourceFor(node)) return [];
    let label = normalize(node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title') ||
      node.querySelector(':scope > title')?.textContent);
    if (/^(?:blob:|data:)/iu.test(label)) label = '';
    else if (/^(?:https?:\/\/|\/)/iu.test(label)) label = label.split(/[?#]/)[0];
    label = label.slice(0, 200);
    return [{ node, source: trustedSource(sourceFor(node)), metadata: { kind, rect, ...mediaOption(node), ...(label && { label }),
      ...(kind !== 'image' && Number.isFinite(node.duration) && { durationSeconds: Math.round(node.duration * 10) / 10 }) } }];
  }).slice(0, 12);
  if (!includePayloads) return { media: nodes.map(({ metadata }) => metadata), payloads: [] };

  let audioCount = 0;
  const collected = await Promise.all(nodes.map(async ({ node, source, metadata }, index) => {
    try {
      if (metadata.kind === 'image') {
        const image = await cachedImage(node, source, metadata.rect);
        return { metadata, assets: image ? [{ blob: image, role: 'image' }] : [] };
      }
      if (metadata.kind === 'audio') {
        if (audioCount++ >= 2) return { metadata: { ...metadata, reason: 'payloadLimit' }, assets: [] };
        const details = {};
        try {
          const audio = await audioPayload(source, details);
          return { metadata: audio ? metadata : { ...metadata, ...details }, assets: audio ? [audio] : [] };
        } catch { return { metadata: { ...metadata, reason: deadline.aborted ? 'mediaTimeout' : 'mediaFetchFailed' }, assets: [] }; }
      }
      const [captions, frames, sound, poster] = await Promise.all([
        captionsFor(node), videoFrames(source), index < 3 ? videoSound(source) : undefined,
        trustedSource(node.poster) && imagePayload(node, trustedSource(node.poster), metadata.rect).catch(() => undefined),
      ]);
      if (captions) metadata.captions = captions;
      if (!frames.length && poster) frames.push({ blob: poster, role: 'poster' });
      if (sound) frames.push(sound);
      else metadata.audioUnavailable = true;
      return { metadata, assets: frames };
    } catch {
      return { metadata, assets: [] };
    }
  }));
  if (question(document.body) !== heading || snapshotId && globalThis.meshMcpSnapshot?.id !== snapshotId) return empty;

  const payloads = [];
  let total = 0;
  const media = [];
  for (const { metadata, assets } of collected) {
    const parts = [];
    for (const { blob, ...part } of assets) {
      if (total + blob.size > maxTotalBytes || payloads.length >= 16) continue;
      const base64 = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(blob);
      });
      if (!base64) continue;
      parts.push({ ...part, payloadIndex: payloads.length });
      payloads.push({ base64, mimeType: blob.type });
      total += blob.size;
    }
    media.push({ ...metadata, ...(parts.length ? { parts, payloadIndexes: parts.map(part => part.payloadIndex) } :
      { reason: metadata.captions ? 'captionsOnly' : assets.length ? 'payloadLimit' : metadata.reason ?? 'mediaUnavailable' }) });
  }
  return { media, payloads };
}
