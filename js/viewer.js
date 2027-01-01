// Просмотр фигур: одна статуя на доске в том же зале. Крутится она сама, а камера только наклоняется и приближается, поэтому
// за статуей всегда арка с окном, а свет падает со стороны зрителя: одинаково видно и лицо, и спину.
// Модели и камень — те же, что у фигур на доске, своей памяти просмотр не занимает.
import * as T from '../lib/three.js';
import { shared } from './stone.js';

const { Vector3: V3 } = T;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
export const FIGURES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const SPOT = new V3(.5, 0, .5), R = .47, POL = 1.48, POL_MIN = .35, POL_MAX = 1.6, ZOOM = 6, // R — самый широкий постамент
  CLOSE = R + .75,  // ближе камера не подходит: дальше сужается угол, поэтому внутрь статуи не попасть
  TURN = .34, REST = 60; // сама поворачивается, рад/с; через минуту без касаний замирает, чтобы не греть телефон

export class Viewer {
  constructor(stage, pad) { this.stage = stage; this.on = false; this.room = { top: 0, bottom: 0 }; this.scale = 1; this.pts = new Map(); this.bind(pad); }

  open(kind, side, still, v) {
    const s = this.stage; if (this.on) return;
    this.on = true; this.still = still; this.scale = 1; this.pts.clear(); s.vAz = s.vPol = 0;
    this.g = new T.Group(); this.g.position.copy(SPOT); s.scene.add(this.g);
    this.mesh = new T.Mesh(); this.mesh.castShadow = this.mesh.receiveShadow = true; this.g.add(this.mesh);
    // одна статуя — вся карта теней ей: тени втрое точнее, чем на доске
    const k = s.hall.key, c = k.shadow.camera;
    this.was = { pos: k.position.clone(), to: k.target.position.clone(), cam: [c.left, c.right, c.top, c.bottom], nb: k.shadow.normalBias, hid: [s.marks, s.ruin, ...[...s.fallen].flatMap((d) => d.list.map((x) => x.m))].filter((x) => x && x.visible) };
    k.position.set(-4.6, 8.4, 6.6).add(SPOT); k.target.position.copy(SPOT).setY(.8); k.target.updateMatrixWorld();
    Object.assign(c, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9 }); c.updateProjectionMatrix(); k.shadow.normalBias = .012;
    for (const x of this.was.hid) x.visible = false;
    for (const p of s.all) p.g.visible = p.badge.visible = false;
    s.show = this; this.pick(kind, side); if (v) this.set(v);
    s.shadowSize(); s.sharp = false; s.density(); s.touch();
  }

  close() {
    if (!this.on) return; const s = this.stage, k = s.hall.key, w = this.was; this.on = false; s.show = null;
    s.scene.remove(this.g); this.g = this.mesh = this.K = null;
    const c = k.shadow.camera; k.position.copy(w.pos); k.target.position.copy(w.to); k.target.updateMatrixWorld();
    [c.left, c.right, c.top, c.bottom] = w.cam; c.updateProjectionMatrix(); k.shadow.normalBias = w.nb;
    for (const x of w.hid) x.visible = true;
    for (const p of s.all) p.g.visible = true;
    s.shadowSize(); s.shadows = true; s.sharp = false; s.density(); s.touch();
  }

  // Другая фигура — с начала: целиком, вполоборота; та же в другом камне — остаётся как была
  pick(kind, side) {
    const same = kind === this.kind && this.K; this.kind = kind; this.side = side;
    this.K = this.stage.kinds[kind]; this.mesh.geometry = this.K.body; this.mesh.material = this.K.mat[side];
    if (!same) Object.assign(this, { yaw: Math.PI + .5, pol: POL, zoom: 1, x: 0, y: 0, vYaw: 0, vPol: 0, go: null, spin: this.still ? 0 : REST });
    this.stage.shadows = true; this.stage.wake();
  }

  state() { const { kind, side, yaw, pol, zoom, x, y } = this; return { kind, side, yaw, pol, zoom, x, y }; }
  set(v) { const n = (k) => (Number.isFinite(v[k]) ? v[k] : this[k]); this.yaw = n('yaw'); this.pol = clamp(n('pol'), POL_MIN, POL_MAX); this.zoom = clamp(n('zoom'), 1, ZOOM); this.x = n('x'); this.y = n('y'); this.spin = 0; }

  get moving() { return this.spin > 0 || !!this.go || Math.abs(this.vYaw) + Math.abs(this.vPol) > .01; }
  // клеток в одной точке экрана: статуя целиком в свободном месте, делённая на приближение
  unit(zoom = this.zoom) {
    const s = this.stage, H = this.K.top * Math.sin(POL) + 2 * R * Math.cos(POL);
    return Math.max(H / Math.max(80, s.h - this.room.top - this.room.bottom) / .93, 2 * R / s.w / .9) / zoom;
  }
  // взгляд не уходит со статуи: чем крупнее, тем дальше от середины можно отойти
  hold() { const k = Math.min(1, (1 - 1 / this.zoom) * 1.3); this.x = clamp(this.x, -R * k, R * k); this.y = clamp(this.y, -this.K.top / 2 * k, this.K.top / 2 * k); }

  step(dt) {
    if (this.go) { const g = this.go; g.t = Math.min(1, g.t + dt / .38); const k = ease(g.t); for (const n of ['x', 'y']) this[n] = lerp(g.a[n], g.b[n], k); this.zoom = Math.exp(lerp(Math.log(g.a.zoom), Math.log(g.b.zoom), k)); if (g.t === 1) this.go = null; }
    if (this.spin > 0) { this.spin -= dt; this.yaw += TURN * dt * clamp(this.spin / 1.5, 0, 1); }
    if (!this.pts.size && Math.abs(this.vYaw) + Math.abs(this.vPol) > .01) { this.yaw += this.vYaw * dt; this.pol = clamp(this.pol + this.vPol * dt, POL_MIN, POL_MAX); const k = Math.exp(-dt * 3.6); this.vYaw *= k; this.vPol *= k; }
    if (this.g.rotation.y !== this.yaw) { this.g.rotation.y = this.yaw; this.stage.shadows = true; }
  }

  place() {
    const s = this.stage, c = s.camera, { w, h } = s, tall = clamp((h / w - 1.2) / .7, 0, 1); this.hold();
    const half = this.unit() * h / 2, d = Math.max(half / Math.tan(lerp(15, 21, tall) * Math.PI / 180), CLOSE), to = new V3(this.x, this.K.top / 2 + this.y, 0).add(SPOT);
    c.fov = 2 * Math.atan(half / d) * 180 / Math.PI; c.near = .1; c.far = 60;
    c.position.set(0, Math.cos(this.pol), Math.sin(this.pol)).multiplyScalar(d).add(to); c.position.y = Math.max(.06, c.position.y); c.up.set(0, 1, 0); c.lookAt(to);
    c.setViewOffset(w, h, 0, (this.room.bottom - this.room.top) / 2, w, h);
    s.scene.fog.density = .010; s.hall.look(c.position); shared.fire.value = 1;
    s.hall.warm.position.set(8, 5, -5); s.hall.fill.position.set(-3, 7, 9); shared.fireDir.value.set(.85, .25, -.45).normalize(); s.scene.environmentRotation.y = 0;
  }

  // Приблизить вокруг точки экрана: то, что под пальцами, остаётся под пальцами
  near(zoom, px, py) {
    const s = this.stage, u = this.unit(), z = clamp(zoom, 1, ZOOM), k = u - this.unit(z);
    return { zoom: z, x: this.x + (px - s.w / 2) * k, y: this.y - (py - (this.room.top + s.h - this.room.bottom) / 2) * k };
  }

  bind(pad) {
    const pts = this.pts, wake = () => this.stage.touch(); let moved = false, start = null, tap = null, last = 0;
    const mid = () => { const [a, b] = [...pts.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
    pad.addEventListener('pointerdown', (e) => {
      if (!this.on) return; try { pad.setPointerCapture(e.pointerId); } catch (x) { /* палец уже поднят */ }
      pts.set(e.pointerId, [e.clientX, e.clientY]); this.spin = 0; this.go = null; this.vYaw = this.vPol = 0;
      if (pts.size === 1) { start = [e.clientX, e.clientY]; moved = false; } else moved = true;
      wake();
    });
    pad.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p || !this.on) return;
      if (pts.size === 1) {
        if (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 7) return;
        const k = 4.6 / Math.max(320, Math.min(this.stage.w, this.stage.h)) / Math.sqrt(this.zoom), dx = (e.clientX - p[0]) * k, dy = (e.clientY - p[1]) * k; moved = true;
        this.yaw += dx; this.pol = clamp(this.pol - dy, POL_MIN, POL_MAX); this.vYaw = lerp(this.vYaw, dx * 60, .4); this.vPol = lerp(this.vPol, -dy * 60, .4); last = performance.now(); pts.set(e.pointerId, [e.clientX, e.clientY]);
      } else if (pts.size === 2) {
        const a = mid(); pts.set(e.pointerId, [e.clientX, e.clientY]); const b = mid(), u = this.unit();
        this.x -= (b[0] - a[0]) * u; this.y += (b[1] - a[1]) * u; if (a[2] > 0) Object.assign(this, this.near(this.zoom * b[2] / a[2], b[0], b[1])); this.hold();
      }
      wake();
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId) || !this.on) return;
      if (this.still || performance.now() - last > 70) this.vYaw = this.vPol = 0;
      if (e.type === 'pointerup' && !moved && !pts.size) { // двойное касание — крупно то, на что показали, и обратно
        const t = performance.now(), two = tap && t - tap[2] < 340 && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 44; tap = two ? null : [e.clientX, e.clientY, t];
        if (two) this.jump(e.clientX, e.clientY);
      }
      wake();
    };
    pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
    pad.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.on) return; this.spin = 0; this.go = null; Object.assign(this, this.near(this.zoom * Math.exp(-e.deltaY * .0016), e.clientX, e.clientY)); wake(); }, { passive: false });
    pad.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  jump(px, py) {
    const s = this.stage, u = this.unit(), H = this.K.top / 2, b = this.zoom > 1.5 ? { zoom: 1, x: 0, y: 0 } // показанное место — в середину
      : { zoom: 3.4, x: clamp(this.x + (px - s.w / 2) * u, -R, R) * .8, y: clamp(this.y - (py - (this.room.top + s.h - this.room.bottom) / 2) * u, -H, H) };
    this.go = { t: 0, a: { zoom: this.zoom, x: this.x, y: this.y }, b }; this.spin = 0; s.touch();
  }
}
