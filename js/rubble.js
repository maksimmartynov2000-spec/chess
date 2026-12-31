// Обломки разбитой статуи: падают, перекатываются, ударяются о соседей и отлетают от них: коротко, глухо, с закруткой — это камень. Кто въезжает на клетку, расталкивает крупные и давит мелкие;
// кому деться некуда — рассыпается в пыль. Сквозь статуи и пол обломки не проходят. О правилах и показах ничего не знает.
import * as T from '../lib/three.js';
import { FLOOR, EDGE } from './hall.js';

const V3 = T.Vector3, Q4 = T.Quaternion;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const BOUNCE = .24, RUB = .5, STEP = .035;                // отскок камня от камня, трение, сколько кусок пролетает между проверками
const HOLD = .055, LIFE = 2.6, LAST = 2.2, GR = 9, FADE = .34;        // сколько куски держатся вместе после удара, сколько живут, когда рассыпаются даже на ходу, тяжесть, сколько рассыпаются в конце
const GAP = .012, SMALL = .13;                             // зазор до статуи; кусок мельче — статуя его давит
const ball = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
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
function wide(K, lo, hi, a = 0, half = 9) {
  const o = outline(K), b0 = clamp(Math.floor(lo / K.height * BINS), 0, BINS - 1), b1 = clamp(Math.floor(hi / K.height * BINS), 0, BINS - 1); let m = 0;
  if (half > 1.4) { for (let b = b0; b <= b1; b++) m = Math.max(m, K.girth[b]); return m; }
  const c = SIDES / TURN, k0 = Math.floor((a - half) * c), k1 = Math.floor((a + half) * c); for (let b = b0; b <= b1; b++) for (let k = k0; k <= k1; k++) m = Math.max(m, o[b * SIDES + (k % SIDES + SIDES) % SIDES]); return m;
}
// Крошка и пыль: ширина статуи на высоте y, без сторон
export const waist = (K, y) => { outline(K); return y < 0 || y > K.height ? 0 : K.girth[Math.min(BINS - 1, Math.floor(y / K.height * BINS))]; };
export function warm(K) { outline(K); K.parts.forEach(hull); }

