// Сколько человек ждёт показы: одна и та же партия в 40 ходов с каждой стороны, все ходы подряд, время — по часам сцены.
// Запуск: node tools/wait-time.js [norm|fast|slow] [номер партии] — тихие ходы и взятия порознь, «ждёт» — от хода до мига, когда можно ходить дальше
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
const GAMES = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6 d2b3 a6a5 c1e3 a5a4 b3d2 c8d7 a1c1 f8c8 c2b1 c7b7 d2f1 e5d4 e3d4 c6d4 d1d4 c8c1 e1c1 d7c6 f1e3 g7g6 b2b4 a4b3 a2b3 h7h5 b3b4 a8e8 e3d5 f6d5 e4d5 c6d7 d4d3 e7f6 c1c2 b7a7 g2g3 d7f5 d3d2 f5c2 b1c2 e8e2 d2d3 e2f2 d3e3 a7e3 c2d1 f2f3 d1f3 e3f3 g3g4 h5h4 g4g5 f6g5 g1h2 f3g3'.split(' '),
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
    for (const m of moves) { const cap = !!__app.chess.get(m.slice(2, 4)); let n = 0, done = false; __app.go(m).then(() => { done = true; }); const chk = __app.chess.isCheck(); while (!done && n < 900) { await step(); n++; } out.push([cap ? 'взятие' : 'тихий', n * D, chk, m]); if (__app.chess.isGameOver()) break; }
    return out;
  }, list.slice(from, to));
  const sum = (k, chk) => { const l = r.filter((x) => x[0] === k && (chk === undefined || x[2] === chk)), t = l.reduce((a, x) => a + x[1], 0); return `${l.length} шт., ${t.toFixed(1)} с, в среднем ${(t / (l.length || 1)).toFixed(2)}`; };
  console.log(`${tempo}: тихие — ${sum('тихий', false)}; взятия — ${sum('взятие')}; шахи без взятия — ${sum('тихий', true)}; всего ${r.reduce((a, x) => a + x[1], 0).toFixed(1)} с за ${r.length} полуходов`);
  if (process.env.SHOW) console.log(r.map((x) => `${x[3]} ${x[1].toFixed(2)}`).join('  ')); await b.close(); server.close();
})();
