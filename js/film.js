// Показ хода: камера ненадолго уходит из вида игрока к доске и возвращается туда же. Свой вид игрока при этом не меняется:
// показ лежит слоем поверх него, k — насколько камера уже «в кино» (0 — обычный вид, 1 — кадр показа).
import * as T from '../lib/three.js';

const { Vector3: V3 } = T;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)); // угол b, ближайший к a
const ray = (pol, az, to) => to.set(-Math.sin(pol) * Math.sin(az), -Math.cos(pol), -Math.sin(pol) * Math.cos(az)); // куда смотрит камера

// Ракурс взятия — навстречу удару: видно лицо нападающего, жертва — вполоборота на переднем плане.
// off — поворот от направления удара (0 — из-за спины нападающего), внутри этих пределов камера сама ищет, где пару ничто не закрывает.
// pol — наклон (1,57 — вровень с доской), wide — запас кадра, turn — медленный доворот за время показа
export const SHOT = { off: [2.1, 2.7], pol: 1.41, wide: 1.05, turn: .1 };

const CUT = 1.6; // дальше такого поворота (около 90°) камера не летит, а меняет кадр через короткое затемнение

export class Film {
  // stage — сцена; o: { p — кто ходит, v — кого бьют, a — откуда, stand — откуда бьёт, b — куда встанет, quiet — тихий ход, short — показать быстрее, wakes — нападающий просыпается: сперва он один крупно }
  constructor(stage, o) {
    // near — насколько кадр крупный (один нападающий по пояс), close — куда идёт
    Object.assign(this, o); this.stage = stage; this.k = 0; this.goal = 1; this.t = 0; this.fade = 0; this.cut = false; this.near = this.close = o.wakes && !o.short ? 1 : 0; this.in = o.quiet ? .5 : o.short ? .4 : .9; this.out = o.quiet ? .55 : o.short ? .4 : .8; this.ends = [];
    this.tgt = o.a.clone().setY(o.p.K.height * (this.near ? .70 : .5)); this.dir = new V3();
    const w = stage.w, h = stage.h; this.asp = w / h; this.tall = clamp((h / w - 1.2) / .7, 0, 1);
    this.fov = lerp(34, 50, this.tall) * (o.quiet ? .8 : 1);
    if (o.quiet) {
      const v = stage, side = Math.sign((o.a.x + o.b.x) * Math.cos(v.az) - (o.a.z + o.b.z) * Math.sin(v.az)) || 1;
      this.shot = { az: v.az + side * .22, pol: Math.max(v.pol, 1.22), turn: side * .1 };
      this.size = lerp(2.4, 3.7, this.tall); this.low = lerp(.08, .17, this.tall);
    } else {
      // центр кадра ближе к жертве: она на переднем плане и крупнее, в её сторону летят обломки
      const d = o.v.g.position.clone().sub(o.stand).setY(0).normalize(), face = Math.atan2(-d.x, -d.z);
      this.mid = o.stand.clone().lerp(o.v.g.position, .6); this.top = Math.max(o.p.K.height, o.v.K.height) * (o.p.kind === 'n' || o.p.K.bend ? 1.15 : 1); this.mid.y = this.top * .46;
      this.low = lerp(.04, .05, this.tall);
      let best = null;
      // m = 1 — справа от нападающего, view — с какой стороны виднее его рука
      for (const m of [1, -1]) for (const e of [0, .25, .5, .75, 1]) {
        const off = lerp(...(o.off || SHOT.off), e) * m, shot = { az: face + off, pol: SHOT.pol, turn: SHOT.turn * m }, size = this.frame(shot.az) * SHOT.wide, far = Math.abs(near(stage.az, shot.az) - stage.az);
        const cost = this.rate(shot, size) + this.cover(off) + (o.p.K.bend && m !== o.view ? 2 : 0) + .5 * far + (far > CUT ? .5 : 0) + Math.random() * .35; // чуть случайности, чтобы стороны менялись
        if (!best || cost < best.cost) best = { cost, far, shot, size };
      }
      this.shot = best.shot; this.size = best.size; this.cut = best.far > CUT;
    }
  }

