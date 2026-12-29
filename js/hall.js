// Зал: колонны, стрельчатые своды, окна, факелы, доска. Всё собирается из простых тел один раз.
import * as T from '../lib/three.js';

const { Vector3: V3 } = T;
const POWER = 34;
export const FLOOR = -.42;
export const EDGE = 4.5; // край каймы доски от середины; поле кончается на 4 // пол зала; доска стоит на помосте, её верх — y = 0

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

const lathe = (pts, seg, x, z) => { const g = new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), seg); g.translate(x, 0, z); return g; };

// Стрельчатая дуга: две окружности, полупролёт w, высота h
const lancet = (t, w, h) => { // t от −1 до 1 → высота
  const R = (w * w + h * h) / (2 * w), x = Math.abs(t) * w;
  return Math.sqrt(Math.max(0, R * R - (x + R - w) ** 2));
};
function rib(a, b, y0, h, r, n = 18) { // ребро над отрезком a–b
  const pts = [], w = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
  for (let i = 0; i <= n; i++) {
    const t = Math.sin((i / n - .5) * Math.PI), k = (t + 1) / 2;
    pts.push(new V3(a[0] + (b[0] - a[0]) * k, y0 + lancet(t, w, h), a[1] + (b[1] - a[1]) * k));
  }
  return new T.TubeGeometry(new T.CatmullRomCurve3(pts), n + 4, r, 6);
}

