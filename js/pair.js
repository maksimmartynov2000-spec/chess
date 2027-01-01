// Друзья для игры на двух экранах: кто есть, чья партия на доске, что из неё уже показано, и все окна: знакомство, карточка друга, просьбы, список. Связь с каждым — js/two.js, доска — js/app.js.
// Лежит на полке человека под ключом two и только на этом устройстве: ни имён, ни ключей в облаке нет.
//   two — { v: 1, on: чья партия на доске ('' — обычная партия), l: друзья }
//   друг — { id — номер здесь, name — как его подписал человек, saw: { no, me, b, t, end, l } — что человек видел на доске: номер партии, свой цвет, когда она началась, когда поменялась, показан ли итог, ходы; told — о чём ему уже сказали; era — который раз знакомимся: номера партий на сервере тогда идут сначала; was — номера прежних карточек того же друга, счёт у них общий;
//            key, st, pin, till, tag, g, out, hold, did — ведёт js/two.js }
// Партия с соперником при этом лежит в game нетронутой. Счёт с другом нигде не хранится: номер законченной партии — номер друга, era, x и номер партии на сервере, по нему score и считает. Дважды одна партия не запишется, а имени в записи нет: записи уходят в облако
import { Two, newKey, replay } from './two.js';
import { newId } from './progress.js';

const $ = (q) => document.querySelector(q);

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), num = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0), other = (c) => (c === 'w' ? 'b' : 'w');
const SLOW = 1500, LONG = 120000, DAY = 86400000; // SLOW — ход идёт дольше — часик у клетки; LONG — друг молчит дольше — так и говорим; DAY — ждём дольше: предлагаем позвать заново
export const tidy = (s) => String(s || '').replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20); // имя идёт и в разметку
export const letter = (name) => `<u class="abc">${[...name][0].toUpperCase()}</u>`; // герб друга — первая буква имени
const same = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; }; // сколько первых ходов общие

// ---------- чтение: что бы ни лежало в хранилище, игра откроется ----------
const line = (l) => Array.isArray(l) && l.every((u) => typeof u === 'string') && !!replay(l);
const cleanG = (g) => (isObj(g) && num(g.no) && ['w', 'b'].includes(g.you) && line(g.moves) ? { no: g.no, you: g.you, moves: g.moves, offer: isObj(g.offer) ? g.offer : null, over: ['w', 'b', 'd'].includes(g.over) ? g.over : null, why: g.why || null } : null);
function clean(f) {
  if (!isObj(f) || !/^[a-z0-9]{8}$/.test(f.id) || !/^[a-z0-9]{32}$/.test(f.key)) return null; const g = cleanG(f.g), o = f.out, s = f.saw;
  return { ...f, name: tidy(f.name), tag: g || !f.g ? f.tag || '' : '', g, out: g && isObj(o) && typeof o.move === 'string' && Number.isInteger(o.n) && num(o.game) ? o : null, was: Array.isArray(f.was) ? f.was.filter((x) => /^[a-z0-9]{8}$/.test(x)) : [], did: isObj(f.did) && num(f.did.no) && line(f.did.moves) ? f.did : null, saw: isObj(s) && num(s.no) && line(s.l) ? { no: s.no, me: s.me === 'b' ? 'b' : 'w', b: num(s.b), t: num(s.t), end: !!s.end, l: s.l } : null };
}

