// Показ хода: камера ненадолго уходит из вида игрока к доске и возвращается туда же. Свой вид игрока при этом не меняется:
// показ лежит слоем поверх него, k — насколько камера уже «в кино» (0 — обычный вид, 1 — кадр показа).
import * as T from '../lib/three.js';
import { wide } from './rubble.js';

const { Vector3: V3 } = T;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)); // угол b, ближайший к a
const TOUCH = .4; // во что обходится каждый, кто задевает голову: сперва ищем угол без него, растворяем — если не вышло
const FRONT = 1.8; // пролёт издалека: мешает только тот, кто заметно ближе и потому крупнее идущего
const ray = (pol, az, to) => to.set(-Math.sin(pol) * Math.sin(az), -Math.cos(pol), -Math.sin(pol) * Math.cos(az)); // куда смотрит камера

// Ракурс взятия — сбоку: статуи стоят лицом друг к другу, и видны и замах нападающего, и лицо жертвы.
// off — поворот от направления удара (0 — из-за спины нападающего, 1,57 — ровно сбоку), внутри этих пределов камера сама ищет, где пару ничто не закрывает.
// pol — наклон (1,57 — вровень с доской), eye — наклон, когда камера на уровне глаз, wide — запас кадра, turn — медленный доворот за время показа
export const SHOT = { off: [1.25, 1.8], pol: 1.41, eye: 1.52, wide: 1, turn: .1 };

const PA = new V3(), PB = new V3();
const FACE = 28; // угол зрения на крупном плане
const BACK = 2.6; // кто стоит за лицом ближе, чем на столько клеток, сливается с ним
const HALO = .04; // сколько воздуха оставить вокруг головы
// Голова: где глаза (от середины статуи), от подбородка до макушки, полширины вместе с каской или короной, cx и cz — её середина. Посох и меч рядом с ней — не голова
export function skull(K) {
  if (K.skull !== undefined) return K.skull; const E = K.bend && K.bend.eyes; if (!E) return (K.skull = null);
  const x = (E[0][0] + E[1][0]) / 2, y = (E[0][1] + E[1][1]) / 2, z = (E[0][2] + E[1][2]) / 2, P = K.body.attributes.position, n = K.n || P.count, lo = y - .1, cap = K.letter === 'n' ? .3 : .25, b = [9, -9, 9, -9]; let hi = y, w = 0;
  for (let i = 0; i < n; i++) { const Y = P.getY(i); if (Y < lo) continue; const r = Math.hypot(P.getX(i) - x, P.getZ(i) - z); if (r < cap) { w = Math.max(w, r); if (r < .12) hi = Math.max(hi, Y); if (Y < y + .1) { b[0] = Math.min(b[0], P.getX(i)); b[1] = Math.max(b[1], P.getX(i)); b[2] = Math.min(b[2], P.getZ(i)); b[3] = Math.max(b[3], P.getZ(i)); } } }
  return (K.skull = { x, z, lo, hi, w, cx: (b[0] + b[1]) / 2, cz: (b[2] + b[3]) / 2 });
}
const CANDLE = .075; // салют: просвет между мечом короля и пламенем факела, доля короткой стороны экрана — 30 точек на iPhone
const AWAY = .45; // насколько камера у пары (0 — у доски, 1 — в кадре): дальше этого фигуры тают и возвращаются плавно, ближе — только на склейке
const KNEE = .32; // мат взятием: камера у самой доски, по колено пешке. Ниже любого кадра пробуждения: с первых мгновений видно, что это не взятие с шахом
export const GLIMPSE = .5; // кадр короче этого глаз читает как сбой: такой общий план не показываем
const AGAIN = [.12, .3]; // через сколько секунд после раскола ещё раз проверить, не летит ли кусок перед победителем: к этому времени куски уже столкнулись
const BEND = .15; // за столько секунд такой кусок меняет путь
const FEW = 2; // сколько фигур может растаять на глазах, пока камера подлетает
const CUT = 1.6; // дальше такого поворота (около 90°) камера не летит, а меняет кадр через короткое затемнение

export class Film {
  // stage — сцена; o: { p — кто ходит, v — кого бьют, a — откуда, stand — откуда бьёт, b — куда встанет, quiet — тихий ход, short — показать быстрее, wakes — нападающий просыпается: сперва он один крупно }
  constructor(stage, o) {
    // near — насколько кадр крупный (один нападающий по пояс), close — куда идёт
    Object.assign(this, o); this.stage = stage; this.k = 0; this.goal = 1; this.t = 0; this.fade = 0; this.room = 1; this.cut = false; this.near = this.close = o.wakes && !o.short && !o.fatal ? 1 : 0; this.in = o.quiet ? .5 : o.short ? .4 : .9; this.out = o.quiet ? .55 : o.short ? .4 : .8; this.ends = [];
    this.tgt = o.a.clone().setY(o.p.K.height * (this.near ? .70 : .5)); this.dir = new V3(); this.under = new V3(); this.board = !!(o.short && !o.solo && !o.quiet); // board — доска остаётся в кадре, см. ниже
    if (o.brisk) { this.in = .7; this.out = .55; }
    const w = stage.w, h = stage.h; this.asp = w / h; this.tall = clamp((h / w - 1.2) / .7, 0, 1);
    this.fov = lerp(34, 50, this.tall) * (o.quiet ? .8 : 1);
    if (o.solo) { this.cut = true; this.shot = { az: stage.az, pol: SHOT.pol, turn: 0 }; this.size = 1; this.low = 0; this.v = o.p; return; } // только крупные кадры, см. single
    if (o.quiet) {
      const v = stage; let side = Math.sign((o.a.x + o.b.x) * Math.cos(v.az) - (o.a.z + o.b.z) * Math.sin(v.az)) || 1; this.size = lerp(2.4, 3.7, this.tall); this.low = lerp(.08, .17, this.tall);
      if (o.mate && this.crowd(o, v.az - side * .22) < this.crowd(o, v.az + side * .22)) side = -side; // мат: с той стороны, где по дороге никто не застит
      this.shot = { az: v.az + side * .22, pol: Math.max(v.pol, 1.22), turn: side * .1 };
      if (o.mate) this.wake({ p: o.by, a: o.by.g.position, b: o.by === o.p ? o.b : o.king, heading: o.heading, mate: true }); // мат тихим ходом: сперва тот, кто его ставит, потом его ход
    } else if (this.board) { // коротко: камера не улетает к паре, а лишь наклоняется к ней от зрителя — видно, что происходит на доске
      const v = stage, B = this.spot(), C = new V3(); let best = null; this.lens = this.fov; this.fov = v.fit(v.pol, v.az).fov; this.mid = o.stand.clone().lerp(B, .5).setY(.5); this.pol0 = clamp(v.pol, .86, 1.25); this.size = lerp(2.7, 4.2, this.tall); this.low = 0; this.in = .32; this.out = .38;
      for (const e of [.28, -.28, .5, -.5]) { const az = v.az + e; C.copy(this.mid).addScaledVector(ray(this.pol0, az, new V3()), -this.size / Math.tan(this.fov * Math.PI / 360)); let cost = Math.abs(e) * .3; for (const q of stage.all) if (q !== o.p && q !== o.v) cost += .4 * this.hides(q, C, o.stand, B); const d = B.x - o.stand.x, z = B.z - o.stand.z; cost += .8 * Math.abs(Math.sin(az) * d + Math.cos(az) * z) / (Math.hypot(d, z) || 1); // чтобы один не закрыл другого
        if (!best || cost < best.cost) best = { cost, az, e }; }
      this.shot = { az: best.az, pol: this.pol0, turn: best.e * .2 };
    } else {
      // центр кадра — посередине между ними, чуть ближе к жертве: в её сторону летят обломки
      const d = this.spot().clone().sub(o.stand).setY(0).normalize(), face = Math.atan2(-d.x, -d.z);
      this.mid = o.stand.clone().lerp(this.spot(), .53); this.top = Math.max(o.p.K.height, o.v.K.height) * (o.p.kind === 'n' || o.p.K.bend ? 1.15 : 1); this.mid.y = this.top * .46;
      this.low = lerp(.04, .05, this.tall);
      let best = null;
      // m = 1 — справа от нападающего, view — с какой стороны виднее его рука
      // смотрим вровень с глазами статуй (eye); закрывает удар — чуть сверху, как прежде
      const robe = 'kqb'.includes(o.p.kind); // в мантии со спины не видно ни лица, ни рук: снимаем сбоку. .58 — прямой угол: ближе волосы и митра закрывают лицо нападающего, дальше .86 спиной встаёт жертва. Факел у короны — поднимаем камеру, и огонь отходит от головы вверх
      const pick = (E) => { for (const pol of !stage.heavy || o.fatal ? [SHOT.pol] : robe ? [SHOT.eye, 1.46, SHOT.pol, 1.36] : [SHOT.eye, SHOT.pol]) for (const m of [1, -1]) for (const e of E) {
        const off = lerp(...(o.off || SHOT.off), e) * m, shot = { az: face + off, pol, turn: SHOT.turn * m }, size = this.frame(shot.az) * SHOT.wide, far = Math.abs(near(stage.az, shot.az) - stage.az); let out = 0; if (o.fatal) { shot.pol = this.knee(size, this.mid.y); const d = 1.3 * size / Math.tan(this.fov * Math.PI / 360); out = Math.max(0, Math.abs(this.mid.x + Math.sin(shot.az) * d) - 4.5, Math.abs(this.mid.z + Math.cos(shot.az) * d) - 4.5); } // out — насколько камера за краем доски: от самого пола там видны ступени
        const cost = this.rate(shot, size) + this.cover(off) + (o.p.K.bend && m !== o.view ? 2 : 0) + .5 * far + (far > CUT ? .5 : 0) + (o.fatal ? 0 : 2.7 * (SHOT.eye - pol)) + (robe ? .8 * Math.abs(.74 - e) : 0) + 1.2 * out + Math.random() * .35; // чуть случайности, чтобы стороны менялись
        if (!best || cost < best.cost) best = { cost, far, shot, size };
      } };
      pick(robe ? [.58, .65, .72, .79, .86] : [0, .25, .5, .75, 1]);
      if (robe && this.lost(best.shot, best.size) > .6) pick([1, 1.12, 1.25]); // белый на белом ряду: заходим чуть спереди, там фон чище
      this.shot = best.shot; this.size = best.size; this.cut = best.far > CUT || !!o.fatal;
      const seen = near(0, this.shot.az - o.heading - Math.PI); if (this.near && (o.mate || Math.abs(seen) > 1.1 || (o.p.kind === 'n' && seen < 0))) this.wake(o); // нападающий проснулся бы спиной к зрителю или, у рыцаря, лицом за мечом
      if (!this.cut) { this.off = this.plan(); if (this.off.size > FEW) { this.cut = true; this.off = null; } } // подлетать, пока с доски тает полряда, некрасиво: тогда меняем кадр через затемнение
    }
  }

