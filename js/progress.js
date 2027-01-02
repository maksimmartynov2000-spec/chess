// Прогресс человека: полки на устройстве и объединение двух устройств. Экрана и сети не касается.
// Полка — всё, что принадлежит одному человеку: текущая партия, законченные партии, прежний счёт и свои настройки (кино, скорость, поворот, разрушение).
// На общем iPad у каждого личного кода своя полка, они не смешиваются. Полка '' — обычная, её ключи без приставки: так лежали сохранения до версии 21.
//   shelves — { v: 1, on: какая открыта, list: [{ id, name }] }, name — имя, которое дал человек: только на этом устройстве
//   game — партия: { v, mode, bot, rate, u, me, moves, over, counted, id, n, t, b }; rate — сила соперника, u — ход отменяли, n — сколько раз её меняло каждое устройство, t — когда меняли, b — когда начали
// Рейтинг человека нигде не хранится: rating считает его заново из законченных партий, поэтому два устройства не разойдутся.
//   past — { v: 1, o: прежний счёт { устройство: { бот: [побед, ничьих, поражений] } }, p: законченные партии (rec в js/app.js) }
//   mine — свои настройки: { t — когда меняли, kino, tempo, spin, marks, wreck }
//   cloud — код и состояние облака (js/cloud-common.js)
// Запись в облаке — { v: 1, g: партия, p, o, s: mine }. Имён, звука, вида доски и экономного режима в ней нет.
import { Chess } from '../lib/chess.js';
import { botById, okRate, LOW } from './bots.js';

export const DOC = 2; // DOC — вид записи в облаке: 2 — с версии 23. Прежние версии не знают новых соперников, поэтому такую запись не трогают, а просят обновиться
export const KEEP = 200; // сколько последних партий хранят ходы; у более старых остаётся итог
const ID = /^[a-z0-9]{6,20}$/, DEV = /^[a-z0-9]{8,32}$/, num = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0), isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
export const newId = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => (x % 36).toString(36)).join('');
const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

// ---------- партия ----------
const cleanClock = (n) => { const o = {}; if (isObj(n)) for (const k of Object.keys(n)) if (DEV.test(k) && num(n[k])) o[k] = num(n[k]); return sorted(o); };
export function readGame(g) { // { game, chess, whole } или null; испорченный хвост отбрасываем, начало партии цело
  if (!isObj(g) || !Array.isArray(g.moves)) return null;
  const chess = new Chess(), ok = [];
  for (const u of g.moves) { try { chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); ok.push(u); } catch (e) { break; } }
  const whole = ok.length === g.moves.length, foe = botById(g.bot);
  return { chess, whole, game: { v: 1, mode: g.mode === 'friend' ? 'friend' : 'bot', bot: foe.id, rate: okRate(g.rate) || foe.rate, u: okRate(g.rate) ? !!g.u : ok.length > 0, me: g.me === 'b' ? 'b' : 'w', moves: ok, over: whole && ['w', 'b', 'd'].includes(g.over) ? g.over : null, counted: !!g.counted, ...(num(g.s) ? { s: num(g.s) } : {}), ...(g.o ? { o: 1 } : {}), id: ID.test(g.id) ? g.id : '', n: cleanClock(g.n), t: num(g.t), b: num(g.b) } };
}
const idle = (g) => !g.moves.length && !g.over;
const ended = (g) => !!g.over || !!(readGame(g) || { chess: new Chess() }).chess.isGameOver();
const maxClock = (a, b) => { const o = { ...a }; for (const k in b) o[k] = Math.max(o[k] || 0, b[k]); return sorted(o); };
function order(a, b) { // какая запись новее: 'a', 'b', 'same' или 'apart' — меняли на обоих устройствах, не зная друг о друге
  let up = false, dn = false; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = (a[k] || 0) - (b[k] || 0); if (d > 0) up = true; if (d < 0) dn = true; }
  return up && dn ? 'apart' : up ? 'a' : dn ? 'b' : 'same';
}
const human = (g, i) => g.mode === 'friend' || (i % 2 === 0) === (g.me === 'w');
// Две записи партии → { g, ask }: ask — выбрать может только человек. От порядка a и b ответ не зависит
export function pickGame(a, b) {
  if (!a || !b) return { g: a || b || null, ask: false };
  const o = order(a.n, b.n); if (o === 'a' || o === 'same') return { g: a, ask: false }; if (o === 'b') return { g: b, ask: false };
  const take = (g) => ({ g: { ...g, n: maxClock(a.n, b.n) }, ask: false }), rank = (g) => [String(g.moves.length).padStart(5, '0'), String(g.t).padStart(15, '0'), g.id, g.moves.join('')].join(), best = () => take(rank(a) > rank(b) ? a : b);
  if (idle(a) || idle(b)) return idle(a) && idle(b) ? best() : take(idle(a) ? b : a);
  if (a.id === b.id) { // одна партия: пропадут ли чьи-то ходы, если взять другую запись; ответ бота — не потеря
    let c = 0; while (c < a.moves.length && a.moves[c] === b.moves[c]) c++;
    const loss = (x, y) => (x.over && !y.over) || x.moves.some((m, i) => i >= c && human(x, i)), la = loss(a, b), lb = loss(b, a);
    return la && lb ? { g: a, ask: true } : la ? take(a) : lb ? take(b) : best();
  }
  const ea = ended(a), eb = ended(b); if (ea || eb) return ea && eb ? take(a.t !== b.t ? (a.t > b.t ? a : b) : a.id > b.id ? a : b) : take(ea ? b : a); // законченная уже лежит среди законченных
  return { g: a, ask: true };
}

