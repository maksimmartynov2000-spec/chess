// Знаки ходов (js/marks.js): верные ли, одинаковые ли в партии и в просмотре, успевают ли.
// Запуск: node tools/check-marks.mjs — закреплённые случаи, до минуты.
//         node tools/check-marks.mjs 40 [файл с партиями, по умолчанию .work/bots.jsonl] — ещё и сверка на 40 партиях соперников: каждый «??» и «!!» заново на глубине 20.
// SLOW=150 — сколько тысяч позиций в секунду у «телефона» в партии (время меряется узлами, поэтому итог не зависит от загрузки машины), FAST=600 — в просмотре, PART=0/2 — половина партий, OUT=файл — куда складывать (по умолчанию .work/marks.jsonl; посчитанное заново не считается), DEEP=20.
import { MARKS, Eye, Watch, marks, weigh, odds } from '../js/marks.js';
import { review } from '../js/judge.js';
import { Chess } from '../lib/chess.js';
import { make } from './check-bots.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), step = (id) => (id ? MARKS[id].step : 0), sg = (id) => (id === null ? 'не успел' : id ? MARKS[id].sign : 'без знака'), T0 = Date.now();
let fails = 0; const ok = (c, t) => { console.log((c ? '✓ ' : '✗ ') + t); if (!c) fails++; return c; };
// Движок, у которого вместо миллисекунд — узлы: rate тысяч в секунду. ms() — сколько бы это заняло на таком устройстве
async function slow(rate) {
  const e = new Eye(make); await e.start(); const po = e.w.postMessage.bind(e.w), h = e.hear.bind(e); let last = 0, sum = 0; e.w.postMessage = (s) => po(s.startsWith('go ') ? s.replace(/movetime (\d+)/g, (m, x) => `nodes ${Math.round(x * rate)}`) : s);
  e.hear = (l, r) => { const m = / nodes (\d+)/.exec(l); if (m) last = +m[1]; if (l.startsWith('bestmove')) { sum += last; last = 0; } h(l, r); }; e.ms = () => Math.round(sum / rate); e.fresh = () => po('ucinewgame'); return e;
}
const uci = (m) => m.from + m.to + (m.promotion || ''), before = (l, n) => { const c = new Chess(); for (const u of l.slice(0, n)) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return c; }, line = (san) => { const c = new Chess(); return san.split(' ').map((s) => uci(c.move(s))); };
const FISCHER = line('Nf3 Nf6 c4 g6 Nc3 Bg7 d4 O-O Bf4 d5 Qb3 dxc4 Qxc4 c6 e4 Nbd7 Rd1 Nb6 Qc5 Bg4 Bg5 Na4 Qa3 Nxc3 bxc3 Nxe4 Bxe7 Qb6 Bc4 Nxc3 Bc5 Rfe8+ Kf1 Be6'); // «Партия века», Бирн — Фишер, 1956

