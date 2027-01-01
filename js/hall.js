// Зал: неф с пучковыми колоннами, арки перед рукавами, своды, окна, факелы, доска.
// Камень зала не освещается на ходу: свет луны из окон и огонь факелов посчитаны один раз и лежат в цветах вершин
// и в карте света пола. На экране это один вызов отрисовки на весь камень и простой шейдер: карта × цвет вершины.
import * as T from '../lib/three.js';
import { shared, POOL, KEY } from './stone.js';

const { Vector3: V3 } = T;
const POWER = 28;
export const FLOOR = -.42; // пол зала; доска стоит на помосте, её верх — y = 0
export const EDGE = 4.5;   // край каймы доски от середины; поле кончается на 4
export const NUMS = 4.2; // стоящий телефон: досюда от середины доски занимают цифры рядов, дальше — край экрана

// ---- размеры (клетка — единица)
const NAVE = 7, CROSS = 6.5;             // колонны средокрестия стоят на x = ±NAVE; стены с арками — на z = ±CROSS
const ARCH = { a: 4.5, ys: 5.2, h: 5.8 };  // арка перед рукавом: полупролёт, высота пят, подъём
const WALL = 1.3;                        // толщина стены с аркой
const ARM = { x: 5.2, face: 4.75, end: 27.3, aisle: 10.5, bay: 4.875, ys: 5.2, a: 1.64, h: 2.6, top: 9.6, rise: 4 }; // рукав: колонны, аркады, торец
const SIDE = { face: NAVE - .55, a: 2.25, h: 4, out: 13, top: 13, rise: 6.5 };   // боковые стены средокрестия: аркада, верхний свет
const K = .28;                           // развёртка: лист камня — 3,57 клетки

const sm = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// то же, что POOL в js/stone.js: сколько луны в точке пола
const pool = (x, y) => { const z = Math.abs(y - x * KEY[2] / KEY[0]), d = Math.abs(z - 2.45); return sm(Math.min(2.25 - d, 5.1 - d * d * .62 - x), -.35, .55) * mix(.62, 1, sm(d, .02, .30)); };
// Стрельчатая дуга из двух окружностей: высота над пятой в точке x при полупролёте a и подъёме h
const archH = (x, a, h) => { const R = (a * a + h * h) / (2 * a); return Math.sqrt(Math.max(0, R * R - (Math.abs(x) + R - a) ** 2)); };
// Точки дуги от левой пяты через замок к правой: место, нормаль наружу и поправка на излом в замке
function archPts(a, h, n) {
  const R = (a * a + h * h) / (2 * a), top = Math.acos((a - R) / R), L = [];
  for (let i = 0; i < n; i++) { const t = Math.PI + (top - Math.PI) * i / n; L.push({ x: R - a + R * Math.cos(t), y: R * Math.sin(t), nx: Math.cos(t), ny: Math.sin(t), k: 1 }); }
  return [...L, { x: 0, y: h, nx: 0, ny: 1, k: 1 / Math.sin(top) }, ...L.map((p) => ({ x: -p.x, y: p.y, nx: -p.nx, ny: p.ny, k: 1 })).reverse()];
}

// Один кусок геометрии: кольца точек сшиваются в поверхность; для каждой вершины помним затенение в углублениях,
// вид камня, номер «стены» (её можно погасить целиком) и окраску. Свет считается в конце, в build
const ORDER = [0, 5, 2, 7, 3, 8, 9, 4, 1, 6];   // северная стена первой, южная последней: обычно смотрят с юга, и она гаснет
// Рисуем от первой видимой «стены» до последней. Видимая — не погашена и хоть краем в кадре; view — матрица кадра, без неё (зал раскрыт, стены гнутся) по коробке не судим
const inside = (b, m) => { let out = 63; for (let i = 0; i < 8; i++) { const x = b[i & 1 ? 3 : 0], y = b[i & 2 ? 4 : 1], z = b[i & 4 ? 5 : 2], c = [0, 1, 2, 3].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]), w = c[3];
  out &= (c[0] < -w) | (c[0] > w) << 1 | (c[1] < -w) << 2 | (c[1] > w) << 3 | (c[2] < -w) << 4 | (c[2] > w) << 5; } return !out; };
const trim = (g, v, view) => { let a = Infinity, b = 0; ORDER.forEach((w, i) => { const { from, to, box } = g.userData.walls[i]; if (to > from && v[w] >= .004 && (!view || inside(box, view))) { a = Math.min(a, from); b = Math.max(b, to); } }); g.setDrawRange(b ? a : 0, b ? b - a : 0); };
class Shell {
  constructor() { this.P = []; this.UV = []; this.A = []; this.I = []; this.seam = []; this.L = []; this.M = new T.Matrix4(); this.grp = 4; }
  get count() { return this.P.length / 3; }
  // R — кольца [x, y, z] одной длины. to / from — точка, к которой поверхность обращена лицом / спиной
  loft(R, o = {}) {
    const n = R.length, m = R[0].length, cl = o.closed ? 1 : 0, w = m + cl, b = this.count, v = new V3();
    const d = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
    const U = [0], V = [0], mid = R[n >> 1];
    for (let j = 1; j < w; j++) U.push(U[j - 1] + d(mid[j % m], mid[j - 1]));
    for (let i = 1; i < n; i++) { let s = 0; for (let j = 0; j < m; j++) s = Math.max(s, d(R[i][j], R[i - 1][j])); V.push(V[i - 1] + s); }
    const ao = o.ao, tint = o.tint || [1, 1, 1], mat = o.mat ?? 1, raw = o.lit ? this.L.push(o.lit) + 1 : o.raw ? 1 : 0, us = K * (o.us || 1);   // lit — свой свет куска вместо общего shade
    for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) {
      const p = R[i][j % m]; v.set(p[0], p[1], p[2]).applyMatrix4(this.M); this.P.push(v.x, v.y, v.z);
      const uv = o.uv ? o.uv(p, i, j) : [(U[j] + (o.u0 || 0)) * us, (V[i] + (o.v0 || 0)) * us]; this.UV.push(uv[0], uv[1]);
      this.A.push(ao ? (typeof ao === 'function' ? ao(i, j % m) : ao[j % m]) : 1, mat, this.grp, tint[0], tint[1], tint[2], raw);
    }
    const nrm = (i, j) => { const a = R[i][j % m], p = R[i + 1][j % m], q = R[i][(j + 1) % m], e = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], f = [q[0] - a[0], q[1] - a[1], q[2] - a[2]]; return [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; };
    let flip = !!o.flip;
    const ref = o.to || o.from;
    if (ref) find: for (let i = 0; i < n - 1; i++) for (let j = 0; j < w - 1; j++) {
      const c = nrm(i, j); if (Math.hypot(...c) < 1e-7) continue;
      const a = R[i][j % m], s = c[0] * (ref[0] - a[0]) + c[1] * (ref[1] - a[1]) + c[2] * (ref[2] - a[2]); if (Math.abs(s) < 1e-9) continue;
      if (o.to ? s < 0 : s > 0) flip = !flip; break find;
    }
    if (this.M.determinant() < 0) flip = !flip;
    const tri = (a, c, e) => { // вырожденные треугольники не нужны
      const P = this.P, x = (k, q) => P[k * 3 + q], ux = x(c, 0) - x(a, 0), uy = x(c, 1) - x(a, 1), uz = x(c, 2) - x(a, 2), vx = x(e, 0) - x(a, 0), vy = x(e, 1) - x(a, 1), vz = x(e, 2) - x(a, 2);
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-7) flip ? this.I.push(a, e, c) : this.I.push(a, c, e);
    };
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < w - 1; j++) { const a = b + i * w + j, c = a + w; tri(a, c, a + 1); tri(a + 1, c, c + 1); }
    if (cl) for (let i = 0; i < n; i++) this.seam.push(b + i * w, b + i * w + m);
    return this;
  }
  // shade(x, y, z, nx, ny, nz, out) → холодный свет в out[0..2], тёплый от факелов в out[3]
  build(shade) {
    const n = this.count, P = this.P, I = this.I, N = new Float32Array(n * 3), col = new Float32Array(n * 3), aux = new Float32Array(n * 3), out = [0, 0, 0, 0];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const k of [a, b, c]) { N[k] += x; N[k + 1] += y; N[k + 2] += z; }
    }
    for (let s = 0; s < this.seam.length; s += 2) { const a = this.seam[s] * 3, b = this.seam[s + 1] * 3; for (let k = 0; k < 3; k++) N[a + k] = N[b + k] = N[a + k] + N[b + k]; }
    for (let i = 0; i < n; i++) {
      const k = i * 3, q = i * 7, A = this.A, l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1;
      if (A[q + 6] === 1) { out[0] = out[1] = out[2] = 1; out[3] = 0; } else (this.L[A[q + 6] - 2] || shade)(P[k], P[k + 1], P[k + 2], N[k] / l, N[k + 1] / l, N[k + 2] / l, out);
      const ao = A[q];
      col[k] = out[0] * ao * A[q + 3]; col[k + 1] = out[1] * ao * A[q + 4]; col[k + 2] = out[2] * ao * A[q + 5];
      aux[k] = out[3] * ao * (A[q + 3] + A[q + 4] + A[q + 5]) / 3; aux[k + 1] = A[q + 1]; aux[k + 2] = A[q + 2];
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.UV, 2));
    g.setAttribute('aCol', new T.BufferAttribute(col, 3)); g.setAttribute('aux', new T.BufferAttribute(aux, 3));
    // треугольники — по «стенам»: погашенные в начале и в конце списка видеокарте не отдаём вовсе (trim)
    const by = ORDER.map(() => []); for (let t = 0; t < I.length; t += 3) by[ORDER.indexOf(this.A[I[t] * 7 + 2])].push(I[t], I[t + 1], I[t + 2]);
    let k = 0; g.userData.walls = by.map((l) => { const box = [1, 1, 1, -1, -1, -1].map((q) => q * 1e9); for (const q of l) for (let c = 0; c < 3; c++) { box[c] = Math.min(box[c], P[q * 3 + c]); box[c + 3] = Math.max(box[c + 3], P[q * 3 + c]); } return { from: k, to: k += l.length, box }; });
    g.setIndex(new T.BufferAttribute(new (n > 65535 ? Uint32Array : Uint16Array)(by.flat()), 1));
    return g;
  }
}

// Раскрытый зал. Доску смотрят сверху, и за ней раньше был один пол. Поэтому всё, что дальше помоста, отгибается вверх, как задник сцены:
// у края помоста пол тот же, через BEND.L клеток на зал уже смотрят почти вровень, с расстояния BEND.D и с высоты BEND.E. Доска и фигуры при этом не меняются.
// Наклонили вид к залу — отгиб плавно исчезает (uOpen.w = 0), и зал снова обычный. uOpen: синус и косинус поворота камеры, где начинается отгиб, сила;
// uEye: косинус и синус наклона камеры, расстояние до линии отгиба и её высота в кадре.
// Возвращает место в координатах камеры; k — глубина для дымки и насколько это место отогнуто
// deep — L, D и E: на вытянутом экране (tall) над доской много места, и зал крупный; на коротком (Safari с панелями, iPad стоя) его мало,
// и зал уходит глубже: окно помещается целиком, а не обрезано верхом экрана
const BEND = { at: 5.72, tall: [2.2, 11, 1.7], short: [.6, 4, .35] };
const HAZE = 1.9; // дымка в зале гуще, чем над доской: там она съедала бы цвет фигур
const OPEN = `uniform vec4 uOpen, uEye; uniform vec3 uDeep;
  vec4 hallView(vec3 p, out vec2 k){ vec4 mv = viewMatrix * vec4(p, 1.); k = vec2(-mv.z, 0.); float u = -dot(p.xz, uOpen.xy) - uOpen.z; if (uOpen.w < .001 || u <= 0.) return mv;
    float t = min(u / uDeep.x, 1.), w = t * t * (3. - 2. * t), S = uDeep.y / (uDeep.y + u), h = p.y - (${FLOOR.toFixed(3)});
    float y = uEye.x * uDeep.x * (t - t * t * t + .5 * t * t * t * t) + uDeep.z * (1. - S) + h * mix(uEye.y, 1., w) * S, z = uEye.z / S - h * uEye.x * (1. - w);
    k = vec2(mix(k.x, 17. + u, uOpen.w), w * uOpen.w); return mix(mv, vec4(vec3(mv.x, (uEye.w + y) / S, -z) * S * (1. + u / 11.), 1.), uOpen.w); }`;  // последний множитель — вдоль луча зрения: на экране то же место, но глубокий зал не уходит за дальнюю границу камеры

