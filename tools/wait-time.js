// Сколько человек ждёт показы: одна и та же партия в 40 ходов с каждой стороны, все ходы подряд, время — по часам сцены.
// Запуск: node tools/wait-time.js [norm|fast|slow] [номер партии] — тихие ходы и взятия порознь, «ждёт» — от хода до мига, когда можно ходить дальше
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
const GAMES = [ // партии соперников между собой, по 40 ходов
  'e2e4 g7g6 d2d4 f8g7 g1f3 d7d5 e4d5 d8d5 b1c3 d5d6 c3b5 d6d8 a2a3 c7c6 b5c3 c8e6 f1d3 g7d4 c3e2 d4g7 c1g5 c6c5 e2f4 e6c8 e1d2 c5c4 d1f1 b8c6 d2e1 c4d3 f4d3 c8e6 f1e2 d8d5 a1b1 e6c8 h2h3 d5c4 b2b4 c8f5 b1a1 g7a1 d3c5 a1c3 g5d2 c3d2 e2d2 a8d8 g2g4 d8d2 f3d2 c4d5 g4f5 d5h1 e1e2 h1h3 f5g6 h3g4 e2e1 c6d4 g6f7 e8f7 f2f3 g4g2 e1d1 g2g1 d2f1 g1g2 f1e3 g2e2 d1c1 g8f6 c1b2 e2f2 c5e4 f2e3 e4f6 h8c8 f6h7 c8c2 b2a1 e3g1'.split(' '),
  'e2e4 d7d5 e4d5 c7c6 d5d6 c6c5 g1e2 e7d6 e2g3 d8d7 f1e2 g8e7 e2f3 b8c6 e1g1 c6d4 g1h1 d4f3 d1f3 b7b5 f3a8 d7c6 a8c8 c6c8 a2a3 d6d5 f1d1 c8a6 g3f1 e7f5 b1c3 e8d7 c3d5 f5d6 f1e3 d6c8 d2d3 c8d6 a1b1 d7c6 g2g4 c6d7 b2b4 a6c6 c2c4 b5c4 d3c4 f8e7 f2f3 d6e8 b4c5 e8f6 d5f6 d7c7 h1g2 g7f6 h2h4 c6f3 g2f3 e7c5 c1d2 c5e3 d2e3 h7h5 e3a7 h5g4 f3g4 c7c8 b1b5 h8e8 b5b8 c8c7 b8e8 c7c6 d1d8 f6f5 g4f4 c6b7 d8d6 b7a7 e8e7 a7a8 d6d8'.split(' '),
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 b1a3 g8f6 f1d3 b8c6 e1g1 c8g4 c1d2 g4f3 g2f3 d6d5 d1e2 e7e5 e4d5 d8d5 c2c4 d5e6 a1e1 f8a3 b2a3 e8c8 e2d1 g7g6 c4c5 f6d7 d2g5 f7f6 d1b3 e6b3 a2b3 f6g5 d3e4 a7a5 e1c1 c8c7 f1e1 h7h6 g1f1 d7f6 e4b1 h8g8 h2h4 e5e4 b3b4 e4e3 b1g6 g8g6 c1c4 c6e5 c4c1 e5f3 h4h5 f6h5 f1e2 f3e1 b4a5 d4d3 e2e1 h5g3 f2g3 c7c8 c1a1 d8d5 g3g4 g6e6 a1a2 d3d2 e1d1 e3e2 d1c2 d2d1q c2b2 e6e3 a3a4 d5d2'.split(' '),
];
const tempo = process.argv[2] || 'norm', list = GAMES[+process.argv[3] || 0], half = process.argv[4];
const server = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', (e) => console.log('ошибка:', e.message));
  const [from, to] = half ? half.split('-').map(Number) : [0, list.length];
  await p.addInitScript(([tempo, moves]) => { localStorage.setItem('app--:settings', JSON.stringify({ effects: 'full', sound: 'off', spin: 'off', tempo })); localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'fitil', me: 'w', moves, over: null })); }, [tempo, list.slice(0, from)]);
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForFunction(() => window.__app && __app.stage);
  const r = await p.evaluate(async (moves) => {
    const s = __app.stage; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; s.draw = () => {}; document.dispatchEvent(new PointerEvent('pointerdown')); document.querySelector('#splash') && document.querySelector('#splash').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const D = 1 / 30, step = async () => { s.step(D); await new Promise((q) => { const c = new MessageChannel(); c.port1.onmessage = q; c.port2.postMessage(0); }); };
    for (let i = 0; i < 4000 && !__app.idle; i++) await step(); const out = [];
    for (const m of moves) { const cap = !!__app.chess.get(m.slice(2, 4)); s.shown = -1e9; /* между ходами человек думает: дольше пяти секунд */ let n = 0, done = false; __app.go(m).then(() => { done = true; }); const chk = __app.chess.isCheck(); while (!done && n < 900) { await step(); n++; } for (let i = 0; i < 200 && s.film; i++) await step(); /* камера возвращается, ходить уже можно */ out.push([cap ? 'взятие' : 'тихий', n * D, chk, m]); if (__app.chess.isGameOver()) break; }
    return out;
  }, list.slice(from, to));
  const sum = (k, chk) => { const l = r.filter((x) => x[0] === k && (chk === undefined || x[2] === chk)), t = l.reduce((a, x) => a + x[1], 0); return `${l.length} шт., ${t.toFixed(1)} с, в среднем ${(t / (l.length || 1)).toFixed(2)}`; };
  console.log(`${tempo}: тихие — ${sum('тихий', false)}; взятия — ${sum('взятие')}; шахи без взятия — ${sum('тихий', true)}; всего ${r.reduce((a, x) => a + x[1], 0).toFixed(1)} с за ${r.length} полуходов. Из них человек ждёт ${r.reduce((a, x, i) => a + (i % 2 ? x[1] : Math.max(0, x[1] - 1.2)), 0).toFixed(1)} с: пока идёт свой ход, соперник думает, в среднем не меньше 1,2 с`);
  if (process.env.SHOW) console.log(r.map((x) => `${x[3]} ${x[1].toFixed(2)}`).join('  ')); await b.close(); server.close();
})();
