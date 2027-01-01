// Подготовка первого боя: всё, что иначе случилось бы впервые посреди показа. Видеокарта собирает шейдеры боя, получает обломки и подвижные статуи, считаются швы для трещин.
// Запуска не касается: начинается, когда доска уже на экране, и идёт мелкими шагами, пока её никто не трогает. Что-то движется — ждёт.
// Бой раньше подготовки идёт как без неё: недостающее соберётся по дороге. Готовим только тех, кто стоит на доске, и только то, что нужно при нынешних настройках.
import * as T from '../lib/three.js';
const GAP = 50;    // мс между шагами: между ними успевают и касание, и кадр
const WAIT = 300;  // доска занята — спросим снова
const QUIET = 1000; // мс после касания: человек ходит — не мешаем
const SLICE = 6;   // мс: дольше считать подряд нельзя, касание ждать не должно
const BACK = 60;   // настолько за спиной у камеры рисуем: в кадр не попадёт ничего, а видеокарта всё получит
const AIM = new T.Vector3(), TINT = new T.Color(1, 1, 1);

export class Prep {
  // lend, back — запас материалов; moving — подвижная статуя: всё это из js/stage.js
  constructor(stage, { lend, back, moving }) { this.s = stage; Object.assign(this, { lend, back, moving }); this.did = new Set(); this.plan = null; this.timer = 0; this.more = false; this.log = []; this.low = new T.Group(); }

  // Поменялись фигуры или настройки — посмотреть, чего ещё не готовили. Звать можно когда угодно
  go() { this.more = true; if (!this.timer) this.later(GAP); }
  forget() { this.did.clear(); this.plan = null; this.go(); } // видеокарта всё забыла
  later(ms) { this.timer = this.s.manual ? 0 : setTimeout(() => this.tick(), ms); }
  get free() { const s = this.s; return performance.now() - (s.touched || 0) > QUIET && !s.lost && !s.show && !s.lens && !s.fingers && !s.moving && !s.anims.size && !s.heft.busy && document.visibilityState !== 'hidden'; }
  tick() { this.timer = 0; const ms = this.free ? this.next() : WAIT; if (ms) this.later(ms); }
  // Один шаг. Возвращает, сколько ждать до следующего; 0 — готово
  next() {
    if (!this.plan) { if (!this.more) return 0; this.more = false; this.plan = this.steps(); }
    const t = performance.now(), r = this.plan.next(); this.log.push([this.what, performance.now() - t]); if (!r.done) return r.value || GAP; this.plan = null; return this.more ? GAP : 0;
  }
  async rush() { this.more = true; while (this.next()) await new Promise((r) => setTimeout(r)); } // всё сразу — для проверок

  first(what) { this.what = what; if (this.did.has(what)) return false; this.did.add(what); return true; }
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
  }
  has(k, side) { for (const p of this.s.pieces.values()) if (p.K.letter === k && p.side === side) return true; return false; }

  // Обычный кадр доски, а в придачу — list за спиной у камеры: на экране ничего не меняется
  draw(...list) {
    const s = this.s, g = this.low; s.camera.getWorldDirection(AIM); g.position.copy(s.camera.position).addScaledVector(AIM, -BACK);
    for (const m of list) { m.visible = true; m.frustumCulled = false; m.position.set(0, 0, 0); g.add(m); } s.scene.add(g); s.draw(); s.scene.remove(g); g.clear();
  }
}
