// Обломки разбитой статуи: падают, перекатываются, ударяются о соседей и отлетают от них: коротко, глухо, с закруткой — это камень. Кто въезжает на клетку, расталкивает крупные и давит мелкие;
// кому деться некуда — рассыпается в пыль. Сквозь статуи и пол обломки не проходят. О правилах и показах ничего не знает.
import * as T from '../lib/three.js';
import { FLOOR, EDGE } from './hall.js';

const V3 = T.Vector3, Q4 = T.Quaternion;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const BOUNCE = .24, RUB = .5, STEP = .035;                // отскок камня от камня, трение, сколько кусок пролетает между проверками
const HOLD = .055, LIFE = 3.4, LAST = 2.9, GR = 9, FADE = .34;        // сколько куски держатся вместе после удара, сколько живут, когда рассыпаются даже на ходу, тяжесть, сколько рассыпаются в конце
const GAP = .012, SMALL = .13;                             // зазор до статуи; кусок мельче — статуя его давит
const ball = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const SLOP = .002, FIRM = .3;                             // касание куска с куском; устойчив — опора шире высоты центра тяжести во столько раз
const BINS = 24, SIDES = 24, TURN = Math.PI * 2, DIRS = [...ball(40), ...ball(170)];

// Крайние точки куска: по ним считаем касания. Настоящая форма, а не шар: плоский осколок ложится плашмя
function hull(c) {
  if (c.hull) return c.hull; const p = c.geo.attributes.position, n = p.count, V = new Float32Array(n * 3), o = [];
  for (let i = 0; i < n; i++) { V[i * 3] = p.getX(i); V[i * 3 + 1] = p.getY(i); V[i * 3 + 2] = p.getZ(i); }
  for (const [x, y, z] of DIRS) { // точку берём, только если без неё контур заметно меньше настоящего
    let has = -1e9, b = -1e9, k = 0; for (let i = 0; i < o.length; i += 3) has = Math.max(has, o[i] * x + o[i + 1] * y + o[i + 2] * z);
    for (let i = 0; i < V.length; i += 3) { const v = V[i] * x + V[i + 1] * y + V[i + 2] * z; if (v > b) { b = v; k = i; } } if (b > has + .008) o.push(V[k], V[k + 1], V[k + 2]);
  }
  return (c.hull = new Float32Array(o));
}
// Высота пола в точке: доска, две ступени помоста, пол зала. edges — где ступень кончается
const edges = [EDGE, 5.2, 5.7], tops = [0, FLOOR + .28, FLOOR + .14, FLOOR];
const shelf = (x, z) => { const o = Math.max(Math.abs(x), Math.abs(z)); return o < edges[0] ? 0 : o < edges[1] ? 1 : o < edges[2] ? 2 : 3; };
export const ground = (x, z) => tops[shelf(x, z)];
// Силуэт статуи: насколько она широка на каждой высоте с каждой стороны — постамент, пояс, щит, плечи
function outline(K) {
  if (K.outline) return K.outline; const p = K.body.attributes.position, n = K.n || p.count, o = new Float32Array(BINS * SIDES);
  for (let i = 0; i < n; i++) { const b = clamp(Math.floor(p.getY(i) / K.height * BINS), 0, BINS - 1), a = Math.floor((Math.atan2(p.getZ(i), p.getX(i)) / TURN + 1) % 1 * SIDES) % SIDES, k = b * SIDES + a; o[k] = Math.max(o[k], Math.hypot(p.getX(i), p.getZ(i))); }
  K.girth = Float32Array.from({ length: BINS }, (_, b) => Math.max(...o.subarray(b * SIDES, (b + 1) * SIDES))); K.widest = Math.max(...K.girth); return (K.outline = o);
}
// Самое широкое место между высотами lo и hi, если смотреть со стороны a, на половину угла half в обе стороны
export function wide(K, lo, hi, a = 0, half = 9) {
  const o = outline(K), b0 = clamp(Math.floor(lo / K.height * BINS), 0, BINS - 1), b1 = clamp(Math.floor(hi / K.height * BINS), 0, BINS - 1); let m = 0;
  if (half > 1.4) { for (let b = b0; b <= b1; b++) m = Math.max(m, K.girth[b]); return m; }
  const c = SIDES / TURN, k0 = Math.floor((a - half) * c), k1 = Math.floor((a + half) * c); for (let b = b0; b <= b1; b++) for (let k = k0; k <= k1; k++) m = Math.max(m, o[b * SIDES + (k % SIDES + SIDES) % SIDES]); return m;
}
// Крошка и пыль: ширина статуи на высоте y, без сторон
export const waist = (K, y) => { outline(K); return y < 0 || y > K.height ? 0 : K.girth[Math.min(BINS - 1, Math.floor(y / K.height * BINS))]; };
// Настоящий центр тяжести куска: вокруг него он крутится, по нему видно, устоит ли. Переносим в него начало модели
function centre(c) {
  if (c.k) return; const a = c.geo.attributes.position.array, I = c.geo.index.array; let V = 0, x = 0, y = 0, z = 0, w = 0; const vol = (A, B, C) => (a[A] * (a[B + 1] * a[C + 2] - a[B + 2] * a[C + 1]) - a[A + 1] * (a[B] * a[C + 2] - a[B + 2] * a[C]) + a[A + 2] * (a[B] * a[C + 1] - a[B + 1] * a[C])) / 6;
  for (let i = 0; i < I.length; i += 3) { const A = I[i] * 3, B = I[i + 1] * 3, C = I[i + 2] * 3, v = vol(A, B, C); V += v; x += v * (a[A] + a[B] + a[C]) / 4; y += v * (a[A + 1] + a[B + 1] + a[C + 1]) / 4; z += v * (a[A + 2] + a[B + 2] + a[C + 2]) / 4; }
  if (V > 1e-7 && Math.hypot(x, y, z) / V < c.r) { x /= V; y /= V; z /= V; c.geo.translate(-x, -y, -z); c.c.x += x; c.c.y += y; c.c.z += z; const r = c.geo.attributes.rim; if (r) for (let i = 0; i < r.count; i++) if (r.getX(i) > 5) r.setXYZ(i, r.getX(i) + x, r.getY(i) + y, r.getZ(i) + z); }
  for (let i = 0; i < I.length; i += 3) { const A = I[i] * 3, B = I[i + 1] * 3, C = I[i + 2] * 3; for (let j = 0; j < 3; j++) w += vol(A, B, C) / 10 * (a[A + j] ** 2 + a[B + j] ** 2 + a[C + j] ** 2 + a[A + j] * a[B + j] + a[B + j] * a[C + j] + a[C + j] * a[A + j]); }
  let far = 0; for (let i = 0; i < a.length; i += 3) far = Math.max(far, Math.hypot(a[i], a[i + 1], a[i + 2])); c.r = far; c.k = clamp(V > 1e-7 ? w / V * 2 / 3 : 0, .12 * far * far, .5 * far * far); // c.k — насколько трудно его раскрутить
}
export function warm(K) { outline(K); if (K.letter === 'k') behead(K); K.parts.forEach((c) => { centre(c); hull(c); }); }

