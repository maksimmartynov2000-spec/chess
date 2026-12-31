// Ролик заставки по кадрам: node tools/statues/lab/intro.js <корень> <smash|kings|knight> <папка> W H плотность кадров/с [t1,t2,… — только эти секунды]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , root, name, out, W, H, D, FPS, times] = process.argv, ROOT = path.resolve(root), TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
fs.mkdirSync(out, { recursive: true }); for (const f of fs.readdirSync(out)) if (/\.jpg$/.test(f)) fs.unlinkSync(path.join(out, f));
const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: +W, height: +H }, deviceScaleFactor: +D, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CON', m.text().slice(0, 300)));
  await p.addInitScript(() => { localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'fitil', me: 'w', moves: [], over: null })); localStorage.setItem('app--:settings', JSON.stringify({ effects: 'full', kino: 'hits', sound: 'off', eco: 'off', spin: 'off' })); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.__app && __app.stage && !document.querySelector('#splash') && __app.idle, null, { timeout: 45000 });
  await p.evaluate(async (name) => { const s = __app.stage; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; s.density = () => {}; s.renderer.setPixelRatio(devicePixelRatio); s.renderer.setSize(s.w, s.h, false); const rd = s.renderer.render.bind(s.renderer); s.renderer.render = (...a) => { if (!window.__skip) rd(...a); };
    window.__done = false; __app.replay(name).then(() => { window.__done = true; }); while (!document.querySelector('#splash') || !document.body.classList.contains('opening')) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 200)); }, name);
  const list = times ? times.split(',').map(Number) : null, dt = 1 / +FPS; let k = 0, tri = 0;
  for (let n = 0; n < 9 * +FPS; n++) {
    const t = n * dt, take = !list || list.some((x) => Math.abs(x - t) < dt / 2);
    const r = await p.evaluate(async ([dt, take]) => { const s = __app.stage; window.__skip = !take; s.shadows = true; s.step(dt); await new Promise((q) => setTimeout(q, 0)); return [window.__done, s.renderer.info.render.triangles]; }, [n ? dt : 1e-6, take]);
    tri = Math.max(tri, r[1]); if (take) await p.screenshot({ path: `${out}/${String(k++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 93, timeout: 60000 });
    if (r[0] || (list && t > Math.max(...list))) { console.log(name, 'секунд', t.toFixed(2), 'треугольников', Math.round(tri / 1000), 'тыс.'); break; }
  }
  await b.close(); srv.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