export class Rubble {
  // list — куски: { m — модель, c — заготовка, vel, spin, late — когда оторвётся, f — когда рассыплется }
  constructor(stage, list, { rate, from, height, side, kind }) {
    Object.assign(this, { s: stage, list, rate, from, height, side, kind }); this.g = { position: from }; this.t = 0; this.heard = false; this.free = new Set();
    list.forEach((x, i) => { const h = hull(x.c); Object.assign(x, { i, h, P: new Float32Array(h.length), r: x.c.r, k: .22 * x.c.r ** 2, sc: 1, rest: false, down: false, still: 0, gone: false, knock: -1, home: x.m.position.clone(), bend: Math.random() < .5 ? -1 : 1 }); this.place(x); });
  }
  kill() { this.list.forEach((x) => this.s.scene.remove(x.m)); this.s.debris.delete(this); this.s.shadows = true; }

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
    let ex = 0, ez = 0, ed = -1e9; if (x.lo < 0) for (let e = 0; e < 3; e++) { // кусок лежит поперёк края: ищем, где край его подпирает
      if (x.lo >= tops[e]) continue; const O = (i) => Math.max(Math.abs(P[i]), Math.abs(P[i + 2])); for (let i = 0; i < P.length; i += 3) { const oi = O(i); if (oi >= edges[e] || P[i + 1] < tops[e]) continue; for (let j = 0; j < P.length; j += 3) { const oj = O(j); if (oj <= edges[e] || P[j + 1] >= tops[e]) continue; const k = (edges[e] - oi) / (oj - oi), d = tops[e] - P[i + 1] - (P[j + 1] - P[i + 1]) * k; if (d > ed) { ed = d; ex = P[i] + (P[j] - P[i]) * k; ez = P[i + 2] + (P[j + 2] - P[i + 2]) * k; } } }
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
    const s = this.s; dt = Math.min(dt, .04) * this.rate; if (!(dt > 0)) return; this.t += dt; s.shadows = true;
    const obs = []; let fast = 0; for (const x of this.list) if (!x.gone && !x.rest) fast = Math.max(fast, x.vel.length()); const n = Math.min(14, Math.max(1, Math.ceil(dt / .011), Math.ceil(fast * dt / STEP))), h = dt / n, skip = Math.ceil(n / 3); // путь быстрого куска проверяем чаще: статую он не проскочит
    for (const p of s.all) { const g = p.g.position, w = p.was || g, d = [g.x - w.x, g.y - w.y, g.z - w.z], sp = Math.hypot(d[0], d[2]) / dt; obs.push({ p, K: p.K, x: w.x, y: w.y, z: w.z, d, sp, fx: sp ? d[0] / dt / sp : 0, fz: sp ? d[2] / dt / sp : 0, max: (outline(p.K), p.K.widest), ...lean(p.g.quaternion) }); }
    if (this.t < HOLD) { // трещины: куски чуть расходятся на месте. Кого задел чужой постамент (в замахе фигура подаётся вперёд), того он сразу отодвигает
      const k = this.t / HOLD * .03, m = new V3(); for (const x of this.list) { x.m.position.copy(x.home).addScaledVector(m.copy(x.home).sub(this.from).setY((x.home.y - this.height / 2) * .6), k); this.place(x); for (const o of obs) { const q = this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x); if (q) { const d = Math.min(q.pen, .09); x.home.x += q.nx * d; x.home.z += q.nz * d; this.shift(x, q.nx * d, 0, q.nz * d); } } } return;
    }
    for (const x of this.list) if (this.t < HOLD + x.late && obs.some((o) => (o.sp > .05 || o.d[1] > 1e-4) && this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x))) x.late = 0; // сквозь него уже идут — пора отрываться
    const live = this.list.filter((x) => !x.gone && this.t >= HOLD + x.late); // волна идёт от места удара: дальние куски отрываются позже
    for (const x of live) { const p = x.m.position, far = x.r + .12 + (x.vel.length() + .4) * dt; x.near = obs.filter((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.max + far + Math.hypot(o.d[0], o.d[2]) + (o.tilt ? o.K.height * o.tilt : 0)); }
    for (let i = 1; i <= n; i++) {
      for (const o of obs) { o.x += o.d[0] / n; o.y += o.d[1] / n; o.z += o.d[2] / n; }
      for (const x of live) if (!x.rest) this.move(x, h);
      if (i % skip === 0 || i === n) this.pairs(live, h * skip);
      for (const x of live) for (const o of x.near) if (!x.gone) this.wall(x, o, h, dt);
    }
    for (const x of live) if (!x.gone) this.squeeze(x, x.near);
    for (const x of this.list) { // под конец обломок рассыпается в пыль там, где лежит
      if (x.gone || this.t < x.f) continue; if (!x.dust && !x.rest && !x.still && this.t < LAST) { x.f = this.t; continue; } const k = clamp((this.t - x.f) / FADE, 0, 1); if (!x.dust) { x.dust = 1; s.puff(x.m.position.clone().setY(x.lo), x.r * .5, .2 + x.r, 2, .55); this.grit(x, 3 + Math.round(x.r * 14)); }
      x.sc = 1 - k * k * .98; x.m.scale.setScalar(x.sc); this.place(x); if (x.down) this.shift(x, 0, this.base(x).up, 0); if (k === 1) this.lose(x);
    }
    if (this.t > LIFE || this.list.every((x) => x.gone)) this.kill();
  }
  lose(x) { x.gone = true; x.m.visible = false; this.s.scene.remove(x.m); }

  // Полёт и касание пола: удар в точке касания, поэтому кусок кувыркается, переваливается и ложится
  move(x, h) {
    const m = x.m, p = m.position, v = x.vel, w = x.spin; v.y -= GR * h; const sp = w.length(); if (sp > 16) w.multiplyScalar(16 / sp);
    p.addScaledVector(v, h); if (sp > .001) m.quaternion.premultiply(Q.setFromAxisAngle(E.copy(w).divideScalar(sp), sp * h)).normalize(); this.place(x);
    if (x.lo > .002) { x.still = 0; return; }
    let b = this.base(x); if (b.side) { const X = Math.abs(p.x) > Math.abs(p.z), sg = Math.sign(X ? p.x : p.z); this.shift(x, X ? sg * b.side : 0, 0, X ? 0 : sg * b.side); this.strike(x, X ? -sg * x.r * .5 : 0, 0, X ? 0 : -sg * x.r * .5, X ? sg : 0, 0, X ? 0 : sg, BOUNCE); b = this.base(x); }
    if (b.up < -.002) { x.still = 0; return; }
    this.shift(x, 0, b.up, 0); const hit = this.strike(x, b.x - p.x, x.lo - p.y, b.z - p.z, 0, 1, 0, BOUNCE);
    if (hit > 1.1) { if (!this.heard) { this.heard = true; this.s.emit('fall', this); } this.noise(x, 'clatter', hit * Math.cbrt(x.c.vol) * 1.6, 0); }
    x.down = true; const q = Math.exp(-h * (sp < 1.5 && !this.steady(x) ? 1 : 5)); w.multiplyScalar(q); v.x *= Math.exp(-h * 2); v.z *= Math.exp(-h * 2);
    if (v.lengthSq() < .02 && w.lengthSq() < .5) { x.still += h; if (x.still > .10 && (x.still > .5 || this.steady(x))) { x.rest = true; v.set(0, 0, 0); w.set(0, 0, 0); } } else x.still = 0;
  }

  // Лежит ли кусок устойчиво: его середина — над опорой. Иначе он застыл бы, стоя на ребре
  steady(x) {
    const p = x.m.position, P = x.P, A = [], { up } = this.base(x); for (let i = 0; i < P.length; i += 3) if (this.D[i / 3] > up - .02) { const a = P[i] - p.x, c = P[i + 2] - p.z; if (a * a + c * c < .0009) return true; A.push(Math.atan2(c, a)); }
    A.sort((a, b) => a - b); return A.every((a, i) => (i ? a - A[i - 1] : a + 6.2832 - A[A.length - 1]) < 3.5);
  }

  // Куски друг с другом. В статуе они прилегают вплотную, поэтому пара сталкивается только после того, как однажды разошлась
  pairs(l, h) {
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = l[i], b = l[j]; if (a.gone || b.gone || (a.rest && b.rest) || a.dust || b.dust) continue;
      const p = a.m.position, q = b.m.position, dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, L = Math.hypot(dx, dy, dz), key = a.i * 64 + b.i; if (L > a.r + b.r) { this.free.add(key); continue; } if (L < .01) continue;
      const nx = dx / L, ny = dy / L, nz = dz / L; let A = -1e9, B = 1e9; for (let k = 0; k < a.P.length; k += 3) A = Math.max(A, (a.P[k] - p.x) * nx + (a.P[k + 1] - p.y) * ny + (a.P[k + 2] - p.z) * nz); for (let k = 0; k < b.P.length; k += 3) B = Math.min(B, (b.P[k] - p.x) * nx + (b.P[k + 1] - p.y) * ny + (b.P[k + 2] - p.z) * nz);
      const pen = A - B - .012; if (pen < 0) { this.free.add(key); continue; } if (!this.free.has(key) && this.t < .7) continue;
      const wa = b.c.vol / (a.c.vol + b.c.vol), d = Math.min(pen * .35, 1.4 * h), rel = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * ny + (b.vel.z - a.vel.z) * nz; if (pen > .03) { a.rest = b.rest = false; a.still = b.still = 0; }
      this.shift(a, -nx * d * wa, -ny * d * wa, -nz * d * wa); this.shift(b, nx * d * (1 - wa), ny * d * (1 - wa), nz * d * (1 - wa));
      if (rel < 0) { const g = rel * .9; a.vel.x += nx * g * wa; a.vel.y += ny * g * wa; a.vel.z += nz * g * wa; b.vel.x -= nx * g * (1 - wa); b.vel.y -= ny * g * (1 - wa); b.vel.z -= nz * g * (1 - wa); }
    }
  }

  noise(x, what, a, gap = .1) { if (this.t < x.knock) return; x.knock = this.t + gap; this.s.emit(what, { kind: this.kind, side: this.side, g: x.m }, clamp(a, 0, 1)); }

  // Насколько кусок залез в статую по направлению (nx, nz) от её середины (cx, cz); radius — ширина статуи с этой стороны. Место касания остаётся в this.c
  over(x, cx, cz, nx, nz, radius) { let s = 1e9; const P = x.P; for (let i = 0; i < P.length; i += 3) { const v = (P[i] - cx) * nx + (P[i + 2] - cz) * nz; if (v < s) { s = v; this.c = i; } } return radius + GAP - s; }

  // Статуя, даже спрятанная на время кадра: стоящая — препятствие, от неё кусок отлетает; движущаяся расталкивает: кусок уходит вбок и катится перед постаментом
  wall(x, o, h, dt) {
    const p = x.m.position, y0 = o.y, H = o.K.height; if (x.lo > y0 + H) return; const at = clamp(p.y - y0, 0, H), cx = o.x + o.tx * at, cz = o.z + o.tz * at; let dx = p.x - cx, dz = p.z - cz, L = Math.hypot(dx, dz); if (L > o.max + x.r + .1) return;
    if (x.hi < y0) { // над куском опускается постамент: воздух и пыль выносят обломки из-под него раньше, чем он встанет
      if (!(o.d[1] < -1e-4 && y0 > .01)) return; const left = y0 / (-o.d[1] / dt); if (left > .15) return; if (L < .02) { dx = x.bend; dz = .3; L = Math.hypot(dx, dz); } const nx = dx / L, nz = dz / L, pen = this.over(x, cx, cz, nx, nz, wide(o.K, 0, x.hi - x.lo)); if (pen <= 0) return;
      const v = pen / Math.max(left, .03), was = x.vel.x * nx + x.vel.z * nz; if (was < v) { x.vel.x += nx * (v - was); x.vel.z += nz * (v - was); x.rest = false; } return;
    }
    if (L < .02) { dx = x.bend * -o.fz + .01; dz = x.bend * o.fx + .01; L = Math.hypot(dx, dz); } let nx = dx / L, nz = dz / L; const a = Math.atan2(dz, dx) + o.yaw, half = L > x.r ? Math.asin(x.r / L) : 9, radius = wide(o.K, x.lo - y0, x.hi - y0, a, half); if (!radius) return;
    let pen = this.over(x, cx, cz, nx, nz, radius); if (pen <= 0) return;
    const moves = o.sp > .05 || Math.abs(o.d[1]) > 1e-4; if (x.rest && pen < .004) return;
    if (x.r < SMALL && o.sp > .05) { this.crush(x); return; }
    const c = this.c, big = Math.cbrt(x.c.vol), ry = x.P[c + 1] - p.y;
    if (!moves && !x.down) { // стоящая: удар туда, где кусок её коснулся. Плечи и шлем покатые — нормаль по силуэту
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
    const d = moves ? pen : Math.min(pen, 3 * h); this.shift(x, nx * d, 0, nz * d);
    const on = Math.max(0, (o.d[0] * nx + o.d[2] * nz) / dt), vn = x.vel.x * nx + x.vel.z * nz; if (vn < on * 1.1) { const g = on * 1.1 - vn; x.vel.x += nx * g; x.vel.z += nz * g; if (moves) { x.vel.y += Math.min(.5, on * .25); this.noise(x, 'shove', big * (1 + on), .25); } }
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
  // Конь приземлился: ближние обломки подпрыгивают и отлетают
  quake(g, r) { for (const x of this.list) { if (x.gone || !x.down) continue; const p = x.m.position, dx = p.x - g.x, dz = p.z - g.z, L = Math.hypot(dx, dz) || 1, k = clamp(1.25 - L / r, 0, 1); if (!k) continue; x.vel.x += dx / L * 1.1 * k; x.vel.z += dz / L * 1.1 * k; x.vel.y += 1.5 * k; x.spin.set(dz / L * 5 * k, x.bend * k, -dx / L * 5 * k); x.rest = false; } }
}
const Q = new Q4(), E = new V3();
// Поворот и наклон статуи: yaw — сторона, tx и tz — куда уходит её ось на единицу высоты
function lean(q) { const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x); return { yaw: Math.atan2(fx, fz), tx: ux / uy, tz: uz / uy, tilt: Math.hypot(ux, uz) / uy }; }
