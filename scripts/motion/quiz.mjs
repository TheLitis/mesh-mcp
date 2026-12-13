import { loadImage } from '@napi-rs/canvas';
import { PI, sin, cos, clamp, smooth, ease, mix, ink, white, blue, mint, ice, mark } from './art.mjs';

export const duration = 30;
const shots = {};
for (const name of [
  'start',
  'blank',
  'typing',
  'number',
  'options',
  'select',
  'radio',
  'wave',
  'rope',
  'saved',
  'confirm',
  'ten',
  'result',
]) {
  shots[name] = await loadImage('scripts/motion/shots/' + name + '.png');
}
const cuts = [0, 3.16, 5.62, 8.2, 10.88, 14.05, 17.1, 21.8, 23.24, 24.76, 27.22, 30];
const headers = [
  'Пример запроса',
  'Карточка теста',
  'Задание 1',
  'Задание 2',
  'Задание 5',
  'Задание 6',
  'Схема связей',
  'Сохранение',
  'Сдача',
  'Результат',
  '',
];

export function draw(a, t) {
  const { g, group, box, dot, path, text, shadow, check, plane, stage, logo, grad, star } = a;
  const n = cuts.findLastIndex((start) => t >= start);
  const local = t - cuts[n];
  const next = cuts[n + 1];
  const q = (x, y) => smooth(t, x, y);
  function photo(key, x, y, w, r = 18) {
    const pic = shots[key],
      h = (w * pic.height) / pic.width;
    g.save();
    box(x, y, w, h, r);
    g.clip();
    g.drawImage(pic, x, y, w, h);
    g.restore();
  }
  function focus(x, y, w, h, start) {
    group(0, 0, 1, 0, () => box(x, y, w, h, 17, null, blue, 5), q(start, start + 0.18));
  }
  function answer(v, start, x = 79, y = 485) {
    const k = ease(t, start, start + 0.38);
    group(
      x,
      y + 30 * (1 - k),
      1,
      0,
      () => {
        check(24, 0, 24);
        text(v, 68, 16, 46, mint);
      },
      k,
    );
  }
  function title(tag, first, second) {
    text(tag, 76, 238, 32, ice, false);
    text(first, 72, 322, 64);
    text(second, 72, 394, 64);
  }
  stage(t, duration);
  // Preserve the mountain silhouette, but keep labels readable against the aurora.
  box(0, 0, 1200, 675, 0, grad(0, 0, 0, 675, '#071c450f', '#071c459f', '#071c45bb', '#06193844'));
  // One persistent header and a single film progress line, independent of question numbers.
  const exit = q(26.9, 27.22);
  group(
    0,
    0,
    1,
    0,
    () => {
      logo(65, 49, 221);
      box(66, 614, 1068, 6, 3, '#e1f3ff47');
      box(66, 614, 1068 * clamp(t / 27), 6, 3, mint);
    },
    1 - exit,
  );
  const enter = n ? ease(local, 0, 0.39) : 1;
  const leave = n === 10 ? 0 : q(next - 0.23, next);
  group(0, 0, 1, 0, () => text(headers[n], 1134, 86, 33, ice, false, 'right'), enter * (1 - leave));
  const k = 1 + 0.016 * local;
  group(
    600 + (1 - enter) * 128 - 49 * leave,
    338,
    0.97 + 0.03 * enter - 0.025 * leave,
    0,
    () => {
      g.translate(-600, -338);
      if (n === 0) {
        text('Повторная попытка', 66, 204, 62);
        shadow(() => box(64, 245, 1072, 287, 38, '#f8fbff'));
        const messages = ['Открой тест из Дневника.', 'Внеси ответы из прошлой', 'попытки и отправь их.'];
        let chars = messages[0].length + Math.floor(ease(t, 0.06, 2.24) * 56);
        messages.forEach((v, i) => {
          const visible = v.slice(0, Math.max(0, chars));
          const w = text(visible, 117, 329 + i * 72, 51, i ? blue : ink);
          if (chars >= 0 && chars < v.length) box(121 + w, 287 + i * 72, 4, 50, 2, blue);
          chars -= v.length;
        });
        const send = q(2.64, 3.14);
        group(
          1026 + 189 * send,
          421 - 226 * send,
          1 - 0.16 * sin(PI * send),
          0,
          () => {
            dot(0, 0, 67, blue);
            plane(-4, -3, 0.39, -0.07);
          },
          1 - send,
        );
      }
      if (n === 1) {
        title('Дневник МЭШ', 'Открываем', 'тест');
        group(878, 356, k, 0, () => {
          shadow(() => box(-210, -198, 420, 396, 24, white));
          photo('start', -210, -198, 420, 24);
          focus(-202, 129, 404, 64, 4.83);
        });
      }
      if (n === 2) {
        title('Числовой ответ', 'Длина волны', 'в миллиметрах');
        group(890, 356, k, 0, () => {
          shadow(() => box(-216, -158, 432, 316, 28, white));
          text('Ответ в МЭШ', -166, -84, 36, ink);
          photo(t < 7.15 ? 'blank' : t < 7.32 ? 'typing' : 'number', -185, -50, 346, 5);
          focus(-152, -12, 174, 113, 7.27);
        });
        answer('309 мм', 7.31);
      }
      if (n === 3) {
        title('Выбор варианта', 'Отмечаем', 'нужную строку');
        group(868, 353, k, 0, () => {
          shadow(() => box(-201, -223, 402, 446, 26, white));
          photo(t < 9.78 ? 'options' : t < 9.94 ? 'select' : 'radio', -118, -212, 186, 5);
          focus(-109, 93, 193, 113, 9.86);
        });
        answer('Вариант 4', 9.92);
      }
      if (n === 4 || n === 5) {
        const rope = n === 5,
          time = rope ? 16.1 : 13.12;
        text(rope ? 'Волна на канате' : 'Волна на шнуре', 66, 201, 60);
        const width = rope ? 715 : 745,
          height = rope ? 296 : 236;
        shadow(() => box(64, 244, 764, 320, 26, white));
        group(446, 405, 1 + 0.012 * q(cuts[n], time), 0, () => {
          photo(rope ? 'rope' : 'wave', -width / 2, -height / 2, width);
        });
        const scan = clamp((t - cuts[n] - 0.38) / 1.07);
        const left = rope ? 117 : 113,
          base = rope ? 494 : 419;
        const right = rope ? 282 : 420;
        group(
          left,
          base,
          1,
          0,
          () => {
            dot(0, 0, 6, blue);
            box(0, -2.5, Math.max(1, (right - left) * scan), 5, 2.5, blue);
            dot((right - left) * scan, 0, 6, blue);
          },
          smooth(scan, 0, 0.25) * (1 - q(time - 0.22, time + 0.1)),
        );
        const y = rope ? 309 : 313;
        text('Скорость', 869, y, 33, ice, false);
        text(rope ? '3 м/с' : '24 м/с', 867, y + 60, 52);
        text('Частота', 869, y + 136, 33, ice, false);
        answer(rope ? '0,5 Гц' : '4 Гц', time, 869, y + 199);
      }
      if (n === 6) {
        text('Соединяем пары', 67, 188, 57);
        text('Задание 7 · реконструкция', 1131, 185, 31, ice, false, 'right');
        // Abbreviated, explicitly labelled redraw of four of the six saved links.
        const rows = [
          'Сжатие и разрежение',
          'Гребни и впадины',
          'В газах и жидкостях',
          'На поверхности воды',
        ];
        const colors = ['#8ebcff', mint];
        for (let i = 0; i < 2; i++) {
          const y = 292 + 195 * i;
          const c = colors[i];
          box(66, y - 48, 353, 96, 23, c);
          text(i ? 'Поперечные' : 'Продольные', 242, y + 13, 39, ink, true, 'center');
        }
        for (const [i, v] of rows.entries()) {
          const y = 260 + i * 88,
            id = i % 2,
            x = 292 + 195 * id,
            c = colors[id];
          const e = q(17.47 + 0.93 * i, 17.92 + 0.93 * i);
          const d = 'M419 ' + x + ' C554 ' + x + ' 493 ' + y + ' 620 ' + y;
          path(d, '#dbe9ff38', 6);
          if (e > 0) {
            g.setLineDash([350 * e, 450]);
            path(d, c, 7);
            g.setLineDash([]);
          }
          dot(419, x, 10, c);
          dot(620, y, 10, c);
          box(621, y - 36, 515, 73, 18, white);
          text(v, 645, y + 12, 34, ink);
          check(1096, y, 18, smooth(e, 0.68, 1));
        }
      }
      if (n === 7) {
        text('Все 10 ответов сохранены', 600, 203, 58, white, true, 'center');
        group(600, 411, k, 0, () => {
          shadow(() => box(-327, -153, 654, 306, 25, white));
          photo('saved', -327, -153, 654, 22);
          focus(-9, 83, 205, 64, 22.53);
        });
      }
      if (n === 8) {
        title('Подтверждение', 'Завершаем', 'попытку');
        group(856, 355, k, 0, () => {
          shadow(() => box(-265, -180, 530, 360, 24, white));
          photo('confirm', -265, -180, 530, 22);
          focus(-254, 87, 247, 83, 23.9);
        });
      }
      if (n === 9) {
        text('Тест завершён', 70, 236, 38, ice, false);
        text('10 из 10', 63, 369, 116, white, true, 'left', -0.055);
        text('в этой попытке', 73, 446, 45, mint);
        group(0, 15 * (1 - q(25.2, 25.62)), 1, 0, () => photo('ten', 72, 493, 482, 14), q(25.2, 25.62));
        const bounce = sin(PI * q(24.82, 25.47));
        group(871, 357, 1 + 0.07 * bounce, 0, () => {
          shadow(() => box(-246, -177, 492, 354, 40, white));
          photo('result', -246, -177, 492, 40);
          star(-248, -146, 27 + 5 * sin(t * 4));
          star(240, 175, 34 + 9 * cos(t * 5), mint);
          star(229, -189, 17);
        });
      }
      if (n === 10) signature(a, t);
    },
    n === 10 ? enter : (0.74 + 0.26 * enter) * (1 - 0.32 * leave),
  );
}