// Шейдер зала. Камень: три серые карты в каналах одного листа (кладка, гладкий камень, плиты), вес канала — в вершине.
// PAINT — цветной лист (ткань, стекло). ADD — свечение: лучи и ореолы окон
const HALL_V = `attribute vec3 aCol; attribute vec3 aux; uniform float uFade[10]; uniform float uFlick, uDusk; uniform vec3 uWarm, uCool, uLit;
  varying vec2 vUv; varying vec3 vCol; varying vec3 vK; varying float vA; varying vec3 vP;
  ${OPEN}
  #include <fog_pars_vertex>
  void main(){ vUv = uv; vCol = (aCol * uCool + uWarm * (aux.x * uFlick * uDusk * clamp(uLit.z - dot(position.xz, uLit.xy), 0., 1.))) * uDusk;   // uDusk — кино: зал темнее пары, рыжее от факелов гаснет сильнее
    vK = max(vec3(0.), 1. - abs(vec3(aux.y) - vec3(0., 1., 2.))); vA = uFade[int(aux.z + .5)];
    vec2 k; vec4 mvPosition = hallView(position, k); vP = mvPosition.xyz; gl_Position = vA < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * mvPosition; // погашенная стена не рисуется и не заслоняет
    #ifdef USE_FOG
      vFogDepth = k.x * ${HAZE.toFixed(1)};
    #endif
  }`;
const HALL_F = `uniform sampler2D map; uniform sampler2D tGrain; varying vec2 vUv; varying vec3 vCol; varying vec3 vK; varying float vA; varying vec3 vP;
  #include <fog_pars_fragment>
  void main(){ vec3 t = texture2D(map, vUv).rgb;
    #if defined(ADD)
      float side = abs(dot(normalize(cross(dFdx(vP), dFdy(vP))), normalize(vP)));   // полотно луча ребром к глазу гаснет, иначе это яркая черта поперёк окна
      gl_FragColor = vec4(vCol * (t.r * vA * smoothstep(.03, .35, side)), 1.);
    #elif defined(PAINT)
      gl_FragColor = vec4(t * vCol, vA);
    #else
      float g = texture2D(tGrain, vUv * 4.7).b;
      gl_FragColor = vec4(vCol * (dot(t, vK) * (1.2 + 1.6 * g)), vA);
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
// Пол: плиты, мелкая деталь и зерно — резкость вблизи; свет — из маленькой карты (корень из яркости, в прозрачности — огонь)
const FLOOR_V = `varying vec2 vP;
  ${OPEN}
  #include <fog_pars_vertex>
  void main(){ vP = position.xz; vec2 k; gl_Position = projectionMatrix * hallView(position, k);
    vFogDepth = k.x * ${HAZE.toFixed(1)};
  }`;
const FLOOR_F = `uniform sampler2D map; uniform sampler2D tGrain; uniform sampler2D tLight; uniform float uFlick, uDusk; uniform vec3 uWarm, uCool, uFrom, uLit; varying vec2 vP;
  #include <fog_pars_fragment>
  void main(){
    float slab = texture2D(map, vP * .2273).b, det = texture2D(map, vP * 1.37 + .31).g, far = texture2D(map, vP.yx * .047 + .2).g, g = texture2D(tGrain, vP * 2.9).b;
    vec4 L = texture2D(tLight, vP / 72. + .5); L *= L;
    vec3 c = (L.rgb * uCool * 4. + uWarm * (L.a * 4. * uFlick * uDusk * clamp(uLit.z - dot(vP, uLit.xy), 0., 1.))) * uDusk * (slab * (.55 + .9 * det) * (.74 + .52 * far) * (1.3 + 1.4 * g));
    // стёртые плиты блестят: в них размыто отражается окно в торце, к которому смотрит зритель. uFrom — глаз зрителя
    vec3 R = vec3(vP.x, ${FLOOR.toFixed(2)}, vP.y) - uFrom; float side = sign(R.z), t = (side * 27. - vP.y) / R.z, x = abs(vP.x + R.x * t), y = -R.y * t, b = .35 + .05 * t * abs(R.z);
    float win = smoothstep(b, -b, x - 2.9) * smoothstep(-b, b, y - 1.9) * smoothstep(b, -b, y - 9. + x * x * .42) * (1. - .55 * smoothstep(.45, .1, abs(x - 1.)));
    float graze = 1. - min(1., -R.y / length(R)); c += vec3(.20, .34, .62) * (win * graze * graze * graze * step(0., t) * (.25 + 1.1 * det * slab) * (.55 + .9 * g) * .55);
    c *= mix(.14, 1., smoothstep(5.6, 6.4, max(abs(vP.x), abs(vP.y))));   // тень ступени на полу
    c *= 1. - .78 * smoothstep(6.4, 12., dot(vP, uFrom.xz) / max(length(uFrom.xz), 1.));   // пол под ногами у зрителя темнее: при низком виде там кнопки
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

// Пол — сетка: у помоста частая, чтобы отгиб был плавным, к краям редкая. Первые два треугольника — весь пол целиком: зал не раскрыт (кино, просмотр) — рисуются только они
function floorGrid(RX, RZ) {
  const row = (R) => { const a = [0, 3]; for (let x = 5.6; x < 9.6; x += .55) a.push(x); for (let x = 10.2, d = 1.1; x < R - 1; x += d, d *= 1.3) a.push(x); a.push(R); return [...a.slice(1).map((x) => -x).reverse(), ...a]; };
  const X = row(RX), Z = row(RZ), n = X.length, e = n * Z.length, P = [], I = [e - n, n - 1, 0, e - n, e - 1, n - 1];
  for (const z of Z) for (const x of X) P.push(x, FLOOR, z);
  for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < n - 1; i++) { const q = j * n + i; I.push(q, q + n, q + 1, q + 1, q + n, q + n + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); return g;
}

// Развёртка по месту: камни одного размера на всём, что построено
function worldUV(g, k = .28) {
  g = g.index ? g.toNonIndexed() : g;
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let j = i; j < i + 3; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      uv[j * 2] = (ax > ay && ax > az ? z : x) * k; uv[j * 2 + 1] = (ay > ax && ay > az ? z : y) * k;
    }
  }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return g;
}