// ---------- 1. сами правила, без движка ----------
function rules() {
  const START = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', t = (name, want, fen, u, lines, own, o = {}) => { const r = weigh({ c: new Chess(fen), uci: u, lines: lines.map(([x, cp]) => ({ uci: x, cp })), own, ...o }); ok(r.id === want, `${name} — ${sg(want)}${r.id === want ? '' : `, а вышло ${sg(r.id)}`}`); };
  const two = [['f1b5', 0], ['f1c4', 0]], bad = (name, want, best, own, o) => t(name, want, START, 'a2a3', [['f1b5', best], ['f1c4', best]], own, o);
  bad('отнял 4 из ста', '', 0, -53); bad('отнял 5', 'slip', 0, -68); bad('отнял 10', 'error', 0, -136); bad('отнял 20', 'blunder', 0, -283); bad('неточность в первых ходах', '', 0, -68, { ply: 4 }); bad('ошибка в первых ходах', 'error', 0, -136, { ply: 4 });
  bad('было 95, стало 91', '', 1000, 780); bad('был мат, осталось +8', '', 9950, 800); bad('был мат, осталось +5', 'error', 9950, 500); bad('был мат, стало поровну', 'blunder', 9950, 0); bad('и так проиграно', '', -800, -9900); bad('мат себе на ровном месте', 'blunder', 0, -9980);
  t('единственный ход по правилам', '', 'k7/8/1K6/8/8/8/8/7R b - - 0 1', 'a8b8', [['a8b8', -9980]], -9980);
  t('взял в ответ на той же клетке', '', 'r1bqkb1r/ppp2ppp/2n2n2/3P4/8/5N2/PPPP1PPP/RNBQKB1R b KQkq - 0 5', 'f6d5', [['f6d5', 30], ['d8d5', -300]], 30, { prev: { to: 'd5', captured: 'p' } });
  t('ушёл от шаха, а идти почти некуда', '', '6k1/8/8/8/8/8/7P/r5K1 w - - 0 1', 'g1g2', [['g1g2', 0], ['g1f2', -300]], 0);
  t('взял даром', 'best', 'rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 1 3', 'c1g5', [['c1g5', 900], ['g1f3', 100]], 900);
  t('провёл ферзя', 'best', '8/P6k/8/8/8/8/5r2/K7 w - - 0 1', 'a7a8q', [['a7a8q', 600], ['a1b1', -400]], 600);
  t('единственный спокойный ход', 'strong', START, 'f1b5', [['f1b5', 0], ['f1c4', -250]], 0, { ply: 20 }); t('второй чуть хуже', 'best', START, 'f1b5', [['f1b5', 0], ['f1c4', -80]], 0, { ply: 20 }); t('второй не хуже', '', START, 'f1b5', two, 0, { ply: 20 }); t('то же в дебюте', '', START, 'f1b5', [['f1b5', 0], ['f1c4', -250]], 0, { ply: 4 }); t('и второй ход выигрывает', '', START, 'f1b5', [['f1b5', 1000], ['f1c4', 650]], 1000, { ply: 20 });
  // «Партия века», 17… Сe6: ферзь отдан. То же, но чёрным после этого хуже; и ход, который фигуру не отдаёт
  const c = before(FISCHER, 33), fen = c.fen(); t('отдал ферзя и стоит лучше', 'brill', fen, 'g4e6', [['g4e6', 300], ['g4f3', 0]], 300, { ply: 33 }); t('отдал ферзя, но стоит хуже', 'strong', fen, 'g4e6', [['g4e6', -40], ['g4f3', -400]], -40, { ply: 33 }); t('отдал, но и без того было так же', '', fen, 'g4e6', [['g4e6', 300], ['g4f3', 290]], 300, { ply: 33 });
}
rules();

// ---------- 2. очередь вопросов: движок подставной, отвечает, когда скажем ----------
async function queue() {
  const log = [], w = { onmessage: null, postMessage: (s) => { log.push(s); const say = (l) => setTimeout(() => w.onmessage && w.onmessage(l)); if (s === 'uci') say('uciok'); if (s === 'isready') say('readyok'); if (s.startsWith('go ')) w.busy = true; if (s === 'stop' && w.busy) { w.busy = false; for (const [n, u] of [[1, 'e2e4'], [2, 'd2d4'], [3, 'g1f3']]) say(`info depth ${w.depth} multipv ${n} score cp ${30 - n} nodes 10 pv ${u}`); say('bestmove e2e4'); } }, terminate: () => { log.push('конец'); } }, rest = () => new Promise((r) => setTimeout(r, 20));
  const e = new Eye(() => w), s = new Watch(e); w.depth = 14; s.look([]); await rest(); const first = s.mark(['e2e4']); await rest(); ok(await first === '' && log.filter((x) => x.startsWith('go')).length === 1, 'позиция посмотрена заранее — второго вопроса нет');
  s.look(['e2e4']); await rest(); const n = log.length; s.look(['e2e4', 'e7e5']); s.off(); await rest(); ok(log.slice(n).filter((x) => x.startsWith('go')).length === 0 && log.slice(n).filter((x) => x === 'stop').length === 1, 'отменили до своей очереди — вопрос не задан, чужой не остановлен дважды');
  ok(await s.mark(['e2e4', 'e7e5', 'g1f3']) === null, 'позицию заранее не смотрели — null'); s.look(['e2e4']); ok(await s.mark(['d2d4', 'd7d5']) === null, 'смотрели другую позицию — null'); await rest();
  w.depth = 12; const z = log.length; s.look([]); const fast = s.mark(['e2e4']); await rest(); w.postMessage('stop'); ok(await fast === '' && log.slice(z).filter((x) => x.startsWith('go')).join() === 'go depth 12 movetime 700', 'позвали look и сразу mark — один короткий вопрос');
  const cut = new AbortController(); w.depth = 4; s.look([]); await rest(); const late = s.mark(['a2a3'], cut.signal); await rest(); cut.abort(); ok(await late === null, 'ответили раньше, чем досчитали хоть что-то, — null');
  w.depth = 14; s.look([]); await rest(); const held = s.mark(['a2a3']).catch((x) => x.name); await rest(); e.stop(); const k = log.length; ok(await held === 'AbortError' && await rest() === undefined && log.length === k, 'движок остановили посреди счёта — ждать некого, и снова он не включился');
  s.look(['e2e4']); await rest(); ok(log.slice(k).includes('uci') && log.slice(k).some((x) => x.startsWith('go')), 'и после этого работает заново'); s.off(); await rest(); e.stop();
  const g = new AbortController(), m = marks(new Eye(() => w), { moves: ['e2e4', 'e7e5'] }, { signal: g.signal }).catch((x) => x.name); await rest(); g.abort(); ok(await m === 'AbortError', 'просмотр закрыли посреди расчёта — AbortError'); ok((await marks(null, { moves: [] })).length === 0, 'пустая партия — пусто');
}
await queue();