// Fold the two paper wings over their shared spine, then lock into the mark.
function signature(a, t) {
  const { g, group, box, path, text, grad } = a;
  const u = smooth(t, 27.24, 28.38);
  const reveal = ease(t, 28.11, 28.81);
  group(600 - 238 * reveal, 320 - 37 * reveal, mix(2.14, 1.27, u), -0.28 * (1 - u), () => {
    g.translate(-50, -50);
    group(0, 0, 1, 0, () => box(1, 1, 98, 98, 26, grad(0, 0, 60, 100, '#418dff', '#2152ea', '#1837a7')), u);
    const fold = (points, c) => {
      const p = points.map(([x, y, u1, v]) => [mix(x, u1, u), mix(y, v, u)].join(' '));
      path('M' + p.join('L') + 'Z', c);
    };
    fold(
      [
        [5, 8, 17, 26],
        [46, 38, 39, 44],
        [45, 84, 31, 74],
        [5, 84, 13, 81],
      ],
      '#90beff',
    );
    fold(
      [
        [42, 36, 45, 67],
        [94, 8, 87, 14],
        [46, 84, 59, 82],
      ],
      '#0b278c',
    );
    fold(
      [
        [5, 8, 17, 26],
        [46, 8, 50, 41],
        [94, 8, 87, 14],
        [46, 84, 45, 67],
      ],
      white,
    );
    fold(
      [
        [94, 8, 87, 14],
        [94, 84, 77, 74],
        [46, 84, 59, 82],
        [46, 59, 62, 53],
        [46, 35, 45, 67],
      ],
      grad(70, 21, 74, 78, '#cefff8', '#43edc8'),
    );
    group(0, 0, 1, 0, () => g.drawImage(mark, 0, 0, 200, 200, 0, 0, 100, 100), smooth(u, 0.9, 1));
  });
  group(
    0,
    0,
    1,
    0,
    () => {
      const w = 482.6 * reveal;
      if (w > 0)
        g.drawImage(mark, 200, 0, 760 * reveal, 200, 663.5 - 238 * reveal, 256.5 - 37 * reveal, w, 127);
      text('Дневник и тесты в чате', 600, 432, 49, white, false, 'center');
    },
    reveal,
  );
}
