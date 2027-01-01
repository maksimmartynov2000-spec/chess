// Связь двух экранов: один друг — один ключ. Об экране, окнах и сцене этот файл не знает, его проверяет tools/check-two.mjs.
// Главное правило: каждый ответ сервера несёт всё состояние целиком — показываем его, а не то, что думаем сами. Поэтому потерянный ответ, повтор и закрытое приложение ничего не портят.
// Ход сначала записан на устройстве (out), потом отправлен; стираем его, только когда сервер показал, что ход у него есть.
import { Chess } from '../lib/chess.js';

export const TWO_URL = 'https://chess-two.math-trainers.workers.dev/v1/chess';
const PATIENCE = 8000;            // мс: дольше ответа не ждём
const FAST = 2000, SLOW = 10000;  // как часто спрашивать, пока ждём друга: сначала, а через LONG — реже
const LONG = 120000, DAY = 86400000;
const AGAIN = [2000, 4000, 8000, 15000, 30000]; // нет связи — пробуем всё реже
const WRONG = ['move', 'n', 'end', 'long', 'game']; // только с этими ответами сервер отверг сам ход: держать его незачем
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(64))).filter((x) => x < 252).slice(0, 32).map((x) => (x % 36).toString(36)).join(''); // 252 — чтобы все знаки были равновероятны
// Чем кончилась позиция по правилам: 'mate', 'draw' или null. Одинаково у обоих: считает тот же chess.js по тем же ходам
export const endOf = (c) => (c.isCheckmate() ? 'mate' : c.isGameOver() ? 'draw' : null);
export function replay(moves) { // доска после ходов; невозможный ход — null
  const c = new Chess(); for (const u of moves) { try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { return null; } } return c;
}

// f — запись о друге, её хранит приложение: { key, st, pin, till, tag, g, out, hold, did }
//   st — none | open (показываем цифры) | wait (ввели, ждём) | asked (ввели наши) | friends;  g — партия: { no, you, moves, offer, over, why };  out — ход, который ещё не дошёл: { game, n, move, end }
//   hold — до этого времени сервер просил не спрашивать;  did — чем я сам закончил партию: { no, moves, over, why }
// Сервер показывает только последнюю партию, поэтому новую начинает тот, кто НЕ сделал последнего действия в прежней (mayStart): иначе второй не узнал бы, чем она кончилась. Кто закончил — знает это сам (did), даже если ответ потерялся
// o: { url, save() — записать f, change(что) — показать, awake() — приложение на экране, net(есть ли связь) }
export class Two {
  constructor(f, o) { this.f = f; this.o = o; this.url = o.url || TWO_URL; this.on = false; this.line = Promise.resolve(); this.tm = 0; this.fails = 0; this.net = true; this.calm = Date.now(); f.st = f.st || 'none'; }

  // ---------- что видно ----------
  get g() { return this.f.g || null; }
  get moves() { const { g, out } = this.f; return !g ? [] : out && out.game === g.no && out.n === g.moves.length ? [...g.moves, out.move] : g.moves; } // вместе с ходом, который ещё в пути
  get late() { const { g, out } = this.f; return !!(g && out && out.game === g.no); } // ход ещё не дошёл
  get turn() { return this.moves.length % 2 ? 'b' : 'w'; }
  get mine() { const g = this.g; return !!g && !g.over && this.turn === g.you; }
  get mayStart() { // партии ещё не было или закончил её не я: мат и ничья на доске — чей последний ход, сдача — кто сдался, согласие — кто согласился
    const { g, did } = this.f; if (!g) return this.f.st === 'friends'; if (!g.over) return false;
    return g.why === 'resign' ? g.over === g.you : g.why === 'agree' ? !(did && did.no === g.no && did.why === 'agree') : (g.moves.length % 2 ? 'w' : 'b') !== g.you;
  }
  get hold() { const ms = (this.f.hold || 0) - Date.now(); return ms > 0 && ms <= DAY ? ms : 0; } // дольше суток сервер не просит: значит, на устройстве переводили часы