  // Где стоит жертва. Не там, где она сейчас: в размене она ещё въезжает на свою клетку
  spot() { return this.at || this.v.g.position; }

  // Полкадра в высоту, чтобы пара поместилась с запасом: ближняя к камере фигура выглядит крупнее и дальше от середины
  frame(az) {
    const c = Math.cos(az), s = Math.sin(az), t = Math.tan(this.fov * Math.PI / 360), side = this.asp * lerp(.84, .95, this.tall), M = this.mid;
    let size = this.top / 2 / lerp(.72, .60, this.tall);
    for (let i = 0; i < 3; i++) for (const [P, K] of [[this.stand, this.p.K], [this.spot(), this.v.K]]) {
      const x = P.x - M.x, z = P.z - M.z, D = size / t;
      size = Math.max(size, (Math.abs(x * c - z * s) + K.radius * lerp(1, .9, this.tall)) * D / (D - (x * s + z * c)) / side);
    }
    return size;
  }

  // Откуда смотрит зритель: по полу, от точки на доске к камере показа
  toEye() { const az = this.shot.az + this.shot.turn * .5; return new V3(Math.sin(az), 0, Math.cos(az)).normalize(); }

  // Насколько неудачен ракурс: сколько статуй закрывает пару, не упёрлись ли в колонны, что видно за парой
  rate(s, size) {
    const C = this.mid.clone().addScaledVector(ray(s.pol, s.az, new V3()), -size / Math.tan(this.fov * Math.PI / 360));
    let n = 0; for (const q of this.stage.all) if (q !== this.p && q !== this.v) { const k = this.hides(q, C, this.stand, this.spot()); n += k * .35 || .2 * this.before(q, C, PA.copy(this.stand).setY(this.mid.y), PB.copy(this.spot()).setY(this.mid.y), Math.tan(this.fov * Math.PI / 360)); } // такие статуи всё равно исчезнут, но лучше без этого
    if (Math.abs(C.x) > 5.9 || Math.abs(C.z) > 7.5) n += 4;
    const lean = this.stand.clone().lerp(this.spot(), .35); // в ударе голова нападающего уходит вперёд
    for (const u of [.2, .9]) { C.copy(this.mid).addScaledVector(ray(s.pol, s.az + s.turn * u, PA), -size / Math.tan(this.fov * Math.PI / 360)); n += 1.8 * (Math.max(this.fire(this.p, this.stand, C), this.fire(this.p, lean, C)) + this.fire(this.v, this.spot(), C)); }
    return n + this.lost(s, size) + .8 * Math.abs(Math.sin(s.az + s.turn / 2)); // за доской лучше всего арка с окном и факелы — она у коротких сторон
  }

  // Передняя из двух закрывает заднюю, если не ниже неё, а вбок они почти не разошлись: такую пару смотрим больше сбоку
  cover(off) {
    const d = (this.p.K.height - this.v.K.height) * Math.sign(Math.cos(off));
    return 3.2 * clamp((d + .3) / .45, 0, 1) * clamp(1 - Math.abs(Math.sin(off)) / .8, 0, 1);
  }

  // 0 — не мешает, 1 — закрывает нападающего или жертву, 2 — стоит у самой камеры
  hides(q, C, A, B) {
    const g = q.g.position, r = q.K.radius, H = q.K.height + .05;
    if (Math.hypot(C.x - g.x, C.z - g.z) < r + .8 + 2.5 * (this.pad || 0) && C.y < H + .5) return 2;
    for (const P of [A, B]) {
      const dx = P.x - C.x, dz = P.z - C.z, l2 = dx * dx + dz * dz || 1e-6, t = ((g.x - C.x) * dx + (g.z - C.z) * dz) / l2;
      if (t < .05 || t > .97 || Math.hypot(C.x + dx * t - g.x, C.z + dz * t - g.z) > r + .22 + (this.pad || 0)) continue;
      if (lerp(C.y, .25, t) < H) return 1;
    }
    return 0;
  }