// Корона короля — отдельный кусок: когда он разбит, она отлетает сама (Crown). В модели она одно целое с половиной лица, поэтому этот обломок разрезаем по нижнему краю обода, а срез с обеих сторон закрываем изломом
const BROW = 1.698;
function behead(K) {
  const i = K.parts.reduce((a, c, k, l) => (c.c.y > l[a].c.y ? k : a), 0), c = K.parts[i], g = c.geo, A = g.attributes, I = g.index.array, y0 = BROW - c.c.y, names = ['position', 'uv', 'normal', 'rim'], sides = [0, 1].map(() => ({ v: names.map(() => []), ix: [[], []], at: new Map(), n: 0 })), cut = new Map(), key = (q) => `${Math.round(q[0] * 8192)},${Math.round(q[2] * 8192)}`;
  const read = (k) => names.map((n) => Array.from({ length: A[n].itemSize }, (_, j) => A[n].getComponent(k, j))), put = (S, v, id) => { if (id !== undefined && S.at.has(id)) return S.at.get(id); v.forEach((q, j) => S.v[j].push(...q)); if (id !== undefined) S.at.set(id, S.n); return S.n++; };
  for (const { start, count, materialIndex: m } of g.groups) for (let t = start; t < start + count; t += 3) {
    const id = [I[t], I[t + 1], I[t + 2]], up = id.map((k) => A.position.getY(k) >= y0);
    if (up[0] === up[1] && up[1] === up[2]) { const S = sides[+up[0]]; S.ix[m].push(...id.map((k) => put(S, read(k), k))); continue; }
    const V = id.map(read), poly = [[], []], on = []; for (let k = 0; k < 3; k++) { // треугольник поперёк среза: режем пополам
      const n = (k + 1) % 3; poly[+up[k]].push([V[k], id[k]]); if (up[k] === up[n]) continue; const a = V[k], b = V[n], f = (y0 - a[0][1]) / (b[0][1] - a[0][1]), q = a.map((x, j) => x.map((w, e) => w + (b[j][e] - w) * f)), e = `${Math.min(id[k], id[n])}:${Math.max(id[k], id[n])}`; q[0][1] = y0; for (const P of poly) P.push([q, e]); on.push([q, up[k]]);
    }
    poly.forEach((P, k) => { const S = sides[k], o = P.map(([v, e]) => put(S, v, e)); for (let j = 2; j < o.length; j++) S.ix[m].push(o[0], o[j - 1], o[j]); });
    const [a, b] = on[0][1] ? [on[0][0], on[1][0]] : [on[1][0], on[0][0]]; cut.set(key(a[0]), { a, b: key(b[0]), to: b }); // a — где край уходит вниз, b — где поднимается: края среза идут по кругу
  }
  while (cut.size) { // срез — замкнутый контур: веер от середины
    const loop = []; let k = cut.keys().next().value; for (let e = cut.get(k); e; e = cut.get(k)) { cut.delete(k); loop.push(e); k = e.b; } if (loop.length < 3) continue;
    const mid = [0, 1, 2].map((j) => loop.reduce((n, e) => n + e.a[0][j], 0) / loop.length); mid[1] = y0;
    for (const { a, to } of loop) { const p = a[0], q = to[0], h = Math.abs((p[0] - mid[0]) * (q[2] - mid[2]) - (p[2] - mid[2]) * (q[0] - mid[0])) / (Math.hypot(p[0] - q[0], p[2] - q[2]) || 1e-6), v = (at_, d) => [at_, a[1], [0, 0, 0], [d, 9, 9]], turn = (p[2] - mid[2]) * (q[0] - mid[0]) - (p[0] - mid[0]) * (q[2] - mid[2]) > 0; // rim: до края излома; turn — смотрит вверх
      sides.forEach((S, n) => { const o = [put(S, v(mid, h)), put(S, v(p, 0)), put(S, v(q, 0))]; S.ix[1].push(...((n === 0) === turn ? o : [o[0], o[2], o[1]])); }); }
  }
  const made = sides.map((S) => { const G = new T.BufferGeometry(); names.forEach((n, j) => { const src = A[n], u = src.normalized ? 65535 : 1, arr = u > 1 ? Uint16Array.from(S.v[j], (x) => Math.round(x * u)) : Float32Array.from(S.v[j]); G.setAttribute(n, new T.BufferAttribute(arr, src.itemSize, src.normalized)); });
    G.setIndex([...S.ix[0], ...S.ix[1]]); G.addGroup(0, S.ix[0].length, 0); G.addGroup(S.ix[0].length, S.ix[1].length, 1); const P = S.v[0]; let vol = 0; const ix = G.index.array; for (let t = 0; t < ix.length; t += 3) { const [a, b, d] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3]; vol += (P[a] * (P[b + 1] * P[d + 2] - P[b + 2] * P[d + 1]) - P[a + 1] * (P[b] * P[d + 2] - P[b + 2] * P[d]) + P[a + 2] * (P[b] * P[d + 1] - P[b + 1] * P[d])) / 6; }
    return { ...c, geo: G, c: c.c.clone(), vol }; });
  K.parts.splice(i, 1, ...made); K.crown = made[1]; g.dispose();
}

export class Rubble {
  // list — куски: sup — точки опоры на другие куски, on — на чём лежит, floor — когда касался пола; { m — модель, c — заготовка, vel, spin, late — когда оторвётся, f — когда рассыплется }
  constructor(stage, list, { rate, from, height, side, kind, wave, keep }) {
    Object.assign(this, { s: stage, list, rate, from, height, side, kind, wave, keep }); this.g = { position: from }; this.t = 0; this.heard = false; this.free = new Set(); this.axis = new Map();
    this.list = []; list.forEach((x) => this.add(x)); this.crown = null; // crown — корона короля, пока катится
  }
  add(x, rest = false) { const h = hull(x.c); Object.assign(x, { i: this.list.length, h, P: new Float32Array(h.length), r: x.c.r, k: x.c.k, on: [], sup: [], props: [], swept: 0, sc: 1, rest, low: rest, since: this.t, down: rest, still: 0, gone: false, knock: -1, home: x.m.position.clone(), bend: Math.random() < .5 ? -1 : 1 }); this.place(x); this.list.push(x); }
  // Устройство не успевает: мелкая половина кусков рассыпается, едва коснётся пола, остальные считаются реже. Сквозь статуи и пол по-прежнему никто не проходит
  ease() { this.easy = true; [...this.list].sort((a, b) => b.c.vol - a.c.vol).slice(Math.ceil(this.list.length * .55)).forEach((x) => { x.spare = true; }); }
  get apart() { return clamp((this.t - HOLD) / .07, 0, 1); } // куски разошлись: трещин больше не видно
  kill() { if (this.crown) this.s.scene.remove(this.crown.m); this.list.forEach((x) => this.s.scene.remove(x.m)); this.s.debris.delete(this); this.s.fallen.delete(this); this.s.shadows = true; }
  lie() { this.s.debris.delete(this); this.s.fallen.add(this); this.s.shadows = true; } // keep: куски павшего короля не рассыпаются. Улеглись — больше не считаем, лежат до новой партии (Gather) или пока доску не расставят заново

