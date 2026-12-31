// Сила соперников: турнир настоящим движком. По всем партиям считается рейтинг каждого, опора — сам Stockfish с ограничением силы (UCI_Elo, от 1320).
// Запуск: node tools/check-bots.mjs [минут, по умолчанию 1] [new — начать заново]. Партии копятся в .work/bots.jsonl: одна минута даёт грубую оценку, для точной нужно минут двадцать.
// Соседи (разница 200) должны различаться: старший набирает около 75 %. Поправить силу — поле skill в js/bots.js, потом new.
// Окончания отдельно: START=end node tools/check-bots.mjs 3 — партии из равных окончаний, свой файл .work/bots-end.jsonl: слабый не должен играть их как мастер, а сильный — проваливаться.
// Свои пары: node tools/check-bots.mjs 1 moh@1000/sf:1320 — герой@сила, герой#умение или sf:сила.
import { Chess } from '../lib/chess.js';
import { BOTS, Engine, botMove, botById, skillOf } from '../js/bots.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const ME = fileURLToPath(import.meta.url), FILE = fileURLToPath(new URL('../engine/stockfish-19-lite-single.js', import.meta.url)), END = process.env.START === 'end', OUT = process.env.OUT || fileURLToPath(new URL(`../.work/bots${END ? '-end' : ''}.jsonl`, import.meta.url));
const ENDS = [ // равные окончания: пешечные, с конями и слонами, ладейные, ферзевое
  '8/pp3kpp/8/8/8/8/PP3KPP/8 w - - 0 30',
  '8/1pp2kpp/p7/8/8/P7/1PP2KPP/8 w - - 0 30',
  '4k3/ppp2ppp/8/8/8/8/PPP2PPP/4K3 w - - 0 30',
  '4k3/pp3ppp/4p3/8/8/4P3/PP3PPP/4K3 b - - 0 30',
  '4k3/pp3ppp/4pn2/8/8/4PN2/PP3PPP/4K3 w - - 0 30',
  '4k1b1/pp3ppp/4p3/8/8/4P3/PP2BPPP/4K3 w - - 0 30',
  '4k3/pp1b1ppp/4p3/8/8/4P3/PPN2PPP/4K3 w - - 0 30',
  '4k3/ppn2ppp/4p3/8/8/4P3/PP2BPPP/4K3 w - - 0 30',
  '2r2rk1/pp3ppp/4p3/8/8/4P3/PP3PPP/2R2RK1 w - - 0 30',
  '6k1/8/3p2pp/3r4/1R3P1P/6P1/6K1/8 w - - 0 47',
  '8/4kp2/4p3/1rp4p/4P2P/8/P3K1P1/2R5 w - - 0 38',
  '5k2/1pp4p/8/2Pp4/1p1P4/P5P1/3r3P/R5K1 w - - 0 29',
  '6k1/6p1/p3r3/1p2P2p/7P/4R1P1/P5K1/8 b - - 0 43'
];
export const make = () => { // тот же движок, но в node: строки туда и обратно
  const c = spawn(process.execPath, [FILE], { stdio: ['pipe', 'pipe', 'ignore'] }), w = { postMessage: (s) => c.stdin.write(s + '\n'), terminate: () => c.kill(), onmessage: null }; let b = '';
  c.stdout.on('data', (d) => { b += d; const l = b.split('\n'); b = l.pop(); l.forEach((x) => w.onmessage && w.onmessage(x.trim())); }); return w;
};
const parse = (s) => { if (s.startsWith('sf:')) return { n: s, elo: +s.slice(3) }; const [id, v] = s.split(/[@#]/), bot = botById(id); return s.includes('#') ? { n: s, bot: { ...bot, skill: +v }, rate: bot.rate } : { n: s, bot, rate: +v || bot.rate }; };
const level = (elo) => { const x = (elo - 1320) / 1870; return Math.max(0, Math.min(19, ((37.2473 * x - 40.8525) * x + 22.2943) * x - .311438)); }; // так Stockfish переводит UCI_Elo в глубину, на которой выбирает ход

async function play(sec, pairs) {
  const T = Date.now(), e = new Engine(make); await e.start();
  const move = async (p, c) => {
    if (p.bot) return (await botMove(e, p.bot, c, p.rate)).uci;
    e.w.postMessage('setoption name UCI_LimitStrength value true'); e.w.postMessage('setoption name UCI_Elo value ' + p.elo);
    const r = await e.think(c.fen(), { depth: 2 + Math.ceil(level(p.elo)) }); e.w.postMessage('setoption name UCI_LimitStrength value false'); return r.best;
  };
  while (Date.now() - T < sec * 1000) { // следующая — пара, где сыграно меньше всего
    const had = {}; if (fs.existsSync(OUT)) for (const x of fs.readFileSync(OUT, 'utf8').split('\n')) if (x) { const g = JSON.parse(x), k = [g.w, g.b].sort().join(); had[k] = (had[k] || 0) + 1; }
    const few = (p) => (had[p.split('/').sort().join()] || 0) + Math.random(), next = pairs.map((p) => [few(p), p]).sort((x, y) => x[0] - y[0])[0][1];
    const [a, b] = next.split('/').map(parse), w = Math.random() < .5 ? a : b, k = w === a ? b : a, c = END ? new Chess(ENDS[Math.floor(Math.random() * ENDS.length)]) : new Chess(), slow = { w: 0, b: 0 }; let n = 0;
    while (!c.isGameOver() && n < 260 && Date.now() - T < sec * 1000 + 12000) { const t = Date.now(), s = c.turn(), u = await move(s === 'w' ? w : k, c); slow[s] = Math.max(slow[s], Date.now() - t); c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); n++; }
    if (!c.isGameOver() && n < 260) break; // время вышло — недоигранную не считаем
    fs.appendFileSync(OUT, JSON.stringify({ w: w.n, b: k.n, r: c.isCheckmate() ? (c.turn() === 'w' ? 0 : 1) : .5, n, t: [slow.w, slow.b], y: c.isCheckmate() ? 'мат' : c.isStalemate() ? 'пат' : c.isThreefoldRepetition() ? 'повторение' : c.isDrawByFiftyMoves() ? '50 ходов' : c.isInsufficientMaterial() ? 'мало фигур' : 'долго', h: c.history({ verbose: true }).map((m) => m.lan).join(' ') }) + '\n');
  }
  e.stop();
}

export function fit(games) { // рейтинги, при которых такие итоги вероятнее всего; белым — 25 пунктов
  const R = {}, info = {}, E = (d) => 1 / (1 + 10 ** (-d / 400)), G = {}; for (const x of games) for (const n of [x.w, x.b]) { const p = parse(n); R[n] = p.elo || p.rate; }
  const S = { ...R };
  const anchor = Object.keys(R).filter((n) => n.startsWith('sf:')), base = anchor.length ? anchor : [Object.keys(R)[0]];
  for (let it = 0; it < 3000; it++) { for (const n in R) { G[n] = (S[n] - R[n]) / 400 ** 2 * 174; info[n] = (174 / 400) ** 2; } // слабая поправка к задуманной силе: без неё у пары партий 3:0 рейтинг уходит в бесконечность
    for (const x of games) { const e = E(R[x.w] - R[x.b] + 25), s = x.r - e, v = e * (1 - e); G[x.w] += s; G[x.b] -= s; info[x.w] += v; info[x.b] += v; } for (const n in R) if (!base.includes(n)) R[n] += Math.max(-30, Math.min(30, G[n] / info[n] * 87)); }
  return Object.fromEntries(Object.keys(R).map((n) => [n, { r: Math.round(R[n]), s: base.includes(n) ? 0 : Math.round(174 / Math.sqrt(info[n])) }]));
}

if (process.argv[2] === 'worker') { await play(+process.argv[3], process.argv.slice(4)); process.exit(0); }
if (process.argv[1] === ME) {
  const a = process.argv.slice(2), min = Number(a[0]) || (a[0] === '0' ? 0 : 1), own = a.filter((x) => x.includes('/')); fs.mkdirSync(fileURLToPath(new URL('../.work', import.meta.url)), { recursive: true }); if (a.includes('new')) fs.rmSync(OUT, { force: true });
  const B = BOTS.map((b) => `${b.id}@${b.rate}`), box = []; B.forEach((b, i) => { if (i) box.push(`${B[i - 1]}/${b}`); if (i > 1) box.push(`${B[i - 2]}/${b}`); const r = BOTS[i].rate; if (r >= 1000) box.push(`${b}/sf:${Math.max(1320, r)}`); if (r >= 1400) box.push(`${b}/sf:${Math.max(1320, r - 150)}`); });
  const jobs = own.length ? [own, own, own] : [box, box, box]; // три потока: четвёртое ядро — машине
  if (min) await Promise.all(jobs.map((p) => new Promise((r) => spawn(process.execPath, [ME, 'worker', String(min * 60 - 8), ...p], { stdio: 'inherit' }).on('exit', r))));
  const games = fs.readFileSync(OUT, 'utf8').trim().split('\n').map((x) => JSON.parse(x)), F = fit(games), pair = {}, why = {}; let bad = 0;
  for (const [n, f] of Object.entries(F).sort((x, y) => x[1].r - y[1].r)) { const p = parse(n), off = p.bot && n.includes('@') ? f.r - p.rate : 0, no = Math.abs(off) > 60 + 2 * f.s; if (no) bad++; console.log(`${p.elo ? '  опора' : no ? '✗ мимо ' : '✓      '} ${n.padEnd(16)} ${f.r}${f.s ? ' ±' + f.s : ''}${off ? `, отличие ${off > 0 ? '+' : ''}${off}` : ''}`); }
  for (const x of games) { const k = [x.w, x.b].sort((p, q) => F[p].r - F[q].r).join(' / '), hi = k.split(' / ')[1], p = pair[k] = pair[k] || { n: 0, s: 0, d: 0, len: 0 }; p.n++; p.s += x.w === hi ? x.r : 1 - x.r; if (x.r === .5) p.d++; p.len += x.n; why[x.y] = (why[x.y] || 0) + 1; }
  for (const [k, p] of Object.entries(pair)) console.log(`  ${k}: старший набрал ${Math.round(p.s / p.n * 100)} % в ${p.n} партиях, ничьих ${p.d}, в среднем ${Math.round(p.len / p.n / 2)} ходов`);
  const top = {}; for (const x of games) if (x.t) [x.w, x.b].forEach((n, i) => { if (!n.startsWith('sf')) top[n] = Math.max(top[n] || 0, x.t[i]); }); console.log('Самый долгий расчёт хода, мс: ' + Object.entries(top).sort((x, y) => x[1] - y[1]).map(([n, t]) => n + ' ' + t).join(', '));
  console.log(`Партий ${games.length}: ${Object.entries(why).map(([k, v]) => k + ' ' + v).join(', ')}`); console.log(bad ? `Сила не та: ${bad}` : 'Сила на месте'); process.exit(bad ? 1 : 0);
}
