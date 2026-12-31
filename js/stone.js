// Камень: загрузка статуй и материалы двух сторон.
import * as T from '../lib/three.js';

export const KINDS = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
export const LETTER = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Формат .bin описан в tools/models/build.py и tools/statues/common.py: длина заголовка, JSON, дальше куски — места, развёртка, номера вершин.
// look в заголовке — вид камня: нет — прежний (формулы), 2 — резной (статуи из tools/statues).
// shadow в заголовке (может не быть) — грубая сетка только для теней: места и номера вершин, без развёртки
// bend в заголовке (может не быть) — подвижные части: веса вершин по суставам (до восьми, от корня к концам), места и оси суставов, точки оружия tips.
// Имена суставов: a0, a1, a2 — рука с оружием (плечо, локоть, кисть); у фигуры, которая оживает, ещё rise, yaw, pitch — торс, hy, hp — голова, l0, l1 — другая рука;
// move — сустав не поворачивает, а сдвигает вдоль оси; tipw — какие суставы несут оружие; eyes — глаза; shed — точки, откуда сыплется пыль; w у обломка — его веса
// Тень на показах взятия дают только крупные обломки: от мелкой крошки её не видно, а треугольников она прибавляет столько же, сколько сама статуя
const CASTS = 13000;
function solid(parts) {
  let n = 0; for (const c of [...parts].sort((a, b) => b.vol - a.vol)) { const g = c.geo, k = (g.groups.length ? g.groups[0].count : g.index.count) / 3; c.cast = n + k <= CASTS || !n; if (c.cast) n += k; } return parts;
}
// Излом куска: каждому треугольнику — свои вершины и расстояния до кромки (rim), чтобы камень у края скола был светлее. Кромка — где излом встречает поверхность или ломается под углом. У остальных вершин rim — 10 + место куска в статуе: рисунок камня после удара остаётся тем же
function rimmed(g, at) {
  const cutG = g.groups[1]; if (!cutG) return g;
  const P = g.attributes.position.array, U = g.attributes.uv.array, I = g.index.array, n = P.length / 3, m = cutG.count, v = (i) => new T.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), key = (i) => [0, 1, 2].map((c) => Math.round(P[i * 3 + c] * 4096)).join();
  const edge = new Map(), tri = []; for (let t = 0; t < m; t += 3) { const q = [0, 1, 2].map((k) => I[cutG.start + t + k]), [a, b, c] = q.map(v), N = b.clone().sub(a).cross(c.clone().sub(a)), area = N.length() || 1e-9; N.divideScalar(area); const names = q.map(key);
    const e = [0, 1, 2].map((k) => { const x = names[(k + 1) % 3], y = names[(k + 2) % 3], id = x < y ? x + '|' + y : y + '|' + x, l = edge.get(id) || []; l.push(N); edge.set(id, l); return id; }); tri.push({ q, e, h: [b.distanceTo(c), c.distanceTo(a), a.distanceTo(b)].map((l) => area / (l || 1e-9)) }); }
  const pos = new Float32Array((n + m) * 3), uv = new Uint16Array((n + m) * 2), rim = Float32Array.from({ length: (n + m) * 3 }, (_, i) => i < n * 3 ? 10 + at[i % 3] : 9), ix = new (n + m > 65535 ? Uint32Array : Uint16Array)(I); pos.set(P); uv.set(U);
  tri.forEach(({ q, e, h }, t) => q.forEach((i, k) => { const o = n + t * 3 + k; for (let c = 0; c < 3; c++) pos[o * 3 + c] = P[i * 3 + c]; uv[o * 2] = U[i * 2]; uv[o * 2 + 1] = U[i * 2 + 1]; ix[cutG.start + t * 3 + k] = o;
    for (let c = 0; c < 3; c++) { const l = edge.get(e[c]); if (l.length !== 2 || l[0].dot(l[1]) < .8) rim[o * 3 + c] = c === k ? h[c] : 0; } }));
  const N = new Float32Array((n + m) * 3); N.set(g.attributes.normal.array); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2, true)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('rim', new T.BufferAttribute(rim, 3)); g.setIndex(new T.BufferAttribute(ix, 1)); return g;
}

