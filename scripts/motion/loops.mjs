import {
  PI,
  sin,
  ease,
  clamp,
  smooth,
  mix,
  interval,
  ink,
  white,
  blue,
  mint,
  ice,
  horizon,
} from './art.mjs';

export const duration = 10;
const subjects = [
  ['Алгебра', 'Выполнить задание', '#e2edff', '#2859e7'],
  ['Физика', 'Выполнить задание', '#ccf7f0', '#047c76'],
  ['История', 'Пересказать § 5', '#ffeccf', '#ac5e0d'],
];

export function diary(a, t) {
  const { g, group, box, dot, path, text, shadow, check, plane, stage, logo, grad } = a;
  const phase = (2 * PI * t) / duration;
  const show = interval(t, 0.92, 9.28, 0.6);
  const flip = interval(t, 0.93, 9.54, 0.58);
  stage(t, duration);
  logo();
  text('Дневник', 1145, 78, 33, ice, false, 'right');
  group(55, 196, 1, 0, () => {
    text('Что задали', 0, 0, 65);
    text('на завтра?', 0, 70, 65, mint);
  });
  group(245, 450 + 4 * sin(phase), 1, -0.068 + 0.047 * show, () => {
    shadow(() => box(-136, -101, 272, 228, 27, '#86a9f3'));
    for (let i = 3; i >= 0; i--) box(-136, -117 + i * 6, 272, 230, 25, i ? '#c6defc' : white, '#8eb5fc', 1);
    box(-136, -117, 272, 68, 24, blue);
    box(-136, -85, 272, 36, 0, blue);
    text('Декабрь', 0, -70, 38, white, true, 'center');
    for (let i of [-93, 93]) {
      dot(i, -98, 11, ink);
      box(i - 7, -138, 14, 47, 7, grad(i - 7, 0, i + 7, 0, '#83a3cc', white, '#a4c6ff'));
    }
    text('14', 0, 56, 123, ink, true, 'center', -0.06);
    text('Понедельник', 0, 94, 29, blue, false, 'center');
    if (flip < 1) {
      g.save();
      g.translate(0, -49);
      g.scale(1, Math.max(0.001, 1 - flip));
      box(-135, 0, 270, 161, 22, grad(0, 0, 0, 161, white, flip > 0.1 ? '#badbff' : '#f4f8ff'));
      box(-135, 0, 270, 30, 0, white);
      text('13', 0, 105, 123, ink, true, 'center', -0.06);
      text('Воскресенье', 0, 143, 29, blue, false, 'center');
      g.restore();
    }
  });
  // Each repeat travels behind its original before the remaining cards expand.
  const cards = [0, 1, 0, 2, 2];
  const delivery = smooth(t, 0.45, 2) - smooth(t, 8.52, 9.95);
  group(
    799,
    358,
    1,
    -0.06,
    () => {
      g.setLineDash([9, 15]);
      path('M-300 124 Q-490 -8 -106 -55 T285 -198', '#b5ddff99', 3);
      g.setLineDash([]);
      shadow(() => plane(20, -8 + sin(phase) * 17, 1.88 - 0.3 * delivery, -0.07, 1), 30, '#09184f60', 16);
    },
    1 - show,
  );
  group(
    477,
    162,
    1,
    0,
    () => {
      const k = smooth(t, 3.89, 4.29);
      group(0, -18 * k, 1, 0, () => text('5 записей', 0, 0, 47), 1 - clamp(k * 2));
      group(
        0,
        22 * (1 - k),
        1,
        0,
        () => {
          text('3 предмета', 0, 0, 47);
          check(316, -16, 20, ease(t, 5.55, 5.9));
        },
        clamp(2 * k - 1),
      );
    },
    show,
  );
  function card(i) {
    const id = cards[i],
      duplicate = i === 2 || i === 4,
      [name, task, tint, color] = subjects[id];
    const enter = interval(t, 1.31 + i * 0.155, 9.16 - i * 0.07, 0.45);
    const compress = smooth(t, 3.1 + (i === 4 ? 0.31 : 0), 3.83 + (i === 4 ? 0.31 : 0));
    const end = smooth(t, 3.96, 4.63);
    const dy = duplicate ? mix(229 + 86 * i, id === 0 ? 229 : 487, compress) : 229 + 86 * i;
    const h = mix(76, 127, end),
      cy = mix(dy, 270 + 143 * id, end);
    const fade = duplicate ? 1 - smooth(compress, 0.58, 0.96) : 1;
    group(
      799 + 168 * (1 - enter) + (duplicate ? 38 * sin(compress * PI) : 0),
      cy,
      1 - 0.08 * (1 - enter),
      0.048 * (1 - enter),
      () => {
        shadow(() => box(-321, -h / 2, 642, h, 20, white), 13, '#0c225d22', 6);
        const edge = 19 + 13 * end;
        path(
          'M' + (321 - edge) + ' ' + -h / 2 + 'h' + (edge - 20) + 'q20 0 20 20v' + (edge - 20) + 'Z',
          '#799bda',
        );
        path(
          'M' + (321 - edge) + ' ' + -h / 2 + 'v' + (edge - 8) + 'q0 8 8 8h' + (edge - 8) + 'Z',
          '#d4e6ff',
        );
        group(-265, 0, 0.81 + 0.32 * end, 0, () => {
          box(-33, -33, 66, 66, 17, tint);
          if (id === 0) text('x²', 0, 13, 39, color, true, 'center');
          if (id === 1) path('M-24 0Q-12 -40 0 0T24 0', color, 5);
          if (id === 2) path('M-19 -9L0 -20L19 -9ZM-14 -1V12M0 -1V12M14 -1V12M-20 19H20', color, 4);
        });
        text(name, -206, 13 - 25 * end, 37, ink);
        const reveal = ease(t, 4.27 + 0.42 * id, 4.86 + 0.42 * id);
        group(-206 + 28 * (1 - reveal), 37, 1, 0, () => text(task, 0, 0, 34, '#36517d', false), reveal);
        if (duplicate) text('повтор', 255, 10, 29, '#536993', false, 'right');
      },
      enter * fade,
    );
  }
  for (const i of [4, 2, 0, 1, 3]) card(i);
  group(
    0,
    0,
    1,
    0,
    () => {
      const lift = smooth(t, 5.54, 6.86);
      plane(
        424 + 5 * sin(phase * 2) + lift * 25,
        328 + 7 * sin(phase * 2) - 132 * lift,
        0.385 - 0.15 * lift,
        -0.44 - 0.86 * lift,
      );
    },
    smooth(t, 1.54, 1.93) - smooth(t, 5.89, 6.38),
  );
}