  // Крайние точки на своих местах
  place(x) {
    const { h, P } = x, p = x.m.position, q = x.m.quaternion, k = x.sc; let lo = 1e9, hi = -1e9;
    for (let i = 0; i < h.length; i += 3) {
      const a = h[i] * k, b = h[i + 1] * k, c = h[i + 2] * k, tx = 2 * (q.y * c - q.z * b), ty = 2 * (q.z * a - q.x * c), tz = 2 * (q.x * b - q.y * a);
      P[i] = p.x + a + q.w * tx + q.y * tz - q.z * ty; const y = P[i + 1] = p.y + b + q.w * ty + q.z * tx - q.x * tz; P[i + 2] = p.z + c + q.w * tz + q.x * ty - q.y * tx; if (y < lo) lo = y; if (y > hi) hi = y;
    }
    x.lo = lo; x.hi = hi;
  }
  shift(x, a, b, c) { const p = x.m.position; p.x += a; p.y += b; p.z += c; const P = x.P; for (let i = 0; i < P.length; i += 3) { P[i] += a; P[i + 1] += b; P[i + 2] += c; } x.lo += b; x.hi += b; }
  // Касается ли кусок пола: насколько ушёл вниз (up) и середина опоры (x, z). Точка под самым краем доски или ступени — это борт: выталкиваем вбок (side)
  base(x, eps = .010) {
    const P = x.P, D = this.D || (this.D = new Float32Array(400)); let up = -1e9, side = 0, a = 0, c = 0, n = 0;
    for (let i = 0; i < P.length; i += 3) { const k = shelf(P[i], P[i + 2]); let d = tops[k] - P[i + 1]; if (k < 3 && d > .004) { const out = edges[k] - Math.max(Math.abs(P[i]), Math.abs(P[i + 2])); if (out < d && out < .2) { side = Math.max(side, out + .002); d = -1e9; } } D[i / 3] = d; if (d > up) up = d; }
    let ex = 0, ez = 0, ed = -1e9; const rim = this.rim || (this.rim = []); rim.length = 0; if (x.lo < 0) for (let e = 0; e < 3; e++) { // кусок лежит поперёк края: ищем, где край его подпирает
      if (x.lo >= tops[e]) continue; const O = (i) => Math.max(Math.abs(P[i]), Math.abs(P[i + 2])); for (let i = 0; i < P.length; i += 3) { const oi = O(i); if (oi >= edges[e] || P[i + 1] < tops[e]) continue; for (let j = 0; j < P.length; j += 3) { const oj = O(j); if (oj <= edges[e] || P[j + 1] >= tops[e]) continue; const k = (edges[e] - oi) / (oj - oi), d = tops[e] - P[i + 1] - (P[j + 1] - P[i + 1]) * k, X = P[i] + (P[j] - P[i]) * k, Z = P[i + 2] + (P[j + 2] - P[i + 2]) * k; rim.push(d, X, Z); if (d > ed) { ed = d; ex = X; ez = Z; } } }
    }
    if (ed > up) up = ed; for (let i = 0; i < P.length; i += 3) if (D[i / 3] > up - eps) { a += P[i]; c += P[i + 2]; n++; } if (ed > up - eps) { a += ex; c += ez; n++; }
    return { up, side, x: a / n, z: c / n };
  }
  // Удар в точке (rx, ry, rz) от середины куска, нормаль (nx, ny, nz), (vx, vy, vz) — скорость того, обо что ударился. Возвращает силу удара
  strike(x, rx, ry, rz, nx, ny, nz, e, vx = 0, vy = 0, vz = 0) {
    const v = x.vel, w = x.spin, ux = v.x + w.y * rz - w.z * ry - vx, uy = v.y + w.z * rx - w.x * rz - vy, uz = v.z + w.x * ry - w.y * rx - vz, un = ux * nx + uy * ny + uz * nz; if (un >= 0) return 0;
    const lever = (a, b, c) => (ry * c - rz * b) ** 2 + (rz * a - rx * c) ** 2 + (rx * b - ry * a) ** 2, j = -(1 + (un < -.8 ? e : 0)) * un / (1 + lever(nx, ny, nz) / x.k);
    let tx = ux - un * nx, ty = uy - un * ny, tz = uz - un * nz; const ut = Math.hypot(tx, ty, tz); let f = 0; if (ut > 1e-4) { tx /= ut; ty /= ut; tz /= ut; f = Math.min(RUB * j, ut / (1 + lever(tx, ty, tz) / x.k)); }
    const jx = nx * j - tx * f, jy = ny * j - ty * f, jz = nz * j - tz * f; v.x += jx; v.y += jy; v.z += jz; w.x += (ry * jz - rz * jy) / x.k; w.y += (rz * jx - rx * jz) / x.k; w.z += (rx * jy - ry * jx) / x.k; return -un;
  }

