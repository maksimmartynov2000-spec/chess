// Отметки ходов классическими знаками: !! ! ★ ?! ? ??. Экрана не касается; движок (Eye) дают снаружи. Проверка — tools/check-marks.mjs, числа и пороги — docs/marks.md.
// Главное правило: неверный «??» или «!!» хуже, чем никакого. Сомневаемся — знак слабее или ничего.
// mark — знак одного хода по готовым оценкам, Watch — в партии с соперником, marks — вся партия в просмотре.
import { Chess } from '../lib/chess.js';
import { chance, COST, stopped } from './judge.js';
import { Engine } from './bots.js';

// step — ступень: насколько один знак дальше другого. Как часто знаки за игрой и в просмотре расходятся — docs/marks.md
export const MARKS = {
  brill: { sign: '!!', name: 'Блестяще', step: 3 }, strong: { sign: '!', name: 'Сильный ход', step: 2 }, best: { sign: '★', name: 'Лучший ход', step: 1 },
  slip: { sign: '?!', name: 'Неточность', step: -1 }, error: { sign: '?', name: 'Ошибка', step: -2 }, blunder: { sign: '??', name: 'Зевок', step: -3 }
};
const step = (id) => (id ? MARKS[id].step : 0);

// Пороги — в шансах на победу из ста
export const SLIP = 5, ERROR = 10, BLUNDER = 20; // столько отнял ход
export const CLEAR = 35, PROOF = { depth: 18, loss: 24 }, SOLID = 12, WELL = 55; // запас. «!!» — только если после жертвы не меньше WELL, хотя «не хуже» — это 50, и отрыв не меньше ONLY, как у «!», хотя верной жертве хватает GIFT. «??»: CLEAR видно сразу, а меньше — только если на глубине depth осталось не меньше loss; «?» — от SOLID, иначе «?!». Числа — из сверки с глубиной 20 (docs/marks.md)
export const ONLY = 15, GIFT = 10, BEST = 5;     // на столько второй ход хуже лучшего: «сильный», «блестяще», «лучший»
const DONE = 90, EASY = 65, BOOK = 10, GAMBIT = 8;           // выше DONE и ниже 100 − DONE партия решена; остался с EASY — это ещё не зевок; первые BOOK полуходов — дебют, там неточность — от GAMBIT
export const odds = (cp) => chance(Math.max(-1000, Math.min(1000, cp))); // мат и «плюс десять» — одно и то же: выиграно. Поэтому упущенный мат при большом перевесе — не зевок

const uciOf = (m) => m.from + m.to + (m.promotion || ''), go = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), worth = (m) => (m.captured ? COST[m.captured] : 0) + (m.promotion ? COST[m.promotion] - 100 : 0);
// Размен на клетке z: бьют самой дешёвой фигурой, пока выгодно. → сколько возьмёт тот, чей ход, и чем начнёт
function trade(c, z) {
  let b = null; for (const m of c.moves({ verbose: true })) if (m.to === z && m.captured && (!m.promotion || m.promotion === 'q') && (!b || (COST[m.piece] || 5000) < (COST[b.piece] || 5000))) b = m; if (!b) return { v: 0, m: null };
  c.move(b); const v = worth(b) - trade(c, z).v; c.undo(); return v > 0 ? { v, m: b } : { v: 0, m: null };
}
const men = (c, side) => c.board().flat().filter((p) => p && p.color === side && p.type !== 'p' && p.type !== 'k');

// Отдана ли фигура: соперник может взять и останется с лишним, а до хода ей ничего не грозило — или грозило, но её можно было спасти, а её оставили под боем. → { take — чем возьмёт, v } или null
function gift(c, u) {
  const me = c.turn(), f = c.fen().split(' '); if (c.isCheck()) return null; f[1] = me === 'w' ? 'b' : 'w'; f[3] = '-'; const idle = new Chess(f.join(' ')), m = go(c, u), l = men(c, me).map((p) => ({ z: p.square, t: trade(c, p.square) })).map((x) => ({ ...x, v: x.t.v - worth(m) })).filter((x) => x.t.m && x.v >= 200).sort((a, b) => b.v - a.v); c.undo();
  const safe = (z) => c.moves({ verbose: true }).some((x) => { c.move(x); const v = trade(c, x.from === z ? x.to : z).v - worth(x); c.undo(); return v < 100; }), g = l.find((x) => { const z = x.z === m.to ? m.from : x.z; return trade(idle, z).v < 150 || safe(z); }); return g ? { take: uciOf(g.t.m), v: g.v } : null;
}
// Ход, который сделал бы каждый: взял в ответ, ушёл от шаха, когда идти почти некуда
const forced = (m, prev, legal, check) => !!(prev && prev.captured && m.captured && prev.to === m.to) || (check && legal < 4);

