// Плавность: на какой ступени рисовать, чтобы это устройство успевало. Ступень выбирает замер в первые секунды, пока доска стоит, дальше за ней следит сама игра: не успевает — ступень ниже, есть запас — выше.
// Сцены не знает: что нарисовать для замера и как поменять ступень, говорит js/stage.js. Человеку ступень видна только в настройках, в строке «Плавность».
//
// Меряем работу, а не частоту кадров: в режиме энергосбережения iPhone сам даёт 30 кадров в секунду, и по частоте быстрый телефон не отличить от слабого.
// Таймера видеокарты в Safari нет (EXT_disjoint_timer_query), поэтому: нарисовали и прочитали одну точку. Чтение ждёт, пока видеокарта всё закончит.

// scale — доля обычной плотности точек, lean — тени вдвое мельче и через кадр, без пыли, лучей и мелкой отделки камня; cost — во сколько раз кадр дешевле полного
export const RUNGS = [{ scale: 1, cost: 1 }, { scale: .86, cost: .83 }, { scale: .72, cost: .69 }, { scale: .72, lean: true, cost: .58 }, { scale: .55, lean: true, cost: .46 }];
const LAST = RUNGS.length - 1;
const FIT = 12;      // мс на рисование кадра: остальное из 16,7 — расчёт обломков, камеры и звука
const LATE = 22;     // мс от кадра до кадра: дольше — не успеваем
const MANY = 45;     // по стольким кадрам судим
const PROBES = 6;    // столько кадров подряд меряем работу, прежде чем понизить ступень
const SPREAD = 2;    // серии замера разошлись сильнее — не верим
const now = () => performance.now(), at = (a, k) => a[Math.min(a.length - 1, Math.floor(a.length * k))], up = (a) => [...a].sort((x, y) => x - y);

export class Pace {
  // finish — дождаться видеокарты; away — страницу свернули или контекст потерян; keep — запомнить на этом устройстве
  constructor({ finish, away = () => false, keep = () => {} }) {
    this.finish = finish; this.away = away; this.keep = keep; this.mode = 'auto'; this.rung = 0; this.next = null; this.mem = null; this.version = 0;
    this.frames = []; this.log = []; this.fights = []; this.fight = null; this.reset();
  }
  // Новая партия: сколько раз понижали и можно ли ещё пробовать выше — считаем заново
  reset() { this.tried = this.risen = this.fell = false; this.ease = 0; this.ask = 0; this.work = []; this.frames.length = 0; this.saver = false; }

  // Заставка: под неё подстраиваемся, чтобы шла ровно, но об устройстве по ней не судим — видеокарта ещё холодная, всё собирается впервые. Кончилась — снова та ступень, что запомнена
  trial(on) { this.loose = on; this.reset(); this.next = !on && this.mode === 'auto' && this.mem ? this.mem.rung : null; }

  // ---------- что запомнено ----------
  // saved: { v: версия, rung, by: 'probe' | 'play', ms: сколько длился кадр замера, bad: сколько партий подряд не успевала }
  recall(saved, version) { this.version = version; const o = saved && Number.isInteger(saved.rung) && saved.rung >= 0 && saved.rung <= LAST ? saved : null; this.mem = o; if (o && this.mode === 'auto') this.rung = o.rung; }
  get due() { const m = this.mem; return this.mode === 'auto' && (!m || m.v !== this.version || m.bad >= 2); } // пора мерить
  note(o) { /* v: 0 — понизили раньше, чем успели померить: замер всё ещё нужен */ this.mem = { v: 0, rung: this.rung, by: 'play', ms: 0, bad: 0, ...this.mem, ...o }; this.keep(this.mem); }
  // Партия кончилась или началась другая
  round() { const m = this.mem; if (this.mode === 'auto' && m && !this.fell && m.bad && this.log.length > MANY * 4) this.note({ bad: 0 }); this.reset(); }

  // auto — ступень по силам устройства, full — всегда полная, lite — прежний экономный режим: им занимается сцена, ступень там не нужна
  set(mode) { this.mode = mode; this.next = null; this.rung = mode === 'auto' && this.mem ? this.mem.rung : 0; this.log.length = 0; this.reset(); }

