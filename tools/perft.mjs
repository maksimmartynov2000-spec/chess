// Проверка правил перебором (perft): считаем все ходы на глубину и сверяем с известными числами.
// Позиции и числа — chessprogramming.org/Perft_Results. Запуск: node tools/perft.mjs
import { Chess } from '../lib/chess.js';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const T = [
  ['начальная', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['Kiwipete: рокировки, взятия на проходе', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['эндшпиль со связками на проходе', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['превращения', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['та же за чёрных', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467]],
  ['позиция 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['позиция 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]],
];
// считаем тем же способом, каким ходит приложение: verbose-ходы, move(), undo()
function perft(c, d) {
  const m = c.moves({ verbose: true });
  if (d === 1) return m.length;
  let n = 0;
  for (const x of m) { c.move({ from: x.from, to: x.to, promotion: x.promotion }); n += perft(c, d - 1); c.undo(); }
  return n;
}
if (!isMainThread) {
  const c = new Chess(workerData.fen);
  parentPort.postMessage([perft(c, workerData.d), c.fen() === workerData.fen]);
} else {
  let bad = 0;
  const jobs = T.flatMap(([name, fen, w]) => w.map((want, i) => ({ name, fen, want, d: i + 1 }))).sort((a, b) => b.want - a.want);
  const run = async () => {
    for (let j; (j = jobs.shift());) {
      const [n, same] = await new Promise((r, x) => new Worker(fileURLToPath(import.meta.url), { workerData: j }).on('message', r).on('error', x));
      const ok = n === j.want && same;
      if (!ok) bad++;
      console.log(`${ok ? '✓' : '✗'} ${j.name}, глубина ${j.d}: ${n}${ok ? '' : ' вместо ' + j.want}`);
    }
  };
  await Promise.all([run(), run(), run(), run()]);
  // концовки
  const end = (what, c, f) => { const ok = f(c); if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${what}`); };
  end('пат', new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), (c) => c.isStalemate() && c.isDraw() && !c.isCheckmate());
  end('мат', new Chess('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'), (c) => c.isCheckmate());
  end('мало фигур: король против короля и слона', new Chess('8/8/4k3/8/8/3BK3/8/8 w - - 0 1'), (c) => c.isInsufficientMaterial());
  end('50 ходов', new Chess('8/8/4k3/8/8/3RK3/8/8 w - - 100 90'), (c) => c.isDrawByFiftyMoves());
  end('троекратное повторение', (() => { const c = new Chess(); for (const m of 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'.split(' ')) c.move(m); return c; })(), (c) => c.isThreefoldRepetition());
  end('рокировка через битое поле запрещена', new Chess('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1'), (c) => !c.moves().includes('O-O'));
  end('взятие на проходе — только сразу', (() => { const c = new Chess('4k3/3p4/8/4P3/8/8/8/4K2R b K - 0 1'); c.move('d5'); const a = c.moves().includes('exd6'); c.move('Rh2'); c.move('Ke7'); return { a, b: c.moves().includes('exd6') }; })(), (r) => r.a && !r.b);
  console.log(bad ? `\nНе прошло: ${bad}` : '\nПравила верны');
  process.exit(bad ? 1 : 0);
}