// ---------- законченные партии и счёт ----------
const cleanScore = (s) => { const o = {}; if (isObj(s)) for (const k of Object.keys(s).sort()) if (/^[a-z]{2,20}$/.test(k) && Array.isArray(s[k])) { const v = [0, 1, 2].map((i) => num(s[k][i])); if (v.some(Boolean)) o[k] = v; } return o; };
const cleanOld = (o) => { const r = {}; if (isObj(o)) for (const k of Object.keys(o).sort()) if (DEV.test(k)) { const s = cleanScore(o[k]); if (Object.keys(s).length) r[k] = s; } return r; };
const cleanRec = (r) => isObj(r) && ID.test(r.i) && num(r.e) && typeof r.f === 'string' && (r.r === 'w' || r.r === 'b' || r.r === '');
const byTime = (a, b) => a.e - b.e || (a.i < b.i ? -1 : a.i > b.i ? 1 : 0);
const bare = (r) => { const o = { ...r }; delete o.h; return o; };
export const strip = (p, n) => p.map((r, k) => (k < p.length - n && r.h !== undefined ? bare(r) : r));
export function joinRecs(a, b) { // по номерам: одна и та же партия — одна запись, та, что закончена раньше
  const m = new Map(), s = (r) => JSON.stringify(sorted(r));
  for (const r of [...a, ...b]) { const w = m.get(r.i); if (!w || r.e < w.e || (r.e === w.e && ((r.h !== undefined && w.h === undefined) || ((r.h === undefined) === (w.h === undefined) && s(r) > s(w))))) m.set(r.i, r); }
  return strip([...m.values()].sort(byTime), KEEP);
}
export function joinOld(a, b) { // прежний счёт — по устройствам: сколько раз ни входи, числа одного устройства не удвоятся
  const o = cleanOld(a); for (const [d, s] of Object.entries(cleanOld(b))) { const t = o[d] = { ...(o[d] || {}) }; for (const k in s) t[k] = s[k].map((x, i) => Math.max(x, t[k] ? t[k][i] : 0)); }
  return cleanOld(o);
}
export function score(past) {
  const s = {}, add = (k, v) => { s[k] = (s[k] || [0, 0, 0]).map((x, i) => x + v[i]); };
  for (const d of Object.values(past.o)) for (const k in d) add(k, d[k]);
  for (const r of past.p) if (r.m !== 'friend') add(r.f, r.r === '' ? [0, 1, 0] : r.r === r.c ? [1, 0, 0] : [0, 0, 1]);
  return s;
}

