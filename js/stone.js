// Камень: загрузка статуй и материалы двух сторон.
import * as T from '../lib/three.js';

// Два вида картинки на выбор: осторожный ('soft', обычный) и смелый ('bold'). window.__look задаётся до загрузки страницы: выбор запекается в зал и шейдеры.
// Выбрали — оставить один столбец и убрать переключатель
export const BOLD = window.__look === 'bold';
export const LOOK = Object.fromEntries(Object.entries({
  amb: [1, 1.45], moon: [.50, .80], glow: [.74, 1.20], fire: [1.25, 2.4],   // запечённый свет зала: рассеянный, луна, свечение окон, факелы
  haze: [2.6, 1.9], glass: [1.25, 1.45], cloth: [4.6, 7], shine: [.42, .85], floor: [.42, .80],   // дымка, стекло, полотнища, отражение окна на полу, луна на полу
  beam: [1, 1.7], over: [1, 1.2], dust: [1, 1.5], calm: [.45, 0],   // лучи в хорах и над доской, пыль, насколько тише огонь в кадре игры
  dais: [.17, .25], ember: [2.6, 5], power: [28, 42], warm: [.80, 1.15], key: [5.0, 5.3],   // помост, тепло на нём, свет факелов, их отсвет с другой стороны, луна
  poolLo: [.46, .42], poolHi: [1.16, 1.27], ownLo: [.52, .54], ownHi: [1.05, 1.08],   // лунные пятна на доске и на статуях: в тени и на свету
  chipAt: [.56, .47], chipUp: [2.2, 3.6], edge: [.40, .54], pore: [.45, .60], gold: [1, 1.35],   // сколы: сколько их и как глубоки; рёбра, поры, бронза и золото
}).map(([k, v]) => [k, v[+BOLD]]));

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
function parse(buf) {
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const base = 4 + n, S = head.scale;
  const geo = (p, o = [0, 0, 0]) => {
    const g = new T.BufferGeometry();
    const q = new Uint16Array(buf, base + p.at, p.v * 3), pos = new Float32Array(p.v * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = (q[i] / 65535 - .5) * S + o[i % 3];
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(new Uint16Array(buf, base + p.at + p.v * 6, p.v * 2), 2, true));
    g.setIndex(new T.BufferAttribute(new Uint16Array(buf, base + p.at + p.v * 10, p.i), 1));
    g.computeVertexNormals();
    if (p.outer < p.i) { g.addGroup(0, p.outer, 0); g.addGroup(p.outer, p.i - p.outer, 1); }
    return g;
  };
  let shadow = null;
  if (head.shadow) {
    const p = head.shadow, q = new Uint16Array(buf, base + p.at, p.v * 3), pos = new Float32Array(p.v * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = (q[i] / 65535 - .5) * S + p.c[i % 3];
    shadow = new T.BufferGeometry();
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
  return {
    height: head.height, radius: head.radius, look: head.look || 1, body, shadow, bend,
    parts: solid(head.parts.map((p) => ({ geo: geo(p), c: new T.Vector3(...p.c), r: p.r, h: p.h, vol: p.vol, w: p.w }))),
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
export const shared = { pool: { value: 1 }, fine: { value: 1 }, fire: { value: 1 }, fireDir: { value: new T.Vector3(.85, .25, -.45).normalize() }, grain: { value: null } };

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
  w: { stone: 0xd2bf9e, deep: 0x473626, dust: 0xbfae8c, edge: 0xffefd4, gild: 0xb27a30, vein: 0x5f4d40, vk: .62, thin: .24, metal: 0, rough: .70, rim: 0xff9a45, rimK: .24, env: .5, eye: 0xff8a26 },
  b: { stone: 0x525d6d, deep: 0x090c13, dust: 0x656e72, edge: 0xc6d1de, gild: 0x9a652c, vein: 0xa2afc0, vk: .28, thin: 0, metal: .05, rough: .56, rim: 0xff9238, rimK: .42, env: .9, eye: 0x3fa4ff },
};

if (BOLD) { Object.assign(SIDES2.w, { stone: 0xd4bc90, vein: 0x553f2c, vk: .85, thin: .36, gild: 0xc48630, rimK: .36 }); Object.assign(SIDES2.b, { stone: 0x404d64, vein: 0x9fb0c8, vk: .36, gild: 0xb87a34, rimK: .62, env: 1.1 }); }

function stone2(side, normal, data) {
  const c = SIDES2[side];
  const m = new T.MeshStandardMaterial({ color: 0xffffff, normalMap: normal, normalMapType: T.ObjectSpaceNormalMap, roughness: c.rough, metalness: c.metal, envMapIntensity: c.env });
  const u = {
    tData: { value: data }, cStone: { value: new T.Color(c.stone) }, cDeep: { value: new T.Color(c.deep) }, cDust: { value: new T.Color(c.dust) }, cEdge: { value: new T.Color(c.edge) }, cVein: { value: new T.Color(c.vein) }, uVein: { value: c.vk }, uThin: { value: c.thin },
    cGild: { value: new T.Color(c.gild) }, cRim: { value: new T.Color(c.rim) }, uRim: { value: c.rimK }, uFire: shared.fire, uFireDir: shared.fireDir, uGlow: { value: 0 }, tGrain: shared.grain, uPool: shared.pool, uFine: shared.fine,
    uLive: { value: 0 }, uAng: { value: Array(8).fill(0) }, uJoint: { value: Array.from({ length: 8 }, () => new T.Vector3()) }, uAxis: { value: new Float32Array(32) }, // подвижные части: углы, места и оси суставов
    uEyes: { value: 0 }, uEye: { value: new Float32Array(16).fill(-9) }, uSlit: { value: [1, 1, 1, 1] }, cEye: { value: new T.Color(c.eye) }, // глаза: яркость, места и радиусы, во сколько раз сплющены, цвет
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec4 vTurn; varying vec2 vOwn; attribute vec4 bend, bend2; uniform float uLive, uAng[8], uPool; uniform vec3 uJoint[8]; uniform vec4 uAxis[8];\n${POOL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObj = position; vTurn = vec4(0., 0., 0., 1.);
        if (uLive > 0.) for (int i = 7; i >= 0; i--) { // от концов к корню: кисть, локоть, плечо, торс; повороты копятся кватернионом
          float a = uAng[i] * (i < 4 ? bend[i] : bend2[i - 4]); if (uAxis[i].w > .5) { transformed += uAxis[i].xyz * a; continue; }
          vec4 q = vec4(uAxis[i].xyz * sin(a * .5), cos(a * .5)); vec3 o = transformed - uJoint[i];
          transformed = uJoint[i] + o + 2. * cross(q.xyz, cross(q.xyz, o) + q.w * o);
          vTurn = vec4(q.w * vTurn.xyz + vTurn.w * q.xyz + cross(q.xyz, vTurn.xyz), q.w * vTurn.w - dot(q.xyz, vTurn.xyz));
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        float own = length(modelMatrix[0].xyz); vOwn.x = abs(own - 1.) > ${(OWN * .6).toFixed(4)} ? .5 : (own - 1.) / ${OWN.toFixed(4)} + .5; // обломок, исчезая, уменьшается — его это не касается
        vec3 wp = (modelMatrix * vec4(transformed, 1.)).xyz; vOwn.y = mix(1., mix(${LOOK.ownLo.toFixed(2)}, ${LOOK.ownHi.toFixed(2)}, pool(POOL_AT(wp))), uPool);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj; varying vec4 vTurn; varying vec2 vOwn; uniform sampler2D tData, tGrain; uniform vec3 cStone, cDeep, cDust, cEdge, cGild, cRim, cEye, cVein, uFireDir; uniform vec4 uEye[4]; uniform float uRim, uFire, uGlow, uEyes, uSlit[4], uVein, uThin, uFine;\n${NOISE}`)
      .replace('#include <color_fragment>', `
        vec3 dm = texture2D(tData, vNormalMapUv).rgb;
        float cav = dm.r, bronze = smoothstep(.16, .7, dm.g), bright = smoothstep(.86, .97, dm.g), edge = smoothstep(.57, .88, dm.b), pit = 1. - smoothstep(.18, .46, dm.b);
        // зерно: одна мелкая карта, наложенная с трёх сторон, — вблизи камень резкий при любой развёртке; на коже (метка .10 в зелёном) вдвое слабее
        vec3 on = texture2D(normalMap, vNormalMapUv).xyz * 2. - 1., gw = pow(abs(on), vec3(4.)) + 1e-4; gw /= gw.x + gw.y + gw.z;
        vec3 gx = texture2D(tGrain, vObj.zy * GRAIN).rgb - .5, gy = texture2D(tGrain, vObj.xz * GRAIN).rgb - .5, gz = texture2D(tGrain, vObj.xy * GRAIN).rgb - .5;
        float skin = smoothstep(.03, .07, dm.g) * (1. - smoothstep(.12, .15, dm.g)), ga = (1. - .5 * skin) * (1. - .7 * bronze);
        float gt = (gw.x * gx.b + gw.y * gy.b + gw.z * gz.b) * ga;
        vec3 gn = (gw.x * vec3(0., gx.g, gx.r) + gw.y * vec3(gy.r, 0., gy.g) + gw.z * vec3(gz.r, gz.g, 0.)) * ga;
        vec3 op = vObj + vOwn.x * vec3(17.3, 9.1, 13.7);   // у каждой статуи свой кусок породы
        float n1 = vn(op * 9.), n2 = saturate(.5 + gt), n3 = vn(op * 2.3);
        // прожилки: крупная и мелкая сетка; на коже слабее, а местами пропадают вовсе. Поры, сколы на рёбрах, стёртая бронза — из того же шума и зерна
        float vein = 0., pore = 0., chip = 0., worn = 0.;
        if (uFine > 0.) {
          float v0 = dot(op, vec3(1.15, 1.75, .85)) + n3 * 1.5 + n1 * .22, v1 = dot(op, vec3(-2.1, 1.3, 2.6)) + n3 * 1.1 + n1 * .30, bare = 1. - skin;
          vein = max(1. - smoothstep(.0, .035 + .05 * n1, abs(fract(v0) - .5)), (.65 - .65 * smoothstep(.0, .04, abs(fract(v1) - .5))) * smoothstep(.45, .7, n3)) * (.3 + .7 * bare);
          pore = smoothstep(.13, .30, -gt) * bare; chip = smoothstep(.12, .6, edge) * smoothstep(${LOOK.chipAt}, ${LOOK.chipAt + .14}, n1 + gt * .8) * bare; worn = edge * smoothstep(.40, .62, n1);
        }
        vec3 st = cStone * (.78 + .22 * n1 + .10 * n2) * (.80 + .36 * n3) * (.93 + .14 * vOwn.x);
        st = mix(st, cVein * (.8 + .4 * n2), vein * uVein);
        st = mix(cDeep, st, smoothstep(0., .78, cav));
        st = mix(st, cDeep, pit * .45);
        st *= (1. + gt * GRAIN_TONE) * (1. - ${LOOK.pore} * pore);
        bronze *= 1. - .75 * worn * (1. - bright);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - gt * .5 - .26 * smoothstep(.42, .75, n3) * cav + .12 * pore;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness, .62, bronze);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + normalMatrix * gn * GRAIN_BUMP * (1. + ${LOOK.chipUp.toFixed(1)} * chip));
        if (dot(vTurn.xyz, vTurn.xyz) > 1e-8) { vec4 q = normalize(vTurn); q.xyz = normalize(normalMatrix * q.xyz) * length(q.xyz); normal += 2. * cross(q.xyz, cross(q.xyz, normal) + q.w * normal); } // рисунок повёрнут вместе с рукой
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float dust = saturate(pit * .8 + saturate(wn.y) * .42 * (1. - edge) + (1. - cav) * .3) * (.45 + .55 * n2) * (.7 + .6 * n3);
        st = mix(st, cDust * (.55 + .45 * cav), dust * .40);
        st = mix(st, cEdge, edge * ${LOOK.edge} * (1. - chip)); st = mix(st, cStone * (.62 + .5 * n2), chip * .7);   // скол — свежий излом: ни пыли, ни полировки
        vec3 gd = cGild * (${LOOK.gold.toFixed(2)} * (.55 + .5 * n1)) * mix(.22 + .3 * bright, 1., cav) * (1. + .9 * bright) * (1. + .5 * edge);
        diffuseColor.rgb = mix(st, gd, bronze * .92);
        roughnessFactor = clamp(mix(roughnessFactor + dust * .25 - edge * .16 + chip * .4, .56 + n2 * .16 - .22 * edge, bronze), .2, 1.);`)
      .replace('#include <aomap_fragment>', `
        float foot = mix(.50, 1., smoothstep(-.02, .42, vObj.y));   // у самой доски света меньше: его заслоняют плита и соседи
        reflectedLight.indirectDiffuse *= cav * foot; reflectedLight.indirectSpecular *= cav * cav * foot;
        float open_ = mix(.36, 1., cav) * vOwn.y; reflectedLight.directDiffuse *= open_; reflectedLight.directSpecular *= cav * vOwn.y;
        // свет, прошедший сквозь тонкий камень: в полутени белый теплеет, а не сереет
        if (uThin > 0.) { float a = dot(wn, ${KEY3}), t = smoothstep(-.75, .35, a) * (1. - smoothstep(.1, .85, a)); reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1., .66, .38) * (uThin * t * cav * vOwn.y); }
        float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
        totalEmissiveRadiance += cRim * uRim * uFire * fr * saturate(dot(wn, uFireDir) * 1.3 + .12) * cav * smoothstep(.3, .85, cav);   // в складках отсвет факела гаснет: иначе между ними рыжие полосы
        if (uGlow > 0.) { float dim = 1. - .72 * min(1., uGlow); reflectedLight.directDiffuse *= dim; reflectedLight.indirectDiffuse *= dim; // свет изнутри: камень темнеет, а щели и складки раскаляются
          totalEmissiveRadiance += uGlow * vec3(1., .34, .06) * (.03 + .35 * fr + 3.2 * pow(1. - cav, 1.5) + 1.1 * pit); }
        if (uEyes > 0.) { float e = 0.; for (int i = 0; i < 4; i++) if (uEye[i].w > 0.) { vec3 d = (vObj - uEye[i].xyz) * vec3(1., uSlit[i], 1.); e = max(e, 1. - smoothstep(uEye[i].w * .2, uEye[i].w, length(d))); } // свет в самих глазницах, без ореола
          totalEmissiveRadiance += (cEye + .22 * e * e) * e * uEyes * 1.8; }`);
  };
  m.customProgramCacheKey = () => 'stone2';
  return m;
}

function raw(side) {
  const c = SIDES[side];
  const m = new T.MeshStandardMaterial({ color: c.raw, roughness: .95, metalness: 0, flatShading: true, envMapIntensity: .5 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj;\n${NOISE}`)
      .replace('#include <color_fragment>', 'float n1 = vn(vObj * 18.), n2 = vn(vObj * 70.); diffuseColor.rgb *= .42 + .5 * n1 + .35 * n2;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (vec3(vn(vObj * 26.), vn(vObj * 26. + 9.), vn(vObj * 26. + 19.)) - .5) * .9);');
  };
  m.customProgramCacheKey = () => 'raw';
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
    const p = parse(buf);
    p.make = (side) => (p.look === 2 ? stone2 : stone)(side, n, d);
    p.mat = { w: p.make('w'), b: p.make('b') };
    p.cut = cut;
    out[k] = p;
  })]);
  return out;
}
