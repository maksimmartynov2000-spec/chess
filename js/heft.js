// Вес: как каждая статуя трогается, идёт и оседает, как от удара вздрагивают плиты и соседи, как от места удара бежит трещина.
// Сцена (js/stage.js) зовёт это, только пока включено всё новое движение (heavy). Место статуи на доске здесь не меняется: качается модель внутри неё (p.mesh)
import * as T from '../lib/three.js';

const V3 = T.Vector3, Q4 = T.Quaternion, TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);

// Нрав движения. m — тяжесть (1 — ладья): от неё пыль, дрожь и сколько оседает плита; sec — дольше или быстрее обычного шага;
// jerk — на сколько клеток срывается сразу, в первую же десятую секунды: человек коснулся и видит отклик; stick — сколько секунд после рывка упирается, прежде чем пойти; up, down — доли разгона и торможения; back — на сколько при этом отстаёт верх, nod — на сколько клонится вперёд, когда встала;
// per — шагов на клетку, roll и hop — переваливается с края на край и привстаёт на каждом; heave — идёт толчками, lean — наклон на ходу, twist — доворот корпуса на ходу; fall — как быстро падает обратно, качнувшись
export const HEFT = {
  p: { m: .30, sec: .90, jerk: .060, stick: .02, up: .34, down: .24, back: .060, nod: .070, per: 2, roll: .055, hop: .030, heave: 0, lean: .015, twist: 0, fall: 15 },   // солдат: марширует, встаёт с притопом
  r: { m: 1, sec: 1, jerk: .080, stick: .05, up: .36, down: .17, back: .050, nod: .075, per: 0, roll: 0, hop: 0, heave: .30, lean: 0, twist: 0, fall: 8 },               // башня: дёрнулась, упёрлась, идёт толчками, встаёт как вкопанная
  b: { m: .50, sec: .94, jerk: .060, stick: .03, up: .44, down: .40, back: .055, nod: .050, per: .5, roll: .040, hop: 0, heave: 0, lean: 0, twist: .10, fall: 9 },        // плывёт, чуть покачиваясь
  q: { m: .55, sec: .90, jerk: .060, stick: .02, up: .28, down: .30, back: .075, nod: .060, per: 0, roll: 0, hop: 0, heave: 0, lean: .045, twist: .16, fall: 10 },        // срывается сразу и идёт с наклоном вперёд
  k: { m: .85, sec: 1, jerk: .070, stick: .03, up: .30, down: .24, back: .040, nod: .062, per: 2, roll: .060, hop: 0, heave: .16, lean: 0, twist: 0, fall: 8 },        // тяжело переступает с края на край
  n: { m: .75, sec: 1, jerk: 0, stick: 0, up: .3, down: .3, back: .04, nod: .070, per: 0, roll: 0, hop: 0, heave: 0, lean: 0, twist: 0, fall: 9 },                   // не едет, а прыгает: здесь только посадка
};

const REST = .38;                 // какая доля скорости остаётся, когда постамент стукнул о пол и пошёл на другой край
const WAVE = 11, BEAT = .15;      // дрожь: клеток в секунду, период плиты
const RUN = .11;                  // за сколько секунд трещина добегает от места удара до края статуи
const DEEP = .07;                 // глубина боков плиты

export class Heft {
  constructor(stage) { this.s = stage; this.rocks = new Map(); this.waves = []; this.o = { k: 0, pitch: 0, roll: 0, hop: 0, yaw: 0 }; this.shaken = false; this.far = 0; this.floor(); this.seam(); this.blow(); }
  get busy() { return this.rocks.size > 0 || this.waves.length > 0 || this.crack.visible || this.rings.some((x) => x.visible); }
  get stirs() { return this.rocks.size > 0 || this.waves.length > 0; } // двигаются сами статуи и плиты, а не только пыль и трещина: пора считать тени
  // Чем круче смотрим сверху, тем заметнее наклоны: иначе с места игрока вес не виден. В кино — как есть
  get tall() { return this.s.film ? 1 : 1 + .5 * clamp((.85 - this.s.pol) / .4, 0, 1); }
  reset() { for (const p of this.rocks.keys()) this.level(p); this.rocks.clear(); this.waves.length = 0; if (this.shaken) this.tremble(0); this.crack.visible = false; for (const x of this.rings) x.visible = false; }
  drop(p) { const r = this.rocks.get(p); if (r) { this.level(p); this.rocks.delete(p); } }

