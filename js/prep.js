// Подготовка первого боя: всё, что иначе случилось бы впервые посреди показа. Видеокарта собирает шейдеры боя, получает обломки и подвижные статуи, считаются швы для трещин.
// Запуска не касается: начинается, когда доска уже на экране, и идёт мелкими шагами, пока её никто не трогает. Что-то движется — ждёт.
// Бой раньше подготовки идёт как без неё: недостающее соберётся по дороге. Готовим только тех, кто стоит на доске, и только то, что нужно при нынешних настройках.
import * as T from '../lib/three.js';
import { RUNGS } from './pace.js';
const GAP = 50;    // мс между шагами: между ними успевают и касание, и кадр
const WAIT = 300;  // доска занята — спросим снова
const QUIET = 1000; // мс после касания: человек ходит — не мешаем
const SLICE = 6;   // мс: дольше считать подряд нельзя, касание ждать не должно
const BACK = 60;   // настолько за спиной у камеры рисуем: в кадр не попадёт ничего, а видеокарта всё получит
const AIM = new T.Vector3(), TINT = new T.Color(1, 1, 1);

export class Prep {
  // kit — из js/stage.js: lend и back — запас материалов, moving — подвижная статуя, outer и whole — тень обломка
  constructor(stage, kit) { this.s = stage; Object.assign(this, kit); this.did = new Set(); this.plan = null; this.timer = 0; this.more = false; this.log = []; this.low = new T.Group(); }

  // Поменялись фигуры или настройки — посмотреть, чего ещё не готовили. Звать можно когда угодно
  go() { this.more = true; if (!this.timer && !this.s.hushed) this.later(GAP); }
  forget() { this.did.clear(); if (this.plan) this.plan.return(); this.plan = null; this.go(); } // видеокарта всё забыла
  later(ms) { this.timer = this.s.manual ? 0 : setTimeout(() => this.tick(), ms); }
  get free() { const s = this.s; return performance.now() - (s.touched || 0) > QUIET && !s.lost && !s.show && !s.lens && !s.fingers && !s.moving && !s.anims.size && !s.heft.busy && document.visibilityState !== 'hidden'; }
  tick() { this.timer = 0; if (this.s.hushed) return; const ms = this.free ? this.next() : WAIT; if (ms) this.later(ms); }
  // Один шаг. Возвращает, сколько ждать до следующего; 0 — готово
  next() {
    if (!this.plan) { if (!this.more) return 0; this.more = false; this.what = 'сверка'; this.plan = this.steps(); }
    const t = performance.now(), r = this.plan.next(); this.log.push([this.what, performance.now() - t]); if (!r.done) return r.value || GAP; this.plan = null; return this.more ? GAP : 0;
  }
  async rush() { this.more = true; while (this.next()) await new Promise((r) => setTimeout(r)); } // всё сразу — для проверок

  first(what) { if (this.did.has(what)) return false; this.what = what; this.did.add(what); return true; }
  *steps() {
    const s = this.s, r = s.renderer, kino = s.kino !== 'off' && !s.still, kinds = new Map(); if (s.effects === 'off') return; // не разбиваются — и готовить нечего
    for (const p of s.pieces.values()) kinds.set(p.K.letter, p.K);
    const K = [...kinds.values()][0]; if (!K) return;
    // шейдеры: сперва попросить собрать все, видеокарта делает это сама, рядом; потом нарисовать каждым по разу
    const kit = [['излом', () => new T.Mesh(K.parts[0].geo, K.cut.w)], ['крошка', () => { s.grit.setColorAt(0, TINT); return s.grit; }], ['клубы', () => s.puffs[0]], ...(kino ? [['вспышка', () => s.flash], ['кольцо', () => s.heft.rings[0]], ['трещина', () => s.heft.crack], ['прозрачный камень', () => { const m = this.lend({ K, side: 'w', rest: null }, 'veil'); this.back(m); return new T.Mesh(K.body, m); }]] : [])];
    const todo = kit.filter(([n]) => this.first(n)).map(([n, f]) => [n, f()]);
    for (const [n, m] of todo) { this.what = n; r.compile(m, s.camera, s.scene); yield; }
    for (let i = 0; todo.length && i < 200 && !r.info.programs.every((p) => p.isReady()); i++) { this.what = 'ждём видеокарту'; yield; }
    const soft = []; for (const [n, m] of todo) { const c = m.parent ? m.clone() : m; if (c.isInstancedMesh) c.count = 1; if (c.isSprite || n === 'кольцо') { soft.push(c); continue; } this.what = n; this.draw(c); yield; if (c !== m && c.dispose) c.dispose(); }
    if (soft.length) { this.what = 'дымка'; this.draw(...soft); yield; }
    const n = s.numsFor; if (kino && n && this.first('кайма ' + n[0])) { r.initTexture(s.hall.digits(+n[0], n[1] !== 'w')); yield; } // в кино камера бывает и напротив игрока: цифры на кайме поворачиваются к ней
    for (const [k, K] of kinds) { // каждый вид — за одну перерисовку доски: обломки и обе подвижные статуи
      if (kino && this.first('швы ' + k)) { let t = performance.now(); for (const _ of s.heft.sew(K)) if (performance.now() - t > SLICE) { yield GAP / 3; this.what = 'швы ' + k; t = performance.now(); } yield; }
      const list = []; if (this.first('обломки ' + k)) list.push(...K.parts.map((c) => new T.Mesh(c.geo, [K.mat.w, K.cut.w])));
      for (const side of 'wb') if (K.bend && this.has(k, side) && this.first('подвижная ' + k + side)) { const M = this.moving(K, side); list.push(new T.Mesh(M.geo, M.mat)); }
      if (kino && this.first('плиты')) list.push(new T.Mesh(s.heft.geo, s.hall.board.material));
      if (list.length) { this.draw(...list); yield; }
    }
    if (kino && s.pace.due) yield* this.gauge(kinds);
  }
  has(k, side) { for (const p of this.s.pieces.values()) if (p.K.letter === k && p.side === side) return true; return false; }