// Короны короля и ферзя крупнее, чем вылеплены: с места игрока видна почти одна макушка, по ней их и узнают. Места вершин растягиваются при загрузке — одинаково у статуи, у её тени
// и у каждого обломка, поэтому форма до удара и после него одна, а models/*.bin не меняются. pos — места, c — от чего они отсчитаны. Возвращает, насколько вершина принадлежит кресту короля: его откидывает к игроку tip
const smooth = (x, a, b) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const CROSS = [0, 1.815, -.02]; // где крест короля держится за корону
export const GROW = 1.4; // во сколько раз он крупнее, пока откинут к игроку
const CROWN = {
  king: (x, y, z) => { // крест: ножка тоньше, перекладина шире. Прямой — вдвое шире вылепленного: крупнее он вблизи тяжелит лицо; на доске cross в js/stage.js добавляет ещё GROW
    const w = Math.abs(x) < .06 && Math.abs(z + .02) < .055 ? smooth(y, 1.795, 1.835) : 0, arm = smooth(y, 1.856, 1.868), top = smooth(y, 1.902, 1.912);
    const to = [x * (1.8 + 1.1 * arm - .6 * top), 1.812 + (y - 1.80) * 1.6 + Math.max(0, y - 1.865) * .4, z + (z + .022) * (.8 + .4 * arm)], go = (v, i) => v + (CROSS[i] + (to[i] - CROSS[i]) / GROW - v) * w; return w && [go(x, 0), go(y, 1), go(z, 2), w]; },
  queen: (x, y, z) => { const w = .16 * smooth(y, 1.555, 1.60) + .46 * smooth(y, 1.60, 1.70); return w && [x + x * w, y + Math.max(0, y - 1.58) * .12, z + (z + .025) * w, 0]; },
};
const bulk = (p, ix) => { let v = 0; for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3]; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return v / 6; }; // объём куска
function crown(kind, pos, c = [0, 0, 0]) {
  const f = CROWN[kind], tip = new Uint8Array(pos.length / 3); if (f) for (let i = 0; i < pos.length; i += 3) { const q = f(pos[i] + c[0], pos[i + 1] + c[1], pos[i + 2] + c[2]); if (q) { for (let j = 0; j < 3; j++) pos[i + j] = q[j] - c[j]; tip[i / 3] = q[3] * 255; } }
  return tip;
}

