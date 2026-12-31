// Вес: как каждая статуя трогается, идёт и оседает, как от удара вздрагивают плиты и соседи, как от места удара бежит трещина.
// Сцена (js/stage.js) зовёт это, только пока включено всё новое движение (heavy). Место статуи на доске здесь не меняется: качается модель внутри неё (p.mesh)
import * as T from '../lib/three.js';

const V3 = T.Vector3, Q4 = T.Quaternion, TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);

// Нрав движения. m — тяжесть (1 — ладья): от неё пыль, дрожь и сколько оседает плита; sec — дольше или быстрее обычного шага;
// stick — доля времени, пока упирается и ещё стоит; up, down — доли разгона и торможения; back — на сколько отстаёт верх, когда сорвалась с места, nod — на сколько клонится вперёд, когда встала;
// per — шагов на клетку, roll и hop — переваливается с края на край и привстаёт на каждом; heave — идёт толчками, lean — наклон на ходу, twist — доворот корпуса на ходу; fall — как быстро падает обратно, качнувшись
export const HEFT = {
  p: { m: .30, sec: .90, stick: .06, up: .34, down: .24, back: .060, nod: .070, per: 2, roll: .055, hop: .030, heave: 0, lean: .015, twist: 0, fall: 15 },   // солдат: марширует, встаёт с притопом
  r: { m: 1, sec: 1, stick: .17, up: .40, down: .17, back: .050, nod: .075, per: 0, roll: 0, hop: 0, heave: .30, lean: 0, twist: 0, fall: 8 },               // башня: упирается, идёт толчками, встаёт как вкопанная
  b: { m: .50, sec: .94, stick: .06, up: .44, down: .40, back: .055, nod: .050, per: .5, roll: .040, hop: 0, heave: 0, lean: 0, twist: .10, fall: 9 },        // плывёт, чуть покачиваясь
  q: { m: .55, sec: .90, stick: .05, up: .28, down: .30, back: .075, nod: .060, per: 0, roll: 0, hop: 0, heave: 0, lean: .045, twist: .16, fall: 10 },        // срывается сразу и идёт с наклоном вперёд
  k: { m: .85, sec: 1.06, stick: .12, up: .30, down: .24, back: .040, nod: .062, per: 2, roll: .060, hop: 0, heave: .16, lean: 0, twist: 0, fall: 8 },        // тяжело переступает с края на край
  n: { m: .75, sec: 1, stick: .1, up: .3, down: .3, back: .04, nod: .070, per: 0, roll: 0, hop: 0, heave: 0, lean: 0, twist: 0, fall: 9 },                   // не едет, а прыгает: здесь только посадка
};

const REST = .38;                 // какая доля скорости остаётся, когда постамент стукнул о пол и пошёл на другой край
const WAVE = 11, BEAT = .15;      // дрожь: клеток в секунду, период плиты
const RUN = 13;                   // трещина: единиц в секунду
const DEEP = .07;                 // глубина боков плиты

export class Heft {
  constructor(stage) { this.s = stage; this.rocks = new Map(); this.waves = []; this.o = { k: 0, pitch: 0, roll: 0, hop: 0, yaw: 0 }; this.shaken = false; this.floor(); this.seam(); }
  get busy() { return this.rocks.size > 0 || this.waves.length > 0 || this.crack.visible; }
  reset() { for (const p of this.rocks.keys()) this.level(p); this.rocks.clear(); this.waves.length = 0; if (this.shaken) this.tremble(0); this.crack.visible = false; }
  drop(p) { const r = this.rocks.get(p); if (r) { this.level(p); this.rocks.delete(p); } }

