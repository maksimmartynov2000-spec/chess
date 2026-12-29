// node cam.js <корень> <метка> <ширина> <высота> <плотность> <угол,…>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , ROOT, tag, W, H, D, pols] = process.argv, TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: +W, height: +H }, deviceScaleFactor: +D, serviceWorkers: 'block', reducedMotion: 'reduce' }), p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.addInitScript((m) => localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'fitil', me: 'w', moves: m, over: null })), (process.env.MOVES || 'e2e4 e7e5 g1f3 b8c6').split(' ').filter(Boolean));
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.__app && __app.stage && __app.idle, null, { timeout: 60000 });
  await p.evaluate(() => { const s = __app.stage; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; });
  for (const pol of pols.split(',')) {
    const r = await p.evaluate((pol) => { const s = __app.stage; if (pol !== 'home') s.setView({ az: 0, pol: +pol, zoom: 1 }); else s.setView({ az: 0, pol: s.home, zoom: 1 }); s.sharp = true; s.resize(); s.density(); s.shadows = true; s.step(0); s.step(0);
      const q = (x, z) => { const v = s.camera.position.clone().set(x, 0, z).project(s.camera); return [(v.x + 1) / 2 * s.w, (1 - v.y) / 2 * s.h]; };
      const far = q(4, -3.5)[0] - q(-4, -3.5)[0], near = q(4, 3.5)[0] - q(-4, 3.5)[0], top = q(0, -4)[1], bot = q(0, 4)[1], i = s.inset;
      return { pol: s.pol, fov: +s.camera.fov.toFixed(1), d: +s.camera.position.length().toFixed(1), far: +far.toFixed(0), near: +near.toFixed(0), 'дальняя клетка': +(far / 8).toFixed(1), 'отношение': +(far / near).toFixed(3), 'поле в высоту': +(bot - top).toFixed(0), 'свободно': +(s.h - i.top - i.bottom).toFixed(0), 'доля': +((bot - top) / (s.h - i.top - i.bottom)).toFixed(2), calls: s.renderer.info.render.calls }; }, pol);
    console.log(tag, JSON.stringify(r)); await p.screenshot({ path: `${process.env.OUT || '.'}/cam-${tag}-${pol}.png`, timeout: 60000 });
  }
  await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
