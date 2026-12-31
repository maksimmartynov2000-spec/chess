// Обломки разбитой статуи: падают, перекатываются, отскакивают от соседей. Кто въезжает на клетку, расталкивает крупные и давит мелкие;
// кому деться некуда — рассыпается в пыль. Сквозь статуи и пол обломки не проходят. О правилах и показах ничего не знает.
import * as T from '../lib/three.js';
import { FLOOR, EDGE } from './hall.js';

const V3 = T.Vector3, Q4 = T.Quaternion;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const HOLD = .055, LIFE = 2.6, GR = 9, FADE = .34;        // сколько куски держатся вместе после удара, сколько живут, тяжесть, сколько рассыпаются в конце
const GAP = .012, SMALL = .13;                             // зазор до статуи; кусок мельче — статуя его давит
const ball = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const BINS = 24, DIRS = [...ball(40), ...ball(170)];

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
// Насколько статуя широка на каждой высоте: постамент, пояс, плечи
export function girth(K) {
  if (K.girth) return K.girth; const p = K.body.attributes.position, o = new Float32Array(BINS), n = K.n || p.count;
  for (let i = 0; i < n; i++) { const b = clamp(Math.floor(p.getY(i) / K.height * BINS), 0, BINS - 1); o[b] = Math.max(o[b], Math.hypot(p.getX(i), p.getZ(i))); }
  return (K.girth = o);
}
const wide = (K, lo, hi) => { const g = girth(K), a = clamp(Math.floor(lo / K.height * BINS), 0, BINS - 1), b = clamp(Math.floor(hi / K.height * BINS), 0, BINS - 1); let m = 0; for (let i = a; i <= b; i++) m = Math.max(m, g[i]); return m; };
export function warm(K) { girth(K); K.parts.forEach(hull); }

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
  floor(p) { const o = Math.max(Math.abs(p.x), Math.abs(p.z)); return o < EDGE ? 0 : o < 5.7 ? FLOOR + .2 : FLOOR; }

  step(dt) {
    const s = this.s; dt = Math.min(dt, .04) * this.rate; if (!(dt > 0)) return; this.t += dt; s.shadows = true;
    const n = Math.max(1, Math.ceil(dt / .011)), h = dt / n, obs = [];
    for (const p of s.all) { const g = p.g.position, w = p.was || g, d = [g.x - w.x, g.y - w.y, g.z - w.z], sp = Math.hypot(d[0], d[2]) / dt; obs.push({ p, K: p.K, x: w.x, y: w.y, z: w.z, d, sp, fx: sp ? d[0] / dt / sp : 0, fz: sp ? d[2] / dt / sp : 0, ghost: p.seen < .5 || !p.mesh.visible, max: Math.max(...girth(p.K)) }); }
    if (this.t < HOLD) { // трещины: куски чуть расходятся на месте. Кого задел чужой постамент (в замахе фигура подаётся вперёд), того он сразу отодвигает
      const k = this.t / HOLD * .03, m = new V3(); for (const x of this.list) { x.m.position.copy(x.home).addScaledVector(m.copy(x.home).sub(this.from).setY((x.home.y - this.height / 2) * .6), k); this.place(x); for (const o of obs) { const q = this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x); if (q) { const d = Math.min(q.pen, .09); x.home.x += q.nx * d; x.home.z += q.nz * d; this.shift(x, q.nx * d, 0, q.nz * d); } } } return;
    }
    for (const x of this.list) if (this.t < HOLD + x.late && obs.some((o) => (o.sp > .05 || o.d[1] > 1e-4) && this.out({ ...o, x: o.x + o.d[0], y: o.y + o.d[1], z: o.z + o.d[2] }, x))) x.late = 0; // сквозь него уже идут — пора отрываться
    const live = this.list.filter((x) => !x.gone && this.t >= HOLD + x.late); // волна идёт от места удара: дальние куски отрываются позже
    for (let i = 1; i <= n; i++) {
      for (const o of obs) { o.x += o.d[0] / n; o.y += o.d[1] / n; o.z += o.d[2] / n; }
      for (const x of live) if (!x.rest) this.move(x, h);
      this.pairs(live, h);
      for (const x of live) if (!x.gone) for (const o of obs) this.wall(x, o, h, dt);
    }
    for (const x of live) if (!x.gone) this.squeeze(x, obs, dt);
    for (const x of this.list) { // под конец обломок рассыпается в пыль там, где лежит
      const k = clamp((this.t - x.f) / FADE, 0, 1); if (!k || x.gone) continue; if (!x.dust) { x.dust = 1; s.puff(x.m.position.clone().setY(Math.max(0, x.lo)), x.r * .5, .2 + x.r, 2, .55); this.grit(x, 3 + Math.round(x.r * 14)); }
      x.sc = 1 - k * k * .98; x.m.scale.setScalar(x.sc); this.place(x); if (x.down) this.shift(x, 0, this.floor(x.m.position) - x.lo, 0); if (k === 1) this.lose(x);
    }
    if (this.t > LIFE || this.list.every((x) => x.gone)) this.kill();
  }
  lose(x) { x.gone = true; x.m.visible = false; this.s.scene.remove(x.m); }

  // Полёт и касание пола: удар в точке касания, поэтому кусок кувыркается, переваливается и ложится
  move(x, h) {
    const m = x.m, p = m.position, v = x.vel, w = x.spin; v.y -= GR * h; const sp = w.length(); if (sp > 16) w.multiplyScalar(16 / sp);
    p.addScaledVector(v, h); if (sp > .001) m.quaternion.premultiply(Q.setFromAxisAngle(E.copy(w).divideScalar(sp), sp * h)).normalize(); this.place(x);
    const fl = this.floor(p), P = x.P; if (x.lo > fl + .002) { x.still = 0; return; }
    if (fl < 0) { const o = Math.max(Math.abs(p.x), Math.abs(p.z)); if (o < EDGE + x.r) { const out = Math.abs(p.x) > Math.abs(p.z) ? E.set(Math.sign(p.x), 0, 0) : E.set(0, 0, Math.sign(p.z)); v.addScaledVector(out, 6 * h); } }
    let a = 0, c = 0, n = 0; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < x.lo + .010) { a += P[i]; c += P[i + 2]; n++; } // опора — середина нижних точек
    const rx = a / n - p.x, ry = x.lo - p.y, rz = c / n - p.z; this.shift(x, 0, fl - x.lo, 0);
    const ux = v.x + w.y * rz - w.z * ry, uy = v.y + w.z * rx - w.x * rz, uz = v.z + w.x * ry - w.y * rx;
    if (uy < 0) {
      if (uy < -1.1) { if (!this.heard) { this.heard = true; this.s.emit('fall', this); } this.s.emit('clatter', { kind: this.kind, side: this.side, g: m }, clamp(-uy * Math.cbrt(x.c.vol) * 1.6, 0, 1)); }
      const j = -(1 + (uy < -.8 ? .22 : 0)) * uy / (1 + (rx * rx + rz * rz) / x.k), ut = Math.hypot(ux, uz), f = ut > 1e-4 ? Math.min(.55 * j, ut / (1 + (ry * ry) / x.k)) / ut : 0, jx = -ux * f, jz = -uz * f; // отскок и трение
      v.x += jx; v.y += j; v.z += jz; w.x += (ry * jz - rz * j) / x.k; w.y += (rz * jx - rx * jz) / x.k; w.z += (rx * j - ry * jx) / x.k;
    }
    x.down = true; const q = Math.exp(-h * (sp < 1.5 && !this.steady(x) ? 1 : 5)); w.multiplyScalar(q); v.x *= Math.exp(-h * 2); v.z *= Math.exp(-h * 2);
    if (v.lengthSq() < .02 && w.lengthSq() < .5) { x.still += h; if (x.still > .10 && (x.still > .5 || this.steady(x))) { x.rest = true; v.set(0, 0, 0); w.set(0, 0, 0); } } else x.still = 0;
  }

  // Лежит ли кусок устойчиво: его середина — над опорой. Иначе он застыл бы, стоя на ребре
  steady(x) {
    const p = x.m.position, P = x.P, A = []; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < x.lo + .02) { const a = P[i] - p.x, c = P[i + 2] - p.z; if (a * a + c * c < .0009) return true; A.push(Math.atan2(c, a)); }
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

  // Насколько кусок залез в статую o по направлению (nx, nz) от её середины; radius — ширина статуи на его высоте
  over(x, o, nx, nz, radius) { let s = 1e9; const P = x.P; for (let i = 0; i < P.length; i += 3) s = Math.min(s, (P[i] - o.x) * nx + (P[i + 2] - o.z) * nz); return radius + GAP - s; }

  // Статуя: стоящая — препятствие, движущаяся расталкивает: кусок уходит вбок и катится перед постаментом
  wall(x, o, h, dt) {
    const p = x.m.position; let dx = p.x - o.x, dz = p.z - o.z, L = Math.hypot(dx, dz); if (L > o.max + x.r + .1) return;
    const falls = o.d[1] < -1e-4 && o.y > .01, y0 = o.y, H = o.K.height; if (x.lo > y0 + H) return;
    if (x.hi < y0) { // над куском опускается постамент: воздух и пыль выносят обломки из-под него раньше, чем он встанет
      if (!falls) return; const left = y0 / (-o.d[1] / dt); if (left > .15) return; if (L < .02) { dx = x.bend; dz = .3; L = Math.hypot(dx, dz); } const nx = dx / L, nz = dz / L, pen = this.over(x, o, nx, nz, wide(o.K, 0, x.hi - x.lo)); if (pen <= 0) return;
      const v = pen / Math.max(left, .03), was = x.vel.x * nx + x.vel.z * nz; if (was < v) { x.vel.x += nx * (v - was); x.vel.z += nz * (v - was); x.rest = false; } return;
    }
    const radius = wide(o.K, x.lo - y0, x.hi - y0); if (!radius) return; if (L < .02) { dx = x.bend * -o.fz + .01; dz = x.bend * o.fx + .01; L = Math.hypot(dx, dz); } let nx = dx / L, nz = dz / L;
    if (this.over(x, o, nx, nz, radius) <= 0) return;
    if (o.sp > .05) { // едет прямо на кусок — отодвигает его в сторону, а не гонит перед собой
      const c = nx * o.fx + nz * o.fz; if (c > .3) { const side = nx * -o.fz + nz * o.fx, k = (Math.abs(side) > .04 ? Math.sign(side) : x.bend) * .8 * c; nx += -o.fz * k; nz += o.fx * k; const l = Math.hypot(nx, nz); nx /= l; nz /= l; }
      if (x.r < SMALL && !o.ghost) { this.crush(x); return; }
    }
    const pen = this.over(x, o, nx, nz, radius); if (pen <= 0) return;
    if (!x.down && !o.ghost && x.vel.y < 0) { // упал сверху на плечи или на голову — отскакивает и соскальзывает, а не проваливается внутрь
      const g = girth(o.K); let b = clamp(Math.floor((x.hi - y0) / H * BINS), 0, BINS - 1); while (b > 0 && g[b] < radius - pen + .02) b--; const up = y0 + (b + 1) / BINS * H - x.lo;
      if (up > 0 && up < pen && up < .2) { this.shift(x, 0, up, 0); x.vel.y = Math.max(.35, -x.vel.y * .25) + Math.max(0, o.d[1] / dt); x.vel.x = x.vel.x * .7 + nx * .9; x.vel.z = x.vel.z * .7 + nz * .9; x.spin.multiplyScalar(.7); this.s.emit('clatter', { kind: this.kind, side: this.side, g: x.m }, clamp(Math.cbrt(x.c.vol) * 2, 0, 1)); return; }
    }
    const moves = o.sp > .05 || Math.abs(o.d[1]) > 1e-4, d = o.ghost ? Math.min(pen, 1.2 * h) : moves || x.down ? Math.min(pen, moves ? 1 : 3 * h) : Math.min(pen, 2.5 * h); if (x.rest && pen < .004) return;
    this.shift(x, nx * d, 0, nz * d); const on = Math.max(0, (o.d[0] * nx + o.d[2] * nz) / dt), vn = x.vel.x * nx + x.vel.z * nz;
    if (vn < on * 1.1) { const g = on * 1.1 - vn * (vn < 0 && !on ? 1.25 : 1); x.vel.x += nx * g; x.vel.z += nz * g; if (moves) { x.vel.y += Math.min(.5, on * .25); if (this.t > x.knock) { x.knock = this.t + .25; this.s.emit('shove', { kind: this.kind, side: this.side, g: x.m }, clamp(Math.cbrt(x.c.vol) * (1 + on), 0, 1)); } } }
    x.rest = false; x.still = 0;
  }

  // Куда и на сколько вытолкнуть кусок из статуи; снаружи — null
  out(o, x) {
    if (o.ghost) return null; const p = x.m.position, dx = p.x - o.x, dz = p.z - o.z, L = Math.hypot(dx, dz); if (L > o.max + x.r || x.lo > o.y + o.K.height || x.hi < o.y) return null;
    const radius = wide(o.K, x.lo - o.y, x.hi - o.y), nx = L > .02 ? dx / L : 1, nz = L > .02 ? dz / L : 0, pen = radius ? this.over(x, o, nx, nz, radius) - GAP : 0; return pen > .004 ? { pen, nx, nz } : null;
  }

  // Последняя проверка перед кадром: кусок всё ещё в статуе — выталкиваем совсем, а если за ним другая статуя, он рассыпается
  squeeze(x, obs, dt) {
    for (let k = 0; k < 3; k++) {
      let worst = null; for (const o of obs) {
        if (!(o.sp > .05 || Math.abs(o.d[1]) > 1e-4) && !x.down) continue; // летящий мимо стоящей отскочит сам
        const q = this.out(o, x); if (q && (!worst || q.pen > worst.pen)) worst = q;
      }
      if (!worst) { x.jam = 0; return; } if (k === 2 || worst.pen > .3) break; this.shift(x, worst.nx * (worst.pen + .002), 0, worst.nz * (worst.pen + .002)); x.rest = false;
    }
    this.crush(x);
  }
  // Раздавлен: облако пыли, крошка и хруст
  crush(x) { const s = this.s, big = clamp(Math.cbrt(x.c.vol) * 3.2, .15, 1); this.lose(x); s.puff(x.m.position.clone().setY(Math.max(0, x.lo)), .08 + .16 * big, .22 + .4 * big, 1 + Math.round(3 * big), .5); this.grit(x, 3 + Math.round(13 * big)); s.emit('crush', { kind: this.kind, side: this.side, g: x.m }, big); }
  grit(x, n) { const p = x.m.position; this.s.crumbs(p, n, this.side, x.r * .6, Math.max(.02, p.y - x.lo)); }
  // Конь приземлился: ближние обломки подпрыгивают и отлетают
  quake(g, r) { for (const x of this.list) { if (x.gone || !x.down) continue; const p = x.m.position, dx = p.x - g.x, dz = p.z - g.z, L = Math.hypot(dx, dz) || 1, k = clamp(1.25 - L / r, 0, 1); if (!k) continue; x.vel.x += dx / L * 1.1 * k; x.vel.z += dz / L * 1.1 * k; x.vel.y += 1.5 * k; x.spin.set(dz / L * 5 * k, x.bend * k, -dx / L * 5 * k); x.rest = false; } }
}
const Q = new Q4(), E = new V3();
