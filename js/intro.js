// Заставка: три сцены по очереди, при каждом запуске другая. Какая сейчас и её неподвижная картинка — в index.html:
// картинка видна сразу, пока грузится зал. Здесь — движение: картинка сменяется той же сценой вживую, потом открывается доска.
// kings — белый и чёрный король в одном лице, knight — рыцарь просыпается у факела, smash — рыцарь разбивает пешку, осколки складываются в название.
import * as T from '../lib/three.js';
import { NOISE } from './stone.js';

const { Vector3: V3 } = T;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const EXPO = 1.3; // обычная яркость кадра, как в js/stage.js

// Картинки квадратные и растянуты на большую сторону экрана: камера смотрит с тем же углом, и смены картинки на сцену не видно
const lens = (c, w, h, from, to, fov, fog = .0077) => {
  c.position.copy(from); c.fov = h >= w ? fov : 2 * Math.atan(Math.tan(fov * Math.PI / 360) * h / w) * 180 / Math.PI; c.near = .12; c.far = 80;
  c.clearViewOffset(); c.up.set(0, 1, 0); c.updateProjectionMatrix(); c.lookAt(to); c.updateMatrixWorld(); return fog;
};

// ---------- название из осколков ----------
// Буквы и трещины собирает tools/intro/title.py. Каждый кусок летит сам: путь считает видеокарта по времени uT от удара
const LINES = { tall: ['MAGIC', 'CHESS'], wide: ['MAGIC CHESS'] }, HIGH = { tall: .235, wide: .18 }, SPACE = .36; // стоя две строки, лёжа одна: лиц и короны не закрывают; HIGH — не выше этой доли экрана
class Title {
  constructor(buf, shape) {
    const lines = LINES[shape]; this.high = HIGH[shape];
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base = 4 + n;
    const pos = [], mid = [], kind = [], rnd = [], idx = [], GAP = .075, wide = (l) => [...l].reduce((s, c) => s + (c === ' ' ? SPACE : head.letters[c].w) + GAP, -GAP), W = this.w = wide(lines[0]); let y = 0;
    lines.forEach((line, row) => {
      const k = W / wide(line); let x = -W / 2; y -= row ? k + .24 : k; // строки одной ширины
      for (const c of line) {
        if (c === ' ') { x += (SPACE + GAP) * k; continue; }
        const L = head.letters[c], P = new Int16Array(buf.slice(base + L.at, base + L.at + L.v * 6)), Q = new Uint8Array(buf, base + L.at + L.v * 6, L.v * 2), I = new Uint16Array(buf.slice(base + L.at + L.v * 8, base + L.at + L.v * 8 + L.i * 2)), first = pos.length / 3;
        const dice = L.mid.map(() => [Math.random(), Math.random() * 6.283, Math.random() * 2 - 1, Math.random()]);
        for (let i = 0; i < L.v; i++) {
          const s = Q[i * 2 + 1], m = L.mid[s]; for (let j = 0; j < 3; j++) pos.push(P[i * 3 + j] / 32767 * head.scale * k + (j === 0 ? x : j === 1 ? y : 0));
          mid.push(m[0] * k + x, m[1] * k + y, -.05 * k); kind.push(Q[i * 2]); rnd.push(...dice[s]);
        }
        for (const i of I) idx.push(first + i); x += (L.w + GAP) * k;
      }
    });
    this.h = -y; const g = new T.BufferGeometry(), set = (n, a, k) => g.setAttribute(n, new T.BufferAttribute(new Float32Array(a), k));
    set('position', pos, 3); set('aMid', mid, 3); set('aKind', kind, 1); set('aRnd', rnd, 4); g.setIndex(new T.BufferAttribute(new Uint16Array(idx), 1));
    this.u = { uT: { value: -1 }, uFrom: { value: new V3() }, uPush: { value: new V3() }, uR: { value: 1 }, uShine: { value: -9 }, uLit: { value: 1 } };
    const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .62, flatShading: true, envMapIntensity: .8, fog: false });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          attribute vec3 aMid; attribute float aKind; attribute vec4 aRnd; uniform float uT, uR; uniform vec3 uFrom, uPush; varying vec3 vObj; varying float vKind, vHot;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vObj = position; vKind = aKind; float t = max(uT, 0.), w = clamp((t - .30 - aRnd.x * .34) / .62, 0., 1.); w = w * w * (3. - 2. * w);
          vec3 d = vec3(sqrt(1. - aRnd.z * aRnd.z) * vec2(cos(aRnd.y), sin(aRnd.y)), aRnd.z); // куда отлетает
          vec3 fly = uFrom + d * uR * .45 + (d * uR * (2.2 + 3.4 * aRnd.w) + uPush) * (1. - exp(-2.6 * t)) / 2.6; fly.y -= uR * 1.1 * t * t * (1. - w);
          vec3 to = mix(fly, aMid, w) + vec3(d.y, -d.x, .6) * uR * .5 * sin(w * 3.1416) * (1. - w);
          float an = (1. - w) * (aRnd.y + t * (4. + 7. * aRnd.w)); vec3 ax = normalize(d.zxy + vec3(.3, .1, .2)), o = position - aMid; vec4 q = vec4(ax * sin(an * .5), cos(an * .5));
          o += 2. * cross(q.xyz, cross(q.xyz, o) + q.w * o); transformed = to + o * smoothstep(0., .05, uT) * mix(.8, 1., w);
          vHot = 1. - w * .55;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj; varying float vKind, vHot; uniform float uShine, uLit;\n${NOISE}`)
        .replace('#include <color_fragment>', `float n1 = vn(vObj * 5.), n2 = vn(vObj * 23.); bool gold = vKind > .5 && vKind < 1.5, crack = vKind > 2.5;
          diffuseColor.rgb = gold ? vec3(.62, .33, .075) * (.8 + .5 * n1) : crack ? vec3(.55, .42, .25) : vec3(.84, .67, .38) * (.72 + .34 * n1 + .16 * n2); if (vKind > 1.5 && !crack) diffuseColor.rgb = vec3(.30, .16, .045);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gold ? .34 : roughness;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gold ? .55 : 0.;')
        .replace('#include <aomap_fragment>', `float band = exp(-pow((vObj.x + vObj.y * .35 - uShine) * 1.5, 2.));
          totalEmissiveRadiance += crack ? vec3(1., .36, .07) * 3. * vHot : (gold ? vec3(1., .62, .22) : vec3(1., .74, .4) * .32) * band * 1.4;`)
        .replace('#include <opaque_fragment>', 'outgoingLight *= uLit;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'title';
    this.mesh = new T.Mesh(g, m); this.mesh.frustumCulled = false; this.g = new T.Group(); this.g.add(this.mesh);
    this.veil = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0x03060f, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false })); this.g.add(this.veil);
  }
  // Держится перед камерой: at — где середина (доля полэкрана вверх), d — расстояние
  hold(c, d, at) {
    const H = Math.tan(c.fov * Math.PI / 360) * d, W = H * c.aspect, k = Math.min(W * 2 * .88 / this.w, H * 2 * this.high / this.h); at = Math.min(at, .9 - this.h * k / 2 / H);
    this.g.quaternion.copy(c.quaternion); this.g.scale.setScalar(k); this.g.position.set(0, H * at + this.h * k / 2, -d).applyQuaternion(c.quaternion).add(c.position); this.g.updateMatrixWorld();
    this.veil.position.set(0, -(H * at + this.h * k / 2) / k, -.5); this.veil.scale.set(W * 2.6 / k, H * 2.6 / k, 1);
  }
  burst(at, r, push) { const k = this.g.scale.x; this.u.uFrom.value.copy(this.g.worldToLocal(at.clone())); this.u.uR.value = r / k; this.u.uPush.value.copy(push).applyQuaternion(this.g.quaternion.clone().invert()).divideScalar(k); }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.veil.geometry.dispose(); this.veil.material.dispose(); }
}