  // ---------- замер ----------
  // draw(ступень) рисует тяжёлый кадр. Идёт по шагам, серия за серией: между ними успевает касание (js/prep.js). Первый кадр серии не считаем: видеокарта просыпается.
  // Время серии делим на число кадров, берём лучшую. Не вышло — null, и ступень прежняя
  *probe(draw) {
    const run = (r, n) => { draw(r); this.finish(); const t = now(); for (let i = 0; i < n; i++) draw(r); this.finish(); return (now() - t) / n; }, good = (x) => Number.isFinite(x) && x > 0, off = () => this.away() || this.mode !== 'auto'; // off — свернули, или тем временем выбрали другую картинку
    const one = run(0, 1); yield; const n = one > 60 ? 1 : one > 20 ? 2 : 4, L = n === 1 ? [one] : []; while (L.length < 3) { if (off()) return null; L.push(run(0, n)); yield; }
    if (off() || !L.every(good) || Math.max(...L) > Math.min(...L) * SPREAD) return null;
    const ms = Math.min(...L); let rung = RUNGS.findIndex((r) => ms * r.cost <= FIT); if (rung < 0) rung = LAST;
    if (rung && rung < LAST) { const x = run(rung, n); yield; if (off() || !good(x)) return null; if (x > FIT * 1.2) rung++; } // сверяем расчёт с делом
    if (this.mem && this.mem.bad >= 2) rung = Math.max(rung, this.mem.rung); // замер говорит «успеет», а в двух партиях не успевала: верим партиям
    this.rung = rung; this.next = null; this.mem = { v: this.version, rung, by: 'probe', ms: Math.round(ms * 10) / 10, bad: 0 }; this.keep(this.mem); return this.mem;
  }

  // ---------- во время игры ----------
  // ms — от кадра до кадра, пока на доске что-то движется. Возвращает true, если следующие кадры надо мерить целиком (weigh)
  frame(ms) {
    if (ms > 1000) return; if (!this.loose) this.log.push(ms); if (this.log.length > 900) this.log.shift(); if (this.fight) this.fight.push(ms);
    if (this.mode !== 'auto' || ms > 200 || this.ask) return; this.frames.push(ms); if (this.frames.length < MANY) return;
    const m = at(up(this.frames), .6); this.frames.length = 0; this.slow = m > LATE; if (!this.slow) this.saver = false;
    if (this.slow ? this.rung < LAST : this.rung > 0 && !this.tried) { this.ask = PROBES; this.work = []; }
  }
  // Кадр целиком: cpu — сколько заняли расчёт и отправка, all — вместе с видеокартой
  weigh(cpu, all) {
    this.work.push([cpu, all]); if (--this.ask) return; const w = (f) => at(up(this.work.map(f)), .5), busy = w(([c, a]) => Math.max(c, a - c)), whole = w((x) => x[1]); this.work = []; if (this.away() || !(whole > 0)) return;
    if (this.slow) { if ((this.saver = busy <= 14 && whole <= 24)) return; /* кадры редкие, а работа короткая: энергосбережение, устройство ни при чём */ this.ease = 0; this.next = this.rung + 1; if (this.risen) this.tried = true; return; }
    const k = RUNGS[this.rung - 1].cost / RUNGS[this.rung].cost; this.ease = busy * k <= 10 && whole * k <= 15 ? this.ease + 1 : 0; if (this.ease >= 3) { this.ease = 0; this.risen = true; this.next = this.rung - 1; }
  }
  // Ступень меняется, только когда этого не видно: сцена стоит или кадр сменился. Сообщает, что поменялась
  turn() {
    if (this.next === null) return false; const r = this.next, down = r > this.rung; this.next = null; if (r === this.rung || this.mode !== 'auto') return false; this.rung = r; if (this.loose || (this.mem && r === this.mem.rung)) return true;
    const bad = down && !this.fell ? ((this.mem && this.mem.bad) || 0) + 1 : (this.mem && this.mem.bad) || 0; if (down) this.fell = true; this.note({ rung: r, by: 'play', bad }); return true;
  }

  // ---------- для строки в настройках ----------
  battle(on) { if (on) { if (!this.fight && this.fights.length < 5) this.fights.push(this.fight = []); } else this.fight = null; }
  report() {
    const a = up(this.log), f = this.fights[0]; if (a.length < 40) return { rung: this.rung, mem: this.mem, mode: this.mode };
    const fast = at(a, .1), hz = [30, 60, 90, 120].reduce((x, y) => (Math.abs(1000 / y - fast) < Math.abs(1000 / x - fast) ? y : x)); // самые частые кадры — это и есть частота экрана
    return { rung: this.rung, mem: this.mem, mode: this.mode, mid: at(a, .5), low: at(a, .95), top: a[a.length - 1], first: f && f.length > 5 ? Math.max(...f) : 0, hz, saver: this.saver };
  }
}