  step(dt) {
    const s = this.s; dt = Math.min(dt, .04 * Math.max(1, s.beat)) * this.rate; if (!(dt > 0)) return; this.t += dt; s.shadows = true; if (this.crown) this.crown.step(dt / this.rate);
    const obs = []; let fast = 0; for (const x of this.list) if (!x.gone && !x.rest) fast = Math.max(fast, x.vel.length()); const n = Math.min(14, Math.max(1, Math.ceil(dt / (this.easy ? .017 : .011)), Math.ceil(fast * dt / STEP))), h = dt / n, skip = this.easy ? n : fast < 1.5 ? 1 : Math.ceil(n / 3); // путь быстрого куска проверяем чаще: статую он не проскочит
    for (const p of s.all) { const g = p.g.position, w = p.was || g, d = [g.x - w.x, g.y - w.y, g.z - w.z], sp = Math.hypot(d[0], d[2]) / dt; obs.push({ p, K: p.K, x: w.x, y: w.y, z: w.z, d, sp, fx: sp ? d[0] / dt / sp : 0, fz: sp ? d[2] / dt / sp : 0, max: (outline(p.K), p.K.widest), ...lean(p.g.quaternion) }); }
    if (this.t < HOLD) { // трещины: куски чуть расходятся на месте, при wave — сперва там, куда пришёлся удар. Кого задел чужой постамент (в замахе фигура подаётся вперёд), того он сразу отодвигает
      const u = this.t / HOLD, m = new V3(); for (const x of this.list) { const c = this.wave ? Math.min(.6, x.late * 7) : 0, k = clamp((u - c) / (1 - c), 0, 1) * .03; x.m.position.copy(x.home).addScaledVector(m.copy(x.home).sub(this.from).setY((x.home.y - this.height / 2) * .6), k); this.place(x); for (const o of obs) { const q = this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x); if (q) { const d = Math.min(q.pen, .09); x.home.x += q.nx * d; x.home.z += q.nz * d; this.shift(x, q.nx * d, 0, q.nz * d); } } } return;
    }
    for (const x of this.list) if (this.t < HOLD + x.late && obs.some((o) => (o.sp > .05 || o.d[1] > 1e-4) && this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x))) x.late = 0; // сквозь него уже идут — пора отрываться
    const live = this.list.filter((x) => !x.gone && this.t >= HOLD + x.late); // волна идёт от места удара: дальние куски отрываются позже
    for (const x of live) { const p = x.m.position, far = x.r + .12 + (x.vel.length() + .4) * dt; x.near = obs.filter((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.max + far + Math.hypot(o.d[0], o.d[2]) + (o.tilt ? o.K.height * o.tilt : 0)); }
    for (let i = 1; i <= n; i++) {
      for (const o of obs) { o.x += o.d[0] / n; o.y += o.d[1] / n; o.z += o.d[2] / n; }
      for (const x of live) if (!x.rest) this.move(x, h);
      if (i % skip === 0 || i === n) this.pairs(live, h * skip);
      for (const x of live) { x.props.length = 0; for (const o of x.near) if (!x.gone) this.wall(x, o, h, dt); }
      for (const x of live) if (!x.gone && !x.rest) this.settle(x, h);
    }
    for (const x of live) if (!x.gone) this.squeeze(x, x.near);
    for (const x of live) if (x.rest && !x.dust && x.on.some((y) => y.gone || y.dust || (!y.rest && y.vel.lengthSq() > .06))) { // опору забрали: устоит без неё — лежит дальше, нет — падает
      x.on = x.on.filter((y) => !y.gone && !y.dust); x.sup = x.sup.filter((q) => !q.y || x.on.includes(q.y)); if (this.firm(x) < .1) { x.rest = false; x.still = 0; }
    }
    for (const x of this.list) { // под конец обломок рассыпается в пыль там, где лежит
      if (this.keep && !x.dust && !(x.spare && x.down)) continue;
      if (x.spare && !x.gone && !x.dust && x.down) x.f = Math.min(x.f, this.t); else if (x.gone || this.t < x.f) continue; else if (!x.dust && this.t < LAST && (!x.rest || this.t < x.since + .2 || this.list.some((y) => !y.gone && !y.dust && y.sup.some((q) => q.y === x)))) { x.f = this.t; continue; } // ещё катится или на нём лежат: куча рассыпается сверху вниз
      const k = clamp((this.t - x.f) / FADE, 0, 1); if (!x.dust) { x.dust = 1; s.puff(x.m.position.clone().setY(x.lo), x.r * .5, .2 + x.r, 2, .55); this.grit(x, 3 + Math.round(x.r * 14)); }
      const lo = x.lo; x.sc = 1 - k * k * .98; x.m.scale.setScalar(x.sc); this.place(x); if (x.rest && x.low) { for (let i = 0; i < 3; i++) this.shift(x, 0, this.base(x).up, 0); if (x.deep === undefined) x.deep = this.brink(x) / x.sc; if (x.deep) this.shift(x, 0, x.deep * x.sc * Math.min(1, k * 5), 0); } else this.shift(x, 0, lo - x.lo, 0); // низ остаётся на полу, у края доски — на краю
      if (k === 1) this.lose(x);
    }
    if (this.keep) { if (!this.crown && (this.t > LIFE + 1 || this.list.every((x) => x.gone || (x.rest && !x.dust)))) this.lie(); } else if (this.t > LIFE || this.list.every((x) => x.gone)) this.kill();
  }
  // Кусок поперёк края доски или ступени помоста: насколько край врезался в настоящую его форму. base считает по крайним точкам, у угла доски этого мало
  brink(x) {
    const A = x.c.geo.attributes.position, m = x.m, p = new T.Vector3(), q = []; let up = 0;
    for (const [e, E] of edges.entries()) { const H = tops[e]; if (x.lo > H + .03 || x.hi < H || Math.max(Math.abs(m.position.x), Math.abs(m.position.z)) + x.r < E) continue; const a = [], b = [];
      if (!q.length) { m.updateMatrix(); for (let i = 0; i < A.count; i++) { p.fromBufferAttribute(A, i).applyMatrix4(m.matrix); q.push(Math.max(Math.abs(p.x), Math.abs(p.z)), p.y); } }
      for (let i = 0; i < q.length; i += 2) { if (q[i] < E && q[i + 1] >= H) a.push(q[i], q[i + 1] - H); else if (q[i] > E && q[i + 1] < H) b.push(q[i], q[i + 1] - H); else if (q[i] < E - .018 && q[i] > (edges[e - 1] || 0)) up = Math.max(up, H - q[i + 1]); } // угол куска под самой ступенью
      if (a.length * b.length < 4e5) for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) up = Math.max(up, -a[i + 1] - (b[j + 1] - a[i + 1]) * (E - a[i]) / (b[j] - a[i])); } return clamp(up - .005, 0, .05);
  }
  lose(x) { x.gone = true; x.m.visible = false; this.s.scene.remove(x.m); }

  // Полёт и касание пола: удар в точке касания, поэтому кусок кувыркается, переваливается и ложится
  move(x, h) {
    const m = x.m, p = m.position, v = x.vel, w = x.spin; v.y -= GR * h; const sp = w.length(); if (sp > 16) w.multiplyScalar(16 / sp);
    p.addScaledVector(v, h); if (sp > .001) m.quaternion.premultiply(Q.setFromAxisAngle(E.copy(w).divideScalar(sp), sp * h)).normalize(); this.place(x);
    if (x.lo > .002) return;
    let b = this.base(x); if (b.side) { const X = Math.abs(p.x) > Math.abs(p.z), sg = Math.sign(X ? p.x : p.z); this.shift(x, X ? sg * b.side : 0, 0, X ? 0 : sg * b.side); this.strike(x, X ? -sg * x.r * .5 : 0, 0, X ? 0 : -sg * x.r * .5, X ? sg : 0, 0, X ? 0 : sg, BOUNCE); b = this.base(x); }
    if (b.up < -.002) return;
    this.shift(x, 0, b.up, 0); let hit = this.strike(x, b.x - p.x, x.lo - p.y, b.z - p.z, 0, 1, 0, BOUNCE); // сначала вся опора разом, потом каждая её точка: грань ложится ровно, а не качается
    const P = x.P, on = []; for (let i = 0; i < P.length && on.length < 8; i += 3) if (this.D[i / 3] > b.up - .010) on.push(i); if (on.length > 1) for (let k = 0; k < 2; k++) for (const i of on) this.strike(x, P[i] - p.x, P[i + 1] - p.y, P[i + 2] - p.z, 0, 1, 0, 0);
    if (hit > 1.1) { if (!this.heard) { this.heard = true; this.s.emit('fall', this); } this.noise(x, 'clatter', hit * Math.cbrt(x.c.vol) * 1.6, 0); }
    x.legs = [b.x - p.x, x.lo - p.y, b.z - p.z]; for (const i of on) x.legs.push(P[i] - p.x, P[i + 1] - p.y, P[i + 2] - p.z); x.down = true; x.floor = this.t;
  }

  // Опора куска — точки пола и других кусков под ним. Насколько он устойчив: запас от центра тяжести до края опоры к его высоте; this.dir — куда он завалится
  firm(x) {
    const p = x.m.position, P = x.P, A = []; if (x.floor === this.t || (x.rest && x.low)) { const { up } = this.base(x); for (let i = 0; i < P.length; i += 3) if (this.D[i / 3] > up - .012) A.push(P[i] - p.x, P[i + 2] - p.z); for (let i = 0; i < this.rim.length; i += 3) if (this.rim[i] > up - .012) A.push(this.rim[i + 1] - p.x, this.rim[i + 2] - p.z); } for (const q of x.sup) A.push(q.x - p.x, q.z - p.z);
    if (!A.length) return -1; let m = 1e9; for (let k = 0; k < 16; k++) { const c = Math.cos(k * TURN / 16), z = Math.sin(k * TURN / 16); let e = -1e9; for (let i = 0; i < A.length; i += 2) e = Math.max(e, A[i] * c + A[i + 1] * z); if (e < m) { m = e; this.dx = c; this.dz = z; } } return m / Math.max(.02, p.y - x.lo);
  }
  // Кусок на опоре: стоит на ребре или на углу — заваливается дальше, лёг гранью — замирает. Скорость гасят удары и трение о пол. tired — под конец ждём покоя меньше
  settle(x, h) {
    const v = x.vel, w = x.spin, on = x.floor === this.t || x.sup.length; if (!on) return;
    const f = this.firm(x), tired = clamp(this.t - 1.8, 0, 1);
    const more = x.swept < (x.sup.length ? .8 : 1.6); if (f < FIRM && more) { x.swept += h; const a = w.x * this.dz - w.z * this.dx; if (a < 2.4) { const g = Math.min(2.4 - a, 34 * h); w.x += this.dz * g; w.z -= this.dx * g; } } // подталкиваем туда, куда ближе упасть
    const p = x.m.position, o = x.m.quaternion; if (!x.mark || x.mark.distanceToSquared(p) > 1.5e-4 || Math.abs(x.turn.dot(o)) < .9992) { (x.mark || (x.mark = new V3())).copy(p); (x.turn || (x.turn = new Q4())).copy(o); x.still = 0; return; } // сдвинулся или повернулся — ещё не лежит
    x.still += h; if (f < FIRM && more) return; if (x.still < (f > .06 ? .1 : .25 - .1 * tired)) return; // стоит на ребре — ждём, пока завалится; зажат соседями и не падает — тоже лежит
    x.rest = true; x.since = this.t; x.low = x.floor === this.t; v.set(0, 0, 0); w.set(0, 0, 0); x.on = [...new Set(x.sup.map((s) => s.y))].filter(Boolean);
  }

  // Куски друг с другом. Направление, по которому они разделяются, ищем спуском от прошлого раза: так плоский кусок ложится на другой вплотную, а не висит над ним.
  // В статуе они прилегают вплотную, поэтому пара сталкивается только после того, как однажды разошлась
  gap(a, b, d, n) {
    let best = 1e9, bx = 0, by = 0, bz = 0; const P = a.P, R = b.P; let { x, y, z } = d;
    for (let t = 0; t < n; t++) {
      let A = -1e9, B = 1e9, i = 0, j = 0; for (let k = 0; k < P.length; k += 3) { const q = P[k] * x + P[k + 1] * y + P[k + 2] * z; if (q > A) { A = q; i = k; } } for (let k = 0; k < R.length; k += 3) { const q = R[k] * x + R[k + 1] * y + R[k + 2] * z; if (q < B) { B = q; j = k; } }
      const pen = A - B; if (pen < best) { best = pen; bx = x; by = y; bz = z; } if (pen < -.010) break;
      const ex = P[i] - R[j], ey = P[i + 1] - R[j + 1], ez = P[i + 2] - R[j + 2], tx = ex - pen * x, ty = ey - pen * y, tz = ez - pen * z, l = Math.hypot(tx, ty, tz); if (l < 1e-5) break; const g = .5 / (1 + t * .7) / l * Math.min(1, l * 6); x -= tx * g; y -= ty * g; z -= tz * g; const m = Math.hypot(x, y, z); x /= m; y /= m; z /= m;
    }
    d.x = bx; d.y = by; d.z = bz; return best;
  }
  pairs(l, h) {
    const C = []; for (const x of l) if (!x.rest) x.sup.length = 0;
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = l[i], b = l[j]; if (a.gone || b.gone || (a.rest && b.rest) || a.dust || b.dust || a.spare || b.spare) continue;
      const p = a.m.position, q = b.m.position, dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, L = Math.hypot(dx, dy, dz), key = a.i * 64 + b.i; if (L > a.r + b.r) { this.free.add(key); this.axis.delete(key); continue; } if (L < .01) continue; if (!this.free.has(key) && this.t > .7) this.free.add(key);
      let d = this.axis.get(key), n = 3; if (!d) { this.axis.set(key, d = { x: dx / L, y: dy / L, z: dz / L }); n = 7; } let pen = this.gap(a, b, d, n) + SLOP; if (pen > .010) { // залезли заметно: направление могло устареть, ищем заново с разных сторон
        const H = Math.hypot(dx, dz) || 1; for (const o of [{ x: dx / L, y: dy / L, z: dz / L }, { x: dx / H * .1, y: dy < 0 ? -.995 : .995, z: dz / H * .1 }, { x: dx / H * .995, y: dy < 0 ? -.1 : .1, z: dz / H * .995 }]) { const q = this.gap(a, b, o, 8) + SLOP; if (q < pen) { pen = q; d.x = o.x; d.y = o.y; d.z = o.z; } }
      } if (pen < 0) this.free.add(key); if (pen < -.003 || !this.free.has(key)) continue; // чуть разошлись — всё ещё касаются: иначе касание мигает и куча дрожит
      const { x: nx, y: ny, z: nz } = d, F = touch(this.face(a, nx, ny, nz, 1), this.face(b, nx, ny, nz, -1), nx, ny, nz);
      const un = this.meet(a, b, nx, ny, nz, F.x - p.x, F.y - p.y, F.z - p.z, F.x - q.x, F.y - q.y, F.z - q.z, 0, 0);
      if (un < -1 || pen > .03) { if (a.rest) { a.rest = false; a.still = 0; } if (b.rest) { b.rest = false; b.still = 0; } } const ia = a.rest ? 0 : 1 / a.c.vol, ib = b.rest ? 0 : 1 / b.c.vol, wa = ia / (ia + ib), m = clamp(pen * .4, 0, 1.6 * h); if (m) this.shift(a, -nx * m * wa, -ny * m * wa, -nz * m * wa); if (m) this.shift(b, nx * m * (1 - wa), ny * m * (1 - wa), nz * m * (1 - wa));
      this.meet(a, b, nx, ny, nz, F.x - p.x, F.y - p.y, F.z - p.z, F.x - q.x, F.y - q.y, F.z - q.z, 1, BOUNCE);
      const every = Math.max(1, F.at.length / 12); for (let e = 0; e < F.at.length / 3; e += every) { const o = Math.floor(e) * 3, X = F.at[o], Y = F.at[o + 1], Z = F.at[o + 2]; C.push([a, b, nx, ny, nz, X - p.x, Y - p.y, Z - p.z, X - q.x, Y - q.y, Z - q.z]); if (ny > -.35 && !b.rest) b.sup.push({ x: X, z: Z, y: a }); if (ny < .35 && !a.rest) a.sup.push({ x: X, z: Z, y: b }); } // лежит сверху или прислонился сбоку
    }
    if (C.length) for (let k = this.easy ? 2 : 0; k < 4; k++) { for (const c of C) this.meet(...c, 1, 0); for (const x of l) if (!x.rest) { this.prop(x); if (x.floor === this.t && x.legs) for (let i = 0; i < x.legs.length; i += 3) this.strike(x, x.legs[i], x.legs[i + 1], x.legs[i + 2], 0, 1, 0, 0); } } // стопка: давление расходится по всем касаниям
  }
  // Встреча двух кусков в точке: (ax…) — от середины первого, (ox…) — от середины второго. Возвращает скорость сближения, go — обменяться импульсом
  meet(a, b, nx, ny, nz, ax, ay, az, ox, oy, oz, go, e) {
    const v = a.vel, w = b.vel, s = a.spin, t = b.spin, ux = w.x + t.y * oz - t.z * oy - v.x - s.y * az + s.z * ay, uy = w.y + t.z * ox - t.x * oz - v.y - s.z * ax + s.x * az, uz = w.z + t.x * oy - t.y * ox - v.z - s.x * ay + s.y * ax, un = ux * nx + uy * ny + uz * nz; if (!go || un >= 0) return un;
    const ia = a.rest ? 0 : 1 / a.c.vol, ib = b.rest ? 0 : 1 / b.c.vol; if (!(ia + ib)) return un; const lev = (X, Y, Z, x, y, z) => (Y * z - Z * y) ** 2 + (Z * x - X * z) ** 2 + (X * y - Y * x) ** 2, inv = (x, y, z) => ia * (1 + lev(ax, ay, az, x, y, z) / a.k) + ib * (1 + lev(ox, oy, oz, x, y, z) / b.k), J = -(1 + (un < -.8 ? e : 0)) * un / inv(nx, ny, nz);
    let tx = ux - un * nx, ty = uy - un * ny, tz = uz - un * nz; const ut = Math.hypot(tx, ty, tz); let f = 0; if (ut > 1e-4) { tx /= ut; ty /= ut; tz /= ut; f = Math.min(RUB * J, ut / inv(tx, ty, tz)); }
    const jx = nx * J - tx * f, jy = ny * J - ty * f, jz = nz * J - tz * f, push = (x, c, X, Y, Z) => { x.vel.x += jx * c; x.vel.y += jy * c; x.vel.z += jz * c; x.spin.x += (Y * jz - Z * jy) * c / x.k; x.spin.y += (Z * jx - X * jz) * c / x.k; x.spin.z += (X * jy - Y * jx) * c / x.k; }; if (ia) push(a, -ia, ax, ay, az); if (ib) push(b, ib, ox, oy, oz); return un;
  }
  // Крайние точки куска по направлению: вершина, ребро или грань
  face(x, nx, ny, nz, sg) { const P = x.P, at = []; let m = -1e9; for (let i = 0; i < P.length; i += 3) m = Math.max(m, sg * (P[i] * nx + P[i + 1] * ny + P[i + 2] * nz)); for (let i = 0; i < P.length; i += 3) if (sg * (P[i] * nx + P[i + 1] * ny + P[i + 2] * nz) > m - .012) at.push(P[i], P[i + 1], P[i + 2]); return at; }

  noise(x, what, a, gap = .1) { if (this.t < x.knock) return; x.knock = this.t + gap; this.s.emit(what, { kind: this.kind, side: this.side, g: x.m }, clamp(a, 0, 1)); }

  // Насколько кусок залез в статую по направлению (nx, nz) от её середины (cx, cz); radius — ширина статуи с этой стороны. Место касания остаётся в this.c
  over(x, cx, cz, nx, nz, radius) { let s = 1e9; const P = x.P; for (let i = 0; i < P.length; i += 3) { const v = (P[i] - cx) * nx + (P[i + 2] - cz) * nz; if (v < s) { s = v; this.c = i; } } return radius + GAP - s; }

  prop(x) { const q = x.props; for (let i = 0; i < q.length; i += 5) this.strike(x, q[i], q[i + 1], q[i + 2], q[i + 3], 0, q[i + 4], 0); }
  // Статуя, даже спрятанная на время кадра: стоящая — препятствие, от неё кусок отлетает; движущаяся расталкивает: кусок уходит вбок и катится перед постаментом
  wall(x, o, h, dt) {
    const p = x.m.position, y0 = o.y, H = o.K.height; if (x.lo > y0 + H) return; const at = clamp(p.y - y0, 0, H), cx = o.x + o.tx * at, cz = o.z + o.tz * at; let dx = p.x - cx, dz = p.z - cz, L = Math.hypot(dx, dz); if (L > o.max + x.r + .1) return;
    if (x.hi < y0) { // над куском опускается постамент: воздух и пыль выносят обломки из-под него раньше, чем он встанет
      if (!(o.d[1] < -1e-4 && y0 > .01)) return; const left = y0 / (-o.d[1] / dt); if (left > .15) return; if (L < .02) { dx = x.bend; dz = .3; L = Math.hypot(dx, dz); } const nx = dx / L, nz = dz / L, pen = this.over(x, cx, cz, nx, nz, wide(o.K, 0, x.hi - x.lo)); if (pen <= 0) return;
      const v = pen / Math.max(left, .03), was = x.vel.x * nx + x.vel.z * nz; if (was < v) { x.vel.x += nx * (v - was); x.vel.z += nz * (v - was); x.rest = false; } return;
    }
    if (L < .02) { dx = x.bend * -o.fz + .01; dz = x.bend * o.fx + .01; L = Math.hypot(dx, dz); } let nx = dx / L, nz = dz / L; const a = Math.atan2(dz, dx) + o.yaw, half = L > x.r ? Math.asin(x.r / L) : 9, radius = wide(o.K, x.lo - y0, x.hi - y0, a, half); if (!radius) return;
    let pen = this.over(x, cx, cz, nx, nz, radius); const moves = o.sp > .05 || Math.abs(o.d[1]) > 1e-4, leans = !moves && x.down; if (pen <= (leans ? -.006 : 0) || (x.rest && pen < .004)) return;
    if (leans) { // улёгся рядом или прислонился к стоящей: она держит его, как стена, трение не даёт сползать. Опора — только точки, которые вправду у камня: силуэт грубее статуи
      const P = x.P, s = radius + GAP - pen; let n = 0; for (let i = 0; i < P.length && n < 6; i += 3) if ((P[i] - cx) * nx + (P[i + 2] - cz) * nz < s + .012) { const y = P[i + 1] - y0, X = P[i] - cx, Z = P[i + 2] - cz; if (Math.hypot(X, Z) - wide(o.K, y - .03, y + .03, Math.atan2(Z, X) + o.yaw, .13) > .035) continue; n++; x.sup.push({ x: P[i], z: P[i + 2], y: null }); x.props.push(P[i] - p.x, P[i + 1] - p.y, P[i + 2] - p.z, nx, nz); }
      if (pen > 0) this.shift(x, nx * Math.min(pen, 3 * h), 0, nz * Math.min(pen, 3 * h)); if (!n) { const v = x.vel.x * nx + x.vel.z * nz; if (v < 0) { x.vel.x -= nx * v; x.vel.z -= nz * v; } } this.prop(x); if (pen > .012) { x.rest = false; x.still = 0; } return;
    }
    if (x.r < SMALL && o.sp > .05) { this.crush(x); return; }
    const c = this.c, big = Math.cbrt(x.c.vol), ry = x.P[c + 1] - p.y;
    if (!moves) { // стоящая: удар туда, где кусок её коснулся. Плечи и шлем покатые — нормаль по силуэту
      const hc = clamp(x.P[c + 1] - y0, 0, H), dh = H / BINS, up = wide(o.K, hc + dh, hc + dh, a, half), lo = wide(o.K, hc - dh, hc - dh, a, half), slope = clamp((lo - up) / (2 * dh), -.6, 1.6);
      let top = 0; if (x.vel.y < 0) { let b = clamp(Math.floor((x.hi - y0) / dh), 0, BINS - 1); while (b > 0 && wide(o.K, (b + .5) * dh, (b + .5) * dh, a, half) < radius - pen + .02) b--; top = y0 + (b + 1) * dh - x.lo; }
      const above = top > 0 && top < pen && top < .2, ny = above ? 2 : slope, l = Math.hypot(1, ny); if (above) this.shift(x, 0, top, 0); else this.shift(x, nx * Math.min(pen, .05), 0, nz * Math.min(pen, .05)); // упал сверху — соскальзывает, а не проваливается внутрь
      const hit = this.strike(x, x.P[c] - p.x, ry, x.P[c + 2] - p.z, nx / l, ny / l, nz / l, BOUNCE), side = x.vel.x * nx + x.vel.z * nz; if (side < .35) { x.vel.x += nx * (.35 - side); x.vel.z += nz * (.35 - side); }
      if (hit > .7) { this.noise(x, 'clatter', hit * big * 1.8); if (hit > 1.4 && this.t > (x.puffed || 0)) { x.puffed = this.t + .3; E.set(x.P[c], x.P[c + 1], x.P[c + 2]); this.s.puff(E, .04, .16 + big * .5, 1 + Math.round(big * 3), .35); this.s.crumbs(E, 2 + Math.round(big * 12), this.side, .03, .03); } }
      return;
    }
    if (o.sp > .05) { // едет прямо на кусок — отодвигает его в сторону, а не гонит перед собой
      const f = nx * o.fx + nz * o.fz; if (f > .3) { const side = nx * -o.fz + nz * o.fx, k = (Math.abs(side) > .04 ? Math.sign(side) : x.bend) * .8 * f; nx += -o.fz * k; nz += o.fx * k; const l = Math.hypot(nx, nz); nx /= l; nz /= l; pen = this.over(x, cx, cz, nx, nz, radius); if (pen <= 0) return; }
    }
    this.shift(x, nx * pen, 0, nz * pen);
    const on = Math.max(0, (o.d[0] * nx + o.d[2] * nz) / dt), vn = x.vel.x * nx + x.vel.z * nz; if (vn < on * 1.1) { const g = on * 1.1 - vn; x.vel.x += nx * g; x.vel.z += nz * g; x.vel.y += Math.min(.5, on * .25); this.noise(x, 'shove', big * (1 + on), .25); }
    x.rest = false; x.still = 0;
  }

  // Куда и на сколько вытолкнуть кусок из статуи; снаружи — null
  out(o, x) {
    const p = x.m.position, at = clamp(p.y - o.y, 0, o.K.height), cx = o.x + o.tx * at, cz = o.z + o.tz * at, dx = p.x - cx, dz = p.z - cz, L = Math.hypot(dx, dz); if (L > o.max + x.r || x.lo > o.y + o.K.height || x.hi < o.y) return null;
    const radius = wide(o.K, x.lo - o.y, x.hi - o.y, Math.atan2(dz, dx) + o.yaw, L > x.r ? Math.asin(x.r / L) : 9), nx = L > .02 ? dx / L : 1, nz = L > .02 ? dz / L : 0, pen = radius ? this.over(x, cx, cz, nx, nz, radius) - GAP : 0; return pen > .004 ? { pen, nx, nz } : null;
  }

  // Последняя проверка перед кадром: кусок всё ещё в статуе — выталкиваем совсем, а если за ним другая статуя, он рассыпается
  squeeze(x, near) {
    for (let k = 0; k < 3; k++) {
      let worst = null; for (const o of near) {
        if (!(o.sp > .05 || Math.abs(o.d[1]) > 1e-4) && !x.down) continue; // летящий мимо стоящей отскочит сам
        const q = this.out(o, x); if (q && (!worst || q.pen > worst.pen)) worst = q;
      }
      if (!worst) return; if (k === 2 || worst.pen > .3) break; this.shift(x, worst.nx * (worst.pen + .002), 0, worst.nz * (worst.pen + .002)); x.rest = false;
    }
    this.crush(x);
  }
  // Раздавлен: облако пыли, крошка и хруст
  crush(x) { const s = this.s, big = clamp(Math.cbrt(x.c.vol) * 3.2, .15, 1); this.lose(x); s.puff(x.m.position.clone().setY(x.lo), .08 + .16 * big, .22 + .4 * big, 1 + Math.round(3 * big), .5); this.grit(x, 3 + Math.round(13 * big)); s.emit('crush', { kind: this.kind, side: this.side, g: x.m }, big); }
  grit(x, n) { const p = x.m.position; this.s.crumbs(p, n, this.side, x.r * .6, Math.max(.02, p.y - x.lo)); }
  // Тень-пятно под куском, как под фигурой: чем он выше, тем слабее. put(место, размер)
  spots(put) {
    for (const x of this.crown ? [...this.list, this.crown.x] : this.list) {
      if (x.gone || x.r < .1) continue; const p = x.m.position, g = ground(p.x, p.z), k = clamp(1 - (x.lo - g) * 7, 0, 1); if (k < .05) continue;
      const P = x.P; let n = 0, X = 0, Z = 0, a = 0, b = 0, c = 0; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < x.lo + .2) { n++; X += P[i]; Z += P[i + 2]; } if (!n) continue; X /= n; Z /= n;
      for (let i = 0; i < P.length; i += 3) if (P[i + 1] < x.lo + .2) { const u = P[i] - X, v = P[i + 2] - Z; a += u * u; b += u * v; c += v * v; }
      const w = Math.atan2(2 * b, a - c) / 2, C = Math.cos(w), Y = Math.sin(w); let u0 = 9, u1 = -9, v0 = 9, v1 = -9; // след куска на полу: вдоль и поперёк
      for (let i = 0; i < P.length; i += 3) if (P[i + 1] < x.lo + .2) { const u = (P[i] - X) * C + (P[i + 2] - Z) * Y, v = (P[i + 2] - Z) * C - (P[i] - X) * Y; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2; put(E.set(X + u * C - v * Y, g + .002, Z + u * Y + v * C), k * Math.max(.04, (u1 - u0) / 2), k * Math.max(.04, (v1 - v0) / 2), -w);
    }
  }
  // Конь приземлился: ближние обломки подпрыгивают и отлетают
  quake(g, r) { for (const x of this.list) { if (x.gone || !x.down) continue; const p = x.m.position, dx = p.x - g.x, dz = p.z - g.z, L = Math.hypot(dx, dz) || 1, k = clamp(1.25 - L / r, 0, 1); if (!k) continue; x.vel.x += dx / L * 1.1 * k; x.vel.z += dz / L * 1.1 * k; x.vel.y += 1.5 * k; x.spin.set(dz / L * 5 * k, x.bend * k, -dx / L * 5 * k); x.rest = false; } }
}
const Q = new Q4(), E = new V3();

