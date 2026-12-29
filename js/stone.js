// Камень: загрузка статуй и материалы двух сторон.
import * as T from '../lib/three.js';

export const KINDS = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
export const LETTER = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Формат .bin описан в tools/models/build.py: длина заголовка, JSON, дальше куски — места, развёртка, номера вершин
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
  return {
    height: head.height, radius: head.radius, body: geo(head.body, head.body.c),
    parts: head.parts.map((p) => ({ geo: geo(p), c: new T.Vector3(...p.c), r: p.r, h: p.h, vol: p.vol })),
  };
}

const SIDES = {
  // светлые: тёплый известняк, золото
  w: { stone: 0xcfac7a, deep: 0x55381e, edge: 0xffe9c4, gild: 0xc98a35, raw: 0xd9c4a0, metal: .04, rough: .62, rim: 0xff9a45, rimK: .26, env: .6 },
  // тёмные: холодный камень, похожий на старое серебро, бронза
  b: { stone: 0x6a7f9c, deep: 0x0a0f1b, edge: 0xc4d4e8, gild: 0x9a5a26, raw: 0x5c6880, metal: .42, rough: .42, rim: 0xff7a2c, rimK: .5, env: 1.2 },
};

const NOISE = `
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

export const shared = { fire: { value: 1 }, fireDir: { value: new T.Vector3(.85, .25, -.45).normalize() } };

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
  await Promise.all(KINDS.map(async (k) => {
    const [buf, n, d] = await Promise.all([
      fetch(`models/${k}.bin`).then((r) => { if (!r.ok) throw new Error(k); return r.arrayBuffer(); }), tex(`models/${k}-n.webp`), tex(`models/${k}-d.webp`)]);
    tick();
    const p = parse(buf);
    p.make = (side) => stone(side, n, d);
    p.mat = { w: p.make('w'), b: p.make('b') };
    p.cut = cut;
    out[k] = p;
  }));
  return out;
}
