// Из чего сделаны звуки: чистый счёт, без файлов и записей. Камень, сталь, бронза и огонь — затухающие моды и зёрна шума.
// Одно и то же считают приложение (в отдельном потоке, см. конец файла), ролики и проверка: зерно случайности у каждого звука своё и постоянное.
export const SR = 44100;
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);

let S = 1; // счётчик случайностей
const R = () => { S = (S + 0x6d2b79f5) | 0; let t = Math.imul(S ^ (S >>> 15), 1 | S); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const W = () => R() * 2 - 1, pick = (a) => a[Math.floor(R() * a.length)], near = (x, k) => x * (1 + W() * k); // шум, выбор, «около»
const buf = (sec) => new Float32Array(Math.ceil(sec * SR));

// ---------- кирпичики ----------
// Затухающая мода: частота f, спад на 60 дБ за t60. to — куда за это время сползает частота
function mode(o, t0, f, t60, a, to = f, ph = 0) {
  const i0 = Math.round(t0 * SR), n = Math.min(o.length - i0, Math.ceil(t60 * 1.2 * SR)), d = Math.exp(-6.91 / (t60 * SR)); if (f > SR * .46 || i0 < 0) return;
  let e = a, p = ph; for (let i = 0; i < n; i++) { o[i0 + i] += e * Math.sin(p) * Math.min(1, i / 22); p += TAU * (to === f ? f : lerp(f, to, Math.min(1, i / n * 1.4))) / SR; e *= d; }
}
// Щелчок: шум, который гаснет за t60; lp и hp — срезы
function burst(o, t0, t60, a, hp = 0, lp = SR / 2, atk = 0) {
  const i0 = Math.round(t0 * SR), n = Math.min(o.length - i0, Math.ceil((t60 * 1.2 + atk) * SR)), d = Math.exp(-6.91 / (t60 * SR)), kl = 1 - Math.exp(-TAU * lp / SR), kh = 1 - Math.exp(-TAU * hp / SR), A = atk * SR; let e = a, l = 0, l2 = 0, h = 0;
  for (let i = 0; i < n; i++) { l += (W() - l) * kl; l2 += (l - l2) * kl; h += (l2 - h) * kh; o[i0 + i] += (hp ? l2 - h : l2) * e * (i < A ? i / A : 1); if (i >= A) e *= d; }
}
// Полосовой фильтр с подвижной серединой: f(t) — герцы
function band(x, f, q) {
  const o = new Float32Array(x.length); let lo = 0, bp = 0; const live = typeof f === 'function'; let g = 0, k = 1 / q, a1 = 0;
  for (let i = 0; i < x.length; i++) { if (i % 32 === 0 && (live || !i)) { g = Math.tan(Math.PI * Math.min(live ? f(i / SR) : f, SR * .45) / SR); a1 = 1 / (1 + g * (g + k)); } const h = (x[i] - (g + k) * bp - lo) * a1, b = g * h + bp, l = g * b + lo; bp = g * h + b; lo = g * b + l; o[i] = b * k; }
  return o;
}
function low(x, f, times = 1) { const k = 1 - Math.exp(-TAU * f / SR); for (let j = 0; j < times; j++) { let y = 0; for (let i = 0; i < x.length; i++) { y += (x[i] - y) * k; x[i] = y; } } return x; }
function high(x, f) { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < x.length; i++) { y += (x[i] - y) * k; x[i] -= y; } return x; }
// Насыщение: у низкого звука появляются обертоны — динамик телефона играет их, а самих низов почти не слышно
const warm = (x, k) => { const m = peak(x) || 1, n = Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] / m * k) / n * m; return x; };
const peak = (x) => { let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m; };
const add = (o, x, a = 1, t0 = 0) => { const i0 = Math.round(t0 * SR), n = Math.min(x.length, o.length - i0); for (let i = 0; i < n; i++) o[i0 + i] += x[i] * a; return o; };
const shape = (x, f) => { for (let i = 0; i < x.length; i++) x[i] *= f(i / SR); return x; };
const hiss = (sec) => { const x = buf(sec); for (let i = 0; i < x.length; i++) x[i] = W(); return x; };
// Края без щелчка, громкость по наибольшему отсчёту
function done(x, p = .9, tail = .02) { let m = 0; for (let i = 0; i < x.length; i++) m += x[i]; m /= x.length; for (let i = 0; i < x.length; i++) x[i] -= m; const k = p / (peak(x) || 1), n = Math.min(x.length, tail * SR | 0); for (let i = 0; i < x.length; i++) x[i] *= k; for (let i = 0; i < 24; i++) x[i] *= i / 24; for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n; return x; }
// Бесшовный круг: хвост переходит в начало
function loop(x, fade = .25) { const n = fade * SR | 0, o = x.slice(0, x.length - n); for (let i = 0; i < n; i++) { const t = i / n; o[i] = x[i] * Math.sin(t * Math.PI / 2) + x[o.length + i] * Math.cos(t * Math.PI / 2); } return o; }

