// Original stereo score. All events run on the same timeline as the drawings.
// Render at 48 kHz with a deterministic noise source, no external samples.
const rate = 48000;
const tau = Math.PI * 2;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const { exp, sin, cos, sqrt, min } = Math;

export function score(name, seconds) {
  const size = seconds * rate;
  const left = new Float32Array(size),
    right = new Float32Array(size);
  let seed = 68;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  function voice(at, duration, level, pan, wave) {
    const start = Math.round(at * rate);
    const l = level * sqrt((1 - pan) / 2),
      r = level * sqrt((1 + pan) / 2);
    for (let i = 0; i < duration * rate && i + start < size; i++) {
      const v = wave(i / rate, i / (duration * rate));
      left[i + start] += v * l;
      right[i + start] += v * r;
    }
  }
  function pluck(at, key, level = 0.16, pan = 0) {
    const f = tau * hz(key);
    for (const [delay, gain, side] of [
      [0, 1, pan],
      [0.196, 0.17, -pan],
      [0.39, 0.06, pan],
    ]) {
      voice(
        at + delay,
        1.3,
        level * gain,
        side,
        (t, u) =>
          min(1, t * 185) *
          (1 - u) *
          exp(-3.2 * t) *
          (sin(t * f + 0.44 * sin(2 * t * f) * exp(-14 * t)) + 0.23 * sin(t * f * 2.003) * exp(-6 * t)),
      );
    }
  }
  function paper(at, len, pan = 0) {
    let v = 0,
      w = 0;
    voice(at, len, name === 'homework' ? 0.114 : 0.22, pan, (t, u) => {
      const white = noise();
      v += 0.16 * (white - v);
      w += 0.035 * (v - w);
      return (v - w) * sin(Math.PI * u) ** 2 * (0.68 + 0.21 * sin(91 * t) + 0.11 * sin(t * 307));
    });
  }
  function click(at, p = 0.1) {
    voice(
      at,
      0.085,
      0.15,
      p,
      (t, u) =>
        (sin(6210 * t + 1.6 * sin(1130 * t)) + 0.38 * noise()) * min(1, t * 1400) * exp(-85 * t) * (1 - u),
    );
  }
  const chords = [
    [50, 57, 61, 66],
    [47, 54, 57, 62],
    [43, 50, 59, 62],
    [45, 52, 59, 61],
  ];
  const tune = [74, 69, 76, 78, 73, 71, 69, 66, 67, 71, 74, 78, 76, 73, 69, 71];
  const start = name === 'tabs' ? 2 : name === 'homework' ? 1 : 0;
  for (let i = 0; i < seconds / 2.5; i++) {
    const at = i * 2.5,
      chord = chords[(i + start) % 4];
    chord.forEach((key, j) => {
      const w = tau * hz(key);
      voice(
        at,
        3.8,
        j ? 0.054 : 0.124,
        (j - 1.5) * 0.24,
        (t, u) =>
          (1 - exp(-t * 6)) *
          sin(Math.PI * u) ** 0.7 *
          (sin(w * t) + 0.36 * sin(1.004 * w * t) + 0.12 * sin(2 * w * t)),
      );
    });
    for (const j of [0, 1, 2.5, 3.5]) {
      pluck(
        at + j * 0.625,
        tune[(4 * (i + start) + Math.floor(j)) % 16],
        j === 0 ? 0.146 : 0.083,
        j === 1 ? -0.36 : 0.29,
      );
    }
    for (const dt of [0, 1.25]) {
      voice(
        at + dt,
        0.32,
        0.117,
        0,
        (t, u) => sin(tau * (63 * t + 1.8 * (1 - exp(-38 * t)))) * exp(-12 * t) * (1 - u),
      );
      voice(at + dt + 0.625, 0.1, 0.036, 0.32, (t, u) => noise() * exp(-52 * t) * (1 - u));
    }
  }
  const cues = {
    diary: [[1.41, 1.57, 1.74, 1.91, 2.07, 3.64, 4.04], [0.87, 3.14, 3.48, 8.52], [5.62]],
    tabs: [[1.46, 3.29, 5.33], [1.14, 8.66], [5.86]],
    homework: [
      [2.81, 5.03, 7.23, 9.83, 13.23, 16.21, 17.92, 18.86, 19.8, 20.74, 22.58, 23.96],
      [3, 10.6, 16.89, 21.56, 27.01],
      [24.99, 28.22],
    ],
  }[name];
  cues[0].forEach((t) => click(t));
  cues[1].forEach((t, i) => paper(t, 0.48, i % 2 ? -0.25 : 0.25));
  for (const t of cues[2]) [74, 78, 81].forEach((n, j) => pluck(t + j * 0.11, n, 0.19, j * 0.25 - 0.25));
  const result = Buffer.alloc(size * 4);
  for (let i = 0; i < size; i++) {
    const gain = min(1, i / (0.06 * rate), (size - i) / (0.74 * rate));
    result.writeInt16LE(30400 * Math.tanh(gain * left[i] * 1.65), i * 4);
    result.writeInt16LE(30400 * Math.tanh(gain * right[i] * 1.65), i * 4 + 2);
  }
  return result;
}
