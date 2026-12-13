import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadImage } from '@napi-rs/canvas';
import { studio } from './art.mjs';
import { diary, tabs, duration } from './loops.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const out = 'output/motion12/';
mkdirSync(out, { recursive: true });
const options = process.argv.slice(2);
const names = options.filter((w) => !w.startsWith('--'));
const arg = (key, defaultValue) =>
  options.find((x) => x.startsWith('--' + key + '='))?.split('=')[1] ?? defaultValue;
async function render(name, type) {
  const scene =
    name === 'homework' ? await import('./quiz.mjs') : { duration, draw: { diary, tabs }[name] };
  if (!scene.draw) throw new Error('Unknown scene ' + name);
  const movie = type === 'mp4',
    web = type === 'webp';
  const w = movie ? 1920 : web ? Number(arg('width', 960)) : type === 'preview' ? 640 : 1200;
  const a = studio(w);
  a.icon = await loadImage('extension/icons/icon128.png');
  const dst = out + name;
  if (!web && !movie) {
    const times = type === 'preview' ? arg('frames', '0,2.96,4.1,7,9.3').split(',').map(Number) : [7];
    for (const t of times) {
      scene.draw(a, t);
      writeFileSync(dst + (type === 'preview' ? '-' + t : '') + '.png', a.canvas.toBuffer('image/png'));
    }
    return;
  }
  const fps = web ? Number(arg('fps', 30)) : 60;
  const args = [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    w + 'x' + a.canvas.height,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
  ];
  if (movie) {
    const { score } = await import('./sound.mjs');
    const sound = score(name, scene.duration);
    writeFileSync(dst + '.pcm', sound);
    args.push(
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      dst + '.pcm',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-threads',
      '6',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '16',
      '-maxrate',
      name === 'homework' ? '2100k' : '5700k',
      '-bufsize',
      '3600k',
      '-movflags',
      '+faststart',
      dst + '.mp4',
    );
  } else {
    args.push(
      '-c:v',
      'libwebp_anim',
      '-quality',
      arg('quality', '76'),
      '-compression_level',
      '4',
      '-loop',
      '0',
      dst + '.webp',
    );
  }
  const enc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = once(enc, 'exit');
  for (let i = 0; i < fps * scene.duration; i++) {
    scene.draw(a, i / fps);
    if (!enc.stdin.write(Buffer.from(a.canvas.data()))) await once(enc.stdin, 'drain');
  }
  enc.stdin.end();
  if ((await done)[0]) throw new Error('ffmpeg failed');
  console.log(name, type, 'rendered');
}
for (const name of names.length ? names : ['diary', 'tabs', 'homework']) {
  const formats = options.includes('--preview')
    ? ['preview']
    : options.includes('--web')
      ? ['png', 'webp']
      : options.includes('--mp4') || name === 'homework'
        ? ['mp4']
        : ['png', 'webp', 'mp4'];
  for (const type of formats) await render(name, type);
}