// ---------- камень ----------
const ROCK = [1, 1.41, 1.83, 2.37, 2.94, 3.71, 4.63, 5.8, 7.3]; // моды каменной глыбы негармоничны и коротки: камень не звенит, а стучит
// Камень о камень: size 0 — крошка, 1 — валун
function stone(o, t, a, size, dull = 0) {
  const f0 = near(3300 * 2 ** (-4.5 * size), .13), t0 = .034 + .10 * size;
  for (const r of ROCK) { const f = f0 * near(r, .07); if (f < 11000) mode(o, t, f, t0 * r ** -.62 * near(1, .25), a * r ** (-.55 - dull) * near(.8, .5)); }
  burst(o, t, .004 + .012 * size, a * (.95 - .35 * size) * (1 - dull * .5), 700, lerp(9000, 3200, size));
}
// Глухой удар массы: сползающий низ и его обертоны
function thud(o, t, a, f, t60) { mode(o, t, f * 1.9, t60, a, f * .82); mode(o, t, f * 3.1, t60 * .5, a * .42, f * 1.9); mode(o, t, f * 5.3, t60 * .28, a * .24, f * 3.8); burst(o, t, .03, a * .5, 60, 700); }
// Осыпь: обломки падают всё реже и мельче
function debris(o, t0, sec, n, a, big = .7) { for (let i = 0; i < n; i++) { const u = R() ** 1.55, s = clamp(big * (1 - u * .75) * R() ** .7, .02, 1), t = t0 + u * sec; stone(o, t, a * (.16 + .84 * R() ** 2.2) * (1 - u * .72), s); if (R() < .4) stone(o, t + .05 + .09 * R(), a * .22 * R() * (1 - u), s * .9); } }
// Песок и пыль: шорох из мелких зёрен
function sand(o, t0, sec, a, f = 4200) { const x = hiss(sec), n = x.length; let e = 0; for (let i = 0; i < n; i++) { const u = i / n; if (R() < 900 / SR) e = Math.max(e, R() ** 3); e *= .994; x[i] *= (.18 + e) * Math.sin(Math.PI * Math.min(1, u * 3 + .02) / 2) * (1 - u) ** 1.4; } add(o, high(band(x, f, .6), 900), a, t0); }