// Корона павшего короля: подлетает, дважды подпрыгивает, катится на ребре и ложится ободом вниз. Дорогу (way — точки на полу) выбирает сцена, обходя статуи; здесь только движение.
// Оно заранее известно целиком, поэтому корона ляжет ровно там, где её видно. Улеглась — дальше это обычный лежащий кусок, из него король потом и соберётся
const HOOP = .142, HOPS = [[.44, .52], [.24, .13], [.13, .04]]; // радиус, на котором катится; прыжки: сколько длится, как высоко
export class Crown {
  constructor(heap, c, m, way) {
    Object.assign(this, { heap, c, m, h: hull(c), t: 0, hop: 0, tick: 0 }); this.P = new Float32Array(this.h.length); this.x = { c, m, h: this.h, P: this.P, r: c.r, sc: 1, lo: 0, hi: 0 };
    this.way = way; this.len = [0]; for (let i = 1; i < way.length; i++) this.len.push(this.len[i - 1] + way[i].distanceTo(way[i - 1])); this.L = this.len.at(-1); this.T = clamp(.85 + .17 * this.L, 1, 2.1); // T — сколько катится
    this.mid = new V3(0, BROW + .055, -.028).sub(c.c); this.from = { p: m.position.clone().add(this.mid.clone().applyQuaternion(m.quaternion)), q: m.quaternion.clone() }; this.axis = null; this.done = false;
  }
  along(s, to) { let i = 1; while (i < this.len.length - 1 && this.len[i] < s) i++; return to.lerpVectors(this.way[i - 1], this.way[i], clamp((s - this.len[i - 1]) / (this.len[i] - this.len[i - 1] || 1), 0, 1)); }
  step(dt) {
    if (this.done) return; const s = this.heap.s, t = (this.t += dt), u = clamp(t / this.T, 0, 1), far = this.L * (1 - (1 - u) ** 1.9), p = this.along(far, new V3()), q = this.along(Math.min(this.L, far + .25), new V3()), b = this.along(Math.max(0, far - .25), new V3()), d = q.sub(b).setY(0); s.shadows = true;
    const A = new V3(d.z, 0, -d.x).normalize(); if (this.axis ? A.dot(this.axis) < 0 : A.dot(E.set(0, 1, 0).applyQuaternion(this.from.q)) < 0) { A.negate(); } this.axis = A.clone(); const back = A.x * d.z - A.z * d.x > 0 ? 1 : -1; // ось лежит поперёк дороги; с какой стороны макушка — как ближе было
    const f = clamp((t - this.T + .34) / .5, 0, 1), fell = f ** 2.3, after = Math.max(0, t - this.T - .16), rock = after ? .17 * Math.abs(Math.sin(after * 17)) * Math.exp(-after * 7.5) : 0, tilt = (1 - fell) * Math.PI / 2 + (f === 1 ? rock : 0); // остановилась — завалилась на обод и ещё чуть покачалась
    A.applyAxisAngle(E.set(0, 1, 0), (f * 1.1 + after * 2.2) * back); const up = new V3(0, Math.cos(tilt), 0).addScaledVector(A, Math.sin(tilt)).normalize();
    const spin = Q.setFromAxisAngle(E.set(0, 1, 0), far / HOOP * back), pose = new Q4().setFromUnitVectors(E, up).multiply(spin), k = clamp(t / .3, 0, 1); this.m.quaternion.copy(this.from.q).multiply(spin).slerp(pose, k * k * (3 - 2 * k)); // первые мгновения — из той позы, в которой её сбило
    let h = 0, t0 = 0; HOPS.forEach(([sec, top], i) => { const v = (t - t0) / sec; if (v >= 0 && v < 1) h = top * 4 * v * (1 - v); t0 += sec; if (t >= t0 && this.hop === i) { this.hop++; s.emit('ring', { kind: 'k', side: this.heap.side, g: this.m }, [1, .55, .3][i]); if (!i) s.puff(E.copy(p).setY(.02), .08, .2, 2, .35); } });
    this.m.position.copy(p).sub(E.copy(this.mid).applyQuaternion(this.m.quaternion)); this.heap.place(this.x); const floor = ground(p.x, p.z), y0 = this.from.p.y * (1 - clamp(t / HOPS[0][0], 0, 1)) ** 2; this.heap.shift(this.x, 0, floor + h + y0 * .6 - this.x.lo, 0);
    if (this.hop > 2 && t < this.T && far - this.tick > HOOP * 1.6) { this.tick = far; s.emit('ring', { kind: 'k', side: this.heap.side, g: this.m }, .12 * (1 - u) + .03); } // зубцы постукивают по плитам
    if (this.hop === 3 && f === 1) { this.hop = 4; s.emit('ring', { kind: 'k', side: this.heap.side, g: this.m }, .5); } if (this.hop === 4 && after > .22) { this.hop = 5; s.emit('ring', { kind: 'k', side: this.heap.side, g: this.m }, .2); }
    if (t > this.T + .16 + .62) this.rest();
  }
  rest() { if (this.done) return; this.done = true; this.heap.crown = null; this.heap.add({ c: this.c, m: this.m, vel: new V3(), spin: new V3(), late: 0, f: 1e9 }, true); } // дальше — кусок среди прочих
}