export function tabs(a, t) {
  const { g, group, box, dot, path, text, shadow, check, stage, logo, grad } = a;
  const phase = (2 * PI * t) / duration;
  const open = interval(t, 1.26, 9.24, 0.62),
    done = smooth(t, 5.68, 6.13);
  stage(t, duration);
  logo(53, 50, 207);
  text('МЭШ работает в фоне', 1145, 97, 54, white, true, 'right');
  shadow(() => box(64, 148, 1072, 462, 33, '#d9e7ff'), 34, '#00104055', 18);
  box(87, 169, 481, 78, 22, white);
  box(64, 234, 1072, 376, 33, white);
  box(64, 234, 1072, 55, 0, white);
  for (let i = 0; i < 4; i++) {
    const h = 7 + 13 * (1 + sin(phase * 9 + i * 1.35));
    box(128 + i * 10, 204 - h / 2, 6, h, 3, blue);
  }
  text('Моя музыка', 185, 215, 34, ink);
  text('МЭШ', 699, 215, 34, '#314876');
  g.drawImage(a.icon, 631, 176, 48, 48);
  group(
    1012,
    200,
    1,
    0,
    () => {
      if (done < 1) {
        g.beginPath();
        g.arc(0, 0, 16, phase * 4, phase * 4 + 4.4);
        g.strokeStyle = blue;
        g.lineWidth = 5;
        g.stroke();
      }
      check(0, 0, 21, done);
    },
    open,
  );
  path('M1067 203h24m-12 -12v24', '#4a6895', 4);
  // One uninterrupted playhead, including during the activity preview.

  group(600 - 246 * open, 399, 1, 0, () => {
    group(64, 0, 1, phase * 2, () => {
      dot(0, 0, 122, ink);
      for (let r = 47; r <= 120; r += 6) {
        g.beginPath();
        g.arc(0, 0, r, 0, 2 * PI);
        g.strokeStyle = '#395281';
        g.lineWidth = 1.8;
        g.stroke();
      }
      path('M0 0L45 -112Q83 -98 103 -63Z', '#77bbff60');
      path('M0 0L-45 112Q-83 98 -103 63Z', '#77bbff4d');
      dot(0, 0, 47, mint);
      dot(0, 0, 11, ink);
      dot(16, -26, 5, white);
    });
    shadow(() => box(-209, -122, 244, 244, 18, ink), 18, '#0c1c4977', 9);
    g.save();
    box(-209, -122, 244, 244, 18);
    g.clip();
    g.drawImage(horizon, -337, -122, 470, 246);
    g.restore();
    a.plane(-83, -23 + 4 * sin(phase * 2), 0.62);
    group(-87, 90, 1, 0, () =>
      shadow(() => text('В полёте', 0, 0, 30, white, true, 'center'), 9, '#061336', 2),
    );
    for (let side of [-1, 1])
      for (let i = 0; i < 13; i++) {
        const h = 6 + (0.58 + 0.42 * sin(i * 0.88 + phase * 6)) * sin((i / 13) * PI) * 82;
        group(
          0,
          0,
          1,
          0,
          () => box(295 * side + side * i * 13, -h / 2, 7, h, 4, '#4879e8'),
          1 - smooth(open, 0, 0.24),
        );
      }
  });

  box(134, 563, 928, 9, 5, '#cee0fa');
  const progress = smooth(t, 0, 9.6);
  group(
    0,
    0,
    1,
    0,
    () => {
      box(134, 563, 928 * progress, 9, 4, blue);
      dot(134 + 928 * progress, 567, 11, blue);
    },
    interval(t, 0, 10, 0.39),
  );
  // The status surface stays attached to the background tab, inside one browser.
  group(
    838,
    261 + 18 * (open - 1),
    open * 0.09 + 0.91,
    0,
    () => {
      shadow(
        () => box(-236, 0, 472, 273, 24, grad(-210, 0, 200, 270, '#112d65', '#091f49')),
        18,
        '#142d5c44',
        10,
      );
      path('M-134 2l20 -19 20 19Z', '#132e64');
      for (const [i, title] of ['Расписание', 'Задания'].entries()) {
        const y = 60 + 70 * i;
        const k = smooth(t, 3.14 + 2.04 * i, 3.48 + 2.04 * i);
        dot(-179, y, 18, '#36517d');
        dot(-179, y, 13, '#142e60');
        check(-179, y, 21, k);
        text(title, -133, y + 12, 36, white);
      }
      box(-192, 182, 384, 3, 1, '#305089');
      group(0, 237, 1, 0, () => text('1 вкладка МЭШ', 0, 0, 35, ice, false, 'center'), 1 - clamp(done * 2));
      group(
        0,
        237 + 14 * (1 - done),
        1,
        0,
        () => text('0 переключений', 0, 0, 37, mint, true, 'center'),
        clamp(2 * done - 1),
      );
    },
    open,
  );
}
