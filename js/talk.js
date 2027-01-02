// О чём и когда говорит соперник. Сами слова — в js/people.js. Экрана не касается, движок дают снаружи.
// Главное правило — молчать: размен, шах, взятие пешки проходят без слов. За партию выходит 3–5 реплик вместе с началом и концом (мерит tools/check-talk.mjs).
//   oops — соперник отдал фигуру и не отыграет её; gift — забрал вашу; good — вы нашли единственный сильный ход; sac — отдал нарочно; late — эндшпиль; long — долгая партия
import { Chess } from '../lib/chess.js';
import { chance } from './judge.js';

export const SINCE = 36; // с этой версии соперники — люди. Знакомство, рассказы и «в прошлый раз» считаем только по партиям с ними
export const GAP = 5, MORE = 3; // между репликами — не меньше пяти ходов соперника, и с каждой следующей пауза дольше
export const TALE = 20, WEEK = 7 * 864e5; // партия короче десяти ходов — ещё не повод для рассказа
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 }, other = (c) => (c === 'w' ? 'b' : 'w'), cap = (cp) => Math.max(-1000, Math.min(1000, cp));

// ---------- начало и конец ----------
export const games = (past, id) => past.p.filter((r) => r.m !== 'friend' && r.f === id && r.a >= SINCE); // законченные партии с этим человеком, по порядку
export function hello(past, id, now = Date.now(), rnd = Math.random) {
  const l = games(past, id), r = l[l.length - 1]; if (!r) return 'first'; if (now - r.e >= WEEK) return 'back';
  return r.r === '' || (r.y === 'resign' && r.k < 10) || rnd() < .5 ? 'start' : r.r === r.c ? 'lost' : 'won';
}
export function tale(past, id, game) { const i = games(past, id).filter((r) => r.k >= TALE).findIndex((r) => r.i === game); return i - 1; } // какой по счёту рассказ после этой партии; после первой — никакого (-1)
export const last = (r, me, quick) => (r.win === null ? 'draw' : r.win === me ? (quick ? 'stung' : 'end') : r.key === 'resign' ? 'resign' : quick ? 'swift' : 'win');

// ---------- что случилось на доске ----------
export const men = (fen, c) => { let s = 0; for (const x of fen.split(' ')[0]) { const v = VAL[x.toLowerCase()]; if (v) s += (x < 'a') === (c === 'w') ? v : -v; } return s; }; // на сколько у стороны c фигур больше
function settled(fen, pv, c) { // то же, когда размен закончится: идём по варианту и берём последнюю доску, где дальше не бьют
  const b = new Chess(fen); let s = null;
  for (let i = 0; i < 5 || (s === null && i < 14); i++) { const u = pv[i]; if (!u || !b.get(u.slice(2, 4))) s = men(b.fen(), c); if (!u) break; // бьют без остановки — идём, пока не закончат
    try { b.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; } }
  return s === null ? men(b.fen(), c) : s;
}
const piece = (m, won) => (VAL[m.captured] >= 3 && won >= (VAL[m.captured] === 3 ? 2 : 3) ? won : 0); // фигура за пешку — ещё подарок, ладья за коня — уже размен
// Последним ходом взяли фигуру: правда ли тот, у кого её взяли, остался без неё и ему от этого хуже. h — ходы партии (history из chess.js, verbose). Ответ — сколько потеряно, в пешках; 0 — размен, жертва или не о чем говорить.
// Слабый соперник считает недалеко, и по его расчёту размен похож на потерю, поэтому проверяем отдельно и глубже
export async function lost(engine, h, look = { depth: 12, ms: 350 }) {
  const n = h.length, m = h[n - 1], c = other(m.color); if (!m.captured || VAL[m.captured] < 3 || n < 2) return 0;
  const at = [n - 2, n - 4].filter((i) => i >= 0), from = Math.min(...at.map((i) => men(h[i].before, c))); if (from - men(m.after, c) < 2) return 0; // только что взял столько же сам
  const one = async (fen) => (await engine.think(fen, look)).lines[0], now = await one(m.after); if (!now || chance(now.cp) > 75) return 0; /* и без неё выигрывает: значит, это жертва, или ему уже всё равно */ const gone = piece(m, from - settled(m.after, now.pv, c)); if (!gone) return 0;
  let was = -1e5; for (const i of at) { const l = await one(h[i].before); if (l) was = Math.max(was, l.cp); } return chance(was) - chance(now.cp) >= 10 || cap(was) - cap(now.cp) >= 200 ? gone : 0;
}
// Ход, за который не хвалят: ответить на шах, взять в ответ, забрать то, что стоит без защиты, увести фигуру из-под боя, провести пешку
export function plain(h) {
  const m = h[h.length - 1], p = h[h.length - 2], b = new Chess(m.before), foe = other(m.color); if (h.length < 8 || b.isCheck() || b.moves().length < 6 || m.promotion) return true;
  if (m.captured) return (p && p.captured && p.to === m.to) || VAL[m.captured] >= (VAL[m.piece] || 0) || !new Chess(m.after).attackers(m.to, foe).length;
  const hit = m.piece === 'k' || m.piece === 'p' ? [] : b.attackers(m.from, foe); return hit.length > 0 && (!b.attackers(m.from, m.color).length || hit.some((q) => VAL[b.get(q).type] < VAL[m.piece]));
}
export const ONLY = 15; // второй ход хуже лучшего не меньше чем на столько шансов из ста
export async function good(engine, h, look = { depth: 14, ms: 700, pv: 3 }) { // человек нашёл единственный ход, который держит или выигрывает. Сомневаемся — молчим
  if (plain(h)) return false; const m = h[h.length - 1], r = await engine.think(m.before, look), [a, b] = r.lines; if (!a || !b || a.uci !== m.from + m.to) return false;
  const x = chance(a.cp), y = chance(b.cp); return x >= 45 && y <= 80 && x - y >= ONLY && a.cp < 9000;
}