// ---------- 3. сверка на партиях ----------
// Одна партия: live — знаки за игрой (у каждого хода 3 секунды на размышление), quick — человек ходит не думая, done — в просмотре
async function whole(h, a, b) {
  const row = { live: [], quick: [], ms: { live: [], quick: [] } }, side = async (key, think) => { a.fresh(); const w = new Watch(a); for (let i = 0; i < h.length; i++) { w.look(h.slice(0, i)); if (think && w.run) await w.run.job; const t = a.ms(); row[key].push(await w.mark(h.slice(0, i + 1))); row.ms[key].push(a.ms() - t); } };
  await side('live', true); await side('quick', false); b.fresh(); let t = b.ms(); const r = await review(b, { moves: h, me: 'w', mode: 'friend' }); row.ms.review = b.ms() - t; t = b.ms(); row.weak = r.mistakes.map((x) => [x.ply, Math.round(x.loss), x.drop ? 1 : 0]);
  row.done = await marks(b, { moves: h, known: r.mistakes, seen: row.live }); row.ms.done = b.ms() - t; return row;
}
// Правда о ходе: чистая память, глубина 20. → { id — знак по этой глубине, loss, gap, after }
async function truth(e, h, i) {
  const c = before(h, i), D = Number(process.env.DEEP || 20), pv = 3; e.fresh(); const A = await e.think(c.fen(), { depth: D, pv }), x = A.lines.find((l) => l.uci === h[i]) || (e.fresh(), await e.think(c.fen(), { depth: `${D} searchmoves ${h[i]}`, pv: 1 })).lines[0], p = c.history({ verbose: true }).at(-1) || null, r = weigh({ c, uci: h[i], lines: A.lines, own: x.cp, prev: p, ply: i });
  const d = before(h, i), m = d.move({ from: h[i].slice(0, 2), to: h[i].slice(2, 4), promotion: h[i][4] }); return { id: r.id, loss: +r.loss.toFixed(1), gap: +r.gap.toFixed(1), after: +odds(x.cp).toFixed(1), fen: c.fen(), san: m.san, best: A.lines[0].uci, cp: [A.lines[0].cp, x.cp], depth: A.depth };
}
async function long(games, file) {
  const [part, parts] = (process.env.PART || '0/1').split('/').map(Number), out = process.env.OUT || path.join(ROOT, '.work/marks.jsonl'), read = () => (fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []), all = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((g) => g.n >= 24 && g.n <= 160), k = Math.max(1, all.length / games), list = [...new Set(Array.from({ length: games }, (_, i) => all[Math.floor(i * k)]).filter(Boolean))];
  const old = new Set(read().map((x) => x.h)), a = await slow(Number(process.env.SLOW || 150)), b = await slow(Number(process.env.FAST || 600)), e = new Eye(make); await e.start(); e.fresh = () => e.w.postMessage('ucinewgame');
  for (const [n, g] of list.entries()) {
    if (n % parts !== part || old.has(g.h)) continue; const h = g.h.split(' '), row = await whole(h, a, b); row.deep = {}; row.w = g.w; row.b = g.b; row.h = g.h;
    for (let i = 0; i < h.length; i++) { const l = [row.live[i], row.quick[i], row.done[i]], s = l.filter((x) => x !== null).map(step); if (l.some((x) => Math.abs(step(x)) === 3) || Math.max(...s) - Math.min(...s) > 1) row.deep[i] = await truth(e, h, i); }
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.appendFileSync(out, JSON.stringify(row) + '\n'); process.stderr.write(`\r${n + 1} из ${list.length}`);
  }
  for (const x of [a, b, e]) x.stop(); console.log(''); total(read());
}
const avg = (l) => l.reduce((s, x) => s + x, 0) / (l.length || 1), q = (l, k) => [...l].sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * k))] || 0;
function total(R) {
  const ids = Object.keys(MARKS), rate = (s) => Number(s.split(/[@:]/)[1]), group = (r) => (r <= 700 ? 'до 700' : r <= 1300 ? '750–1300' : r <= 1900 ? '1320–1900' : 'от 2000'), T = {}; console.log(`\nПартий ${R.length}, ходов ${R.reduce((s, x) => s + x.done.length, 0)}`);
  for (const x of R) for (const s of ['w', 'b']) { const g = T[group(rate(x[s]))] = T[group(rate(x[s]))] || { n: 0, moves: 0 }; g.n++; x.done.forEach((id, i) => { if ((i % 2 ? 'b' : 'w') !== s) return; g.moves++; if (id) g[id] = (g[id] || 0) + 1; }); }
  console.log('Знаков на партию у одной стороны, в просмотре:'); for (const k of ['до 700', '750–1300', '1320–1900', 'от 2000']) if (T[k]) console.log(`  ${k.padEnd(10)} (${T[k].n}, ходов ${Math.round(T[k].moves / T[k].n)})  ` + ids.map((id) => `${MARKS[id].sign} ${((T[k][id] || 0) / T[k].n).toFixed(2)}`).join('   '));
  for (const [key, name] of [['live', 'за игрой'], ['quick', 'ходит не думая'], ['done', 'в просмотре']]) for (const id of ['blunder', 'brill']) { let n = 0, bad = []; for (const x of R) x[key].forEach((s, i) => { if (s !== id) return; n++; const d = x.deep[i]; if (id === 'blunder' ? d.loss < 20 : d.id !== 'brill') bad.push([id === 'blunder' ? d.loss : `${sg(d.id)}, отрыв ${d.gap}`, d, i]); }); const gross = bad.filter((y) => id !== 'blunder' || y[0] < 10); console.log(`${MARKS[id].sign} ${name}: ${n}, на глубине не подтвердились ${bad.length}${id === 'blunder' ? `, из них глубже меньше 10 — ${gross.length}` : ''}`); for (const [w, d, i] of bad) console.log(`    ${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${d.san}  ${d.fen}  глубже: ${w} (лучший ${d.best}, ${d.cp.join(' → ')})`); }
  for (const [key, name] of [['live', 'за игрой'], ['quick', 'не думая']]) { const M = {}; let n = 0, far = [], none = 0; for (const x of R) x[key].forEach((s, i) => { n++; if (s === null) { none++; return; } const d = Math.abs(step(s) - step(x.done[i])); M[d] = (M[d] || 0) + 1; if (d > 1) far.push([x, i, s]); }); console.log(`${name} против просмотра: одинаково ${M[0] || 0}, на ступень ${M[1] || 0}, дальше ${far.length}; не успели ${none} из ${n}`); for (const [x, i, s] of far) console.log(`    ${sg(s)} → ${sg(x.done[i])}  ${x.deep[i].san}  ${x.deep[i].fen}  на глубине ${sg(x.deep[i].id)}, потеря ${x.deep[i].loss}, отрыв ${x.deep[i].gap}`); const l = R.flatMap((x) => x.ms[key]); console.log(`    знак готов: обычно ${q(l, .5)} мс, в девяти случаях из десяти — до ${q(l, .9)} мс, дольше всего ${q(l, 1)}`); }
  console.log(`просмотр, на партию: разбор ${(avg(R.map((x) => x.ms.review)) / 1000).toFixed(1)} с, знаки ${(avg(R.map((x) => x.ms.done)) / 1000).toFixed(1)} с, самое долгое ${(q(R.map((x) => x.ms.done), 1) / 1000).toFixed(1)} с — при ${process.env.FAST || 600} тысячах позиций в секунду`);
}
const games = Number(process.argv[2]) || 0; if (process.argv[2] === 'total') total(fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))); else if (games) await long(games, process.argv[3] || path.join(ROOT, '.work/bots.jsonl'));
console.log(fails ? `\nНе прошло: ${fails}` : '\nВсё прошло', `— ${((Date.now() - T0) / 1000).toFixed(0)} с`); process.exit(fails ? 1 : 0);