  // Стоит сразу за головой того, кто снят крупно: на картинке он растёт из неё. P — середина кадра, size — его полвысоты. Дальше BACK клеток — уже фон
  behind(q, C, P, size) {
    const g = q.g.position, dx = P.x - C.x, dz = P.z - C.z, d = Math.hypot(dx, dz) || 1e-6, t = ((g.x - C.x) * dx + (g.z - C.z) * dz) / (d * d), far = (t - 1) * d; if (far < .1 || far > BACK) return 0;
    const side = Math.abs((g.x - C.x) * dz - (g.z - C.z) * dx) / d / t, top = C.y + (q.K.height - C.y) / t - P.y; // куда попал бы его силуэт в плоскости лица
    return side < q.K.radius / t + Math.max(size * .75, .54) && top > -size ? 1 : 0; // .54 — лёжа крупный кадр широкий: у его края торчал бы кусок чужой статуи
  }
  // Стоит ближе к камере, чем те, кого снимают, и попадает в кадр: каска у нижнего края отвлекает, даже если никого не закрыла. tan — тангенс половины угла зрения
  before(q, C, A, B, tan, gap = .45) { // gap — насколько ближе пары
    const x0 = (A.x + B.x) / 2 - C.x, z0 = (A.z + B.z) / 2 - C.z, d = Math.hypot(x0, z0) || 1e-6, fx = x0 / d, fz = z0 / d, on = (P) => (P.x - C.x) * fx + (P.z - C.z) * fz, g = q.g.position, z = on(g); if (z < .05 || z > Math.min(on(A), on(B)) - gap + (this.pad || 0)) return 0;
    const side = Math.abs((g.x - C.x) * fz - (g.z - C.z) * fx), up = (A.y + B.y) / 2 - C.y; // up — насколько камера смотрит вверх или вниз на этом расстоянии. Вбок — с запасом: камера едет за нападающим, и у края фигура должна растаять раньше, чем войдёт в кадр
    return side - q.K.radius - .3 - (this.pad || 0) < this.asp * tan * z && q.K.height - C.y + (this.pad || 0) > (up / d - tan * 1.12) * z ? 1 : 0;
  }
  // Сколько чужих окажется между камерой и ходом a → b
  crowd({ p, a, b }, az) {
    const t = Math.tan(this.fov * Math.PI / 360), C = new V3(), A = new V3(); let n = 0;
    for (const e of [0, .5, 1]) { A.lerpVectors(a, b, e).setY(.55); C.copy(A).addScaledVector(ray(Math.max(this.stage.pol, 1.22), az, new V3()), -this.size / t); for (const q of this.stage.all) if (q !== p) n += this.hides(q, C, A, A) || this.before(q, C, A, A, t, FRONT); }
    return n;
  }
  // Касается ли на экране силуэт q головы героя p — на любом расстоянии: корона из-за шляпы видна и через всю доску. pad — запас
  halo(q, C, p, pad = HALO) {
    const S = skull(p.K); if (!S) return 0; const o = p.g.position, yaw = p.face + p.turn, c = Math.cos(yaw), s = Math.sin(yaw), hx = o.x + S.x * c + S.z * s - C.x, hz = o.z - S.x * s + S.z * c - C.z, d = Math.hypot(hx, hz) || 1e-6, fx = hx / d, fz = hz / d;
    const g = q.g.position, X = g.x - C.x, Z = g.z - C.z, r = (X * fx + Z * fz) / d; if (r < .2) return 0; const side = X * fz - Z * fx, far = Math.abs(side) - (S.w + pad) * r; if (far > q.K.widest) return 0; // r — во сколько раз q дальше головы
    const lo = C.y + (o.y + S.lo - pad - C.y) * r - g.y, hi = C.y + (o.y + S.hi + pad - C.y) * r - g.y; if (lo > q.K.height || hi < 0) return 0;
    const m = -Math.sign(side) || 1; return far < 0 || far < wide(q.K, Math.max(0, lo), Math.min(q.K.height, hi), Math.atan2(-fx * m, fz * m) + q.face + q.turn, 1) ? 1 : 0;
  }
  // Кто задевает голову p хоть раз, пока камера поворачивается от az на turn: их прячем сразу, а не посреди кадра
  crown(p, tgt, pol, az, turn, d) {
    const out = new Set(), C = new V3(); for (const u of [0, .35, .7, 1, 1.3]) { C.copy(tgt).addScaledVector(ray(pol, az + turn * u, new V3()), -d * lerp(1.06, .94, u)); for (const q of this.stage.all) if (q !== p && q !== this.v && !out.has(q) && this.halo(q, C, p)) out.add(q); }
    return out;
  }
  // Какая доля глаз и рта закрыта собственным оружием или мордой коня. M — stage.mask
  blind(M, C) {
    if (!M) return 0; let n = 0; const p = M.pts; for (const e of M.eyes) { const X = C.x - e.x, Y = C.y - e.y, Z = C.z - e.z, l = Math.hypot(X, Y, Z), x = X / l, y = Y / l, z = Z / l; for (let i = 0; i < p.length; i += 3) { const a = p[i] - e.x, b = p[i + 1] - e.y, c = p[i + 2] - e.z, t = a * x + b * y + c * z; if (t > .05 && t < l && a * a + b * b + c * c - t * t < .0025) { n++; break; } } }
    return n / M.eyes.length;
  }
  // Свои позади статуи: белая на фоне белого ряда теряется. 0 — чистый фон, 1 — сливается
  lost(s, size) { const C = this.mid.clone().addScaledVector(ray(s.pol, s.az + s.turn * .5, PA), -size / Math.tan(this.fov * Math.PI / 360)); return this.blend(this.p, this.stand, C) + this.blend(this.v, this.spot(), C); }
  blend(p, P, C) {
    const X = P.x - C.x, Z = P.z - C.z, d = Math.hypot(X, Z) || 1e-6, fx = X / d, fz = Z / d; let n = 0;
    for (const q of this.stage.all) { if (q === this.p || q === this.v || q.side !== p.side || q.gone) continue; const g = q.g.position, x = g.x - C.x, z = g.z - C.z, far = x * fx + z * fz; if (far < d + .3) continue; n += .5 * clamp(1.5 - Math.abs(x * fz - z * fx) * d / far / (p.K.radius * .8), 0, 1) * d / far; }
    return Math.min(1, n) * (this.fatal && p === this.v ? 3 : p.side === 'w' ? 1 : .3); // тёмные тонут в полутьме зала и мешают меньше. Мат снят от пола: кто стоит за жертвой, встаёт над ней во весь рост
  }
  // Факел за самой головой p или прямо над ней: на картинке он растёт из короны. 1 — ровно за ней, 0 — рядом. P — где p стоит
  fire(p, P, C) {
    const S = skull(p.K), F = this.stage.hall && this.stage.hall.flames; let n = 0; if (!S || !F) return 0; const X = P.x - C.x, Z = P.z - C.z, d = Math.hypot(X, Z) || 1e-6, fx = X / d, fz = Z / d;
    for (const { position: m } of F) { const x = m.x - C.x, z = m.z - C.z, r = (x * fx + z * fz) / d; if (r < 1) continue; const up = m.y - C.y - (P.y + S.hi - C.y) * r; // насколько огонь выше макушки
      if (m.y + .6 > C.y + (P.y + S.lo - C.y) * r) n = Math.max(n, clamp(2 - 1.6 * Math.abs(x * fz - z * fx) / ((S.w + .06) * r + .3), 0, 1) * clamp((.2 * r + .5 - up) / .45, 0, 1)); }
    return n;
  }
  // Кто мешает крупному кадру: перед лицом или сразу за ним
  spoils(q, C, P, size) { return this.hides(q, C, P, P) || this.before(q, C, P, P, size / P.distanceTo(C)) || .8 * this.behind(q, C, P, size); }

