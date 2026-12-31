// варианты экрана разбора поверх настоящей сцены. mock.js <вариант 1|2> W H t,r,b,l out
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright'), [, , V, W, H, SAFE, OUT] = process.argv, R = path.resolve(__dirname, '../..');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.wasm': 'application/wasm' };
const GM = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 e1g1 d7d6 b1c3 e8g8 a2a3 a7a6 c3d5 f6d5 c4d5 c6e7 d5a2 c7c6 c1h6'.split(' ');
(async () => { const sv = http.createServer((q, r) => { const f = path.join(R, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), c = await b.newContext({ viewport: { width: +W, height: +H }, deviceScaleFactor: 2, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' }), p = await c.newPage(); p.setDefaultTimeout(50000); p.on('pageerror', (e) => console.log('ОШИБКА', e.message));
  const [t, r, bt, l] = SAFE.split(',').map(Number); if (t + r + bt + l) await (await c.newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: t, right: r, bottom: bt, left: l } });
  await p.addInitScript((m) => { localStorage.setItem('app--:game', JSON.stringify({ v: 1, mode: 'friend', bot: 'moh', me: 'w', moves: m, over: null })); localStorage.setItem('app--:settings', JSON.stringify({ effects: 'full', spin: 'off' })); }, GM);
  await p.goto(`http://localhost:${sv.address().port}/`); for (let i = 0; i < 400 && !await p.evaluate(() => !!(window.__app && __app.stage && !document.querySelector('#splash') && __app.idle)); i++) await p.waitForTimeout(100);
  await p.evaluate(async (V) => { const { svg } = await import('./js/icons.js'); document.querySelector('#foeFace').innerHTML = svg('bishop');
    const st = document.createElement('style'), side = innerWidth / innerHeight >= 4 / 3; document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    st.textContent = `#top, #bottom { display: none !important; }
      .rv { position: fixed; z-index: 5; text-shadow: 0 1px 3px #050a16, 0 0 9px #050a16; } .rv .b1 { font: 600 20px/1.2 var(--serif); display: block; } .rv .s1 { font-size: 16px; line-height: 1.3; color: var(--muted); display: block; }
      .hd { top: calc(10px + env(safe-area-inset-top)); left: calc(14px + env(safe-area-inset-left)); right: calc(14px + env(safe-area-inset-right)); display: flex; align-items: center; gap: 12px; } .hd .icon { margin-left: auto; background: var(--panel); }
      .nav { display: grid; grid-template-columns: 60px 1fr 60px; gap: 10px; align-items: center; text-align: center; } .nav .m { color: var(--gold2); font: 17px/1.3 var(--serif); } .bad1 { color: var(--danger) !important; }
      .par { background: #f1e4c4; color: #1b1a2b; border: 1px solid #b98a45; border-radius: 14px; padding: 12px 16px; font: 19px/1.35 var(--serif); text-shadow: none; box-shadow: 0 6px 24px rgba(0, 0, 0, .5); }
      .pill { min-height: 48px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--gold); background: var(--panel); color: var(--gold2); font: 600 18px var(--serif); } .pill.go, .go { background: linear-gradient(#e6bd78, #b98a45); color: #1b1408; text-shadow: none; }
      .card { background: rgba(11, 18, 38, .93); border: 1px solid var(--gold); border-radius: 16px; padding: 14px 16px; text-shadow: none; } .card h3 { font-size: 21px; margin: 0; display: flex; gap: 10px; align-items: baseline; } .card h3 i { margin-left: auto; font: 16px var(--sans); color: var(--muted); } .card p { margin: 6px 0 12px; font-size: 18px; line-height: 1.4; } .card .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .track { display: grid; grid-template-columns: 48px 1fr 48px; gap: 8px; align-items: center; margin-top: 12px; } .track button { height: 48px; border-radius: 50%; width: 48px; padding: 0; } .bar2 { position: relative; height: 6px; border-radius: 3px; background: rgba(201, 160, 90, .3); } .bar2 u { position: absolute; left: 0; top: 0; bottom: 0; background: var(--gold); border-radius: 3px; } .bar2 s { position: absolute; top: -5px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: var(--danger); border: 2px solid #0b1226; } .bar2 s.now { top: -8px; width: 22px; height: 22px; margin-left: -11px; box-shadow: 0 0 0 2px var(--gold2); }`;
    document.head.append(st);
    const L = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', Rr = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>', X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', add = (cls, html, css) => { const e = document.createElement('div'); e.className = 'rv ' + cls; e.innerHTML = html; if (css) e.style.cssText = css; document.body.append(e); return e; };
    const why = 'Слон на h6 остался без защиты, его бьёт пешка g7.', face = `<div class="face b">${document.querySelector('#foeFace').innerHTML.replace(/<svg[\s\S]*<\/svg>/, (m) => m)}</div>`;
    const s = __app.stage, sl = 'calc(14px + env(safe-area-inset-left))', sr = 'calc(14px + env(safe-area-inset-right))', sb = 'calc(10px + env(safe-area-inset-bottom))';
    let ins;
    if (!side) {
      const hd = add('hd', `${face}<div><span class="b1">Дед Мох</span><span class="s1">победил · 27 ходов</span></div><button class="icon">${X}</button>`);
      if (V === '1') {
        const q = add('par', why, `left:16px;right:16px;top:${hd.getBoundingClientRect().bottom + 12}px;text-align:center`);
        const n = add('nav', `<button class="rnd">${L}</button><div><span class="b1 bad1">Зевок</span><span class="m">11. Сh6 · ошибка 1 из 3</span></div><button class="rnd">${Rr}</button>`, `left:14px;right:14px;bottom:${sb}`);
        const g = add('', '<button class="pill go">Показать</button> <button class="pill">Следующая ошибка</button>', `left:14px;right:14px;text-align:center;bottom:${innerHeight - n.getBoundingClientRect().top + 14}px`);
        ins = { top: q.getBoundingClientRect().bottom + 8, bottom: innerHeight - g.getBoundingClientRect().top + 8, left: 0, right: 0 };
      } else {
        const k = add('card', `<h3><span class="bad1">Зевок</span> 11. Сh6<i>1 из 3</i></h3><p>${why}</p><div class="two"><button class="pill go">Показать</button><button class="pill">Следующая</button></div><div class="track"><button class="rnd">${L}</button><div class="bar2"><u style="width:40%"></u><s class="now" style="left:40%"></s><s style="left:62%"></s><s style="left:88%"></s></div><button class="rnd">${Rr}</button></div>`, `left:12px;right:12px;bottom:${sb}`);
        ins = { top: hd.getBoundingClientRect().bottom + 8, bottom: innerHeight - k.getBoundingClientRect().top + 8, left: 0, right: 0 };
      }
    } else {
      const w = V === '1' ? 176 : 232, hd = add('', `${face}<div style="margin-top:8px"><span class="b1">Дед Мох</span><span class="s1">победил<br>27 ходов</span></div>`, `left:${sl};top:12px;width:110px`);
      const x = add('', `<button class="icon" style="background:var(--panel)">${X}</button>`, `right:${sr};top:${V === '1' ? 12 : 5}px`);
      if (V === '1') {
        add('par', why, `left:${sl};width:${w}px;top:150px;font-size:18px`);
        add('', `<button class="pill go" style="width:100%">Показать</button><button class="pill" style="width:100%;margin-top:10px;padding:0">Следующая</button>`, `right:${sr};width:150px;top:96px`);
        add('', `<span class="b1 bad1">Зевок</span><span class="s1" style="color:var(--gold2);font-family:var(--serif);font-size:17px">11. Сh6 · 1 из 3</span><div style="display:flex;gap:14px;margin-top:10px;justify-content:center"><button class="rnd">${L}</button><button class="rnd">${Rr}</button></div>`, `right:${sr};width:150px;bottom:${sb};text-align:center`);
        ins = { top: 4, bottom: 4, left: (+getComputedStyle(document.querySelector('.par')).left.replace('px', '')) + w + 4, right: 150 + 14 + 48 };
      } else {
        const k = add('card', `<h3><span class="bad1">Зевок</span> 11. Сh6</h3><p style="font-size:17px">${why}</p><button class="pill go" style="width:100%">Показать</button><button class="pill" style="width:100%;margin-top:8px">Следующая</button><div class="track"><button class="rnd">${L}</button><div style="text-align:center;font:16px var(--sans);color:var(--muted)">1 из 3</div><button class="rnd">${Rr}</button></div>`, `right:${sr};width:${w}px;bottom:8px;padding:10px 14px`);
        ins = { top: 4, bottom: 4, left: 172, right: innerWidth - k.getBoundingClientRect().left + 4 };
      }
    }
    s.setMarks([['last', 'c1'], ['last', 'h6'], ['check', 'h6'], ['hit', 'g7']]); s.inset = ins; s.wake();
  }, V);
  await p.waitForTimeout(1500); for (let i = 0; i < 60 && !await p.evaluate(() => __app.stage.sharp); i++) await p.waitForTimeout(150); await p.screenshot({ path: OUT }); await b.close(); sv.close(); })();