// Знак по готовым оценкам. c — позиция до хода (Chess, лучше со всей партией: видно повторения), uci — ход, lines — лучшие ходы [{ uci, cp }] глазами того, кто ходит, от двух, own — оценка самого хода его же глазами, prev — прошлый ход, ply — номер полухода.
// → { id — ключ MARKS или '', loss, gap, gift — верная жертва: отдана фигура, стоишь не хуже, и без неё было бы хуже }
export function weigh({ c, uci, lines, own, prev = null, ply = 99 }) {
  const no = { id: '', loss: 0, gap: 0, gift: null }, legal = c.moves().length; if (legal < 2 || !lines.length || own === undefined || own === null) return no;
  const B = odds(lines[0].cp), A = odds(own), loss = B - A;
  if (loss >= SLIP) {
    let id = loss >= BLUNDER ? 'blunder' : loss >= ERROR ? 'error' : 'slip'; if (A >= DONE || B <= 100 - DONE) id = ''; if (id === 'blunder' && A >= EASY) id = 'error';
    if (loss < GAMBIT && ply < BOOK) id = ''; return { ...no, id, loss }; // пешка за игру в дебюте — ещё не неточность
  }
  const two = lines.find((x) => x.uci !== uci), gap = two ? A - odds(two.cp) : 0, r = { ...no, loss, gap }; if (lines[0].uci !== uci || lines.length < 2 || gap < BEST || B <= 100 - DONE || odds(two.cp) >= 85 || (ply < BOOK && B < 65)) return r;
  const check = c.isCheck(), m = go(c, uci), easy = !!(m.captured || m.promotion) && worth(m) - trade(c, m.to).v >= -50; c.undo(); if (forced(m, prev, legal, check)) return r;
  if (gap >= GIFT && A >= 50) r.gift = gift(c, uci); r.id = r.gift && A >= WELL && gap >= ONLY ? 'brill' : gap >= ONLY && A >= 45 && !easy ? 'strong' : 'best'; return r; // взять даром, разменяться поровну, провести пешку — лучший ход, но не подвиг
}
export const mark = (o) => weigh(o).id;

// ---------- движок ----------
// Тот же движок, но ответ — с последней глубины, которую он досчитал до конца по всем вариантам: остановленный посреди счёта, он иначе отдаёт смесь двух глубин
export class Eye extends Engine {
  hear(l, res) {
    const j = this.job, d = j && typeof l === 'string' && l.startsWith('info ') && l.includes(' pv ') && !/ (upper|lower)bound/.test(l) && / depth (\d+)/.exec(l);
    if (j && typeof l === 'string' && l.startsWith('bestmove')) { const by = j.by || {}, all = Math.max(0, ...Object.values(by).map((x) => x.filter(Boolean).length)), k = Object.keys(by).map(Number).filter((x) => by[x].filter(Boolean).length === all).pop() || 0; this.last = { depth: k, lines: by[k] || [], by }; }
    super.hear(l, res); if (d) { const n = Number((/ multipv (\d+)/.exec(l) || [0, 1])[1]) - 1, by = j.by = j.by || {}; (by[d[1]] = by[d[1]] || [])[n] = j.lines[n]; }
  }
  async think(fen, o) { const r = await super.think(fen, o); return { ...r, ...this.last }; }
  stop() { const j = this.job; this.age = (this.age || 0) + 1; this.turn = null; super.stop(); if (j) j.rej(stopped()); } // кто ждал ответа, узнаёт, что его не будет
}
// Один вопрос. Отменили — останавливаем и отдаём, что успел. Вопросы идут по очереди, «стоп» снимает только свой: до которого очередь не дошла, того и не задаём
async function ask(eye, fen, { depth, pv = 1, ms, only = [] }, signal) {
  const age = eye.age, before = eye.turn, no = { depth: 0, lines: [] }, late = () => !!signal && signal.aborted; let free; eye.turn = new Promise((res) => { free = res; });
  try {
    await before; if (late()) return no; if (age !== eye.age) throw stopped(); await eye.start(); if (late()) return no;
    const cut = () => { if (eye.w) eye.w.postMessage('stop'); }, job = eye.think(fen, { depth: only.length ? `${depth} movetime ${ms} searchmoves ${only.join(' ')}` : depth, pv, ms });
    if (signal) signal.addEventListener('abort', cut, { once: true }); try { return await job; } finally { if (signal) signal.removeEventListener('abort', cut); }
  } finally { free(); }
}
const third = (c, u) => { go(c, u); const r = c.isThreefoldRepetition(); c.undo(); return r; };
const fix = (c, l) => l.map((x) => (third(c, x.uci) ? { ...x, cp: 0 } : x)).sort((a, b) => b.cp - a.cp); // третье повторение — ничья, а движок партию не помнит
const play = (moves) => { const c = new Chess(); for (const u of moves) go(c, u); return c; };
const ended = (c, u) => { go(c, u); const r = c.isCheckmate() ? 'mate' : c.isDraw() || c.isThreefoldRepetition() ? 'draw' : ''; c.undo(); return r; };