function parse(buf, kind) {
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const base = 4 + n, S = head.scale;
  const geo = (p, o = [0, 0, 0]) => { // у обломка (есть vol) места отсчитаны от его середины
    const g = new T.BufferGeometry();
    const q = new Uint16Array(buf, base + p.at, p.v * 3), pos = new Float32Array(p.v * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = (q[i] / 65535 - .5) * S + o[i % 3];
    const ix = new Uint16Array(buf, base + p.at + p.v * 10, p.i), part = 'vol' in p, grown = part && CROWN[kind], v = grown && bulk(pos, ix), tip = crown(kind, pos, part ? p.c : undefined); if (kind === 'king' && !part) g.setAttribute('tip', new T.BufferAttribute(tip, 1, true));
    if (grown) { p.vol += bulk(pos, ix) - v; for (let i = 0; i < pos.length; i += 3) p.r = Math.max(p.r, Math.hypot(pos[i], pos[i + 1], pos[i + 2])); } // кусок с короной стал тяжелее и шире
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(new Uint16Array(buf, base + p.at + p.v * 6, p.v * 2), 2, true));
    g.setIndex(new T.BufferAttribute(ix, 1));
    g.computeVertexNormals();
    if (p.outer < p.i) { g.addGroup(0, p.outer, 0); g.addGroup(p.outer, p.i - p.outer, 1); }
    return g;
  };
  let shadow = null;
  if (head.shadow) {
    const p = head.shadow, q = new Uint16Array(buf, base + p.at, p.v * 3), pos = new Float32Array(p.v * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = (q[i] / 65535 - .5) * S + p.c[i % 3];
    const tip = crown(kind, pos); shadow = new T.BufferGeometry(); if (kind === 'king') shadow.setAttribute('tip', new T.BufferAttribute(tip, 1, true));
    shadow.setAttribute('position', new T.BufferAttribute(pos, 3));
    shadow.setIndex(new T.BufferAttribute(new Uint16Array(buf, base + p.at + p.v * 6, p.i), 1));
  }
  const body = geo(head.body, head.body.c), b = head.bend; let bend = null;
  if (b) {
    const v3 = (q) => new T.Vector3(...q), J = b.joints.map(v3);
    const put = (g, from, n) => { // по четыре веса в атрибуте
      const src = new Uint8Array(buf, base + b.at + from * b.n, n * b.n);
      for (let k = 0; k * 4 < b.n; k++) { const a = new Uint8Array(n * 4); for (let i = 0; i < n; i++) for (let j = 0; j < 4 && k * 4 + j < b.n; j++) a[i * 4 + j] = src[i * b.n + k * 4 + j]; g.setAttribute(k ? 'bend2' : 'bend', new T.BufferAttribute(a, 4, true)); }
    };
    put(body, 0, head.body.v); put(shadow, head.body.v, head.shadow.v);
    const names = b.names || ['a0', 'a1', 'a2'].slice(0, b.n);
    bend = { J, A: b.axes.map(v3), move: b.move || J.map(() => 0), tipw: b.tipw || J.map(() => 1), id: Object.fromEntries(names.map((k, i) => [k, i])), tips: b.tips.map((q) => ({ at: v3(q.slice(0, 3)), r: q[3] })), eyes: b.eyes, shed: b.shed && b.shed.map(v3), nose: b.nose && b.nose.map(v3) };
  }
  let top = 0; for (let P = body.attributes.position, i = 0; i < P.count; i++) top = Math.max(top, P.getY(i)); // top — до верха креста; height — рост, как вылеплен: по нему кадры кино и касания
  return {
    height: head.height, top, radius: head.radius, look: head.look || 1, body, shadow, bend,
    parts: solid(head.parts.map((p) => ({ geo: rimmed(geo(p), p.c), c: new T.Vector3(...p.c), r: p.r, h: p.h, vol: p.vol, w: p.w }))),
  };
}

const SIDES = {
  // белые: тёплый известняк, золото
  w: { stone: 0xcfac7a, deep: 0x55381e, edge: 0xffe9c4, gild: 0xc98a35, raw: 0xe8d4a8, metal: .04, rough: .62, rim: 0xff9a45, rimK: .26, env: .6 },
  // чёрные: холодный камень, похожий на старое серебро, бронза
  b: { stone: 0x6a7f9c, deep: 0x0a0f1b, edge: 0xc4d4e8, gild: 0x9a5a26, raw: 0x5c6880, metal: .42, rough: .42, rim: 0xff7a2c, rimK: .5, env: 1.2 },
};

export const NOISE = `
#define GRAIN 3.2
#define GRAIN_TONE .55
#define GRAIN_BUMP 1.2
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

// Лунный свет на доске — сквозь высокие окна: два стрельчатых пятна с тенью переплёта посередине. pool — сколько света в точке доски, 0…1.
// Для статуи точка — та, куда упал бы на доску тот же луч (POOL_AT). KEY — откуда светит луна; тот же вектор стоит у key в js/hall.js
export const KEY = [-8, 11, .6];
export const POOL = `
#define POOL_AT(p) (p.xz + vec2(${(-KEY[0] / KEY[1]).toFixed(4)}, ${(-KEY[2] / KEY[1]).toFixed(4)}) * p.y)
float pool(vec2 q){ float z = abs(q.y - q.x * (${(KEY[2] / KEY[0]).toFixed(3)})), d = abs(z - 2.45), tip = 5.1 - d * d * .62 - q.x;
  return smoothstep(-.35, .55, min(2.25 - d, tip)) * mix(.62, 1., smoothstep(.02, .30, d)); }`;
const KEY3 = `vec3(${new T.Vector3(...KEY).normalize().toArray().map((x) => x.toFixed(4)).join(', ')})`;
// Каждая статуя чуть своя: рост отличается на доли процента, по нему же шейдер узнаёт, какая она, — отсюда свои прожилки, сколы и оттенок.
// Отдельных материалов и лишних вызовов это не требует
const OWN = .008; export const own = (k) => 1 + ((k * .618034 + .13) % 1 - .5) * OWN;

// fine — тонкая отделка камня (прожилки, сколы, поры); на слабом устройстве и в экономном режиме выключена
// tip — как откинут крест короля каждой стороны (js/stage.js, cross): общий на все её материалы и на тень
export const shared = { tip: { w: { value: new T.Quaternion() }, b: { value: new T.Quaternion() } }, pool: { value: 1 }, fine: { value: 1 }, fire: { value: 1 }, fireDir: { value: new T.Vector3(.85, .25, -.45).normalize() }, grain: { value: null } };

function stone(side, normal, data) {
  const c = SIDES[side];
  const m = new T.MeshStandardMaterial({ color: 0xffffff, normalMap: normal, normalMapType: T.ObjectSpaceNormalMap, roughness: c.rough, metalness: c.metal, envMapIntensity: c.env });
  const u = {
    tData: { value: data }, cStone: { value: new T.Color(c.stone) }, cDeep: { value: new T.Color(c.deep) }, cEdge: { value: new T.Color(c.edge) }, cGild: { value: new T.Color(c.gild) },
    cRim: { value: new T.Color(c.rim) }, uRim: { value: c.rimK }, uFire: shared.fire, uFireDir: shared.fireDir, uGlow: { value: 0 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj; uniform sampler2D tData; uniform vec3 cStone, cDeep, cEdge, cGild, cRim, uFireDir; uniform float uRim, uFire, uGlow;\n${NOISE}`)
      .replace('#include <color_fragment>', `
        vec3 dm = texture2D(tData, vNormalMapUv).rgb;
        float cav = dm.r, gold = smoothstep(.25, .8, dm.g), edge = smoothstep(.56, .92, dm.b), pit = 1. - smoothstep(.12, .46, dm.b);
        float n1 = vn(vObj * 7.), n2 = vn(vObj * 31.);
        vec3 st = cStone * (.74 + .34 * n1 + .16 * n2);
        st = mix(cDeep, st, smoothstep(.04, .82, cav));
        st = mix(st, cDeep, pit * .55);
        st = mix(st, cEdge, edge * .5);
        vec3 gd = mix(cGild * .28, cGild, smoothstep(.1, .8, cav)) * (.8 + .4 * n1);
        gd = mix(gd, cGild * 1.9, edge * .6);
        diffuseColor.rgb = mix(st, gd, gold);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness + (n2 - .5) * .22 - edge * .1, .34 + n2 * .12, gold);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness, .85, gold);')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= cav; reflectedLight.indirectSpecular *= cav * cav;
        reflectedLight.directDiffuse *= mix(.45, 1., cav); reflectedLight.directSpecular *= cav;
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        totalEmissiveRadiance += cRim * uRim * uFire * fr * saturate(dot(wn, uFireDir) * 1.3 + .12) * cav;
        totalEmissiveRadiance += vec3(1., .72, .32) * uGlow * (.10 + .8 * fr);`);
  };
  m.customProgramCacheKey = () => 'stone';
  return m;
}

