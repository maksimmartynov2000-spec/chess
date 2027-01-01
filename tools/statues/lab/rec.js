// node rec.js <корень> <папка> W H плотность кадров/с "предыдущие ходы" ход [t1,t2,… — только эти секунды]
// ход new:moh:w — начало первой партии: с кем и за кого
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , ROOT, out, W, H, D, FPS, pre, mv, times] = process.argv, KINO = process.env.KINO || 'all', TEMPO = process.env.TEMPO || 'norm', TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
fs.mkdirSync(out, { recursive: true }); for (const f of fs.readdirSync(out)) if (/\.(png|jpg)$/.test(f)) fs.unlinkSync(path.join(out, f));
const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: +W, height: +H }, deviceScaleFactor: +D, serviceWorkers: 'block', reducedMotion: 'reduce' }), p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CON', m.text().slice(0, 200)));
  await p.addInitScript(([m, K, T]) => { localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'fitil', me: 'w', moves: m, over: null })); localStorage.setItem('app--:settings', JSON.stringify({ effects: 'full', kino: K, sound: 'off', eco: 'off', spin: 'off', tempo: T })); }, [pre.split(' ').filter(Boolean), KINO, TEMPO]);
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.__app && __app.stage && !document.querySelector('#splash'), null, { timeout: 90000 }); await p.waitForFunction(() => __app.idle, null, { timeout: 90000 });
  await p.evaluate(() => { const s = __app.stage; s.still = false; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; s.sharp = false; s.density(); s.renderer.setPixelRatio(devicePixelRatio); s.renderer.setSize(s.w, s.h, false); s.density = () => {}; s.shadows = true; s.step(0); window.__done = false; });
  // надписи живут по часам ролика, а не по настоящим: запись идёт намного медленнее
  await p.evaluate(() => { const st = window.setTimeout, ct = window.clearTimeout, q = new Map(); let now = 0, n = 1e6; window.setTimeout = (f, ms = 0, ...a) => { if (ms < 50) return st(f, ms, ...a); q.set(++n, [now + ms, () => f(...a)]); return n; }; window.clearTimeout = (id) => { if (!q.delete(id)) ct(id); }; window.__tick = (ms) => { now += ms; for (const [id, [t, f]] of [...q]) if (t <= now) { q.delete(id); f(); } }; });
  const list = times ? times.split(',').map(Number) : null, dt = 1 / +FPS; let n = 0, k = 0, tri = 0, calls = 0; const shot = async () => p.screenshot({ path: `${out}/${String(k++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 93, timeout: 60000 });
  await p.evaluate((t0) => { window.__log = []; window.__t = t0; __app.sound.play = (...a) => { __log.push([+__t.toFixed(3), ...a]); }; }, list ? 0 : 12 * dt); // журнал звуков: дорожку к ролику по нему считает mix.js
  if (!list) for (let i = 0; i < 12; i++) await shot();
  let tail = mv.startsWith('new:') ? 1.3 * FPS : 0; // начало партии — вместе с надписью «Ваш ход»
  await p.evaluate((mv) => { if (mv.startsWith('new:')) { __app.newGame('bot', ...mv.split(':').slice(1)); window.__done = true; } else __app.go(mv).then(() => { window.__done = true; }); }, mv);
  for (; n < 15 * +FPS; n++) {
    const r = await p.evaluate(async (dt) => { const s = __app.stage; s.step(dt); __tick(dt * 1000); __t += dt; const i = s.renderer.info.render, o = [i.triangles, i.calls, s.film ? (s.film.cut ? 'смена кадра' : 'пролёт') : '', window.__done && !s.moving]; await new Promise((q) => setTimeout(q, 0)); return o; }, dt);
    tri = Math.max(tri, r[0]); calls = Math.max(calls, r[1]); if (r[2]) shotName = r[2];
    const t = (n + 1) * dt; if (!list || list.some((x) => Math.abs(x - t) < dt / 2)) await shot();
    if ((r[3] && tail-- <= 0) || (list && t > Math.max(...list))) break;
  }
  if (!list) for (let i = 0; i < 15; i++) await shot();
  fs.writeFileSync(`${out}/sound.json`, JSON.stringify({ sec: k * dt, log: await p.evaluate(() => __log) }));
  console.log(path.basename(out), 'секунд', ((n + 1) * dt).toFixed(2), shotName, 'треугольников', Math.round(tri / 1000), 'тыс., вызовов', calls); await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
let shotName = '';
