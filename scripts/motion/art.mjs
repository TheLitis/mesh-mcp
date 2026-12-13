import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage, Path2D, GlobalFonts } from '@napi-rs/canvas';

export const ink = '#0a1e45',
  blue = '#2454e8',
  mint = '#70efd1',
  ice = '#c9e2ff',
  white = '#ffffff';
export const { PI, sin, cos } = Math;
export const clamp = (x) => Math.min(1, Math.max(0, x));
export const mix = (x, y, k) => x + (y - x) * k;
export const smooth = (t, a, b) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const ease = (t, a, b) => 1 - (1 - clamp((t - a) / (b - a))) ** 3;
export const interval = (t, a, b, d = 0.32) => smooth(t, a, a + d) - smooth(t, b - d, b);
export const mark = await loadImage(
  fileURLToPath(new URL('../../extension/icons/brand.png', import.meta.url)),
);
export const horizon = await loadImage(fileURLToPath(new URL('../windows/horizon.png', import.meta.url)));
if (!GlobalFonts.has('Rubik')) throw new Error('Install Rubik Regular and Bold before rendering.');

export function studio(width) {
  const canvas = createCanvas(width, (width * 9) / 16);
  const g = canvas.getContext('2d');
  const scale = width / 1200;
  g.scale(scale, scale);
  g.lineJoin = g.lineCap = 'round';
  g.imageSmoothingQuality = 'high';
  function group(x, y, z, angle, fn, opacity = 1) {
    if (opacity <= 0 || z <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale(z, z);
    g.rotate(angle);
    g.globalAlpha *= clamp(opacity);
    fn();
    g.restore();
  }
  function grad(x, y, u, v, ...colors) {
    const p = g.createLinearGradient(x, y, u, v);
    colors.forEach((c, i) => p.addColorStop(i / (colors.length - 1), c));
    return p;
  }
  function box(x, y, w, h, r, c, s, l = 2) {
    g.beginPath();
    g.roundRect(x, y, w, h, Math.min(w / 2, h / 2, r));
    if (c) {
      g.fillStyle = c;
      g.fill();
    }
    if (s) {
      g.lineWidth = l;
      g.strokeStyle = s;
      g.stroke();
    }
  }
  function dot(x, y, r, c) {
    g.beginPath();
    g.arc(x, y, r, 0, PI * 2);
    g.fillStyle = c;
    g.fill();
  }
  function path(d, c, w = 0) {
    const p = new Path2D(d);
    if (w) {
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke(p);
    } else {
      g.fillStyle = c;
      g.fill(p);
    }
  }
  function text(v, x, y, z, c = white, b = true, align = 'left', sp = -0.028) {
    g.font = (b ? 'bold ' : '') + z + 'px Rubik';
    g.textAlign = align;
    g.letterSpacing = z * sp + 'px';
    g.fillStyle = c;
    g.fillText(v, x, y);
    return g.measureText(v).width;
  }
  function shadow(fn, blur = 25, color = '#03194338', dy = 12) {
    g.save();
    g.shadowBlur = blur * scale;
    g.shadowOffsetY = dy * scale;
    g.shadowColor = color;
    fn();
    g.restore();
  }
  function check(x, y, r, k = 1, c = mint) {
    if (k <= 0) return;
    group(x, y, k, 0, () => {
      dot(0, 0, r, c);
      const w = r * 0.48;
      g.beginPath();
      g.moveTo(-w, 0);
      g.lineTo(-0.25 * w, 0.7 * w);
      g.lineTo(w, -0.75 * w);
      g.strokeStyle = ink;
      g.lineWidth = r * 0.21;
      g.stroke();
    });
  }
  // The wings unfold around the central crease. The lower face catches the sky.
  function plane(x, y, z, angle = 0, fold = 1) {
    group(x, y, z, angle, () => {
      g.scale(1, 0.11 + 0.89 * fold);
      path('M-100 -15L107 -69L-40 20Z', grad(-65, -25, -29, 26, white, '#8bcaff'));
      path('M-40 20L107 -69L-28 74Z', grad(-37, 5, -12, 57, '#3b83fb', '#0a2897'));
      path('M-28 74L-4 32L107 -69Z', '#122f84');
      path('M-13 25L107 -69L23 92Z', grad(15, 7, 70, 55, white, '#51eed8'));
    });
  }
  function star(x, y, r, c = white) {
    group(x, y, r / 16, 0, () => path('M0 -16Q2 -2 16 0Q2 2 0 16Q-2 2 -16 0Q-2 -2 0 -16', c));
  }
  // Composite static artwork once. This keeps the floating layers cheap to redraw.
  const plate = createCanvas(canvas.width, canvas.height),
    ctx = plate.getContext('2d');
  ctx.scale(scale, scale);
  ctx.drawImage(horizon, -44, 0, 1288, 676);
  ctx.fillStyle = grad(0, 0, 0, 675, '#071940eb', '#0e2967bd', '#14357333', '#071940aa');
  ctx.fillRect(0, 0, 1200, 675);
  function stage(t, duration) {
    g.drawImage(plate, 0, 0, 1200, 675);
    const a = (2 * PI * t) / duration;
    for (const [x, y, r] of [
      [74, 530, 7],
      [366, 89, 6],
      [1104, 175, 10],
      [1050, 583, 9],
      [606, 55, 4],
      [33, 214, 5],
    ]) {
      star(x, y, r * (0.74 + 0.26 * sin(a * 2 + x)), '#d0fff8');
    }
  }
  function logo(x = 57, y = 42, w = 206) {
    g.drawImage(mark, x, y, w, w / 4.8);
  }
  return { canvas, g, group, grad, box, dot, path, text, shadow, check, plane, star, stage, logo };
}