  // ---------- шаг ----------
  // Где фигура и как наклонена: t — доля времени, d — путь в клетках, sec — сколько идёт
  go(H, t, d, sec) {
    const o = this.o, s = H.stick, u = clamp((t - s) / (1 - s), 0, 1), A = H.up, Z = H.down, V = 1 / (1 - (A + Z) / 2), far = clamp(d, .4, 1);
    o.k = u < A ? V * u * u / (2 * A) : u < 1 - Z ? V * (u - A / 2) : 1 - V * (1 - u) ** 2 / (2 * Z);
    if (H.heave) { const n = Math.max(1, Math.round(sec * 2.7)); o.k -= H.heave / d ** .4 / (TAU * n) * Math.sin(TAU * n * u) * Math.sin(Math.PI * u); } // толчок за толчком
    const z = 1 - (1 - s) * Z, m = s + Math.max((1 - s) * A * .4, .10 / sec), e = Math.min(z, Math.max(s + (1 - s) * A, m + .10 / sec)), load = H.back * .5 * Math.min(1, s * sec / .09); // и на коротком пути верх отстаёт не рывком, а как тяжёлый
    o.pitch = far * (t < s ? load * ease(t / s) : t < m ? lerp(load, -H.back, ease((t - s) / (m - s))) : t < e ? lerp(-H.back, H.lean, ease((t - m) / (e - m))) : t < z ? H.lean : lerp(H.lean, H.nod, ease((t - z) / (1 - z))));
    const rub = t < s ? t / s : Math.max(0, 1 - (t - s) / .25); o.pitch += Math.sin(t * sec * 105) * .0045 * H.m * rub; // упёрлась — камень дрожит, пока не сорвётся
    const n = H.per ? Math.max(1, Math.round(d * H.per)) : 0, w = Math.sin(Math.PI * n * u); o.roll = n ? H.roll * far * w * (n > 1 || H.hop ? 1 : Math.cos(Math.PI * u / 2)) : 0; o.hop = n ? H.hop * Math.abs(w) : 0; o.step = n ? Math.floor(n * u) : 0;
    o.yaw = H.twist * far * Math.sin(Math.PI * u) ** 2; return o;
  }

  // ---------- качка ----------
  // Качнуть статую в сторону dir: a — уже наклонена на столько, v — толкнули; wait — когда дойдёт. Камень переваливается с края на край и стучит всё чаще
  rock(p, dir, a, v = 0, wait = 0, thump = 0) {
    const r = this.rocks.get(p); if (r && r.wait <= 0 && Math.abs(r.a) > .004) { const c = r.x * dir.x + r.z * dir.z; r.a += a * c; r.v += v * c; return; }
    this.rocks.set(p, { x: dir.x, z: dir.z, a, v, wait, thump, F: HEFT[p.kind].fall });
  }
  level(p) { p.mesh.position.set(0, 0, 0); p.mesh.quaternion.identity(); }
  sway(dt) {
    for (const [p, r] of this.rocks) {
      if (!this.s.all.has(p)) { this.rocks.delete(p); continue; } if ((r.wait -= dt) > 0) { p.mesh.position.y = 0; continue; }
      const n = Math.ceil(dt / .006), h = dt / n; let still = false;
      for (let i = 0; i < n && !still; i++) {
        const was = r.a; r.v -= Math.sign(r.a) * r.F * h; r.a += r.v * h;
        if (was * r.a < 0) { r.v *= REST; r.a = Math.sign(r.a) * 1e-5; if (r.thump) { this.s.emit('stop', p, 1, r.thump); r.thump = 0; } still = Math.abs(r.v) < .10; }
      }
      if (still) { this.level(p); this.rocks.delete(p); continue; }
      const g = p.g.quaternion; QI.copy(g).invert(); QT.setFromAxisAngle(AX.set(r.z, 0, -r.x), r.a); p.mesh.quaternion.copy(QI).multiply(QT).multiply(g); p.mesh.position.y = Math.abs(Math.sin(r.a)) * p.K.radius * .9; // край постамента остаётся на полу
    }
  }

