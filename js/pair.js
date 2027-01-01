// Друзья для игры на двух экранах: кто есть, чья партия на доске, что из неё уже показано. Связь с каждым — js/two.js, доска — js/app.js.
// Лежит на полке человека под ключом two и только на этом устройстве: ни имён, ни ключей в облаке нет.
//   two — { v: 1, on: чья партия на доске ('' — обычная партия), l: друзья }
//   друг — { id — номер здесь, name — как его подписал человек, saw: { no, b, t, end, l } — что человек видел на доске: номер партии, когда она началась, когда поменялась, показан ли итог, ходы; era — который раз знакомимся: номера партий на сервере тогда идут сначала;
//            key, st, pin, till, tag, g, out, hold — ведёт js/two.js }
// Партия с соперником при этом лежит в game нетронутой. Счёт с другом нигде не хранится: номер законченной партии — номер друга, era, x и номер партии на сервере, по нему score и считает. Дважды одна партия не запишется, а имени в записи нет: записи уходят в облако
import { Two, newKey, replay } from './two.js';
import { newId } from './progress.js';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), num = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0), other = (c) => (c === 'w' ? 'b' : 'w');
const SLOW = 1500, LONG = 120000; // SLOW — ход идёт дольше — часик у клетки; LONG — друг молчит дольше — так и говорим
export const tidy = (s) => String(s || '').replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20); // имя идёт и в разметку
export const letter = (name) => `<u class="abc">${[...name][0].toUpperCase()}</u>`; // герб друга — первая буква имени
const same = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; }; // сколько первых ходов общие

// ---------- чтение: что бы ни лежало в хранилище, игра откроется ----------
const line = (l) => Array.isArray(l) && l.every((u) => typeof u === 'string') && !!replay(l);
const cleanG = (g) => (isObj(g) && num(g.no) && ['w', 'b'].includes(g.you) && line(g.moves) ? { no: g.no, you: g.you, moves: g.moves, offer: isObj(g.offer) ? g.offer : null, over: ['w', 'b', 'd'].includes(g.over) ? g.over : null, why: g.why || null } : null);
function clean(f) {
  if (!isObj(f) || !/^[a-z0-9]{8}$/.test(f.id) || !/^[a-z0-9]{32}$/.test(f.key)) return null; const g = cleanG(f.g), o = f.out, s = f.saw;
  return { ...f, name: tidy(f.name), tag: g || !f.g ? f.tag || '' : '', g, out: g && isObj(o) && typeof o.move === 'string' && Number.isInteger(o.n) && num(o.game) ? o : null, saw: isObj(s) && num(s.no) && line(s.l) ? { no: s.no, b: num(s.b), t: num(s.t), end: !!s.end, l: s.l } : null };
}

// app: { follow() — с другом на доске что-то новое, draw() — поменялась связь, sit(друг) — открыть его партию, gone() — друг закрыл игру, toast(текст, мс) }
export class Pair {
  constructor(shelves, app) { this.T = shelves; this.app = app; this.links = new Map(); this.sent = this.tm = 0; this.wish = ''; this.going = false; this.load(); }
  load() { // открыта полка; у прежней связи молчат, а опоздавший ответ ляжет на свою полку
    for (const t of this.links.values()) t.watch(false); this.links = new Map();
    const d = this.T.get(this.T.on, 'two', null), l = (isObj(d) && Array.isArray(d.l) ? d.l : []).map(clean).filter(Boolean), f = isObj(d) && l.find((x) => x.id === d.on);
    this.box = { sid: this.T.on, on: f && f.g && f.saw && f.saw.no === f.g.no ? f.id : '', l }; // друг уже начал новую, а её ещё не открывали — на доске пока обычная партия
  }
  save(b = this.box) { if (!b.gone) this.T.set(b.sid, 'two', { v: 1, on: b.on, l: b.l }); }
  link(f) {
    let t = this.links.get(f.id); if (!t) { const b = this.box, mine = (fn) => (x) => { if (b === this.box) fn(x); }; t = new Two(f, { save: () => this.save(b), change: mine((ev) => this.news(f, ev)), awake: () => !document.hidden, net: mine(() => this.app.draw()) }); this.links.set(f.id, t); } return t;
  }