// Скрежет: постамент едет рывками — сцепился, сорвался. Каждый срыв бьёт по модам камня. rate — рывков в секунду, size — тяжесть, cry — доля скрипа
function grind(sec, rate, size, cry) {
  const x = buf(sec), n = x.length, f0 = 640 * 2 ** (-1.15 * size); let e = 0, next = 0, slow = 1;
  for (let i = 0; i < n; i++) { if (i >= next) { e = .15 + 1.6 * R() ** 3; next = i + SR / (rate * (.35 + 1.3 * R())); slow = near(1, .4); } x[i] = W() * e + (R() < .02 ? W() * 2.4 * e : 0); e *= 1 - (.0013 + .0010 * slow); }
  const o = buf(sec), body = [1, 1.57, 2.21, 3.13, 4.4, 6.3, 8.9].map((r, i) => [f0 * near(r, .06), [5, 5, 6, 6, 5, 4, 3][i], [1, 1, .95, .9, .8, .62, .42][i]]);
  for (const [f, q, a] of body) { const w = R() * 9; add(o, band(x, (t) => f * (1 + .05 * Math.sin(t * 5.1 + w) + .03 * Math.sin(t * 13.7 + w * 2)), q), a); } // моды дышат: пятно касания гуляет
  if (cry) { // скрип: сцепления идут почти ровно, и слышна высота
    let p = 0, last = 0; const y = buf(sec), w = R() * 6; for (let i = 0; i < n; i++) { const t = i / SR; p += rate * 3.4 * (1 + .28 * Math.sin(t * 3.3 + w) + .16 * Math.sin(t * 7.9 + w)) / SR; if (Math.floor(p) !== last) { last = Math.floor(p); y[i] = near(1, .5); } }
    for (const [f, a] of [[f0 * 1.32, 1], [f0 * 2.7, .8], [f0 * 4.1, .55], [f0 * 6.6, .3]]) add(o, band(y, near(f, .05), 9), cry * a * 26);
  }
  const m = peak(o); for (let t = .01; t < sec - .05; t -= Math.log(1 - R()) / (rate * 1.6)) stone(o, t, m * .55 * R() ** 3, .10 + .35 * size * R()); // крошка попадает под край и хрустит
  const s = hiss(sec); let h = 0; for (let i = 0; i < n; i++) { if (R() < 500 / SR) h = R() ** 2; h *= .996; s[i] *= .12 + h; } add(o, high(band(s, 3600, .7), 1500), m * .34);  // песок между камнями
  const lfo = low(hiss(sec), 6, 2), k = .75 / peak(lfo); for (let i = 0; i < n; i++) o[i] *= 1 + k * lfo[i];             // то цепляет сильнее, то слабее
  const g = low(hiss(sec), 130, 2); add(o, warm(g, 2.2), .24 * size * peak(o) / peak(g)); return o;                     // гул массы под скрежетом
}

// ---------- металл ----------
const BAR = [1, 2.76, 5.4, 8.93, 13.3, 18.6], BELL = [.5, 1, 1.19, 1.5, 2, 2.52, 3.01, 4.17, 5.43, 6.79]; // клинок — моды полосы, бронза — моды колокола
// Клинок: звон — густой пучок негармоничных призвуков от 1 до 9 кГц, чистой ноты не слышно; верх живёт почти столько же, сколько низ
function steel(o, t, a, f, t60) {
  BAR.forEach((r, i) => { for (let k = 0; k < 3; k++) mode(o, t, f * r * near(1, i ? .035 : .015), t60 * [.35, .8, 1, .85, .6, .42][i] * near(1, .3), a * [.20, .42, .40, .30, .20, .12][i] * near(.8, .4), undefined, R() * 6); });
  for (let i = 0; i < 9; i++) mode(o, t + .004 * R(), f * lerp(3, 16, R()), t60 * .35 * near(1, .5), a * .13 * R()); burst(o, t, .012, a * .9, 2600, 14000); burst(o, t + .008, .05, a * .16, 3500, 12000);
}
function bell(o, t, a, f, t60, dark = 0) { BELL.forEach((r, i) => { for (const s of [1, 1.0026]) mode(o, t, f * r * s, t60 * r ** (-.75 - dark * .3), a * [.55, 1, .62, .38, .72, .24, .28, .20, .16, .11][i] * .5 * r ** -dark, undefined, R() * 6); }); }
// Взмах: воздух срезан; громче всего в миг касания, он в секунду at
function whoosh(sec, at, f0, f1, q, a = 1) { const e = (t) => (t < at ? Math.exp(-(((at - t) / (at * .42)) ** 2)) : Math.exp(-(((t - at) / ((sec - at) * .36)) ** 2))); return shape(band(hiss(sec), (t) => lerp(f0, f1, e(t)), q), (t) => a * e(t)); }