// Резной камень: серо-синий без металла у чёрных, тёплая слоновая кость у белых. Прожилки — изломанные плоскости сквозь весь блок, поэтому идут по статуе
// насквозь, а не наклеены; на рёбрах сколы, в углублениях пыль, на выпуклом — потёртая полировка; бронза приглушённая, на рёбрах стёрта до камня.
// vein — цвет прожилок, vk — их сила, thin — насколько камень просвечивает (белый — чуть-чуть, теплом в полутени)
const SIDES2 = {
  w: { stone: 0xd2bf9e, deep: 0x473626, dust: 0xbfae8c, edge: 0xffefd4, gild: 0xa56a20, vein: 0x8d7a66, vk: .27, thin: .26, metal: 0, rough: .70, rim: 0xff9a45, rimK: .18, env: .5, moon: .10, lift: 1.46, face: 0, wear: .52, eye: 0xff8a26 },
  b: { stone: 0x525d6d, deep: 0x090c13, dust: 0x656e72, edge: 0xc6d1de, gild: 0xb8803c, vein: 0xa2afc0, vk: .28, thin: 0, metal: .05, rough: .56, rim: 0xff9238, rimK: .42, moon: .62, lift: 1.24, face: 1, wear: .40, env: .9, eye: 0x3fa4ff },
};

// Откинуть крест: вокруг места, где он держится, у основания плавно. uTip — поворот; его длина — во сколько раз крест крупнее
const TIP = `float tn = length(uTip); vec4 tq = normalize(mix(vec4(0., 0., 0., 1.), uTip / tn, tip)); const vec3 T0 = vec3(${CROSS.map((x) => x.toFixed(4)).join(', ')}); vec3 td = (transformed - T0) * mix(1., tn, tip); transformed = T0 + td + 2. * cross(tq.xyz, cross(tq.xyz, td) + tq.w * td);`;
// Тень короля — с таким же крестом
export const kingShade = (side) => new T.ShaderMaterial({ uniforms: { uTip: shared.tip[side] }, vertexShader: `attribute float tip; uniform vec4 uTip; void main() { vec3 transformed = position; ${TIP} gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.); }`, fragmentShader: 'void main() { gl_FragColor = vec4(1.); }' });