// ---------- сцены ----------
// sec — сколько идёт; init — расставить; at(t) — кадр в секунду t, зовётся перед каждым кадром; name — когда гаснет лента с названием
const SCENES = {
  kings: {
    sec: 2.2, name: 1.95,
    at(t, I) { // глаза загораются по очереди, свет собирается в трещину между лицами
      const flash = (x) => clamp(x / .3) * (x < .3 ? .75 + .25 * Math.sin(x * 60) : 1);
      I.el('.l .on').style.opacity = flash(t - .35); I.el('.r .on').style.opacity = flash(t - .85); I.el('.seam').style.opacity = clamp((t - 1.35) / .55);
      const z = 1.04 - .04 * ease(t / 2.2); for (const q of ['.l', '.r']) I.el(q).style.transform = `scale(${z})`;
    },
    // половины расходятся, доска уже за ними
    async out(I) { I.el('.seam').style.opacity = 0; await I.s.tween(1.1, (t) => { const o = 102 * ease(t); I.el('.l').style.transform = `translateX(${-o}%)`; I.el('.r').style.transform = `translateX(${o}%)`; }, true); },
  },

  knight: {
    sec: 2.75, name: 2.5, map: { c5: 'bn' },
    init(s, I) {
      const p = I.p = s.pieces.get('c5'); p.face -= Math.PI; p.g.rotation.y = p.face; p.life = { eyes: 0, look: 0, share: 0, at: new V3(0, 1, 0) }; s.arm(p); I.snort = false;
      const g = p.g.position, a = p.face + p.K.bend.fwd + Math.PI + 1; I.from = (t) => { const b = a - .14 * ease(t / 3), c = 3.5 - .25 * clamp(t / 3); return new V3(g.x + Math.sin(b) * c, .95, g.z + Math.cos(b) * c); }; I.to = new V3(g.x, 1.06, g.z); I.fov = 34;
      p.life.at.set(g.x + Math.sin(a) * 3, 1.2, g.z + Math.cos(a) * 3);
    },
    at(t, I) {
      const s = I.s, p = I.p, e = clamp((t - .45) / .25), f = t < 1.05 ? 0 : clamp((t - 1.05) / .5) * (1 - .35 * Math.max(0, Math.sin((t - 1.05) * 34)) * (1 - clamp((t - 1.05) / .8))), k = .07 + .93 * f * f; // темнота; свет разгорается, вздрагивая
      s.renderer.toneMappingExposure = EXPO * k; p.life.look = ease((t - 1.25) / .8); p.life.eyes = k > .9 ? e : Math.min(12, e / k); s.stir(p, ease((t - 1.15) / .9));
      if (!I.snort && t > 1.7) { I.snort = true; s.snort(p); }
    },
  },

  smash: {
    sec: 3.25, title: true, map: { a8: 'br', b8: 'bn', c8: 'bb', d8: 'bq', e8: 'bk', f8: 'bb', h8: 'br', a7: 'bp', b7: 'bp', c7: 'bp', g7: 'bp', h7: 'bp', d5: 'wp', e7: 'bn' },
    init(s, I) {
      const v = I.v = s.pieces.get('d5'), p = I.p = s.pieces.get('e7'); s.pieces.delete('d5'); s.pieces.delete('e7'); // ходят не по правилам: на доске их как бы нет
      v.g.position.set(-.12, 0, -.5); v.face = Math.PI - .25; v.g.rotation.y = v.face; p.g.position.set(.44, 0, -2.5); I.a = p.g.position.clone(); I.b = v.g.position.clone(); I.hit = 0; I.go = false;
      const d = I.b.clone().sub(I.a).setY(0).normalize(); p.face += s.toward(p, d); p.g.rotation.y = p.face; // лицом к камере и после удара
      p.life = { eyes: 1, look: 1, share: 0, at: new V3(-.3, 1.2, 3) }; s.arm(p); v.life = { eyes: 0, look: 0, share: .35, up: .3, at: new V3(.1, .9, 3) }; s.arm(v);
      I.rise = 0; I.fov = 38; I.to = new V3(); // камера провожает прыжок: опускается и смотрит вверх, рыцарь летит прямо на неё
      I.from = (t) => { const y = p.g.position.y, k = I.rise = I.rise + (clamp(y / 1.2) - I.rise) * .22; I.to.set(.03, lerp(.9, s.w > s.h ? 1.5 : 1.22, k), -.6); return new V3(.06, lerp(.76, .5, k), lerp(2.75, 2.95, ease((t - .5) / 1))); };
    },
    at(t, I) {
      const s = I.s, { p, v } = I; if (v.life) { v.life.eyes = clamp((t - .15) / .2); v.life.look = ease((t - .15) / .5); }
      if (!I.go && t > .45) { I.go = true; s.charge(p, I.a, I.b, v, null); }
      if (!I.hit && v.gone) { I.hit = t; s.slow = 0; I.title.burst(I.b.clone().setY(.6), .34, new V3(0, .5, 1.2)); }
      if (I.hit) { // приземлился — и смотрит на зрителя, глаза горят
        if (!p.life) { p.life = { eyes: 1, look: 0, share: 0, at: new V3(0, 1.1, 3) }; I.land = t; } p.life.eyes = 1; if (I.land) { p.life.look = ease((t - I.land) / .4); s.stir(p, .6 * ease((t - I.land) / .4)); }
      }
      const u = I.hit ? t - I.hit : -1; I.title.u.uT.value = u; I.title.u.uShine.value = lerp(-6, 6, clamp((u - 1.15) / .6)); I.title.veil.material.opacity = .42 * ease((u - .35) / .6);
    },
  },
};