// Обратно: статуя p собирается из своих же кусков (left — где они остались). Каждый отрывается от пола там, где лежал, растёртый в пыль вырастает из неё на том же месте; снизу вверх подлетают к статуе снаружи и встают с ходу, как к магниту.
// Сцена зовёт put(сколько секунд прошло), последний кусок на месте — к CLOSE
export const CLOSE = .96;
export class Gather {
  constructor(stage, p, left) {
    const g = p.g, k = p.mesh.scale.x, c0 = g.position; g.updateMatrixWorld(); this.s = stage; this.p = p; this.k = k;
    const no = (x) => p.K.parts.indexOf(x.c); this.list = [...left.list].sort((a, b) => no(a) - no(b)).map((x, i) => {
      const { c, m } = x, to = c.c.clone().multiplyScalar(k).applyMatrix4(g.matrixWorld), from = m.position.clone(), h = to.y / p.K.height, far = Math.hypot(to.x - from.x, to.z - from.z), out = new V3(to.x - c0.x, 0, to.z - c0.z); if (out.length() < .04) out.set(Math.cos(i * 2.4), 0, Math.sin(i * 2.4)); out.normalize();
      if (x.gone) { m.visible = true; stage.scene.add(m); from.y = ground(from.x, from.z); } m.castShadow = c.cast;
      const t0 = .05 + .20 * h + .05 * (i * .618 % 1), t1 = CLOSE - .38 * (1 - h) - .04 * (i * .382 % 1);
      return { c, m, from, to, turn: m.quaternion.clone(), sc: x.gone ? .02 : x.sc, lo: x.gone ? from.y : x.lo, t0, t1, i, up: new V3(from.x, from.y + Math.min(2.2, .55 + .35 * far), from.z), by: to.clone().addScaledVector(out, .42).setY(to.y + .12 + Math.min(.9, .16 * far)), seat: false, off: false };
    });
  }
  // Где куски встанут: по этим местам сцена рисует швы
  get seats() { return this.list.map(({ c, to }) => { const m = new T.Group(); m.position.copy(to); m.quaternion.copy(this.p.g.quaternion); m.scale.setScalar(this.k); return { c, m }; }); }
  put(t) {
    const q1 = this.p.g.quaternion, s = this.s;
    for (const x of this.list) {
      const { m, from, up, by, to } = x, u = clamp((t - x.t0) / (x.t1 - x.t0), 0, 1); if (x.seat) continue;
      if (u && !x.off) { x.off = true; s.puff(E.copy(from).setY(x.lo), x.c.r * .5, .16 + x.c.r * .8, 1, .5); s.crumbs(from, 2 + Math.round(x.c.r * 8), this.p.side, x.c.r * .6, .03); }
      const e = .5 * u * u * (3 - 2 * u) + .5 * u * u, o = 1 - e; // трогается тяжело, а на место встаёт с ходу
      m.position.set(0, 0, 0).addScaledVector(from, o * o * o).addScaledVector(up, 3 * o * o * e).addScaledVector(by, 3 * o * e * e).addScaledVector(to, e * e * e); if (!u) m.position.y += Math.abs(Math.sin(t * 75 + x.i * 2)) * .012 * Math.min(1, t / .05); // перед отрывом дрожит
      const w = clamp(u / .88, 0, 1); m.quaternion.copy(x.turn).slerp(q1, w * w * (3 - 2 * w)); m.scale.setScalar(this.k * (x.sc + (1 - x.sc) * Math.min(1, u * 2.2)));
      if (u === 1) { x.seat = true; m.position.copy(to); m.quaternion.copy(q1); s.emit('seat', this.p, clamp(Math.cbrt(x.c.vol) * 3.2, 0, 1)); }
    }
  }
  end() { for (const x of this.list) this.s.scene.remove(x.m); this.s.shadows = true; }
}
// Пятно касания двух кусков: где грань одного накрывает грань другого — вершины внутри чужой грани и места, где скрестились рёбра. at — точки, x, y, z — середина
function touch(A, B, nx, ny, nz) {
  const [ux, uy, uz] = Math.abs(ny) < .8 ? [nz, 0, -nx] : [0, nz, -ny], l = Math.hypot(ux, uy, uz), wx = (ny * uz - nz * uy) / l, wy = (nz * ux - nx * uz) / l, wz = (nx * uy - ny * ux) / l, at = [];
  const flat = (P) => { const o = []; for (let i = 0; i < P.length; i += 3) o.push([(P[i] * ux + P[i + 1] * uy + P[i + 2] * uz) / l, P[i] * wx + P[i + 1] * wy + P[i + 2] * wz, P[i], P[i + 1], P[i + 2]]); if (o.length < 3) return o; o.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (q) => { const h = []; for (const p of q) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 1e-7) h.pop(); h.push(p); } h.pop(); return h; }; return [...half(o), ...half(o.slice().reverse())]; };
  const a = flat(A), b = flat(B), sides = (q) => (q.length < 2 ? [] : q.length === 2 ? [q] : q.map((p, i) => [p, q[(i + 1) % q.length]]));
  const within = (p, q) => { if (q.length === 1) return Math.hypot(p[0] - q[0][0], p[1] - q[0][1]) < .015; let all = q.length > 2, d = 1e9; for (const [s, e] of sides(q)) { const X = e[0] - s[0], Y = e[1] - s[1], x = p[0] - s[0], y = p[1] - s[1], t = clamp((x * X + y * Y) / (X * X + Y * Y || 1), 0, 1); if (X * y - Y * x < 0) all = false; d = Math.min(d, Math.hypot(x - X * t, y - Y * t)); } return all || d < .008; };
  for (const p of a) if (within(p, b)) at.push(p[2], p[3], p[4]); for (const p of b) if (within(p, a)) at.push(p[2], p[3], p[4]);
  for (const [p, q] of sides(a)) for (const [s, e] of sides(b)) { const X = q[0] - p[0], Y = q[1] - p[1], Z = e[0] - s[0], W = e[1] - s[1], D = X * W - Y * Z; if (Math.abs(D) < 1e-7) continue; const t = ((s[0] - p[0]) * W - (s[1] - p[1]) * Z) / D, k = ((s[0] - p[0]) * Y - (s[1] - p[1]) * X) / D; if (t > 0 && t < 1 && k > 0 && k < 1) at.push(p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t, p[4] + (q[4] - p[4]) * t); }
  if (!at.length) { const m = (P) => { const o = [0, 0, 0]; for (let i = 0; i < P.length; i++) o[i % 3] += P[i] * 3 / P.length; return o; }, p = m(A), q = m(B); at.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2); }
  const n = at.length / 3, o = { at, x: 0, y: 0, z: 0 }; for (let i = 0; i < at.length; i += 3) { o.x += at[i] / n; o.y += at[i + 1] / n; o.z += at[i + 2] / n; } return o;
}
// Поворот и наклон статуи: yaw — сторона, tx и tz — куда уходит её ось на единицу высоты
function lean(q) { const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x); return { yaw: Math.atan2(fx, fz), tx: ux / uy, tz: uz / uy, tilt: Math.hypot(ux, uz) / uy }; }