function stone2(side, normal, data, kind) {
  const c = SIDES2[side];
  const m = new T.MeshStandardMaterial({ color: 0xffffff, normalMap: normal, normalMapType: T.ObjectSpaceNormalMap, roughness: c.rough, metalness: c.metal, envMapIntensity: c.env });
  const u = {
    tData: { value: data }, cStone: { value: new T.Color(c.stone) }, cDeep: { value: new T.Color(c.deep) }, cDust: { value: new T.Color(c.dust) }, cEdge: { value: new T.Color(c.edge) }, cVein: { value: new T.Color(c.vein) }, uVein: { value: c.vk }, uThin: { value: c.thin }, uMoon: { value: c.moon }, uLift: { value: c.lift }, uFace: { value: c.face }, uWear: { value: c.wear }, uSoft: { value: kind === 'queen' ? 1 : kind === 'king' ? .8 : 0 },   // uSoft — ткань вместо лат: россыпь раковин на ней похожа на пузырьки, поэтому камень ровнее, а сколы редкие
    cGild: { value: new T.Color(c.gild).multiplyScalar(kind === 'bishop' ? .42 : 1) }, cRim: { value: new T.Color(c.rim) }, uRim: { value: c.rimK }, uFire: shared.fire, uFireDir: shared.fireDir, uGlow: { value: 0 }, tGrain: shared.grain, uPool: shared.pool, uFine: shared.fine, uTip: shared.tip[side],
    uLive: { value: 0 }, uAng: { value: Array(8).fill(0) }, uJoint: { value: Array.from({ length: 8 }, () => new T.Vector3()) }, uAxis: { value: new Float32Array(32) }, // подвижные части: углы, места и оси суставов
    uEyes: { value: 0 }, uEye: { value: new Float32Array(16).fill(-9) }, uSlit: { value: [1, 1, 1, 1] }, cEye: { value: new T.Color(c.eye) }, // глаза: яркость, места и радиусы, во сколько раз сплющены, цвет
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec4 vTurn; varying vec2 vOwn; attribute vec4 bend, bend2; attribute vec3 rim; attribute float tip; uniform vec4 uTip; uniform float uLive, uAng[8], uPool, uLift; uniform vec3 uJoint[8]; uniform vec4 uAxis[8];\n${POOL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObj = position; if (rim.x > 5.) vObj += rim - 10.; vTurn = vec4(0., 0., 0., 1.);   // rim есть только у кусков
        if (uLive < 0.) vTurn = bend;
        if (tip > 0.) { ${TIP} vTurn = tq; }   // крест короля; у обломков метки нет, там он прямой
        if (uLive > 0.) for (int i = 7; i >= 0; i--) { // от концов к корню: кисть, локоть, плечо, торс; повороты копятся кватернионом
          float a = uAng[i] * (i < 4 ? bend[i] : bend2[i - 4]); if (uAxis[i].w > .5) { transformed += uAxis[i].xyz * a; continue; }
          vec4 q = vec4(uAxis[i].xyz * sin(a * .5), cos(a * .5)); vec3 o = transformed - uJoint[i];
          transformed = uJoint[i] + o + 2. * cross(q.xyz, cross(q.xyz, o) + q.w * o);
          vTurn = vec4(q.w * vTurn.xyz + vTurn.w * q.xyz + cross(q.xyz, vTurn.xyz), q.w * vTurn.w - dot(q.xyz, vTurn.xyz));
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        float own = length(modelMatrix[0].xyz); vOwn.x = abs(own - 1.) > ${(OWN * .6).toFixed(4)} ? .5 : (own - 1.) / ${OWN.toFixed(4)} + .5; // обломок, исчезая, уменьшается — его это не касается
        vec3 wp = (modelMatrix * vec4(transformed, 1.)).xyz; vOwn.y = mix(1., mix(.84, 1.03, pool(POOL_AT(wp))) * uLift, uPool);   // lift: на доске фигуры чуть светлее своих клеток, иначе белые на белом и чёрные на чёрном сливаются`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj; varying vec4 vTurn; varying vec2 vOwn; uniform sampler2D tData, tGrain; uniform vec3 cStone, cDeep, cDust, cEdge, cGild, cRim, cEye, cVein, uFireDir; uniform vec4 uEye[4]; uniform float uRim, uFire, uGlow, uEyes, uSlit[4], uVein, uThin, uMoon, uFace, uWear, uSoft, uFine;\n${NOISE}`)
      .replace('#include <color_fragment>', `
        vec3 dm = texture2D(tData, vNormalMapUv).rgb;
        float cav = dm.r, bronze = smoothstep(.16, .7, dm.g), bright = smoothstep(.86, .97, dm.g), edge = smoothstep(.57, .88, dm.b), ridge = smoothstep(.66, .98, dm.b), pit = 1. - smoothstep(.18, .46, dm.b);
        // зерно: одна мелкая карта, наложенная с трёх сторон, — вблизи камень резкий при любой развёртке; на коже (метка .10 в зелёном) вдвое слабее
        vec3 on = texture2D(normalMap, vNormalMapUv).xyz * 2. - 1., gw = on * on; gw = max(gw * gw - .10 * dot(gw * gw, vec3(1.)), 0.); gw /= gw.x + gw.y + gw.z + 1e-5;
        float plinth = step(vObj.y, .204), gs = GRAIN * (1. - .55 * plinth), nigh = 1. - smoothstep(.0045, .0075, length(fwidth(vObj)));   // постамент — гладкая плита: зерно крупнее и слабее
        float skin = smoothstep(.03, .07, dm.g) * (1. - smoothstep(.12, .15, dm.g)), ga = nigh * (1. - .5 * skin) * (1. - .7 * bronze) * (1. - .75 * plinth), gt = 0., ht = 0.;
        vec3 gn = vec3(0.), hew = gn, op = vObj + vOwn.x * vec3(17.3, 9.1, 13.7);   // у каждой статуи свой кусок породы
        // С места игрока зерно мельче точки экрана, а стоит трети всей статуи: читаем его только вблизи и только с тех сторон, что видны.
        // hew, ht — то же зерно ещё раз, вдвое крупнее и наискось: вблизи гладкое (нагрудник, рукав, щит) тоже камень — следы резца, раковины, мелкие сколы. На моделях этого рельефа нет
        // наклон в карте записан сверху вниз, а загруженная картинка перевёрнута: без g.y = -g.y раковины освещены снизу и кажутся пузырьками
        const mat2 TW = mat2(.834, .552, -.552, .834);
        #define SIDE(w, q, put) if (w > 0.) { vec3 g = texture2D(tGrain, vObj.q * gs).rgb - .5; g.y = -g.y; gt += w * g.b; gn += w * put; if (uFine > 0.) { g = texture2D(tGrain, TW * op.q * (GRAIN * .47)).rgb - .5; g.y = -g.y; g.xy = g.xy * TW; ht += w * g.b; hew += w * put; } }
        if (nigh > 0.) { SIDE(gw.x, zy, vec3(0., g.g, g.r)) SIDE(gw.y, xz, vec3(g.r, 0., g.g)) SIDE(gw.z, xy, vec3(g.r, g.g, 0.)) gt *= ga; gn *= ga; }
        float n1 = vn(op * 9.), n2 = saturate(.5 + gt), n3 = vn(op * 2.3);
        // Глыба: слои и редкие тонкие прожилки идут одним наклоном сквозь всю статую, у каждой со своего места; через лицо и руки не проходят.
        // Поры, сколы на рёбрах, стёртая бронза — из того же шума и зерна. hurt — место, где именно эту статую когда-то задели: рёбра там отбиты
        float dent = 0., mott = 1., vein = 0., pore = 0., chip = 0., worn = 0., bed = dot(vObj, vec3(.66, 1.02, .42)) + vOwn.x * 5.3 + n3 * .30;
        if (uFine > 0. && nigh > 0.) { float q = nigh * (1. - .85 * skin) * (1. - .8 * bronze) * (1. - .8 * plinth), sp = mix(smoothstep(.36, .70, n1), smoothstep(.46, .66, n1) * smoothstep(.07, .15, -ht), uSoft); dent = q * smoothstep(.12, .26, -ht) * sp; mott = 1. + q * ht * 1.3;
          hew *= q * (mix(1.5, .55, uSoft) + mix(1.8, 2., uSoft) * sp * smoothstep(.03, .09, length(hew))); }   // пологое — почти ровно, крутое — резко: сколы с краем, а не рябь
        if (uFine > 0.) {
          float bare = 1. - skin, at = vOwn.x * 23., hurt = 1. - smoothstep(.10, .20, length(vObj - vec3(.20 * sin(at), .34 + .5 * fract(at * .37), .20 * cos(at))));
          vein = (1. - smoothstep(.004, .010 + .016 * n1, abs(fract(bed * 1.35) - .5))) * smoothstep(.62, .36, n3) * bare;
          pore = smoothstep(.13, .30, -gt) * bare; chip = smoothstep(.25, .75, edge) * smoothstep(.56, .70, n1 + gt * .8 + .22 * hurt) * bare; worn = edge * smoothstep(.40, .62, n1);
        }
        vec3 st = cStone * (.78 + .22 * n1 + .10 * n2) * (.84 + .28 * n3) * (.95 + .10 * sin(bed * 17. + n1 * 2.4)) * (.93 + .14 * vOwn.x);
        st = mix(st, cVein * (.8 + .4 * n2), vein * uVein);
        st = mix(cDeep, st, smoothstep(0., .86, cav));
        st = mix(st, cDeep, pit * .45);
        st *= (1. + gt * GRAIN_TONE) * (1. - .45 * pore) * (1. - mix(.30, .55, uSoft) * dent) * mott;
        bronze *= 1. - .75 * worn * (1. - bright);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - gt * .5 - .26 * smoothstep(.42, .75, n3) * cav + .12 * pore;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness, .62, bronze);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (plinth > 0.) normal = normalize(mix(normal, normalMatrix[1], .7 * smoothstep(.70, .92, on.y)));   // верх постамента ровный: рябь карты вдвое слабее
        normal = normalize(normal + normalMatrix * (gn * GRAIN_BUMP * (1. + 2.2 * chip) + hew * smoothstep(.80, .985, dot(normal, normalize(vNormal)))));   // где резьба и так глубокая, крупного рельефа почти нет: волосы и складки остаются чёткими
        if (dot(vTurn.xyz, vTurn.xyz) > 1e-8) { vec4 q = normalize(vTurn); q.xyz = normalize(normalMatrix * q.xyz) * length(q.xyz); normal += 2. * cross(q.xyz, cross(q.xyz, normal) + q.w * normal); } // рисунок повёрнут вместе с рукой
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float dust = saturate(pit * .8 + saturate(wn.y) * .42 * (1. - edge) + (1. - cav) * .3) * (.45 + .55 * n2) * (.7 + .6 * n3);
        st = mix(st, cDust * (.55 + .45 * cav), dust * .40);
        st = mix(st, cEdge, ridge * uWear); st = mix(st, cStone * (.62 + .5 * n2), chip * .35 * uWear);   // скол — свежий излом: ни пыли, ни полировки
        vec3 gd = cGild * (.55 + .5 * n1) * mix(.22 + .3 * bright, 1., cav) * (1. + .9 * bright) * (1. + .5 * edge);
        diffuseColor.rgb = mix(st, gd, bronze * .92);
        roughnessFactor = clamp(mix(roughnessFactor + dust * .25 - edge * .16 + chip * .4, .56 + n2 * .16 - .22 * edge, bronze), .2, 1.);`)
      .replace('#include <aomap_fragment>', `
        float foot = mix(.46, 1., smoothstep(-.02, .46, vObj.y));   // у самой доски света меньше: его заслоняют плита и соседи
        float deep = smoothstep(.06, .94, cav), open_ = mix(.24, 1., deep) * vOwn.y;   // объём издалека держится на тени в складках, а не на рисунке: в глубине света мало и прямого, и рассеянного
        reflectedLight.indirectDiffuse *= mix(.16, 1., deep) * foot; reflectedLight.indirectSpecular *= cav * cav * foot;
        float face = skin * uFace; reflectedLight.indirectDiffuse *= 1. + 1.1 * face; reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1., .90, .78) * (.13 * face * cav * cav);   // лица чёрных под шлемом и короной — в тени: чуть своего света, чтобы глаза и рот читались
        reflectedLight.directDiffuse *= open_ * (1. + .15 * face); reflectedLight.directSpecular *= cav * vOwn.y;
        // белый камень: в тени тёплый, под луной холодный; тонкое — клинок, край плаща — чуть светится насквозь
        if (uThin > 0.) { float a = dot(wn, ${KEY3}), t = smoothstep(-.75, .35, a) * (1. - smoothstep(.1, .85, a)), sun = smoothstep(.05, .75, a);
          const vec3 Y = vec3(.2126, .7152, .0722); reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, diffuseColor.rgb * (dot(reflectedLight.directDiffuse, Y) / max(dot(diffuseColor.rgb, Y), 1e-3)), .78);   // рыжий свет факелов её почти не красит, только светлит
          reflectedLight.directDiffuse *= mix(vec3(.99, 1., 1.06), vec3(.90, .99, 1.14), sun); reflectedLight.indirectDiffuse *= vec3(1.03, 1., .97);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1., .68, .42) * (uThin * t * cav * vOwn.y * (.18 + 2.2 * edge)); }
        float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        totalEmissiveRadiance += cRim * uRim * uFire * fr * saturate(dot(wn, uFireDir) * 1.3 + .12) * cav * smoothstep(.3, .85, cav);   // в складках отсвет факела гаснет: иначе между ними рыжие полосы
        // холодный контровой свет: луна из окна за спиной обводит край, и фигуры одна за другой не слипаются
        vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix); float back = 1. - saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(.52, .74, 1.) * (uMoon * back * back * back * smoothstep(.05, .85, dot(wn, normalize(vec3(-eye.x, .5, -eye.z)))) * mix(.3, 1., cav) * (1. - bronze) * vOwn.y);
        if (uGlow > 0.) { float dim = 1. - .72 * min(1., uGlow); reflectedLight.directDiffuse *= dim; reflectedLight.indirectDiffuse *= dim; // свет изнутри: камень темнеет, а щели и складки раскаляются
          totalEmissiveRadiance += uGlow * vec3(1., .34, .06) * (.03 + .35 * fr + 3.2 * pow(1. - cav, 1.5) + 1.1 * pit); }
        if (uEyes > 0.) { float e = 0.; for (int i = 0; i < 4; i++) if (uEye[i].w > 0.) { vec3 d = (vObj - uEye[i].xyz) * vec3(1., uSlit[i], 1.); e = max(e, 1. - smoothstep(uEye[i].w * .2, uEye[i].w, length(d))); } // свет в самих глазницах, без ореола
          totalEmissiveRadiance += (cEye + .22 * e * e) * e * uEyes * 1.8; }`);
  };
  m.customProgramCacheKey = () => 'stone2';
  return m;
}

// Излом — тот же камень внутри, колотый: крупные вогнутые сколы, каждый со своим наклоном и чуть своим тоном, между ними острые рёбра; на них — сколы помельче и едва видное зерно.
// Наклон считается от середины ближайшего скола, поэтому свет переливается по нему плавно. У кромки (rim) камень побит и светлее. crumb — крошка: рисунок тот же, цвет у каждой крупинки свой
const BREAK = { w: 0xcfbd9b, b: 0x535c68 };
export function raw(side, crumb) {
  const m = new T.MeshStandardMaterial({ color: crumb ? 0xffffff : BREAK[side], roughness: .92, metalness: 0, flatShading: !crumb, envMapIntensity: .5 }), k = crumb ? '3.2' : '1.';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tGrain: shared.grain, uFine: shared.fine });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj, vRim;${crumb ? '' : ' attribute vec3 rim;'}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj = position${crumb ? ' * length(instanceMatrix[0].xyz)' : ''}; vRim = ${crumb ? 'vec3(9.)' : 'rim'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj, vRim; uniform sampler2D tGrain; uniform float uFine; uniform mat3 normalMatrix;
      vec3 h33(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
      vec4 scallop(vec3 p, float k){ vec3 b = floor(p - .5); vec4 s = vec4(0.); float W = 1e-20;   // xyz — наклон скола в этой точке, w — его тон; k — насколько остро ребро между сколами
        for (int i = 0; i < 8; i++) { vec3 c = b + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2)), h = h33(c), d = p - c - .2 - .6 * h; float w = exp(-k * (dot(d, d) + .22 * h.x)); s += w * vec4(d + (h.yzx - .5) * .9, h.z); W += w; }
        return s / W; }
      vec3 fell(vec3 n, vec3 g){ g = normalMatrix * g; return normalize(n - (g - n * dot(g, n))); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 w3 = abs(cross(dFdx(vObj), dFdy(vObj))) + 1e-12; w3 /= max(w3.x, max(w3.y, w3.z)); w3 *= w3; w3 *= w3; w3 /= w3.x + w3.y + w3.z;   // карта ложится с трёх сторон: на косой грани не тянется
        vec3 gx = texture2D(tGrain, vObj.zy * 5.6).rgb - .5, gy = texture2D(tGrain, vObj.xz * 5.6).rgb - .5, gz = texture2D(tGrain, vObj.xy * 5.6).rgb - .5;
        gx.r = -gx.r; gy.r = -gy.r; gz.r = -gz.r;   // fell ждёт подъём, а в карте спуск; по вертикали карта и так перевёрнута загрузкой, поэтому знак меняется только у r: иначе ямки наполовину освещены как бугорки
        float gt = dot(w3, vec3(gx.b, gy.b, gz.b)), px = length(fwidth(vObj)) * ${k}, near = uFine * (1. - smoothstep(.012, .035, px)); vec3 gn = w3.x * vec3(0., gx.g, gx.r) + w3.y * vec3(gy.r, 0., gy.g) + w3.z * vec3(gz.rg, 0.);
        vec3 op = vObj * ${k}; op += .010 * sin(op.yzx * 43.) + .005 * sin(op.zxy * 101.); vec4 A = scallop(op * 7., 26.), B = near > 0. ? scallop(op * 27. + 5., 11.) : vec4(0., 0., 0., .5);
        float edge = min(vRim.x, min(vRim.y, vRim.z)), rimK = (1. - smoothstep(.004, .012 + .022 * B.w + .03 * gt, edge)) * smoothstep(.0, .012, .03 - px);
        diffuseColor.rgb *= (.76 + .36 * A.w + .34 * (B.w - .5) * near) * (1. + 1.35 * gt);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.8 + .05, rimK * .85);`)
      .replace('#include <normal_fragment_maps>', 'normal = fell(normal, A.xyz * .62 + B.xyz * .62 * near + gn * 1.9); normal = normalize(mix(normal, normalize(normal + vec3(0., .25, .25)), rimK * .5));');
  };
  m.customProgramCacheKey = () => crumb ? 'crumb' : 'raw';
  return m;
}

export async function loadPieces(renderer, tick) {
  const tl = new T.TextureLoader(), out = {};
  const tex = (url) => tl.loadAsync(url).then((t) => {
    t.colorSpace = T.NoColorSpace; t.anisotropy = 2; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter;
    tick(); return t;
  });
  const cut = { w: raw('w'), b: raw('b') };
  const grain = tex('img/grain.webp').then((t) => { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; shared.grain.value = t; });
  await Promise.all([grain, ...KINDS.map(async (k) => {
    const [buf, n, d] = await Promise.all([
      fetch(`models/${k}.bin`).then((r) => { if (!r.ok) throw new Error(k); return r.arrayBuffer(); }), tex(`models/${k}-n.webp`), tex(`models/${k}-d.webp`)]);
    tick();
    const p = parse(buf, k); if (k === 'king' && p.look === 2) p.shade = { w: kingShade('w'), b: kingShade('b') };
    p.make = (side) => (p.look === 2 ? stone2 : stone)(side, n, d, k);
    p.mat = { w: p.make('w'), b: p.make('b') };
    p.cut = cut;
    out[k] = p;
  })]);
  return out;
}