// ---------- слова и рисунки ----------
const SIDES = { w: 'белыми', b: 'чёрными' }, MEN = { p: 'Пешка', n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', k: 'Король' };
const NO_NET = 'Нет интернета. Попробуйте ещё раз.', half = (x) => String(x).replace('.5', '½').replace(/^0½/, '½');
const WHY = { net: NO_NET, busy: NO_NET, pin: 'Таких цифр нет. Проверьте и введите ещё раз.' }; // остальное: слишком часто или сервер выключен — он сам говорит, сколько ждать
const why = (r) => WHY[r.error] || (r.wait > 0 && r.wait <= 3600 ? `Подождите ${Math.ceil(r.wait / 60)} мин. и попробуйте ещё раз.` : 'Сейчас не получится. Попробуйте позже.');
const ONE = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="15" y="5" width="18" height="38" rx="4"/><path d="M15 24h18"/><circle cx="24" cy="14.5" r="3.4"/><circle cx="24" cy="33.5" r="3.4"/></svg>', TWO = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="9" width="16" height="30" rx="3.5"/><rect x="29" y="9" width="16" height="30" rx="3.5"/><path d="M21.5 21h5M21.5 27h5"/><circle cx="11" cy="24" r="3.2"/><circle cx="37" cy="24" r="3.2"/></svg>';
const way = (k, pic, t, s) => `<button type="button" class="way" data-p="${k}">${pic}<span><b>${t}</b><em>${s}</em></span></button>`;
const face = (f, c = 'w') => `<span class="face ${c}">${letter(f.name || 'Друг')}</span>`;
const digits = (pin, at = -1) => `<div class="digits">${Array.from({ length: 6 }, (_, i) => `<i class="${pin[i] ? '' : 'no'}${i === at ? ' at' : ''}">${pin[i] || ''}</i>`).join('')}</div>`;
const field = (f) => `<input type="text" id="pairName" maxlength="20" placeholder="Имя друга" aria-label="Имя друга" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" value="${f.name}">`;
const MSG = '<p class="hint p-msg" role="status"></p>', PIN = '<div class="p-or">или</div><button type="button" class="btn sec" data-p="pin">Ввести цифры друга</button>';

// app: { follow() — с другом на доске что-то новое, draw() — поменялась связь, sit(друг) — открыть его партию, gone() — друга больше нет, toast(текст, мс),
//   past(друг, партия) — записать итог, которого сервер уже не покажет, open(окно), free() — человеку не мешаем, ready() — на экране итог или наши окна: новую партию можно открыть сразу, one() — партия на одном экране, fresh() — окно новой партии, hide() — закрыть его, left() — знакомство закрыли, spin() — поворачивается ли доска }
export class Pair {
  constructor(shelves, app) { this.T = shelves; this.app = app; this.links = new Map(); this.sent = this.tm = this.kt = 0; this.wish = this.side = this.pick = this.view = this.msg = this.was = ''; this.typing = this.host = this.busy = false; this.cur = this.rung = this.leaving = this.going = this.joining = null; this.load(); this.bind(); }
  met(f) { return f.st === 'friends' || !!f.saw || !!f.era; } // знакомы: сейчас или раньше
  load() { // открыта полка; у прежней связи молчат, а опоздавший ответ ляжет на свою полку
    for (const t of this.links.values()) t.watch(false); this.links = new Map();
    const d = this.T.get(this.T.on, 'two', null), l = (isObj(d) && Array.isArray(d.l) ? d.l : []).map(clean).filter((f) => f && (this.met(f) || num(f.till) > Date.now())), /* цифры устарели, а друг не пришёл — такая запись не нужна */ f = isObj(d) && l.find((x) => x.id === d.on);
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
  get name() { return this.call(this.pal); }
  call(f) { return (f && f.name) || 'Друг'; }
  gid(f, no) { return `${f.id}${f.era || ''}x${no}`; }
  of(i) { const k = String(i).slice(0, 8); return this.box.l.find((f) => f.id === k || (f.was || []).includes(k)) || null; } // чья это законченная партия
  twins(f) { const k = (x) => x.name.toLowerCase().replace(/ё/g, 'е'); return f.name ? this.box.l.filter((x) => x !== f && x.st === 'none' && this.met(x) && k(x) === k(f)) : []; } // закрытые карточки с тем же именем: это тот же друг
  adopt(f) { // карточка остаётся одна, счёт — общий
    const old = this.twins(f); if (!old.length) return; f.was = [...(f.was || []), ...old.flatMap((x) => [x.id, ...(x.was || [])])]; this.box.l = this.box.l.filter((x) => !old.includes(x)); for (const x of old) { const t = this.links.get(x.id); if (t) t.watch(false); this.links.delete(x.id); } if (old.some((x) => x.id === this.pick)) this.pick = f.id;
  }
  about(f) { // что будет со счётом, если подписать так: строка под именем
    const old = this.twins(f), sum = this.sum([f, ...old]); if (this.view === 'edit') return old.length ? 'Такой друг уже есть. Счёт станет общим.' : ''; if (this.met(f) || old.length) return sum ? `Счёт ${sum} продолжится.` : '';
    if (!this.box.l.some((x) => x !== f && x.st === 'none' && this.met(x))) return ''; return f.name ? 'Счёт начнётся сначала.' : 'Уже играли? Впишите то же имя — счёт продолжится.';
  }
  sit(f) { // f — друг, чья партия теперь на доске, или null
    const was = this.pal; if (was && was !== f) this.link(was).watch(false); this.box.on = f ? f.id : ''; this.wish = ''; this.going = null;
    if (f && !f.saw) this.adopt(f); /* только что познакомились */ if (f) { if (!f.saw || f.saw.no !== f.g.no) f.saw = { no: f.g.no, me: f.g.you, b: Date.now(), t: Date.now(), end: false, l: [] }; this.link(f).watch(true); } this.save();
  }
  board() { // чем открыть доску: тем, что видели в прошлый раз; последний новый ход сыграют уже на глазах
    const f = this.pal, g = f.g, s = f.saw, to = this.link(f).moves;
    return { id: this.gid(f, g.no), no: g.no, me: g.you, moves: same(s.l, to) === to.length ? [...to] : to.slice(0, -1), over: s.end ? this.end(g) : null, b: s.b, t: s.t };
  }
  end(g) { return g.why === 'resign' ? other(g.over) : g.why === 'agree' ? 'd' : null; } // как это пишется в партии: кто сдался или d — согласились на ничью; мат и ничью по правилам видно по ходам
  seen(game) { const f = this.pal; if (!f || !f.saw) return; f.saw = { no: game.no, me: game.me, b: game.b, t: game.t, end: !!game.over, l: [...game.moves] }; this.save(); this.still(); }
  still() { const f = this.pal, ms = f && f.saw ? LONG + 50 - (Date.now() - f.saw.t) : 0; clearTimeout(this.tm); if (ms > 0) this.tm = setTimeout(() => this.app.draw(), ms); } // долгое молчание: строка поменяется сама
  sealed(no) { const g = this.pal && this.pal.g; return !!g && (g.no > no || (g.no === no && !!g.over)); } // итог есть у обоих: только тогда он идёт в счёт
  score(...l) { const s = [0, 0]; for (const r of this.T.past(this.box.sid).p) if (l.includes(this.of(r.i))) { const k = r.r === '' ? .5 : r.r === r.c ? 1 : 0; s[0] += k; s[1] += 1 - k; } return s; }
  sum(l) { const s = this.score(...l); return s[0] + s[1] ? `${half(s[0])}\u00a0:\u00a0${half(s[1])}` : ''; }
  total(f, k) { const s = this.score(f); return `${half(s[0] + (k === undefined ? 0 : k))}\u00a0:\u00a0${half(s[1] + (k === undefined ? 0 : 1 - k))}`; } // k — чем кончилась партия, которой в записях ещё нет

  move(uci) { const t = this.live; if (!t || !t.move(uci)) return false; this.sent = Date.now(); setTimeout(() => this.app.draw(), SLOW + 50); return true; } // записан и уходит; показать — дело доски
  get late() { const t = this.live; return !!t && t.late && (!t.net || Date.now() - this.sent > SLOW); }
  get held() { const t = this.live; return !!t && t.late && t.hold > 0; } // сервер просил подождать: ход уйдёт позже сам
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
    if (ev.past && f.saw && f.saw.no === ev.past.no) this.app.past(f, ev.past); // закончил её я, а ответ не дошёл
    if (ev.fresh && this.going === f) { this.going = null; if (this.app.ready()) { this.app.sit(f); return; } } // ждали эту партию; занят другим — скажем, когда освободится
    if (f === this.leaving) return; if (f !== this.pal && f === this.cur) { this.step(ev); return; } if (f !== this.pal) { if ($('#dlgNew').open && !$('#pairBox').classList.contains('hid')) this.card(); this.knock(); return; }
    if (!f.g) { this.app.gone(); this.app.toast('Друг закрыл эту игру.', 3600); return; }
    if (ev.odd) this.app.toast('Ход не сошёлся, ждём ещё раз.', 3600); if (ev.lost && Object.keys(ev).length === 1) this.app.toast('Ход не принят. Сходите ещё раз.', 3600); // сервер отверг сам ход
    if (ev.offer === 'gone') { if (this.wish && !ev.back && !ev.add && !ev.over) this.app.toast(this.wish === 'undo' ? 'Ход остаётся.' : `${this.name} играет дальше.`, 3000); this.wish = ''; }
    this.app.follow();
  }
  soon(f) { return `Готово. Начнём, когда ${this.call(f)} откроет итог и нажмёт «Сыграть ещё».`; }
  tell(r, f) { if (r.ok || r.error === 'state') return; const x = r.error === 'turn' ? this.soon(f) : why(r), d = [...document.querySelectorAll('dialog[open]')].at(-1), m = d && d.querySelector('.p-msg'); if (m) m.textContent = x; else this.app.toast(x, r.error === 'turn' ? 5000 : 3600); } // state — пока нажимали, партия поменялась: это и так видно на доске
  async ask(what) { const t = this.live; if (!t || t.g.over || t.g.offer) return; this.wish = what; const r = await t.offer(what); if (!r.ok) this.wish = ''; else if (t.g && t.g.offer) this.app.toast(what === 'undo' ? 'Просим вернуть ход.' : 'Предложение отправлено.', 2600); this.tell(r); this.app.draw(); }
  async resign() { const t = this.live; if (t) this.tell(await t.resign()); }
  async play(f, me) { // новая партия: нажали оба разом — она одна, сервер покажет уже начатую
    const t = this.link(f), on = () => f.g && !f.g.over && !(f.out && f.out.end); if (on()) { this.app.sit(f); return; } if (this.going === f && t.mayStart) return; this.going = f; this.app.draw(); // f.out.end — мат уже на доске, но до друга ещё не дошёл
    const r = f.g && !f.g.over ? { error: 'turn' } : await t.start(me); if (this.going !== f) return; if (on()) { this.app.sit(f); return; }
    if (r.error !== 'turn') this.going = null; this.tell(r, f); this.app.draw(); // turn — начинает друг: он ещё не видел, чем всё кончилось. Помним, что человек хочет играть: партия придёт и откроется сама
  }
  quit() { for (const f of this.box.l) if (f.st !== 'none') this.link(f).leave(); this.box.gone = true; } // полку убирают с устройства: друг не должен ждать впустую
  add() { const f = { id: newId(8), key: newKey(), name: '', st: 'none', saw: null }; this.box.l.push(f); this.save(); return f; }

  // ---------- «Вдвоём» в окне новой партии ----------
  get last() { const l = this.box.l.filter((f) => this.met(f)), t = (f) => (f.saw ? f.saw.t : 1); return l.find((f) => f.id === this.pick) || this.pal || l.sort((a, b) => t(b) - t(a))[0] || null; } // чья карточка: кого выбрали или с кем играли последним
  card(first) {
    const el = $('#pairBox'), f = this.last, one = this.app.spin() ? 'Ходите по очереди' : 'По очереди, доска не поворачивается'; if (first) this.side = '';
    if (!f) { el.innerHTML = `<div class="ways">${way('one', ONE, 'На одном экране', one)}${way('two', TWO, 'На двух экранах', 'У каждого свой')}</div>`; return; }
    const g = f.g, on = !!g && !g.over, t = this.link(f), me = on ? g.you : this.side || (g ? other(g.you) : 'w'), s = this.score(f), n = s[0] + s[1];
    const wait = f.saw && g && f.saw.no === g.no && (on ? !t.mine : !t.mayStart) && Date.now() - f.saw.t > DAY, since = wait ? ` Ждём с ${new Date(f.saw.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }).replace(' ', '\u00a0')}.` : '', anew = wait ? '<button type="button" class="btn sec" data-p="renew">Позвать заново</button>' : '';
    const what = f.st !== 'friends' ? '<p class="hint">Связи больше нет. Нужны новые цифры.</p><button type="button" class="btn" data-p="again">Позвать снова</button><button type="button" class="btn sec" data-p="enter">Ввести цифры друга</button>'
      : on ? `<p class="hint">${!f.saw || f.saw.no !== g.no ? `${this.call(f)} зовёт играть. Вы играете ${SIDES[me]}.` : `Партия идёт. ${t.mine ? 'Ваш ход.' : `Ходит ${this.call(f)}.`}${since}`}</p><button type="button" class="btn" data-p="play">${f.saw && f.saw.no === g.no ? 'Продолжить' : 'Играть'}</button>${anew}`
      : g && !t.mayStart ? `<p class="hint">Следующую партию начинает ${this.call(f)}. ${since ? since.trim() : 'Мы сразу скажем.'}</p>${anew}`
      : `<p class="hint">Вы играете</p><div class="seg" role="group" aria-label="За кого играете">${[['w', 'Белые'], ['b', 'Чёрные']].map(([c, x]) => `<button type="button" data-side="${c}" aria-pressed="${c === me}">${x}</button>`).join('')}</div><button type="button" class="btn" data-p="play">Играть</button>`;
    el.innerHTML = `<div class="p-two"><div class="pal">${face(f, other(me))}<span><b>${this.call(f)}</b><em>${n ? `Счёт ${this.total(f)}` : 'Ещё не играли'}</em></span></div><div class="p-what">${what}${MSG}</div><div class="p-small"><button type="button" data-p="list">Другой друг</button><button type="button" data-p="one">На одном экране</button></div></div>`;
    el.dataset.me = me;
  }

  // ---------- знакомство и список друзей: окно #dlgPair ----------
  meet(f, typing = false) { // показать цифры и ждать, пока друг введёт их у себя; typing — сразу ввести цифры друга
    this.cur = f || this.box.l.find((x) => !this.met(x)) || this.add(); this.view = this.msg = this.was = ''; this.typing = typing; this.host = false; this.app.hide();
    this.app.open('#dlgPair'); const t = this.link(this.cur); if (this.cur.st === 'none' && !typing) this.invite(); t.watch(true); this.draw();
  }
  async invite() { const f = this.cur; this.busy = true; this.msg = ''; this.draw(); const r = await this.link(f).invite(); if (this.joining) return; /* тем временем набрали цифры друга: дальше решает join */ this.busy = false; if (f !== this.cur) return; if (!r.ok && f.st === 'none') this.msg = why(r); this.draw(); }
  async join(pin) { // свои цифры могли ещё не прийти — связь спросит по очереди. Поправили, пока проверяли, — следом проверим то, что набрано теперь
    this.msg = 'Проверяем…'; this.draw(); if (this.joining) return; const f = this.cur, my = this.joining = {}; this.busy = true; const r = await this.link(f).join(pin); if (my !== this.joining) return; /* окно закрыли */ this.joining = null; this.busy = false;
    const i = $('#pairPin'), now = i ? i.value : ''; if (!r.ok && now.length === 6 && now !== pin) { this.join(now); return; } this.msg = r.ok || (i && now !== pin) ? '' : why(r); if (r.ok) this.typing = false; else if (i && now === pin) { i.value = ''; this.pinned(); } this.draw();
  }
  async confirm(yes) {
    const f = this.cur; if (this.busy) return; this.busy = this.host = yes; this.msg = ''; this.draw(); const r = await this.link(f).confirm(yes); if (f !== this.cur) return;
    if (!yes && !this.met(f)) { f.name = ''; this.save(); } /* имя незнакомца следующему не достанется */ if (yes && f.st === 'friends') await this.play(f, 'w'); this.busy = false; if (f !== this.cur) return; if (!r.ok) this.msg = why(r); this.draw(); // позвавший — белыми, первая партия сразу
  }
  step(ev) { // у того, с кем знакомимся, что-то поменялось
    const f = this.cur; if (ev.st === 'wait' && f.st === 'none') { this.typing = true; this.msg = 'Друг не подтвердил. Проверьте цифры.'; }
    if (ev.fresh && !this.host && f.name && document.activeElement !== $('#pairName')) { this.app.sit(f); return; } // имени ещё нет или его пишут — не выдёргиваем: появится кнопка
    if (f.st === 'friends' && !f.g) setTimeout(() => this.draw(), 4100); this.since = Date.now(); this.draw();
  }
  screen() { const f = this.cur, st = f && f.st; return this.view || (!f ? 'list' : st === 'asked' || this.host ? 'who' : st === 'wait' || st === 'friends' ? 'wait' : this.typing ? 'pin' : st === 'open' || this.busy ? 'open' : 'old'); }
  draw() {
    const d = $('#dlgPair'), el = $('#pairWin'); if (!d.open) return; const f = this.cur, v = this.screen(), head = (t) => { $('#hPair').textContent = t; };
    if (v !== this.was) {
      this.was = v;
      if (v === 'open') { head('Позвать друга'); el.innerHTML = `<p class="mid">Назовите другу эти цифры</p><div id="pairNum" aria-live="polite"></div><p class="mid"><span class="p-wait">Ждём друга…</span></p>${MSG}${PIN}`; }
      else if (v === 'old') { head('Позвать друга'); el.innerHTML = `<p>Эти цифры больше не действуют.</p><button type="button" class="btn" data-p="digits">Новые цифры</button>${PIN}`; }
      else if (v === 'pin') { head('Цифры друга'); el.innerHTML = `<label class="p-pin"><span id="pairNum"></span><input type="text" id="pairPin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" aria-label="Шесть цифр друга" enterkeyhint="go"></label>${MSG}<p class="hint mid">Друг видит их у себя: «Вдвоём», «На\u00a0двух\u00a0экранах».</p><button type="button" class="btn sec" data-p="mine">Показать мои цифры</button>`; this.pinned(); $('#pairPin').focus(); }
      else if (v === 'wait') { head('Друг нашёлся'); el.innerHTML = `<p>Как подписать друга? Имя увидите только вы.</p>${field(f)}<p class="hint mid p-about"></p><p class="mid"><span class="p-wait">Ждём ответа друга…</span></p><button type="button" class="btn hid" data-p="in">Играть</button>${MSG}<p class="hint mid">Друг появится только на этом устройстве.</p>`; }
      else if (v === 'who') { head('Кто-то ввёл ваши цифры'); el.innerHTML = `<p>Кто это? Имя увидите только вы.</p>${field(f)}<p class="hint mid p-about"></p><button type="button" class="btn" data-p="yes">Это друг, играем</button><button type="button" class="btn sec" data-p="no">Не знаю, кто это</button>${MSG}`; }
      else if (v === 'list') { head('Друзья'); const l = this.box.l.filter((x) => this.met(x)); el.innerHTML = `${l.map((x) => `<div class="p-row"><button type="button" data-f="${x.id}">${face(x)}<b>${this.call(x)}</b></button><button type="button" data-edit="${x.id}" aria-label="Изменить: ${this.call(x)}">Изменить</button></div>`).join('')}<button type="button" class="btn sec" data-p="two">Позвать ещё</button>`; }
      else if (v === 'edit') { head('Имя друга'); el.innerHTML = `${field(f)}<p class="hint mid p-about"></p><button type="button" class="btn" data-p="named">Готово</button>${f.st === 'friends' ? '<button type="button" class="btn sec" data-p="renew">Позвать заново</button>' : ''}<button type="button" class="btn sec" data-p="ask">Убрать друга</button>`; }
      else if (v === 'drop') { head('Убрать друга?'); el.innerHTML = `<p><b>${this.call(f)}</b> пропадёт из списка, начатая партия закончится. Чтобы играть снова, понадобятся новые цифры, счёт начнётся сначала.</p><button type="button" class="btn" data-p="keep">Оставить</button><button type="button" class="btn sec" data-p="drop">Убрать</button>${MSG}`; }
      else if (v === 'renew') { const on = f.g && !f.g.over, n = this.sum([f]); head('Позвать заново?'); el.innerHTML = `<p>Прежняя игра закроется${on ? ', начатая партия в счёт не пойдёт' : ''}.${n ? ` Счёт ${n} останется.` : ''} Другу понадобятся новые цифры.</p><button type="button" class="btn" data-p="leave">Новые цифры</button><button type="button" class="btn sec" data-p="stay">Оставить как есть</button>${MSG}`; }
    }
    if (v === 'open') { const n = $('#pairNum'), h = digits(f.pin || ''); if (n.innerHTML !== h) n.innerHTML = h; }
    if (v === 'old') el.querySelector('p').textContent = this.msg || 'Эти цифры больше не действуют.';
    if (v === 'wait') { const on = !!f.g || (f.st === 'friends' && Date.now() - this.since > 4000); el.querySelector('[data-p=in]').classList.toggle('hid', !on); el.querySelector('.p-wait').parentNode.classList.toggle('hid', on); } // партия уже началась, пока писали имя
    const a = el.querySelector('.p-about'); if (a) a.textContent = this.about(f);
    if (v === 'who' || v === 'drop' || v === 'renew') el.querySelectorAll('button').forEach((b) => { b.disabled = this.busy; });
    const m = el.querySelector('.p-msg'); if (m) m.textContent = this.msg;
  }
  pinned() { const i = $('#pairPin'), v = i.value = i.value.replace(/\D/g, '').slice(0, 6); $('#pairNum').innerHTML = digits(v, v.length); return v; }
  list() { this.cur = this.joining = null; this.view = 'list'; this.was = this.msg = ''; this.busy = false; this.app.hide(); this.app.open('#dlgPair'); this.draw(); }
  named() { this.adopt(this.cur); this.save(); this.list(); this.app.draw(); }
  async part(f) { // закрыть игру у обоих; не вышло — сказать и ничего не менять
    if (f.st === 'none') return true; this.busy = true; this.msg = ''; this.draw(); this.leaving = f; const r = await this.link(f).leave(); this.leaving = null; this.busy = false; if (r.ok || f.st === 'none') { if (this.going === f) this.going = null; return true; } this.msg = why(r); this.draw(); return false;
  }
  async renew() { const f = this.cur; if (this.busy || !(await this.part(f))) return; this.cur = null; if (f === this.pal) this.app.gone(); this.meet(f); } // друг пропал: карточка и счёт остаются, знакомимся по новым цифрам
  async drop() {
    const f = this.cur; if (this.busy || !(await this.part(f))) return;
    const on = f === this.pal; if (on) this.app.gone(); this.box.l = this.box.l.filter((x) => x !== f); this.links.delete(f.id); this.save(); this.cur = null; if (!on && this.last) { this.list(); return; } $('#dlgPair').close(); if (!on) this.app.fresh();
  }
  shut() { // окно закрыли
    const f = this.cur; this.cur = this.joining = null; this.view = this.was = this.msg = ''; this.typing = this.host = this.busy = false; if (!f) return;
    if (f !== this.pal) { this.link(f).watch(false); if (f.st === 'asked') f.told = 'who'; if (f.st === 'none' && !this.met(f)) { this.box.l = this.box.l.filter((x) => x !== f); this.links.delete(f.id); } this.save(); this.app.left(); }
  }

  // ---------- что друг спрашивает: окно #dlgAsk ----------
  get bell() { // о чём сказать: просьба, приглашение, ход в партии, которой нет на доске
    const p = this.pal, t = this.live, key = (g) => `${g.no}.${g.moves.length}.${g.over || ''}`; if (t && !t.g.over && !t.late && t.g.offer && t.g.offer.from !== t.g.you) return { f: p, k: t.g.offer.what, id: `${key(t.g)}.${t.g.offer.what}` };
    if (this.next && p.told !== key(p.g)) return { f: p, k: 'play', id: key(p.g) };
    for (const f of this.box.l) { const g = f.g, s = f.saw; if (f === p) continue; if (f.st === 'asked' && f.told !== 'who') return { f, k: 'who', id: 'who' }; if (f.st !== 'friends' || !g || f.told === key(g)) continue;
      const k = !s || s.no !== g.no ? (g.over ? '' : 'play') : g.over ? ((this.end(g) ? !s.end : s.l.length < g.moves.length) ? 'over' : '') : this.link(f).mine && s.l.length < g.moves.length ? 'turn' : ''; if (k) return { f, k, id: key(g) }; }
    return null;
  }
  knock() {
    clearTimeout(this.kt); const b = this.bell, d = $('#dlgAsk'), old = this.rung; if (d.open && old) { if (b && b.f === old.f && b.id === old.id) return; this.rung = null; d.close(); } // друг передумал или уже сходил
    if (!b) return; if (!this.app.free()) { this.kt = setTimeout(() => this.knock(), 700); return; } if (b.k === 'who') { this.meet(b.f); return; }
    const n = this.call(b.f), g = b.f.g, T = { play: [`${n} зовёт играть`, `Вы играете ${SIDES[g.you]}.`, 'Играть', 'Не сейчас'], turn: [`${n} ждёт вашего хода`, 'Партия с соперником подождёт.', 'К партии', 'Не сейчас'], over: ['Партия закончилась', `${n} ждёт вас у доски.`, 'Посмотреть', 'Не сейчас'], draw: [`${n} предлагает ничью`, 'Партия закончится вничью.', 'Согласиться', 'Играть дальше'], undo: [`${n} просит вернуть ход`, '', 'Вернуть', 'Нет'] }[b.k];
    if (b.k === 'undo') { const k = g.moves.length % 2 === (g.you === 'w' ? 0 : 1) ? 1 : 2, m = replay(g.moves).history({ verbose: true }).at(-k); T[1] = `${MEN[m.piece]} вернётся с ${m.to} на ${m.from}.${k > 1 ? ' Ваш ответ тоже снимется.' : ''}`; }
    $('#askFace').className = `face ${other(g.you)}`; $('#askFace').innerHTML = letter(n); ['#hAsk', '#askText', '#askYes', '#askNo'].forEach((q, i) => { $(q).textContent = T[i]; }); this.rung = b; this.app.open('#dlgAsk');
  }
  async reply(yes) {
    const b = this.rung; this.rung = null; $('#dlgAsk').close(); if (!b) return; if (b.k === 'draw' || b.k === 'undo') { const t = this.live; if (t) this.tell(await t.answer(yes)); return; }
    if (yes) { this.app.sit(b.f); return; } b.f.told = b.id; this.save();
  }

  bind() {
    const box = $('#pairBox'), win = $('#pairWin'), name = () => { const i = $('#pairName'), f = this.cur; if (i && f) { f.name = tidy(i.value); this.save(); const a = win.querySelector('.p-about'); if (a) a.textContent = this.about(f); } };
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return; if (b.dataset.side) { this.side = b.dataset.side; this.card(); return; }
      const k = b.dataset.p, f = this.last; if (k === 'one') this.app.one(); else if (k === 'two') this.meet(); else if (k === 'again') this.meet(f); else if (k === 'enter') this.meet(f, true); else if (k === 'renew') { this.cur = f; this.view = 'renew'; this.was = this.msg = ''; this.app.hide(); this.app.open('#dlgPair'); this.draw(); } else if (k === 'list') this.list(); else if (k === 'play') { b.disabled = true; await this.play(f, box.dataset.me); b.disabled = false; }
    });
    win.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; const k = b.dataset.p, D = b.dataset;
      if (D.f) { this.pick = D.f; $('#dlgPair').close(); this.app.fresh(); } else if (D.edit) { this.cur = this.box.l.find((f) => f.id === D.edit); this.view = 'edit'; this.draw(); }
      else if (k === 'two') this.meet(); else if (k === 'pin') { this.typing = true; this.msg = ''; this.draw(); } else if (k === 'mine') { this.typing = false; this.msg = ''; if (this.cur.st === 'none') this.invite(); this.draw(); } else if (k === 'digits') this.invite();
      else if (k === 'keep') this.list(); else if (k === 'named') this.named(); else if (k === 'renew') { name(); this.view = 'renew'; this.draw(); } else if (k === 'leave') this.renew(); else if (k === 'stay') { $('#dlgPair').close(); this.app.fresh(); } else if (k === 'ask') { name(); this.view = 'drop'; this.draw(); } else if (k === 'drop') this.drop(); else if (k === 'yes' || k === 'no') { name(); this.confirm(k === 'yes'); } else if (k === 'in') { name(); if (this.cur.g) this.app.sit(this.cur); else this.play(this.cur, 'b'); }
    });
    win.addEventListener('input', (e) => { if (e.target.id === 'pairName') name(); else if (e.target.id === 'pairPin') { this.msg = ''; const v = this.pinned(); this.draw(); if (v.length === 6) this.join(v); } });
    win.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.target.id !== 'pairName') return; name(); e.target.blur(); if (this.view === 'edit') this.named(); else if (this.cur.g && !this.host) this.app.sit(this.cur); });
    $('#dlgPair').addEventListener('close', () => { if (!$('#dlgPair').open) this.shut(); }); $('#askYes').onclick = () => this.reply(true); $('#askNo').onclick = () => this.reply(false);
  }
}