  // Пробуждение отдельным кадром, лицом к зрителю: heading — куда стоит нападающий, дальше склейка на общий кадр
  // way — один из трёх кадров, чтобы вступления не повторялись: по пояс, снизу и сбоку, одно лицо. mate — снизу, от самой доски: сразу видно, что это не рядовое взятие
  wake({ p, a, v, b, heading: head, mate, way = 0 }) {
    const W = mate ? (p.kind === 'n' ? { pol: 1.62, size: 1.15, up: .95, off: .25 } : { pol: 1.76, size: 1.3, up: .88, off: 0 }) : // рыцаря — не так снизу: морда коня закрыла бы шлем
       [{ pol: 1.5, size: 1, up: 1, off: 0 }, { pol: 1.68, size: 1.2, up: .92, off: .3 }, { pol: 1.47, size: p.kind === 'n' ? .72 : .56, up: 1.17, off: .1, fov: 32 }][way]; // одно лицо — издалека и узким углом: вблизи камера режет щит и руку
    const fov = Math.min(this.fov, W.fov || 99);
    const g = v ? v.g.position : b, full = near(0, Math.atan2(a.x - g.x, a.z - g.z) - head), to = clamp(full, -.7, .7), knight = p.kind === 'n', size = this.bust(p) * W.size, pol = W.pol, M = this.stage.mask(p), N = v && !knight ? this.stage.mask(p, undefined, p.turn + near(0, full)) : M, line = v && !knight ? -Math.sign(Math.sin(this.shot.az - Math.atan2(a.x - g.x, a.z - g.z))) : 0; let best = null; // line — с какой стороны от пары общий план: оттуда же снимаем и лицо, иначе фигуры на экране меняются местами
    for (const e of (knight ? [.3, .4, .5, .6, .7, .8, .9] : [.3, -.3, .5, -.5, .4, -.4, .6, -.6, .7, -.7, .8]).map((x) => x + W.off * Math.sign(x)).concat(line && Math.abs(full) < 2 ? [.2, .35, .5, .7].map((x) => full - to * .5 + line * x) : [])) { // последние — оттуда, куда он повернётся: сначала в профиль, потом лицом
      const az = head + Math.PI + to * .5 + e, tgt = a.clone().setY(p.K.height * (knight ? .66 : .72) * W.up), C = tgt.clone().addScaledVector(ray(pol, az, new V3()), -size / Math.tan(fov * Math.PI / 360)); let cost = Math.abs(to * .5 + e) + (this.blind(M, C) + this.blind(N, C)) + .8 * this.fire(p, a, C) + (knight ? 2 * clamp((mate ? .7 : .3) - to * .5 - e, 0, 1) : e < 0 ? .5 : 0) + Math.random() * .2; // оружие у всех справа: слева оно не закрывает лица
      for (const q of this.stage.all) if (q !== p) cost += (q === v ? 2 : .3) * Math.min(1, this.spoils(q, C, tgt, size));
      if (Math.abs(C.x) > 5.9 || Math.abs(C.z) > 7.5) cost += 3; const end = line * (e + to * .5 - full); if (line) cost += 4 * clamp(.32 - end, 0, .32) + (end < 0 ? (Math.abs(full) < 2 ? 5 : 1.5) : 0); const gone = this.crown(p, tgt, pol, az, -.12 * Math.sign(e), tgt.distanceTo(C)); cost += TOUCH * gone.size;
      if (!best || cost < best.cost) best = { cost, az, tgt, e, gone, alone: !!v && !!this.spoils(v, C, tgt, size) };
    }
    this.look = { of: p, az: best.az, turn: -.12 * Math.sign(best.e), size, tgt: best.tgt, t: 0, fov, pol, wake: true, alone: best.alone, gone: best.gone, sec: 1.2 }; this.cut = true; // alone — жертва стоит вплотную, прямо перед лицом: пока её нет. near не трогаем: после склейки камера отъезжает от него к обоим
  }