  // ---------- шаг ----------
  // Где фигура и как наклонена: t — доля времени, d — путь в клетках, sec — сколько идёт
  go(H, t, d, sec) {
    const o = this.o, s = Math.min(.2, H.stick / sec), j = Math.min(.2, H.jerk / d), u = clamp((t - s) / (1 - s), 0, 1), A = H.up, Z = H.down, V = 1 / (1 - (A + Z) / 2), far = clamp(d, .4, 1);
    o.k = u < A ? V * u * u / (2 * A) : u < 1 - Z ? V * (u - A / 2) : 1 - V * (1 - u) ** 2 / (2 * Z);
    if (H.heave) { const n = Math.max(1, Math.round(sec * 2.7)); o.k -= H.heave / d ** .4 / (TAU * n) * Math.sin(TAU * n * u) * Math.sin(Math.PI * u); } // толчок за толчком
    o.k = lerp(o.k, 1, j * Math.sin(Math.PI / 2 * Math.min(1, t * sec / .12)));
    const z = 1 - (1 - s) * Z, m = Math.max(s, .12 / sec), e = Math.min(z, Math.max(s + (1 - s) * A, m + .10 / sec)); // m — верх отстал и держится сзади, пока идёт разгон, e — догнал
    o.pitch = far * (t < m ? -H.back * ease(t / m) : t < e ? lerp(-H.back, H.lean, ease((t - m) / (e - m))) : t < z ? H.lean : lerp(H.lean, H.nod, ease((t - z) / (1 - z))));
    const rub = Math.min(1, t * sec / .05) * Math.max(0, 1 - Math.max(0, t - s) / .25); o.pitch += Math.sin(t * sec * 105) * .0045 * H.m * rub; // упёрлась — камень дрожит, пока не пойдёт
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

  // ---------- пыль из-под постамента ----------
  // Плоское кольцо по полу: сверху видно его, клубы почти нет
  blow() {
    const n = 128, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = n; let s = 9; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 150; i++) { const a = R() * TAU, d = n * (.35 + .085 * (R() + R() - 1)), r = n * (.02 + .045 * R()), X = n / 2 + Math.cos(a) * d, Y = n / 2 + Math.sin(a) * d, g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, `rgba(226,216,198,${.16 + .30 * R()})`); g.addColorStop(1, 'rgba(226,216,198,0)'); x.fillStyle = g; x.fillRect(X - r, Y - r, r * 2, r * 2); }
    const map = new T.CanvasTexture(c), geo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); map.colorSpace = T.SRGBColorSpace;
    this.rings = Array.from({ length: 16 }, () => { const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0 })); m.visible = false; m.renderOrder = 5; m.userData = { t: 0, m: 1 }; this.s.scene.add(m); return m; });
  }
  breath(at, m, r = 1) { const x = this.rings.find((q) => !q.visible); if (!x) return; x.visible = true; x.position.set(at.x, .010, at.z); x.rotation.y = Math.random() * TAU; Object.assign(x.userData, { t: 0, m, r }); x.material.opacity = 0; }
  puffs(dt) { for (const x of this.rings) if (x.visible) { const u = x.userData, k = (u.t += dt) / (.46 + .30 * u.m); if (k >= 1) { x.visible = false; continue; } x.scale.setScalar(u.r * lerp(1.08, 1.55 + .34 * u.m, 1 - (1 - k) ** 2.6)); x.material.opacity = (.35 + .6 * u.m) * Math.min(1, k * 9) * (1 - k) ** 1.15; } }

  // ---------- плиты ----------
  // Поле — те же картинка и камень, но из 64 отдельных плит с боками. Подставляем их, только пока плиты дрожат: в покое лежит прежняя плоскость, она и рисуется быстрее
  floor() {
    const b = this.s.hall && this.s.hall.board; if (!b) return; const pos = [], nor = [], uv = [], idx = [], put = (x, y, z, n, u, v) => { pos.push(x, y, z); nor.push(...n); uv.push((u + 4) / 8, 1 - (v + 4) / 8); };
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x0 = i - 4, x1 = i - 3, z0 = j - 4, z1 = j - 3, c = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]]; let k = pos.length / 3; for (const [x, z] of c) put(x, 0, z, [0, 1, 0], x, z); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      for (let e = 0; e < 4; e++) { const [ax, az] = c[e], [bx, bz] = c[(e + 1) % 4], n = [[-1, 0, 0], [0, 0, 1], [1, 0, 0], [0, 0, -1]][e], q = (x, z) => [x - n[0] * DEEP, z - n[2] * DEEP]; k = pos.length / 3; put(ax, 0, az, n, ax, az); put(ax, -DEEP, az, n, ...q(ax, az)); put(bx, -DEEP, bz, n, ...q(bx, bz)); put(bx, 0, bz, n, bx, bz); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); this.plain = b.geometry; this.geo = g;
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
    for (const w of this.waves) w.t += dt; this.waves = this.waves.filter((w) => w.t < .5); this.shaken = this.waves.length > 0; if (!this.geo) return; this.s.hall.board.geometry = this.shaken ? this.geo : this.plain;
    const a = this.geo.attributes.position, P = a.array;
    for (let i = 0; i < 64; i++) {
      const x = i % 8 - 3.5, z = (i >> 3) - 3.5, y = this.sink(x, z), b = i * 20 * 3; let gx = 0, gz = 0; if (y) { gx = this.sink(x + .5, z) - this.sink(x - .5, z); gz = this.sink(x, z + .5) - this.sink(x, z - .5); }
      for (let v = 0; v < 20; v++) { const j = b + v * 3, up = v < 4 || (v & 3) === 0 || (v & 3) === 3; P[j + 1] = Math.min(0, y + (P[j] - x) * gx + (P[j + 2] - z) * gz) - (up ? 0 : DEEP); } // ближний к удару край ниже
    }
    a.needsUpdate = true; for (const p of this.s.all) { const g = p.g.position, y = g.y < .02 ? this.sink(g.x, g.z) : 0; if (!this.rocks.has(p)) p.mesh.position.y = y; else p.mesh.position.y += y; }
  }

  // ---------- трещина ----------
  // Швы между будущими обломками на поверхности статуи: по ним она и расколется. Считаем раз на фигуру: v — точки (в осях статуи), part — чья точка, e — отрезки, nb — соседи по шву
  ready(K) {
    if (!this.primed) { let n = 0; this.primed = this.crack.visible = true; this.t = 0; this.sec = RUN; this.gone = () => n++; } // один пустой кадр: шейдер трещины собирается сейчас, а не в миг удара
    if (!K.seams) for (const _ of this.sew(K)); return K.seams;
  }
  // То же по частям: после каждого yield можно прерваться и вернуться позже (js/prep.js). Не вернулись, а швы уже нужны — ready посчитает сам
  *sew(K) {
    if (K.seams) return; const v = [], nor = [], part = [], ids = new Map(), once = new Set(), E = [], id = (x, y, z) => ((Math.round(x * 250) + 1024) * 2048 + Math.round(y * 250) + 1024) * 2048 + Math.round(z * 250) + 1024;
    let n = -1; for (const c of K.parts) { n++; yield; if (K.seams) return;
      const p = c.geo.attributes.position.array, N = c.geo.attributes.normal.array, I = c.geo.index.array, end = c.geo.groups.length ? c.geo.groups[0].count : 0, seen = new Map(), key = new Map();
      const of = (i) => { let k = key.get(i); if (k === undefined) { const x = p[i * 3] + c.c.x, y = p[i * 3 + 1] + c.c.y, z = p[i * 3 + 2] + c.c.z, q = id(x, y, z); k = ids.get(q); if (k === undefined) { ids.set(q, k = part.length); v.push(x, y, z); nor.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); part.push(n); } key.set(i, k); } return k; };
      for (let i = 0; i < end; i += 3) for (let j = 0; j < 3; j++) { const a = of(I[i + j]), b = of(I[i + (j + 1) % 3]); if (a === b) continue; const e = Math.min(a, b) * 65536 + Math.max(a, b); seen.set(e, (seen.get(e) || 0) + 1); }
      for (const [e, k] of seen) if (k === 1 && !once.has(e)) { once.add(e); E.push([Math.floor(e / 65536), e % 65536]); } // у края куска треугольник один
    }
    const link = () => { const m = part.length, nb = new Int32Array(m * 2).fill(-1), deg = new Uint8Array(m); for (const [a, b] of E) for (const [x, y] of [[a, b], [b, a]]) { if (deg[x] < 2) nb[x * 2 + deg[x]] = y; deg[x] = Math.min(3, deg[x] + 1); } for (let i = 0; i < m; i++) if (deg[i] !== 2) nb[i * 2] = nb[i * 2 + 1] = -1; return nb; };
    yield; let nb = link(); for (let k = 0; k < 3; k++) { yield; const w = v.slice(); for (let i = 0; i < part.length; i++) if (nb[i * 2] >= 0) for (let j = 0; j < 3; j++) v[i * 3 + j] = w[i * 3 + j] * .5 + (w[nb[i * 2] * 3 + j] + w[nb[i * 2 + 1] * 3 + j]) * .25; } // край идёт ступеньками по треугольникам — сглаживаем
    const cut = E.splice(0); let few = 0; yield; for (const [a, b] of cut) { if (++few % 400 === 0) yield; // длинные прямые отрезки (постамент) ломаем: камень трескается не по линейке
      const A = v.slice(a * 3, a * 3 + 3), d = [0, 1, 2].map((j) => v[b * 3 + j] - A[j]), len = Math.hypot(...d), n = Math.min(9, Math.floor(len / .028)); if (n < 2) { E.push([a, b]); continue; }
      const N = nor.slice(a * 3, a * 3 + 3), s = [N[1] * d[2] - N[2] * d[1], N[2] * d[0] - N[0] * d[2], N[0] * d[1] - N[1] * d[0]].map((x) => x / len); let last = a, h = 0;
      for (let k = 1; k < n; k++) { h = h * .5 + (Math.abs(Math.sin((a * 7 + b * 13 + k * 31) * 12.9898) * 43758.5453) % 1 - .5) * .030; const w = Math.min(1, (n - k) / 2); for (let j = 0; j < 3; j++) v.push(A[j] + d[j] * k / n + s[j] * h * w); nor.push(...N); part.push(part[a]); E.push([last, part.length - 1]); last = part.length - 1; } E.push([last, b]);
    }
    yield; K.seams = { n: part.length, v: new Float32Array(v), part, e: new Uint32Array(E.flat()), nb: link() };
  }
  seam() {
    const M = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uR: { value: 0 }, uA: { value: 0 }, uW: { value: .0075 }, uPx: { value: .001 }, uCore: { value: new T.Color() }, uEdge: { value: new T.Color() }, uHalo: { value: .5 } },
      // along — куда идёт шов в этой точке: у соседних отрезков он общий, поэтому лента не рвётся на точки; data — край ленты (±1), расстояние от удара по шву, сила
      vertexShader: `attribute vec3 along, data; uniform float uR, uW, uPx; varying float vS, vOn, vD, vK; varying vec2 vW;
        void main() { vec4 a = viewMatrix * vec4(position, 1.), b = viewMatrix * vec4(position + along * .01, 1.); vec2 d = normalize(b.xy / b.z - a.xy / a.z + vec2(1e-9, 0.)) * -1.;
          vS = data.x; vD = data.y; vOn = uR - data.y; float far = exp(-data.y * 1.3), w = uW * data.z * (.28 + 1.1 * far) * smoothstep(0., .12, vOn), px = uPx * -a.z; vK = (.5 + .7 * far) * sqrt(min(1., w / (px * .55))); w = max(w, px * .55); // тоньше точки экрана не бывает — вместо этого тускнеет
          vW = vec2(w, w * 2.6 + px); a.xy += vec2(-d.y, d.x) * vS * vW.y; a.xyz *= 1. - (.006 + .020 * exp(-data.y * 14.)) / -a.z; vS *= vW.y; gl_Position = projectionMatrix * a; }`,
      fragmentShader: `uniform float uA, uHalo; uniform vec3 uCore, uEdge; varying float vS, vOn, vD, vK; varying vec2 vW;
        void main() { if (vOn < 0.) discard; float x = abs(vS), core = 1. - smoothstep(vW.x * .55, vW.x * 1.25, x), h = max(0., 1. - x / vW.y), tip = exp(-vOn * 7.), k = clamp(vK * (.85 + .6 * tip), 0., 1.), halo = h * h * uHalo * k;
          float al = max(core * k, halo); gl_FragColor = vec4(mix(uEdge, uCore, clamp(core * (.55 + .6 * k), 0., 1.)), al * uA); }` });
    this.crack = new T.Mesh(new T.BufferGeometry(), M); const g = this.crack.geometry; for (const n of ['position', 'along', 'data']) g.setAttribute(n, new T.BufferAttribute(new Float32Array(9), 3));
    this.crack.frustumCulled = false; this.crack.visible = false; this.crack.renderOrder = 4; this.s.scene.add(this.crack);
  }
  // Статуя v лопнула в точке at: куски list ещё на местах, а от удара по швам бежит трещина цвета её глаз. gone() — насколько куски разошлись
  // weld — наоборот: статуя срастается за столько секунд, швы загораются снизу вверх
  split(v, list, at, gone, weld) {
    const S = this.ready(v.K), ray = 5, bit = 4, m = S.n + 1 + ray * bit, P = new Float32Array(m * 3), D = new Float32Array(m), a = new V3(), b = new V3(), nb = new Int32Array(m * 2).fill(-1), e = Array.from(S.e); nb.set(S.nb); for (const x of list) x.m.updateMatrixWorld();
    const J = list.map((x) => x.c.geo && x.m.matrixWorld), inv = list.map((x) => x.c.c); for (let i = 0; i < S.n; i++) { const n = S.part[i]; a.fromArray(S.v, i * 3).sub(inv[n]).applyMatrix4(J[n]).toArray(P, i * 3); D[i] = weld ? a.y * .25 + .03 : a.distanceTo(at) * 1.7 + .03; }
    // от самого места удара — звёздочка коротких лучей к ближайшим швам в разные стороны
    let n = S.n; at.toArray(P, n * 3); D[n] = 0; const zero = n++, dirs = [], near = weld ? [] : [...Array(S.n).keys()].filter((i) => D[i] < .75).sort((x, y) => D[x] - D[y]);
    for (const i of near) { if (dirs.length === ray) break; a.fromArray(P, i * 3).sub(at); const L = a.length(); if (L < .03) continue; a.divideScalar(L); if (dirs.some((d) => d.dot(a) > .5)) continue; dirs.push(a.clone()); let last = zero; b.set(-a.z, a.x * .3, a.x).normalize();
      for (let k = 1; k <= bit; k++) { let q = i; if (k < bit) { q = n++; new V3().copy(at).addScaledVector(a, L * k / bit).addScaledVector(b, (Math.random() - .5) * .05 * Math.min(1, L * 4)).toArray(P, q * 3); D[q] = L * k / bit; if (last !== zero) { nb[q * 2] = last; if (last > zero) nb[last * 2 + 1] = q; } } e.push(last, q); last = q; } }
    // путь по шву: трещина бежит вдоль него, а на отдельную часть (меч, щит) перескакивает
    const E = e.length / 2, len = new Float32Array(E); for (let i = 0; i < E; i++) len[i] = a.fromArray(P, e[i * 2] * 3).distanceTo(b.fromArray(P, e[i * 2 + 1] * 3));
    for (let k = 0, more = !weld; more && k < 24; k++) { more = false; for (let j = 0; j < E; j++) { const i = k & 1 ? E - 1 - j : j, x = e[i * 2], y = e[i * 2 + 1], l = len[i]; if (l > .2) continue; if (D[x] + l < D[y] - 1e-4) { D[y] = D[x] + l; more = true; } else if (D[y] + l < D[x] - 1e-4) { D[x] = D[y] + l; more = true; } } }
    const Q = new Float32Array(E * 12), A = new Float32Array(E * 12), X = new Float32Array(E * 12), I = new Uint32Array(E * 6), o = new V3(); let far = 0, z = 0;
    for (let i = 0; i < E; i++) {
      const x = e[i * 2], y = e[i * 2 + 1]; if (len[i] > .2 || len[i] < 1e-5) continue; o.fromArray(P, y * 3).sub(a.fromArray(P, x * 3)).normalize(); far = Math.max(far, D[x], D[y]);
      for (const [p, s] of [[x, 0], [y, 6]]) { const n0 = nb[p * 2], n1 = nb[p * 2 + 1]; a.copy(o); if (n0 >= 0 && n1 >= 0) { a.fromArray(P, n1 * 3).sub(b.fromArray(P, n0 * 3)); if (a.lengthSq() < 1e-10) a.copy(o); a.normalize(); if (a.dot(o) < 0) a.negate(); }
        const w = .62 + .38 * Math.sin(P[p * 3] * 61 + P[p * 3 + 1] * 47 + P[p * 3 + 2] * 53); for (let k = 0; k < 2; k++) { const j = z * 12 + s + k * 3; for (let c = 0; c < 3; c++) Q[j + c] = P[p * 3 + c]; a.toArray(A, j); X[j] = k ? -1 : 1; X[j + 1] = D[p]; X[j + 2] = w; } }
      I.set([z * 4, z * 4 + 1, z * 4 + 2, z * 4 + 1, z * 4 + 3, z * 4 + 2], z * 6); z++;
    }
    const g = this.crack.geometry; g.dispose(); for (const [k, x] of [['position', Q], ['along', A], ['data', X]]) g.setAttribute(k, new T.BufferAttribute(x, 3)); g.setIndex(new T.BufferAttribute(I, 1)); g.setDrawRange(0, z * 6);
    const u = this.crack.material.uniforms, w = v.side === 'w', col = (c, x) => c.value.setHex(x, T.LinearSRGBColorSpace); col(u.uCore, w ? 0xffc26a : 0xcfeaff); col(u.uEdge, w ? 0xa8480a : 0x2f8dff); u.uHalo.value = w ? .55 : .42; u.uR.value = 0; u.uW.value = weld ? .012 : .0075; this.t = 0; this.sec = weld || RUN; this.far = Math.min(far, 3); this.gone = gone; this.crack.visible = true;
  }
  // За RUN секунд добежала до края, потом тускнеет и к мигу раскола гаснет
  run(dt) {
    if (!this.crack.visible) return; this.t += dt; const s = this.s, u = this.crack.material.uniforms, k = this.gone(), q = this.t / this.sec; u.uR.value = this.far * Math.min(1.2, q); u.uPx.value = Math.tan(s.camera.fov * Math.PI / 360) * 2 / (s.h * s.renderer.getPixelRatio()); u.uA.value = clamp(1 - k, 0, 1) * lerp(1, .35, clamp((q - 1.2) / 2.5, 0, 1)); if (k >= 1) this.crack.visible = false;
  }

  step(dt) { if (this.rocks.size) this.sway(dt); if (this.waves.length || this.shaken) this.tremble(dt); this.run(dt); this.puffs(dt); }
}
const QI = new Q4(), QT = new Q4(), AX = new V3();
