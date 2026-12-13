/**
 * Source for the symbol, hand-lettered name and documentation artwork.
 * Run with Node.js, Playwright Chromium and Segoe UI on Windows.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const file = path => new URL('../' + path, import.meta.url);
const svg = (width, height, contents) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${contents}\n</svg>\n`;

// Lay down the shadow first. The two folded faces meet over it without a transparent seam.
const symbol = `  <defs>
    <linearGradient id="ocean" x2=".65" y2="1">
      <stop stop-color="#418dff"/>
      <stop offset=".54" stop-color="#2152ea"/>
      <stop offset="1" stop-color="#1837a7"/>
    </linearGradient>
    <linearGradient id="fold" x2=".86" y2="1">
      <stop stop-color="#cefff8"/>
      <stop offset="1" stop-color="#43edc8"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="98" height="98" rx="26" fill="url(#ocean)" stroke="#74a3ff" stroke-width="1.5"/>
  <path fill="#90beff" d="M17 26 39 44 31 74 13 81Z"/>
  <path fill="#0b278c" d="M45 67 87 14 59 82Z"/>
  <path fill="#fff" d="M17 26 50 41 87 14 45 67Z"/>
  <path fill="url(#fold)" d="M87 14 77 74 59 82 62 53 45 67Z"/>`;

const logo = svg(100, 100, symbol);
const wordmark = svg(480, 100, `${symbol}
  <g fill="#ffffff">
    <path d="M124 73V25h12l15 25 15-25h12v48h-10V42l-14 23h-6l-14-23v31z"/>
    <path d="M186 39q6-15 23-15c14 0 25 10 25 25s-11 25-25 25q-17 0-23-15l10-3q4 8 13 8 11 0 14-11h-20v-9h20q-3-10-14-10-9 0-13 8z"/>
    <path d="M242 25h10v38h14V25h10v38h14V25h10v48h-58Z"/>
  </g>
  <g fill="#70efd1" fill-rule="evenodd">
    <path d="M324 73V37h10v4q4-5 11-5 8 0 11 6 5-6 13-6 13 0 13 15v22h-10V53q0-8-7-8t-7 10v18h-10V53q0-8-6-8-8 0-8 10v18z"/>
    <path d="M427 48l-9 3q-3-6-9-6-9 0-9 10t9 10q6 0 9-6l9 3q-5 12-18 12c-11 0-19-8-19-19s8-19 19-19q13 0 18 12z"/>
    <path d="M434 86V37h10v4q4-5 12-5c10 0 18 8 18 19s-8 19-18 19q-8 0-12-5v17zm10-31a9.5 10 0 1 0 19 0 9.5 10 0 1 0-19 0Z"/>
  </g>`);
const onLight = wordmark.replace('#ffffff', '#101f40').replace('#70efd1', '#2457e2');

// The toolbar glyph uses integer vertices, wider legs and no fine outline.
const toolbar = svg(16, 16, `  <defs>
    <linearGradient id="blue" x2=".6" y2="1">
      <stop stop-color="#418dff"/>
      <stop offset="1" stop-color="#153cc3"/>
    </linearGradient>
  </defs>
  <rect width="16" height="16" rx="4" fill="url(#blue)"/>
  <path fill="#a5ceff" d="M2 4 5 6V12L2 13Z"/>
  <path fill="#fff" d="M2 4 8 6 14 2 7 11Z"/>
  <path fill="#7cffdf" d="M14 2 13 12 10 13V8L7 11Z"/>`);

const data = (type, content) => 'data:image/' + type + ';base64,' + Buffer.from(content).toString('base64');
const vector = content => data('svg+xml', content);

async function render(browser, path, width, height, content, scale = 2) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(`<!doctype html><meta charset="utf-8">
    <style>
      * { box-sizing: border-box }
      body { margin: 0; color: white; font: 16px "Segoe UI", sans-serif }
      img, svg { display: block }
    </style>
    ${content}`);
  await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
  const png = await page.screenshot({ omitBackground: true });
  await writeFile(file(path + '.png'), png);
  await page.close();
}

async function generateIcons(browser) {
  await writeFile(file('docs/media/logo.svg'), logo);
  await writeFile(file('docs/media/wordmark.svg'), wordmark);
  for (const size of [16, 32, 48, 128]) {
    const source = size <= 32 ? toolbar : logo;
    await render(browser, 'extension/icons/icon' + size, size, size, `<img width="${size}" src="${vector(source)}">`, 1);
  }
  for (const [path, source] of [['extension/icons/brand', wordmark], ['store/brand', onLight]]) {
    await render(browser, path, 480, 100, `<img src="${vector(source)}">`);
  }
}

async function renderBanners(browser) {
  const sky = data('png', await readFile(file('extension/sky.png')));
  const closeup = `
    <style>
      main {
        width: 100vw; height: 100vh; position: relative; overflow: hidden;
        border-radius: 22px; background: #0b1c42;
      }
      .sky {
        position: absolute; inset: 0;
        background: linear-gradient(90deg, #081838 0%, #091c41 34%, #0d2248dc 43%, transparent 65%),
          url("${sky}") right center / auto 100% no-repeat;
      }
      article { position: relative; padding: 33px 40px }
      h1 { font-size: 46px; line-height: 1.04; font-weight: 700; letter-spacing: -1.9px; margin: 24px 0 21px }
      em { color: #70efd1; font-style: normal }
      p { margin: 0; font-size: 19px; color: #d0def5; letter-spacing: -.25px }
      span {
        position: absolute; bottom: 31px; right: 109px;
        display: flex; align-items: center; gap: 12px;
        color: #0b1c42; font-size: 18px; font-weight: 600; letter-spacing: -.25px;
        background: linear-gradient(115deg, white, #d9eaff);
        border: 1px solid #fff; padding: 12px 19px; border-radius: 17px 17px 2px 17px;
        box-shadow: 0 4px 8px #08205426, 0 14px 36px #071a4966;
      }
      @media (max-width: 430px) {
        main { border-radius: 18px }
        .sky {
          background: linear-gradient(90deg, #081838, #091c41 21%, #091c41af 52%, transparent 73%),
            url("${sky}") 79px center / auto 100% no-repeat;
        }
        article { padding: 21px }
        img { width: 134px }
        h1 { font-size: 30px; letter-spacing: -1.25px; line-height: 1.09; margin: 23px 0 21px }
        p { font-size: 15px }
        span { display: none }
      }
    </style>
    <main>
      <div class="sky"></div>
      <article>
        <img src="${vector(wordmark)}" width="182">
        <h1>Все задания<br><em>в одном чате</em></h1>
        <p>Codex &nbsp;·&nbsp; Claude Code</p>
      </article>
      <span>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2558dc"
          stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="4"/>
          <path d="M8 3v4m8-4v4M3 10h18m-13 5 2.5 2.5L16 13"/>
        </svg>
        Что задали на завтра?
      </span>
    </main>`;
  await render(browser, 'docs/media/banner', 850, 295, closeup);
  await render(browser, 'docs/media/banner-mobile', 390, 209, closeup);
  await render(browser, 'docs/media/download', 299, 50, `
    <style>
      div {
        height: 100vh; display: flex; align-items: center; justify-content: center; gap: 11px;
        font-size: 17px; font-weight: 600; letter-spacing: -.2px; border-radius: 13px;
        background: linear-gradient(#3266ff, #214cd3); border: 1px solid #214dd4;
        box-shadow: inset 0 1px 0 #ffffff38;
      }
    </style>
    <div>
      <svg width="21" height="21" fill="none" stroke="white" viewBox="0 0 24 24"
        stroke-linecap="round" stroke-linejoin="round" stroke-width="2">
        <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M12 3v12m-5-5 5 5 5-5"/>
      </svg>
      Скачать для Windows x64
    </div>`);
}

async function renderDataFlow(browser) {
  const arrow = (x, y, length, angle = 0, optional = false) => `
    <g transform="translate(${x} ${y}) rotate(${angle})" stroke="${optional ? '#b1cfff' : '#70efd1'}">
      <path d="M0 0h${length}" ${optional ? 'stroke-dasharray="5 7"' : ''}/>
      <path d="M6 -5 0 0 6 5 M${length - 6} -5l6 5-6 5"/>
    </g>`;
  const icon = (x, y, lines) => `
    <g transform="translate(${x - 26} ${y - 26})">
      <rect width="52" height="52" fill="url(#tile)" rx="15" stroke="#5480ba" stroke-width=".8"/>
      <g transform="translate(11 11) scale(1.25)" stroke="#d8eaff" stroke-width="1.75">${lines}</g>
    </g>`;
  const diagram = svg(640, 380, `
    <defs>
      <linearGradient id="bg" x2="1" y2=".6">
        <stop stop-color="#081936"/><stop offset="1" stop-color="#14346e"/>
      </linearGradient>
      <linearGradient id="tile" x2=".4" y2="1">
        <stop stop-color="#335eab"/><stop offset="1" stop-color="#193974"/>
      </linearGradient>
      <radialGradient id="glow">
        <stop stop-color="#3e9bed" stop-opacity=".25"/><stop offset="1" stop-color="#3159b8" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="boundary" x2=".95" y2=".4">
        <stop stop-color="#4c7abb"/><stop offset="1" stop-color="#5abac1"/>
      </linearGradient>
    </defs>
    <rect width="640" height="380" rx="24" fill="url(#bg)"/>
    <rect x="19" y="157" width="602" height="204" rx="20" fill="#152e5b" stroke="url(#boundary)" stroke-width="1.6"/>
    <ellipse cx="320" cy="218" rx="185" ry="130" fill="url(#glow)"/>
    <g fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      ${icon(120,42, '<path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1ZM12 6v14"/>')}
      ${icon(520,42, '<path d="M6 19a4.5 4.5 0 0 1-.5-9 6.5 6.5 0 0 1 13-.5A4.9 4.9 0 0 1 18 19Z"/>')}
      ${icon(120,218, '<rect x="2" y="3" width="20" height="18" rx="4"/><path d="M2 9h20M6 6h.1M9 6h.1M8 13h8m-8 4h4"/>')}
      ${icon(520,218, '<rect x="2" y="3" width="20" height="18" rx="4"/><path d="m6 8 4 4-4 4m7 0h4"/>')}
      ${arrow(120,133,47,90)}
      ${arrow(520,133,47,90,true)}
      ${arrow(161,218,117)}
      ${arrow(362,218,117)}
    </g>
    <image x="293" y="191" width="54" height="54" href="${vector(logo)}"/>
    <g text-anchor="middle" fill="white" font-size="21" font-weight="600" letter-spacing="-.45px">
      <text x="120" y="94">МЭШ</text>
      <text x="520" y="94">Сервис модели</text>
      <text x="120" y="277">Расширение<tspan x="120" dy="25">Chrome</tspan></text>
      <text x="320" y="277">Локальный<tspan x="320" dy="25">сервер</tspan></text>
      <text x="520" y="277">Codex или<tspan x="520" dy="25">Claude Code</tspan></text>
      <text x="320" y="341" font-size="20" fill="#70efd1">На вашем компьютере</text>
      <text x="520" y="119" font-size="17" fill="#c6d9fc" font-weight="400">По настройкам клиента</text>
      <text x="120" y="119" font-size="17" fill="#c6d9fc" font-weight="400">Через ваш профиль</text>
    </g>`);
  await render(browser, 'docs/media/flow', 640, 380, diagram);
}

const browser = await chromium.launch({ channel: 'chromium' });
try {
  await generateIcons(browser);
  await renderBanners(browser);
  await renderDataFlow(browser);
} finally {
  await browser.close();
}