// Рейтинг: Глико — чем меньше партий, тем смелее шаг. В счёт идут партии с соперником, в которых известна его сила (q), ход не отменяли (u) и не сдались в самом начале (k — сколько сделано ходов обеими сторонами)
export const CALIB = 5, FIRST = 700;
export const rated = (r) => r.m === 'bot' && okRate(r.q) >= LOW && !r.u && !(r.y === 'resign' && num(r.k) < 10);
export function rating(past) { // → { r, n, sure, by: { номер партии: [было, стало] } }
  const Q = Math.LN10 / 400, g = (d) => 1 / Math.sqrt(1 + 3 * (Q * d / Math.PI) ** 2), G = g(60); let r = FIRST, d = 500, n = 0, row = 0; const by = {}; // d — насколько мы не уверены, row — сколько побед или поражений подряд
  for (const x of past.p) if (rated(x)) {
    const s = x.r === '' ? .5 : x.r === x.c ? 1 : 0; row = s === .5 ? 0 : s ? Math.max(1, row + 1) : Math.min(-1, row - 1); if (n < 12 && Math.abs(row) > 2) d = Math.max(d, 300); // в начале всё в одну сторону — сила далеко, шагаем шире
    const e = 1 / (1 + 10 ** (-G * (r - x.q) / 400)), i = 1 / (d * d) + Q * Q * G * G * e * (1 - e), was = r;
    r = Math.max(100, r + Q / i * G * (s - e)); d = Math.max(65, Math.sqrt(1 / i)); n++; by[x.i] = [Math.round(was), Math.round(r)];
  }
  return { r: Math.round(r), n, sure: n >= CALIB, by };
}

// ---------- свои настройки ----------
const MINE = { kino: ['all', 'hits', 'off'], tempo: ['slow', 'norm', 'fast'], spin: ['on', 'off'], marks: ['off', 'mine', 'all'], wreck: ['on', 'off'] };
export const cleanMine = (m) => { if (!isObj(m)) return null; const o = { t: num(m.t) }; for (const k in MINE) if (MINE[k].includes(m[k])) o[k] = m[k]; return o; };
const joinMine = (a, b) => (!a || !b ? a || b || null : a.t !== b.t ? (a.t > b.t ? a : b) : JSON.stringify(a) >= JSON.stringify(b) ? a : b);

// ---------- полки ----------
const KEYS = ['game', 'past', 'mine', 'cloud', 'notes', 'signs', 'two']; // notes — разборы партий (js/review.js), signs — знаки ходов в партии на доске (js/signs.js), two — друзья и партии на двух экранах (js/pair.js): все три только на этом устройстве
export class Shelves {
  constructor(store) {
    this.store = store; const s = store.get('shelves', null);
    this.list = [{ id: '', name: '' }];
    if (isObj(s) && Array.isArray(s.list)) for (const x of s.list) if (isObj(x) && (x.id === '' || ID.test(x.id))) { const w = { id: x.id, name: String(x.name || '').slice(0, 24) }; if (x.id === '') this.list[0] = w; else this.list.push(w); }
    this.on = isObj(s) && this.list.some((x) => x.id === s.on) ? s.on : '';
  }
  save() { return this.store.set('shelves', { v: 1, on: this.on, list: this.list }); }
  open(id) { this.on = id; return this.save(); } // одна запись: что бы ни случилось посреди неё, открыта либо прежняя полка, либо новая
  add() { const id = newId(6); this.list.push({ id, name: '' }); this.save(); return id; }
  rename(id, name) { const x = this.list.find((q) => q.id === id); if (x) { x.name = String(name).trim().slice(0, 24); this.save(); } }
  drop(id) { // убрать с устройства всё, что на полке; обычная полка остаётся, но пустой
    for (const k of KEYS) this.store.del(this.key(id, k));
    if (id === '') { this.store.del('score'); this.list[0].name = ''; } else this.list = this.list.filter((x) => x.id !== id);
    if (this.on === id) this.on = ''; this.save();
  }
  key(id, k) { return id ? `s-${id}:${k}` : k; }
  get(id, k, d) { return this.store.get(this.key(id, k), d); }
  set(id, k, v) { return this.store.set(this.key(id, k), v); }
  dev() { let d = this.store.get('cldev', null); if (typeof d !== 'string' || !DEV.test(d)) { d = newId(16); this.store.set('cldev', d); } return d; }

  game(id) { // партия с полки, проверенная; у партии до версии 21 нет ни номера, ни счётчика — даём
    const r = readGame(this.get(id, 'game', null)); if (!r) return null;
    if (!r.game.id) { r.game.id = newId(); if (!idle(r.game)) r.game.n = { [this.dev()]: 1 }; this.set(id, 'game', r.game); }
    return r;
  }
  past(id) {
    const p = this.get(id, 'past', null); if (isObj(p)) return { v: 1, o: cleanOld(p.o), p: (Array.isArray(p.p) ? p.p : []).filter(cleanRec) };
    const s = id === '' ? cleanScore(this.store.get('score', null)) : {}, n = { v: 1, o: Object.keys(s).length ? { [this.dev()]: s } : {}, p: [] }; // счёт до версии 21: номеров у тех партий нет, поэтому числа записаны на это устройство
    this.set(id, 'past', n); return n;
  }
  record(id, r) { const p = this.past(id); if (p.p.some((x) => x.i === r.i)) return false; this.set(id, 'past', { v: 1, o: p.o, p: joinRecs(p.p, [r]) }); return true; }
  mine(id) { return cleanMine(this.get(id, 'mine', null)); }
  coded(id) { const c = this.get(id, 'cloud', null); return isObj(c) && !!c.code; }
  empty(id) { const g = this.game(id), p = this.past(id); return (!g || idle(g.game)) && !p.p.length && !Object.keys(p.o).length; }