  // ---------- связь ----------
  watch(on) { if (on === this.on) return; this.on = on; clearTimeout(this.tm); this.calm = Date.now(); if (on) this.tick(); }
  poke() { this.calm = Date.now(); this.fails = 0; if (this.on) { clearTimeout(this.tm); this.tick(); } } // вернулись в приложение, появилась сеть — спросить сразу
  get pause() { // сколько ждать до следующего вопроса; 0 — спрашивать не о чем
    const { st, g } = this.f; if (this.fails) return AGAIN[Math.min(this.fails, AGAIN.length) - 1]; if (this.f.out) return FAST;
    const wait = st === 'open' || st === 'wait' || (st === 'friends' && (!g || g.over || !this.mine)); if (st === 'none') return 0;
    return wait && Date.now() - this.calm < LONG ? FAST : SLOW;
  }
  async tick() {
    clearTimeout(this.tm); const run = this.run = (this.run || 0) + 1; if (!this.on) return;
    if (this.o.awake && !this.o.awake()) return; // свернули: вернутся — позовут poke
    try { if (!this.hold) await (this.f.out ? this.flush() : this.ask()); } finally { if (run === this.run && this.on) this.next(); } // ошибка на экране связь не останавливает
  }
  next() { clearTimeout(this.tm); const ms = Math.max(this.hold, this.pause); if (this.on && ms) this.tm = setTimeout(() => this.tick(), ms); }
  ask() { return this.send({ do: 'state', ...(this.f.tag ? { tag: this.f.tag } : {}) }); }
  flush() { const o = this.f.out; return o ? this.send({ do: 'move', game: o.game, n: o.n, move: o.move, ...(o.end ? { end: o.end } : {}) }) : null; }
  // Один запрос за раз, по очереди. Ответ: { ok, error, wait }; error 'net' — не дозвонились, 'hold' — сервер просил подождать
  send(body) { const r = this.line.then(() => this.post(body)); this.line = r.then(() => {}, () => {}); return r; }
  async post(body) {
    if (this.hold) return { ok: 0, error: 'hold', wait: Math.ceil(this.hold / 1000) };
    const { g, out } = this.f, mark = (over, why, moves = g.moves) => { this.f.did = { no: g.no, moves, over, why }; this.o.save(); }; // записано до отправки: ответ может не дойти
    if (g && !g.over && body.game === g.no) { if (body.do === 'resign') mark(g.you === 'w' ? 'b' : 'w', 'resign'); else if (body.do === 'answer' && body.yes && g.offer && g.offer.what === 'draw') mark('d', 'agree'); else if (body.do === 'move' && body.end && out) mark(body.end === 'mate' ? g.you : 'd', body.end, this.moves); }
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), PATIENCE); let r = null;
    try { const a = await fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...body, key: this.f.key }), cache: 'no-store', credentials: 'omit', keepalive: true, signal: ctl.signal }); r = await a.json(); } catch (e) { r = null; } finally { clearTimeout(t); }
    const ok = !!r && typeof r === 'object' && r.error !== 'busy'; this.fails = ok ? 0 : this.fails + 1; if (ok !== this.net) { this.net = ok; if (this.o.net) this.o.net(ok); }
    if (!ok) return { ok: 0, error: r ? 'busy' : 'net' };
    if (r.wait > 0) { this.f.hold = Date.now() + Math.min(r.wait, 86400) * 1000; this.o.save(); }
    if (r.same && this.f.did && !this.g?.over && !this.f.out) { this.f.did = null; this.o.save(); } // ничего не поменялось: моё «сдаюсь» не дошло, партия идёт
    if (r.state) this.take(r); else if (WRONG.includes(r.error) && this.f.out && body.do === 'move') { this.f.out = null; this.o.save(); this.o.change({ lost: true }); } // остальные отказы — «закрыто», «слишком часто», незнакомый ответ — ход не отменяют: он ждёт и уйдёт позже
    return { ok: r.ok, error: r.error, wait: r.wait };
  }
  // Действие человека: не дозвонились — ещё раз. Повтор безопасен: сделанное второй раз не делается, а ответ всё равно покажет, как есть
  async act(body) { this.calm = Date.now(); let r = await this.send(body); for (let i = 0; i < 2 && (r.error === 'net' || r.error === 'busy'); i++) { await nap(700 * (i + 1)); r = await this.send(body); } this.next(); return r; }

  // ---------- что пришло ----------
  take(r) {
    const f = this.f, was = { st: f.st, g: f.g || null, moves: this.moves }, ev = {}; f.st = r.state; f.tag = r.tag; f.pin = r.pin || ''; f.till = r.left ? Date.now() + r.left * 1000 : 0;
    const g = r.game || null; let bad = false;
    if (g) {
      const c = replay(g.moves), theirs = g.n && (g.n % 2 ? 'w' : 'b') !== g.you, end = c && endOf(c), said = g.why === 'mate' || g.why === 'draw' ? g.why : null;
      bad = !c || (said !== end && !(end && g.why)); // ход невозможен или конец партии объявлен неверно
      if (bad && theirs) { f.tag = ''; if (!this.no) { this.no = ev.odd = true; this.send({ do: 'refuse', game: g.no, n: g.n }).then(() => { this.no = false; }); } } // снимаем его у обоих; до ответа показываем доску без него, не дошло — снимем при следующем вопросе
      const l = bad && theirs ? g.moves.slice(0, -1) : g.moves, o = f.out; f.g = { no: g.no, you: g.you, moves: l, offer: bad ? null : g.offer, over: bad ? null : g.over, why: bad ? null : g.why };
      if (o) { const sent = o.game === g.no && g.moves[o.n] === o.move, keep = !sent && o.game === g.no && o.n === l.length && !f.g.over; if (sent) ev.sent = true; if (!keep) { f.out = null; if (!sent) ev.lost = true; } }
    } else { f.g = null; f.out = null; }
    const now = this.moves, same = was.g && g && was.g.no === g.no; // now — с ходом, который в пути
    if (f.did && g) { if (f.did.no === g.no) { if (!f.g.over && !f.out) f.did = null; } else { if (was.g && was.g.no === f.did.no && !was.g.over) { ev.past = f.did; delete ev.lost; } f.did = null; } } // закончил я, ответ не дошёл, а друг уже начал следующую: итог всё равно известен
    if (was.st !== f.st) ev.st = was.st; if (g && !same) ev.fresh = true;
    if (same || (g && now.length)) { const old = same ? was.moves : [], k = old.findIndex((u, i) => now[i] !== u); if (k >= 0) ev.back = old.length - k; if (now.length > (k < 0 ? old.length : k)) ev.add = now.slice(k < 0 ? old.length : k); } // back — сколько ходов снято, add — какие прибавились
    if (g && JSON.stringify(f.g.offer) !== JSON.stringify(same ? was.g.offer : null)) ev.offer = f.g.offer || 'gone'; if (g && f.g.over && !(same && was.g.over)) ev.over = f.g.over;
    if (Object.keys(ev).length) { this.calm = Date.now(); this.o.save(); this.o.change(ev); } else this.o.save();
  }

  // ---------- что делает человек ----------
  invite() { return this.act({ do: 'invite' }); }
  join(pin) { return this.act({ do: 'join', pin }); }
  confirm(yes) { return this.act({ do: 'confirm', yes }); }
  start(me) { if (!this.mayStart) return Promise.resolve({ ok: 0, error: 'turn' }); return this.act({ do: 'start', white: me === 'w' ? 'me' : 'friend', after: this.g ? this.g.no : 0 }); } // 'turn' — начать должен друг: он ещё не видел, чем всё кончилось
  move(move) { // ход уже проверен правилами на доске
    const g = this.g, n = this.moves.length; if (!this.mine || this.f.out) return false; const c = replay([...this.moves, move]); if (!c) return false;
    this.f.out = { game: g.no, n, move, end: endOf(c) }; this.calm = Date.now(); this.fails = 0; this.o.save(); this.tick(); if (!this.on) this.flush(); return true;
  }
  offer(what) { return this.act({ do: 'offer', game: this.g.no, tag: this.f.tag, what }); } // 'draw' | 'undo'
  answer(yes) { return this.act({ do: 'answer', game: this.g.no, tag: this.f.tag, yes }); }
  resign() { return this.act({ do: 'resign', game: this.g.no }); }
  leave() { return this.act({ do: 'leave' }); }
}