// ---------- голоса зала ----------
// Один период волны из k гармоник и голос, который его повторяет: f(t) — высота
function wave(k, amp) { const n = 2048, w = new Float32Array(n + 1); for (let h = 1; h <= k; h++) { const a = amp(h), ph = R() * 6.28; for (let i = 0; i < n; i++) w[i] += a * Math.sin(TAU * h * i / n + ph); } w[n] = w[0]; return w; }
function sing(x, w, f, a = 1) { let p = R(), d = 0; for (let i = 0; i < x.length; i++) { if (i % 64 === 0) d = f(i / SR) / SR; p += d; if (p >= 1) p -= 1; const u = p * 2048, j = u | 0; x[i] += a * (w[j] + (w[j + 1] - w[j]) * (u - j)); } }
const dv = (v, dt) => 1 + dt * (v - 2) / 2; // голоса расстроены поровну вверх и вниз
// Хор без слов: много расстроенных голосов через гласную
function choir(sec, notes, vow, env, dt = .006) {
  const x = buf(sec); for (const f0 of notes) for (let v = 0; v < 5; v++) { const k = Math.min(16, 3400 / f0 | 0), w = R() * 9; sing(x, wave(k, (h) => h ** -1.15 / 5), (t) => f0 * dv(v, dt) * (1 + .0045 * Math.sin(t * 5.1 + w) + .002 * Math.sin(t * 2.3 + w * 2))); }
  const o = buf(sec); for (const [f, q, a] of vow) add(o, band(x, f, q), a); return shape(o, (t) => env(t) * ease(clamp((sec - t) / (sec * .3))));
}
const AH = [[640, 5, 1], [1120, 7, .5], [2500, 8, .16]], OO = [[330, 4, 1], [780, 7, .34], [2300, 8, .05]];
// Гул, когда загораются глаза: низ с биением и плывущей гласной, вспышка воздуха в начале
function hum(f, sec, cold) {
  const x = buf(sec), o = buf(sec); for (const [k, s] of [[1, 1], [1.007, .8], [1.5, cold ? 0 : .32], [2.01, .4]]) if (s) sing(x, wave(14, (h) => h ** -.9), (t) => f * k * (.93 + .09 * Math.min(1, t / .5)), s);
  add(o, low(x.slice(), 130), 1); add(o, band(x, (t) => 130 + 330 * ease(clamp(t / .45)) - 130 * ease(clamp((t - .7) / .8)), 2.2), 1.1);
  warm(o, 1.6); const m = peak(o); if (cold) for (const [g, a] of [[1174, .05], [1761, .035], [2349, .03], [3520, .016]]) for (const s of [1, 1.004]) mode(o, .1, g * s, sec * .8, m * a); // у чёрных — ледяной отзвук
  else add(o, choir(sec, [220, 330], OO, (t) => ease(clamp(t / .5)) * Math.exp(-t * 1.2)), m * .12); // у белых — тёплый
  shape(o, (t) => ease(clamp(t / .32)) * (t < .75 ? 1 : Math.exp(-(t - .75) * 3.6))); add(o, whoosh(.5, .12, 200, 900, 1), m * .35); return o;
}

// ---------- огонь ----------
function fire(sec) {
  const n = sec + .5, o = buf(n), b = low(hiss(n), 420, 2); let w1 = R() * 9; high(b, 70); shape(b, (t) => .7 + .3 * Math.sin(t * 2.1 + w1) + .22 * Math.sin(t * 5.3 + w1 * 2) + .12 * Math.sin(t * 11.7)); add(o, b, .30 / peak(b));
  const h = high(band(hiss(n), 2600, .5), 1200); shape(h, (t) => .5 + .5 * Math.sin(t * 1.3 + w1) ** 2); add(o, h, .030);
  for (let t = .02; t < n - .1;) { const a = R() ** 4; burst(o, t, .0015 + .006 * a, (.10 + .9 * a) * .8, 1100 + 2600 * R(), 5000 + 8000 * R()); if (a > .3) { mode(o, t, near(1500, .5), .012, a * .35); burst(o, t + .004, .03, a * .10, 600, 3000); } t += R() < .3 ? .008 + .03 * R() : -.16 * Math.log(1 - R()); } // щёлкает стайками
  return loop(o, .5);
}

// ---------- музыка: струна и дыхание ----------
function pluck(f, sec) { // щипок: шум бежит по струне и гаснет
  const n = SR / f, N = Math.floor(n), fr = n - N, d = new Float32Array(N + 1), o = buf(sec); let l = 0; for (let i = 0; i <= N; i++) { l += (W() - l) * .42; d[i] = l; } let j = 0, y = 0; const g = .5 ** (1 / (f * lerp(1.5, .8, clamp(f / 900))));
  for (let i = 0; i < o.length; i++) { const a = d[j], b = d[(j + 1) % (N + 1)], v = a + (b - a) * (1 - fr); y += (v - y) * .62; d[j] = y * g; o[i] = v; j = (j + 1) % (N + 1); }
  const m = peak(o); mode(o, 0, f, sec * .8, m * .5); mode(o, 0, f * 2.003, sec * .4, m * .16); return shape(o, (t) => Math.min(1, (sec - t) / (sec * .4)));
}