// ---------- кто и когда ----------
export class Talk {
  constructor() { this.ago = {}; this.clear(); } // ago — что говорили в прошлый раз: две партии подряд с одной фразы не начинаем
  clear(n = 0) { this.said = new Set(); this.spoke = n; this.times = 0; } // spoke — на каком полуходе говорил, times — сколько раз за партию
  line(bot, k, any) { // фраза на случай k: за партию не повторяется. any — сказать надо обязательно
    const all = bot.say[k]; if (!all) return ''; const fresh = all.filter((t) => !this.said.has(t) && t !== this.ago[k]); if (!fresh.length && !any) return '';
    const l = fresh.length ? fresh : all, t = l[Math.floor(Math.random() * l.length)]; this.said.add(t); this.ago[k] = t; return t;
  }
  may(n, big) { if (n < this.spoke) this.spoke = n; return n - this.spoke >= 2 * (big ? 2 : GAP + MORE * this.times); } // ход вернули — пауза от этого не короче
  async heard(bot, h, engine) { // что сказать после хода человека. Спрашивать, когда соперник свой ход уже выбрал: движок один
    const n = h.length, o = this.may(n, true) ? await lost(engine, h) : 0; if (o && (o >= 7 || this.may(n))) return ['oops', o >= 7];
    return this.may(n) && await good(engine, h) ? ['good'] : this.later(bot, h);
  }
  async moved(bot, h, sac, engine) { return !this.may(h.length) ? [] : sac && bot.say.sac ? ['sac'] : await lost(engine, h) ? ['gift'] : this.later(bot, h); } // и после своего; sac — отдал фигуру нарочно (gift от botMove)
  later(bot, h) { // доиграли до эндшпиля; партия затянулась. Каждое — один раз
    const n = h.length, few = (m) => m.after.split(' ')[0].replace(/[^nbrq]/gi, '').length <= 4, one = (k) => bot.say[k] && !bot.say[k].some((t) => this.said.has(t)); let i = n; while (i > 0 && few(h[i - 1])) i--;
    return i < n && n - i <= 16 && one('late') ? ['late'] : n >= 90 && n <= 120 && one('long') ? ['long'] : [];
  }
  // Фраза или '' — промолчал
  say(bot, n, k, big = false) { if (!k || !this.may(n, big)) return ''; const t = this.line(bot, k); if (t) { this.spoke = n; this.times++; } return t; }
}