  // Лицо жертвы крупно: склейка на полсекунды. at — середина глаз, half — полширины кадра, head — куда смотрит лицо (угол), body — куда стоит сама статуя, from — где стоит нападающий.
  // Камера чуть сбоку от взгляда и с той же стороны от пары, что и в общем кадре; кто оказался перед ней — на это время исчезает
  // mask — что у самой жертвы может закрыть лицо, up — насколько она смотрит вверх. Середина кадра — середина головы, а не глаза: они впереди, и лицо уходило к краю
  face({ at, half, head, body, from, mask, up = 0 }) {
    if (!this.goal) return; // показ уже пропустили касанием
    const S = skull(this.v.K), h = head - this.v.K.bend.fwd, ox = S.cx - S.x, oz = S.cz - S.z, cs = Math.cos(h), sn = Math.sin(h), mid = new V3(ox * cs + oz * sn, 0, oz * cs - ox * sn).add(at), pol = (this.v.kind === 'n' ? 1.4 : 1.5) - up, size = Math.max(.27, 1.15 * Math.max(half, S.w) / this.asp), d = size / Math.tan(FACE * Math.PI / 360), line = Math.atan2(from.x - at.x, from.z - at.z), side = Math.sign(Math.sin(this.shot.az - line)), straight = !!(this.look && this.look.wake); let best = null; // straight — общего плана перед этим не было
    for (const m of [.45, .55, .65, .75, .85, 1, .35, .25]) for (const e of [side, -side]) {
      const az = head + Math.PI + m * e, C = mid.clone().addScaledVector(ray(pol, az, new V3()), -d), t = Math.max(0, (from.x - at.x) * Math.sin(az) + (from.z - at.z) * Math.cos(az)), off = Math.hypot(from.x - at.x - Math.sin(az) * t, from.z - at.z - Math.cos(az) * t);
      let cost = m + (e === side ? 0 : straight ? 6 : 1) + 1.5 * this.blind(mask, C) + .4 * this.fire(this.v, this.spot(), C) + 2 * clamp((this.p.K.radius + .06 - off) / .2, 0, 1) * (t < d + .4 ? 1 : 0); for (const q of this.stage.all) if (q !== this.p && q !== this.v) cost += .25 * Math.min(1, this.spoils(q, C, at, size)); const gone = this.crown(this.v, mid, pol, az, -.12 * e, d); gone.delete(this.p); cost += TOUCH * gone.size;
      if (!best || cost < best.cost) best = { cost, az, gone, turn: -.12 * e, clear: t < .05 || off > this.p.K.radius + size * this.asp + .1 };
    }
    this.look = { az: best.az, turn: best.turn, size, tgt: mid, t: 0, fov: FACE, pol, gone: best.gone, sec: .5, head: this.v }; this.p.g.visible = best.clear; this.veil(9);
  }
  // Кадр одной статуи, склейкой: из таких собраны шах, превращение и мат. p — кто в кадре, at — середина, size — полвысоты, head — куда она смотрит,
  // offs — насколько камере можно отойти от её взгляда, pol — наклон, sec — сколько длится. false — показ уже пропустили касанием
  single({ p, at, size, head, offs, pol = 1.5, fov, sec = 1, whole }) { // whole — во весь рост: за голову не держимся
    if (!this.goal) return false; if (this.board) { this.board = false; this.fov = this.lens; } fov = fov || this.fov;
    const d = size / Math.tan(fov * Math.PI / 360); let best = null;
    for (const e of offs) {
      const az = head + Math.PI + e, C = at.clone().addScaledVector(ray(pol, az, new V3()), -d); let cost = .6 * Math.abs(e) + Math.random() * .2;
      for (const q of this.stage.all) if (q !== p) cost += .3 * this.spoils(q, C, at, size); if (!whole) cost += .5 * this.fire(p, p.g.position, C);
      if (Math.abs(C.x) > 5.9 || Math.abs(C.z) > 7.5) cost += 3; const gone = whole ? null : this.crown(p, at, pol, az, -.1 * Math.sign(e), d); if (gone) cost += TOUCH * gone.size;
      if (!best || cost < best.cost) best = { cost, az, e, gone };
    }
    this.back(); this.solo = this.cut = true; this.quiet = false; this.near = this.close = 0; this.p = this.v = p; this.stage.unveil(p); this.shot = { ...this.shot, az: best.az, turn: 0 };
    this.look = { az: best.az, turn: -.1 * Math.sign(best.e), size, tgt: at.clone(), t: 0, fov, pol, sec, gone: best.gone, wake: true }; if (this.k === 1) this.veil(9); return true;
  }
  // Строй победителей: камера напротив, низко, за ними зал. list — фигуры, mid — середина строя, az — с какой стороны их лица. Чужие, что встали между ними и камерой, на это время исчезают.
  // sword(секунда) — точки меча короля, пока он поднимается, fires — языки факелов. Меч под самым пламенем похож на свечу, поэтому из близких ракурсов берём тот, где они порознь (CANDLE). Король ушёл далеко от своих — кадр сдвигается к нему: он и меч видны целиком
  host(list, mid, az, sword = () => [], fires = []) {
    if (!this.goal) return; const c = Math.cos(az), s = Math.sin(az), tall = this.tall, fov = lerp(34, 46, tall), wide = Math.max(...list.map((p) => Math.abs((p.g.position.x - mid.x) * c - (p.g.position.z - mid.z) * s))) + .6, size = clamp(wide / this.asp, lerp(1.6, 2.1, tall), lerp(2.1, 3.9, tall)), e = mid.x * c - mid.z * s > 0 ? -.3 : .3, sec = 1.5;
    let L = null, best = 1e9; for (const pol of [1.36, 1.41, 1.30]) for (let i = 0; i < 41; i++) {
      const x = e + (i & 1 ? 1 : -1) * Math.ceil(i / 2) * .04, far = Math.abs(x - e) + 4 * Math.abs(pol - 1.36); if (far >= best) continue;
      const o = { az: az + x, turn: -x * .5, pol, fov, size, tgt: mid.clone().setY(size * lerp(.56, .42, tall)), sec }; this.whole(o, sword(.9)); const cost = far + 30 * Math.max(0, CANDLE * 1.5 - this.apart(o, sword, fires)); if (cost < best) { best = cost; L = o; }
    }
    const only = new Set([...this.stage.all].filter((q) => !list.includes(q) && (q.g.position.x - mid.x) * s + (q.g.position.z - mid.z) * c > -1)); this.back(); this.solo = this.cut = true; this.quiet = false; this.near = this.close = 0;
    this.look = { ...L, t: 0, only, gone: new Set(), wake: true }; this.veil(9);
  }
  // Двое в одном кадре во весь рост, как бы далеко ни стояли: рядом — сбоку, через всю доску — из-за плеча, узким углом, чтобы дальний не терялся. Берём ракурс, где меньший из двоих крупнее всего. Кто их закрывает, на это время исчезает.
  // a — кто ближе к зрителю: через его плечо и смотрим. false — показывать нечего: вышли бы не крупнее, чем на доске
  pair(a, b, sec) {
    if (!this.goal) return false; const mid = a.g.position.clone().add(b.g.position).multiplyScalar(.5), fov = 22, X = this.asp * .88; let best = null;
    const line = Math.atan2(a.g.position.x - b.g.position.x, a.g.position.z - b.g.position.z), list = [a, b].map((p) => ({ p, r: p.K.radius * .8, h: p.K.height }));
    for (const off of [.16, .22, .3, .4, .55, .75, 1, 1.25, 1.5]) for (const side of [1, -1]) for (const pol of [1.46, 1.38, 1.3]) {
      const o = { az: line + off * side, turn: 0, pol, fov, size: 1.2, tgt: mid.clone().setY(.9), sec }; let box = null;
      for (let n = 0; n < 7; n++) { // подвинуть и отойти, пока оба не встанут в кадр
        const { see, move } = this.sight(o, .5); box = list.map(({ p, r, h }) => { const g = p.g.position, lo = see(PA.copy(g).setY(0)), hi = see(PA.copy(g).setY(h)); return [Math.min(lo[0], hi[0]) - r * lo[2], lo[1] - r * lo[2] * Math.cos(pol), Math.max(lo[0], hi[0]) + r * lo[2], hi[1], lo[2]]; });
        const l = Math.min(box[0][0], box[1][0]), d = Math.min(box[0][1], box[1][1]), q = Math.max(box[0][2], box[1][2]), u = Math.max(box[0][3], box[1][3]), z = (box[0][4] + box[1][4]) / 2; if (n < 6) { move((l + q) / 2 / z, (d + u) / 2 / z); o.size *= clamp(Math.max((q - l) / 2 / X, (u - d) / 2 / .82), .5, 2); }
      }
      if (box.some((v) => !(v[4] > 0))) continue; const C = this.sight(o, .5).eye, off_ = new Set([...this.stage.all].filter((q) => q !== a && q !== b && this.screens(q, C, o, list, box))), small = Math.min(box[0][3] - box[0][1], box[1][3] - box[1][1]), cost = -small + .012 * off_.size + (box[0][2] > box[1][0] && box[1][2] > box[0][0] ? .25 : 0); if (!best || cost < best.cost) best = { cost, o, only: off_, small };
    }
    if (!best || best.small < .3) return false; this.back(); this.solo = this.cut = true; this.quiet = false; this.near = this.close = 0; this.look = { ...best.o, t: 0, only: best.only, gone: new Set(), wake: true }; if (this.k === 1) this.veil(9); return best;
  }
  // Закрывает ли q на экране кого-то из list (box — где они на экране) или стоит в кадре ближе их обоих
  screens(q, C, o, list, box) {
    const { see } = this.sight(o, .5), g = q.g.position, r = q.K.radius, lo = see(PA.copy(g).setY(0)), hi = see(PA.copy(g).setY(q.K.height)), from = (v) => Math.hypot(C.x - v.x, C.z - v.z), d = from(g), D = list.map(({ p }) => from(p.g.position)); if (d < 2 || (d < Math.min(...D) + .5 && Math.abs(lo[0]) - r * lo[2] < this.asp && hi[1] > -1)) return true;
    return list.some((_, i) => D[i] > d && lo[0] + r * lo[2] > box[i][0] && lo[0] - r * lo[2] < box[i][2] && hi[1] > box[i][1] + .12 * (box[i][3] - box[i][1]) && lo[1] - r * lo[2] < box[i][3]);
  }
  // Где точка окажется на экране в доле w кадра: вправо и вверх от середины, единица — полвысоты экрана, и сколько таких единиц в клетке. move — сдвинуть взгляд на столько же
  sight({ az, turn, pol, fov, size, tgt }, w) {
    const a = az + turn * w, tan = Math.tan(fov * Math.PI / 360), f = ray(pol, a, new V3()), r = new V3(Math.cos(a), 0, -Math.sin(a)), u = new V3().crossVectors(r, f), eye = tgt.clone().addScaledVector(f, -size * lerp(1.06, .94, w) / tan), q = new V3();
    return { eye, see: (p) => { q.copy(p).sub(eye); const z = q.dot(f) * tan; return [q.dot(r) / z, q.dot(u) / z, 1 / z]; }, move: (x, y) => { tgt.addScaledVector(r, x).y += y; } };
  }
  // Меч целиком в кадре: сдвинуть взгляд вбок и вверх, а если король у самой камеры — отойти
  whole(o, sword) {
    const X = this.asp * .8, Y = .9; for (let n = 0; n < 6; n++) {
      let dx = 0, dy = 0; for (const w of [.3, 1]) { const { see } = this.sight(o, w); for (const p of sword) { const [x, y, z] = see(p); if (Math.abs(x) - X > Math.abs(dx) * z) dx = (x - Math.sign(x) * X) / z; if (y - Y > dy * z) dy = (y - Y) / z; } }
      if (!dx && !dy) return; this.sight(o, .6).move(dx * 1.05, Math.min(dy, .25)); if (dy > .25) o.size *= 1.08; }
  }
  // Самый тесный за весь кадр просвет на экране между мечом и пламенем, в долях короткой стороны экрана. Пламя прямо над остриём считается втрое ближе, чем сбоку
  apart(o, sword, fires) {
    let gap = 9; for (const w of [.23, .29, .36, .5, .65, .8, 1]) { // меч поднимается, пока гаснет прежняя картинка: кадр отстаёт от него на .17 с
      const { see } = this.sight(o, w), S = sword(w * o.sec + .17).map(see);
      for (const p of fires) { const [x, y, n] = see(p); if (n < 0 || Math.abs(x) > this.asp + .3 * n || y - .2 * n > 1) continue; for (const [X, Y] of S) gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(x - X) - .3 * n), .35 * Math.max(0, y - .2 * n - Y, Y - y - 1.5 * n))); } // язык: .3 в стороны, от −.2 до 1,5 вверх
    }
    return gap * .5 / Math.min(1, this.asp);
  }
  // Тот же кадр плавно переезжает: новая середина и размер
  move(tgt, size, sec) { const L = this.look; if (!L) return; if (!L.next) this.expect(tgt, size); L.to = { tgt, size, sec, t: L.t, from: L.tgt.clone(), was: L.size }; }
  // Из крупного кадра — домой одним движением, без затемнения: камера поднимается и отходит, доска открывается вся
  leave(sec) {
    const L = this.look; if (!L || !this.goal) return; const u = L.t / L.sec;
    this.size = L.size * lerp(1.06, .94, Math.min(u, 1.3)) / lerp(1.12, .95, 1 - Math.exp(-this.t * .5)); this.fov = L.fov; this.tgt.copy(L.tgt); this.shot = { az: L.az + L.turn * u, pol: L.pol || 1.5, turn: 0 };
    this.look = null; this.room = 1; this.cut = false; this.goal = 0; this.ahead = 1.35; this.away = true; this.out = sec;
  }
  // Полвысоты кадра по пояс: рыцарь с конём шире остальных
  bust(p) { return Math.max(lerp(.66, .62, this.tall) * p.K.height / 1.5, p.kind === 'n' ? .43 / this.asp : 0); }

  back() { if (!this.look) return; if (!this.look.wake && this.p.kind === 'n') { this.met = true; this.tgt.copy(this.mid); this.room = this.both(); this.hold_(this.tgt, this.p.g.position); } this.look = null; this.p.g.visible = true; this.veil(9); }

  stop(fast) { if (!this.solo) this.back(); if (this.goal && this.k) this.ahead = ease(Math.min(1, this.k * 1.9)) / ease(this.k); this.goal = 0; if (fast) this.out = Math.min(this.out, .28); }
  // Через сколько погаснет прежняя картинка и покажется новый кадр
  get blink() { return this.k === 1 ? 0 : (1 - this.fade) * .16 + .01; }
  // Насколько убраны панели: в коротком показе они остаются
  get bars() { return this.board ? (this.prev && !this.prev.board ? this.prev.k : 0) : null; }
  done() { return new Promise((r) => { if (this.over) r(); else this.ends.push(r); }); }

  step(dt) {
    this.t += dt; if (this.look && this.k === 1) this.look.t += dt;
    // прежний показ ещё возвращался — досматриваем его возврат из-под нового; из короткого в короткий камера идёт прямо, не заворачивая домой
    if (this.prev && (this.k === 1 || (!(this.prev.board && this.goal) && (this.prev.k -= dt / this.prev.out) <= 0))) this.prev = null;
    if (!this.cut) this.fade = Math.max(0, this.fade - dt / .26);
    if (!this.cut) this.k = clamp(this.k + (this.goal ? dt / this.in : -dt / this.out), 0, 1);
    else if (this.k !== this.goal) { this.fade = Math.min(1, this.fade + dt / .16); if (this.fade === 1) { this.k = this.goal; this.veil(9); if (!this.k) this.rest(); } } // погасили, сменили кадр, проявили
    else this.fade = Math.max(0, this.fade - dt / (this.solo && this.brisk && !this.goal ? .18 : .26)); // к доске — быстрее: её и ждут
    if (this.soon && !this.goal && (this.k < .4 || this.fade === 1)) { this.soon(); this.soon = null; }
    this.follow(dt); this.veil(dt);
    if (this.k === 0 && !this.goal && !this.fade) { this.over = true; this.rest(); for (const q of this.stage.all) this.stage.unveil(q); this.ends.forEach((r) => r()); }
  }

  // Камера ведёт того, кто ходит
  follow(dt) {
    const P = this.p.g.position, want = this.want || (this.want = new V3());
    if (this.solo) want.copy(this.tgt); else if (this.board) want.copy(this.mid); else if (this.quiet) { want.copy(P); if (this.meet) want.lerp(this.meet, .7); want.setY(.55); } // meet — мат: камера ждёт фигуру у её клетки
    else { const hop = this.p.kind === 'n', c = this.met ? 1 : clamp(1 - Math.hypot(P.x - this.stand.x, P.z - this.stand.z) / (hop ? 1.7 : 3.2), 0, 1); want.copy(P).setY(this.mid.y + (hop ? P.y * .6 : 0)).lerp(this.mid, ease(c)); } // за рыцарем камера следит на взлёте, после лица жертвы — сразу на обоих
    if (!this.solo && !this.quiet && !this.board) { const w = this.met || this.close === 0 ? this.both() : 1; this.room += (w - this.room) * (1 - Math.exp(-dt * 7)); this.hold_(want, P); }
    if (this.near !== this.close) this.near = this.close + (this.near - this.close) * Math.exp(-dt * 3.2);
    if (this.near > .001) want.lerp((this.head || (this.head = new V3())).copy(P).setY(this.p.K.height * .70), ease(this.near));
    this.tgt.lerp(want, 1 - Math.exp(-dt * (this.quiet || this.solo ? 7 : lerp(7, 18, clamp(Math.hypot(P.x - this.stand.x, P.z - this.stand.z) / 2, 0, 1))))); // далеко идёт быстро — камера не отстаёт
  }

  // Во сколько раз отъехать, чтобы поместились и нападающий на подходе, и жертва. Не больше чем в полтора: издалека важнее он сам
  both() { const c = Math.cos(this.shot.az), s = Math.sin(this.shot.az), A = this.p.g.position, B = this.v.gone || this.v.g.position; return clamp((Math.abs((A.x - B.x) * c - (A.z - B.z) * s) + (this.p.K.radius + this.v.K.radius) * 1.1) / (1.88 * this.asp * this.size), 1, 1.5); }
  // Нападающий идёт издалека, а смотрим мы уже туда, где он ударит: пока он на краю узкого экрана, кадр сдвигается к нему — иначе его режет пополам
  hold_(want, P) {
    const { az, pol } = this.shot, H = this.size * this.room, c = Math.cos(az), s = Math.sin(az), t = Math.tan(this.fov * Math.PI / 360), x = P.x - want.x, z = P.z - want.z, D = H / t - (x * s + z * c) * Math.sin(pol);
    const side = x * c - z * s, over = Math.abs(side) + this.p.K.radius * 1.15 - this.asp * t * D * .94; if (over > 0) { const k = Math.sign(side) * over; want.x += c * k; want.z -= s * k; }
  }

  // after — что вернуть на место, пока экран тёмный
  rest() { const f = this.after, s = this.stage; this.after = null; if (f) f(); if (s.lay) { const to = s.lay; s.lay = null; s.slide(to); } } // lay — место под окно итога: доска встаёт туда, пока темно

  // Куда смотрит крупный кадр: за идущим нападающим он едет
  aim() { const L = this.look; return L && (L.ride ? this.carry(L.tgt.clone(), L) : L.tgt); }
  // Мешает ли q кадру, если камера в точке C; M — куда она смотрит
  mess(q, C, M = this.aim()) {
    const L = this.look, A = this.p.g.position, B = this.v ? this.v.gone || this.v.g.position : A, tan = Math.tan((L ? L.fov : this.fov) * Math.PI / 360), near = this.near > .5 && this.size * .6, hero = L ? (L.gone ? L.of || (L.wake ? this.p : this.v) : null) : near ? this.p : null; // hero — чья голова крупно; near — нападающий пока один, по пояс
    if (hero && ((L && L.gone.has(q)) || this.halo(q, C, hero, (L ? HALO : .1) + (this.pad || 0)))) return 1;
    if (L) return this.spoils(q, C, M, L.size) || (L.wake && !L.of && this.before(q, C, PB.copy(B).setY(M.y), PB, tan));
    if (near) return this.spoils(q, C, this.tgt, near);
    return this.hides(q, C, A, B) || (!this.board && this.before(q, C, PA.copy(A).setY(this.tgt.y), PB.copy(B).setY(this.tgt.y), tan, this.quiet ? FRONT : .45));
  }

  // Кого не будет видно до следующей склейки: камера проходит свой путь заранее, без картинки, и все, кто помешает хоть раз, исчезают сразу — в темноте или пока она далеко. Вблизи никто не тает и не просвечивает.
  // keep — кого уже убрали
  plan(keep) {
    const off = new Set(keep), s = this.stage, L = this.look, real = this.p, hero = (L && L.of) || real, at = real.g.position, T = .05; if (this.solo && !L) return off;
    const ghost = () => Object.assign(Object.create(this), { tgt: this.tgt.clone(), dir: new V3(), under: new V3(), want: null, head: null, prev: null, pad: .05, k: this.cut || L ? 1 : this.k, p: Object.create(real, { g: { value: { position: at.clone() } } }) });
    const see = (g) => { if (g.k < AWAY) return; const C = g.eye(s.usual), M = g.aim(); for (const q of s.all) if (q !== hero && q !== this.v && !off.has(q) && g.mess(q, C, M)) off.add(q); };
    if (L) {
      const g = ghost(), M = g.look = { ...L, tgt: L.tgt.clone() }, end = Math.max(L.sec * 1.3, L.t); for (; M.t <= end + T; M.t += T) see(g);
      if (L.next) { M.to = null; for (const e of [.35, .7, 1]) for (M.t = 0; M.t <= end; M.t += .3) { M.tgt.lerpVectors(L.tgt, L.next.tgt, e); M.size = lerp(L.size, L.next.size, e); see(g); } }
      if (L.ride) { M.of = g.p; const to = L.by.clone().normalize(); for (const u of [0, -.14, .14]) { M.lean = L.lean.clone().addScaledVector(to, u); for (const e of u ? [.4, .7, 1] : [.2, .4, .6, .8, 1]) for (M.t = 0; M.t <= end; M.t += u ? .6 : .3) { g.p.g.position.copy(L.ride).addScaledVector(L.by, e); see(g); } } } // едет вместе с нападающим, а тот ещё и качнётся: u — на сколько
      if (L.head) { M.head = null; const H = s.head(L.head).setY(L.tgt.y); for (const e of [0, .5, 1, 1.4]) for (M.t = 0; M.t <= end; M.t += .2) { M.tgt.lerpVectors(H, L.tgt, e); see(g); } } // жертва ещё поворачивает голову: кадр пойдёт за ней
      return off;
    }
    const from = at.clone(), b = this.b || from, stand = this.quiet ? b : this.stand, lead = this.close ? Math.max(0, (this.pre || .5) - this.t) : 0, hop = real.kind === 'n' && !this.met ? 1.1 : 0;
    for (const x of [.75, 1.2]) { // подойти она может чуть быстрее и чуть медленнее, а рыцарь перед прыжком ещё и приседает
      const g = ghost(), P = g.p.g.position, walk = (this.walk || .7) * x, go = lead + (hop && x > 1 ? .4 : 0); see(g);
      for (let t = 0; t < go + 3; t += T) { const e = clamp((t - go) / walk, 0, 1); P.lerpVectors(from, stand, e).lerp(b, clamp((t - go - walk - 1.5) / .4, 0, 1)); P.y += hop * Math.sin(e * Math.PI); if (t >= lead) g.close = 0; g.t += T; g.k = Math.min(1, g.k + T / this.in); g.follow(T); see(g); }
    }
    return off;
  }
  // Общий план вышел бы короче GLIMPSE: остаёмся с нападающим и едем вместе с ним, а потом сразу лицо жертвы. by — сколько он за это время пройдёт
  ride(by) {
    const L = this.look, C = new V3(), P = new V3(), g = Object.create(this.p, { g: { value: { position: new V3() } } }); L.ride = this.p.g.position.clone(); L.by = by; L.lean = this.stage.head(this.p).sub(L.ride);
    if (this.v) for (const e of [.25, .5, .75, 1]) { P.copy(L.tgt).addScaledVector(by, e); C.copy(P).addScaledVector(ray(L.pol, L.az + L.turn * e, new V3()), -L.size / Math.tan(L.fov * Math.PI / 360)); g.g.position.copy(L.ride).addScaledVector(by, e); if (this.spoils(this.v, C, P, L.size) || this.halo(this.v, C, g)) L.alone = true; } // доедет — и жертва окажется у самой головы: до склейки её нет
  }
  // Крупный обломок не закрывает победителя, не улетает за край кадра, не лезет в самую камеру и не ложится на край доски: at — где он, vel — его скорость, r — размер. Если помешает — чуть меняем разлёт вбок и на зрителя
  steer(at, vel, r, late = 0) { // late — сколько прошло после раскола: тогда возвращаем поправку, а не меняем скорость сразу
    const c = this.stage.camera, t = Math.tan(c.fov * Math.PI / 360), p = this.p, g = p.g.position, M = c.matrixWorldInverse, ax = new V3(1, 0, 0).applyQuaternion(c.quaternion).setY(0).normalize(), az = new V3(ax.z, 0, -ax.x).negate(), q = new V3(), two = [g, this.spot()].map((g) => { const [a, b] = [.45, .97].map((k) => new V3(g.x, p.K.height * k, g.z).applyMatrix4(M)), D = -b.z; return { D, x: b.x / D, w: p.K.radius * .8 / D, lo: a.y / D, hi: b.y / D }; }), H = Array.from({ length: 15 }, (_, i) => { if (p.kind === 'n') return two; const e = clamp((late + (i + 1) * .06 - .42) / .4, 0, 1), o = {}; for (const k in two[0]) o[k] = lerp(two[0][k], two[1][k], e); return [o]; }); let best = null; // победитель после удара въезжает на клетку жертвы: где он через u секунд. Рыцарь проезжает дальше — смотрим оба места
    const over = vel.dot(ax); // летит поперёк кадра слишком быстро, чуть-чуть не поможет: гасим или разворачиваем в другую сторону
    for (const [sx, sz] of [[0, 0], [.5, 0], [-.5, 0], [0, -.9], [1, 0], [-1, 0], [.6, -.9], [-.6, -.9], [1.1, -1.6], [-1.1, -1.6], [1.9, -.8], [-1.9, -.8], [-over, 0], [-2 * over, 0]]) {
      let hit = 0, cost = .25 * Math.abs(sx) + .12 * Math.abs(sz); for (let i = 0, u = .06; i < 15; i++, u += .06) {
        q.copy(at).addScaledVector(vel, u).addScaledVector(ax, sx * u).addScaledVector(az, sz * u); q.y -= 4.5 * u * u; if (q.y < r * .5) { if (Math.abs(Math.max(Math.abs(q.x), Math.abs(q.z)) - 4.5) < r) cost += .3; break; } q.applyMatrix4(M); const z = -q.z; if (z < .9) { cost += 1; continue; } const x = q.x / z, y = q.y / z, e = r * .8 / z;
        if (H[i].some((h) => z < h.D + .1 && Math.abs(x - h.x) < h.w + e && y + e > h.lo && y - e < h.hi)) { cost += 1; hit++; } if (Math.abs(x) + e > t * this.asp) cost += late ? .1 : .35; // при повторной проверке кусок уже у камеры: пусть лучше уйдёт за край
      }
      if (late && !best && hit < 4) return null; // летит мимо или мелькнёт короче 0,24 с: в полёте такого не трогаем
      if (!best || cost < best.cost) best = { cost, sx, sz }; if (!cost) break;
    }
    const add = ax.multiplyScalar(best.sx).addScaledVector(az, best.sz); if (late) return add; vel.add(add);
  }

  // Сразу после раскола куски сталкиваются друг с другом и с победителем, и расчёт steer уже неверен. Когда толкотня кончилась, смотрим ещё раз. Кто закроет победителя надолго, того уводим плавно, за BEND секунд: рывок в полёте был бы виден
  tidy(heap, dt) {
    for (const x of heap.list) if (x.aside) { const h = Math.min(dt, x.aside.left); x.vel.addScaledVector(x.aside.add, h / BEND); x.aside.left -= h; if (x.aside.left <= 0 || x.down || x.gone) x.aside = null; }
    if (!(heap.t >= AGAIN[heap.seen]) || this.look || this.k < 1) return; heap.seen++;
    for (const x of heap.list) if (x.c.r > .07 && !x.gone && !x.rest && !x.down) { const add = this.steer(x.m.position, x.vel, x.c.r, heap.t); if (add) x.aside = { add, left: BEND }; }
  }

  // Кадр скоро переедет сюда: убрать и тех, кто помешает там
  expect(tgt, size) { const L = this.look; if (!L) return; L.next = { tgt, size }; if (this.k === 1) this.veil(9, this.off); }

  // Убрать мешающих и вернуть их на место. dt больше секунды — склейка: меняем сразу
  veil(dt, keep) {
    if (this.solo && !this.look) return; // между двумя крупными кадрами
    const s = this.stage, cut = dt > 1, L = this.look, near = Math.max(this.board ? 0 : this.k, this.prev && !this.prev.board ? this.prev.k : 0), far = near < AWAY, on = (!this.quiet || this.mate) && (this.cut ? this.k > 0 : this.goal || !far);
    if (on && (cut || !this.off)) this.off = this.plan(keep); const C = on && (this.goal || this.cut) && (this.k === 1 || this.board) && !(L && L.only) ? this.eye(s.usual) : null, M = C && this.aim(), sec = Math.min(.22, this.out * .4);
    for (const q of s.all) {
      if (q === ((L && L.of) || this.p) || (q === this.v && !(L && L.alone) && !(q.seen < 1))) continue;
      const was = q.seen === undefined ? 1 : q.seen; let to = 1;
      if (on) { if (L && L.only) to = L.only.has(q) ? 0 : 1; else if (q === this.v) to = L && L.alone ? 0 : 1; else if (this.off.has(q) || s.brushed.has(q)) to = 0; else if (C && this.mess(q, C, M)) { to = 0; this.off.add(q); this.missed = (this.missed || 0) + 1; } } // missed — путь камеры предсказан неверно: для проверок
      if (was === to || (to && !far && !cut)) continue; // вернётся на склейке или когда камера отойдёт
      s.dim(q, cut || !far ? to : clamp(was + Math.sign(to - was) * dt / sec, Math.min(was, to), Math.max(was, to)));
    }
  }

  // Где камера сейчас или окажется сразу после склейки. v — обычный вид
  eye(v) {
    const m = this.mix(v || { az: this.shot.az, pol: this.shot.pol, fov: this.fov, d: 1, sx: 0, sy: 0 }); return new V3(Math.sin(m.pol) * Math.sin(m.az), Math.cos(m.pol), Math.sin(m.pol) * Math.cos(m.az)).multiplyScalar(m.d).add(m.tgt);
  }

  // Кадр держится за того, кто в нём: за идущего нападающего (ride) или за голову жертвы, пока она поворачивается (head)
  carry(tgt, L) { if (L.head && this.stage.all.has(L.head)) { const H = this.stage.head(L.head); tgt.x = H.x; tgt.z = H.z; return tgt; } if (!L.ride) return tgt; const P = this.p.g.position, H = this.stage.head(this.p).sub(P).sub(L.lean); tgt.x += P.x - L.ride.x + H.x * .8; tgt.z += P.z - L.ride.z + H.z * .8; return tgt; } // .8 — за наклоном чуть отстаёт: видно, что он качнулся

  // Рыцарь просыпается и тут же поворачивается: кадр ведёт за мордой коня, иначе она уходит за край
  nose(tgt, L) { const p = L.of || this.p; if (!L.wake || p.kind !== 'n') return tgt; const h = p.face + p.turn + p.K.bend.fwd; tgt.x -= Math.sin(h) * .17; tgt.z -= Math.cos(h) * .17; return tgt; }

  // Наклон, при котором камера стоит на высоте KNEE: size — полкадра в высоту, y — куда смотрит
  knee(size, y) { return Math.acos(clamp((KNEE - y) * Math.tan(this.fov * Math.PI / 360) / size, -.35, .2)); }

  // Смешать обычный вид с кадром показа. v — обычный: { az, pol, d, fov, sx, sy }
  mix(v) {
    if (this.prev) { const w = this.prev.mix(v); v = { ...v, ...w, tgt: this.under.copy(w.tgt) }; } else if (v.tgt) this.under.copy(v.tgt); else this.under.set(0, 0, 0);
    if (this.look && this.k === 1) {
      const L = this.look, u = L.t / L.sec, M = L.to; if (M) { const w = ease(clamp((L.t - M.t) / M.sec, 0, 1)); L.tgt.lerpVectors(M.from, M.tgt, w); L.size = lerp(M.was, M.size, w); }
      const size = L.size * lerp(1.06, .94, Math.min(u, 1.3)); return { az: L.az + L.turn * u, pol: L.pol || 1.5, fov: L.fov, d: size / Math.tan(L.fov * Math.PI / 360), sx: 0, sy: 0, tgt: this.nose(this.carry(this.dir.copy(L.tgt), L), L), k: 1 }; }
    const k = ease(this.k), kp = this.quiet || this.away ? k : ease(clamp((this.k - .4) / .6, 0, 1)), s = this.shot, // к доске опускается в самом конце: до того летит выше фигур
      u = 1 - Math.exp(-this.t * .5), size = this.size * this.room * lerp(1.12, .95, u) * lerp(1, [.52, .40, .60][this.way || 0], ease(this.near)), tan = (f) => Math.tan(f * Math.PI / 360);
    const lead = this.quiet || this.board ? k : this.goal ? ease(Math.min(1, this.k * 1.9)) : Math.min(1, k * (this.ahead || 1)); // сначала наводится на того, кто идёт бить, потом приближается: иначе крупно показана пешка по дороге
    const fov = this.board ? v.fov : lerp(v.fov, this.fov, k), H = Math.exp(lerp(Math.log(v.d * tan(v.fov)), Math.log(size), this.away ? k ** 1.5 : k)), az = near(v.az, s.az + s.turn * u);
    return { az: lerp(v.az, az, k), pol: lerp(v.pol, this.fatal ? this.knee(size, this.tgt.y) : s.pol, kp), fov, d: H / tan(fov), sx: this.board ? v.sx : v.sx * (1 - k), sy: this.board ? v.sy : lerp(v.sy, -this.low * this.stage.h, k), tgt: this.dir.copy(this.under).lerp(this.tgt, lead), k: this.board ? .35 * k : k };
  }
}