function glowTex(stops, w = 128, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  stops.forEach(([o, s]) => g.addColorStop(o, s)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
export const soft = glowTex([[0, 'rgba(255,255,255,1)'], [.35, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);

const FLAME = {
  vertexShader: `varying vec2 vUv; uniform float uSize; ${OPEN} void main(){ vUv = uv; vec2 k; vec4 c = hallView(modelMatrix[3].xyz, k);
    vec3 up = normalize(mix((viewMatrix * vec4(0., 1., 0., 0.)).xyz, vec3(0., 1., 0.), k.y)); vec3 rt = normalize(cross(up, vec3(0., 0., 1.)));
    c.xyz += (rt * position.x + up * (position.y + .42)) * uSize; gl_Position = projectionMatrix * c; }`,
  fragmentShader: `varying vec2 vUv; uniform float uT, uSeed, uDim;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main(){ vec2 p = vUv * 2. - 1.; float y = clamp(vUv.y, 0., 1.); // сглаживание берёт точку и чуть за краем прямоугольника: корень из отрицательного давал белую черту по нижней кромке
      float w = (n(vec2(p.x * 2. + uSeed, y * 3. - uT * 2.6)) - .5) * 1.1 + (n(vec2(p.x * 5. + uSeed, y * 6. - uT * 4.4)) - .5) * .5;
      float x = abs(p.x * 1.9 + w * y), wide = .35 + 1.6 * sqrt(y);
      // ширина нигде не доходит до нуля, а верх и края гасятся множителем: за пределами языка — ровно ноль
      float body = (1. - smoothstep(0., .62 * (1. - y) * wide + .04, x)) * (1. - smoothstep(.70, .96, y));
      float core = (1. - smoothstep(0., .34 * max(0., 1. - y * 1.35) * wide + .03, x)) * (1. - smoothstep(.42, .70, y));
      float halo = exp(-dot(vec2(p.x, p.y + .45), vec2(p.x, p.y + .45)) * 3.4) * .33 * smoothstep(0., .25, y) * (1. - smoothstep(.65, 1., abs(p.x)));
      vec3 c = vec3(1., .30, .05) * body * 1.5 + vec3(1., .75, .32) * core * 1.8 + vec3(1., .38, .1) * halo;
      gl_FragColor = vec4(c * uDim, min(1., body * .9 + core + halo * .8)); }`,   // язык закрывает то, что за ним: прибавленный к лунному свету, он белел
};

export function buildHall(scene, tex, renderer) {
  const upd = [], S = new Shell(), Pt = new Shell(), Gl = new Shell(), shells = [S, Pt, Gl];
  const torches = [], piers = [];                                   // огни и колонны — для света и тени на полу
  const world = (M, x, y, z) => new V3(x, y, z).applyMatrix4(M);
  const put = (M, grp, fn) => { shells.forEach((s) => { s.M.copy(M); s.grp = grp; }); fn(); };
  const uvXY = (p) => [p[0] * K, p[1] * K], uvZY = (p) => [p[2] * K, p[1] * K], uvXZ = (p) => [p[0] * K, p[2] * K];
  const grid = (sh, us, vs, f, o) => sh.loft(vs.map((v) => us.map((u) => f(u, v))), o);
  const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n));

  // ---- тяги: сечение [r, d, тень, wr, wd] тянется вдоль пути; f — вынос капители и базы
  const sweep = (sh, map, st, prof, o) => sh.loft(st.map((s) => prof.map((p) => { const f = s.f || 0, r = p[0] - f * (p[3] ?? 1), d = p[1] + f * (p[4] ?? 1); return map(s.x + s.nx * s.k * r, s.y + s.ny * s.k * r, d); })), { ao: prof.map((p) => p[2] ?? 1), ...o });
  const path = (a, ys, h, n, jamb = [], uc = 0) => [
    ...jamb.map(([y, f]) => ({ x: uc - a, y, nx: -1, ny: 0, k: 1, f })),
    ...archPts(a, h, n).map((p) => ({ ...p, x: p.x + uc, y: p.y + ys, f: 0 })),
    ...jamb.map(([y, f]) => ({ x: uc + a, y, nx: 1, ny: 0, k: 1, f })).reverse()];
  const bead = (r, d) => [[r + .16, d, .72], [r + .10, d + .07, 1], [r - .04, d + .04, 1], [r - .07, d - .10, .95], [r, d - .17, .7]]; // валик на ребре уступа
  const RM = 1.25, PROF = [[RM, 0, 1, 0, 0], [RM, 0, 1], ...bead(.85, 0), [.85, -.45, .45], ...bead(.45, -.45), [.45, -.9, .4], ...bead(0, -.9), [0, -WALL, .5, 1, 0]];
  // цоколь откоса: [r, d] и куда уходить внутрь; PL — вынос от откоса в проём и вперёд
  const PL = .46, PLINTH = [[RM + .3, PL, 0, 1], [1, PL, 0, 1], [.5, PL, .4, 1], [.5, PL, .4, 1], [.02, -.02, .7, .7], [-PL, -.5, 1, .4], [-PL, -.5, 1, .4], [-PL, -.72, 1, 0], [-PL, -.95, 1, 0], [-PL, -1.18, 1, 0], [-PL, -WALL - .1, 1, 0], [-PL, -WALL - .1, 1, 0], [.35, -WALL - .1, 1, -.1]];
  const RS = .62, PROF_S = [[RS, 0, 1, 0, 0], [RS, 0, 1], ...bead(.38, 0), [.38, -.5, .45], ...bead(0, -.5), [0, -1.1, .5, 1, 0]];
  const RA = .3, PROF_A = [[RA, 0, 1, 0, 0], [RA, 0, 1], [.13, 0, .75], [.07, .05, 1], [-.03, .02, 1], [-.04, -.1, .9], [0, -.16, .65], [0, -.9, .4, 1, 0]];
  const JAMB = (y0, ys) => [[y0, .3], [y0 + .5, .3], [y0 + .56, .24], [y0 + .63, .29], [y0 + .71, .22], [y0 + .79, .11], [y0 + .86, .15], [y0 + .93, .12], [y0 + 1, 0], [2.4, 0], [3.8, 0],
    [ys - .8, 0], [ys - .76, .08], [ys - .68, .12], [ys - .6, .08], [ys - .56, .02], [ys - .4, .06], [ys - .26, .18], [ys - .22, .3], [ys - .22, .34], [ys, .34]];
  // пята арки на капители — в тени: из раскрытого зала видно сверху, как ступенчатое сечение тяг врезается в плиту капители
  const DARK = .16, near = (a, b, k = .32) => ({ ...a, x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), nx: mix(a.nx, b.nx, k), ny: mix(a.ny, b.ny, k) });
  const footed = (st) => [st[0], near(st[0], st[1]), ...st.slice(1, -1), near(st.at(-1), st.at(-2)), st.at(-1)], feet = (prof, n) => (i, j) => (prof[j][2] ?? 1) * (i === 0 || i === 2 * n + 2 ? DARK : 1);
  // стена вокруг арки: веер от тяги до края пролёта и верхней дуги
  const archWall = (map, o) => {
    const { a, ys, h, rm, xo, top } = o, n = o.n || 12, M = o.M || 4, yr = o.rows || [ys];
    const edge = [[-xo, ys]]; for (let i = 1; i <= 4; i++) edge.push([-xo, mix(ys, o.y1, i / 4)]); for (let i = 1; i <= 12; i++) { const x = -xo * (1 - i / 12); edge.push([x, top(x)]); }
    const len = [0]; for (let i = 1; i < edge.length; i++) len.push(len[i - 1] + Math.hypot(edge[i][0] - edge[i - 1][0], edge[i][1] - edge[i - 1][1]));
    const on = (t) => { const s = t * len.at(-1); let i = 1; while (i < edge.length - 1 && len[i] < s) i++; const k = (s - len[i - 1]) / (len[i] - len[i - 1] || 1); return [mix(edge[i - 1][0], edge[i][0], k), mix(edge[i - 1][1], edge[i][1], k)]; };
    const rows = yr.slice(0, -1).map((y) => [[-(a + rm), y], [-xo, y]]);
    archPts(a, h, n).slice(0, n + 1).forEach((p, i) => rows.push([[p.x + p.nx * p.k * rm, ys + p.y + p.ny * p.k * rm], on(i / n)]));
    for (const sg of [1, -1]) S.loft(rows.map(([p, q]) => Array.from({ length: M + 1 }, (_, j) => { const t = (j / M) ** 1.6; return map(sg * mix(p[0], q[0], t), mix(p[1], q[1], t), 0); })), { mat: 0, to: o.to, uv: o.uv, ao: o.rows ? undefined : (i) => i ? 1 : DARK });
  };

  // ---- пучковая колонна: ядро и тонкие стволы вокруг, база на восьмигранном цоколе, капитель с листьями
  const pier = (cx, cz, big) => {
    const N = big ? 32 : 16, core = big ? .74 : .46, lobes = big ? [[4, .30, .78, 0], [4, .19, .74, Math.PI / 4]] : [[4, .28, .52, 0]], f0 = FLOOR;
    const sec = (t) => { let r = core; for (const [n, rs, ds, ph] of lobes) for (let k = 0; k < n; k++) { const e = t - ph - k * 2 * Math.PI / n, q = ds * Math.sin(e); if (Math.abs(q) < rs && Math.cos(e) > 0) r = Math.max(r, ds * Math.cos(e) + Math.sqrt(rs * rs - q * q)); } return r; };
    const oct = (t, R) => R / Math.cos((t + Math.PI / 8) % (Math.PI / 4) - Math.PI / 8);
    const ring = (y, f) => Array.from({ length: N }, (_, i) => { const t = i * 2 * Math.PI / N, r = f(t); return [cx + r * Math.cos(t), y, cz + r * Math.sin(t)]; });
    const s = (y, off, crk = 0) => ring(y, (t) => sec(t) + off + crk * Math.max(0, Math.cos(t * 4)) ** 2), o = (y, R) => ring(y, (t) => oct(t, R));
    const R = big
      ? [o(f0, 1.42), o(f0 + .5, 1.42), o(f0 + .56, 1.36), s(f0 + .56, .30), s(f0 + .64, .36), s(f0 + .72, .29), s(f0 + .8, .16), s(f0 + .88, .21), s(f0 + .95, .18), s(f0 + 1.02, .03), s(f0 + 1.08, 0), s(2.2, 0), s(3.5, 0), s(4.24, 0),
        s(4.3, .08), s(4.37, .1), s(4.44, .02), s(4.56, .03, .06), s(4.74, .08, .2), s(4.89, .13, .3), s(4.94, .1, .06), o(4.94, 1.3), o(5.04, 1.36), o(5.06, 1.46), o(5.2, 1.46), o(5.2, .02)]
      : [o(f0, 1), o(f0 + .42, 1), o(f0 + .47, .95), s(f0 + .47, .22), s(f0 + .55, .27), s(f0 + .64, .14), s(f0 + .72, .17), s(f0 + .8, 0), s(2.4, 0), s(4.4, 0), s(4.46, .07), s(4.54, .01), s(4.74, .06, .14), s(4.93, .12, .24), o(4.96, 1.02), o(5.2, 1.06), o(5.2, .02)];
    const ao = big ? [.5, .85, .9, .6, 1, .9, .6, .9, .8, .6, .85, 1, 1, .9, 1, 1, .6, .7, .9, 1, .5, .6, 1, .7, 1, 1] : [.5, .85, .9, .6, 1, .65, .9, .7, 1, .9, 1, .7, .9, 1, .6, 1, 1];
    const cut = big ? 11 : 8, g = S.grp;   // до верха базы — своя группа: сверху зал гаснет, базы остаются
    S.grp = g + 5; S.loft(R.slice(0, cut), { closed: true, from: [cx, 2, cz], ao: (i) => ao[i] });
    S.grp = g; S.loft(R.slice(cut - 1), { closed: true, from: [cx, 2, cz], ao: (i) => ao[i + cut - 1], v0: .7 });
    const w = world(S.M, cx, 0, cz); piers.push([w.x, w.z, big ? 1.42 : 1]);
  };
  // тонкий ствол на стене до пяты свода
  const shaft = (map, u, y0, y1, r) => S.loft([[y0, 1], [y0 + .4, 1], [y1 - .5, 1], [y1 - .45, 1.25], [y1 - .4, 1], [y1 - .22, 1.5], [y1 - .2, 1.9], [y1, 1.9]].map(([y, k]) => [-1, -.7, 0, .7, 1].map((c) => map(u + r * k * c, y, r * k * Math.sqrt(1 - c * c) * 1.2))), { from: map(u, y0, -9), ao: (i, j) => (j % 4 ? 1 : .6) * (i ? 1 : DARK) });

  // ---- окна: стекло, переплёт, откосы
  const COOL = [.5, .69, 1], NIGHT = .22;   // лунный свет; ночное небо за стеклом: темнее и плит на полу, и доски, яркая на нём только луна
  const glass = (map, uc, hw, y0, ys, h, d, I) => {   // стекло по очертанию окна; сетка повторяется каждые 1,6 клетки
    const R = (hw * hw + h * h) / (2 * hw), ys2 = ys + h * .999, L = [y0];
    for (let y = Math.ceil(y0 / 1.6 + .01) * 1.6; y < ys2; y += 1.6) L.push(y);
    for (const y of [ys, ys + h * .45, ys + h * .75, ys + h * .92, ys2]) L.push(y);
    L.sort((a, b) => a - b);
    Pt.loft(L.map((y) => { const w = y <= ys ? hw : Math.max(0, Math.sqrt(Math.max(0, R * R - (y - ys) ** 2)) - (R - hw)); return [map(uc - w, y, d), map(uc + w, y, d)]; }),
      { raw: 1, tint: [.36 * I, .58 * I, I], ao: (i) => .62 + .38 * sm(L[i], y0, ys), to: map(uc, y0, 30), uv: (p, i, j) => { const w = L[i] <= ys ? hw : Math.max(0, Math.sqrt(Math.max(0, R * R - (L[i] - ys) ** 2)) - (R - hw)), q = L[i] / 1.6; return [(uc + (j ? w : -w)) / 3.2, .52 + .46 * Math.abs(((q % 2) + 2) % 2 - 1)]; } });
  };
  const bar = (map, st, w, t, d0, to) => sweep(S, map, st.map((s) => ({ k: 1, f: 0, ...s })), [[-w / 2, d0 - t, .45], [-w * .2, d0, 1], [w * .2, d0, 1], [w / 2, d0 - t, .45]], { to });
  const circle = (cx, cy, r, n) => Array.from({ length: n + 1 }, (_, i) => { const t = -i * 2 * Math.PI / n; return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t), nx: Math.cos(t), ny: Math.sin(t) }; });
  const halo = (map, uc, yc, w, h, d, I) => Gl.loft([[map(uc - w, yc - h, d), map(uc + w, yc - h, d)], [map(uc - w, yc + h, d), map(uc + w, yc + h, d)]], { raw: 1, tint: COOL.map((c) => c * I), uv: (p, i, j) => [.52 + .46 * j, .02 + .96 * i] });
  // луч: полотно от окна вдоль света; яркость гаснет к полу
  const beam = (pts, I) => Gl.loft([[pts[0], pts[1]], [pts[3], pts[2]]], { raw: 1, tint: COOL.map((c) => c * I), uv: (p, i, j) => [.02 + .46 * j, .02 + .96 * i] });

  // большое окно в торце рукава: три стрельчатых проёма и роза
  const WIN = { a: 3, y0: 1.6, ys: 5.6, h: 3.8 }, MOON_AT = [1.94, 7.20, .46], STARS = [[-2.25, 4.95, .080], [-1.6, 3.5, .055], [.45, 4.6, .072], [1.52, 3.75, .060], [-1.75, 7.62, .064], [2.35, 4.6, .055]];
  const grand = (map, I) => {
    const { a, y0, ys, h } = WIN, to = map(0, 5, 30), D = -.42;
    sweep(S, map, path(a, ys, h, 10, [[y0, 0], [3.6, 0]]), [[0, 0, .9, 0, 0], [-.3, -.7, .5, 0, 0]], { to, raw: 1, tint: COOL.map((c) => c * .13 * I), ao: [.12, 1], mat: 1 });   // откосы светятся у стекла
    S.loft([[map(-a, y0, 0), map(a, y0, 0)], [map(-a, y0 + .32, -.7), map(a, y0 + .32, -.7)]], { to: map(0, 9, 30), raw: 1, tint: COOL.map((c) => c * .22 * I), ao: (i) => i ? 1 : .2, mat: 1 });
    for (const u of [-1, 1]) bar(map, [{ x: u, y: y0 + .1, nx: 1, ny: 0 }, { x: u, y: 5.05, nx: 1, ny: 0 }], .22, .3, D, to);
    for (const [c, yl] of [[-2, 4.4], [0, 5], [2, 4.4]]) bar(map, archPts(1, 1.3, 5).map((p) => ({ ...p, x: p.x + c, y: p.y + yl })), .2, .3, D, to);
    bar(map, circle(0, 7.55, 1.25, 16), .22, .3, D, to); bar(map, circle(0, 7.55, .3, 8), .14, .26, D, to);
    for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4 + Math.PI / 8, c = Math.cos(t), s = Math.sin(t); bar(map, [{ x: c * .34, y: 7.55 + s * .34, nx: -s, ny: c }, { x: c * 1.2, y: 7.55 + s * 1.2, nx: -s, ny: c }], .12, .26, D, to); }
    for (const u of [-1.85, 1.85]) bar(map, circle(u, 6.25, .42, 8), .14, .28, D, to);
    glass(map, 0, a - .05, y0 + .2, ys, h - .1, -.7, NIGHT * I);
    // луна справа от розы: тот же лист стекла, поэтому свинцовая сетка видна и на ней; кольца от середины к краю
    { const [x, y, r] = MOON_AT, seas = (t, k) => 1 - .50 * Math.max(0, Math.sin(t * 2 + 1.1)) * (1 - k) - .34 * Math.max(0, Math.cos(t * 3 - .6)) * k;
      Pt.loft([.001, .45, .8, .96, 1.06].map((k) => Array.from({ length: 24 }, (_, i) => { const t = i * Math.PI / 12; return map(x + r * k * Math.cos(t), y + r * k * Math.sin(t), -.69); })),
        { closed: true, raw: 1, tint: [1.7, 1.9, 2.3], to: map(x, y, 30), ao: (i, j) => [1, .96, .92, .72, .12][i] * seas(j * Math.PI / 12, [0, .45, .8, 1, 1][i]), uv: (p, i, j) => { const k = [.001, .45, .8, .96, 1.06][i], t = j * Math.PI / 12, q = (y + r * k * Math.sin(t)) / 1.6; return [(x + r * k * Math.cos(t)) / 3.2, .52 + .46 * Math.abs(((q % 2) + 2) % 2 - 1)]; } });
      halo(map, x, y, r * 6.6, r * 6.6, -.38, .36);
      for (const [u, v, q] of STARS) Pt.loft([.001, 1].map((k) => Array.from({ length: 8 }, (_, i) => map(u + q * k * Math.cos(i * Math.PI / 4), v + q * k * Math.sin(i * Math.PI / 4), -.69))), { closed: true, raw: 1, tint: [2.2, 2.4, 2.9], to: map(u, v, 30), ao: (i) => i ? .03 : 1, uv: () => [.40, .70] }); }
    halo(map, 0, 5.8, 7.5, 7, .5, .05 * I);
  };
  // простое окно заподлицо со стеной: рама выступает, стекло чуть перед стеной
  const lancet = (map, uc, { hw, y0, ys, h }, I, two) => {
    const to = map(uc, y0, 30);
    sweep(S, map, path(hw, ys, h, 6, [[y0, 0]], uc), [[.26, 0, .7, 0, 0], [.2, .12, 1, 0, 0], [.05, .16, 1, 0, 0], [0, .05, .5, 0, 0]], { to });
    bar(map, [{ x: uc - hw - .2, y: y0, nx: 0, ny: -1 }, { x: uc + hw + .2, y: y0, nx: 0, ny: -1 }], .22, .12, .17, to);
    if (two) { bar(map, [{ x: uc, y: y0, nx: 1, ny: 0 }, { x: uc, y: ys + h * .2, nx: 1, ny: 0 }], .16, .1, .15, to); for (const s of [-1, 1]) bar(map, archPts(hw / 2, h * .5, 3).map((p) => ({ ...p, x: p.x + uc + s * hw / 2, y: p.y + ys - .1 })), .13, .1, .15, to); }
    glass(map, uc, hw, y0, ys, h, .045, NIGHT * I);
    if (I > .5) halo(map, uc, (y0 + ys + h) / 2, hw * 2.6, (ys + h - y0) * .8, .5, .035 * I);
  };

  // ---- ткань: полотнище на шесте, складки и вырез внизу — геометрией, узор — с листа росписей
  const banner = (map, uc, ytop, w, len, kind, seed) => {
    const nu = 8, nv = 8;
    Pt.loft(span(0, 1, nv).map((v) => span(0, 1, nu).map((u) => {
      const amp = .03 + .09 * v, f = Math.cos(u * Math.PI * 3 + seed) * amp + Math.cos(u * Math.PI * 7 + seed * 2) * amp * .25, tail = v === 1 ? .45 * (1 - Math.abs(2 * u - 1)) : 0;
      return map(uc + (u - .5) * w * (1 - .05 * v), ytop - v * len + tail * (kind ? -1 : 1) - .04 * Math.sin(u * Math.PI) * v, .06 + f);
    })), { to: map(uc, ytop, 30), tint: [7, 7, 7], ao: (i, j) => .78 + .22 * Math.cos(j / nu * Math.PI * 3 + seed), uv: (p, i, j) => [.01 + .98 * i / nv, (kind ? .246 : .496) - .242 * j / nu] });
    S.loft([-1, 1].map((e) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => map(uc + e * w * .62, ytop + .05 + b * .035, .07 + a * .035))), { closed: true, tint: [.2, .16, .12], from: map(uc, ytop + .05, .07) });
  };
  // ---- факел: кованая корзина на рукояти, обручи, накладка на колонне и кронштейн; огонь — отдельный прямоугольник, всегда лицом к зрителю.
  // Железо освещено по-своему: холодный блик со стороны торцового окна, тёплый край от колонны, которую греет огонь; край корзины и её нутро горят.
  // Всё лежит в общей сетке камня, лишних вызовов нет. off — где поверхность колонны считая от (x, z) вдоль (dx, dz)
  // far — факелы в глубине хора: близко к ним камера не подходит, граней вдвое меньше
  const torch = (x, z, dx, dz, off, y = 2.8) => {
    const far = Math.abs(z) > CROSS + 2, cx = x + dx * .42, cz = z + dz * .42, W = world(S.M, cx, y, cz), D = world(S.M, cx + dx, y, cz + dz).sub(W), F = W.clone().setY(y + .26);
    const Q = new V3(D.z, 0, -D.x); if (Q.z * (W.z > .1 ? 1 : -1) < 0) Q.negate();   // вбок, к ближнему торцовому окну
    const C = Q.clone().multiplyScalar(.8).addScaledVector(D, .5).setY(.3).normalize(), H = Q.clone().multiplyScalar(-.75).addScaledVector(D, .6).setY(.25).normalize();
    const iron = (heat) => (px, py, pz, nx, ny, nz, out) => {
      const c = Math.max(0, nx * C.x + ny * C.y + nz * C.z), h = Math.max(0, nx * H.x + ny * H.y + nz * H.z), b = .015 * (1 + .35 * ny), k = .03 * c + .34 * c ** 8, vx = F.x - px, vy = F.y - py, vz = F.z - pz, l = Math.hypot(vx, vy, vz);
      out[0] = b + .55 * k; out[1] = b * 1.02 + .74 * k; out[2] = b * 1.2 + 1.05 * k;
      out[3] = heat * Math.max(0, (nx * vx + ny * vy + nz * vz) / l + .1) / (1 + l * l * 6) + .20 * sm(py, y - .01, y + .09) * (1 - .55 * Math.max(0, ny)) + (.36 * h ** 6 + .012) * Math.exp(-1.6 * Math.max(0, y - .2 - py));
    };
    const turn = (prof, lit, from) => S.loft(prof.map(([q, h]) => Array.from({ length: far ? 6 : 10 }, (_, i) => { const t = i * Math.PI / (far ? 3 : 5); return [cx + q * Math.cos(t), y + h, cz + q * Math.sin(t)]; })), { closed: true, from: [cx, y + from, cz], lit, us: 3 });
    turn([[.01, -1.03], [.045, -1.01], [.064, -.965], [.045, -.92], [.034, -.905], [.046, -.89], [.056, -.5], [.056, -.5], [.092, -.49], [.10, -.455], [.092, -.42], [.06, -.41], [.066, -.24], [.066, -.24], [.105, -.232], [.115, -.205], [.09, -.18],
      [.15, -.15], [.235, -.07], [.285, .015], [.285, .015], [.325, .02], [.338, .055], [.325, .09], [.325, .09], [.285, .096]], iron(.42), -.96);
    turn([[.285, .096], [.262, .05], [.19, -.01], [.19, -.01], [.01, .01]], (px, py, pz, nx, ny, nz, out) => { const q = Math.hypot(px - F.x, pz - F.z) / .285; out[0] = .02 + .75 * (1 - q) ** 1.5; out[1] = .012 + .10 * (1 - q) ** 2; out[2] = .012; out[3] = .13; }, -.9);   // угли
    for (let i = 0; i < 6; i++) {   // шесть полос корзины с отогнутыми концами
      const t = Math.atan2(dz, dx) + (i + .5) * Math.PI / 3, ct = Math.cos(t), st = Math.sin(t);
      S.loft([[.112, -.19, .020], [.172, -.153, .022], [.254, -.073, .024], [.306, .010, .025], [.354, .045, .026], [.374, .15, .022], [.350, .25, .008]].map(([q, h, w]) => [[-w, 0], [w, 0], [0, -.026]].map(([a, b]) => [cx + (q + b) * ct - a * st, y + h, cz + (q + b) * st + a * ct])), { closed: true, from: [cx + .12 * ct, y - .14, cz + .12 * st], lit: iron(.5), us: 3 });
    }
    const at = (u, h, d) => [x + dx * d - dz * u, y + h, z + dz * d + dx * u], back = [x - dx, y - .45, z - dz];
    S.loft([[.012, -.86], [.075, -.79], [.085, -.74], [.05, -.68], [.058, -.45], [.05, -.24], [.085, -.18], [.075, -.13], [.012, -.06]].map(([w, h]) => [[-w, off - .06], [-w, off + .022], [0, off + .045], [w, off + .022], [w, off - .06]].map(([u, d]) => at(u, h, d))), { from: back, lit: iron(.28), us: 3 });   // накладка
    const bar = (st, w) => S.loft(st.map(([d, h, nd, nh]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => at(a * w, h + b * w * nh, d + b * w * nd))), { closed: true, from: at(0, (st[0][1] + st[1][1]) / 2, (st[0][0] + st[1][0]) / 2), lit: iron(.35), us: 3 });
    bar([[off, -.455, 0, 1], [.42, -.455, 0, 1]], .03);
    bar([[off, -.76, .2, 1], [mix(off, .42, .35), -.75, -.3, .95], [mix(off, .42, .7), -.66, -.7, .7], [mix(off, .42, .88), -.49, -1, .1]], .022);
    torches.push({ p: world(S.M, cx, y - .1, cz), grp: S.grp });
  };

  // ---- рёберный свод: поверхность y(x, z), рёбра лежат на ней, в середине пролёта — замковый камень
  const web = (xs, zs, yf, to) => grid(S, xs, zs, (x, z) => [x, yf(x, z), z], { mat: 0, to, uv: uvXZ });
  const rib = (a, b, yf, w, t, n = 10) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), px = -dz / l, pz = dx / l;
    S.loft(span(0, 1, n).map((k) => { const x = a[0] + dx * k, z = a[1] + dz * k, y = yf(x, z) + .02; return [[-w, 0], [-w * .45, -t], [w * .45, -t], [w, 0]].map(([s, h]) => [x + px * s, y + h, z + pz * s]); }), { to: [a[0] + dx / 2, 0, a[1] + dz / 2], ao: [.5, 1, 1, .5] });
  };
  const boss = (x, y, z, r) => S.loft([[.02, 0], [r * .6, -.02], [r, -.12], [r * .8, -.3], [r * .35, -.42], [.02, -.46]].map(([q, h]) => Array.from({ length: 8 }, (_, i) => [x + q * Math.cos(i * Math.PI / 4), y + h, z + q * Math.sin(i * Math.PI / 4)])), { closed: true, from: [x, y + 1, z] });

  // ================= рукав (северный; южный — он же, повёрнутый): стена с аркой и хор за ней =================
  const zb = [0, 1, 2, 3, 4].map((i) => -(CROSS + WALL) - ARM.bay * i);
  const arm = () => {
    const { a, ys, h } = ARCH, front = (u, y, d) => [u, y, -CROSS + d], to = [0, 4, 30];
    sweep(S, front, path(a, ys, h, 14, JAMB(FLOOR, ys)), PROF, { to });
    // под уступами откоса — цельный цоколь со скошенным углом: без него ступени сечения стояли на полу рваным краем
    for (const sg of [-1, 1]) S.loft([[0, 0], [.08, 0], [.25, 0], [.25, 0], [.32, .07], [.32, .07], [.32, .5]].map(([y, k]) => PLINTH.map(([r, d, kr, kd]) => front(sg * (a + r + kr * k), FLOOR + y, d - kd * k))), { to, ao: (i) => [.42, .85, 1, 1.5, 1.5, .9, .5][i],   // ребро стёрто и светлее, у пола — тень
      lit: (x, y, z, nx, ny, nz, out) => { shade(x, y, z, nx, ny, nz, out); const m = (out[0] + out[1] + out[2]) / 3; for (let i = 0; i < 3; i++) out[i] = mix(out[i], m, .55) * .85; out[3] = Math.max(out[3], .045); } });   // боковая грань — в тени, но с отсветом тёплого пола: синей она быть не должна
    archWall(front, { a, ys, h, rm: RM, xo: NAVE, y1: SIDE.top, top: (x) => SIDE.top + archH(x, NAVE, SIDE.rise), rows: [FLOOR, 1.6, 3.4, ys], n: 14, to, uv: uvXY });
    shaft(front, 0, ys + h + RM - .1, SIDE.top + SIDE.rise - .15, .24);
    S.loft([[0, .02], [.34, .3], [.44, .62], [.3, .96], [.02, 1.12]].map(([r, y]) => [-1, -.6, 0, .6, 1].map((c) => front(r * c, ys + h + RM - .62 + y, .02 + r * Math.sqrt(1 - c * c) * 1.3))), { from: front(0, ys + h + RM, -9), ao: [.6, 1, 1, 1, .6] });   // замковый камень
    for (const sg of [-1, 1]) grid(S, span(NAVE, SIDE.out, 4).map((x) => x * sg), [FLOOR, 2, 4.5, 7.5, 10.2], (x, y) => front(x, y, 0), { mat: 0, to, uv: uvXY });
    // хор: аркады на колоннах, боковые нефы, торец с окном
    for (const sg of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const zc = (zb[i] + zb[i + 1]) / 2, map = (u, y, d) => [sg * (ARM.face - d), y, zc + u], ax = [0, 4, zc];
        sweep(S, map, footed(path(ARM.a, ARM.ys, ARM.h, 6)), PROF_A, { to: ax, ao: feet(PROF_A, 6) });
        archWall(map, { a: ARM.a, ys: ARM.ys, h: ARM.h, rm: RA, xo: ARM.bay / 2, y1: ARM.top, top: () => ARM.top, n: 6, M: 2, to: ax, uv: uvZY });
        if (i === 1 || i === 2) lancet((u, y, d) => [sg * (ARM.aisle - d), y, zc + u], 0, { hw: .6, y0: 2, ys: 5.2, h: 1.3 }, sg < 0 ? 1 : .3, false);
      }
      for (const i of [0, 4]) { // у стен аркада опирается на лопатку
        const z0 = zb[i], z1 = z0 + (i ? .5 : -.5), x0 = sg * ARM.face, x1 = sg * (ARM.face + .9);
        S.loft([[[x0, FLOOR, z0], [x0, FLOOR, z1], [x1, FLOOR, z1]], [[x0, ARM.ys, z0], [x0, ARM.ys, z1], [x1, ARM.ys, z1]]], { to: [0, 2, (zb[0] + zb[4]) / 2], mat: 0 });
      }
      for (let i = 1; i < 4; i++) { pier(sg * ARM.x, zb[i], false); shaft((u, y, d) => [sg * (ARM.face - d), y, zb[i] + u], 0, ARM.ys, ARM.top, .2); }
      grid(S, span(zb[0], zb[4], 8), [FLOOR, 2.5, 5, 8.4], (z, y) => [sg * ARM.aisle, y, z], { mat: 0, to: [0, 3, zb[2]], uv: uvZY });
      grid(S, [ARM.face + .9, ARM.aisle].map((x) => x * sg), [zb[0], zb[2], zb[4]], (x, z) => [x, Math.abs(x) > ARM.x + 2 ? 8.4 : 8.9, z], { mat: 0, to: [sg * 8, 0, zb[2]], uv: uvXZ });
      grid(S, span(ARM.face, ARM.aisle, 3).map((x) => x * sg), [FLOOR, 3, 6, 8.9], (x, y) => [x, y, -ARM.end], { mat: 0, to, uv: uvXY });
      // полотнища на шестах: висят поперёк хора, лицом к доске
      banner((u, y, d) => [sg * u, y, zb[1] + .95 + d], ARM.face - 1.05, 8.6, 1.45, 4.3, sg < 0 ? 0 : 1, sg + 2);
      torch(sg * (ARM.x - .78), zb[2], -sg, 0, .02);
    }
    const end = (u, y, d) => [u, y, -ARM.end + d];
    archWall(end, { ...WIN, rm: 0, xo: ARM.face, y1: ARM.top, top: (x) => ARM.top + archH(x, ARM.face, ARM.rise), rows: [FLOOR, WIN.y0, 3.6, WIN.ys], n: 10, to, uv: uvXY });
    grid(S, span(-WIN.a, WIN.a, 4), [FLOOR, WIN.y0], (x, y) => end(x, y, 0), { mat: 0, to, uv: uvXY });
    grand(end, 1);
    // свод хора
    const yv = (x) => ARM.top + archH(x, ARM.face, ARM.rise);
    web(span(-ARM.face, ARM.face, 10), span(zb[0], zb[4], 8), yv, [0, 0, zb[2]]);
    for (let i = 0; i < 5; i++) rib([-ARM.face, zb[i] - (i === 4 ? -.12 : i ? 0 : .12)], [ARM.face, zb[i] - (i === 4 ? -.12 : i ? 0 : .12)], yv, .2, .22);
    for (let i = 0; i < 4; i++) { rib([-ARM.face, zb[i]], [ARM.face, zb[i + 1]], yv, .13, .16, 8); rib([ARM.face, zb[i]], [-ARM.face, zb[i + 1]], yv, .13, .16, 8); boss(0, yv(0) - .1, (zb[i] + zb[i + 1]) / 2, .42); }
  };
  put(new T.Matrix4(), 0, arm);
  put(new T.Matrix4().makeRotationY(Math.PI), 1, arm);

  // ================= боковая стена средокрестия (западная; восточная — её отражение) =================
  const side = (moon) => {
    for (const z of [-CROSS, 0, CROSS]) pier(-NAVE, z, true);
    for (const zc of [-CROSS / 2, CROSS / 2]) {
      const map = (u, y, d) => [-SIDE.face + d, y, zc + u], to = [30, 4, zc];
      sweep(S, map, footed(path(SIDE.a, ARCH.ys, SIDE.h, 9)), PROF_S, { to, ao: feet(PROF_S, 9) });
      archWall(map, { a: SIDE.a, ys: ARCH.ys, h: SIDE.h, rm: RS, xo: CROSS / 2, y1: SIDE.top, top: (u) => SIDE.top + archH(u, CROSS / 2, SIDE.rise), n: 9, to, uv: uvZY });
      lancet(map, 0, { hw: 1, y0: 10.6, ys: 13.4, h: 1.9 }, moon, true);                                                  // верхний свет
      lancet((u, y, d) => [-SIDE.out + d, y, zc + u], 0, { hw: 1.1, y0: 2.2, ys: 6.2, h: 1.9 }, moon, true);              // окно бокового нефа
    }
    for (const z of [-CROSS, 0, CROSS]) shaft((u, y, d) => [-SIDE.face + d, y, z + u], 0, ARCH.ys, SIDE.top, .3);
    grid(S, span(-CROSS, CROSS, 8), [FLOOR, 2.5, 5, 7.5, 10.2], (z, y) => [-SIDE.out, y, z], { mat: 0, to: [0, 3, 0], uv: uvZY });
    grid(S, [-SIDE.out, -SIDE.face - 1.1], [-CROSS, 0, CROSS], (x, z) => [x, 10.2, z], { mat: 0, to: [-10, 0, 0], uv: uvXZ });
    banner((u, y, d) => [-SIDE.face + .34 + d, y, u], 0, 11.6, 1.5, 4.6, 1, 1);
    torch(-NAVE + .98, 0, 1, 0, .10);
    for (const s of [-1, 1]) torch(-NAVE + .72, s * (CROSS - .72), .707, -s * .707, -.088);
  };
  put(new T.Matrix4(), 2, () => side(1));
  put(new T.Matrix4().makeScale(-1, 1, 1), 3, () => side(.32));

  // ================= свод средокрестия: два пролёта =================
  put(new T.Matrix4(), 4, () => {
    for (const zc of [-CROSS / 2, CROSS / 2]) {
      const yv = (x, z) => SIDE.top + Math.max(archH(x, NAVE, SIDE.rise), archH(z - zc, CROSS / 2, SIDE.rise));
      web(span(-NAVE, NAVE, 12), span(zc - CROSS / 2, zc + CROSS / 2, 8), yv, [0, 0, zc]);
      for (const s of [-1, 1]) { rib([-NAVE, zc - s * CROSS / 2], [NAVE, zc + s * CROSS / 2], yv, .16, .2, 12); rib([s * (NAVE - .1), zc - CROSS / 2], [s * (NAVE - .1), zc + CROSS / 2], yv, .18, .2, 8); }
      boss(0, SIDE.top + SIDE.rise - .1, zc, .55);
    }
    const yt = (x) => SIDE.top + archH(x, NAVE, SIDE.rise);
    for (const z of [-CROSS + .14, 0, CROSS - .14]) rib([-NAVE, z], [NAVE, z], yt, .24, .26, 14);
  });

  // ================= свет: считается один раз =================
  // луна сквозь окна: плоскость окна, очертание, куда светит; gate — проём, через который свет идёт дальше
  const lanc = (u, y, hw, y0, ys, h, s) => sm(Math.min(hw - Math.abs(u), y - y0, ys + archH(u, hw, h) - y), -s, s);
  const grandMask = (u, y, s) => Math.max(lanc(u + 2, y, .85, 1.9, 4.4, 1.2, s), lanc(u, y, .85, 1.9, 5, 1.2, s), lanc(u - 2, y, .85, 1.9, 4.4, 1.2, s), sm(1.15 - Math.hypot(u, y - 7.55), -s, s));
  const zw = [(zb[1] + zb[2]) / 2, (zb[2] + zb[3]) / 2], DW = [.78, -.626, 0], DN = [-.52, .854];   // луна из боковых окон и из торцового: пятна от торцового тянутся по полу хора к доске
  const moons = [
    { ax: 2, at: -ARM.end, D: [0, DN[0], DN[1]], I: 2.6, mask: grandMask },
    { ax: 2, at: ARM.end, D: [0, DN[0], -DN[1]], I: 2.6, mask: grandMask },
    { ax: 0, at: -ARM.aisle, D: DW, I: 1.8, mask: (u, y, s) => Math.max(...[zw[1], -zw[1]].map((z) => lanc(u - z, y, .58, 2.05, 5.2, 1.25, s))), gate: { at: -ARM.face - .45, f: (u, y) => Math.max(...[zw[1], -zw[1]].map((z) => lanc(u - z, y, ARM.a, -1, ARM.ys, ARM.h, .25))) } },   // только дальние окна: у доски пол ровный
  ];
  const glows = [[0, 6, -ARM.end - 1.1, 1.5, 7], [0, 6, ARM.end + 1.1, 1.5, 7]];
  for (const z of [-CROSS / 2, CROSS / 2]) glows.push([-SIDE.out - .9, 5.2, z, .9, 4.5], [SIDE.out + .9, 5.2, z, .25, 4.5], [-SIDE.face - .9, 12.6, z, .9, 5.5], [SIDE.face + .9, 12.6, z, .25, 5.5]);
  for (const z of [zw[0], zw[1], -zw[0], -zw[1]]) glows.push([-ARM.aisle - .8, 3.8, z, .6, 3.5], [ARM.aisle + .8, 3.8, z, .15, 3.5]);
  const AMB = [.0200, .0280, .0480], MOON = .95, GLOW = .34, FIRE = 4.2; // общая сила рассеянного света, луны, свечения окон и огня
  const shade = (x, y, z, nx, ny, nz, out) => {
    const ax = Math.abs(x), az = Math.abs(z);
    let k = az > CROSS + .3 ? mix(.8, .5, sm(az, 8, 26)) * (ax > ARM.face + .5 ? .55 : 1) : ax > NAVE + .2 ? .5 : 1;
    k *= mix(1, .7, sm(y, 7, 18)) * (.68 + .32 * ny);
    let c = 0, w = 0;
    for (const m of moons) {
      const p = m.ax ? z : x, D = m.D, t = (p - m.at) / D[m.ax]; if (t <= .05) continue;
      const lam = -(nx * D[0] + ny * D[1] + nz * D[2]); if (lam <= 0) continue;
      const o = m.ax ? 0 : 2, q = m.ax ? x : z; let v = m.mask(q - D[o] * t, y - D[1] * t, .12 + .035 * t); if (v <= 0) continue;
      if (m.gate) { const tg = (p - m.gate.at) / D[m.ax]; if (tg > 0) v *= m.gate.f(q - D[o] * tg, y - D[1] * tg); }
      c += v * lam * m.I * MOON;
    }
    for (const g of glows) { const dx = g[0] - x, dy = g[1] - y, dz = g[2] - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1; const f = 1 + d2 / (g[4] * g[4]); c += GLOW * g[3] * Math.max(0, ((nx * dx + ny * dy + nz * dz) / d + .3) / 1.3) / (f * f); }
    for (const f of torches) { const dx = f.p.x - x, dy = f.p.y + .3 - y, dz = f.p.z - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1; if (d < 9) w += FIRE * Math.max(0, ((nx * dx + ny * dy + nz * dz) / d + .35) / 1.35) / (1 + d2 * .75) ** 1.6; }   // тепло только рядом с огнём: камень сам холодный
    out[0] = AMB[0] * k + COOL[0] * c; out[1] = AMB[1] * k + COOL[1] * c; out[2] = AMB[2] * k + COOL[2] * c; out[3] = w / (1 + w * .85);
    if (ny > .5 && y > 2.2 && (y < 4.25 || y > 5.4)) { for (let i = 0; i < 4; i++) out[i] *= .58; }   // верх полок и подоконников: в раскрытом зале он светился бы плоским пятном
    else if (ny > .08 && y > 4.25 && y < 5.4) { const l = (out[0] + out[1] + out[2]) / 3 * .62, q = sm(ny, .08, .5); [l * 1.12, l, l * .92, out[3] * .30 + .03].forEach((v, i) => { out[i] = mix(out[i], v, q); }); }   // верх капителей: снизу его не видно, а в раскрытом зале он на виду. Луна до него не достаёт — камень в тени, чуть тёплый от огня внизу, а не синяя плита
  };

  const gaze = new V3(0, 9, 9), open = { value: [0, 1, 9, 0] }, eye = { value: [0, 1, 1, 0] }, deep = { value: BEND.tall.slice() };
  const fade = { value: Array(10).fill(1) }, flick = { value: 1 }, calm = { value: 1 }, dusk = { value: 1 }, glow = { value: 1 }, lit_ = { value: new V3(0, 0, 9) }, warmC = { value: new T.Color(1, .46, .16) }, coolC = { value: new T.Color(1, 1, 1) }; // coolC — цвет луны в зале, меняет его tone
  const hallMat = (map, defs, more) => new T.ShaderMaterial({ vertexShader: HALL_V, fragmentShader: HALL_F, defines: defs, fog: true, transparent: true,
    uniforms: { map: { value: map }, tGrain: shared.grain, uFade: fade, uFlick: flick, uDusk: dusk, uLit: lit_, uWarm: warmC, uCool: coolC, uOpen: open, uEye: eye, uDeep: deep, fogColor: { value: new T.Color() }, fogDensity: { value: 0 }, fogNear: { value: 0 }, fogFar: { value: 0 } }, ...more });
  const stoneMesh = new T.Mesh(S.build(shade), hallMat(tex.floor, {})); stoneMesh.renderOrder = -3; stoneMesh.frustumCulled = false; scene.add(stoneMesh);
  const paintMesh = new T.Mesh(Pt.build(shade), hallMat(tex.wall, { PAINT: 1 })); paintMesh.renderOrder = -2; paintMesh.frustumCulled = false; scene.add(paintMesh);

  // ---- пол: свет лежит в маленькой карте — пятна окон, огонь факелов, тень у стен и колонн
  const LN = 384, LS = 72, lm = new Uint8Array(LN * LN * 4), o4 = [0, 0, 0, 0];
  for (let j = 0; j < LN; j++) for (let i = 0; i < LN; i++) {
    const x = (i + .5) / LN * LS - LS / 2, z = (j + .5) / LN * LS - LS / 2, ax = Math.abs(x), az = Math.abs(z);
    let k = sm(az <= CROSS + WALL / 2 ? SIDE.out - ax : Math.min(ARM.end - az, ARM.aisle - ax), -.25, .7);     // у наружных стен темнее, за ними — темнота
    if (k > 0) {
      shade(x, FLOOR, z, 0, 1, 0, o4);
      { const c = .55 * pool(x, z) * sm(x, -SIDE.out + 2, -SIDE.out + 5); for (let i = 0; i < 3; i++) o4[i] += COOL[i] * c; }   // те же лунные пятна, что на доске и помосте
      { const u = ax - 4.7, v = az - 6.9; o4[3] += .30 * Math.exp(-u * u * .34 - v * v * .34); }   // отсвет ближних факелов перед ступенями: на iPhone стоя это низ экрана
      { const d = Math.max(ARCH.a - PL - ax, CROSS - PL - az, (ARCH.a + .5 + CROSS - PL - ax - az) * .707, az - CROSS - WALL - .1, ax - ARCH.a - RM); k *= mix(.12, 1, sm(d, -.05, .75)); }   // тень у цоколя арки
      for (const p of piers) k *= mix(.42, 1, sm(Math.hypot(x - p[0], z - p[1]) - p[2], -.15, .9));
      k *= mix(.5, 1, sm(Math.max(ax, az) - 5.7, 0, 1.6));   // у самого помоста пол темнее: не спорит с доской
      if (ax > ARCH.a + .9) k *= mix(.45, 1, sm(Math.abs(az - CROSS - WALL / 2) - WALL / 2, -.1, .8));
    } else o4[0] = o4[1] = o4[2] = o4[3] = 0;
    const q = (j * LN + i) * 4; for (let c = 0; c < 4; c++) lm[q + c] = Math.min(255, Math.sqrt(o4[c] * k / 4) * 255 + .5);
  }
  const lt = new T.DataTexture(lm, LN, LN); lt.magFilter = lt.minFilter = T.LinearFilter; lt.needsUpdate = true;
  const fl = new T.Mesh(floorGrid(15, 30), new T.ShaderMaterial({ vertexShader: FLOOR_V, fragmentShader: FLOOR_F, fog: true,
    uniforms: { map: { value: tex.floor }, tGrain: shared.grain, tLight: { value: lt }, uFrom: { value: gaze }, uFlick: flick, uDusk: dusk, uLit: lit_, uWarm: warmC, uCool: coolC, uOpen: open, uEye: eye, uDeep: deep, fogColor: { value: new T.Color() }, fogDensity: { value: 0 }, fogNear: { value: 0 }, fogFar: { value: 0 } } }));
  fl.frustumCulled = false; fl.renderOrder = 3; scene.add(fl);   // сначала фигуры, потом доска, помост, пол: закрытое ими не считается зря (без этого кадр дольше на четверть)

  // ---- помост доски
  const st = [], strip = (l) => l.map((g) => worldUV(g));
  const step = (hw, y0, y1) => { const g = new T.BoxGeometry(hw * 2, y1 - y0, hw * 2); g.translate(0, (y0 + y1) / 2, 0); st.push(g); };
  step(5.7, FLOOR - .02, FLOOR + .14); step(5.2, FLOOR + .1, FLOOR + .28);
  const dais = new T.Mesh(T.mergeGeometries(strip(st)), new T.MeshStandardMaterial({ map: tex.floor, color: new T.Color(0x77736c).multiplyScalar(.22), roughness: .85, envMapIntensity: .5 })); dais.receiveShadow = true;
  // Две ступени видны и прямо сверху: у каждой светлая стёртая кромка со щербинами, под верхней на нижнюю ложится тень. Свет факелов заходит с пола на камень без границы: он из той же карты
  dais.material.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uFlick: flick, uDusk: dusk, uLit: lit_, uWarm: warmC, tLight: { value: lt } }); s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec2 vQ; uniform float uFlick, uDusk; uniform vec3 uWarm, uLit; uniform sampler2D tLight;\n${POOL}`)
    .replace('#include <map_fragment>', `float det = texture2D(map, vMapUv * 4.9).g; diffuseColor.rgb *= texture2D(map, vMapUv * .81).b * (.55 + .9 * det) * 2.;`)
    .replace('#include <aomap_fragment>', `vec2 a = abs(vQ); float m = max(a.x, a.y), low = step(5.201, m), up = smoothstep(.4, .7, dot(normal, viewMatrix[1].xyz)), e = mix(5.2, 5.7, low) - m, shade = mix(.22, 1., smoothstep(4.5, 5., m)), lit = shade * mix(.42, 1.7, pool(vQ));
      // ступень сложена из брусьев: каждый чуть своего тона и чуть глубже или ближе соседа, между ними швы — край не бывает линейкой
      vec2 q = a.x > a.y ? vec2(vQ.y, vQ.x) : vQ; float run = q.x / mix(1.72, 2.05, low) + .37 * low + 3.7 * step(0., q.y) + 9.4 * step(a.y, a.x), bar = fract(sin(floor(run) * 12.9898) * 43758.5453), seam = min(fract(run), 1. - fract(run)) * 1.8; e -= .075 * bar * bar + .05 * (1. - smoothstep(0., .07, seam)) + (det - .5) * .05;
      float hole = up * (1. - smoothstep(-.008, .008, e)), lip = up * (1. - hole) * (1. - smoothstep(.03, .08, e + (det - .5) * .10)), crease = up * smoothstep(.05, .10, e) * (1. - smoothstep(.10, .26, e)), under = mix(1., mix(.20, 1., smoothstep(-.02, .30, m - 5.2)), low * up);
      under *= (1. - .80 * hole) * (.86 + .26 * bar) * mix(1., mix(.45, 1., smoothstep(.0, .035, seam)), up * smoothstep(4.62, 4.9, m)); lit *= under * (1. + 4.2 * lip - .30 * crease) * mix(.62, 1., up); vec4 L = texture2D(tLight, vQ / 72. + .5);
      reflectedLight.directDiffuse *= lit; reflectedLight.indirectDiffuse *= lit; reflectedLight.indirectDiffuse += diffuseColor.rgb * uWarm * (L.a * L.a * WARM * smoothstep(4.4, 5.6, m) * under * (1. + 2.6 * lip) * uFlick * uDusk * clamp(uLit.z - dot(vQ, uLit.xy), 0., 1.));`.replace('WARM', '74.'));
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xz;'); }; // плиты и мелкая деталь — в каналах листа камня
  dais.renderOrder = 2; scene.add(dais);
  const board = new T.Mesh(new T.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: tex.board, normalMap: tex.boardN, roughness: .6, metalness: .02, envMapIntensity: .42 }));
  // лунные пятна из окон лежат на плитах, у краёв доски темнее; в стёртых местах камень глаже
  const lunar = (m, rough, sheen = '') => { m.onBeforeCompile = (s) => { s.uniforms.uPool = shared.pool; Object.assign(s.uniforms, { uFrom: { value: gaze }, uFire: glow, uFine: shared.fine, tGrain: shared.grain }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; uniform float uPool, uFire, uFine; uniform vec3 uFrom; uniform sampler2D tGrain;\n${POOL}`).replace('#include <roughnessmap_fragment>', rough)
      .replace('#include <aomap_fragment>', `float lit = mix(1., mix(.84, 1.05, pool(vQ)), uPool); reflectedLight.directDiffuse *= lit; reflectedLight.directSpecular *= lit; reflectedLight.indirectDiffuse *= mix(.8, 1., lit);` + sheen); }; m.customProgramCacheKey = () => 'lunar' + rough.length; };
  // плиты местами отполированы подошвами: там размыто отражаются окно в торце и два факела по бокам. uFrom — глаз зрителя
  lunar(board.material, 'float worn = smoothstep(.47, .56, texture2D(tGrain, vQ * .061 + .37).r * .5 + texture2D(tGrain, vQ * .17).g * .5), roughnessFactor = roughness - .14 * worn, pale = smoothstep(.02, .07, diffuseColor.g); diffuseColor.rgb *= mix(.70, 1.03, pale);', `
    reflectedLight.directSpecular *= (1. - .65 * smoothstep(.1, .75, uFrom.x / length(uFrom))) * mix(.84, 1., pale); reflectedLight.indirectSpecular *= mix(.84, 1., pale);   // чёрные плиты чуть глуше белых: на них видны чёрные фигуры. Смотрим с востока, навстречу луне, — чёрные плиты не должны блестеть, как белые
    if (uFine > 0.) { vec3 R = vec3(vQ.x, 0., vQ.y) - uFrom; float len = length(R), side = sign(R.z), t = (side * 27. - vQ.y) / R.z, x = abs(vQ.x + R.x * t), y = -R.y * t;
      float win = smoothstep(1., -1., x - 2.9) * smoothstep(-1., 1., y - 1.9) * smoothstep(1., -1., y - 9. + x * x * .42) * (1. - .5 * smoothstep(.5, .1, abs(x - 1.))) * step(0., t);
      vec3 r = vec3(R.x, -R.y, R.z) / len, q = cross(vec3(sign(vQ.x) * 7.4, 2.9, side * 5.6) - vec3(vQ.x, 0., vQ.y), r); float fire = exp(-dot(q, q) * 1.1), g = 1. + R.y / len;
      totalEmissiveRadiance += (vec3(.06, .085, .135) * win + vec3(.21, .11, .045) * (fire * uFire)) * (min(g * g, .5) * (.35 + .65 * worn) * smoothstep(.86, .99, texture2D(normalMap, vNormalMapUv).b) * SHEEN); }`.replace('SHEEN', '.5'));
  board.receiveShadow = true; board.renderOrder = 1; scene.add(board);

  // рамка с золотыми буквами: рисуется целым квадратом, а в видеопамять идут только четыре её планки, одна под другой
  const N = 1024, u = N / (2 * EDGE), fc = document.createElement('canvas'), sides = {}; fc.width = fc.height = N;
  const face = (nums, turn) => { const x = fc.getContext('2d'), rnd = (() => { let s = 5; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    x.fillStyle = '#1a2234'; x.fillRect(0, 0, N, N);
    for (let i = 0; i < 9000; i++) { x.fillStyle = rnd() < .5 ? 'rgba(120,145,190,.10)' : 'rgba(0,0,10,.16)'; const r = rnd() * 7; x.fillRect(rnd() * N, rnd() * N, r, r * rnd()); }
    const box = (o, w, c) => { x.strokeStyle = c; x.lineWidth = w; x.strokeRect(o * u, o * u, N - 2 * o * u, N - 2 * o * u); };
    box(.02, 8, '#0a0f1c'); box(.07, 4, '#b98a45'); if (nums === 2) box(.485, 3, '#b98a45'); else { box(.445, 4, '#b98a45'); box(.49, 5, '#05080f'); } // на телефоне кромка у самого поля уже: каждая точка нужна цифрам
    x.fillStyle = '#d3a55a'; x.font = `600 ${Math.round(u * .36)}px Georgia, "Times New Roman", serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const p = (EDGE - 4 + .5 + i) * u, e = .295 * u; // ближе к полю: на телефоне внешний край каймы уходит за экран, а буквы видны
      const put = (t, a, b, r, w = 1) => { x.save(); x.translate(a, b); x.rotate(r); x.fillText(t, 0, 2, w * u); x.restore(); }; // w — шире не бывает: шрифты на устройствах разные
      for (const q of [e, N - e]) { put('abcdefgh'[i], p, q, turn); if (nums === 1) put(String(8 - i), q, p, turn); } // и ближние, и дальние — лицом к игроку: перевёрнутая b читается как q
      if (nums === 2) { const q = (EDGE - NUMS + .0775) * u; put(String(8 - i), turn ? N - q : q, p, turn, .155); }
    } };
  const R = EDGE, fg = [], Z0 = 3.97, SH = Math.ceil((R + .01 - Z0) * u);
  const lay4 = () => { const sc = document.createElement('canvas'); sc.width = N; sc.height = 4 * SH; const x = sc.getContext('2d');
    for (let i = 0; i < 4; i++) { x.save(); x.beginPath(); x.rect(0, i * SH, N, SH); x.clip(); x.translate(N / 2, i * SH - Z0 * u); x.rotate(i * Math.PI / 2); x.drawImage(fc, -N / 2, -N / 2); x.restore(); } const ft = new T.CanvasTexture(sc); ft.colorSpace = T.SRGBColorSpace; ft.anisotropy = 4; return ft; };
  const digits = (kind, white) => { const k = kind + (white ? 'w' : 'b'); if (!sides[k]) { face(kind, white ? 0 : Math.PI); sides[k] = lay4(); } return sides[k]; }, numbers = (kind, white) => { fm.material.map = digits(kind, white); }; // цифры на кайме: 1 — с двух сторон, 2 — стоящий телефон: только слева от игрока и вплотную к полю, 0 — их там нет (узкий экран, coords в js/stage.js). Кайма рисуется один раз на каждую сторону, потом только меняется
  for (let i = 0; i < 4; i++) { // четыре планки, скошенные углы
    const g = new T.BufferGeometry(), y = .015, o = R, n = 4;
    g.setAttribute('position', new T.Float32BufferAttribute([-o, y, o, o, y, o, n, y, n, -n, y, n, -o, y, o, -o, FLOOR + .26, o + .06, o, FLOOR + .26, o + .06, o, y, o, -n, y, n, n, y, n, n, -.02, n, -n, -.02, n], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
    const p = g.attributes.position, uv = []; for (let k = 0; k < p.count; k++) uv.push(p.getX(k) / (2 * R) + .5, 1 - (i * SH + Math.min(SH - 1, Math.max(1, (p.getZ(k) - Z0) * u))) / (4 * SH));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.rotateY(i * Math.PI / 2); g.computeVertexNormals(); fg.push(g);
  }
  const fm = new T.Mesh(T.mergeGeometries(fg), new T.MeshStandardMaterial({ roughness: .5, metalness: .25, envMapIntensity: .9 })); lunar(fm.material, 'float roughnessFactor = .74;'); fm.receiveShadow = true; scene.add(fm); numbers(1, true);

  // ---- факелы: огонь
  const flames = torches.map((t, i) => {
    const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ ...FLAME, uniforms: { uT: { value: i * 3.1 }, uSeed: { value: i * 7.7 }, uSize: { value: 1.4 }, uDim: calm, uOpen: open, uEye: eye, uDeep: deep }, transparent: true, depthWrite: false, premultipliedAlpha: true }));
    m.position.copy(t.p); m.frustumCulled = false; m.userData = { grp: t.grp, on: true }; scene.add(m); return m;
  });
  const fires = [[-7.5, 3.9, -5.4], [7.5, 3.9, -5.4]].map(([x, y, z]) => { const l = new T.PointLight(0xffb468, POWER, 34, 1.8); l.position.set(x, y, z); scene.add(l); return l; });
  let t = 0, share = 1, flare = 0, mood = 0;
  upd.push((dt) => {
    t += dt;
    flames.forEach((m) => { m.material.uniforms.uT.value += dt; });
    fires.forEach((l, i) => { l.intensity = POWER * share * (1 + .9 * (flare + mood)) * (.9 + .10 * Math.sin(t * 7.3 + i * 2) + .06 * Math.sin(t * 17.1 + i * 5)); });
    flick.value = (.93 + .07 * Math.sin(t * 7.3) + .04 * Math.sin(t * 17.1 + 1)) * (1 + 1.1 * (flare + mood)); glow.value = flick.value * share;
  });
  // Начало партии: огонь зажигается от дальней стены к зрителю. to — до какого места уже горит: клетки от середины доски в сторону зрителя (он стоит с угла az); null — горят все, как обычно
  // Свет факелов лежит в вершинах зала и в карте пола одним слоем, поэтому волна идёт по месту: камень теплеет там, где огонь уже есть
  const SPAN = .32, kindle = (to, az = 0) => {
    const x = Math.sin(az), z = Math.cos(az), day = to === null; lit_.value.set(...day ? [0, 0, 9] : [x * SPAN, z * SPAN, to * SPAN]); share = day ? 1 : sm(to, -6, 10);
    for (const m of flames) { const d = day ? 99 : to - (m.position.x * x + m.position.z * z), g = d <= 0 ? 0 : d < 4 ? 1.5 * sm(d, 0, 4) : mix(1.5, 1, sm(d, 4, 14)); m.material.uniforms.uSize.value = 1.4 * g; } // вспыхнул выше обычного и осел
  };
  const blaze = (k) => { flare = k; for (const m of flames) m.material.uniforms.uSize.value = 1.4 * (1 + .45 * (k + mood)); }; // все факелы разом ярче: 0 — как обычно, 1 — ярче всего. Зовут начало партии и её финал

  // ---- лучи из окон и ореолы: одно прибавляющее свет полотно
  put(new T.Matrix4(), 0, () => {
    const lay = (g, a, b, D, I) => { Gl.grp = g; const ta = (a[1] - FLOOR) / -D[1], tb = (b[1] - FLOOR) / -D[1]; beam([a, b, [b[0] + D[0] * tb, FLOOR, b[2] + D[2] * tb], [a[0] + D[0] * ta, FLOOR, a[2] + D[2] * ta]], I); };
    for (const s of [-1, 1]) {
      const g = s < 0 ? 0 : 1, D = [0, DN[0], -s * DN[1]], z = s * (ARM.end - .5);
      for (const c of [-2, 0, 2]) lay(g, [c - .85, c ? 5.4 : 6, z], [c + .85, c ? 5.4 : 6, z], D, .05);
      lay(g, [-1.1, 8.4, z], [1.1, 8.4, z], D, .055); for (const c of [-2, 0, 2]) lay(g, [c, c ? 6 : 8.6, z], [c, 2, z], D, .042);
      for (const q of [zw[0] + .35, zw[0] - .35, zw[1] + .35, zw[1] - .35]) lay(g, [-ARM.aisle + .2, 6.3, -s * q], [-ARM.aisle + .2, 2.1, -s * q], DW, .045);
    }
  });
  // луч луны у доски: сквозь западную аркаду на помост и край доски. На сами фигуры не ложится: луч, прибавленный поверх, их белит
  put(new T.Matrix4(), 9, () => {
    const [kx, ky, kz] = KEY, from = (x, y, z) => [x + kx * y / ky, y + FLOOR + .3, z + kz * y / ky], ray = (x, z, dx, dz, h, I) => beam([from(x - dx, h, z - dz), from(x + dx, h, z + dz), from(x + dx, 0, z + dz), from(x - dx, 0, z - dz)], I);
    for (const s of [-1, 1]) for (const [x, z, I] of [[-4.75, 1.6, .16], [-5.2, 3.1, .13]]) { ray(x, z * s, 0, .75, 8, I); ray(x, z * s, .5, 0, 8, I * .9); }
  });
  const gd = new Uint8Array(128 * 64 * 4);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 128; i++) {
    const u = (i % 64) / 63, v = j / 63, a = i < 64 ? Math.sin(u * Math.PI) ** 1.5 * (1 - v) ** 1.2 * sm(v, 0, .42) * 1.4 : Math.max(0, 1 - Math.hypot(u - .5, v - .5) * 2) ** 2;
    gd.set([255 * a, 255 * a, 255 * a, 255], (j * 128 + i) * 4);
  }
  const gt = new T.DataTexture(gd, 128, 64); gt.magFilter = gt.minFilter = T.LinearFilter; gt.needsUpdate = true;
  const shm = new T.Mesh(Gl.build(shade), hallMat(gt, { ADD: 1 }, { fog: false, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending })); shm.renderOrder = -1; shm.frustumCulled = false; scene.add(shm);

  // ---- пыль: медленно плывёт в лучах над доской и перед торцовыми окнами. Одни точки, один вызов отрисовки
  const LUNA = new V3(...KEY).normalize(), DN_ = 260, dp = new Float32Array(DN_ * 3), dr = new Float32Array(DN_ * 4), R1 = (() => { let s = 77; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = 0; i < DN_; i++) {
    const over = i < 150, s = i % 2 ? 1 : -1;
    if (over) { const l = .3 + 7 * R1() ** 1.2, x = -6 + 2 * R1(), z = s * (.6 + 3.4 * R1()); dp.set([x + LUNA.x * l, LUNA.y * l, z + LUNA.z * l], i * 3); }
    else { const t = R1(); dp.set([(R1() - .5) * 7, 6.5 - 6.4 * t + 1.5 * R1(), s * (ARM.end - 1 - 11 * t)], i * 3); }
    dr.set([R1() * 6.283, .5 + R1(), .35 + .65 * R1() ** 2, over ? 9 : s < 0 ? 0 : 1], i * 4);
  }
  const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(dp, 3)); dg.setAttribute('aRnd', new T.BufferAttribute(dr, 4));
  const dust = new T.Points(dg, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uT: { value: 0 }, uPx: { value: 1 }, uFade: fade, uOpen: open, uEye: eye, uDeep: deep },
    vertexShader: `attribute vec4 aRnd; uniform float uT, uPx, uFade[10]; varying float vI; ${OPEN}
      void main(){ vec3 p = position + vec3(sin(uT * .11 * aRnd.y + aRnd.x), .7 * sin(uT * .07 * aRnd.y + aRnd.x * 2.), cos(uT * .09 * aRnd.y + aRnd.x * 3.)) * .55; vec2 k; vec4 v = hallView(p, k);
        vI = aRnd.z * uFade[int(aRnd.w + .5)] * (.65 + .35 * sin(uT * .8 * aRnd.y + aRnd.x * 5.)); gl_Position = projectionMatrix * v; gl_PointSize = clamp(.034 * (.6 + aRnd.z) * projectionMatrix[1][1] * uPx / gl_Position.w, 1.6, uPx * .022); }`,
    fragmentShader: `varying float vI; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.62, .74, 1.) * (vI * 1.2 * max(0., 1. - r * r)), 1.); }` }));
  dust.frustumCulled = false; dust.renderOrder = 3; dust.onBeforeRender = (r) => { dust.material.uniforms.uPx.value = r.domElement.height / 2; }; scene.add(dust);
  upd.push((dt) => { dust.material.uniforms.uT.value += dt; });

  // ---- свет
  const sky = new T.HemisphereLight(0x86a9d6, 0x2a1c12, .40); scene.add(sky);
  const key = new T.DirectionalLight(0xdde8fa, 5.2);   // луна
  key.position.set(...KEY); key.target.position.set(0, 0, 0);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -6.6, right: 6.6, top: 6.2, bottom: -6.2, near: 2, far: 24 });
  key.shadow.bias = -.0006; key.shadow.normalBias = .045; key.shadow.radius = 2.5; key.shadow.intensity = .9;
  scene.add(key, key.target);
  const warm = new T.DirectionalLight(0xffbf82, .85); warm.position.set(8, 5, -5); scene.add(warm);
  // Заполняющий свет от зрителя: ключевой скользит по спинам ближнего ряда, и складки гасли до бурых полос
  const fill = new T.DirectionalLight(0xf4e4c8, .42); fill.position.set(-3, 7, 9); scene.add(fill);


  // Чем кончилась партия, видно по свету: 1 — победа, факелы разгорелись, и зал тёплый; −1 — поражение, огонь прибит, остаётся холодная луна; 0 — как всегда. Меняются только цвета и силы ламп: кадр не дороже.
  // Настроение держат зал и факелы. Над доской цвет почти прежний: в окне итога смотрят на последнюю позицию, и фигуры должны читаться на клетках не хуже, чем в игре
  const LAMPS = [[key.color, 0xe7e8ef, 0xd0dcfa], [warm.color, 0xffb878, 0xd6c6c0], [fill.color, 0xffe0b6, 0xe2e2e6], [sky.color, 0x9aa6c2, 0x7ea4dc], [warmC.value, [1.06, .50, .17], [.74, .46, .30]], [coolC.value, [1, .90, .76], [.66, .94, 1.42]]].map(([c, ...l]) => [c, c.clone(), ...l.map((x) => (Array.isArray(x) ? new T.Color(...x) : new T.Color(x)))]);
  const tone = (k) => { mood = k > 0 ? .32 * k : .62 * k; for (const [c, c0, hot, cold] of LAMPS) c.copy(c0).lerp(k > 0 ? hot : cold, Math.abs(k)); blaze(flare); };

  // «Стена» между глазом и доской гаснет целиком: север, юг, запад, восток; сверху зал не нужен вовсе
  // cam — камера игры: по ней зал раскрывается за доской (см. BEND); без неё зал обычный
  const hinge = new V3(), seen = new T.Matrix4(), look = (c, cam) => {
    gaze.copy(c); if (cam) cam.updateMatrixWorld();
    const up = cam ? cam.matrixWorld.elements[9] : c.y / (Math.hypot(c.x, c.y, c.z) || 1), top = 1 - sm(up, .93, .98), v = fade.value; open.value[3] = 0;
    if (cam) { // up — насколько смотрим сверху: по взгляду, а не по месту. Камера кино пролетает и прямо над доской, а смотрит вдаль
      const e = cam.matrixWorld.elements, ca = e[0], sa = -e[2], cp = Math.max(0, e[9]), sp = Math.sqrt(1 - cp * cp), at = BEND.at * (Math.abs(sa) + Math.abs(ca));
      hinge.set(-sa * at, FLOOR, -ca * at).applyMatrix4(cam.matrixWorldInverse);
      open.value = [sa, ca, at, sm(cp, .34, .70) * (1 - sm(cp, .93, .985))]; eye.value = [cp, sp, -hinge.z, hinge.y]; const P = cam.projectionMatrix.elements, asp = P[5] / P[0], q = sm(asp, .48, .55) * (1 - sm(asp, .9, 1.2)); deep.value = BEND.tall.map((x, i) => x + (BEND.short[i] - x) * q);
      const far = at - BEND.tall[1]; gaze.lerp(hinge.set(-sa * far, FLOOR + BEND.tall[2], -ca * far), open.value[3]);   // блеск плит на любом экране один
    }
    [-c.z, c.z, -c.x, c.x].forEach((d, i) => { const k = 1 - sm(d, 3.2, 5.6); v[i] = k * top; v[i + 5] = k; }); v[4] = top * (1 - open.value[3]); v[9] = (cam ? .55 : .15) * (1 - sm(-c.x / (Math.hypot(c.x, c.y, c.z) || 1), .05, .4));   // лучи над доской: в игре вполсилы, чтобы не спорить с фигурами; в просмотре — едва, иначе они белят камень; смотрим с запада, сквозь них, — гаснут
    const view = cam && open.value[3] < .001 ? seen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements : null; for (const m of [stoneMesh, paintMesh, shm]) trim(m.geometry, v, view);
    paintMesh.visible = top > .003; if (open.value[3] < .001) fl.geometry.setDrawRange(0, 6); else fl.geometry.setDrawRange(6, Infinity);
    for (const m of flames) { const on = v[m.userData.grp] > .5; if (on !== m.userData.on) { m.userData.on = on; m.visible = on; } }
  };
  // k — насколько камера ушла в кино: 0 — партия, 1 — показ
  const dim = (k) => { dusk.value = 1 - .42 * k; calm.value = 1 - .25 * k; };
  // есть ли в кадре живой огонь
  const spot = new T.Vector3(), lit = (cam) => flames.some((m) => m.visible && (spot.copy(m.position).project(cam), Math.abs(spot.x) < 1.05 && Math.abs(spot.y) < 1.1 && spot.z < 1));
  return { look, dusk: dim, lit, kindle, blaze, tone, flames, warm, fill, update: (dt) => upd.forEach((f) => f(dt)), key, shafts: shm, dust, board, numbers, digits, stoneMat: dais.material };
}

// Маленький «зал» для отражений в камне: холодный верх, окна, тёплые огни
export function makeEnv(renderer) {
  const s = new T.Scene(), add = (g, c, k, x, y, z) => { const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  const dome = new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec3 p; void main(){ vec3 c = mix(vec3(.020,.024,.036), vec3(.075,.115,.20), smoothstep(-.35, .9, p.y)); c += vec3(.30,.12,.03) * pow(max(dot(p, normalize(vec3(.85,.12,-.5))), 0.), 6.); gl_FragColor = vec4(c, 1.); }' }));
  s.add(dome);
  const w = new T.PlaneGeometry(2.2, 8);
  add(w, 0x9cc0ff, 5, -14, 7, 5); add(w, 0x9cc0ff, 4, -14, 7, -4); add(w, 0x9cc0ff, 4.5, -8, 9, 12); add(w, 0x7fa6f0, 2.5, 3, 7, -15);
  const f = new T.SphereGeometry(1.1, 10, 8);
  add(f, 0xff8a3a, 14, 12, 3, -7); add(f, 0xff8a3a, 9, 13, 3, 5); add(f, 0xff7a2a, 7, -12, 2, -9);
  const pm = new T.PMREMGenerator(renderer), rt = pm.fromScene(s, .025); pm.dispose();
  return rt.texture;
}