  // Полкадра в высоту, чтобы пара поместилась с запасом: ближняя к камере фигура выглядит крупнее и дальше от середины
  frame(az) {
    const c = Math.cos(az), s = Math.sin(az), t = Math.tan(this.fov * Math.PI / 360), side = this.asp * lerp(.84, .95, this.tall), M = this.mid;
    let size = this.top / 2 / lerp(.72, .60, this.tall);
    for (let i = 0; i < 3; i++) for (const [P, K] of [[this.stand, this.p.K], [this.v.g.position, this.v.K]]) {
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
    let n = 0; for (const q of this.stage.all) if (q !== this.p && q !== this.v) { const k = this.hides(q, C, this.stand, this.v.g.position); n += k * .35; } // такие статуи всё равно исчезнут, но лучше без этого
    if (Math.abs(C.x) > 5.9 || Math.abs(C.z) > 7.5) n += 4;
    return n + .8 * Math.abs(Math.sin(s.az + s.turn / 2)); // за доской лучше всего арка с окном и факелы — она у коротких сторон
  }

  // Передняя из двух закрывает заднюю, если не ниже неё, а вбок они почти не разошлись: такую пару смотрим больше сбоку
  cover(off) {
    const d = (this.p.K.height - this.v.K.height) * Math.sign(Math.cos(off));
    return 3.2 * clamp((d + .3) / .45, 0, 1) * clamp(1 - Math.abs(Math.sin(off)) / .8, 0, 1);
  }

  // 0 — не мешает, 1 — закрывает нападающего или жертву, 2 — стоит у самой камеры
  hides(q, C, A, B) {
    const g = q.g.position, r = q.K.radius, H = q.K.height + .05;
    if (Math.hypot(C.x - g.x, C.z - g.z) < r + .8 && C.y < H + .5) return 2;
    for (const P of [A, B]) {
      const dx = P.x - C.x, dz = P.z - C.z, l2 = dx * dx + dz * dz || 1e-6, t = ((g.x - C.x) * dx + (g.z - C.z) * dz) / l2;
      if (t < .05 || t > .97 || Math.hypot(C.x + dx * t - g.x, C.z + dz * t - g.z) > r + .22) continue;
      if (lerp(C.y, .25, t) < H) return 1;
    }
    return 0;
  }

  stop(fast) { this.goal = 0; if (fast) this.out = Math.min(this.out, .28); }
  done() { return new Promise((r) => { if (this.over) r(); else this.ends.push(r); }); }

  step(dt) {
    this.t += dt;
    if (!this.cut) this.k = clamp(this.k + (this.goal ? dt / this.in : -dt / this.out), 0, 1);
    else if (this.k !== this.goal) { this.fade = Math.min(1, this.fade + dt / .16); if (this.fade === 1) this.k = this.goal; } // погасили, сменили кадр, проявили
    else this.fade = Math.max(0, this.fade - dt / .26);
    const P = this.p.g.position, want = this.want || (this.want = new V3());
    if (this.quiet) want.copy(P).setY(.55);
    else { const c = clamp(1 - Math.hypot(P.x - this.stand.x, P.z - this.stand.z) / 3.2, 0, 1); want.copy(P).setY(this.mid.y).lerp(this.mid, ease(c)); }
    if (this.near !== this.close) this.near = this.close + (this.near - this.close) * Math.exp(-dt * 3.2);
    if (this.near > .001) want.lerp((this.head || (this.head = new V3())).copy(P).setY(this.p.K.height * .70), ease(this.near));
    this.tgt.lerp(want, 1 - Math.exp(-dt * 7));
    this.veil(dt);
    if (this.k === 0 && !this.goal && !this.fade) { this.over = true; for (const q of this.stage.all) this.stage.unveil(q); this.ends.forEach((r) => r()); }
  }

  // Мешающие статуи становятся прозрачными
  veil(dt) {
    const s = this.stage, C = s.camera.position, on = !this.quiet && this.goal && this.k > .5;
    for (const q of s.all) {
      if (q === this.p || q === this.v) continue;
      const h = on ? this.hides(q, C, this.p.g.position, this.v.gone || this.v.g.position) : 0, to = h ? 0 : 1, was = q.seen === undefined ? 1 : q.seen;
      if (was === to) continue;
      s.dim(q, clamp(was + Math.sign(to - was) * dt / .22, Math.min(was, to), Math.max(was, to)));
    }
  }

  // Смешать обычный вид с кадром показа. v — обычный: { az, pol, d, fov, sx, sy }
  mix(v) {
    const k = ease(this.k), kp = this.quiet ? k : ease(clamp((this.k - .4) / .6, 0, 1)), s = this.shot, // к доске опускается в самом конце: до того летит выше фигур
      u = 1 - Math.exp(-this.t * .5), size = this.size * lerp(1.12, .95, u) * lerp(1, .52, ease(this.near)), tan = (f) => Math.tan(f * Math.PI / 360);
    const fov = lerp(v.fov, this.fov, k), H = Math.exp(lerp(Math.log(v.d * tan(v.fov)), Math.log(size), k)), az = near(v.az, s.az + s.turn * u);
    return { az: lerp(v.az, az, k), pol: lerp(v.pol, s.pol, kp), fov, d: H / tan(fov), sx: v.sx * (1 - k), sy: lerp(v.sy, -this.low * this.stage.h, k), tgt: this.dir.copy(this.tgt).multiplyScalar(k), k };
  }
}