  // Обычный кадр доски, а в придачу — list за спиной у камеры: на экране ничего не меняется
  draw(...list) {
    const s = this.s, g = this.low; s.camera.getWorldDirection(AIM); g.position.copy(s.camera.position).addScaledVector(AIM, -BACK);
    for (const m of list) { m.visible = true; m.frustumCulled = false; m.position.set(0, 0, 0); g.add(m); } s.scene.add(g); s.draw(); s.scene.remove(g); g.clear();
  }

  // ---------- замер ----------
  // Сколько стоит этому устройству самый тяжёлый кадр игры; ступень по нему выбирает js/pace.js. Каждый шаг кончается обычным кадром доски, поэтому на экране замера не видно
  *gauge(kinds) {
    const set = this.heavy(kinds), it = this.s.pace.probe((n) => set.draw(n)); let r;
    try { do { this.what = 'замер'; set.on(); try { r = it.next(); } finally { set.off(); } if (!r.done) yield; } while (!r.done); } finally { set.free(); }
  }
  // Миг удара: ферзь разбит у самой камеры, вся расстановка на доске, соседи прозрачны, пыль, вспышка, тени. Собираем рядом с настоящей доской и из тех же фигур: кого на ней нет, заменяет другая
  heavy(kinds) {
    const s = this.s, r = s.renderer, g = new T.Group(), lent = [], any = [...kinds.values()][0], K = (l) => kinds.get(l) || any, cam = new T.PerspectiveCamera(46, s.w / s.h, .3, 90); let was = null, rung = -1, odd = 0;
    const put = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const statue = (k, side, x, z, mat = k.mat[side]) => { const m = put(k.body, mat, x, 0, z); m.rotation.y = side === 'w' ? 0 : Math.PI; if (k.shade) m.customDepthMaterial = k.shade[side]; if (k.cast) { m.onBeforeShadow = (_r, _o, _c, _s, geo) => geo.setDrawRange(k.cast[0], k.cast[1]); m.onAfterShadow = (_r, _o, _c, _s, geo) => geo.setDrawRange(0, k.cast[0]); } };
    for (let i = 0; i < 8; i++) { const x = i - 3.5, l = 'rnbqkbnr'[i], mid = i === 3 || i === 4; if (l !== 'q') statue(K(l), 'w', x, 3.5); statue(K(l), 'b', x, -3.5); if (!mid) { statue(K('p'), 'w', x, 2.5); statue(K('p'), 'b', x, -2.5); } }
    statue(K('q'), 'w', -.5, .3); for (const [side, z] of [['w', .5], ['b', -.5]]) { const k = K('p'), m = this.lend({ K: k, side, rest: null }, 'veil'); m.opacity = .35; lent.push(m); statue(k, side, .5, z, m); }
    for (const c of K('q').parts) { const m = put(c.geo, [K('q').mat.b, K('q').cut.b], c.c.x * 1.35 - .5, c.c.y * 1.35, c.c.z * 1.35 - .5); m.castShadow = c.cast; m.onBeforeShadow = this.outer; m.onAfterShadow = this.whole; }
    const fog = s.puffs.slice(0, 15), haze = (m, k, y, i = 0) => { const c = m.clone(); c.visible = true; c.scale.setScalar(k); c.position.set(-.5 + Math.sin(i * 2.4) * .4, y, -.5 + Math.cos(i * 2.4) * .4); g.add(c); }; fog.forEach((m, i) => haze(m, 1, .2 + .07 * i, i)); haze(s.flash, 1.4, .8);
    const half = Math.max(1.25, .95 / cam.aspect), d = half / Math.tan(23 * Math.PI / 180); cam.position.set(-.5 + Math.sin(1.41) * d, .75 + Math.cos(1.41) * d, -.1); cam.lookAt(-.5, .75, -.1); // как в кино: сбоку от пары, низко
    return {
      on: () => { const hide = [s.marks, ...[...s.all].flatMap((p) => [p.g, p.badge])].filter((x) => x.visible); was = { hide, sharp: s.sharp }; for (const x of hide) x.visible = false; for (const m of fog) m.material.opacity = .2; s.flash.material.opacity = .5; s.sharp = false; rung = -1; s.scene.add(g); },
      draw: (n) => { if (rung !== n) { rung = n; s.rung(n); } r.shadowMap.needsUpdate = !RUNGS[n].lean || !!(odd = 1 - odd); r.render(s.scene, cam); },
      off: () => { s.scene.remove(g); for (const x of was.hide) x.visible = true; for (const m of fog) m.material.opacity = 0; s.flash.material.opacity = 0; s.sharp = was.sharp; s.rung(); r.shadowMap.needsUpdate = true; s.shadows = false; s.draw(); },
      free: () => { for (const m of lent) this.back(m); },
    };
  }
}
