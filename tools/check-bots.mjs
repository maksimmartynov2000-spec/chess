// Сила соперников: боты играют друг с другом настоящим движком. Каждый следующий должен обыгрывать предыдущего.
// Запуск: node tools/check-bots.mjs [партий на пару, по умолчанию 6]
import { Chess } from '../lib/chess.js';
import { BOTS, Engine, botMove } from '../js/bots.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const FILE = fileURLToPath(new URL('../engine/stockfish-19-lite-single.js', import.meta.url));
const make = () => { // тот же движок, но в node: строки туда и обратно
  const c = spawn(process.execPath, [FILE], { stdio: ['pipe', 'pipe', 'ignore'] }), w = { postMessage: (s) => c.stdin.write(s + '\n'), terminate: () => c.kill(), onmessage: null }; let b = '';
  c.stdout.on('data', (d) => { b += d; const l = b.split('\n'); b = l.pop(); l.forEach((x) => w.onmessage && w.onmessage(x.trim())); }); return w;
};
const N = Number(process.argv[2]) || 6, MAX = 160;
const strong = BOTS.map((b) => (b.ms ? { ...b, ms: 60 } : b)); // мастеру хватает и 60 мс на ход, так быстрее
let bad = 0;
async function match([a, b]) {
  const e = new Engine(make); let s = 0, w = 0, d = 0, l = 0, slow = 0, len = 0;
  for (let i = 0; i < N; i++) {
    const c = new Chess(), side = i % 2 ? 'b' : 'w';
    while (!c.isGameOver() && c.history().length < MAX) { const t = Date.now(), u = await botMove(e, c.turn() === side ? b : a, c); slow = Math.max(slow, Date.now() - t); c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
    len += c.history().length; let r = .5; if (c.isCheckmate()) r = c.turn() === side ? 0 : 1; else if (!c.isGameOver()) { let m = 0; const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }; for (const x of c.board().flat()) if (x) m += (x.color === side ? 1 : -1) * V[x.type]; r = m > 4 ? 1 : m < -4 ? 0 : .5; }
    s += r; r === 1 ? w++ : r ? d++ : l++;
  }
  e.stop(); const ok = s > N * .6; if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${b.name} против ${a.name}: +${w} =${d} −${l}, средняя длина ${Math.round(len / N / 2)} ходов, самый долгий ход ${slow} мс`);
}
await Promise.all([[strong[0], strong[1]], [strong[1], strong[2]], [strong[2], strong[3]]].map(match));
console.log(bad ? 'Порядок по силе нарушен' : 'Каждый следующий сильнее'); process.exit(bad ? 1 : 0);
