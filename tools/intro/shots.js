// Неподвижные картинки заставок и иконка — снимки самой игры, без сторонних файлов.
// Запуск: node tools/intro/shots.js [knight] [smash] [kings] [icon] — без имён всё. Пишет img/intro-*.webp и img/icon.png
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), TY = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
const want = process.argv.slice(2), all = ['knight', 'smash', 'kings', 'icon'].filter((n) => !want.length || want.includes(n));
const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TY[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
const SIDE = 1400; // сторона картинки в точках

async function shots(name) {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 350, height: 350 }, deviceScaleFactor: SIDE / 350, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage(); p.on('pageerror', (e) => { console.error(name, e.message); process.exitCode = 1; });
  await p.addInitScript(() => { localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'fitil', me: 'w', moves: [], over: null })); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.__app && __app.stage && __app.idle, null, { timeout: 110000 });
  const files = await p.evaluate(async ([name, SIDE]) => {
    const s = __app.stage, V = s.camera.position.constructor, cv = () => { const c = document.createElement('canvas'); c.width = c.height = SIDE; return c; }; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; s.density = () => {}; s.renderer.setPixelRatio(SIDE / 350);
    const snap = () => { s.shadows = true; s.step(1e-5); const c = cv(); c.getContext('2d').drawImage(s.canvas, 0, 0, SIDE, SIDE); return c; };
    if (name === 'knight' || name === 'smash') { await __app.replay(name, true); s.renderer.setSize(350, 350, false); if (s.grit) s.grits = []; return { [`img/intro-${name}.webp`]: snap().toDataURL('image/webp', .84) }; }
    // короли: белый и чёрный на одном месте, лицом к свету; у картинки слева половина одного, справа другого
    s.setPosition({ d4: 'wk', e5: 'bk' }, true); const [A, B] = ['d4', 'e5'].map((q) => s.pieces.get(q));
    for (const q of [A, B]) { q.g.position.set(0, 0, -1); q.g.rotation.y = Math.PI; q.turn = Math.PI - q.face; q.life = { eyes: 0, look: 0, share: 0, at: new V(0, 1.6, 4) }; s.arm(q); }
    const icon = name === 'icon', cam = icon ? [[0, 1.56, 1.6], [0, 1.612, -1], 9.2] : [[0, 1.52, 1.6], [0, 1.60, -1], 18.6];
    s.lens = (c) => { c.position.set(...cam[0]); c.fov = cam[2]; c.near = .15; c.far = 80; c.clearViewOffset(); c.up.set(0, 1, 0); c.updateProjectionMatrix(); c.lookAt(...cam[1]); c.updateMatrixWorld(); s.scene.fog.density = .02; }; s.renderer.setSize(350, 350, false);
    const one = (q, eyes) => { A.g.visible = q === A; B.g.visible = q === B; A.life.eyes = B.life.eyes = eyes; return snap(); };
    const both = (l, r) => { const c = cv(), x = c.getContext('2d'); x.drawImage(l, 0, 0, SIDE / 2, SIDE, 0, 0, SIDE / 2, SIDE); x.drawImage(r, SIDE / 2, 0, SIDE / 2, SIDE, SIDE / 2, 0, SIDE / 2, SIDE); return c; };
    if (!icon) return { 'img/intro-kings.webp': both(one(A, 0), one(B, 0)).toDataURL('image/webp', .84), 'img/intro-kings-lit.webp': both(one(A, 1), one(B, 1)).toDataURL('image/webp', .84) };
    // иконка: король отдельно от зала — маской, зал за ним темнее
    const face = both(one(A, 1), one(B, 1)), keep = [A, B].map((q) => q.g); s.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite) && !keep.some((g) => { let x = o; while (x && x !== g) x = x.parent; return x; })) o.layers.set(5); });
    const bg = s.scene.background, fog = s.scene.fog; s.scene.background = bg.clone().set(0x000000); s.scene.environment = null; const rim = s.renderer.toneMappingExposure; s.renderer.toneMappingExposure = 60; const lamps = []; s.scene.traverse((o) => { if (o.isLight) { lamps.push([o, o.intensity]); o.intensity = 40; o.castShadow = false; } });
    const m = one(A, 1), mx = m.getContext('2d'), md = mx.getImageData(0, 0, SIDE, SIDE); for (let i = 0; i < md.data.length; i += 4) { const v = Math.max(md.data[i], md.data[i + 1], md.data[i + 2]); md.data[i + 3] = Math.min(255, v * 1.6); } mx.putImageData(md, 0, 0);
    const c = cv(), x = c.getContext('2d'); x.filter = 'brightness(.3) saturate(2)'; x.drawImage(face, 0, 0); x.filter = 'none';
    const cut = cv(), y = cut.getContext('2d'); y.drawImage(m, 0, 0); y.globalCompositeOperation = 'source-in'; y.filter = 'brightness(1.08) contrast(1.06)'; y.drawImage(face, 0, 0); x.drawImage(cut, 0, 0);
    const small = document.createElement('canvas'); let from = c; for (const n of [720, 360, 180]) { const d = document.createElement('canvas'); d.width = d.height = n; const z = d.getContext('2d'); z.imageSmoothingQuality = 'high'; z.drawImage(from, 0, 0, n, n); from = d; }
    return { 'img/icon.png': from.toDataURL('image/png'), '.work/icon-big.png': c.toDataURL('image/png'), '.work/icon-mask.png': m.toDataURL('image/png') };
  }, [name, SIDE]);
  fs.mkdirSync(path.join(ROOT, '.work'), { recursive: true }); for (const f in files) { const d = Buffer.from(files[f].split(',')[1], 'base64'); fs.writeFileSync(path.join(ROOT, f), d); console.log(f, Math.round(d.length / 1024), 'КБ'); }
  await b.close();
}
(async () => { await new Promise((r) => srv.listen(0, '127.0.0.1', r)); await Promise.all(all.map(shots)); srv.close(); })().catch((e) => { console.error(e); process.exit(1); });