  // Что хранить в облаке и как объединять — для js/cloud-common.js. hook: { busy, fresh(id), ask(id, партия с другого устройства) }
  own(id, hook) {
    const T = this, local = () => { const g = T.game(id), p = T.past(id); return { g: g ? g.game : null, p: p.p, o: p.o, s: T.mine(id) }; };
    const mix = (d) => { const L = local(), R = d || {}, q = pickGame(L.g, R.g || null); return { L, q, p: joinRecs(L.p, R.p || []), o: joinOld(L.o, R.o || {}), s: joinMine(L.s, R.s || null) }; };
    return {
      app: 'chess', max: 100000, busy: hook.busy, empty: () => T.empty(id), fresh: () => hook.fresh(id),
      get: (k, d) => (k === 'dev' ? T.store.get('cldev', d) : T.get(id, k, d)), set: (k, v) => (k === 'dev' ? T.store.set('cldev', v) : T.set(id, k, v)), del: (k) => T.store.del(T.key(id, k)),
      parse(text) {
        const d = JSON.parse(text); if (!isObj(d) || !(d.v >= 1)) return null; if (d.v > DOC) return 'new';
        const g = d.g ? readGame(d.g) : null; return { ...d, g: g && g.whole && g.game.id ? g.game : null, p: (Array.isArray(d.p) ? d.p : []).filter(cleanRec).sort(byTime), o: cleanOld(d.o), s: cleanMine(d.s) };
      },
      text(d) { // одинаковое содержимое — одинаковый текст; поля, которых эта версия не знает, остаются как были
        const { v, g, p, o, s, ...rest } = d, { id: i, n, t, b, mode, bot, rate, u, me, moves, over, s: tips, o: saw } = g || {};
        return JSON.stringify({ v, g: g ? { id: i, n: sorted(n), t, b, mode, bot, rate, u, me, moves, over, ...(tips ? { s: tips } : {}), ...(saw ? { o: 1 } : {}) } : null, p: p.map(sorted), o, s, ...sorted(rest) });
      },
      join(d) { const m = mix(d); return { ...(d || {}), v: DOC, g: m.q.ask ? d.g : m.q.g && (m.q.g.id && (!idle(m.q.g) || Object.keys(m.q.g.n).length)) ? m.q.g : null, p: m.p, o: m.o, s: m.s }; }, // спросим человека — до ответа в облаке остаётся то, что там было
      take(d) {
        if (!d) return { any: false, full: false };
        const m = mix(d), J = JSON.stringify; let any = false, full = false; const put = (k, v) => { if (T.set(id, k, v) === false) full = true; else any = true; };
        if (m.q.ask) hook.ask(id, d.g); else { hook.ask(id, null); if (m.q.g && m.q.g !== m.L.g && J(m.q.g) !== J(m.L.g)) put('game', { ...m.q.g, counted: m.p.some((r) => r.i === m.q.g.id) || (!!m.L.g && m.L.g.id === m.q.g.id && m.L.g.counted) }); }
        if (J([m.p, m.o]) !== J([m.L.p, m.L.o])) put('past', { v: 1, o: m.o, p: m.p });
        if (m.s && J(m.s) !== J(m.L.s)) put('mine', m.s);
        return { any, full };
      },
      count: (d) => d.p.filter((r) => r.h !== undefined).length, less: (d, n) => ({ ...d, p: strip(d.p, n) })
    };
  }
  // человек выбрал, какую партию продолжить: g — эта или с другого устройства, вторая — other
  settle(id, g, other) { const n = maxClock(g.n, other.n), d = this.dev(); n[d] = (n[d] || 0) + 1; this.set(id, 'game', { ...g, n: sorted(n), counted: this.past(id).p.some((r) => r.i === g.id) }); }
}