function glowTex(stops, w = 128, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  stops.forEach(([o, s]) => g.addColorStop(o, s)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
export const soft = glowTex([[0, 'rgba(255,255,255,1)'], [.35, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);

const FLAME = {
  vertexShader: `varying vec2 vUv; uniform float uSize; void main(){ vUv = uv; vec4 c = modelViewMatrix * vec4(0., 0., 0., 1.);
    vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz); vec3 rt = normalize(cross(up, vec3(0., 0., 1.)));
    c.xyz += (rt * position.x + up * (position.y + .42)) * uSize; gl_Position = projectionMatrix * c; }`,
  fragmentShader: `varying vec2 vUv; uniform float uT, uSeed;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main(){ vec2 p = vUv * 2. - 1.; float y = clamp(vUv.y, 0., 1.); /* сглаживание берёт точку и чуть за краем: корень из отрицательного давал белую черту */
      float w = (n(vec2(p.x * 2. + uSeed, y * 3. - uT * 2.6)) - .5) * 1.1 + (n(vec2(p.x * 5. + uSeed, y * 6. - uT * 4.4)) - .5) * .5;
      float x = abs(p.x * 1.9 + w * y), wide = .35 + 1.6 * sqrt(y);
      // ширина нигде не доходит до нуля, а верх и края гасятся множителем: за пределами языка — ровно ноль
      float body = (1. - smoothstep(0., .62 * (1. - y) * wide + .04, x)) * (1. - smoothstep(.70, .96, y));
      float core = (1. - smoothstep(0., .34 * max(0., 1. - y * 1.35) * wide + .03, x)) * (1. - smoothstep(.42, .70, y));
      float halo = exp(-dot(vec2(p.x, p.y + .45), vec2(p.x, p.y + .45)) * 3.4) * .33 * smoothstep(0., .25, y) * (1. - smoothstep(.65, 1., abs(p.x)));
      vec3 c = vec3(1., .30, .05) * body * 1.5 + vec3(1., .75, .32) * core * 1.8 + vec3(1., .38, .1) * halo;
      gl_FragColor = vec4(c, 1.); }`,
};

export function buildHall(scene, tex, renderer) {
  const upd = [];
  const stone = new T.MeshStandardMaterial({ map: tex.wall, roughness: .95, metalness: 0, envMapIntensity: .55 });
  const plain = new T.MeshStandardMaterial({ map: tex.wall, color: 0xa7b4c2, roughness: .9, metalness: 0, envMapIntensity: .6 });

  // ---- пол зала
  const fl = new T.Mesh(new T.PlaneGeometry(64, 84).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: tex.floor, roughness: .82, metalness: 0, envMapIntensity: .55, color: 0x76828f }));
  tex.floor.repeat.set(64 / 6, 84 / 6); fl.position.y = FLOOR; fl.receiveShadow = true; scene.add(fl);

  // ---- колонны и своды
  const W = 9.4, B = 9, H0 = 13, RISE = 7.4, zs = [-3, -2, -1, 0, 1, 2, 3].map((i) => i * B);
  const col = [[1.6, FLOOR], [1.6, FLOOR + .45], [1.42, FLOOR + .55], [1.42, FLOOR + 1.0], [1.24, FLOOR + 1.15], [1.3, FLOOR + 1.28], [1.12, FLOOR + 1.45], [.8, FLOOR + 1.65], [.8, 10.6], [1.02, 10.8], [.9, 11.0], [1.05, 11.5], [1.5, 12.4], [1.6, 12.5], [1.6, H0], [0, H0]];
  const ribs = [], cols = [];
  const strip = (l) => l.map((g) => worldUV(g));
  for (const z of zs) for (const s of [-1, 1]) {
    const parts = [lathe(col, 8, 0, 0)];
    for (let i = 0; i < 4; i++) { // тонкие полуколонны вокруг
      const a = i * Math.PI / 2, g = new T.CylinderGeometry(.22, .22, 9.3, 7, 1, true); g.translate(Math.cos(a) * .82, FLOOR + 1.4 + 4.9, Math.sin(a) * .82); parts.push(g);
    }
    const m = new T.Mesh(T.mergeGeometries(strip(parts)), plain.clone()); m.position.set(s * W, 0, z); scene.add(m);
    cols.push({ m, x: s * W, z, k: 1, fire: null });
  }
  for (let i = 0; i < zs.length; i++) {
    const z = zs[i];
    ribs.push(rib([-W, z], [W, z], H0, RISE, .34));
    if (i + 1 < zs.length) {
      const z2 = zs[i + 1];
      ribs.push(rib([-W, z], [W, z2], H0, RISE, .2), rib([W, z], [-W, z2], H0, RISE, .2));
      for (const s of [-1, 1]) ribs.push(rib([s * W, z], [s * W, z2], H0, RISE * .72, .26));
    }
  }
  const rm = new T.Mesh(T.mergeGeometries(strip(ribs)), plain.clone()); scene.add(rm);
  // распалубки свода: потолок = большее из двух сводов
  const vault = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const n = 14, g = new T.PlaneGeometry(2 * W, B, n, n).rotateX(Math.PI / 2), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, H0 + .16 + Math.max(lancet(p.getX(k) / W, W, RISE), lancet(p.getZ(k) / (B / 2), B / 2, RISE * .985)));
    g.translate(0, 0, (zs[i] + zs[i + 1]) / 2); vault.push(g);
  }
  const vm = new T.Mesh(T.mergeGeometries(strip(vault)), new T.MeshStandardMaterial({ map: tex.wall, color: 0x7385a6, roughness: 1, envMapIntensity: .5 })); scene.add(vm);

  // ---- стены с окнами
  const walls = [];
  for (const s of [-1, 1]) { const g = new T.PlaneGeometry(64, 22); g.rotateY(-s * Math.PI / 2); g.translate(s * 15.6, 11 + FLOOR, 0); walls.push(g); }
  for (const s of [-1, 1]) { const g = new T.PlaneGeometry(32, 22); if (s > 0) g.rotateY(Math.PI); g.translate(0, 11 + FLOOR, s * 31.5); walls.push(g); }
  scene.add(new T.Mesh(T.mergeGeometries(strip(walls)), stone));
  const wc = document.createElement('canvas'); wc.width = 128; wc.height = 512;
  { // стрельчатое окно с переплётом
    const x = wc.getContext('2d'), w = 128, h = 512;
    const arch = (cx, hw, top, bot) => { x.beginPath(); x.moveTo(cx - hw, bot); x.lineTo(cx - hw, top + hw * 1.7); x.quadraticCurveTo(cx - hw, top + hw * .6, cx, top); x.quadraticCurveTo(cx + hw, top + hw * .6, cx + hw, top + hw * 1.7); x.lineTo(cx + hw, bot); x.closePath(); };
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#9cc4ff'); g.addColorStop(.5, '#4b7fd0'); g.addColorStop(1, '#16305f');
    x.fillStyle = g; arch(34, 25, 150, 505); x.fill(); arch(94, 25, 150, 505); x.fill();
    x.beginPath(); x.arc(64, 92, 27, 0, 7); x.fill();
    x.strokeStyle = '#04070f'; x.lineWidth = 3;
    for (let y = 170; y < 505; y += 28) { x.beginPath(); x.moveTo(8, y); x.lineTo(120, y); x.stroke(); }
    for (const cx of [34, 94]) { x.beginPath(); x.moveTo(cx, 150); x.lineTo(cx, 505); x.stroke(); }
    for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(64 - 27 * Math.cos(i * 1.05), 92 - 27 * Math.sin(i * 1.05)); x.lineTo(64 + 27 * Math.cos(i * 1.05), 92 + 27 * Math.sin(i * 1.05)); x.stroke(); }
  }
  const wt = new T.CanvasTexture(wc); wt.colorSpace = T.SRGBColorSpace;
  const wins = [];
  for (const s of [-1, 1]) for (let i = 0; i + 1 < zs.length; i++) { const g = new T.PlaneGeometry(2.8, 10); g.rotateY(-s * Math.PI / 2); g.translate(s * 15.5, 8, (zs[i] + zs[i + 1]) / 2); wins.push(g); }
  for (const s of [-1, 1]) for (const x of [-4.6, 0, 4.6]) { const g = new T.PlaneGeometry(3.1, x ? 10.4 : 13); if (s > 0) g.rotateY(Math.PI); g.translate(x, x ? 7.4 : 8.7, s * 31.3); wins.push(g); }
  scene.add(new T.Mesh(T.mergeGeometries(wins), new T.MeshBasicMaterial({ map: wt, transparent: true, depthWrite: false, color: 0xcfe0ff })));

  // ---- помост доски
  const st = [];
  const step = (hw, y0, y1) => { const g = new T.BoxGeometry(hw * 2, y1 - y0, hw * 2); g.translate(0, (y0 + y1) / 2, 0); st.push(g); };
  step(5.7, FLOOR - .02, FLOOR + .14); step(5.2, FLOOR + .1, FLOOR + .28);
  const dais = new T.Mesh(T.mergeGeometries(strip(st)), new T.MeshStandardMaterial({ map: tex.wall, color: 0x5d6878, roughness: .85, envMapIntensity: .5 })); dais.receiveShadow = true; scene.add(dais);
  const board = new T.Mesh(new T.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: tex.board, normalMap: tex.boardN, roughness: .6, metalness: .02, envMapIntensity: .42 }));
  board.receiveShadow = true; scene.add(board);

  // рамка с золотыми буквами
  const N = 1024, u = N / (2 * EDGE), fc = document.createElement('canvas'); fc.width = fc.height = N;
  { const x = fc.getContext('2d'), rnd = (() => { let s = 5; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    x.fillStyle = '#1a2234'; x.fillRect(0, 0, N, N);
    for (let i = 0; i < 9000; i++) { x.fillStyle = rnd() < .5 ? 'rgba(120,145,190,.10)' : 'rgba(0,0,10,.16)'; const r = rnd() * 7; x.fillRect(rnd() * N, rnd() * N, r, r * rnd()); }
    const box = (o, w, c) => { x.strokeStyle = c; x.lineWidth = w; x.strokeRect(o * u, o * u, N - 2 * o * u, N - 2 * o * u); };
    box(.02, 8, '#0a0f1c'); box(.07, 4, '#b98a45'); box(.445, 4, '#b98a45'); box(.49, 5, '#05080f');
    x.fillStyle = '#d3a55a'; x.font = `600 ${Math.round(u * .36)}px Georgia, "Times New Roman", serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const p = (EDGE - 4 + .5 + i) * u, e = .295 * u; // ближе к полю: на телефоне внешний край каймы уходит за экран, а буквы видны
      const put = (t, a, b, r) => { x.save(); x.translate(a, b); x.rotate(r); x.fillText(t, 0, 2); x.restore(); };
      put('abcdefgh'[i], p, N - e, 0); put('abcdefgh'[i], p, e, Math.PI); put(String(8 - i), e, p, 0); put(String(8 - i), N - e, p, Math.PI);
    } }
  const ft = new T.CanvasTexture(fc); ft.colorSpace = T.SRGBColorSpace; ft.anisotropy = 4;
  const R = EDGE, fg = [];
  for (let i = 0; i < 4; i++) { // четыре планки, скошенные углы
    const g = new T.BufferGeometry(), y = .015, o = R, n = 4;
    g.setAttribute('position', new T.Float32BufferAttribute([-o, y, o, o, y, o, n, y, n, -n, y, n, -o, y, o, -o, FLOOR + .26, o + .06, o, FLOOR + .26, o + .06, o, y, o, -n, y, n, n, y, n, n, -.02, n, -n, -.02, n], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
    g.rotateY(i * Math.PI / 2);
    const p = g.attributes.position, uv = []; for (let k = 0; k < p.count; k++) uv.push(p.getX(k) / (2 * R) + .5, .5 - p.getZ(k) / (2 * R));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); fg.push(g);
  }
  const fm = new T.Mesh(T.mergeGeometries(fg), new T.MeshStandardMaterial({ map: ft, roughness: .5, metalness: .25, envMapIntensity: .9 })); fm.receiveShadow = true; scene.add(fm);

  // ---- факелы
  const flames = [], ironMat = new T.MeshStandardMaterial({ color: 0x1a1410, roughness: .6, metalness: .7 });
  cols.filter((c) => Math.abs(c.z) <= B).forEach((c, i) => {
    const y = 3.5, s = Math.sign(c.x), x = c.x - s * 1.35, iron = [lathe([[0, y - .95], [.06, y - .9], [.08, y - .25], [.26, y - .06], [.31, y + .06], [.26, y + .08], [0, y - .02]], 8, 0, 0)];
    const g = new T.BoxGeometry(.6, .09, .09); g.translate(s * .28, y - .45, 0); iron.push(g);
    const im = new T.Mesh(T.mergeGeometries(iron.map((q) => { q = q.index ? q.toNonIndexed() : q; q.computeVertexNormals(); return q; })), ironMat); im.position.set(x, 0, c.z); scene.add(im);
    const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ ...FLAME, uniforms: { uT: { value: i * 3.1 }, uSeed: { value: i * 7.7 }, uSize: { value: 2.1 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    m.position.set(x, y - .1, c.z); m.frustumCulled = false; scene.add(m); flames.push(m); c.fire = [im, m];
  });
  const fires = [[-W + 1.9, 3.9, -B * .6], [W - 1.9, 3.9, -B * .6]].map(([x, y, z]) => { const l = new T.PointLight(0xff8a3c, POWER, 34, 1.8); l.position.set(x, y, z); scene.add(l); return l; });
  let t = 0;
  upd.push((dt) => {
    t += dt;
    flames.forEach((m) => { m.material.uniforms.uT.value += dt; });
    fires.forEach((l, i) => { l.intensity = POWER * (.9 + .10 * Math.sin(t * 7.3 + i * 2) + .06 * Math.sin(t * 17.1 + i * 5)); });
  });

  // ---- лучи из окон
  const sc = document.createElement('canvas'); sc.width = 64; sc.height = 128;
  { const x = sc.getContext('2d'), im = x.createImageData(64, 128); for (let j = 0; j < 128; j++) for (let i = 0; i < 64; i++) { const a = Math.sin(i / 63 * Math.PI) ** 1.6 * (1 - j / 127) ** 1.3 * Math.min(1, j / 10); im.data.set([150, 185, 255, 255 * a], (j * 64 + i) * 4); } x.putImageData(im, 0, 0); }
  const sht = new T.CanvasTexture(sc); sht.colorSpace = T.SRGBColorSpace;
  const shafts = [];
  for (const z of [-13.5, -4.5, 4.5]) for (const q of [0, Math.PI / 2]) { const g = new T.PlaneGeometry(3, 21); g.translate(0, -10.5, 0); g.rotateY(q); g.rotateZ(.98); g.translate(-15.4, 12, z); shafts.push(g); }
  const shm = new T.Mesh(T.mergeGeometries(shafts), new T.MeshBasicMaterial({ map: sht, transparent: true, opacity: .13, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false })); scene.add(shm);

  // ---- свет
  scene.add(new T.HemisphereLight(0x86a9c6, 0x15151c, .34));
  const key = new T.DirectionalLight(0xe8eef2, 4.9);
  key.position.set(-8, 12, 1.6); key.target.position.set(0, 0, 0);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -6.6, right: 6.6, top: 6.2, bottom: -6.2, near: 2, far: 24 });
  key.shadow.bias = -.0006; key.shadow.normalBias = .045; key.shadow.radius = 2.5; key.shadow.intensity = .9;
  scene.add(key, key.target);
  const warm = new T.DirectionalLight(0xffb27a, .55); warm.position.set(8, 5, -5); scene.add(warm);
  // Заполняющий свет от зрителя: ключевой скользит по спинам ближнего ряда, и складки гасли до бурых полос
  const fill = new T.DirectionalLight(0xc9d6ea, 1.3); fill.position.set(-3, 7, 9); scene.add(fill);

  // Колонна между глазом и доской тает; своды и рёбра видны только снизу
  const fade = (m, k) => { m.visible = k > .01; const q = m.material; if (q.transparent !== (k < 1)) { q.transparent = k < 1; q.needsUpdate = true; } q.opacity = k; };
  const sm = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const look = (cam) => {
    const { x, y, z } = cam, l2 = x * x + z * z || 1;
    for (const c of cols) {
      const t = (c.x * x + c.z * z) / l2, side = Math.abs(c.x * z - c.z * x) / Math.sqrt(l2), front = t > .22;
      const k = front ? sm(side, 5.2, 7.6) : 1;
      if (Math.abs(k - c.k) > .004 || k === 1 && c.k !== 1 || k === 0 && c.k !== 0) { c.k = k; fade(c.m, k); if (c.fire) { c.fire[0].visible = k > .5; c.fire[1].visible = k > .5; } }
    }
    fade(rm, 1 - sm(y, 9, 13)); vm.visible = y < 24;
  };
  // есть ли в кадре живой огонь
  const spot = new T.Vector3(), lit = (cam) => flames.some((m) => m.visible && (spot.copy(m.position).project(cam), Math.abs(spot.x) < 1.05 && Math.abs(spot.y) < 1.1 && spot.z < 1));
  return { look, lit, flames, warm, fill, update: (dt) => upd.forEach((f) => f(dt)), key, shafts: shm, board, stoneMat: dais.material };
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