  // ---------- плиты ----------
  // Поле — те же картинка и камень, но из 64 отдельных плит с боками: в покое от прежнего не отличить
  floor() {
    const b = this.s.hall && this.s.hall.board; if (!b) return; const pos = [], nor = [], uv = [], idx = [], put = (x, y, z, n, u, v) => { pos.push(x, y, z); nor.push(...n); uv.push((u + 4) / 8, 1 - (v + 4) / 8); };
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x0 = i - 4, x1 = i - 3, z0 = j - 4, z1 = j - 3, c = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]]; let k = pos.length / 3; for (const [x, z] of c) put(x, 0, z, [0, 1, 0], x, z); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      for (let e = 0; e < 4; e++) { const [ax, az] = c[e], [bx, bz] = c[(e + 1) % 4], n = [[-1, 0, 0], [0, 0, 1], [1, 0, 0], [0, 0, -1]][e], q = (x, z) => [x - n[0] * DEEP, z - n[2] * DEEP]; k = pos.length / 3; put(ax, 0, az, n, ax, az); put(ax, -DEEP, az, n, ...q(ax, az)); put(bx, -DEEP, bz, n, ...q(bx, bz)); put(bx, 0, bz, n, bx, bz); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); b.geometry.dispose(); b.geometry = g; this.geo = g;
  }
  // Удар о пол в точке at: плиты под ним проседают и подскакивают обратно, волна гаснет с расстоянием; соседние статуи качаются от неё. skip — кого не трогать
  jolt(at, power, ...skip) {
    this.waves.push({ x: at.x, z: at.z, t: 0, k: power, r: 1 + 1.7 * power });
    if (!this.s.film || this.s.film.quiet) return; // тихий ход: плита стукнула, а соседи стоят
    for (const q of this.s.all) {
      if (skip.includes(q) || q.air || (this.s.held && this.s.held.p === q)) continue; const g = q.g.position, dx = g.x - at.x, dz = g.z - at.z, d = Math.hypot(dx, dz), k = power * (1 - d / (1.4 + 1.8 * power)); if (k < .05 || d < .3 || g.y > .02) continue;
      this.rock(q, { x: dx / d, z: dz / d }, 0, Math.min(1, k * 1.15) * (.8 + .4 * Math.random()), d / WAVE);
    }
  }
  // На сколько просела плита в точке (не выше прежнего: отметки клеток и тени-пятна лежат на 2–6 мм над полем)
  sink(x, z) {
    let y = 0; for (const w of this.waves) { const d = Math.max(0, Math.hypot(x - w.x, z - w.z) - .45), t = w.t - d / WAVE, f = 1 - d / w.r; if (t > 0 && f > 0) y -= .040 * w.k * f * f * Math.exp(-t * 7) * Math.sin(Math.PI * t / BEAT) ** 2; } return y;
  }
  tremble(dt) {
    for (const w of this.waves) w.t += dt; this.waves = this.waves.filter((w) => w.t < .5); this.shaken = this.waves.length > 0; if (!this.geo) return;
    const a = this.geo.attributes.position, P = a.array;
    for (let i = 0; i < 64; i++) {
      const x = i % 8 - 3.5, z = (i >> 3) - 3.5, y = this.sink(x, z), b = i * 20 * 3; let gx = 0, gz = 0; if (y) { gx = this.sink(x + .5, z) - this.sink(x - .5, z); gz = this.sink(x, z + .5) - this.sink(x, z - .5); }
      for (let v = 0; v < 20; v++) { const j = b + v * 3, up = v < 4 || (v & 3) === 0 || (v & 3) === 3; P[j + 1] = Math.min(0, y + (P[j] - x) * gx + (P[j + 2] - z) * gz) - (up ? 0 : DEEP); } // ближний к удару край ниже
    }
    a.needsUpdate = true; for (const p of this.s.all) { const g = p.g.position, y = g.y < .02 ? this.sink(g.x, g.z) : 0; if (!this.rocks.has(p)) p.mesh.position.y = y; else p.mesh.position.y += y; }
  }

  // ---------- трещина ----------
  // Швы между будущими обломками на поверхности статуи: по ним она и расколется. Места — в осях статуи, part — чей край
  ready(K) {
    if (!this.primed) { let n = 0; this.primed = this.crack.visible = true; this.t = 0; this.gone = () => n++; } // один пустой кадр: шейдер трещины собирается сейчас, а не в миг удара
    if (K.seams) return K.seams; const out = [], seen = new Set(), ids = new Map(), at = [], id = (x, y, z) => { const k = (Math.round(x * 250) + 1024) * 4194304 + (Math.round(y * 250) + 1024) * 2048 + Math.round(z * 250) + 1024; let i = ids.get(k); if (i === undefined) ids.set(k, i = ids.size); return i; };
    K.parts.forEach((c, n) => {
      const p = c.geo.attributes.position.array, I = c.geo.index.array, end = c.geo.groups.length ? c.geo.groups[0].count : 0, E = new Map();
      for (let i = 0; i < end; i += 3) for (let j = 0; j < 3; j++) { const a = I[i + j] * 3, b = I[i + (j + 1) % 3] * 3, u = id(p[a] + c.c.x, p[a + 1] + c.c.y, p[a + 2] + c.c.z), v = id(p[b] + c.c.x, p[b + 1] + c.c.y, p[b + 2] + c.c.z); if (u === v) continue; const e = u < v ? u * 65536 + v : v * 65536 + u, o = E.get(e); if (o) o[2]++; else E.set(e, [a, b, 1]); }
      for (const [e, [a, b, k]] of E) if (k === 1 && !seen.has(e)) { seen.add(e); out.push(n, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2]); }
    });
    return (K.seams = new Float32Array(out));
  }
  seam() {
    this.crack = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uR: { value: 0 }, uA: { value: 0 }, uW: { value: .010 }, uCore: { value: new T.Color() }, uEdge: { value: new T.Color() } },
      vertexShader: `attribute vec3 other, side; uniform float uR, uW; varying float vS, vOn; // side: ширина со знаком (по какую сторону шва), расстояние от удара, начало шва (1) или конец (-1)
        void main() { vec4 a = viewMatrix * vec4(position, 1.), b = viewMatrix * vec4(other, 1.); vec2 d = normalize((a.xy / a.z - b.xy / b.z) * side.z + vec2(1e-7, 0.));
          vOn = uR - side.y; vS = sign(side.x); a.xy += vec2(-d.y, d.x) * side.x * uW * smoothstep(0., .22, vOn); a.xyz *= 1. - .006 / -a.z; gl_Position = projectionMatrix * a; }`,
      fragmentShader: `uniform float uA; uniform vec3 uCore, uEdge; varying float vS, vOn; void main() { if (vOn < 0.) discard; float k = abs(vS); gl_FragColor = vec4(mix(uCore, uEdge, smoothstep(.35, .75, k)), uA * (1. - smoothstep(.75, 1., k))); }` }));
    const g = this.crack.geometry; for (const n of ['position', 'other', 'side']) g.setAttribute(n, new T.BufferAttribute(new Float32Array(9), 3));
    this.crack.frustumCulled = false; this.crack.visible = false; this.crack.renderOrder = 4; this.s.scene.add(this.crack);
  }
  // Статуя v лопнула в точке at: куски list ещё на местах, а по швам от удара бежит светлая трещина. gone() — куски разошлись
  split(v, list, at, gone) {
    const S = this.ready(v.K), n = S.length / 7, P = new Float32Array(n * 12), O = new Float32Array(n * 12), D = new Float32Array(n * 12), I = new Uint32Array(n * 6), a = new V3(), b = new V3(); let far = 0; for (const x of list) x.m.updateMatrixWorld();
    for (let i = 0; i < n; i++) {
      const M = list[S[i * 7]].m.matrixWorld; a.fromArray(S, i * 7 + 1).applyMatrix4(M); b.fromArray(S, i * 7 + 4).applyMatrix4(M); const w = .55 + .45 * Math.sin(a.x * 31 + a.y * 17 + a.z * 23); let da = 0, db = 0;
      for (const [q, k] of [[a, 0], [b, 1]]) { const d = q.distanceTo(at) * (1 + .18 * Math.sin(q.x * 19 + q.y * 27) * Math.sin(q.z * 23 + q.y * 11)); if (k) db = d; else da = d; far = Math.max(far, d); }
      for (let k = 0; k < 4; k++) { const A = k < 2, q = A ? a : b, r = A ? b : a; q.toArray(P, i * 12 + k * 3); r.toArray(O, i * 12 + k * 3); D.set([k & 1 ? -w : w, A ? da : db, A ? 1 : -1], i * 12 + k * 3); }
      I.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    }
    const g = this.crack.geometry; g.dispose(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('other', new T.BufferAttribute(O, 3)); g.setAttribute('side', new T.BufferAttribute(D, 3)); g.setIndex(new T.BufferAttribute(I, 1));
    const u = this.crack.material.uniforms, w = v.side === 'w'; u.uCore.value.setHex(w ? 0xfffaf0 : 0xeaf4ff, T.LinearSRGBColorSpace); u.uEdge.value.setHex(w ? 0x5a3a18 : 0x141c2c, T.LinearSRGBColorSpace); u.uR.value = 0; this.t = 0; this.far = far; this.gone = gone; this.crack.visible = true;
  }
  run(dt) {
    if (!this.crack.visible) return; this.t += dt; const u = this.crack.material.uniforms, k = this.gone(); u.uR.value = this.t * RUN; u.uA.value = clamp(1 - k, 0, 1); if (k >= 1) this.crack.visible = false;
  }

  step(dt) { if (this.rocks.size) this.sway(dt); if (this.waves.length || this.shaken) this.tremble(dt); this.run(dt); }
}
const QI = new Q4(), QT = new Q4(), AX = new V3();
