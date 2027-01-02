// Знаки ходов во время партии с соперником (настройка «Оценка ходов»). Считает js/marks.js своим движком: соперник, бой и касания его не ждут.
// Знак держится, пока та же сторона не пойдёт снова или пока эту фигуру не взяли: свой зевок видно и после ответа соперника.
import { Watch, Eye } from './marks.js';

export class Signs {
  // app: { level: () => 'off' | 'mine' | 'all' (вдвоём — всегда 'off'), id, moves, over: () => о партии, mine: (полуход) => мой ли он, free: () => ход за человеком, и доска стоит, at: (клетка) => чья там фигура, quiet: () => устройство сейчас не измеряют, show: () => перерисовать метки, hint: () => показали оценку хода соперника, store: { get, set } }
  constructor(app) { this.a = app; this.eye = this.w = this.cut = null; this.id = this.key = ''; this.l = {}; }
  stop() { clearTimeout(this.tm); if (this.cut) this.cut.abort(); if (this.w) this.w.off(); if (this.eye) this.eye.stop(); this.eye = this.w = this.cut = null; this.key = ''; }
  nap() { if (document.hidden) this.stop(); else this.sync(); } // приложение свернули — движок отпускаем целиком, вернулись — заводим снова
  start() { if (!this.eye) { this.eye = new Eye(); this.w = new Watch(this.eye); } }
  // Зовём при каждой перерисовке. Другая партия — другие знаки, ход отменили — его знака нет. Человек думает — заранее смотрим его позицию, одну и ту же — один раз
  sync() {
    const id = this.a.id(), m = this.a.moves(); if (id !== this.id) { const k = this.a.store.get(); this.id = id; this.l = k && k.id === id && k.l ? { ...k.l } : {}; } for (const k in this.l) if (+k >= m.length) delete this.l[k];
    if (this.a.level() === 'off') { if (this.eye) this.stop(); return; } if (!this.a.free() || document.hidden) return;
    clearTimeout(this.tm); if (!this.a.quiet()) { this.tm = setTimeout(() => this.sync(), 800); return; } // идёт замер плавности: лишний расчёт его испортит
    const key = id + m.join(' '); if (key === this.key) return; this.key = key; this.start(); this.w.look([...m]);
  }
  // Ход сделан, он уже в moves. Ответили раньше, чем посчитали, — остаётся что успели: в просмотре партии знак будет всё равно
  async moved() {
    const lv = this.a.level(); if (this.cut) this.cut.abort(); this.cut = null; if (lv === 'off' || document.hidden) return; const m = [...this.a.moves()], ply = m.length - 1, mine = this.a.mine(ply), id = this.a.id(), old = m.slice(0, -1); if (!mine && lv !== 'all') return;
    this.start(); const cut = this.cut = new AbortController(), w = this.w; if (!w.run || w.run.key !== old.join(' ')) w.look(old); this.key = ''; let r = null; try { r = await w.mark(m, cut.signal); } catch (e) { r = null; }
    const now = this.a.moves(); if (id !== this.a.id() || now.slice(0, m.length).join() !== m.join() || w !== this.w) return; // партия уже другая, или ход отменили
    if (r !== null) { if (!mine) this.a.hint(); if (r) { this.l[ply] = r; this.a.store.set({ id, l: this.l }); } this.a.show(); }
    if (this.a.over()) this.stop(); else if (mine && lv === 'all' && now.length === m.length) w.look(m); // теперь его ход: посмотрим, пока он думает
  }
  // [[знак, клетка], …] для доски: последний ход каждой стороны. busy — статуя ещё идёт: её знака пока нет, а на взятую он виден до конца показа
  list(busy) {
    const lv = this.a.level(), m = this.a.moves(), n = m.length; if (lv === 'off') return [];
    return [n - 1, n - 2].filter((i) => i >= 0 && this.l[i] && (lv === 'all' || this.a.mine(i)) && (busy ? i < n - 1 : this.a.at(m[i].slice(2, 4)) === (i % 2 ? 'b' : 'w'))).map((i) => [this.l[i], m[i].slice(2, 4)]);
  }
}