export class Intro {
  // root — слой заставки из index.html
  constructor(stage, name, root) { this.s = stage; this.root = root; this.scene = SCENES[name] || SCENES.kings; this.done = false;
    // касание и клавиша ловятся сразу, ещё пока грузится зал: тогда доска откроется без заставки
    this.over = new Promise((r) => { const skip = () => r('skip'); root.addEventListener('pointerdown', skip); this.keys = (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) skip(); }; addEventListener('keydown', this.keys); });
  }
  el(q) { return this.root.querySelector(q); }
  async load() { if (this.scene.title) { const r = await fetch('models/title.bin'); if (!r.ok) throw new Error('title'); this.title = new Title(await r.arrayBuffer(), innerWidth > innerHeight ? 'wide' : 'tall'); } }

  // Расставить сцену под картинкой и нарисовать первый кадр: дальше всё уже загружено в видеокарту
  set() {
    const s = this.s, c = this.scene; this.map = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])); this.home = s.view(); this.keep = { sound: s.sound, effects: s.effects }; s.sound = () => {}; document.body.classList.add('opening');
    if (c.map) {
      s.marks.visible = false; s.effects = 'full'; s.setPosition(c.map, true); s.setView({ az: 0, pol: 1.3, zoom: 1 }); c.init(s, this);
      s.lens = (cam) => { const f = this.from(this.t), j = s.shake; if (j > .0005) f.add(new V3(Math.random() - .5, Math.random() - .5, 0).multiplyScalar(j)); s.scene.fog.density = lens(cam, s.w, s.h, f, this.to, this.fov); if (this.title) this.title.hold(cam, 1.5, .68); };
      if (this.title) s.scene.add(this.title.g);
    }
    this.frame(0); s.shadows = true; s.step(0); this.root.style.background = 'none';
  }
  frame(t) {
    this.t = t; this.scene.at(t, this); const P = this.el('.poster'), N = this.el('.name'); if (P) P.style.opacity = 1 - clamp(t / .3);
    if (N) N.style.opacity = this.scene.name ? 1 - clamp((t - this.scene.name) / .25) : 0;
  }

  // Идёт до конца или до касания. Возвращается, когда на экране доска в виде игрока
  async play() {
    const s = this.s, c = this.scene;
    let a = null; const run = s.tween(c.sec, (k) => { if (!this.done) this.frame(k * c.sec); }, true); a = [...s.anims].pop();
    let how = await Promise.race([this.over, run]); s.anims.delete(a); if (how !== 'skip') how = await Promise.race([this.reveal(), this.over]); if (how === 'skip') await this.reveal(true);
  }

  // Доска открывается: снимок последнего кадра тает поверх неё, без темноты между ними
  async reveal(quick) {
    const s = this.s, open = this.done, live = !!this.scene.map && !open, slide = this.scene.out && !quick; let shot = null;
    if (live) { s.step(0); shot = document.createElement('canvas'); shot.width = s.canvas.width; shot.height = s.canvas.height; shot.className = 'shot'; shot.getContext('2d').drawImage(s.canvas, 0, 0); this.root.append(shot); }
    for (const a of this.tail || []) s.anims.delete(a); // коснулись, когда доска уже открывалась: прежний пролёт и ожидание не нужны
    this.end(); const v = this.home, top = v.pol < .3, jobs = [];
    if (quick && open) jobs.push(s.fly(v, .3)); // доска уже видна — не прыгаем, а долетаем
    else if (quick) { s.lookId = null; s.setView(v); } else if (!top) { s.setView({ az: v.az + .5, pol: 1.36, zoom: v.zoom * 1.5 }); jobs.push(s.fly(v, 1.7)); }
    const wait = (sec) => s.tween(sec, () => {}, true); wait(quick || top ? 0 : 1.15).then(() => { const b = document.body.classList; b.add('opened'); b.remove('opening'); setTimeout(() => b.remove('opened'), 700); }); this.tail = [...s.anims].filter((a) => a.cam);
    if (slide) jobs.push(this.scene.out(this).then(() => this.root.classList.add('gone')));
    else { const old = [...this.root.children]; jobs.push(s.tween(quick ? .25 : .45, (t) => { for (const e of old) if (e !== shot || t) e.style.opacity = Math.min(e.style.opacity === '' ? 1 : +e.style.opacity, 1 - ease(t)); }, true).then(() => this.root.classList.add('gone'))); }
    await Promise.all(jobs); removeEventListener('keydown', this.keys); this.root.remove();
  }

  // Убрать сцену, вернуть доску. Можно звать сколько угодно раз
  end() {
    if (this.done) return; this.done = true; const s = this.s; if (!this.keep) return;
    s.lens = null; s.renderer.toneMappingExposure = EXPO; s.finish(); s.shake = 0; s.grits = []; for (const p of s.puffs) p.visible = false;
    s.marks.visible = true; if (this.scene.map) { for (const p of [...s.all]) s.drop(p); s.pieces.clear(); s.setPosition(this.map, true); }
    if (this.title) { s.scene.remove(this.title.g); this.title.dispose(); } Object.assign(s, this.keep); s.shadows = true; s.wake();
  }
}