// ---------- список ----------
// Имя → сколько вариантов и как сделать. Порядок — что нужнее раньше
const SIZE = { s: .30, m: .55, l: .85 };
export const LIST = {
  tap: [3, () => { const o = buf(.12); stone(o, .002, 1, .22, .2); stone(o, .012, .3, .12); return done(o, .8); }],
  chipS: [6, (v) => { const o = buf(.16); stone(o, .001, 1, .02 + v * .03); return done(o); }],
  chipM: [6, (v) => { const o = buf(.22); stone(o, .001, 1, .26 + v * .035); burst(o, .002, .03, .12, 1500, 7000); return done(o); }],
  chipL: [5, (v) => { const o = buf(.4); stone(o, .001, 1, .56 + v * .05); thud(o, .001, .55, 74 - v * 4, .16); sand(o, .01, .3, .5); return done(o); }],
  grindS: [2, () => done(loop(grind(2.6, 46, .32, .20)), .9, 0)],
  grindL: [2, () => done(loop(grind(2.6, 27, .85, .30)), .9, 0)],
  turnS: [2, () => done(loop(grind(2.4, 34, .42, .75)), .9, 0)],
  turnL: [2, () => done(loop(grind(2.4, 21, 1, .95)), .9, 0)],
  setS: [3, () => { const o = buf(.35); stone(o, .001, .8, .55); stone(o, .014, .4, .4); thud(o, .001, .9, 78, .17); sand(o, .02, .3, .35); return done(o); }],
  setL: [3, () => { const o = buf(.5); stone(o, .001, .8, .72); stone(o, .019, .45, .55); thud(o, .001, 1.2, 56, .26); sand(o, .02, .42, .5); return done(warm(o, 1.3)); }],
  slam: [3, () => { const o = buf(1.1); thud(o, .001, 1.6, 44, .55); stone(o, .001, .9, .9); stone(o, .011, .6, .7); stone(o, .026, .5, .55); warm(o, 1.7); debris(o, .05, .7, 11, peak(o) * .22, .45); sand(o, .01, .9, peak(o) * 1.3); return done(o); }],
  wakeW: [2, () => done(hum(58, 1.9, false), .9, .2)],
  wakeB: [2, () => done(hum(50, 1.9, true), .9, .2)],
  dim: [1, () => { const o = buf(1.5); for (let h = 1; h < 12; h++) mode(o, 0, 62 * h, 1.7, h ** -.9, 30 * h); return done(shape(low(o, 420), (t) => ease(clamp(t / .15)) * (1 - ease(clamp((t - .9) / .6)))), .9); }],
  dust: [2, () => { const o = buf(1.2); sand(o, 0, 1.15, 1, 4800); debris(o, .1, .8, 9, .09, .12); return done(o, .8); }],
  snort: [2, () => { const o = buf(.75), x = hiss(.75); shape(x, (t) => ease(clamp(t / .06)) * Math.exp(-t * 5.5) * (.5 + .5 * Math.max(0, Math.sin(t * TAU * (27 - 9 * t))) ** .6)); add(o, band(x, (t) => 760 - 420 * t, 1.6), 1); add(o, band(x, 1900, 1.2), .42); add(o, low(x.slice(), 240, 2), 2.2); return done(o); }],
  gust: [2, () => { const o = buf(.9), x = whoosh(.9, .10, 130, 520, .8); add(o, x, 1); add(o, whoosh(.9, .07, 700, 2400, .7), .22); add(o, shape(low(hiss(.9), 210, 2), (t) => ease(clamp(t / .05)) * Math.exp(-t * 5) * (.75 + .25 * Math.sin(t * 61))), 1.6); return done(o); }], // факел вспыхнул: воздух ухнул, пламя затрепетало
  jump: [2, () => { const o = buf(.8); stone(o, .001, .5, .6); thud(o, .001, .6, 66, .16); add(o, whoosh(.75, .34, 180, 620, 1.1), 1.5); sand(o, .01, .4, .8); return done(o); }],
  // взмахи: пик — в секунду at, под неё js/sound.js подгоняет касание
  swingP: [2, () => done(add(whoosh(.42, .22, 500, 2300, 2.4), whoosh(.42, .215, 900, 4200, 3.2), .5))],
  swingN: [2, () => done(add(whoosh(.55, .30, 380, 1900, 2.6), whoosh(.55, .29, 700, 3600, 3.6), .55))],
  swingB: [2, () => done(shape(add(whoosh(.50, .26, 300, 1050, 2.0), whoosh(.50, .25, 260, 520, 1.4), .8), (t) => 1 + .35 * Math.sin(t * 150)))],
  swingR: [2, () => done(add(whoosh(.55, .28, 110, 480, 1.3), whoosh(.55, .27, 300, 900, 1.2), .5))],
  swingQ: [2, () => done(shape(add(whoosh(.46, .24, 260, 1300, 1.1), whoosh(.46, .22, 1500, 3000, .8), .25), (t) => 1 + .3 * Math.sin(t * 95 + 1)))],
  swingK: [2, () => done(add(whoosh(.80, .44, 120, 760, 1.7), whoosh(.80, .43, 480, 2100, 3.0), .5))],
  // удары: у каждого оружия свой
  hitP: [3, () => { const o = buf(.95); steel(o, .001, .85, near(690, .04), .55); stone(o, .001, 1, .34); stone(o, .007, .7, .5); thud(o, .002, .7, 96, .12); return done(o); }],                       // короткий меч: звонко и коротко
  hitN: [3, () => { const o = buf(1.5); steel(o, .001, .95, near(455, .04), 1.05); stone(o, .001, .9, .42); burst(o, .002, .07, .7, 900, 5200); thud(o, .002, 1, 76, .2); steel(o, .05, .22, near(1180, .05), .4); return done(o); }], // длинный меч с маху: рубящий, звенит дольше
  hitB: [3, () => { const o = buf(1.7); for (const [f, a] of [[236, 1], [512, .8], [905, .55], [1420, .3], [2100, .2]]) mode(o, .001, near(f, .03), .10 * (236 / f) ** .4, a * 1.2); burst(o, .001, .008, .7, 500, 5000); stone(o, .004, .7, .45); thud(o, .002, .6, 88, .13); bell(o, .002, .42, near(870, .02), 1.5); return done(o); }], // посох: сухой стук и бронзовый звон навершия
  hitR: [3, () => { const o = buf(1.1); thud(o, .001, 2.0, 47, .42); warm(o, 2.1); const m = peak(o); burst(o, .001, .12, m * 1.1, 130, 1500); for (const [f, a] of [[290, .5], [735, .4], [1230, .26], [1890, .15]]) mode(o, .001, near(f, .04), .13, m * a); stone(o, .003, m * .8, .78); stone(o, .016, m * .6, .6); stone(o, .034, m * .4, .5); return done(o); }], // булава: глухо, с хрустом
  hitQ: [3, () => { const o = buf(.6); for (const [t, a] of [[.001, 1], [.012, .75], [.021, .45]]) { burst(o, t, .016, a * 1.1, 750, 4600); stone(o, t, a * .8, .30 + R() * .12); } thud(o, .001, .9, 118, .11); stone(o, .004, .6, .62); return done(o); }], // рукой наотмашь: хлёсткий треск, без металла
  hitK: [3, () => { const o = buf(2.6); thud(o, .001, 1.9, 42, .6); warm(o, 1.9); const m = peak(o); steel(o, .001, m * .62, near(228, .03), 2.0); steel(o, .001, m * .30, near(341, .03), 1.5); burst(o, .001, .09, m * .75, 350, 3600); stone(o, .002, m * .8, .7); stone(o, .018, m * .55, .55); return done(o); }], // двуручный меч: тяжело, гудит дольше всех
  // статуя раскололась: треск сразу, осыпь — отдельно, её держим до конца замедления
  crackS: [2, () => crack(.30, .55)], crackM: [3, () => crack(.55, .7)], crackL: [3, () => crack(.85, .95)],
  // пол гудит от удара: низ, его обертоны (их и слышно на телефоне) и плиты, которые стукнули по постели
  boom: [2, () => { const o = buf(1.3); thud(o, .001, 1.7, 39, .75); const r = low(hiss(1.3), 210, 2); add(o, shape(r, (t) => Math.exp(-t * 4.2) * (.7 + .3 * Math.sin(t * 84)) * ease(clamp(t / .015))), 1.1 / peak(r)); warm(o, 2.2); const m = peak(o); for (const [t, a] of [[.004, .5], [.075, .32], [.150, .2], [.225, .1]]) stone(o, near(t, .1), m * a, .62 + .2 * R()); sand(o, .02, .7, m * .5); return done(o, .9, .2); }],
  fallS: [2, () => rubble(.30)], fallM: [2, () => rubble(.55)], fallL: [2, () => rubble(.9)],
  // шах: два тяжёлых удара и тёмный колокол с малой секундой
  check: [1, () => { const o = buf(3.2); thud(o, .001, 1.0, 58, .30); thud(o, .19, 1.7, 49, .6); warm(o, 1.8); const m = peak(o); bell(o, .19, m * .40, 146.8, 2.8); bell(o, .19, m * .46, 293.7, 2.4); bell(o, .19, m * .30, 311.1, 2.0); add(o, choir(2.2, [73.4, 110, 116.5], AH, (t) => ease(clamp(t / .28)) * Math.exp(-Math.max(0, t - .35) * 2.2)), m * .16, .1); return done(o, .9, .3); }],
  // превращение: камень накаляется — гул растёт, трещит, голоса поднимаются. Раскол — в секунду 1,2 от начала
  magic: [1, () => { const T = 1.2, o = buf(T + .5), up = (t) => (t < T ? ease(clamp(t / T)) ** 1.5 : Math.exp(-(t - T) * 14)); const g = grind(T + .5, 38, .7, .3); add(o, g, .55 / peak(g)); add(o, hum(65, T + .5, false), .10); shape(o, (t) => .25 + .9 * up(t)); const m = peak(o); for (let t = .12; t < T; t += .16 * (1.15 - t / T) + .03 * R()) stone(o, t, m * (.15 + .65 * t / T) * near(1, .4), .15 + .4 * R()); add(o, choir(T + .5, [146.8, 220, 293.7], AH, up), m * .22); add(o, shape(band(hiss(T + .5), (t) => 500 + 4200 * clamp(t / T) ** 2, 2.5), up), m * .3); return done(shape(o, (t) => (t < T ? 1 : Math.exp(-(t - T) * 9))), .9, .1); }],
  // новая фигура поднимается: светлый аккорд раскрывается снизу вверх
  rise: [1, () => { const o = buf(4.2); [[146.8, 0], [220, .10], [293.7, .22], [370, .36], [440, .50], [587.3, .66]].forEach(([f, t], i) => { bell(o, t, .5 - i * .035, f, 2.8 - i * .2, .35); }); const m = peak(o); add(o, choir(3.4, [146.8, 220, 293.7, 370], AH, (t) => ease(clamp(t / .8)) * Math.exp(-Math.max(0, t - 1.1) * 1.5)), m * .30, .1); for (let i = 0; i < 16; i++) mode(o, .5 + i * .07 * near(1, .4), pick([1174.7, 1480, 1760, 2349, 2960]) * near(1, .002), .7, m * .05); return done(o, .9, .5); }],
  // мат: удар колокола, под ним пустая квинта; потом, когда король разбился, — последний низкий аккорд
  mate: [1, () => { const o = buf(5); thud(o, .001, 1.5, 41, .9); warm(o, 1.7); const m = peak(o); bell(o, .001, m * .60, 98, 5); bell(o, .001, m * .52, 196, 4); bell(o, .001, m * .26, 293.7, 3); add(o, choir(4, [98, 146.8, 196, 233.1], OO, (t) => ease(clamp((t - .15) / .9)) * Math.exp(-Math.max(0, t - 1.2) * 1.1)), m * .34); return done(o, .9, .8); }],
  doom: [1, () => { const o = buf(5.5); thud(o, .001, 2.2, 36, 1.1); warm(o, 2.2); const m = peak(o); add(o, choir(5, [73.4, 146.8, 174.6, 220, 293.7], AH, (t) => ease(clamp(t / 1.1)) * Math.exp(-Math.max(0, t - 1.3) * .95)), m * .55, .25); bell(o, .9, m * .40, 146.8, 5); return done(o, .9, 1); }],
  end: [1, () => { const o = buf(4.5); bell(o, .001, .8, 293.7, 3.6, .2); bell(o, .001, .5, 146.8, 3.8); bell(o, .6, .6, 220, 4, .2); return done(o, .85, .8); }], // ничья, сдача: два спокойных удара
  crown: [3, () => { const o = buf(.8), f = near(760, .05); bell(o, .002, .7, f, .55, .3); mode(o, .002, f * 3.9, .18, .35); mode(o, .002, f * 6.3, .09, .25); stone(o, .002, .45, .18, .2); return done(o, .8); }], // корона короля звякнула о плиту: бронза и камень
  hail: [1, () => { const o = buf(1.5); for (let i = 0; i < 7; i++) steel(o, .22 + .05 * i + .03 * R(), .30 * near(1, .4), near(470, .25), .30); add(o, whoosh(1.5, .34, 160, 640, 1), 1.1 * peak(o)); return done(o, .8); }], // строй поднял оружие
  tip: [1, () => { const o = buf(1.35), g = grind(1.35, 15, 1, 1.3); add(o, g, 1 / peak(g)); shape(o, (t) => .35 + .65 * ease(clamp(t / .5)) * (1 - .55 * clamp((t - .7) / .6))); add(o, whoosh(1.35, 1.27, 90, 520, 1.1), 1.1); return done(o); }], // король кренится и падает: удар — в секунду 1,35
  fireA: [1, () => done(fire(11), .5, 0)], fireB: [1, () => done(fire(13.7), .5, 0)],
  hall: [2, () => { const o = buf(2.7); for (const [t, a] of [[.013, .5], [.021, .42], [.034, .36], [.047, .3], [.066, .26], [.088, .22]]) o[Math.round(near(t, .22) * SR)] += a * (R() < .5 ? -1 : 1); // эхо зала: первые отражения и хвост, где верха гаснут раньше низов
    for (const [f, q, t60, a] of [[180, .5, 2.6, .8], [600, .5, 2.2, .8], [1700, .5, 1.5, .75], [4200, .6, .8, .5]]) add(o, shape(band(hiss(2.7), f, q), (t) => clamp((t - .012) / .03) * Math.exp(-6.91 * t / t60)), a * .5); for (let i = 0; i < 40; i++) o[i] = 0; const e = Math.sqrt(o.reduce((s, x) => s + x * x, 0)); for (let i = 0; i < o.length; i++) o[i] /= e; return o; }],
  pluckL: [1, () => done(pluck(110, 5), .9, .4)], pluckM: [1, () => done(pluck(220, 4.2), .9, .4)], pluckH: [1, () => done(pluck(440, 3.4), .9, .4)],
  glass: [1, () => { const o = buf(4.5); for (const [r, a, d] of [[1, 1, 3.6], [2.003, .16, 2.4], [3.98, .10, 1.2], [6.2, .035, .6]]) mode(o, 0, 587.3 * r, d, a); return done(shape(o, (t) => ease(clamp(t / .03))), .9, .5); }],
  breath: [1, () => { const o = loop(choir(12.6, [146.8, 147.3], OO, () => 1, .004).slice(0, 8.8 * SR), .8); return done(o, .7, 0); }],
};
function crack(size, a) { const o = buf(.75); let t = .001; for (let i = 0; i < 7; i++) { stone(o, t, a * (1 - i * .09) * near(1, .3), clamp(size * near(.8, .45), .06, 1)); burst(o, t, .012 + .03 * size, a * .9 * (1 - i * .1), 380, 6500 - 2600 * size); t += .004 + .020 * R(); } thud(o, .002, 1.1 * a, 92 - 46 * size, .16 + .22 * size); debris(o, .06, .5, 10, a * .3, size); return done(warm(o, 1.5)); }
function rubble(size) { const o = buf(1.9); debris(o, 0, 1.5, 26 + 26 * size | 0, 1, .35 + .6 * size); for (let i = 0; i < 3; i++) thud(o, .03 + i * .16 * near(1, .5), .7 * size, 80 - 28 * size, .15); sand(o, 0, 1.8, 2.4, 3300); const r = low(hiss(1.9), 240, 2); add(o, shape(r, (t) => Math.exp(-t * 3.2) * ease(clamp(t / .05))), .8 * size / peak(r) * peak(o)); return done(o, .9, .3); }

export function make(name, v = 0) { let h = 2166136261; for (const c of name + v) h = Math.imul(h ^ c.charCodeAt(0), 16777619); S = h | 0; return LIST[name][1](v); }

// В приложении звуки считает отдельный поток: игра в это время не подтормаживает
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) { for (const name in LIST) for (let v = 0; v < LIST[name][0]; v++) { const x = make(name, v); self.postMessage([name, v, x], [x.buffer]); } self.postMessage(null); self.close(); }