const less = (a, b) => (step(a) * step(b) <= 0 ? '' : Math.abs(step(a)) <= Math.abs(step(b)) ? a : b); // два счёта не сошлись — знак слабее, а разошлись в разные стороны — никакого
const proven = (loss, depth) => (loss >= CLEAR && depth >= LATE.depth) || (loss >= PROOF.loss && depth >= PROOF.depth);
// Тот же ход глубже. Плохой — вместе с лучшим, одним вопросом: глубина у них одна. Хороший — заново против всех, а «блестяще» — ещё и если соперник фигуру возьмёт
async function again(eye, o, w, { depth, ms }, signal) {
  const bad = step(w.id) < 0, r = await ask(eye, o.c.fen(), bad ? { depth, pv: 2, ms, only: [o.lines[0].uci, o.uci] } : { depth, pv: 3, ms }, signal), l = fix(o.c, r.lines), own = l.find((x) => x.uci === o.uci); if (r.depth <= o.depth || (!own && bad)) return null;
  const q = weigh({ ...o, lines: l, own: own ? own.cp : -1e4 }); let id = less(w.id, q.id); if (id === 'blunder' && !proven(q.loss, r.depth)) id = 'error'; if (id === 'error' && q.loss < SOLID) id = 'slip'; if (id !== 'brill') return { ...q, id, depth: r.depth };
  const c = o.c; go(c, o.uci); const t = go(c, q.gift.take), a = (await ask(eye, c.fen(), { depth: depth - 2, ms }, signal)).lines[0]; let back = 0; if (a) { const m = go(c, a.uci); back = worth(m) - trade(c, m.to).v; c.undo(); } c.undo(); c.undo();
  if (!a || !t || odds(a.cp) < 50 || back >= q.gift.v) id = 'strong'; return { ...q, id, depth: r.depth }; // тут же отыгранная фигура — ещё не жертва
}

// ---------- в партии с соперником ----------
export const THINK = { depth: 16, ms: 3000 }, LATE = { depth: 12, ms: 700 }, OWN = 500, SURE = { more: 2, ms: 900 }; // пока человек думает; походил сразу; его ход; проверка
// look — пришёл ход человека: пока он думает, смотрим его позицию. mark — он пошёл: знак за доли секунды. Движок — свой, не тот, что у соперника: чужих вопросов не ждём и ему не мешаем.
export class Watch {
  constructor(eye) { this.eye = eye; this.run = null; }
  look(moves) {
    this.off(); const c = play(moves), stop = new AbortController(), key = moves.join(' '); if (c.isGameOver() || c.moves().length < 2) return;
    this.run = { key, c, stop, job: ask(this.eye, c.fen(), { ...THINK, pv: 3 }, stop.signal).catch(() => null) };
  }
  off() { if (this.run) this.run.stop.abort(); this.run = null; }
  // moves — партия вместе с этим ходом; signal — соперник ответил: что успели, то и отдаём. → ключ MARKS, '' — обычный ход, null — не успели
  async mark(moves, signal) {
    const r = this.run, uci = moves.at(-1), eye = this.eye; this.off(); if (!r || r.key !== moves.slice(0, -1).join(' ')) return null;
    let a = await r.job; const { c } = r, fen = c.fen(), end = ended(c, uci), late = () => !!signal && signal.aborted; if (end === 'mate') return 'best';
    if (!a || a.depth < LATE.depth) a = await ask(eye, fen, { ...LATE, pv: 3 }, signal); if (a.depth < 10) return null;
    let depth = a.depth, lines = fix(c, a.lines), own = end ? { cp: 0 } : lines.find((x) => x.uci === uci); // хода нет среди трёх лучших — досчитываем его одного и сравниваем на той глубине, до которой успели: она должна быть у обоих одна
    if (!own) { const q = await ask(eye, fen, { depth, ms: OWN, only: [uci] }, signal); if (q.depth < 10) return null; if (q.depth < depth && a.by[q.depth]) { depth = q.depth; lines = fix(c, a.by[depth]); } own = fix(c, q.lines)[0]; }
    const o = { c, uci, lines, own: own.cp, prev: c.history({ verbose: true }).at(-1) || null, ply: moves.length - 1, depth }, w = weigh(o); if (!w.id && depth < LATE.depth) return null; if (Math.abs(step(w.id)) < 2 || (w.id === 'blunder' && proven(w.loss, depth))) return w.id; // мелко и ничего не видно — это ещё не «обычный ход»
    const soft = { brill: 'strong', strong: 'best', error: 'slip', blunder: 'error' }[w.id]; if (end || late()) return soft; const q = await again(eye, o, w, { depth: w.id === 'blunder' ? Math.max(PROOF.depth, depth + 1) : depth + SURE.more, ms: SURE.ms }, signal).catch(() => null); return q ? q.id : soft; // soft — глубже не посмотрели: знак на ступень слабее
  }
}