  // ---------- партия на доске ----------
  get pal() { return this.box.on ? this.box.l.find((f) => f.id === this.box.on) || null : null; }
  get live() { const f = this.pal; return f && f.g && f.saw && f.saw.no === f.g.no ? this.link(f) : null; } // связь, если на доске та же партия, что у неё; null — друг уже начал следующую или ушёл
  get next() { const f = this.pal; return f && f.g && f.saw && f.g.no > f.saw.no && !f.g.over ? f.g : null; } // друг зовёт играть ещё
  get name() { const f = this.pal; return (f && f.name) || 'Друг'; }
  gid(f, no) { return `${f.id}${f.era || ''}x${no}`; }
  of(i) { return this.box.l.find((f) => String(i).slice(0, 8) === f.id) || null; } // чья это законченная партия
  sit(f) { // f — друг, чья партия теперь на доске, или null
    const was = this.pal; if (was && was !== f) this.link(was).watch(false); this.box.on = f ? f.id : ''; this.wish = '';
    if (f) { if (!f.saw || f.saw.no !== f.g.no) f.saw = { no: f.g.no, b: Date.now(), t: Date.now(), end: false, l: [] }; this.link(f).watch(true); } this.save();
  }
  board() { // чем открыть доску: тем, что видели в прошлый раз; последний новый ход сыграют уже на глазах
    const f = this.pal, g = f.g, s = f.saw, to = this.link(f).moves;
    return { id: this.gid(f, g.no), no: g.no, me: g.you, moves: same(s.l, to) === to.length ? [...to] : to.slice(0, -1), over: s.end ? this.end(g) : null, b: s.b, t: s.t };
  }
  end(g) { return g.why === 'resign' ? other(g.over) : g.why === 'agree' ? 'd' : null; } // как это пишется в партии: кто сдался или d — согласились на ничью; мат и ничью по правилам видно по ходам
  seen(game) { const f = this.pal; if (!f || !f.saw) return; f.saw = { no: game.no, b: game.b, t: game.t, end: !!game.over, l: [...game.moves] }; this.save(); this.still(); }
  still() { const f = this.pal, ms = f && f.saw ? LONG + 50 - (Date.now() - f.saw.t) : 0; clearTimeout(this.tm); if (ms > 0) this.tm = setTimeout(() => this.app.draw(), ms); } // долгое молчание: строка поменяется сама
  sealed(no) { const g = this.pal && this.pal.g; return !!g && (g.no > no || (g.no === no && !!g.over)); } // итог есть у обоих: только тогда он идёт в счёт
  score(f) { const s = [0, 0]; for (const r of this.T.past(this.box.sid).p) if (this.of(r.i) === f) { const k = r.r === '' ? .5 : r.r === r.c ? 1 : 0; s[0] += k; s[1] += 1 - k; } return s; }

  move(uci) { const t = this.live; if (!t || !t.move(uci)) return false; this.sent = Date.now(); setTimeout(() => this.app.draw(), SLOW + 50); return true; } // записан и уходит; показать — дело доски
  get late() { const t = this.live; return !!t && t.late && (!t.net || Date.now() - this.sent > SLOW); }
  get off() { const t = this.live; return !!t && !t.net; }
  get quiet() { const t = this.live; return !!t && !t.late && !t.g.over && !t.mine && Date.now() - this.pal.saw.t > LONG; }
  get canBack() { const t = this.live; return !!t && !t.g.over && !t.late && !t.g.offer && t.moves.length >= (t.mine ? 2 : 1); }

  // ---------- связь ----------
  wake() { // приложение открыли, вернулись в него или появилась сеть: за партией на доске следим, у остальных спрашиваем один раз
    this.still();
    for (const f of this.box.l) { const t = this.link(f); if (f.id === this.box.on) { if (t.on) t.poke(); else t.watch(true); } else if (f.out) t.flush(); else if (f.st !== 'none' && Date.now() - (t.asked || 0) > 60000) { t.asked = Date.now(); t.ask(); } }
  }
  news(f, ev) {
    if (ev.st && f.st === 'friends' && f.saw) { f.era = (f.era || 0) + 1; f.saw = null; this.save(); } // знакомимся заново
    if (ev.fresh && this.going) { this.going = false; this.app.sit(f); return; }
    if (f !== this.pal) return; if (!f.g) { this.app.gone(); this.app.toast('Друг закрыл эту игру.', 3600); return; }
    if (ev.odd) this.app.toast('Ход не сошёлся, ждём ещё раз.', 3600);
    if (ev.offer === 'gone') { if (this.wish && !ev.back && !ev.add && !ev.over) this.app.toast(this.wish === 'undo' ? 'Ход остаётся.' : `${this.name} играет дальше.`, 3000); this.wish = ''; }
    this.app.follow();
  }
  tell(r) { if (r.ok || r.error === 'state') return; this.app.toast(r.error === 'net' || r.error === 'busy' ? 'Нет интернета. Попробуйте ещё раз.' : 'Сейчас не получится. Попробуйте позже.', 3600); } // state — пока нажимали, партия поменялась: это и так видно на доске
  async ask(what) { const t = this.live; if (!t || t.g.over || t.g.offer) return; this.wish = what; const r = await t.offer(what); if (!r.ok) this.wish = ''; else if (t.g && t.g.offer) this.app.toast(what === 'undo' ? 'Просим вернуть ход.' : 'Предложение ушло.', 2600); this.tell(r); this.app.draw(); }
  async resign() { const t = this.live; if (t) this.tell(await t.resign()); }
  async play(f, me) { // новая партия: нажали оба разом — она одна, сервер покажет уже начатую
    const t = this.link(f); if (this.going) return; if (f.g && !f.g.over) { this.app.sit(f); return; }
    this.going = true; const r = await t.start(me); if (this.going) { this.going = false; if (f.g && !f.g.over) this.app.sit(f); else this.tell(r); }
  }
  quit() { for (const f of this.box.l) if (f.st !== 'none') this.link(f).leave(); this.box.gone = true; } // полку убирают с устройства: друг не должен ждать впустую
  add() { const f = { id: newId(8), key: newKey(), name: '', st: 'none', saw: null }; this.box.l.push(f); this.save(); return f; }
}