// ---------- в просмотре ----------
// Вся партия, обе стороны: сначала ходы из known — их человеку показывают первыми, — потом остальные по порядку. moves — ходы uci, known — mistakes из review (там посчитано глубже), seen — { полуход: знак, который человек видел в партии },
// done — посчитанное в прошлый раз: done[i] — ключ или '', undefined — ещё нет. Такие ходы не считаем, отдаём как есть. onMark(полуход, ключ) — только новые, по мере расчёта, onProgress(0…1) — вместе с готовыми, signal — отмена. → [ключ или '' на каждый полуход]
export async function marks(eye, { moves, known = [], seen = {}, done = [] }, { onMark = () => {}, onProgress = () => {}, signal = null } = {}) {
  const c = play(moves), his = c.history({ verbose: true }), n = moves.length, res = moves.map((u, i) => done[i] ?? undefined), halt = () => { if (signal && signal.aborted) throw stopped(); }, eyed = []; let at = n;
  const to = (i) => { for (; at > i; at--) c.undo(); for (; at < i; at++) go(c, moves[at]); }, look = async (i) => (eyed[i] = eyed[i] || await ask(eye, i < n ? his[i].before : his[n - 1].after, { depth: 12, pv: 3, ms: 600 }, signal)); // позиция перед ходом i; каждую смотрим один раз, в каком бы порядке ни шли
  const first = new Set(known.map((x) => x.ply)), all = moves.map((u, i) => i), list = [...all.filter((i) => first.has(i)), ...all.filter((i) => !first.has(i))].filter((i) => res[i] === undefined); let left = list.length;
  for (const i of list) {
    halt(); to(i); const uci = moves[i], prev = i ? his[i - 1] : null, end = ended(c, uci), weak = known.find((x) => x.ply === i); let id = '';
    if (c.moves().length > 1) {
      const S = await look(i); halt(); const N = end ? null : await look(i + 1); halt();
      if (end === 'mate') id = 'best'; else if (S.lines.length) {
        const lines = fix(c, S.lines), own = end ? 0 : third(c, uci) ? 0 : (lines.find((x) => x.uci === uci) || { cp: N.lines[0] ? -N.lines[0].cp : lines[0].cp }).cp, o = { c, uci, lines, own, prev, ply: i, depth: S.depth }, w = weigh(o); id = w.id;
        if (weak) { id = weak.loss >= BLUNDER && weak.after < EASY ? 'blunder' : weak.loss >= SOLID ? 'error' : 'slip'; w.loss = weak.loss; } const sure = id === 'blunder' && proven(w.loss, o.depth), deep = id === 'blunder' || (!weak && (step(id) < 0 || step(id) > 1 || Math.abs(step(seen[i])) > 1));
        if (!end && !sure && deep) { const q = await again(eye, o, id ? { ...w, id } : { id: seen[i] }, id === 'blunder' ? { depth: PROOF.depth, ms: 2500 } : { depth: 16, ms: id === 'slip' ? 600 : 1200 }, signal); halt(); if (id === 'blunder' && !(q && q.id === 'blunder')) id = weak || !q ? 'error' : q.id; else if (q && !weak) id = q.id; else if (!q && id === 'error' && w.loss < SOLID) id = 'slip'; }
      }
    }
    res[i] = id; onMark(i, id); onProgress(1 - --left / n);
  }
  return res;
}
