// Проверка самой игры в браузере: ход касанием, рокировка, взятия, превращение, мат, пат, отмена, сохранение, боты.
// Время в проверке идёт быстрее настоящего, картинка рисуется только для скриншотов (.work/game-*.png).
// Запуск: node tools/check-game.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), WORK = path.join(ROOT, '.work');
const TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', txt: 'text/plain; charset=utf-8' };
const server = http.createServer((q, s) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(s);
});
let fails = 0; const out = [];
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ args: GL });

  // Отдельная вкладка на каждый случай: moves — партия, с которой начинаем
  async function scene(title, o, fn) {
    const log = []; const ok = (c, t) => { if (process.env.LIVE) console.log(c ? '  ✓' : '  ✗', t); log.push((c ? '  ✓ ' : '  ✗ ') + t); if (!c) fails++; };
    const ctx = await browser.newContext({ viewport: { width: o.w || 393, height: o.h || 852 }, deviceScaleFactor: o.d || +process.env.DPR || 1, hasTouch: true, serviceWorkers: 'block', reducedMotion: o.motion ? 'no-preference' : 'reduce' });
    const p = await ctx.newPage(); p.setDefaultTimeout(40000); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    try {
      const data = { settings: { effects: 'full', sound: 'on', eco: 'off', spin: 'on', ...o.set }, ...o.store };
      if (o.moves && !o.raw) data.game = { v: 1, mode: o.mode || 'friend', bot: o.bot || 'fitil', me: o.me || 'w', moves: o.moves, over: null };
      await p.addInitScript((d) => { if (sessionStorage.getItem('был')) return; sessionStorage.setItem('был', '1'); for (const k in d) localStorage.setItem('app--:' + k, JSON.stringify(d[k])); }, data);
      const boot = async () => {
        await p.waitForFunction(() => window.__app && __app.stage);
        await p.evaluate(() => {
          const s = __app.stage, d = s.draw; s.manual = true; cancelAnimationFrame(s.raf); s.raf = 0; s.draw = () => {};
          window.shot = () => { s.draw = d; s.step(0); s.draw = () => {}; };
          window.pump = async (cond = () => __app.idle, ms = 30000) => { const t = Date.now(); let k = 0; while (Date.now() - t < ms) { s.step(1 / 30); if (++k % 4 === 0) await new Promise((r) => setTimeout(r)); if (cond()) return true; if (!s.anims.size && !s.debris.size) await new Promise((r) => setTimeout(r, 6)); } return false; };
          // статуи на доске — те же, что в позиции, стоят ровно в центрах клеток и смотрят прямо
          window.same = () => {
            const want = {}; for (const r of __app.chess.board()) for (const x of r) if (x) want[x.square] = x.color + x.type;
            const bad = []; for (const [sq, x] of s.pieces) { const c = [sq.charCodeAt(0) - 100.5, 0, 4.5 - sq[1]], g = x.g.position, q = x.g.quaternion; if (want[sq] !== x.id) bad.push(sq + ':' + x.id); if (Math.hypot(g.x - c[0], g.y, g.z - c[2]) > 1e-4) bad.push(sq + ' не в центре'); if (Math.abs(q.x) + Math.abs(q.z) > 1e-4) bad.push(sq + ' наклонена'); delete want[sq]; }
            if (s.all.size !== s.pieces.size) bad.push('лишние статуи: ' + (s.all.size - s.pieces.size)); return bad.concat(Object.keys(want).map((k) => 'нет ' + want[k] + ' на ' + k)).join(', ');
          };
        });
      };
      await p.goto(url); await boot(); if (o.moves && !o.motion) await p.evaluate(() => pump());
      const h = {
        p, ok, boot,
        pump: () => p.evaluate(() => pump()),
        until: (f) => p.evaluate((s) => pump(new Function('return ' + s)), f),
        tap: async (sq, y = .02) => { const [x, z] = await p.evaluate(([q, y]) => __app.stage.screen(q, y), [sq, y]); await p.touchscreen.tap(x, z); await p.waitForTimeout(40); },
        move: async (a, b) => { await h.tap(a, .45); let sel = await p.evaluate(() => __app.stage.sel && __app.stage.sel.sq); if (sel !== a) { await h.tap(a, .45); sel = await p.evaluate(() => __app.stage.sel && __app.stage.sel.sq); } if (sel !== a) ok(false, `касание ${a} выбрало ${sel}`); await h.tap(b, .02); },
        undo: async () => { await p.click('#undo'); if (await p.evaluate(() => document.querySelector('#dlgBack').open)) await p.click('#back'); },
        menu: async (q) => { await p.click('#menu'); await p.click(q); }, // пункт меню
        fen: () => p.evaluate(() => __app.chess.fen()), moves: () => p.evaluate(() => __app.game.moves.join(' ')),
        text: (s) => p.evaluate((q) => document.querySelector(q).textContent.trim(), s),
        same: async (t) => { const b = await p.evaluate(() => same()); ok(!b, t + (b ? ' — ' + b : '')); },
        shot: async (n) => { await p.evaluate(() => shot()); await p.screenshot({ path: path.join(WORK, `game-${n}.png`) }); },
      };
      await fn(h);
      ok(!errs.length, 'без ошибок ' + errs.join('; '));
    } catch (e) { ok(false, e.message.split('\n')[0]); }
    out.push(title + ':\n' + log.join('\n')); console.log(out[out.length - 1]);
    await ctx.close();
  }

  const only = process.argv[2];
  const S = [
    ['Первый запуск', {}, async (h) => {
      await h.until("document.querySelector('#dlgNew').open"); await h.shot('new');
      const seen = await h.p.evaluate(() => { const d = document.querySelector('#dlgNew').getBoundingClientRect(), b = document.querySelector('#start').getBoundingClientRect(); return [d.top >= 0 && d.bottom <= innerHeight, b.bottom <= innerHeight, document.querySelector('#dlgNew').scrollHeight - document.querySelector('#dlgNew').clientHeight, document.querySelectorAll('#foes button').length]; });
      h.ok(seen[0] && seen[1] && seen[2] < 2 && seen[3] === 11, 'окно помещается целиком, соперников одиннадцать: ' + seen); h.ok(/600/.test(await h.text('#foeCard strong')) && await h.p.evaluate(() => document.querySelector('#fit').classList.contains('hid')), 'новичку предложена небольшая сила, подбирать пока не по чему');
      await h.p.click('#foes [data-id="moh"]'); h.ok(/Дед Мох/.test(await h.text('#foeCard')) && await h.p.inputValue('#rate') === '1000', 'карточка и ползунок показывают выбранного'); await h.p.click('#side [data-v="b"]'); await h.p.click('#start');
      h.ok(await h.until('__app.game.moves.length === 1 && __app.idle'), 'выбрали Деда Моха и чёрных — он сходил первым');
      h.ok(await h.p.evaluate(() => Math.abs(Math.cos(__app.stage.az) + 1) < 1e-3), 'доска повёрнута к чёрным'); await h.same('статуи на местах'); await h.shot('black');
      const box = await h.p.evaluate(() => { const s = __app.stage, t = document.querySelector('#top').getBoundingClientRect().bottom, b = document.querySelector('#bottom').getBoundingClientRect().top; return ['a1', 'h1', 'a8', 'h8'].map((q) => s.screen(q, 0)).every(([x, y]) => x > 0 && x < innerWidth && y > t && y < b); });
      h.ok(box, 'доска целиком между именем и кнопками');
    }],
    // остальные случаи двигают время сами, а здесь кадры идут, как у человека: сцена остановилась, сделали ход — он показан до конца, сцена снова остановилась
    ...['off', 'on'].map((eco) => [`кадры идут сами: экономный режим ${eco === 'on' ? 'включён' : 'выключен'}`, { moves: ['e2e4'], set: { eco } }, async (h) => {
      const run = (uci, how) => h.p.evaluate(async ([u, how]) => {
        const s = __app.stage, nap = (ms) => new Promise((r) => setTimeout(r, ms)), rest = async () => { for (let i = 0; i < 150 && s.raf; i++) await nap(100); return !s.raf; };
        s.manual = false; s.wake(); const o = { calm: await rest() }, step = s.step.bind(s), at = []; s.step = (t) => { at.push(performance.now()); return step(t); };
        if (how === 'hide') { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); s.wake(); await nap(200); delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); await nap(300); o.back = at.length; }
        let done = false; __app.go(u).then(() => { done = true; }); for (let i = 0; i < 200 && !done; i++) await nap(100);
        const gap = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b); o.done = done; o.frames = at.length; o.gap = gap[gap.length >> 1]; o.end = await rest(); s.step = step; return o;
      }, [uci, how]);
      const a = await run('e7e5'); h.ok(a.calm && a.done && a.end && a.frames > 8, `сцена стояла, сделали ход — показан, сцена снова встала: ${JSON.stringify(a)}`); if (eco === 'on') h.ok(a.gap > 28, `не чаще 30 кадров в секунду: ${Math.round(a.gap)} мс`); await h.same('фигуры на местах');
      const b = await run('g1f3', 'hide'); h.ok(b.back > 0 && b.done && b.end, `свернули и вернулись — рисует и ходит: ${JSON.stringify(b)}`); await h.same('фигуры на местах');
    }]),
    ['сила соперника и рейтинг', { moves: [], mode: 'bot', store: { past: { v: 1, o: { dev1dev1dev1dev1: { moh: [2, 1, 3] } }, p: [1, 2, 3, 4].map((k) => ({ i: 'game00000' + k, b: k, e: k + 1, m: 'bot', f: 'skrip', q: 800 + k * 50, k: 50, c: 'w', r: k % 2 ? 'w' : 'b', y: 'mate', h: 'e2e4', a: 23 })) } } }, async (h) => {
      const st = () => h.p.evaluate(() => ({ g: __app.game, p: __app.shelves.past('').p, R: __app.rating(), pick: JSON.parse(localStorage.getItem('app--:pick')), card: document.querySelector('#foeCard').textContent, rate: document.querySelector('#rate').value, fit: document.querySelector('#fitBox').textContent, on: [...document.querySelectorAll('#foes [aria-pressed=true]')].map((b) => b.dataset.id).join() }));
      const quick = (l) => h.p.evaluate(async (l) => { __app.engine.start = () => new Promise(() => {}); for (const u of l.split(' ')) { let d = false; __app.go(u).then(() => { d = true; }); await pump(() => d); } }, l), end = () => h.until("document.querySelector('#dlgEnd').open");
      await h.menu('#toNew'); let s = await st(); h.ok(s.R.n === 4 && /сыграно 4 из 5/.test(s.fit), 'калибровка: ' + s.fit); const near = String(Math.round(s.R.r / 50) * 50);
      await h.p.click('#fit'); s = await st(); h.ok(s.rate === near && s.card.includes(near), `подобрали по силе: ${s.R.r} → ${s.card.slice(0, 30)}`);
      for (const [v, id] of [[400, 'fitil'], [650, 'korica'], [1750, 'bubenec'], [2400, 'obsidian'], [1350, 'svitok']]) { await h.p.evaluate((v) => { const r = document.querySelector('#rate'); r.value = v; r.dispatchEvent(new Event('input')); }, v); s = await st(); h.ok(s.on === id && s.card.includes(v), `ползунок ${v} — ${id}`); }
      await h.p.click('#start'); await h.pump(); s = await st(); h.ok(s.g.bot === 'svitok' && s.g.rate === 1350 && !s.g.u && s.pick.rate === 1350 && !s.pick.auto, 'партия началась с этой силой, выбор запомнен'); h.ok(/летописец · 1350/.test(await h.text('#foeInfo')), 'сила видна под именем: ' + await h.text('#foeInfo'));
      await quick('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'); h.ok(await end(), 'мат'); s = await st(); const r = s.p[s.p.length - 1]; h.ok(r.q === 1350 && r.k === 7 && r.f === 'svitok' && !('u' in r) && s.R.n === 5 && s.R.sure, 'в записи сила соперника и число ходов'); h.ok(/Ваша сила — примерно/.test(await h.text('#endRate')), await h.text('#endRate')); await h.shot('rate');
      await h.p.click('#again'); await h.pump(); s = await st(); h.ok(s.g.bot === 'svitok' && s.g.rate === 1350 && s.g.me === 'b', '«Сыграть ещё» — с тем же соперником той же силы'); await h.p.evaluate(() => __app.newGame('bot', 'garda', 'w', 1500));
      await quick('f2f3 e7e5'); await h.undo(); await quick('f2f3 e7e5 g2g4 d8h4'); h.ok(await end(), 'мат нам'); const t = await st(); h.ok(t.p.length === s.p.length + 1 && t.p[t.p.length - 1].u === 1 && t.R.r === s.R.r && t.R.n === 5, 'с отменой хода — в счёт побед идёт, в рейтинг нет'); h.ok(/отменяли/.test(await h.text('#endRate')), await h.text('#endRate'));
      await h.p.click('#other'); await h.p.evaluate(() => document.querySelector('#foes [data-id=garda]').click()); h.ok(/Счёт 0 : 1/.test(await h.text('#foeCard')), 'счёт с этим соперником: ' + await h.text('#foeCard')); await h.p.evaluate(() => document.querySelector('#foes [data-id=moh]').click()); h.ok(/Счёт 2 : 3, ничьих 1/.test(await h.text('#foeCard')), 'прежний счёт Деда Моха цел');
      await h.p.click('#mode [data-v="friend"]'); h.ok(await h.p.evaluate(() => !document.querySelector('#botBox').offsetHeight && !document.querySelector('#side').offsetHeight), 'вдвоём — без лишнего'); await h.p.click('#start'); await h.p.evaluate(() => { __app.engine.start = () => new Promise(() => {}); }); await quick('f2f3 e7e5 g2g4 d8h4'); await end(); h.ok(!await h.text('#endRate') && (await st()).R.n === 5, 'партия вдвоём рейтинг не трогает');
    }],
    ['реплики соперника', { moves: [], mode: 'bot' }, async (h) => { // случай решает нулём: всё, что может прозвучать, звучит
      const play = (l, gift) => h.p.evaluate(async ([l, gift]) => { __app.engine.start = () => new Promise(() => {}); for (const u of l.split(' ')) { let d = false; __app.go(u, gift).then(() => { d = true; }); await pump(() => d); } return [...__app.said]; }, [l, gift]), of = (t) => h.p.evaluate((t) => Object.entries(__app.words[__app.game.bot]).filter(([, l]) => l.includes(t)).map(([k]) => k).join(), t);
      const fresh = async (id, me) => { await h.p.evaluate(([id, me]) => { Math.random = () => 0; __app.engine.start = () => new Promise(() => {}); __app.newGame('bot', id, me, 0); }, [id, me]); return h.p.evaluate(() => [...__app.said]); };
      let s = await fresh('garda', 'b'); h.ok(s.length === 1 && await of(s[0]) === 'start', 'начало: ' + s[0]);
      s = await play('e2e4 e7e5 b1c3 d8h4 c3d5 a7a6 d5c7'); h.ok(s.length === 2 && await of(s[1]) === 'fork', 'вилка королю и ладье: ' + s[1]);
      s = await play('e8d8 c7a8 b7b5 g1f3 h4e4'); h.ok(s.length === 2, 'сразу после — молчит, хотя взяли и дали шах'); s = await play('f1e2 e4c2 d1c2'); h.ok(s.length === 3 && await of(s[2]) === 'lose', 'потом снова говорит, и один раз: ' + s[2]);
      s = await fresh('garda', 'b'); s = await fresh('garda', 'w'); h.ok(await of(s[0]) === 'start', 'бросили начатое — это не реванш');
      s = await play('f2f3 e7e5 g2g4 d8h4'); await h.until("document.querySelector('#dlgEnd').open"); h.ok(/«Ворота были открыты\.»/.test(await h.text('#endText')), 'быстрый мат: ' + await h.text('#endText'));
      s = await fresh('garda', 'w'); h.ok(await of(s[0]) === 'again', 'реванш: ' + s[0]); s = await play('e2e4 e7e5 g1f3 b8c6 f1c4 a7a6 b1c3'); s = await play('g8f6', true); h.ok(await of(s[s.length - 1]) === 'sac', 'отдал фигуру нарочно: ' + s[s.length - 1]);
      s = await fresh('svitok', 'w'); await play('g2g4 g7g6 b1a3 e7e6 a3b5 d8f6 e2e3 f8a3 b2a3 f6a1 a3a4 a1c1 d1c1 f7f5 c1b2 b7b6 b2h8 a7a6 h8g8 e8e7 g8c8'); s = await play('a6b5 c8b8 a8b8 a4b5 e7d6'); const ends = []; for (const t of await play('h2h3 h7h6 h1h2 b8a8 h2h1 a8b8 g1f3 b8a8')) if (await of(t) === 'late') ends.push(t); h.ok(ends.length === 1, 'фигур почти не осталось — Свиток говорит об этом один раз: ' + ends.join(' '));
    }],
    ['игра рассказывает о себе', { moves: 'e2e4 e7e5 g1f3 d8e7 f1e2 e5e4'.split(' '), mode: 'bot', bot: 'moh', set: { spin: 'off' } }, async (h) => { // что второй зритель узнал только сам
      const say = () => h.text('#say'), hush = () => h.p.evaluate(() => { document.querySelector('#say').textContent = ''; __app.engine.start = () => new Promise(() => {}); }), tips = () => h.p.evaluate(() => JSON.parse(localStorage.getItem('app--:tips') || '[]').join()); await hush();
      const put = (l) => h.p.evaluate((l) => { __app.put({ ...__app.game, id: 'x' + l.length, moves: l.split(' '), over: null, u: false }); }, l);
      await h.tap('a1', .5); h.ok(/некуда пойти/.test(await say()), 'фигуре некуда пойти: ' + await say());
      await put('e2e4 e7e5 d2d4 f8b4'); await h.pump(); await hush(); await h.tap('g1', .5); h.ok(/Шах!/.test(await say()), 'шах: ' + await say()); await hush(); await h.tap('b1', .5); h.ok(await say() === '', 'конь закрывает от шаха — подсказывать нечего');
      await put('e2e4 e7e5 d2d4 f8b4 b1c3 a7a6'); await h.pump(); await hush(); await h.tap('c3', .5); h.ok(/закрывает короля/.test(await say()), 'связка: ' + await say());
      await h.p.click('#menu'); h.ok(await h.p.evaluate(() => document.querySelector('#rateNote').getBoundingClientRect().height > 10), 'в меню сказано, что подсказка и отмена снимают партию с рейтинга'); await h.shot('menu-rate'); await h.p.click('#dlgMenu .x');
      const n0 = await h.moves(), asks = () => h.p.evaluate(() => document.querySelector('#dlgBack').open); await h.p.click('#undo'); h.ok(await asks() && /рейтинг/.test(await h.text('#dlgBack')), 'первая отмена в партии на рейтинг — сначала вопрос'); await h.shot('ask-undo'); await h.p.click('#dlgBack [data-close]'); await h.p.waitForTimeout(60); h.ok(await h.moves() === n0 && await h.p.evaluate(() => !__app.game.u), '«Играть дальше» — ничего не изменилось');
      await h.p.click('#undo'); await h.p.click('#back'); await h.pump(); h.ok(await h.moves() !== n0 && await h.p.evaluate(() => __app.game.u && !document.querySelector('dialog[open]')), 'вернули ход, партия без рейтинга'); const n1 = await h.moves(); await h.p.click('#undo'); await h.pump(); h.ok(!await asks() && await h.moves() !== n1, 'дальше в этой партии не спрашиваем');
      await h.p.click('#menu'); h.ok(await h.p.evaluate(() => document.querySelector('#rateNote').getBoundingClientRect().height === 0), 'партия уже не в рейтинге — строки нет'); await h.p.click('#toNew');
      h.ok(/Не закончена партия, соперник — Дед Мох, ход 2\. Новая её заменит\./.test(await h.text('#oldNote')), await h.text('#oldNote')); await h.shot('new-old');
      for (const [w, H] of [[390, 664], [375, 667], [393, 852], [852, 393], [667, 375], [744, 1133]]) { await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForTimeout(80); const hid = await h.p.evaluate(() => { document.querySelector('#dlgNew').scrollTop = 0; return ['#mode', '#foeCard', '#side', '#rate', '#oldNote', '#start'].filter((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = (y) => { const f = document.elementFromPoint(r.x + r.width * .4, y); return f && (e === f || e.contains(f)); }; return !(t(r.y + 3) && t(r.bottom - 3)); }); }); h.ok(!hid.length, `${w}×${H}: цвет, сила и «Начать» видны без прокрутки, хотя партия не закончена ${hid.join(', ')}`); }
      await h.p.setViewportSize({ width: 393, height: 852 }); await h.p.waitForTimeout(80); await h.p.click('#mode [data-v="friend"]'); h.ok(/не поворачивается/.test(await h.text('#pairBox')), 'вдвоём: ' + await h.text('#pairBox')); await h.p.click('#dlgNew .x');
      await h.menu('#openSet'); await h.p.evaluate(() => { document.querySelector('#more').open = true; }); await h.p.click('#openCloud'); await h.p.click('#dlgCloud .x'); h.ok(await h.p.evaluate(() => document.querySelector('#dlgSet').open), 'закрыли облако — снова настройки'); await h.p.click('#dlgSet .x');
    }],
    // виден в первую секунду первого обычного взятия, внизу кадра; при шахе и мате ждёт следующего
    ...[[393, 852], [390, 664], [852, 393]].map(([w, H]) => [`совет о пропуске показа: ${w}×${H}`, { moves: ['e2e4'], w, h: H, set: { spin: 'off', kino: 'hits' } }, async (h) => {
      const go = (pre, mv) => h.p.evaluate(async ([pre, mv]) => {
        const s = __app.stage, el = document.querySelector('#say'), rib = document.querySelector('#call'), V = s.camera.position.constructor, r = { on: null, off: null, end: 0, hit: '', faces: 0, call: '' }; let done = false;
        if (pre) { const d = document.querySelector('#dlgEnd'); if (d.open) d.close(); __app.newGame('friend', 'fitil', 'w'); s.still = true; for (const u of pre.split(' ')) { __app.go(u); await pump(); } }
        const cross = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, head = (p) => { const K = p.K, c = p.g.position.clone(), n = c.clone().setY(c.y + K.height * .86).project(s.camera), t = c.clone().setY(c.y + K.height).project(s.camera); if (n.z > 1 || Math.abs(n.x) > 1 || Math.abs(n.y) > 1) return null; const x = (n.x + 1) / 2 * innerWidth, y = (1 - n.y) / 2 * innerHeight, k = Math.abs(t.y - n.y) / 2 * innerHeight; return { left: x - k, right: x + k, top: y - k, bottom: y + k }; };
        el.style.transition = 'none'; s.still = false; s.shown = -1e9; __app.go(mv).then(() => { done = true; });
        for (let t = 0; t < 14 && !(done && !s.film); t += 1 / 30) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); const on = el.classList.contains('on') && /пропустить/.test(el.textContent), b = el.getBoundingClientRect(); if (rib.classList.contains('on')) { r.call = rib.textContent; if (on && cross(b, rib.getBoundingClientRect())) r.hit += 'лента; '; }
          if (on && r.on === null) { r.on = t; r.see = getComputedStyle(el).visibility; r.box = b.left >= 0 && b.right <= innerWidth && b.top > innerHeight * .6 && b.bottom <= innerHeight - 8; } if (!on && r.on !== null && r.off === null) r.off = t; r.end = t;
          if (on && s.film && s.film.k === 1 && s.film.fade < .3) { s.camera.updateMatrixWorld(); for (const p of new Set([s.film.p, s.film.v])) if (p && s.all.has(p) && p.g.visible && p.mesh.visible) { const f = head(p); if (f) { r.faces++; if (cross(b, f)) r.hit += `${p.id} на ${t.toFixed(1)} с; `; } } } }
        r.left = el.classList.contains('on') && /пропустить/.test(el.textContent); el.style.transition = ''; s.still = true; return r; }, [pre, mv]);
      let r = await go('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6', 'h5f7'); h.ok(r.on === null && r.call === 'Мат', 'первый показ — мат: совета нет');
      r = await go('e2e4 d7d5 g1f3 a7a6', 'f1b5'); h.ok(r.on === null && r.call === 'Шах', 'первый показ — шах: совета нет');
      r = await go(null, 'a6b5'); h.ok(r.on !== null && r.on < .5 && r.see === 'visible' && r.box, `обычное взятие: совет внизу кадра на ${r.on === null ? '—' : r.on.toFixed(2)} с из ${r.end.toFixed(1)}`); h.ok(!r.hit && r.faces > 20, `лиц не закрывает (${r.faces} проверок) ${r.hit}`); h.ok(!r.left && (r.off === null || r.off > r.end - 1), 'показ кончился — надпись ушла');
      r = await go(null, 'e4d5'); h.ok(r.on === null && !r.left, 'дальше — молча'); await h.same('статуи на местах');
      const all = []; for (const [pre, mv] of [['e2e4 d7d5', 'e4d5'], ['e2e4 e7e5 g1f3 a7a6', 'f3e5'], ['e2e4 b8c6 f1b5 a7a6', 'b5c6'], ['a2a4 b7b5 a4b5 a7a6 h2h3 h7h6', 'a1a6'], ['e2e4 e7e5 h2h4', 'd8h4']]) { await h.p.evaluate(() => __app.told.delete('skip')); r = await go(pre, mv); if (r.on === null || r.hit || !r.box) all.push(`${mv}: ${r.on === null ? 'нет совета' : r.hit || 'не внизу'}`); } h.ok(!all.length, 'пешка, рыцарь, слон, ладья, ферзь — совет никому не закрывает лица ' + all.join('; '));
    }]),
    ['вид: пружина у пола, двойное касание, просвечивание', { moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 e1g1 d7d6 b1c3 a7a6 d1d2 a6a5 d2e3 a5a4 e3e1 a4a3'.split(' '), mode: 'bot', bot: 'moh', set: { spin: 'off' } }, async (h) => {
      const cdp = await h.p.context().newCDPSession(h.p), send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), run = (n) => h.p.evaluate((n) => { for (let i = 0; i < n; i++) __app.stage.step(1 / 30); }, n);
      const st = () => h.p.evaluate(() => { const s = __app.stage; return { pol: s.pol, home: s.isHome, top: s.isTop, zoom: s.zoom, view: JSON.parse(localStorage.getItem('app--:view') || 'null'), clear: [...s.clear].map((p) => p.sq + p.seen.toFixed(1)).join(), seen: [...s.all].filter((p) => p.veil).length }; }); await run(20);
      const clear = async (q) => { await h.tap(q, .5); await run(12); const c = (await st()).clear; await h.tap(q, .5); await run(12); return c; };
      h.ok(await clear('f3') === '', 'обычный вид: ход не закрывает никто, все статуи плотные');
      await send('touchStart', 200, 720); for (let y = 700; y > 150; y -= 20) { await send('touchMove', 200, y); await run(1); } const low = (await st()).pol; await send('touchEnd'); await run(40); await h.p.waitForTimeout(40); let v = await st();
      h.ok(low > 1.2 && v.pol < .92 && v.pol > .86, `увели к полу (${low.toFixed(2)}) и отпустили — вид вернулся туда, где доска читается (${v.pol.toFixed(2)})`); h.ok(v.view && Math.abs(v.view.pol - v.pol) < .01 && /дважды/.test(await h.text('#say')), 'свой вид запомнен, сказано, как вернуть обычный');
      await h.tap('e1', .5); await run(12); v = await st(); h.ok(!v.clear, 'ферзь в первом ряду: никто не мешает ' + v.clear); await h.tap('f3', .5); await run(12); v = await st(); await h.shot('glass'); h.ok(/e4/.test(v.clear) && /0\.6/.test(v.clear) && !/f3/.test(v.clear), 'конь f3 бьёт e5 за пешкой e4 — пешка просвечивает: ' + v.clear);
      h.ok(await h.p.evaluate(() => __app.stage.behind.some(([, b]) => b.visible)), 'кольцо взятия видно сквозь неё'); const [bx, by] = await h.p.evaluate(() => __app.stage.screen('h5', 0)); await h.p.touchscreen.tap(bx, by); await run(12); v = await st(); h.ok(!v.clear && !v.seen, 'выбор снят — все снова плотные');
      await h.p.waitForTimeout(500); await h.p.touchscreen.tap(bx, by); await run(3); h.ok(!(await st()).home, 'одно касание вид не трогает'); await h.p.waitForTimeout(500); for (let i = 0; i < 2; i++) { await h.p.touchscreen.tap(bx, by); await h.p.waitForTimeout(90); } await run(30); v = await st(); h.ok(v.home && v.view === null, 'два касания пустого места — обычный вид');
      await h.menu('#view'); await h.until('__app.stage.isTop && !__app.stage.moving'); await h.p.evaluate(() => { const s = __app.stage; s.setView({ az: .7, pol: .02, zoom: 1.6 }); s.onView(); s.step(1 / 30); }); const [cx, cy] = await h.p.evaluate(() => __app.stage.screen('d5', 0)); for (let i = 0; i < 2; i++) { await h.p.touchscreen.tap(cx, cy); await h.p.waitForTimeout(90); } await run(30); v = await st(); h.ok(v.top && v.zoom === 1, 'сверху — снова ровный вид сверху');
    }],
    ...[['срабатывает', 'да'], ['случайно не срабатывает: свой ход', 'ход'], ['случайно не срабатывает: показ и ход соперника', 'показ']].map(([name, part]) => ['двойное касание: ' + name, { moves: 'e2e4 e7e5 g1f3 b8c6'.split(' '), mode: part === 'показ' ? 'bot' : 'friend', bot: 'moh', set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // Касания настоящие, паузы между ними — по часам; сцена всё это время идёт сама, как на устройстве
      const c = await h.p.context().newCDPSession(h.p), rest = (ms) => h.p.waitForTimeout(ms), GAPS = [80, 160, 240, 320, 400];
      const touch = async (steps) => { let t = Date.now() + 20; for (const [ms, type, ...l] of steps) { t += ms; const w = t - Date.now(); if (w > 0) await new Promise((r) => setTimeout(r, w)); await c.send('Input.dispatchTouchEvent', { type, touchPoints: l.map(([x, y], id) => ({ x, y, id })), timestamp: t / 1000 }); } };
      const taps = (gap, ...l) => touch(l.flatMap((q, i) => [[i ? gap : 0, 'touchStart', q], [60, 'touchEnd']])), swipe = (a, b, gap = 0) => [[gap, 'touchStart', a], ...[1, 2, 3, 4].map((i) => [15, 'touchMove', [a[0] + (b[0] - a[0]) * i / 4, a[1] + (b[1] - a[1]) * i / 4]]), [15, 'touchEnd']];
      await h.p.evaluate(() => { const s = __app.stage, L = s.look.bind(s); window.turns = 0; s.look = (o) => { if (o.top !== undefined) window.turns++; return L(o); }; let t = performance.now(); const go = () => { const n = performance.now(); s.step(Math.min(.05, (n - t) / 1000)); t = n; setTimeout(go, 12); }; go();
        window.fresh = (m, mode = 'friend') => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); __app.newGame(mode, 'moh', 'w'); for (const u of m.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); } const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; s.finish(); s.setPosition(map, true); localStorage.setItem('app--:view', 'null'); L({ top: false, az: 0, zoom: 1, sec: 0 }); s.onView(); window.turns = 0; }; });
      const M = 'e2e4 e7e5 g1f3 b8c6', at = (q, y = .02) => h.p.evaluate(([q, y]) => __app.stage.screen(q, y), [q, y]), st = () => h.p.evaluate(() => ({ turns: window.turns, top: __app.stage.isTop, home: __app.stage.isHome, n: __app.game.moves.length, sel: __app.stage.sel && __app.stage.sel.sq })), start = async (m = M, mode) => { await h.p.evaluate(([m, mode]) => fresh(m, mode), [m, mode]); await rest(620); };
      const fro = await h.p.evaluate(() => document.querySelector('#menu').getBoundingClientRect().toJSON()), W = 393;
      if (part === 'да') {
        for (const [w, H, me] of [[393, 852, 'w'], [852, 393, 'w'], [393, 852, 'b']]) {
          await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForFunction(([w, H]) => __app.stage.w === w && __app.stage.h === H, [w, H]); await start(me === 'w' ? M : M + ' f1c4'); if (me === 'b') { await h.p.evaluate(() => { const s = __app.stage; s.setView({ az: Math.PI, pol: s.home, zoom: 1 }); }); await rest(620); }
          const V = await h.p.evaluate(() => { const s = __app.stage, v = s.camera.position.constructor, xy = (x, z) => { const q = new v(x, 0, z).project(s.camera); return [(q.x + 1) / 2 * s.w, (1 - q.y) / 2 * s.h]; }, k = Math.cos(s.az) > 0 ? 1 : -1; s.place(); s.camera.updateMatrixWorld(); return { клетка: s.screen(k > 0 ? 'd5' : 'g5', 0), 'рамка сбоку': xy(-4.15 * k, 0), 'рамка снизу': xy(-2.5 * k, 4.42 * k), зал: s.w < s.h ? [s.w / 2, s.screen(k > 0 ? 'd8' : 'e1', 0)[1] - 105] : [xy(-4.6, 0)[0] - 60, s.h / 2] }; });
          for (const k in V) { const got = []; for (const gap of [80, 160, 240]) { await rest(500); await taps(gap, V[k], [V[k][0] + 6, V[k][1] + 4]); await rest(800); const a = await st(), T = await h.p.evaluate(() => { const s = __app.stage; return s.w < s.h ? [s.w / 2, s.screen(Math.cos(s.az) > 0 ? 'd8' : 'e1', 0)[1] - 60] : [s.screen('a4', 0)[0] - 70, s.h / 2]; }); await taps(gap, T, T); await rest(800); const b = await st(); got.push(a.top && b.home && b.turns - a.turns === 1); } h.ok(got.every(Boolean), `${w}×${H}, ${me === 'w' ? 'белыми' : 'чёрными'}, ${k}: сверху и обратно, паузы 80, 160 и 240 мс — ${got}`); }
        }
        await h.p.setViewportSize({ width: 393, height: 852 }); await rest(200); await start(); const P = await at('d5'); await touch([[0, 'touchStart', P], [60, 'touchEnd']]); await rest(700); let v = await st(); h.ok(!v.turns, 'одно касание вид не трогает'); await rest(500); await taps(420, P, P); await rest(500); v = await st(); h.ok(!v.turns, 'два неспешных касания — тоже'); await touch([[0, 'touchStart', P], [30, 'touchEnd'], [18, 'touchStart', P], [30, 'touchEnd']]); await rest(500); v = await st(); h.ok(!v.turns, 'экран на миг потерял палец (18 мс) — это одно касание');
        await touch(swipe([200, 700], [270, 700])); await rest(600); v = await st(); h.ok(!v.home && !v.top, 'повернули доску'); await taps(120, [200, 180], [200, 180]); await rest(800); v = await st(); h.ok(v.home && v.turns === 1, 'дважды коснулись — сначала ровный обычный вид'); await taps(120, [200, 180], [200, 180]); await rest(800); v = await st(); h.ok(v.top, 'ещё дважды — сверху'); h.ok(await h.p.evaluate(() => JSON.parse(localStorage.getItem('app--:top')) === true), 'вид запомнен');
      } else if (part === 'ход') {
        const own = await at('b1', .45), d5 = await at('d5'), hall = [200, 190], list = {
          'фигура — клетка': [M, async (g) => taps(g, await at('f1', .45), await at('c4')), (v) => v.n === 5], 'фигура — клетка — та же клетка ещё раз': [M, async (g) => { const q = await at('c4'); await taps(g, await at('f1', .45), q, q); }, (v) => v.n === 5],
          'две свои фигуры подряд': [M, (g) => taps(g, own, own.map((x, i) => i ? x - 2 : x + 88)), 0], 'одна фигура дважды': [M, (g) => taps(g, own, own), 0], 'чужая фигура дважды': [M, async (g) => { const q = await at('d7', .3); await taps(g, q, q); }, 0],
          'выбрал и дважды мимо, на клетку': [M, (g) => taps(g, own, d5, d5), (v) => !v.sel], 'выбрал и дважды мимо, в зал': [M, (g) => taps(g, own, hall, hall), (v) => !v.sel], 'выбрал, подумал и дважды мимо': [M, async (g) => { await taps(0, own); await rest(700); await taps(g, d5, d5); }, (v) => !v.sel], 'выбрал и трижды мимо': [M, (g) => taps(g, own, d5, d5, d5), (v) => !v.sel],
          'дважды промахнулся у края фигуры': [M, async (g) => { const q = await h.p.evaluate(() => { const s = __app.stage, c = __app.chess, [x, y] = s.screen('d2', .3); let k = 0; const busy = (t) => [...t.bodies, t.floor].some((q) => q && c.get(q)); while (busy(s.under(x, y - k))) k++; return [x, y - k - 6]; }); await taps(g, q, q); }, 0],
          'дважды рядом с кнопкой': [M, (g) => { const q = [fro.left - 6, fro.top + 30]; return taps(g, q, q); }, 0], 'щипок': [M, (g) => touch([[0, 'touchStart', [150, 420], [240, 460]], [20, 'touchMove', [140, 410], [250, 470]], [20, 'touchMove', [150, 420], [240, 460]], [20, 'touchEnd'], [g, 'touchStart', [150, 420], [240, 460]], [40, 'touchEnd']]), 0],
          'щипок, пальцы не разом': [M, (g) => touch([[0, 'touchStart', d5], [25, 'touchStart', d5, [d5[0] + 20, d5[1] + 8]], [60, 'touchEnd', d5], [20, 'touchEnd'], [g, 'touchStart', d5], [60, 'touchEnd']]), 0], 'касания двумя руками': [M, (g) => taps(g, [60, 190], [330, 190]), 0],
          'два поворота подряд': [M, (g) => touch([...swipe([200, 700], [240, 700]), ...swipe([240, 700], [200, 700], g)]), 0], 'касание, поворот, касание': [M, (g) => touch([[0, 'touchStart', hall], [60, 'touchEnd'], ...swipe(hall, [240, 190], g), [g, 'touchStart', hall], [60, 'touchEnd']]), 0], 'фигуру повели и бросили мимо, касание': [M, async (g) => touch([...swipe(await at('g2', .3), d5), [g, 'touchStart', d5], [60, 'touchEnd']]), (v) => v.n === 4],
          'сверху: фигура — клетка': [M, async (g) => { await h.p.evaluate(() => __app.stage.look({ top: true, az: 0, sec: 0 })); await rest(80); await h.p.evaluate(() => { window.turns = 0; }); await taps(g, await at('f1'), await at('c4')); }, (v) => v.n === 5 && v.top],
        };
        for (const k in list) { const bad = [], [m, act, want] = list[k]; for (const g of GAPS) { await start(m); await act(g); await rest(260); const v = await st(); if (v.turns || (want && !want(v))) bad.push(`${g} мс: ${JSON.stringify(v)}`); } h.ok(!bad.length, `${k}: паузы ${GAPS.join(', ')} мс` + (bad.length ? ' — ' + bad.join('; ') : '')); }
      } else {
        await h.p.evaluate(() => { __app.stage.still = false; __app.engine.start = async () => {}; __app.engine.think = () => new Promise((r) => { window.reply = (u) => r({ best: u, lines: [{ uci: u, cp: 0, pv: [u] }] }); }); });
        const hall = [200, 190], bad = {}, note = (k, g, v, ok = true) => { bad[k] = bad[k] || []; if (v.turns || !ok) bad[k].push(`${g} мс: ${JSON.stringify(v)}`); }, on = (f) => h.p.waitForFunction(f, null, { polling: 5 }), C = 'e2e4 d7d5 b1c3 a7a6';
        for (const g of GAPS) {
          for (const [k, wait] of [['пропуск показа: два касания', 500], ['пропуск показа: четыре касания', 500], ['касания в самом начале показа', 0]]) { await start(C); await h.p.evaluate(() => { __app.go('e4d5'); }); await on(() => !!__app.stage.film); await rest(wait); await taps(g, ...Array(k.includes('четыре') ? 4 : 2).fill(hall)); await rest(300); note(k, g, await st()); }
          for (const late of [0, 200]) { await start(C); await h.p.evaluate(() => { __app.go('e4d5'); }); await on(() => !!__app.stage.film); await on(() => !__app.stage.film); await rest(late); await taps(g, hall, hall); await rest(300); note('показ только что кончился сам: два касания', g, await st()); }
          await start('a2a3 h7h6', 'bot'); await h.p.evaluate(() => { window.reply = null; __app.go('g1f3'); }); await on(() => !!window.reply && !__app.stage.moving); await rest(700); await taps(g, hall, hall); await rest(200); note('соперник думает', g, await st()); const d5 = await at('d5'); await rest(450); await taps(g, d5, d5); await rest(200); note('соперник думает: на клетке', g, await st());
          await rest(450); const go = h.p.evaluate((ms) => new Promise((r) => setTimeout(() => { window.reply('b8c6'); r(); }, ms)), 60 + g / 2); await taps(g, hall, hall); await go; await rest(100); note('соперник пошёл между касаниями', g, await st()); await on(() => __app.game.moves.length === 4 && __app.idle); await taps(g, hall, hall); await rest(200); note('соперник только что пошёл', g, await st());
          if (g < 300) { await rest(500); await taps(g, hall, hall); await rest(750); const v = await st(); note('а на своём ходу — работает', g, { ...v, turns: 0 }, v.top); }
        }
        for (const k in bad) h.ok(!bad[k].length, `${k}: паузы ${GAPS.filter((g) => g < 300 || !k.startsWith('а на')).join(', ')} мс` + (bad[k].length ? ' — ' + bad[k].join('; ') : ''));
        await h.p.evaluate(() => { window.reply = null; const s = __app.stage; s.setView({ az: .5, pol: .6, zoom: 1 }); s.onView(); }); await rest(300); await h.p.evaluate(() => { __app.go(__app.chess.moves({ verbose: true })[0].from + __app.chess.moves({ verbose: true })[0].to); }); await on(() => !!window.reply && !__app.stage.moving); await rest(700); await taps(120, hall, hall); await rest(800); h.ok((await st()).home, 'свой вид можно вернуть, и пока соперник думает');
      }
    }]),
    ['окна под пальцем: прокрутка, ползунок, ряд соперников', { moves: ['e2e4'], mode: 'bot', bot: 'moh', w: 320, h: 568 }, async (h) => { // touch-action у окон — manipulation: двойное касание не приближает, а всё остальное палец делает как прежде
      const c = await h.p.context().newCDPSession(h.p), drag = async (a, b) => { const send = (type, q) => c.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [{ x: q[0], y: q[1] }] : [] }); await send('touchStart', a); for (let i = 1; i <= 12; i++) { await send('touchMove', [a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12]); await h.p.waitForTimeout(16); } await send('touchEnd'); await h.p.waitForTimeout(350); };
      const top = (q) => h.p.evaluate((q) => { const e = document.querySelector(q); return [e.scrollTop, e.scrollHeight - e.clientHeight, e.scrollLeft]; }, q), box = (q) => h.p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }, q);
      for (const [name, q, open] of [['настройки', '#dlgSet', () => h.menu('#openSet').then(() => h.p.evaluate(() => { document.querySelector('#more').open = true; document.querySelector('#dlgSet').scrollTop = 0; }))], ['новая партия', '#dlgNew', () => h.p.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }).then(() => h.menu('#toNew'))]]) {
        await open(); await h.p.waitForTimeout(450); const a = await top(q); await drag([160, 430], [160, 180]); const b = await top(q); h.ok(a[1] > 60 && b[0] > a[0] + 50, `${name}: окно прокручивается пальцем (${a[0]} → ${Math.round(b[0])} из ${a[1]})`);
        h.ok(await h.p.evaluate((q) => [...document.querySelectorAll(q + ', ' + q + ' *')].every((e) => { for (; e; e = e.parentElement) if (/none|manipulation|pan/.test(getComputedStyle(e).touchAction)) return true; return false; }), q), `${name}: двойное касание ничего не приблизит`);
      }
      await h.p.evaluate(() => { document.querySelector('#rate').scrollIntoView({ block: 'center' }); }); await h.p.waitForTimeout(200); let r = await box('#rate'), v = await h.p.inputValue('#rate'), y = r[1] + r[3] / 2; const k = (v - 400) / 2000, x = r[0] + 14 + (r[2] - 28) * k; await drag([x, y], [r[0] + r[2] * .85, y]); const v2 = await h.p.inputValue('#rate'); h.ok(+v2 > +v + 400, `ползунок силы едет за пальцем: ${v} → ${v2}`);
      await h.p.evaluate(() => { document.querySelector('#foes').scrollIntoView({ block: 'center' }); document.querySelector('#foes').scrollLeft = 0; }); await h.p.waitForTimeout(300); r = await box('#foes'); await drag([260, r[1] + r[3] / 2], [90, r[1] + r[3] / 2]); const f = await top('#foes'); h.ok(f[2] > 60, `ряд соперников листается (${Math.round(f[2])})`);
    }],
    ['попадание пальцем в обычном виде', { moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8 b1d2 a7a6 c4b3 c5a7 h2h3 h7h6 f1e1 f8e8 d2f1 c8e6 b3e6 e8e6 c1e3 a7e3 f1e3 d6d5 d1c2 d8d7'.split(' '), mode: 'bot', set: { spin: 'off' } }, async (h) => { // поменяли наклон или размер — середина клетки обязана попадать всегда, край — почти всегда
      for (const [w, H] of [[393, 852], [852, 393], [375, 667], [744, 1133]]) {
        await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForFunction(([w, H]) => __app.stage.w === w && __app.stage.h === H, [w, H]); await h.p.waitForTimeout(80); const r = await h.p.evaluate(() => {
          const s = __app.stage, c = __app.chess, V = s.camera.position.constructor; s.step(0); s.place(); s.camera.updateMatrixWorld(); const R = { body: [0, 0], mid: [0, 0], edge: [0, 0] };
          const xy = (x, y, z) => { const v = new V(x, y, z).project(s.camera); return [(v.x + 1) / 2 * s.w, (1 - v.y) / 2 * s.h]; }, at = (q) => [q.charCodeAt(0) - 100.5, 4.5 - q[1]], own = (q) => { const p = q && c.get(q); return !!p && p.color === 'w'; }, can = (q) => c.moves({ square: q }).length > 0;
          for (const p of s.pieces.values()) if (p.side === 'w' && can(p.sq)) {
            const [x, z] = at(p.sq), to = new Set(c.moves({ square: p.sq, verbose: true }).map((m) => m.to)); for (const f of [.05, .3, .6]) { const t = s.under(...xy(x, p.K.height * f, z)); R.body[1]++; if ([...t.bodies, t.floor].filter(own).filter(can)[0] === p.sq) R.body[0]++; }
            for (const m of to) for (const ox of [-.42, 0, .42]) for (const oz of [-.42, 0, .42]) { const [a, b] = at(m), k = ox || oz ? 'edge' : 'mid', t = s.under(...xy(a + ox, 0, b + oz)), hit = t.bodies.find((q) => to.has(q)) || (t.floor && to.has(t.floor) && (!own(t.bodies[0]) || t.bodies[0] === p.sq || t.off < .36) ? t.floor : null); R[k][1]++; if (hit === m) R[k][0]++; }
          } return R; });
        h.ok(r.body[0] === r.body[1] && r.mid[0] === r.mid[1] && r.edge[0] / r.edge[1] > .97, `${w}×${H}: фигуры ${r.body.join(' из ')}, середины клеток ${r.mid.join(' из ')}, у самых границ ${r.edge.join(' из ')}`);
      }
    }],
    ['окно новой партии на всех экранах', { moves: [], mode: 'bot' }, async (h) => {
      for (const [w, H] of [[393, 852], [375, 667], [852, 372], [667, 375], [744, 1133], [1133, 744]]) {
        await h.p.setViewportSize({ width: w, height: H }); await h.p.evaluate(() => document.querySelector('#toNew').click()); await h.p.waitForTimeout(60);
        const bad = await h.p.evaluate(() => { const b = [], d = document.querySelector('#dlgNew'), D = d.getBoundingClientRect(); for (const q of ['#start', '#foeCard', '#rate', '#side', '#mode', '#dlgNew .x']) { const r = document.querySelector(q).getBoundingClientRect(); if (r.left < D.left || r.right > D.right) b.push(q + ' шире окна'); if (q !== '#foeCard' && r.height < 44) b.push(q + ' мелко ' + r.height); } const s = document.querySelector('#start').getBoundingClientRect(); if (s.bottom > D.bottom || s.top < D.top) b.push('кнопка «Начать» не видна'); if (d.scrollWidth > d.clientWidth + 1) b.push('вбок'); for (const e of document.querySelectorAll('#foeCard b, #foeCard em, #foeCard p')) if (e.scrollWidth > e.clientWidth + 1) b.push('обрезано ' + e.textContent); const over = d.scrollHeight - d.clientHeight; return [b.join(), over]; });
        h.ok(!bad[0] && bad[1] < (H < 700 && w < H ? 120 : H < 380 && w < 700 ? 90 : 24), `${w}×${H}: ${bad}`); await h.p.evaluate(() => document.querySelector('#dlgNew').close());
      }
    }],
    ['Ход касанием и отмена', { moves: [], mode: 'bot' }, async (h) => {
      await h.move('e2', 'e4'); h.ok(await h.until('__app.game.moves.length === 2 && __app.idle'), 'сходили e4, Фитиль ответил'); await h.same('статуи на местах'); await h.shot('play');
      await h.undo(); await h.pump(); h.ok(await h.moves() === '', 'отмена вернула оба хода'); await h.same('статуи вернулись');
      await h.move('d2', 'd4'); await h.undo(); await h.pump(); await h.p.waitForTimeout(900); await h.pump();
      h.ok(await h.moves() === '', 'отмена посреди движения: ход снят, запоздалый ответ бота не пришёл'); await h.same('статуи на местах');
      await h.move('g1', 'f3'); await h.until('__app.game.moves.length === 2 && __app.idle'); const m = await h.moves();
      await h.p.reload(); await h.boot(); await h.pump(); h.ok(await h.moves() === m, 'перезагрузили — партия на месте: ' + m); await h.same('статуи на местах');
    }],
    ['Перетаскивание', { moves: 'e2e4 d7d5'.split(' '), mode: 'bot' }, async (h) => { // палец: касания идут настоящими событиями экрана
      const c = await h.p.context().newCDPSession(h.p), at = (q) => h.p.evaluate((q) => __app.stage.screen(q, .02), q), send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), step = () => h.p.evaluate(() => { for (let i = 0; i < 12; i++) __app.stage.step(1 / 30); });
      const st = () => h.p.evaluate(() => { const s = __app.stage, H = s.held; return { held: H && H.sq, to: H && H.to, y: H ? H.p.g.position.y : 0, aim: s.aim.visible, az: s.az, pol: s.pol, sel: s.sel && s.sel.sq, dots: s.marks.children.length }; });
      const drag = async (a, x, y, end = true) => { const [ax, ay] = await at(a); await send('touchStart', ax, ay - 6); for (let i = 1; i <= 6; i++) { await send('touchMove', ax + (x - ax) * i / 6, ay - 6 + (y - ay + 6) * i / 6); } await step(); const v = await st(); if (end) { await send('touchEnd'); await h.p.waitForTimeout(30); } return v; };
      await h.p.evaluate(() => { __app.engine.start = async () => {}; __app.engine.think = () => new Promise((r) => { window.reply = (u) => r({ best: u, lines: [{ uci: u, cp: 0, pv: [u] }] }); }); }); // соперник ходит, когда скажем
      const reply = async (u) => { await h.p.evaluate((u) => reply(u), u); h.ok(await h.until(`__app.game.moves[__app.game.moves.length - 1] === '${u}' && __app.idle`), 'соперник ответил ' + u); };
      const v0 = await st(); let [x, y] = await at('f3'), v = await drag('g1', x, y);
      h.ok(v.held === 'g1' && v.to === 'f3' && v.aim && v.y > .5, 'повели коня: поднялся, клетка под пальцем подсвечена — ' + v.to); h.ok(v.az === v0.az && v.pol === v0.pol, 'доска при этом не крутится');
      await h.p.evaluate(() => pump(() => !__app.stage.moving)); h.ok((await h.moves()).endsWith('g1f3'), 'отпустили — ход сделан'); await h.same('конь стоит ровно на клетке');
      [x, y] = await at('d5'); v = await drag('b1', x, y); h.ok(v.held === 'b1' && !v.to && v.dots > 3, 'соперник думает: фигуру можно взять, видно, куда она пойдёт, но хода нет'); await h.p.evaluate(() => pump(() => !__app.stage.moving)); h.ok((await h.moves()).endsWith('g1f3'), 'ход не сделан'); await h.same('конь вернулся');
      await reply('g8f6');
      [x, y] = await at('a6'); v = await drag('e4', x, y); h.ok(v.held === 'e4' && !v.to && !v.aim, 'мимо возможных клеток — подсветки нет'); await h.p.evaluate(() => pump(() => !__app.stage.moving)); await h.same('пешка вернулась'); h.ok((await st()).sel === 'e4', 'и осталась выбранной');
      [x, y] = await at('d5'); v = await drag('e4', x, y); h.ok(v.to === 'd5', 'взятие: клетка жертвы подсвечена'); await h.p.evaluate(() => pump(() => !__app.stage.moving)); h.ok((await h.moves()).endsWith('e4d5'), 'взяли');
      await reply('f6d5'); await h.same('после показов все на местах');
      const a0 = await st(); [x, y] = await at('e4'); await drag('e5', x + 60, y); await step(); h.ok(Math.abs((await st()).az - a0.az) > .05, 'повели от пустой клетки — вид повернулся'); await h.p.evaluate(() => __app.stage.look({ az: 0, top: false, sec: 0 }));
      [x, y] = await at('d4'); const [bx, by] = await at('d8'); const b0 = await st(); await drag('d8', bx + 60, by + 5); await step(); h.ok(Math.abs((await st()).az - b0.az) > .05, 'повели от чужой фигуры — тоже вид'); await h.p.evaluate(() => __app.stage.look({ az: 0, top: false, sec: 0 }));
      v = await drag('f1', x, y, false); h.ok(v.held === 'f1', 'слон в руке'); await h.shot('drag'); await h.p.evaluate(() => __app.stage.drop_()); await send('touchEnd'); await h.p.evaluate(() => pump(() => !__app.stage.moving)); await h.same('сброшен посреди пути — вернулся');
    }],
    ...[['iPhone', 393, 852], ['iPhone лёжа', 852, 393], ['iPad', 744, 1133], ['iPhone, вид сверху', 393, 852, true]].map(([name, w, H, top]) => [`Фигура идёт на ту клетку, где палец: ${name}`, { moves: 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 d2d4 e5d4 h2h4 h7h5 h1h3 a8b8'.split(' '), mode: 'friend', set: { spin: 'off' }, w, h: H }, async (h) => { // палец — в середину каждой возможной клетки
      if (top) { await h.menu('#view'); await h.until('__app.stage.isTop && !__app.stage.moving'); }
      const c = await h.p.context().newCDPSession(h.p), send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), at = (q, y = .02) => h.p.evaluate(([q, y]) => __app.stage.screen(q, y), [q, y]);
      const all = await h.p.evaluate(() => { const o = {}; for (const m of __app.chess.moves({ verbose: true })) (o[m.from] = o[m.from] || new Set()).add(m.to); return Object.entries(o).map(([a, b]) => [a, [...b]]); }); let n = 0, slow = 0, raised = 0; const miss = [];
      for (const [from, list] of all) { const [ax, ay] = await at(from); await send('touchStart', ax, ay - 4); await send('touchMove', ax + 6, ay - 20); await send('touchMove', ax + 10, ay - 30);
        for (const to of list) { const [x, y] = await at(to); await send('touchMove', x, y); n++; const quick = await h.p.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); return __app.stage.held && __app.stage.held.to; }); /* движение пальца браузер отдаёт раз в кадр */ if (quick !== to) slow++; const v = await h.p.evaluate(() => { const s = __app.stage; for (let i = 0; i < 10; i++) s.step(1 / 30); return s.held && { to: s.held.to, up: s.held.p.g.position.y, halo: s.halo.visible }; }); if (!v || v.to !== to) miss.push(`${from}-${to}: ${v && v.to}`); else if (v.up > .5 && v.halo) raised++; }
        await h.p.evaluate(() => __app.stage.drop_()); await send('touchEnd'); await h.p.evaluate(() => pump(() => !__app.stage.moving)); }
      h.ok(n > 25 && !miss.length, `${n} клеток, мимо — ${miss.length}${miss.length ? ': ' + miss.slice(0, 4).join(', ') : ''}`); h.ok(!slow, 'клетка верная сразу, а не через мгновение: ' + slow); h.ok(raised === n, 'фигура приподнята, вокруг клетки кольцо'); await h.same('все вернулись на места');
    }]),
    ['Показ взятия по значению', { moves: 'e2e4 d7d5'.split(' '), set: { spin: 'off', kino: 'hits' } }, async (h) => { // weight: 2 — всегда целиком, 1 — целиком, если показа только что не было, 0 — коротко
      const r = await h.p.evaluate(() => [
        ['первый такой бой за партию', 'e2e4 d7d5 e4d5', 1],
        ['ответ на той же клетке', 'e2e4 d7d5 e4d5 d8d5', 0],
        ['пешка пешку второй раз', 'e2e4 d7d5 e4d5 c7c6 d5c6', 0],
        ['ферзь зевнул: взял пешку, его взяли', 'e2e4 e7e5 d1h5 b8c6 h5e5 c6e5', 2],
        ['размен ферзей, ответ', 'e2e4 e7e5 d2d4 e5d4 d1d4 d8f6 d4f6 g8f6', 0],
        ['ладья взяла пешку, её взяли', 'a2a4 b7b5 a4b5 a7a6 a1a6 a8a6', 0],
        ['слон взял пешку, слона взяли', 'e2e4 a7a6 f1a6 h7h6 a6b7 c8b7', 0],
        ['конь коня — впервые', 'e2e4 d7d5 e4d5 g8f6 b1c3 f6d5 a2a3 a7a6 c3d5', 1],
        ['ферзя', 'e2e4 e7e5 d1h5 a7a6 h5e5 f8e7 a2a3 b8c6 b2b3 c6e5', 2],
        ['с первым шахом', 'e2e4 e7e5 g1f3 a7a6 f3e5 b7b6 f1c4 h7h6 c4f7', 2],
        ['со вторым шахом, бой впервые', 'e2e4 f7f5 d1h5 g7g6 h5g6', 1],
        ['конь пешку второй раз', 'd2d4 d7d5 c2c4 d5c4 b1a3 a7a6 a3c4 h7h6 c4e5 h6h5 e5f3 e7e5 f3e5', 0],
        ['на проходе — свой бой', 'h2h4 g7g5 h4g5 a7a6 e2e4 a6a5 e4e5 d7d5 e5d6', 1],
        ['взяла и превратилась', 'e2e4 f7f5 e4f5 g7g6 f5g6 a7a6 g6g7 a6a5 g7f8q', 2],
        ['с матом', 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7', 2],
      ].map(([t, l, want]) => { __app.put({ ...__app.game, moves: l.split(' ') }); const c = __app.chess, h = c.history({ verbose: true }), m = h[h.length - 1]; return [t, m.san, __app.weight(), want, h.length === l.split(' ').length]; }));
      for (const [t, san, got, want, all] of r) h.ok(got === want && all, `${t} (${san}) — ${['коротко', 'целиком', 'всегда целиком'][got]}${all ? '' : ', ходы не те'}`);
      const u = await h.p.evaluate(async () => { // отмена и новая партия: счёт показанного возвращается сам
        const o = [], go = async (m) => { __app.go(m); await pump(); return __app.weight(); }; __app.newGame('friend', 'fitil', 'w'); for (const m of ['e2e4', 'd7d5']) await go(m); o.push(await go('e4d5')); document.querySelector('#undo').click(); await pump(); o.push(await go('e4d5')); await go('c7c6'); o.push(await go('d5c6')); __app.newGame('friend', 'fitil', 'w'); await pump(); for (const m of ['d2d4', 'e7e5']) await go(m); o.push(await go('d4e5')); return o; });
      h.ok(u.join() === '1,1,0,1', 'взяли, отменили, взяли снова — целиком; второй раз — коротко; в новой партии — опять целиком: ' + u);
    }],
    ['Фигура в руке не теряется', { moves: 'e2e4 d7d5'.split(' '), mode: 'bot' }, async (h) => { // край экрана, второй палец, поворот, свернули, ход с другого устройства, отмена
      const c = await h.p.context().newCDPSession(h.p), at = (q) => h.p.evaluate((q) => __app.stage.screen(q, .02), q), send = (type, ...l) => c.send('Input.dispatchTouchEvent', { type, touchPoints: l.map(([x, y], id) => ({ x, y, id })) });
      await h.p.evaluate(() => { __app.engine.start = async () => {}; __app.engine.think = () => new Promise(() => {}); });
      const step = () => h.p.evaluate(() => { for (let i = 0; i < 10; i++) __app.stage.step(1 / 30); }), calm = () => h.p.evaluate(() => pump(() => !__app.stage.moving)), held = () => h.p.evaluate(() => { const s = __app.stage, H = s.held; return H ? H.sq + (s.aim.visible ? '+' : '') : ''; });
      const take = async (sq, x, y) => { const [a, b] = await at(sq); await send('touchStart', [a, b - 6]); for (let i = 1; i <= 5; i++) await send('touchMove', [a + (x - a) * i / 5, b - 6 + (y - b + 6) * i / 5]); await step(); return held(); };
      const back = async (t, n = 2) => { await calm(); const b = await h.p.evaluate(() => same()), k = await h.p.evaluate(() => [__app.game.moves.length, !!__app.stage.held, __app.stage.aim.visible, [...__app.stage.all].some((p) => p.g.position.y > .01)]); h.ok(!b && k[0] === n && !k[1] && !k[2] && !k[3], t + (b || k.slice(1).some(Boolean) ? ` — ${b} ${k}` : '')); };
      const [mx, my] = await at('d4');
      h.ok(await take('b1', 1, my), 'палец у левого края'); await send('touchCancel'); await back('система забрала касание — конь на месте');
      h.ok(await take('b1', -20, my), 'палец ушёл за край'); await send('touchEnd'); await back('отпустили за краем — на месте');
      h.ok(await take('b1', mx, my), 'второй палец'); await send('touchStart', [mx, my], [mx + 90, my + 60]); await step(); h.ok(!(await held()), 'лёг второй палец — фигуру отпустили'); await send('touchEnd'); await back('и она на месте');
      h.ok(await take('b1', mx, my), 'поворот телефона'); await h.p.setViewportSize({ width: 852, height: 393 }); await h.p.waitForTimeout(80); await step(); h.ok(!(await held()), 'повернули — фигуру отпустили'); await send('touchEnd'); await back('и она на месте'); await h.p.setViewportSize({ width: 393, height: 852 }); await h.p.waitForTimeout(80); await step();
      h.ok(await take('b1', mx, my), 'свернули приложение'); await h.p.evaluate(() => window.dispatchEvent(new Event('blur'))); await back('на месте'); await send('touchEnd');
      h.ok(await take('b1', mx, my), 'партию продолжили на другом устройстве'); await h.p.evaluate(() => { const g = __app.game; __app.put({ ...g, moves: [...g.moves, 'e4d5', 'd8d5'] }); }); await step(); h.ok(!(await held()), 'пришла новая партия — рука пуста'); await send('touchEnd'); await back('доска — из новой партии', 4);
      h.ok(await take('b1', mx, my), 'отмена хода с фигурой в руке'); await h.p.evaluate(() => __app.undo()); await send('touchEnd'); await back('на месте, ход отменён', 2);
      const [x, y] = await at('c3'); await take('b1', x, y + 34); await send('touchEnd'); await back('после всего этого ход рукой работает', 3);
    }],
    ['Подсказка и ничья', { moves: 'e2e4 e7e5 g1f3 b8c6'.split(' '), mode: 'bot', bot: 'svitok' }, async (h) => {
      const st = () => h.p.evaluate(() => ({ s: __app.game.s, toast: document.querySelector('#say').textContent, sel: __app.stage.sel && __app.stage.sel.sq, best: __app.stage.marked.filter((m) => m[0] === 'best').map((m) => m[1]).join() }));
      const say = (cp, best) => h.p.evaluate(([cp, best]) => { __app.engine.start = async () => {}; __app.engine.think = async () => ({ best, lines: [{ uci: best, cp, pv: [best] }] }); }, [cp, best]);
      await say(20, 'f1b5'); await h.menu('#hint'); await h.p.waitForTimeout(60); let v = await st(); h.ok(v.best === 'f1' && !v.sel && v.s === 1, 'подсказка: светится фигура — ' + v.best); await h.shot('hint');
      await h.tap('f1', .45); v = await st(); h.ok(v.best === 'b5' && v.sel === 'f1', 'коснулись её — видно куда: ' + v.best);
      await h.menu('#hint'); await h.p.waitForTimeout(60); h.ok((await st()).s === 1, 'та же позиция — подсказка та же, второй раз не считается');
      await h.menu('#draw'); await h.p.waitForTimeout(60); v = await st(); h.ok(/^«.+[.!?…]»$/.test(v.toast) && (await h.p.evaluate(() => !__app.game.over)), 'в начале партии ничью не примет: ' + v.toast); await h.shot('noDraw');
      await h.menu('#draw'); await h.p.waitForTimeout(60); h.ok(/уже ответил\./.test((await st()).toast), 'второй раз подряд — не переспросить');
      await h.p.evaluate(() => { document.querySelector('#menu').click(); }); await h.p.waitForTimeout(300); await h.p.screenshot({ path: path.join(WORK, 'game-menu7.png') }); await h.p.evaluate(() => document.querySelector('#dlgMenu').close());
      const long = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6 d2b3 a6a5 c1e3 a5a4 b3d2 c8d7 a1c1 f8c8 c2b1 c7b7 d2f1 a4a3 b2b3 h7h6 f1g3 e7f8'.split(' ');
      const at = async (cp) => { await h.p.evaluate((m) => { const s = __app; s.put({ ...s.game, moves: m, over: null, counted: false, s: 0, u: false, id: 'draw' + Date.now().toString(36) }); }, long); await say(cp, 'h3h4'); };
      await at(-300); await h.menu('#draw'); await h.p.waitForTimeout(80); h.ok(!(await h.p.evaluate(() => __app.game.over)), 'соперник стоит лучше — отказ');
      await at(10); await h.menu('#draw'); await h.p.waitForSelector('#dlgEnd[open]'); v = await h.p.evaluate(() => ({ over: __app.game.over, h: document.querySelector('#hEnd').textContent, t: document.querySelector('#endText').textContent, last: __app.shelves.past(__app.shelves.on).p.slice(-1)[0] }));
      h.ok(v.over === 'd' && v.h === 'Ничья' && /Договорились на ничью/.test(v.t) && v.last.y === 'agree' && v.last.r === '' && !v.last.u, 'равная позиция — согласился, партия записана ничьей: ' + v.t); await h.p.click('#dlgEnd [data-close]'); await h.same('фигуры на местах');
      await h.p.reload(); await h.boot(); h.ok((await h.p.evaluate(() => __app.game.over)) === 'd', 'открыли снова — партия закончена');
      await h.p.evaluate(() => { const s = __app; s.put({ ...s.game, mode: 'friend', over: null, counted: false, id: 'drawfriend1' }); }); await h.menu('#draw'); h.ok(await h.p.isVisible('#dlgDraw'), 'вдвоём — спрашиваем второго'); await h.p.click('#agree'); await h.p.waitForSelector('#dlgEnd[open]'); h.ok((await h.text('#hEnd')) === 'Ничья', 'согласны — ничья');
    }],
    ['Касание посреди показа', { moves: 'e2e4 d7d5 g1f3 d5e4 b1c3 b8c6'.split(' '), mode: 'bot', motion: true, set: { kino: 'hits' } }, async (h) => { // одно касание: показ кончился, и своя фигура уже выбрана
      await h.p.evaluate(() => { __app.engine.start = async () => {}; __app.engine.think = () => new Promise((r) => { window.reply = (u) => r({ best: u, lines: [{ uci: u, cp: 0, pv: [u] }] }); }); }); await h.pump();
      const state = () => h.p.evaluate(() => ({ film: !!__app.stage.film, sel: __app.stage.sel && __app.stage.sel.sq, dots: __app.stage.marked.filter((m) => /^(dot|hit)/.test(m[0])).length, pale: __app.stage.marked.some((m) => /2$/.test(m[0])), n: __app.game.moves.length }));
      const during = async (from, what, sq) => { const [x, y] = await h.p.evaluate((q) => __app.stage.screen(q, .45), sq); // место фигуры в обычном виде: показ уже увёл камеру
        const sec = await h.p.evaluate(async ([m, x, y]) => { const s = __app.stage, n0 = __app.game.moves.length; if (m.bot) window.reply(m.uci); else __app.go(m.uci); for (let i = 0; i < 700 && !(__app.game.moves.length > n0 && s.moving); i++) { s.step(1 / 30); await new Promise((r) => setTimeout(r, 8)); } for (let i = 0; i < (m.bot ? 8 : 24); i++) { s.step(1 / 30); await new Promise((r) => setTimeout(r)); } const film = !!s.film; const c = document.querySelector('#hall'), o = { pointerId: 7, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: true }; c.dispatchEvent(new PointerEvent('pointerdown', o)); c.dispatchEvent(new PointerEvent('pointerup', o)); let n = 0; while (n < 200 && !(s.sel && !s.film)) { s.step(1 / 60); n++; await new Promise((r) => setTimeout(r)); } return { t: n / 60, kino: film }; }, [{ uci: from[0], bot: from[1] }, x, y]);
        const v = await state(); h.ok(v.sel === sq && v.dots > 0 && !v.film, `${what}: касание — через ${sec.t.toFixed(2)} с выбран ${v.sel}, ходов показано ${v.dots}`); return { ...sec, ...v }; };
      let v = await during(['c3e4', false], 'своё взятие в кино', 'f1'); h.ok(v.kino && v.t < .6, 'это было кино, ждать почти не пришлось'); h.ok(v.pale, 'соперник ещё думает — точки бледнее');
      await h.tap('f1', .45); v = await during(['c8g4', true], 'тихий ход соперника', 'd2'); h.ok(v.t < .5 && !v.pale && v.n === 8, 'теперь наш ход — точки обычные'); await h.same('все на местах');
      await h.menu('#openSet'); h.ok(await h.p.evaluate(() => { const e = document.querySelector('#kinoHint'); return e.checkVisibility() && e.textContent.startsWith('«Главное» — '); }), 'под выбором сказано, что значит «Главное»'); await h.shot('kino-hint'); await h.p.click('#dlgSet [data-close]');
    }],
    ['Рокировки', { moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 d7d6 d2d3 c8g4 c1e3 d8d7 b1c3'.split(' '), set: { spin: 'off' } }, async (h) => {
      await h.p.evaluate(() => { __app.go('e8c8'); }); await h.pump(); h.ok((await h.fen()).startsWith('2kr1bnr/'), 'длинная у чёрных'); await h.same('статуи на местах');
      await h.p.evaluate(() => __app.stage.look({ az: 0, sec: 0 })); await h.move('e1', 'g1'); await h.pump(); h.ok(/R2Q1RK1 b/.test(await h.fen()), 'короткая у белых, касанием'); await h.same('статуи на местах');
      h.ok(/0-0-0/.test(await h.text('#moves')) && /Кf3/.test(await h.text('#moves')), 'запись по-русски');
    }],
    ['Взятие, взятие на проходе', { moves: 'e2e4 a7a6 e4e5 d7d5'.split(' '), set: { spin: 'off' } }, async (h) => {
      await h.move('e5', 'd6'); h.ok(await h.p.evaluate(() => __app.stage.moving), 'фигура пошла'); await h.pump();
      h.ok((await h.fen()).startsWith('rnbqkbnr/1pp1pppp/p2P4/8/'), 'сбитая пешка исчезла с d5'); await h.same('статуи на местах');
      for (const u of ['d8d6', 'b1c3', 'd6d2', 'c1d2', 'b8c6', 'c3b5', 'a6b5', 'f1b5']) { await h.p.evaluate((x) => { __app.go(x); }, u); await h.pump(); } await h.same('ферзь, слон, конь, пешка бьют — после каждого все на местах');
      h.ok(await h.p.evaluate(() => document.querySelectorAll('#foeWon .ic, #myWon .ic').length) === 6, 'шесть сбитых показаны'); h.ok(await h.p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), a = r('#foeWon'), t = r('#top'), b = r('#myWon'); return a.height < 40 && b.height < 40 && a.right < innerWidth - 10 && a.top >= t.top && b.right < innerWidth - 10 && __app.stage.inset.top < r('#foeFace').bottom + 10; }), 'взятые — одним рядом, доску не сдвигают'); await h.shot('taken');
    }],
    // Всё, что делает палец, — настоящим касанием: после него браузер шлёт ещё и click, вызов функции этого не заметит
    ...[['белые', 393, 852, 'h2h4 g7g5 h4g5 h7h6 g5h6 g8f6 h6h7 h8g8', 'h7', 'h8', 'g8', 'QRBN'], ['чёрные', 393, 852, 'a2a3 h7h5 g2g4 h5g4 h2h3 g4h3 g1f3 h3h2 h1g1', 'h2', 'h1', 'g1', 'qrbn'], ['белые, 320×640', 320, 640, 'h2h4 g7g5 h4g5 h7h6 g5h6 g8f6 h6h7 h8g8', 'h7', 'h8', 'g8', 'QRBN'], ['чёрные, лёжа 667×375', 667, 375, 'a2a3 h7h5 g2g4 h5g4 h2h3 g4h3 g1f3 h3h2 h1g1', 'h2', 'h1', 'g1', 'qrbn']].map(([who, w, H, moves, from, step, take, all]) => [`Превращение настоящим касанием: ${who}`, { moves: moves.split(' '), set: { spin: 'off', kino: 'off' }, w, h: H }, async (h) => {
      const c = await h.p.context().newCDPSession(h.p), n = moves.split(' ').length, open = () => h.p.evaluate(() => document.querySelector('#dlgPromo').open), at = (q, y) => h.p.evaluate(([q, y]) => __app.stage.screen(q, y), [q, y]);
      const HOW = {
        касание: async (x, y) => h.p.touchscreen.tap(x, y), мышь: async (x, y) => h.p.mouse.click(x, y), двойное: async (x, y) => { await h.p.touchscreen.tap(x, y); await h.p.touchscreen.tap(x, y); },
        долгое: async (x, y) => { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await h.p.waitForTimeout(900); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); },
      };
      const pick = async () => { for (let i = 0; i < 3 && !(await h.p.evaluate((q) => __app.stage.sel && __app.stage.sel.sq === q, from)); i++) await h.tap(from, .45); };
      const VIEW = { обычный: () => __app.stage.look({ az: 0, sec: 0 }), 'с другой стороны': () => __app.stage.look({ az: Math.PI, sec: 0 }), сверху: () => __app.stage.look({ top: true, az: 0, sec: 0 }) }; let k = 0;
      for (const [view, f] of Object.entries(VIEW)) { await h.p.evaluate(f); await h.p.evaluate(() => { for (let i = 0; i < 40; i++) __app.stage.step(1 / 30); });
        for (const how of Object.keys(HOW)) {
          const to = k % 2 ? step : take, i = k++ % 4; await pick(); const [x, y] = await at(to, view === 'сверху' ? .02 : .2); await HOW[how](x, y); await h.p.waitForTimeout(500); const ok = await open();
          if (ok) { const b = await h.p.locator(`#promo [data-k="${'qrbn'[i]}"]`).boundingBox(), X = b.x + b.width / 2, Y = b.y + b.height / 2; if (how === 'мышь') await h.p.mouse.click(X, Y); else await h.p.touchscreen.tap(X, Y); await h.until(`__app.game.moves.length === ${n + 1}`); }
          await h.pump(); const got = await h.p.evaluate((q) => { const p = __app.chess.get(q); return p && (p.color === 'w' ? p.type.toUpperCase() : p.type); }, to);
          h.ok(ok && got === all[i], `${view}, ${how}: ${to === take ? 'со взятием' : 'вперёд'} — ${got}`); if (got === all[i]) { await h.undo(); await h.pump(); }
        } }
      await h.p.evaluate(VIEW.обычный); await h.p.evaluate(() => { for (let i = 0; i < 40; i++) __app.stage.step(1 / 30); });
      for (const how of Object.keys(HOW)) { // клетка — ровно под кнопкой фигуры: то же касание не должно её нажать
        await pick(); const [x, y] = await at(take, .2); await h.p.evaluate(([x, y]) => { const d = document.querySelector('#dlgPromo'); d.style.transform = ''; d.showModal(); const b = d.querySelector('[data-k="n"]').getBoundingClientRect(); d.close(); d.style.transform = `translate(${x - b.left - b.width / 2}px, ${y - b.top - b.height / 2}px)`; }, [x, y]);
        await HOW[how](x, y); await h.p.waitForTimeout(500); const v = await h.p.evaluate(([x, y]) => { const b = document.elementFromPoint(x, y).closest('[data-k]'); return [b && b.dataset.k, document.querySelector('#dlgPromo').open, __app.game.moves.length]; }, [x, y]);
        h.ok(v.join() === `n,true,${n}`, `${how}, клетка под кнопкой «конь»: окно ждёт, ничего не выбрано — ${v}`); await h.p.keyboard.press('Escape'); await h.p.evaluate(() => { document.querySelector('#dlgPromo').style.transform = ''; }); await h.p.waitForTimeout(60);
      }
      await pick(); await h.p.touchscreen.tap(...await at(take, .2)); await h.p.waitForTimeout(600); await h.p.touchscreen.tap(8, 8); await h.p.waitForTimeout(100); h.ok(!(await open()) && await h.p.evaluate((n) => __app.game.moves.length === n, n), 'касание мимо окна его закрывает, хода нет');
      await h.same('статуи на местах');
    }]),
    ['После мата касание доски не начинает новую партию', { moves: 'f2f3 e7e5 g2g4 d8h4'.split(' '), set: { spin: 'off' } }, async (h) => {
      const end = () => h.p.evaluate(() => document.querySelector('#dlgEnd').open), look = async () => { const b = await h.p.locator('#dlgEnd [data-close]').boundingBox(); await h.p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await h.p.waitForTimeout(100); };
      if (await end()) await look(); h.ok(!(await end()), '«Осмотреть доску» — окна нет');
      for (const q of ['d5', 'e4', 'd4', 'e3', 'c6']) for (const twice of [false, true]) { const [x, y] = await h.p.evaluate((q) => __app.stage.screen(q, .02), q); await h.p.touchscreen.tap(x, y); if (twice) await h.p.touchscreen.tap(x, y); await h.p.waitForTimeout(500); const ok = await end() && await h.p.evaluate(() => __app.game.moves.length === 4); h.ok(ok, `${twice ? 'двойное касание' : 'касание'} ${q} — окно итога на месте, партия та же`); if (ok) await look(); }
    }],
    ['Превращение', { moves: 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6'.split(' '), set: { spin: 'off' } }, async (h) => {
      await h.p.evaluate(() => __app.onPick({ floor: 'b7', bodies: ['b7'], off: 0 })); await h.p.evaluate(() => __app.onPick({ floor: 'a8', bodies: ['a8'], off: 0 })); await h.shot('promo');
      h.ok(await h.p.evaluate(() => document.querySelector('#dlgPromo').open), 'спрашивает, кем стать'); await h.p.click('#promo [data-k="n"]'); await h.until('__app.game.moves.length === 9 && __app.idle');
      h.ok((await h.fen()).startsWith('Nn1qkbnr/'), 'взяла ладью и стала конём'); await h.same('статуи на местах');
      await h.undo(); await h.pump(); h.ok((await h.fen()).startsWith('rn1qkbnr/1Pppppp1/'), 'отмена вернула пешку и ладью'); await h.same('статуи на местах');
    }],
    ['Мат', { moves: 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6'.split(' '), mode: 'bot', bot: 'moh' }, async (h) => {
      await h.p.evaluate(() => { __app.go('h5f7'); }); h.ok(await h.until("document.querySelector('#dlgEnd').open"), 'мат замечен, окно открылось'); h.ok(/Вы победили/.test(await h.text('#hEnd')) && /Мат/.test(await h.text('#endText')), await h.text('#hEnd') + ' ' + await h.text('#endText'));
      h.ok(await h.p.evaluate(() => !__app.stage.pieces.has('e8')), 'король чёрных рухнул'); await h.pump(); await h.shot('mate');
      h.ok(await h.p.evaluate(() => __app.score().moh[0]) === 1, 'победа записана в счёт');
      await h.p.click('#dlgEnd [data-close].sec'); await h.undo(); await h.pump(); h.ok((await h.moves()).split(' ').length === 6, 'после мата можно отменить ход'); await h.same('король снова стоит');
    }],
    ['Пат', { moves: 'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6'.split(' '), set: { effects: 'fast' } }, async (h) => {
      await h.p.evaluate(() => { __app.go('c8e6'); }); h.ok(await h.until("document.querySelector('#dlgEnd').open"), 'пат замечен'); h.ok(await h.text('#hEnd') === 'Ничья' && /Пат/.test(await h.text('#endText')), await h.text('#endText'));
    }],
    ['Сдались и передумали', { moves: 'e2e4 e7e5 g1f3'.split(' '), mode: 'bot', bot: 'garda' }, async (h) => {
      const end = "document.querySelector('#dlgEnd').open";
      await h.menu('#resign'); await h.p.click('#quit'); await h.until(end); h.ok(await h.p.evaluate(() => __app.game.over === 'w'), 'сдались, пока соперник думал'); await h.p.click('#dlgEnd [data-close]'); await h.p.waitForTimeout(80); await h.same('осматриваем доску — король снова на месте');
      await h.undo(); h.ok(await h.p.evaluate(() => !__app.game.over && __app.game.u && __app.game.moves.slice(0, 3).join(' ') === 'e2e4 e7e5 g1f3'), 'отменили сдачу — все ходы целы, партия идёт'); h.ok(await h.until('__app.game.moves.length === 4 && __app.idle'), 'соперник додумал свой ход'); await h.pump(); await h.same('доска верная');
      h.ok((await h.p.evaluate(() => __app.score())).garda.join() === '0,0,1', 'итог в счёте прежний и не удвоился');
    }],
    // Закончили и открыли заново: позиция целиком, король на месте, новая партия — одной кнопкой внизу
    ...[['мат', 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7', null, 'Вы победили!', 'moh', 393, 852], ['сдача', 'e2e4 e7e5 g1f3', 'w', 'Гарда побеждает', 'garda', 852, 393], ['ничья', 'e2e4 e7e5 g1f3 b8c6', 'd', 'Ничья', 'obsidian', 390, 664]].map(([name, moves, over, text, bot, w, H]) => [`открыли заново после конца: ${name}`, { moves: ['e2e4'], w, h: H, set: { spin: 'off' }, store: { game: { v: 1, mode: 'bot', bot, rate: 1000, me: 'w', moves: moves.split(' '), over, counted: true, id: 'finished01', n: {}, t: 1, b: 1 }, tips: ['home', 'skip', 'top', 'undo'] }, raw: true }, async (h) => {
      await h.same('все статуи на местах, и король тоже'); await h.shot('ended-' + name);
      const v = await h.p.evaluate(() => { const b = document.querySelector('#anew').getBoundingClientRect(), u = document.querySelector('#undo').getBoundingClientRect(), s = __app.stage; return { text: document.querySelector('#anew span').textContent, go: document.querySelector('#anew b').textContent, h: b.height, x: b.x + b.width / 2, y: b.y + b.height / 2, free: b.right <= innerWidth && b.bottom <= innerHeight && (b.x >= u.right || b.bottom <= u.y || b.y >= u.bottom), fit: [...document.querySelectorAll('#anew *')].every((e) => e.scrollWidth <= e.clientWidth + 1), marks: s.marked.filter((m) => m[0] === 'check' && !s.pieces.has(m[1])).length }; });
      h.ok(v.text === text && v.go === 'Сыграть ещё чёрными' && v.h >= 44 && v.free && v.fit && !v.marks, `внизу «${v.text} ${v.go}», красной метки без короля нет ${JSON.stringify(v)}`);
      await h.p.touchscreen.tap(v.x, v.y); await h.until('__app.game.moves.length === 1 && __app.idle'); h.ok(await h.p.evaluate(() => __app.game.me === 'b' && !document.body.classList.contains('end') && !document.querySelector('dialog[open]')), 'коснулись — новая партия, играем чёрными'); await h.same('доска новая');
    }]),
    ['Своя сторона всегда снизу', { moves: 'e2e4 e7e5 g1f3 b8c6'.split(' '), mode: 'bot', bot: 'garda' }, async (h) => { // закрутили доску — «Обычный вид» возвращает к своим
      const down = () => h.p.evaluate(() => Math.cos(__app.stage.az) > .99);
      for (const az of [1.9, 3.1, -2.2]) { await h.p.evaluate((az) => { const s = __app.stage; s.setView({ az, pol: s.pol, zoom: 1 }); s.onView && s.onView(); s.step(1 / 30); }, az); await h.menu('#view'); h.ok(await h.until('__app.stage.isHome && !__app.stage.moving') && await down(), `повернули на ${az} — свои снова внизу`); }
      await h.p.evaluate(() => { __app.put({ ...__app.game, mode: 'friend', moves: ['e2e4'] }); __app.stage.look({ az: Math.PI, sec: 0 }); }); await h.p.evaluate(() => { __app.stage.onView(); }); h.ok(await h.text('#foeName') === 'Белые' && /Ход: чёрные/.test(await h.text('#status')), 'вдвоём доска повернулась — сверху подписаны белые');
    }],
    ['Повторение позиции', { moves: 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1'.split(' '), set: { effects: 'off' } }, async (h) => {
      await h.p.evaluate(() => { __app.go('f6g8'); }); h.ok(await h.until("document.querySelector('#dlgEnd').open"), 'троекратное повторение — ничья'); h.ok(/трижды/.test(await h.text('#endText')), await h.text('#endText')); await h.same('без разрушения тоже всё на местах');
    }],
    ['Сверху, сдача, настройки', { moves: 'e2e4 e7e5'.split(' '), mode: 'bot', bot: 'garda', w: 744, h: 1133 }, async (h) => {
      await h.menu('#view'); h.ok(await h.until('__app.stage.isTop && __app.stage.badgeOn > .99'), 'вид сверху: медальоны видны'); await h.move('g1', 'f3'); h.ok(await h.until('__app.game.moves.length === 4 && __app.idle'), 'ход касанием сверху'); await h.shot('top');
      await h.menu('#openSet'); await h.shot('settings'); await h.p.click('#more summary'); await h.p.click('#smash [data-v="off"]'); await h.p.click('[data-set="eco"] [data-v="on"]'); h.ok(await h.p.evaluate(() => __app.stage.effects === 'off' && __app.stage.eco), 'настройки действуют сразу'); await h.p.click('#openAbout'); h.ok(/GPL/.test(await h.text('#dlgAbout')), 'лицензия движка указана'); await h.p.click('#dlgAbout [data-close]');
      await h.menu('#resign'); h.ok(await h.p.evaluate(() => document.querySelector('#dlgQuit').open && !__app.game.over), 'сдаться — сначала вопрос'); await h.p.click('#dlgQuit [data-close]:not(.x)'); h.ok(await h.p.evaluate(() => !__app.game.over && !document.querySelector('#dlgQuit').open), 'играем дальше'); await h.menu('#resign'); await h.p.click('#quit'); h.ok(await h.until("document.querySelector('#dlgEnd').open"), 'сдались'); h.ok(/Гарда побеждает/.test(await h.text('#hEnd')), await h.text('#hEnd'));
    }],
    ['удобный вид и свой вид', { moves: ['e2e4', 'e7e5'] }, async (h) => { // доска важнее зала: клетки не мельче пальца; свой вид игра помнит, кнопка возвращает обычный
      const cell = () => h.p.evaluate(() => { const s = __app.stage, q = (a, b) => s.screen(b)[0] - s.screen(a)[0], y = (a, b) => s.screen(a)[1] - s.screen(b)[1]; return [q('a8', 'h8') / 7, q('a1', 'h1') / 7, y('a1', 'a8') / 7 * 8]; });
      const c = await cell(); h.ok(c[0] >= 44 && c[0] / c[1] >= .85 && c[2] >= 290, `клетка вдали ${c[0].toFixed(1)}, вблизи ${c[1].toFixed(1)}, поле в высоту ${c[2].toFixed(0)}`);
      const v = () => h.p.evaluate(() => { const s = __app.stage; return [s.isHome, +s.pol.toFixed(2), document.querySelector('#viewTxt').textContent, localStorage.getItem('app--:view')]; });
      h.ok((await v())[2] === 'Вид сверху', 'сначала — обычный вид');
      await h.p.mouse.move(110, 480); await h.p.mouse.down(); await h.p.mouse.move(110, 450, { steps: 4 }); await h.p.mouse.move(110, 410, { steps: 6 }); await h.p.waitForTimeout(90); await h.p.mouse.up(); await h.p.evaluate(() => { for (let i = 0; i < 90; i++) __app.stage.step(1 / 30); });
      const a = await v(); h.ok(!a[0] && a[1] > .7 && a[2] === 'Обычный вид' && a[3] !== 'null', 'наклонили пальцем: ' + a.join(', '));
      await h.p.reload(); await h.boot(); await h.pump(); const b = await v(); h.ok(Math.abs(b[1] - a[1]) < .02 && b[2] === 'Обычный вид', 'после перезапуска вид тот же: ' + b[1]);
      await h.menu('#view'); h.ok(await h.until('__app.stage.isHome'), 'кнопка вернула обычный вид'); const e = await v(); h.ok(e[2] === 'Вид сверху' && e[3] === 'null', 'в меню снова «Вид сверху»');
    }],
    ['iPad боком', { moves: 'd2d4 d7d5 c2c4 d5c4'.split(' '), w: 1133, h: 744 }, async (h) => { await h.shot('ipad'); const o = await h.p.evaluate(() => { const s = __app.stage, r = s.renderer.info.render; s.shadows = true; shot(); return [r.calls, r.triangles]; }); h.ok(o[0] < 120 && o[1] < 520000, `кадр: ${o[0]} вызовов, ${Math.round(o[1] / 1000)} тысяч треугольников вместе с тенями`); }],
    ['факел крупно', { moves: ['e2e4'] }, async (h) => { // на общем плане брак в пламени легко не заметить
      const r = await h.p.evaluate(() => {
        const s = __app.stage, m = s.hall.flames.find((f) => f.position.x < 0 && f.position.z === 0), g = s.renderer.getContext(), f = s.place;
        s.place = function () { f.call(this); const c = this.camera; c.clearViewOffset(); c.position.set(-2.5, 3.2, 4); c.up.set(0, 1, 0); c.fov = 30; c.near = .1; c.lookAt(m.position.x, 4, 0); c.updateProjectionMatrix(); this.hall.look(c.position); };
        const at = (v, u) => { const p = m.position.clone(), R = p.clone().set(1, 0, 0).applyQuaternion(s.camera.quaternion).multiplyScalar(u * 2.1); p.y += (v - .5 + .42) * 2.1; p.add(R).project(s.camera); return [Math.round((p.x + 1) / 2 * s.canvas.width), Math.round((p.y + 1) / 2 * s.canvas.height)]; };
        const read = (v) => [-.4, -.25, -.1, 0, .1, .25, .4].map((u) => { const c = new Uint8Array(4); g.readPixels(...at(v, u), 1, 1, g.RGBA, g.UNSIGNED_BYTE, c); return c[0] + c[1] + c[2]; });
        const out = { top: 0, mid: 0 };
        for (let k = 0; k < 4; k++) {
          m.material.uniforms.uT.value = k * .7; m.visible = true; shot(); const a = [read(.88), read(.97), read(.35)]; m.visible = false; shot(); const b = [read(.88), read(.97), read(.35)];
          const d = a.map((l, i) => l.map((x, j) => Math.abs(x - b[i][j]))); out.top = Math.max(out.top, d[0][0], d[0][6], ...d[1]); out.mid = Math.max(out.mid, ...d[2]);
        }
        m.visible = true; return out;
      });
      await h.shot('torch'); h.ok(r.mid > 150, `пламя горит (${r.mid})`); h.ok(r.top < 12, `над пламенем и по краям пусто (${r.top})`);
    }],
    ['чистый экран: только нужное, крупно и целиком', { moves: ['e2e4'], mode: 'bot', bot: 'obsidian', me: 'b' }, async (h) => {
      const names = ['Фитиль', 'Дед Мох', 'Обсидиан', 'Чёрные'], says = ['Ваш ход', 'Вам шах! Ваш ход', 'Ходит Обсидиан', 'Обсидиан побеждает', 'Победили чёрные', 'Ход: чёрные — шах!'];
      for (const [w, H] of [[393, 852], [375, 667], [852, 393], [744, 1133], [1133, 744]]) {
        await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForFunction(([w, H]) => __app.stage.w === w && __app.stage.h === H, [w, H]);
        const r = await h.p.evaluate(([names, says]) => {
          const $ = (q) => document.querySelector(q), box = (e) => e.getBoundingClientRect(), s = __app.stage, bad = [], side = innerWidth > innerHeight * 1.3; s.step(0);
          const seen = [...document.querySelectorAll('button')].filter((b) => b.offsetParent || (b.checkVisibility && b.checkVisibility())); if (seen.map((b) => b.id).join() !== 'undo,menu') bad.push('кнопки: ' + seen.map((b) => b.id || b.textContent));
          for (const b of seen) { const q = box(b); if (Math.min(q.width, q.height) < 44 || !b.getAttribute('aria-label')) bad.push('кнопка ' + b.id); }
          const fits = (e, t) => { const was = e.textContent; e.textContent = t; if (e.scrollWidth > e.clientWidth + 1) bad.push('не помещается: ' + t); e.textContent = was; };
          for (const t of names) fits($('#foeName'), t); for (const t of ['юный оруженосец', 'капитан стражи', 'сейчас их ход']) fits($('#foeInfo'), t); for (const t of says) fits($('#status'), t); for (const t of ['128. Кbxd7+ Лaxd7+', '40. cxd8=Ф+ Крxd8', 'Вы играете за чёрных']) fits($('#myInfo'), t);
          const c = ['a1', 'h1', 'a8', 'h8'].map((q) => s.screen(q, 0)), top = Math.min(...c.map((q) => q[1])), low = Math.max(...c.map((q) => q[1])), L = Math.min(...c.map((q) => q[0])), R = Math.max(...c.map((q) => q[0])), T = side ? box($('#top')).right : box($('#foeFace')).bottom, B = box($('#bottom'));
          if (side ? L < T || R > B.left || top < 0 || low > innerHeight : top < T || low > B.top || L < 0 || R > innerWidth) bad.push('доска под надписями');
          const share = side ? Math.max((R - L) / (B.left - T), (low - top) / innerHeight) : (R - L) / innerWidth, up = top - T, down = B.top - low; if (share < (side ? .68 : .75)) bad.push('доска мелкая: ' + share.toFixed(2)); if (!side && (up > down * 3.8 || down < 12)) bad.push(`доска низко: сверху ${up | 0}, снизу ${down | 0}`);
          window.magic.toast('«Осторожнее, корни держат крепче, чем кажется.»', 1, true); const y = box($('#say')); if (side ? y.right > T + 12 : y.bottom > top) bad.push('реплика закрывает доску');
          $('#menu').click(); const d = $('#dlgMenu'), t = [...d.querySelectorAll('.tiles button')], q = box($('#resign')); if (t.length !== 7 || t.some((b) => b.scrollWidth > b.clientWidth || Math.min(box(b).width, box(b).height) < 44)) bad.push('плитки меню');
          if (q.top - Math.max(...t.map((b) => box(b).bottom)) < 16) bad.push('«Сдаться» вплотную к остальным'); if (box(d.querySelector('.x')).bottom > Math.min(...t.map((b) => box(b).top)) - 4) bad.push('крестик касается плиток'); if (d.scrollHeight > d.clientHeight + 1) bad.push(`меню не целиком (${d.scrollHeight} из ${d.clientHeight})`); d.close();
          return bad;
        }, [names, says]);
        h.ok(!r.length, `${w}×${H}: две кнопки, надписи и доска целиком, меню без прокрутки ${r.join('; ')}`);
      }
      await h.p.setViewportSize({ width: 393, height: 852 }); await h.p.waitForTimeout(60); await h.menu('#openSet');
      const v = await h.p.evaluate(() => [...document.querySelectorAll('#dlgSet h3, #dlgSet summary')].filter((e) => e.checkVisibility()).map((e) => e.textContent)); h.ok(v.join() === 'Кино во время хода,Скорость ходов и боёв,Звуки,Музыка,Ещё', 'в настройках сверху только частое: ' + v.join(', '));
      await h.p.click('#more summary'); h.ok(await h.p.evaluate(() => ['#smash', '[data-set=eco]', '[data-set=spin]', '#openAbout'].every((q) => document.querySelector(q).checkVisibility())), 'остальное — в «Ещё»'); await h.shot('more'); await h.p.click('#dlgSet [data-close]');
      await h.p.setViewportSize({ width: 852, height: 393 }); await h.p.waitForTimeout(60); await h.menu('#openSet'); await h.p.click('#more summary'); await h.p.waitForTimeout(200);
      h.ok(await h.p.evaluate(() => document.querySelector('#more summary').getBoundingClientRect().top >= document.querySelector('#dlgSet .head').getBoundingClientRect().bottom - 1), 'открыли «Ещё» — его строка не под заголовком');
      h.ok(await h.p.evaluate(() => { const d = document.querySelector('#dlgSet'), x = d.querySelector('.x'); d.scrollTop = 1e5; const b = x.getBoundingClientRect(), w = d.getBoundingClientRect(); return d.scrollTop > 100 && b.top >= w.top && b.bottom < w.top + 80 && x.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), 'лёжа, настройки прокрутили до конца — крестик на месте'); await h.shot('settings-low'); await h.p.click('#dlgSet [data-close]'); await h.p.setViewportSize({ width: 393, height: 852 }); await h.p.waitForTimeout(60);
      await h.menu('#openMoves'); h.ok(/^1\.\s*e4/.test(await h.text('#moves')) && /^Обсидиан, сила 2400/.test(await h.text('#gameInfo')), 'запись партии — в меню'); await h.p.click('#dlgMoves [data-close]');
    }],
    ['прежнее «Быстрое» разрушение', { moves: ['e2e4'], set: { effects: 'fast' } }, async (h) => { // эта вкладка — с «Уменьшением движения»: скорость не меняется, показ спокойный, как был; без него — в tools/saves.json
      const st = () => h.p.evaluate(() => { const s = JSON.parse(localStorage.getItem('app--:settings')); return [__app.stage.effects, __app.stage.tempo, s.effects, s.tempo, document.querySelector('#smash [aria-pressed=true]').textContent].join(); });
      let r = await st(); h.ok(r === 'fast,1,calm,norm,Есть', 'при «Уменьшении движения» всё как было: ' + r);
      await h.p.evaluate(() => { document.querySelector('#smash [data-v=off]').click(); }); r = await st(); h.ok(r === 'off,1,off,norm,Нет', 'выключили: ' + r); await h.p.evaluate(() => { document.querySelector('#smash [data-v=on]').click(); }); r = await st(); h.ok(r === 'fast,1,calm,norm,Есть', 'вернули: ' + r);
    }],
    ['просмотр фигур', { moves: ['e2e4', 'e7e5'], w: 375, h: 667 }, async (h) => {
      const st = () => h.p.evaluate(() => { const v = __app.figs.v, s = __app.stage, c = s.camera.position; return { on: v.on, kind: v.kind, side: v.side, yaw: v.yaw, pol: v.pol, zoom: v.zoom, y: v.y, name: document.querySelector('#figName').textContent, far: Math.hypot(c.x - .5, c.y - Math.min(Math.max(c.y, 0), v.K ? v.K.height : 0), c.z - .5) }; });
      const step = (n = 40) => h.p.evaluate((n) => { for (let i = 0; i < n; i++) __app.stage.step(1 / 60); }, n), mem = () => h.p.evaluate(() => { shot(); const s = __app.stage, i = s.renderer.info; return [i.memory.geometries, i.memory.textures, i.programs.length, s.scene.children.length].join('/'); });
      const board = () => h.p.evaluate(() => { const s = __app.stage, c = s.hall.key; s.step(0); return JSON.stringify([__app.chess.fen(), s.view(), s.camera.position.toArray(), s.camera.fov, c.position.toArray(), c.shadow.camera.left, c.shadow.normalBias, c.shadow.mapSize.x, s.marks.visible, [...s.all].every((p) => p.g.visible)]); });
      // палец: пути точек — [[x, y], …] для каждого
      const drag = (...ways) => h.p.evaluate((w) => { const e = document.querySelector('#figPad'), ev = (t, i, p) => e.dispatchEvent(new PointerEvent(t, { pointerId: i + 1, clientX: p[0], clientY: p[1], bubbles: true })); w.forEach((q, i) => ev('pointerdown', i, q[0])); for (let k = 1; k < w[0].length; k++) w.forEach((q, i) => ev('pointermove', i, q[k])); w.forEach((q, i) => ev('pointerup', i, q[q.length - 1])); }, ways);
      const was = await board();
      await h.menu('[data-figs]'); await step(2); let a = await st(); h.ok(a.on && a.name === 'Король' && a.side === 'w', 'открылся из меню: ' + a.name);
      await h.shot('figs'); const cut = await h.p.evaluate(() => { const s = __app.stage, v = s.camera.position.clone(), K = __app.figs.v.K, y = (h) => (1 - v.set(.5, h, .5).project(s.camera).y) / 2 * s.h; return [y(K.top), y(0), document.querySelector('#figTop').getBoundingClientRect().bottom, document.querySelector('#figRow').getBoundingClientRect().top]; });
      h.ok(cut[0] > cut[2] && cut[1] < cut[3], `фигура целиком между плашками (${cut.map(Math.round).join(', ')})`);
      const size = await h.p.evaluate(() => [...document.querySelectorAll('#figRow button, #figSide button, #figClose')].map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); })); h.ok(size.length === 9 && Math.min(...size) >= 44, `кнопки не мельче пальца (${Math.min(...size)})`);
      for (const [k, n] of [['pawn', 'Пешка'], ['bishop', 'Слон'], ['rook', 'Ладья'], ['queen', 'Ферзь'], ['knight', 'Конь']]) { await h.p.click(`#figRow [data-k="${k}"]`); await step(1); const b = await st(); if (b.name !== n || b.kind !== k) h.ok(false, `вместо «${n}» — «${b.name}»`); }
      await drag([[150, 300], [180, 300], [210, 330]]); let b = await st(); h.ok(b.yaw > Math.PI + .6 && b.pol < 1.4, `палец крутит и наклоняет (${b.yaw.toFixed(2)}, ${b.pol.toFixed(2)})`);
      await h.p.click('#figSide [data-v="b"]'); a = await st(); h.ok(a.side === 'b' && Math.abs(a.yaw - b.yaw) < .01, 'чёрный камень — поворот тот же');
      await drag([[180, 300], [100, 220], [20, 140]], [[200, 320], [280, 400], [360, 480]]); await step(3); b = await st(); h.ok(b.zoom > 5.9 && b.far > .9, `щипок приближает до ${b.zoom.toFixed(1)}, внутрь статуи камера не входит (${b.far.toFixed(2)})`);
      const down = (x) => Array.from({ length: 31 }, (_, i) => [x, 300 + i * 3]); await drag(down(130), down(240)); await step(3); a = await st(); h.ok(a.y > b.y + .02 && Math.abs(a.zoom - b.zoom) < .3, 'два пальца сдвигают взгляд вдоль статуи');
      const tap = () => drag([[190, 240]]); await tap(); await tap(); await step(); a = await st(); h.ok(a.zoom === 1, 'двойное касание — обратно, целиком'); await tap(); await tap(); await step(); a = await st(); h.ok(a.zoom > 3 && a.y > 0, 'ещё раз — крупно туда, куда показали'); await h.shot('figs-near');
      const spin = await h.p.evaluate(() => { const v = __app.figs.v, s = __app.stage, run = () => { const a = v.yaw; for (let i = 0; i < 60; i++) s.step(1 / 60); return +(v.yaw - a).toFixed(2); }; v.kind = ''; v.pick('king', 'b'); const calm = run(); v.still = false; v.kind = ''; v.pick('king', 'b'); return [calm, run()]; }); h.ok(spin[0] === 0 && spin[1] > .3, `сама поворачивается, а при «Уменьшении движения» стоит (${spin.join(', ')})`);
      await drag([[190, 300]]); a = await st(); await step(30); b = await st(); h.ok(a.yaw === b.yaw, 'тронули — остановилась');
      const back = await h.p.evaluate(async () => { const m = window.magic, s = JSON.parse(JSON.stringify(m.save())); __app.closeFigs(); m.restore(s); await new Promise((r) => setTimeout(r, 60)); return [s.fig, m.save().fig, m.busy()]; }); h.ok(JSON.stringify(back[0]) === JSON.stringify(back[1]) && back[2] === false, 'после обновления просмотр открыт там же');
      await h.p.click('#figClose'); const now = await board(); h.ok(now === was, 'закрыли — та же позиция, тот же вид доски, свет и тени прежние' + (now === was ? '' : ` — ${was} → ${now}`)); await h.same('фигуры на доске на местах');
      const m0 = await mem(); for (let i = 0; i < 10; i++) { await h.menu('[data-figs]'); await h.p.click(`#figRow [data-k="${['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'][i % 6]}"]`); await mem(); await h.p.keyboard.press('Escape'); } const m1 = await mem(); h.ok(m0 === m1, `десять раз открыли и закрыли, память не растёт (${m0} → ${m1})`);
    }],
    ['просмотр до первой партии', { moves: ['e2e4'] }, async (h) => { // окно новой партии не выскакивает поверх просмотра фигур
      await h.p.emulateMedia({ reducedMotion: 'no-preference' }); await h.p.evaluate(() => localStorage.removeItem('app--:game')); // камера подлетает по-настоящему
      await h.p.addInitScript(() => { const t = setInterval(() => { if (window.__app && __app.stage) { clearInterval(t); window.early = !document.querySelector('#dlgNew').open; __app.openFigs(); } }, 5); }); await h.p.reload(); await h.boot(); await h.until('!__app.stage.anims.size'); await h.p.waitForTimeout(300);
      const dlg = () => h.p.evaluate(() => [document.querySelector('#dlgNew').open, __app.figs.v.on].join()); let a = await dlg(); h.ok(a === 'false,true' && await h.p.evaluate(() => early), 'открыли просмотр, пока камера подлетает, — окна новой партии нет: ' + a);
      await h.p.evaluate(() => __app.closeFigs()); await h.until("document.querySelector('#dlgNew').open"); a = await dlg(); h.ok(a === 'true,false', 'закрыли — предложило партию: ' + a);
      await h.p.click('#dlgNew [data-close]'); await h.p.waitForTimeout(100); a = await dlg(); h.ok(a === 'false,false', 'закрыли и его — больше не выскакивает');
    }],
    ['просмотр и соперник', { moves: [], mode: 'bot' }, async (h) => {
      await h.p.evaluate(() => { __app.go('e2e4'); __app.openFigs(); }); h.ok(await h.until('__app.figs.v && __app.figs.v.on'), 'начатый ход доигран, просмотр открылся');
      await h.p.waitForTimeout(1500); await h.p.evaluate(() => { for (let i = 0; i < 60; i++) __app.stage.step(1 / 30); }); h.ok(await h.moves() === 'e2e4', 'пока смотрят фигуры, соперник не ходит');
      await h.p.click('#figClose'); h.ok(await h.until('__app.game.moves.length === 2 && __app.idle'), 'закрыли — соперник ответил'); await h.same('позиция верная');
    }],
    ['кино во время хода', { moves: 'e2e4 e7e5 g1f3 d7d6 d2d4'.split(' '), set: { spin: 'off', kino: 'hits' } }, async (h) => {
      const view = () => h.p.evaluate(() => { const s = __app.stage; s.step(0); return JSON.stringify([s.view(), s.camera.position.toArray().map((x) => +x.toFixed(4)), +s.camera.fov.toFixed(3), s.canvas.style.opacity, document.querySelector('#top').style.visibility, +(document.querySelector('#bottom').style.opacity || 1), [...s.all].every((p) => p.mesh.visible && !p.veil)]); });
      // сыграть ход: сколько секунд он шёл, как низко спустилась и далеко ушла камера, прятались ли панели; tap — когда коснуться экрана
      const play = (mv, o = {}) => h.p.evaluate(async ([mv, o]) => {
        const s = __app.stage, c0 = s.camera.position.clone(), V = c0.constructor, r = { see: 1, board: 0, t: 0, show: 0, film: false, cut: false, hid: false, low: 9, far: 0 }; let done = false;
        s.still = !!o.still; if (o.kino) s.kino = o.kino;
        __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
        for (; r.t < 20 && !(done && __app.idle); r.t += 1 / 30) {
          if (o.tap && r.t >= o.tap && !s.hurry) s.skip(); s.step(1 / 30); if (!done || s.film) r.free = r.t + 1 / 30; // free — показ кончился, можно ходить; t — исчез и последний обломок
          if (s.film && s.film.k === 1) { let n = 0; for (const f of 'abcdefgh') for (let y = 1; y < 9; y++) { const v = new V(f.charCodeAt(0) - 100.5, 0, 4.5 - y).project(s.camera); if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1) n++; } r.see = Math.min(r.see, n / 64); }
          if (s.film) { r.film = true; r.show = r.t; r.cut = r.cut || s.film.cut; r.low = Math.min(r.low, s.camera.position.y); }
          r.far = Math.max(r.far, s.camera.position.distanceTo(c0)); r.hid = r.hid || document.querySelector('#top').style.visibility === 'hidden'; await new Promise((q) => setTimeout(q));
        }
        for (const k of ['t', 'show', 'low', 'far']) r[k] = +r[k].toFixed(2); return r;
      }, [mv, o]);
      const was = await view(); let r = await play('e5d4'); h.ok(r.film && r.hid && r.low < 2 && r.free > 2.3 && r.free < 4 && r.t < r.free + 2.4, `первый бой пешек — целиком: камера на высоте ${r.low}, панели ушли, показ ${r.free.toFixed(2)} с, обломки ещё ${(r.t - r.free).toFixed(1)}`);
      let now = await view(); h.ok(now === was, 'после показа — тот же вид, всё на экране, затемнения нет' + (now === was ? '' : ` — ${was} → ${now}`)); await h.same('статуи на местах');
      r = await play('f3d4'); h.ok(r.film && !r.hid && !r.cut && r.see > .5 && r.free > .9 && r.free < 2.1, `ответ на той же клетке — коротко, ${r.free.toFixed(2)} с: панели на месте, в кадре ${Math.round(r.see * 64)} клеток из 64`); now = await view(); h.ok(now === was, 'вид прежний' + (now === was ? '' : ` — ${was} → ${now}`)); await h.same('статуи на местах');
      r = await play('b8c6'); h.ok(!r.film && r.far < .3, 'тихий ход при «Главное» — без кино');
      r = await play('d4c6'); h.ok(r.film && r.hid && r.free > 2.3 && r.free < 5 && r.t < 7.5, `конь коня впервые — целиком, ${r.free.toFixed(2)} с, со всеми обломками ${r.t}`); r = await play('b7c6'); h.ok(r.film && !r.hid && r.free < 2.1, `и ответ — коротко, ${r.free.toFixed(2)} с`);
      // в коротком показе кнопки на месте: отменить ход можно прямо посреди него, и в партии на рейтинг вопрос не путает показ
      for (const mode of ['friend', 'bot']) { const o = await h.p.evaluate(async (mode) => { const s = __app.stage; window.kept = window.kept || { ...__app.game }; __app.newGame(mode, 'fitil', 'w'); for (const u of 'e2e4 d7d5 e4d5 c7c6'.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); } const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; s.setPosition(map, true); s.still = false; s.shown = -1e9; __app.go('d5c6'); for (let i = 0; i < 18; i++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); } return !!(s.film && s.film.board && s.film.goal); }, mode);
        const b = await h.p.evaluate(() => { const r = document.querySelector('#undo').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await h.p.touchscreen.tap(...b); await h.p.waitForTimeout(120); const asked = await h.p.evaluate(() => document.querySelector('#dlgBack').open); if (asked) { await h.p.evaluate(async () => { for (let i = 0; i < 90; i++) { __app.stage.step(1 / 30); if (i % 5 === 0) await new Promise((q) => setTimeout(q)); } }); await h.p.tap('#back'); } await h.pump(); const n = await h.moves();
        h.ok(o && asked === (mode === 'bot') && !n.includes('d5c6') && !(await h.p.evaluate(() => same() || (document.querySelector('dialog[open]') && 'окно открыто') || (__app.stage.film && 'показ идёт') || (document.body.classList.contains('kino') && 'экран чистый'))), `отменили посреди короткого показа, ${mode === 'bot' ? 'партия на рейтинг: спросили и вернули' : 'вдвоём: сразу'}: ${n}`); }
      await h.p.evaluate(async () => { __app.put(window.kept); const s = __app.stage; s.still = true; await pump(); s.still = false; });
      r = await play('d1d6', { tap: .8 }); h.ok(r.film && r.hid && r.show < 1.4, `коснулись экрана на 0,8 с — показ закончился на ${r.show} с`); now = await view(); h.ok(now === was, 'вид прежний'); await h.same('статуи на местах');
      r = await play('a7a6', { kino: 'all' }); h.ok(r.film && r.far > .5 && r.t < 3, `«Всегда» — камера провожает и тихий ход (${r.t} с)`);
      r = await play('d6c7', { kino: 'off' }); h.ok(!r.film && r.far < .3, '«Нет» — взятие без кино');
      r = await play('d8c7', { kino: 'all', still: true }); h.ok(!r.film && r.far < .3, '«Уменьшение движения» — камера стоит'); await h.same('статуи на местах');
      await h.menu('#openSet'); await h.p.click('[data-set="kino"] [data-v="off"]'); h.ok(await h.p.evaluate(() => __app.stage.kino === 'off' && JSON.parse(localStorage.getItem('app--:settings')).kino === 'off'), 'настройка «Кино» сохраняется'); await h.shot('kino-set'); await h.p.click('#dlgSet [data-close]');
    }],
    ...[
      ['шах в кино', 'e2e4 f7f5', async (h, play) => {
        let r = await play('d1h5'); h.ok(r.who === 'wq bk', 'сначала та, что нападает, потом король: ' + r.who); h.ok(r.t > 2 && r.t < 4, `весь ход — ${r.t} с`); h.ok(r.said === 'bk' && r.eyes > .9, `«Шах» — на лице короля, глаза горят (${r.eyes})`); h.ok(!r.out, 'лица в кадре' + (r.out ? ' — ' + r.out : '')); h.ok(!r.left, 'всё вернулось ' + r.left); await h.same('статуи на местах');
        const long = r.t; r = await play('g7g6'); h.ok(!r.film, 'закрылись от шаха — без кино');
        // шахи подряд: показ на первый, дальше только лента
        r = await play('h5g6'); h.ok(!/bk/.test(r.who) && r.film && r.said === '-', `второй шах подряд, со взятием: взятие показали, короля нет, лента на доске (${r.t} с)`); h.ok(!r.out && !r.left, 'всё вернулось ' + r.out + r.left); await h.same('статуи на местах');
        await h.reset('f2f3 e7e5 e1f2'); r = await play('f8c5'); h.ok(r.who === 'bb wk' && r.said === 'wk', 'первый шах в серии — полный показ: ' + r.who); await play('f2g3'); r = await play('d8g5'); h.ok(!r.film && r.said === '-' && r.t < 2, `второй, другой фигурой — только лента, ${r.t} с`); await play('g3h3'); r = await play('g5h5'); h.ok(!r.film && r.said === '-', 'и третий'); await play('h3g3'); await play('a7a6'); await play('a2a3'); r = await play('h5g5'); h.ok(!r.film && r.said === '-' && r.flash === 1 && r.wink < 1.05 && r.free < 1.3, `шах через ход — тоже коротко: король вспыхнул на ${r.wink.toFixed(2)} с, ходить можно через ${r.free.toFixed(2)}`); h.ok(!r.left && !r.out, 'всё на местах ' + r.left + r.out);
        await h.reset('f2f3 e7e5 e1f2 f8c5 f2g3 d8g5 g3h3 g5h5 h3g3 a7a6 a2a3'); await h.p.evaluate(() => { __app.set.kino = 'all'; }); r = await play('h5g5', { kino: 'all' }); await h.p.evaluate(() => { __app.set.kino = 'hits'; }); h.ok(r.who === 'wk' && r.free > 1.5, '«Всегда»: серия прервалась — снова лицо короля крупно (ферзя уже видели на ходу): ' + r.who); h.ok(!r.left && !r.out, 'всё на местах ' + r.left + r.out);
        await h.reset('b2b3 e7e6 g2g4 f8b4 e2e3 g8h6 f1b5 g7g6 b1a3 b4d2 d1d2 f7f5 b5d7 b8d7 e1d1 e8f8 d2b4'); r = await play('d7c5'); h.ok(!r.film && r.said === '-', 'шах в ответ на шах — только лента');
        await h.reset('e2e4 e7e5 f1c4 a7a6 d2d3 a6a5'); r = await play('c4f7'); h.ok(r.who === 'bk' && r.said === 'bk' && r.free < 6.3 && r.t < r.free + 2.4, `взял с первым шахом: одним показом, ${r.free.toFixed(2)} с, ${r.who}`); h.ok(r.shows === 1, 'показ один'); h.ok(!r.left && !r.out, 'всё вернулось, лица в кадре ' + r.left + r.out); await h.same('статуи на местах');
        await h.reset('e2e4 f7f5'); r = await play('d1h5', { kino: 'off' }); h.ok(!r.film && r.said === '-' && r.t < 2, `«Нет» — объявили без кино, ${r.t} с`);
        await h.reset('e2e4 f7f5'); r = await play('d1h5', { still: true }); h.ok(!r.film && r.said === '-', '«Уменьшение движения» — объявили без кино');
        await h.taps('e2e4 f7f5', 'd1h5', [1.35, 1.45, 1.6, 1.9, 2.2, 2.5, 2.8, 3.2], long); await h.halt('e2e4 f7f5', 'd1h5', [1.35, 1.5, 2, 2.6]);
      }],
      ['шах конём и открытый шах', 'b1c3 a7a6 c3b5 a6a5', async (h, play) => {
        let r = await play('b5d6'); h.ok(r.who === 'wn bk' && !r.out && !r.left && r.t < 4.4, `рыцарь даёт шах: ${r.who}, ${r.t} с ${r.out}${r.left}`); await h.same('статуи на местах');
        await h.reset('e2e4 e7e5 g1f3 d7d6 d2d4 e5d4 f3d4 a7a6 d1e2 a6a5 d4b5 a5a4 e4e5 a4a3'); r = await play('e5d6'); h.ok(r.who === 'wq bk' && r.said === 'bk', `открытый шах: показана та, что нападает, — ${r.who}`); h.ok(!r.left && !r.out && r.shows === 1 && r.t < 7.2, `одним показом, ${r.t} с ${r.left}${r.out}`); await h.same('статуи на местах');
      }],
      ['превращение в кино', 'h2h4 g7g5 h4g5 h7h6 g5h6 g8f6 h6h7 h8g8 a2a3 g8g6', async (h, play) => {
        const m = 'h2h4 g7g5 h4g5 h7h6 g5h6 g8f6 h6h7 h8g8 a2a3 g8g6'; let r = await play('h7h8q'); h.ok(r.who === 'wp wq' && r.free > 3 && r.free < 5.2 && r.t < r.free + 2.4, `пешка, потом королева: ${r.who}, ${r.free.toFixed(2)} с`); h.ok(r.glow > 1 && r.eyes > .9, 'пешка светится изнутри, глаза горят'); h.ok(!r.out && !r.left, 'лица в кадре, свет погас, всё вернулось ' + r.out + r.left); await h.same('статуи на местах');
        for (const k of 'rbn') { await h.reset(m); r = await play('h7h8' + k); h.ok(r.who === 'wp w' + k && !r.out && !r.left, `стала другой фигурой — ${r.who} ${r.out}${r.left}`); }
        await h.taps(m, 'h7h8q', [.9, 1.3, 1.7, 2, 2.4, 2.8, 3.4, 4], 4.9); await h.halt(m, 'h7h8q', [1, 1.6, 2.1, 2.6, 3.4]);
        await h.reset('e2e4 f7f5 e4f5 g7g6 f5g6 a7a6 g6g7 a6a5'); r = await play('g7f8q'); h.ok(r.who === 'wp wq bk' && r.shows === 1 && r.said === 'bk' && r.t < 8.8, `взятие, превращение и шах — одним показом: ${r.who}, ${r.t} с`); h.ok(!r.out && !r.left, 'всё вернулось ' + r.out + r.left); await h.same('статуи на местах');
      }],
      ['мат в кино', 'f2f3 e7e5 g2g4', async (h, play) => {
        const m = 'f2f3 e7e5 g2g4', end = "document.querySelector('#dlgEnd').open", shut = () => h.p.evaluate(() => { const d = document.querySelector('#dlgEnd'); if (d.open) d.close(); });
        let r = await play('d8h4', { end }); h.ok(r.first < .4 && r.gloom > .9, `мат начинается с той, кто его ставит: крупно с ${r.first} с, зал темнее на ${Math.round(r.gloom * 100)} %`); h.ok(await h.p.evaluate(() => __app.stage.gloom === 0), 'после — обычный свет'); h.ok(r.who === 'bq wk' && r.shows === 1 && r.t < 7, `нападающая, лицо короля, падение: ${r.who}, до окна ${r.t} с`); h.ok(r.said === 'wk', '«Мат» — на лице короля'); h.ok(r.eyes > .9 && r.dim < .3, `глаза загорелись и погасли (${r.eyes} → ${r.dim})`); h.ok(r.lean > 1.3, `король упал во весь рост (${r.lean} рад)`); h.ok(!r.out && !r.near, 'лица в кадре, соседей не задел ' + r.out + r.near); h.ok(!(await h.p.evaluate(() => __app.stage.pieces.has('e1'))), 'короля нет на доске');
        await shut(); await h.undo(); await h.pump(); await h.same('после отмены король снова стоит'); h.ok(!(await h.left()), 'и всё на месте ' + await h.left());
        await h.taps(m, 'd8h4', [1.35, 1.6, 2.2, 3, 3.8, 4.4, 4.9, 5.4], 4, end);
        const c = 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6'; await shut(); await h.reset(c); r = await play('h5f7', { end }); h.ok(r.who === 'bk' && r.shows === 1 && r.lean > 1.3 && r.t < 9.5, `взяла и дала мат — одним показом, ${r.t} с, ${r.who}`); h.ok(!r.near && !r.out, 'соседей не задел, лица в кадре ' + r.near + r.out);
        await shut(); await h.reset(c); r = await play('h5f7', { end, kino: 'off' }); h.ok(!r.film && !(await h.p.evaluate(() => __app.stage.pieces.has('e8'))), 'без кино — король рушится, как раньше');
      }],
    ].map(([t, m, fn]) => [t, { moves: m.split(' '), set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // сыграть ход по шагам и записать, кого показали крупно, когда объявили шах, что осталось не на месте. tap — коснуться экрана на этой секунде, back — на этой секунде вернуть расстановку
      await h.p.evaluate(() => {
        window.left = () => { const s = __app.stage, b = []; for (const p of s.all) { if (Math.abs(p.turn) > 1e-4) b.push(p.id + p.sq + ' повёрнута'); if (p.life) b.push(p.id + p.sq + ' глаза'); if (p.veil || !p.mesh.visible || !p.g.visible) b.push(p.id + p.sq + ' прозрачна'); if (p.own || p.mesh.material !== p.rock) b.push(p.id + p.sq + ' материал'); { const o = p.K.mat, u = p.rock.userData.u, n = o[p.side].userData.u, z = o[p.side === 'w' ? 'b' : 'w'].userData.u; // камень покоя — своей стороны и ничем не подсвечен; свой материал есть только у того, у кого своя поза, и стоит он именно в ней
          if (u.cStone.value !== n.cStone.value || u.cStone.value.equals(z.cStone.value) || u.tData.value !== n.tData.value || p.rock.transparent || u.uEyes.value || u.uGlow.value) b.push(p.id + p.sq + ' чужой камень'); if (p.rest ? !u.uAng.value.every((x, i) => x === (p.rest.v[i] || 0)) : p.rock !== o[p.side]) b.push(p.id + p.sq + ' не та поза'); } if (p.mesh.geometry !== p.K.body) b.push(p.id + p.sq + ' поза'); } if (s.canvas.style.opacity && +s.canvas.style.opacity !== 1) b.push('темно'); if (document.body.classList.contains('kino')) b.push('надпись внизу'); return b.join(', '); };
        window.film = async (mv, o = {}) => {
          const s = __app.stage, r = { t: 0, show: 0, who: [], film: false, shows: 0, said: '', flash: 0, wink: 0, eyes: 0, dim: 1, glow: 0, lean: 0, out: '', near: '' }, V = s.camera.position.constructor, sh = s.shoot, saw = __app.sound.play; let done = false; const end = o.end ? new Function('return ' + o.end) : () => done && __app.idle;
          s.still = !!o.still; s.kino = o.kino || 'hits'; s.shown = -1e9; s.shoot = function (...a) { const f = sh.apply(this, a); if (f) r.shows++; return f; };
          __app.sound.play = function (w, ...a) { if (w === 'check' || w === 'end' || w === 'mate') r.said = s.film && s.film.look ? s.film.p.id : '-'; return saw.call(this, w, ...a); };
          __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
          for (; r.t < 24 && !(end() && !s.film); r.t += 1 / 30) {
            if (o.tap && r.t >= o.tap && !r.tap) { r.tap = true; if (s.film) s.skip(); else r.idle = true; }
            if (o.back && r.t >= o.back) { r.cut = !!s.film; const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; s.setPosition(map, true); for (let i = 0; i < 90; i++) { s.step(1 / 30); if (i % 5 === 0) await new Promise((q) => setTimeout(q)); } break; }
            const lab = [document.querySelector('#call').classList.contains('on'), document.body.classList.contains('kino')]; s.step(1 / 30); if (!done || s.film) r.free = r.t + 1 / 30; const f = s.film; if (!(f && f.solo)) for (const p of s.all) if (p.kind === 'k' && p.life && !p.life.look) { r.flash = Math.max(r.flash, p.life.eyes); r.wink += 1 / 30; } if (lab[0] && document.querySelector('#call').classList.contains('on') && document.body.classList.contains('kino') !== lab[1]) r.out += 'надпись перескочила; ';
            if (f) {
              r.film = true; r.show = r.t; const p = f.p;
              if ((f.solo || (f.quiet && f.mate)) && f.look && f.k === 1) {
                const w = (f.look.of || p).id; if (r.first === undefined) r.first = +r.t.toFixed(2); if (r.who.at(-1) !== w) r.who.push(w); if (r.who.length === 1) r.gloom = s.gloom; if (p.life) r.eyes = Math.max(r.eyes, p.life.eyes); r.glow = Math.max(r.glow, p.glow || 0);
                const lean = 1 - Math.min(1, Math.abs(new V(0, 1, 0).applyQuaternion(p.g.quaternion).y)); r.lean = Math.max(r.lean, Math.acos(1 - lean));
                if (p.kind === 'k' && p.life) r.dim = p.life.eyes;
                if (lean < .02 && f.fade < .2 && s.all.has(p) && p.g.position.y > -.02) { s.camera.updateMatrixWorld(); const n = p.g.position.clone().setY(p.g.position.y + p.K.height * .84).project(s.camera); if (Math.abs(n.x) > .8 || Math.abs(n.y) > .85) r.out = `${p.id} ${n.x.toFixed(2)}, ${n.y.toFixed(2)} на ${r.t.toFixed(1)} с; `; }
                if (p.kind !== 'n' && (p.kind !== 'k' || f.look.fov === 28) && f.fade < .5 && !p.glow) { const d = p.face + p.turn + p.K.bend.fwd - Math.atan2(s.camera.position.x - p.g.position.x, s.camera.position.z - p.g.position.z) - Math.PI, a = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); if (a > 1.35) r.out += `${p.id} затылком (${a.toFixed(2)}) на ${r.t.toFixed(1)} с; `; }
                if (lean > .05 && s.all.has(p)) for (const q of s.all) { if (q === p || q.veil || !q.mesh.visible) continue; for (let y = .1; y < p.K.height; y += .1) { const c = new V(0, y, 0).applyQuaternion(p.g.quaternion).add(p.g.position); if (c.y < q.K.height && Math.hypot(c.x - q.g.position.x, c.z - q.g.position.z) < q.K.radius * .9 + .2) { r.near = q.id + q.sq + '; '; break; } } }
              }
            }
            await new Promise((q) => setTimeout(q));
          }
          s.shoot = sh; __app.sound.play = saw; for (let i = 0; i < 40; i++) s.step(1 / 30); s.still = true; r.left = window.left(); r.who = r.who.join(' '); for (const k of ['t', 'eyes', 'dim', 'glow', 'lean']) r[k] = +r[k].toFixed(2); return r;
        };
      });
      const play = (mv, o) => h.p.evaluate(([mv, o]) => film(mv, o), [mv, o]);
      h.left = () => h.p.evaluate(() => window.left()); h.reset = (m) => h.p.evaluate(async (m) => { const d = document.querySelector('#dlgEnd'); if (d.open) d.close(); __app.newGame('friend', 'fitil', 'w'); for (const u of m.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); } const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; __app.stage.setPosition(map, true); for (let i = 0; i < 40; i++) __app.stage.step(1 / 20); }, m);
      h.taps = async (m, mv, at, long, end) => { const bad = []; let top = 0; for (const tap of at) { await h.reset(m); const r = await play(mv, { tap, end }), b = await h.p.evaluate(() => same()); top = Math.max(top, (end ? r.t : r.show) - tap); if (r.left || (!end && b) || r.idle) bad.push(`${tap} с (${(r.t - tap).toFixed(1)}): ${r.idle ? 'показа уже нет' : r.left || b}`); } h.ok(!bad.length && top < (end ? 3.6 : 1), `касание пропускает показ в любой миг, ${end ? 'до окна' : 'доска возвращается'} не больше чем через ${top.toFixed(1)} с ${bad.join('; ')}`); };
      h.halt = async (m, mv, at) => { const bad = []; for (const back of at) { await h.reset(m); const r = await play(mv, { back }), b = await h.p.evaluate(() => same()); if (r.left || b || !r.cut) bad.push(`${back} с: ${r.cut ? r.left || b : 'показа нет'}`); } h.ok(!bad.length, 'прервали посреди показа — всё на местах ' + bad.join('; ')); };
      await fn(h, play);
    }]),
    ['ритм: размен, одиночное взятие, без повторов подряд', { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // сколько от касания до хода: взятие и ответ идут подряд, как только прежний показ позволил; соперник думает во время показа
      const run = (pre, list) => h.p.evaluate(async ([pre, list]) => { const s = __app.stage; __app.newGame('friend', 'fitil', 'w'); s.still = true; for (const m of pre.split(' ')) { __app.go(m); await pump(); } s.still = false; let t = 0, over = 0, cuts = 0; const kinds = [], sh = s.shoot; s.shoot = function (...a) { const f = sh.apply(this, a); if (f) kinds.push(f.short ? 'коротко' : 'целиком'); return f; };
        for (const m of list) { let done = false; __app.go(m).then(() => { done = true; }); while (!done && t < 30) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); t += 1 / 30; } } over = t; await pump(); s.shoot = sh; s.still = true; return { t: over, kinds: kinds.join(', '), same: same(), n: __app.game.moves.length }; }, [pre, list]);
      let r = await run('e2e4 d7d5', ['e4d5']); h.ok(r.t < 3.8 && r.kinds === 'целиком', `пешка пешку впервые — ${r.t.toFixed(2)} с, ${r.kinds}`);
      for (const [t, pre, list, max, kinds] of [['пешка, ответил ферзь', 'e2e4 d7d5', ['e4d5', 'd8d5'], 5, 'целиком, коротко'], ['кони', 'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 a7a6', ['d4c6', 'b7c6'], 5.3, 'целиком, коротко'], ['слон и пешка', 'e2e4 b8c6 f1b5 a7a6', ['b5c6', 'b7c6'], 5.3, 'целиком, коротко'], ['ферзи', 'e2e4 e7e5 d2d4 e5d4 d1d4 d8f6 a2a3 a7a6', ['d4f6', 'g8f6'], 5.3, 'целиком, коротко'], ['пешки второй раз', 'e2e4 d7d5 e4d5 c7c6', ['d5c6', 'b7c6'], 3.5, 'коротко, коротко']]) { r = await run(pre, list); h.ok(r.t <= max && r.kinds === kinds && !r.same, `размен, ${t}: ${r.t.toFixed(2)} с, ${r.kinds} ${r.same}`); }
      // первый шах: от касания до надписи внизу не дольше трёх секунд (с запасом на шаг счёта), фигуре — до .8 с, остальное королю; лента — когда в кадре уже он
      for (const [t, pre, mv] of [['ферзь', 'e2e4 e7e5 f1c4 f7f6', 'd1h5'], ['слон', 'e2e4 d7d5 a2a3 a7a6', 'f1b5'], ['конь', 'e2e4 e7e5 b1c3 a7a6 c3d5 a6a5', 'd5f6'], ['ладья', 'f2f4 e7e5 f4e5 d7d6 e5d6 f8d6 a2a4 h7h6 a1a3 h6h5', 'a3e3']]) {
        const r = await h.p.evaluate(async ([pre, mv]) => { const s = __app.stage, call = document.querySelector('#call'), o = { t: 0, by: 0, king: 0, rib: '' }; __app.newGame('friend', 'fitil', 'w'); s.still = true; for (const m of pre.split(' ')) { __app.go(m); await pump(); } s.still = false; let done = false; __app.go(mv).then(() => { done = true; });
          while ((!done || document.body.classList.contains('kino')) && o.t < 9) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); o.t += 1 / 30; const f = s.film; if (f && f.look && f.goal) o[f.p.kind === 'k' ? 'king' : 'by'] += 1 / 30; if (call.classList.contains('on') && !o.rib) o.rib = f && f.look && f.p.kind === 'k' && f.k === 1 ? 'при короле' : 'рано'; } await pump(); s.still = true; return { ...o, same: same(), cap: __app.chess.history({ verbose: true }).at(-1).captured, san: __app.chess.history().at(-1) }; }, [pre, mv]);
        h.ok(/\+$/.test(r.san) && !r.cap && r.t <= 3.15 && r.by <= .85 && r.king >= .85 && r.rib === 'при короле' && !r.same, `первый шах, ${t} (${r.san}): до надписи ${r.t.toFixed(2)} с, фигура ${r.by.toFixed(2)}, король ${r.king.toFixed(2)}, лента — ${r.rib || 'нет'} ${r.same}`);
      }
      const v = await h.p.evaluate(() => { const s = __app.stage, l = Array.from({ length: 60 }, () => s.vary('проверка', 3)); return [l.some((x, i) => i && x === l[i - 1]), new Set(l).size]; }); h.ok(!v[0] && v[1] === 3, 'вариантов три, подряд один и тот же не выпадает');
      // пробуждение нападающего: три разных кадра, а после склейки общий план начинается близко и отъезжает к обоим
      const w = await h.p.evaluate(async () => { const s = __app.stage, o = []; for (let i = 0; i < 5; i++) { s.setPosition({ e4: 'wp', f5: 'bp', e8: 'bk', e1: 'wk' }, true); s.still = false; /* бьёт вправо: стоит к камере спиной, и отдельный кадр лица нужен всегда; влево он выпадал раз в десять показов */ s.shown = -1e9; let done = false, r = { from: 0, to: 0 }, was = false; s.play({ from: 'e4', to: 'f5', capture: 'f5', weight: 1 }).then(() => { done = true; });
        for (let k = 0; k < 60 && !r.to && (was || k < 15); k++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); const f = s.film; if (!f || !f.v) continue; const p = f.p, d = s.camera.position.distanceTo(p.g.position); r.way = s.took.p; if (f.look && f.look.wake && !r.from) { r.size = +f.look.size.toFixed(2); was = true; } else if (was && !f.look && !r.to) { if (!r.from) r.from = d; r.last = d; } else if (r.from && f.look) r.to = r.last; }
        o.push(r); } s.setPosition({ e1: 'wk', e8: 'bk' }, true); s.still = true; return o; });
      const cut = w.filter((x) => x.size); h.ok(cut.length === 5 && w.every((x, i) => !i || x.way !== w[i - 1].way) && new Set(cut.map((x) => x.way + ' ' + x.size)).size === new Set(cut.map((x) => x.way)).size && new Set(cut.map((x) => x.size)).size > 1, 'пешка просыпается каждый раз по-другому: ' + cut.map((x) => `${['по пояс', 'снизу', 'лицо'][x.way]} ${x.size}`).join('; '));
      h.ok(cut.every((x) => x.from && x.from < x.to * .85), 'после пробуждения общий план начинается у нападающего и отъезжает: ' + cut.map((x) => `${x.from.toFixed(1)} → ${x.to.toFixed(1)}`).join(', '));
      const m = await h.p.evaluate(async () => { const s = __app.stage, r = []; for (const mate of [false, true]) { s.setPosition({ h5: 'wq', f7: 'bp', c4: 'wb', e8: 'bk', e1: 'wk', d8: 'bq', f8: 'bb', e7: 'bp' }, true); s.still = false; s.shown = -1e9; s.play({ from: 'h5', to: 'f7', capture: 'f7', weight: 2, check: { k: 'e8', by: 'f7', mate, say: () => {} } }); for (let k = 0; k < 24; k++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); if (k === 14) r.push({ y: s.camera.position.y, g: s.gloom }); } s.setPosition({ e1: 'wk', e8: 'bk' }, true); s.still = true; } return [...r, s.gloom]; });
      h.ok(m[1].y < m[0].y - .15 && m[1].g > .5 && !m[0].g && !m[2], `через полсекунды мат уже не похож на взятие с шахом: камера на высоте ${m[1].y.toFixed(2)} против ${m[0].y.toFixed(2)}, зал темнее на ${Math.round(m[1].g * 100)} %; расставили заново — свет обычный`);
      const op = await h.p.evaluate(async () => { const s = __app.stage, r = []; for (const by of ['d1', 'h4']) { s.setPosition({ d1: 'wr', d4: 'wb', d8: 'bk', e1: 'wk', c7: 'bp', e7: 'bp' }, true); s.still = false; let done = false; s.play({ from: 'd4', to: 'h4', check: { k: 'd8', by, mate: true, say: () => {} } }).then(() => { done = true; }); let who = '', at = 9; for (let k = 0; k < 120 && !done; k++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); const L = s.film && s.film.look; if (L && s.film.k === 1 && !who) { who = L.of.id; at = k / 30; } } r.push([who, +at.toFixed(2), !!(s.film && s.film.hold)]); s.setPosition({ e1: 'wk', e8: 'bk' }, true); s.still = true; } return r; });
      h.ok(op[0].join() === `wr,${op[0][1]},true` && op[1].join() === `wb,${op[1][1]},true` && op.every((x) => x[1] < .4), `тихий мат начинается с той, кто его ставит: сама — ${op[1][0]}, открыла путь — ${op[0][0]}, крупно с ${op[0][1]} с`);
    }],
    ['удар рукой, проход и размен', { moves: 'h2h4 g7g5 h4g5 a7a6 e2e4 a6a5 e4e5 d7d5'.split(' '), set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // сыграть ход по шагам: сколько он шёл, как поднялась рука, куда и откуда ударили, как развернулся нападающий
      const play = (mv) => h.p.evaluate(async (mv) => {
        const s = __app.stage, p = s.pieces.get(mv.slice(0, 2)), K = p.K, r = { t: 0, up: 0, turn: 0, hit: null }, sh = s.shatter.bind(s); let done = false; s.still = false;
        s.shatter = (v, d, pt, ...o) => { const g = v.g.position; r.hit = { from: Math.hypot(pt.x - g.x, pt.z - g.z), y: pt.y / v.K.height }; return sh(v, d, pt, ...o); };
        __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
        for (; r.t < 20 && !(done && __app.idle); r.t += 1 / 30) { s.step(1 / 30); if (!done || s.film) r.free = r.t + 1 / 30; r.turn = Math.max(r.turn, Math.abs(p.turn)); if (p.mesh.geometry !== K.body) r.up = Math.max(r.up, ...p.mesh.material.userData.u.uAng.value.map(Math.abs)); await new Promise((q) => setTimeout(q)); }
        s.shatter = sh; r.back = p.mesh.geometry === K.body && p.mesh.material === K.mat[p.side] && p.turn === 0; r.t = +r.t.toFixed(2); return r;
      }, mv);
      let r = await play('e5d6'); h.ok(r.turn > 3 && r.back, 'взятие на проходе: пешка повернулась к той, которую бьёт, и встала прямо'); await h.same('статуи на местах');
      const long = r.free; r = await play('c7d6'); h.ok(r.free < long - 1 && r.free < 3.2, `взяли в ответ сразу — показ короче: ${long.toFixed(2)} → ${r.free.toFixed(2)} с`); await h.same('статуи на местах');
      r = await play('h1h7'); h.ok(r.up > 2, 'ладья подняла руку с булавой'); h.ok(r.hit && r.hit.from < .45 && r.hit.y > .5 && r.hit.y < 1.1, `булава попала по статуе: ${r.hit.from.toFixed(2)} от середины, на ${Math.round(r.hit.y * 100)} % высоты`);
      h.ok(r.back, 'рука опустилась, модель обычная'); await h.same('статуи на местах');
      const cut = await h.p.evaluate(async () => { const s = __app.stage; __app.go('h8h7'); for (let i = 0; i < 400; i++) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); const p = s.pieces.get('h7'); if (p && p.mesh.geometry !== p.K.body && p.mesh.material.userData.u.uAng.value[p.K.bend.id.a0] > 1.5) { s.setPosition(Object.fromEntries([...s.pieces].map(([q, x]) => [q, x.id])), true); return [p.mesh.geometry === p.K.body, p.turn]; } } return null; });
      h.ok(cut && cut[0] && cut[1] === 0, 'прервали на замахе — рука и поворот вернулись');
    }],
    ['статуи оживают', { moves: 'h2h4 g7g5 h4g5 a7a6'.split(' '), set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // в кино ладья просыпается и бьёт, пешка замечает и закрывается щитом; stop — на какой секунде отменить ход
      const play = (mv, stop) => h.p.evaluate(async ([mv, stop]) => {
        const s = __app.stage, p = s.pieces.get(mv.slice(0, 2)), v = s.pieces.get(mv.slice(2)), r = { t: 0, a: 0, b: 0, look: 0, shield: 0, rise: 0, gap: null, cost: 0, n: 0 }, sh = s.shatter.bind(s), fl = s.flush.bind(s); let done = false; s.still = false; s.shown = -1e9;
        const eyes = (x) => (x.mesh.geometry !== x.K.body && x.mesh.material.userData.u.uEyes.value) || 0, bone = (x, k) => (x.ang ? Math.abs(x.ang[x.K.bend.id[k]]) : 0);
        s.flush = (x) => { const t = performance.now(); fl(x); r.cost += performance.now() - t; r.n++; };
        s.shatter = (...a) => { // обломки появляются там, где была ожившая фигура: щит — у поднятого щита
          const pos = v.ang && s.shape(v.K, v.ang, 0, v.K.n, 1, new Float32Array(v.K.n * 3), 0), was = new Set(s.scene.children); let lo = 0; sh(...a); if (!pos) return;
          const V = v.g.position.constructor, q = new V(), box = (get, n) => { let m = -9, k = -9; for (let i = 0; i < n; i++) { get(i); m = Math.max(m, q.y); k = Math.max(k, Math.hypot(q.x - v.g.position.x, q.z - v.g.position.z)); } return [m, k]; };
          const whole = box((i) => v.g.localToWorld(q.fromArray(pos, i * 3)), v.K.n); let bits = [-9, -9];
          for (const m of s.scene.children) if (!was.has(m) && m.isMesh && Array.isArray(m.material)) { m.updateMatrixWorld(); const g = m.geometry.attributes.position, b = box((i) => m.localToWorld(q.fromBufferAttribute(g, i)), g.count); bits = bits.map((x, i) => Math.max(x, b[i])); }
          r.gap = Math.max(...bits.map((x, i) => Math.abs(x - whole[i]))); r.out = whole[1] - v.K.radius;
        };
        __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
        for (; r.t < 20 && !(done && __app.idle); r.t += 1 / 30) {
          s.step(1 / 30); if (!done || s.film) r.free = r.t + 1 / 30; r.cut = r.cut || !!(s.film && s.film.cut); r.a = Math.max(r.a, eyes(p)); r.look = Math.max(r.look, bone(p, 'hy')); r.rise = Math.max(r.rise, bone(p, 'rise')); if (!v.gone) { r.b = Math.max(r.b, eyes(v)); r.shield = Math.max(r.shield, bone(v, 'l0')); }
          if (stop && r.t > stop) { document.querySelector('#undo').click(); for (let k = 0; k < 200 && !(__app.idle && !s.moving); k++) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); } break; }
          await new Promise((q) => setTimeout(q));
        }
        s.shatter = sh; s.flush = fl; r.back = [...s.all].every((x) => x.mesh.geometry === x.K.body && !x.life && !x.ang) && !s.limbs.size; r.t = +r.t.toFixed(2); r.ms = +(r.cost / Math.max(1, r.n)).toFixed(2); return r;
      }, [mv, stop]);
      for (const [name, at] of [['пробуждении', .8], ['замахе', 2.3]]) { const r = await play('h1h7', at); h.ok(r.a > .5 && r.back, `отменили ход на ${name}: глаза погасли, все застыли`); await h.same('статуи на местах'); }
      let r = await play('h1h7'); h.ok(r.a === 1 && r.b === 1 && r.look > .2 && r.rise > .03, `ладья проснулась: глаза, взгляд ${r.look.toFixed(2)}, плечи`); h.ok(r.shield > .7, 'пешка вскинула щит'); h.ok(r.cut, 'бьёт от себя — камера сменила кадр, а не полетела вокруг');
      h.ok(r.gap !== null && r.gap < .03 && r.out > .05, `раскололась из той же позы: щит вынесен на ${r.out && r.out.toFixed(2)}, расхождение ${r.gap && r.gap.toFixed(3)}`); h.ok(r.back, 'ладья снова застыла'); h.ok(r.free < 6 && r.t < r.free + 2.4, `весь показ ${r.free.toFixed(2)} с, обломки ещё ${(r.t - r.free).toFixed(1)}`); h.ok(r.ms < 3, `поза за кадр считается ${r.ms} мс`); await h.same('статуи на местах');
      await h.p.evaluate(() => { __app.stage.kino = 'off'; }); r = await play('h8h7'); h.ok(r.a === 0 && r.b === 0 && r.back, 'кино выключено — никто не оживает');
      await h.p.evaluate(() => { __app.stage.kino = 'hits'; }); await h.same('статуи на местах');
    }],
    ...[['pnb', 'пешка, рыцарь, слон'], ['rqk', 'ладья, королева, король']].map(([who, names]) => ['оживают все: бьют ' + names, { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // каждая бьёт каждую (рядом и издалека, за обе стороны): у обеих загораются глаза, лицо жертвы полсекунды крупно, оружие достаёт, весь показ не дольше 6 секунд
      const shows = (opt = {}) => h.p.evaluate(async ([who, opt]) => {
        const s = __app.stage, home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), out = [], eyes = (x) => (x.mesh.geometry !== x.K.body && x.mesh.material.userData.u.uEyes.value) || 0; s.still = !!opt.still;
        const near = { p: ['e4', 'd5'], n: ['c3', 'd5'], b: ['e4', 'd5'], r: ['d4', 'd5'], q: ['d4', 'd5'], k: ['e4', 'd5'] }, far = { p: ['d5', 'e4'], n: ['d5', 'e3'], b: ['h8', 'a1'], r: ['h4', 'a4'], q: ['a1', 'h8'], k: ['d5', 'd4'] };
        for (const A of who) for (const [i, V] of [...'pnbrq'].entries()) for (const [from, to] of opt.one ? [near[A]] : [near[A], far[A]]) {
          if (opt.one && i) continue; const side = (i + (from === near[A][0] ? 0 : 1)) % 2 ? 'b' : 'w', o = side === 'w' ? 'b' : 'w', re = s.reach; s.setPosition({ [from]: side + A, [to]: o + V }, true); if (!opt.short) s.shown = -1e9; else s.shown = performance.now();
          const p = s.pieces.get(from), v = s.pieces.get(to), r = { id: `${A}${V} ${from}${to}`, a: 0, b: 0, face: 0, t: 0, hit: null }, sh = s.shatter, deg = (x, d) => { const h = Math.atan2(-d.x, -d.z) - x.face - x.turn - (x.K.bend.fwd || 0); return Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) * 57.3; }; let done = false, cut = false, air = null;
          s.shatter = function (...a) { const d = a[1], c = p.g.position, g = v.g.position; r.mine = deg(p, d); r.its = deg(v, { x: c.x - g.x, z: c.z - g.z }); r.gap = c.y > .3 ? 1 : Math.hypot(c.x - g.x, c.z - g.z) - p.K.radius - v.K.radius; return sh.apply(this, a); }; // куда обе стоят в миг удара
          s.reach = function (...a) { const w = re.apply(this, a); r.hit = w.hit; r.d = w.d; return w; }; s.play({ from, to, capture: to }).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
          for (; r.t < 12 && !(done && !s.film); r.t += 1 / 30) {
            s.step(1 / 30); if (A === 'n' && air === null && p.g.position.y > .08) air = p.turn; const L = s.film && s.film.look, big = !!L && !L.wake; r.a = Math.max(r.a, eyes(p)); if (!v.gone) r.b = Math.max(r.b, eyes(v)); if (big) { r.face += 1 / 30; const m = s.film.look.tgt, g = v.g.position; r.on = Math.hypot(m.x - g.x, m.z - g.z) < .5 && m.y > v.K.height * .6; r.lit = eyes(v); r.clear = !s.film.p.g.visible || r.clear; }
            // finish бросает ход, его обещание не исполнится
            if (big && opt.stop && !cut && r.face > .2) { cut = true; if (opt.stop === 'skip') s.skip(); else { s.finish(); done = true; } } await new Promise((q) => setTimeout(q));
          }
          s.reach = re; s.shatter = sh; s.hurry = false; r.air = air === null ? 0 : Math.abs(air); r.still = p.turn === 0 && s.brushed.size === 0; r.back = [...s.all].every((x) => x.mesh.geometry === x.K.body && x.g.visible && !x.life && !x.ang) && !s.limbs.size; for (let k = 0; k < 60; k++) s.step(1 / 20); out.push(r);
        }
        s.still = false; s.setPosition(home, true); return out;
      }, [who, opt]);
      const all = await shows(), no = (f) => all.filter((r) => !f(r)).map((r) => r.id).join(', '), say = (t, f) => { const x = no(f); h.ok(!x, t + (x ? ' — кроме ' + x : '')); };
      say(`${all.length} взятий: проснулись обе`, (r) => r.a === 1 && r.b === 1); say('лицо жертвы крупно полсекунды, глаза горят', (r) => r.face > .4 && r.face < .65 && r.on && r.lit === 1); say('оружие достаёт до камня', (r) => r.hit || r.d < .11);
      say(`стоят лицом друг к другу: нападающий мимо не больше чем на ${Math.max(...all.map((r) => r.mine)).toFixed(0)}°, жертва — на ${Math.max(...all.map((r) => r.its)).toFixed(0)}°`, (r) => r.mine < 3 && r.its < 45); say('в миг удара постаменты не заходят друг в друга', (r) => r.gap > -.005); say('после удара — в обычное положение', (r) => r.still); if (who.includes('n')) h.ok(all.filter((r) => r.id[0] === 'n').every((r) => r.air > .05), 'рыцарь повернулся до прыжка');
      const long = all.reduce((x, r) => (r.t > x.t ? r : x)); h.ok(long.t <= 6, `самый долгий показ ${long.t.toFixed(2)} с (${long.id})`); say('после показа все застыли', (r) => r.back);
      for (const [stop, t] of [['skip', 'коснулись на крупном плане — показ сразу закончился'], ['off', 'прервали на крупном плане — нападающий снова виден']]) { const x = await shows({ one: true, stop }); h.ok(x.every((r) => r.back && r.t < 3.2 && r.face < .4), `${t}: ${x.map((r) => r.t.toFixed(1)).join(', ')} с`); }
      const q = await shows({ one: true, short: true }); h.ok(q.every((r) => r.face === 0 && r.a === 1 && r.t < 3.5 && r.back), `ответный показ короткий и без крупного плана: ${q.map((r) => r.t.toFixed(1)).join(', ')} с`);
      const w = await shows({ one: true, still: true }); h.ok(w.every((r) => r.a === 0 && r.b === 0 && r.face === 0 && r.back), '«Уменьшение движения» — никто не оживает'); await h.same('статуи на местах');
    }]),
    ...[['bk', 'слон и король'], ['n', 'рыцарь'], ['prq', 'пешка, ладья, королева']].map(([who, names]) => ['не задевает соседей: ' + names, { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // жертва и нападающий тесно окружены пешками; в каждом кадре — вершины нападающего: какие ушли внутрь соседа, то есть под его ближайшую вершину против её нормали. С кино и без него. Растворившиеся не в счёт.
      // Подставки — кругами: по диагонали между двумя статуями проход на сантиметр уже их, поэтому допуск 0,03
      const bad = await h.p.evaluate(async (who) => {
        const s = __app.stage, home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), V3 = s.camera.position.constructor, o = new V3(), nn = new V3(), out = [], F = 'abcdefgh', key = () => `${Math.floor(o.x * 20)},${Math.floor(o.y * 20)},${Math.floor(o.z * 20)}`;
        const all = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], D = { p: [[1, 1], [-1, 1]], n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]], r: all.filter(([x, y]) => !(x * y)), b: all.filter(([x, y]) => x * y) };
        for (const film of [true, false]) for (const A of who) for (const [dx, dz] of D[A] || all) {
          s.still = !film; const v = [3, 4], a = [3 - dx, 4 - dz], sq = ([x, y]) => F[x] + (y + 1), map = { [sq(a)]: 'w' + A, [sq(v)]: 'bp' }, N = [], grid = new Map(), hits = {};
          for (const [cx, cy] of [v, a]) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = sq([cx + i, cy + j]); if (!map[k]) { map[k] = 'bp'; N.push(k); } }
          s.setPosition(map, true); s.shown = -1e9; const P = s.pieces.get(sq(a)); let done = false;
          for (const k of N) { const q = s.pieces.get(k), { position: B, normal: N3 } = q.K.body.attributes; q.g.updateMatrixWorld(); for (let i = 0; i < q.K.n; i++) { nn.fromBufferAttribute(N3, i).transformDirection(q.g.matrixWorld); q.g.localToWorld(o.fromBufferAttribute(B, i)); const c = key(); if (!grid.has(c)) grid.set(c, []); grid.get(c).push([k, o.x, o.y, o.z, nn.x, nn.y, nn.z]); } }
          s.play({ from: sq(a), to: sq(v), capture: sq(v) }).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
          for (let t = 0; t < 10 && !(done && !s.film); t += 1 / 20) {
            s.step(1 / 20); P.g.updateMatrixWorld(); const pos = s.shape(P.K, P.ang || P.K.bend.J.map(() => 0), 0, P.K.n, 2, new Float32Array(Math.ceil(P.K.n / 2) * 3), 0), n = {};
            for (let i = 0; i < pos.length; i += 3) { P.g.localToWorld(o.fromArray(pos, i)); if (o.y < P.g.position.y + .14) continue; const c = grid.get(key()); if (!c) continue; let b = null, m = 1; for (const w of c) { const d = (o.x - w[1]) ** 2 + (o.y - w[2]) ** 2 + (o.z - w[3]) ** 2; if (d < m) { m = d; b = w; } } if ((o.x - b[1]) * b[4] + (o.y - b[2]) * b[5] + (o.z - b[3]) * b[6] < -.004 && !s.brushed.has(s.pieces.get(b[0]))) n[b[0]] = (n[b[0]] || 0) + 1; } for (const k in n) if (n[k] > 3) hits[k] = Math.max(hits[k] || 0, n[k]);
            for (const k of N) { const q = s.pieces.get(k), g = P.g.position, d = P.K.radius + q.K.radius - Math.hypot(g.x - q.g.position.x, g.z - q.g.position.z); if (d > .03 && g.y < .14 && !s.brushed.has(q)) hits[k + ' подставка'] = +d.toFixed(2); } await new Promise((q) => setTimeout(q));
          }
          for (const k in hits) out.push(`${A} ${sq(a)}${sq(v)}${film ? '' : ' без кино'}: ${k}, ${hits[k]}`); if ([...s.all].some((x) => !x.g.visible || !x.mesh.visible || x.veil)) out.push(`${A} ${sq(a)}${sq(v)}: сосед не вернулся`); for (let i = 0; i < 40; i++) s.step(1 / 20);
        }
        s.still = true; s.setPosition(home, true); return out;
      }, who); h.ok(!bad.length, 'с кино и без него ни оружие, ни постамент не проходят сквозь соседние статуи' + (bad.length ? ' — ' + bad.join('; ') : '')); await h.same('статуи на местах');
    }]),
    ...[['стоя', 393, 852, 0], ['лёжа', 852, 393, 1]].map(([how, w, hh, odd]) => ['в кадре никого лишнего: ' + how, { w, h: hh, moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // тесные позиции: на крупном плане никто не «растёт» из головы и не стоит перед ней, на общем — чистый передний план, а нападающий не обрезан краем
      const r = await h.p.evaluate(async (odd) => {
        const { waist } = await import(location.origin + '/js/rubble.js'), s = __app.stage, home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), V = s.camera.position.constructor, rnd = Math.random, out = [], a = new V(), R = new V(), F = new V();
        const all = [['d4d8', { d4: 'wq', d8: 'br', e8: 'bk', c8: 'bb', c7: 'bp', e7: 'bp', f8: 'bb', b8: 'bn' }], ['c4f7', { c4: 'wb', f7: 'bp', e8: 'bk', f8: 'bb', g8: 'bn', e7: 'bp', g7: 'bp', d8: 'bq', h8: 'br' }], ['e5d7', { e5: 'wn', d7: 'bb', c8: 'br', d8: 'bq', e8: 'bk', c7: 'bp', e7: 'bp', c6: 'bn' }], ['d4e5', { d4: 'wp', e5: 'bp', d6: 'bp', f6: 'bn', e7: 'bb', e8: 'bk', d5: 'wp', f4: 'wp', f5: 'bp', e6: 'bq' }],
          ['f3f6', { f3: 'wq', f6: 'bn', e7: 'bb', f7: 'bp', g7: 'bp', e5: 'bp', g6: 'bp', f8: 'br', g8: 'bk', e6: 'bb' }], ['d8d2', { d8: 'bq', d2: 'wp', e1: 'wk', d1: 'wq', c1: 'wb', e2: 'wb', c2: 'wp', c3: 'wn', e3: 'wp' }], ['b4c3', { b4: 'bb', c3: 'wn', b2: 'wp', c2: 'wp', d2: 'wp', d3: 'wq', d4: 'wp', b1: 'wr', c1: 'wb' }], ['g1g2', { g1: 'wk', g2: 'bq', h1: 'wr', f1: 'wr', f2: 'wp', h2: 'wp', g3: 'wp', f3: 'wn' }],
          ['h1h7', { h1: 'wr', h7: 'bp', h8: 'br', g8: 'bk', g7: 'bp', f7: 'bp', g6: 'wp', f6: 'wn', g5: 'wp', f8: 'bb', e7: 'wb', g4: 'bn' }], ['a8a2', { a8: 'br', a2: 'wp', a1: 'wr', b1: 'wn', b2: 'wp', c2: 'wp', b3: 'bp', c3: 'bn', b4: 'wb', c1: 'wk', b5: 'bq' }], ['a1a6', { ...home, a1: 'wr', a6: 'bq', a2: undefined, a7: 'bp', d8: undefined }], ['d8h4', { ...home, h2: undefined, h4: 'wp', e7: undefined, e5: 'bp' }],
          ['d8h4', { ...home, f2: undefined, f3: 'wp', g2: undefined, g4: 'wp', e7: undefined, e5: 'bp' }, { k: 'e1', mate: true }], ['c3d5', { c3: 'wn', e7: 'bk', d8: 'bq', d6: 'bp', g6: 'bp', f8: 'bb', c7: 'bp', h8: 'br', a8: 'br', b8: 'bn', f7: 'wb', e5: 'wn', d1: 'bb', a1: 'wr', c1: 'wb', e1: 'wk', h1: 'wr', a2: 'wp', b2: 'wp', c2: 'wp', d2: 'wp', f2: 'wp', g2: 'wp', h2: 'wp', e4: 'wp', g8: 'bn' }, { k: 'e7', mate: true }], ['d1h5', { ...home, d1: 'wq', e2: undefined, e4: 'wp', f7: undefined, f6: 'bp' }, { k: 'e8' }]]; // последние: два тихих мата и первый шах
        const pr = (x, y, z) => { a.set(x, y, z).project(s.camera); return [a.x, a.y]; };
        for (const [i, [mv, map, c]] of all.entries()) { if (odd && i % 2) continue; for (const q in map) if (!map[q]) delete map[q]; const from = mv.slice(0, 2), to = mv.slice(2), r = { id: map[from] + ' ' + mv, bad: new Set(), front: {}, vis: 1, big: 0 }; let seed = 7 + i, done = false;
          Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
          s.still = true; s.setPosition(map, true); for (let k = 0; k < 40; k++) s.step(1 / 20); s.still = false; s.shown = -1e9; s.play({ from, to, capture: c ? null : to, weight: 2, check: c ? { ...c, by: to, say: () => {} } : null }).then(() => c && c.mate && s.fall(c.k, to, () => {})).then(() => { done = true; });
          for (let k = 0; k < 420 && !(done && !s.film); k++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); const f = s.film; if (!f || f.k < 1 || f.fade > .3 || !f.goal || !s.all.has(f.p)) continue; s.camera.updateMatrixWorld(); s.camera.updateProjectionMatrix(); R.set(1, 0, 0).applyQuaternion(s.camera.quaternion); F.set(0, 0, -1).applyQuaternion(s.camera.quaternion);
            const L = f.look, cam = s.camera.position, far = (q) => (q.g.position.x - cam.x) * F.x + (q.g.position.z - cam.z) * F.z; // силуэт фигуры на экране: [слева, справа, высота] по рядам снизу вверх
            const rows = (q, a = 0) => Array.from({ length: 15 }, (_, i) => { const y = (a + (1 - a) * i / 14) * q.K.height, w = waist(q.K, Math.min(y, q.K.height * .995)), g = q.g.position, [x1, y1] = pr(g.x - R.x * w, y + g.y, g.z - R.z * w), [x2] = pr(g.x + R.x * w, y + g.y, g.z + R.z * w); return [Math.min(x1, x2), Math.max(x1, x2), y1]; });
            const T = L ? (L.wake ? L.of || f.p : f.v) : f.near > .5 ? f.p : null, pair = T ? [T] : [f.p, ...(!f.v || f.v.gone ? [] : [f.v])], z = Math.min(...pair.map(far)), seen = (q) => q.g.visible && q.mesh.visible && !(q.seen < .3) && far(q) > .1;
            if (L && L.t > .1 && L.size < 1.1) { r.big++; const head = rows(T, .55), l = Math.max(-1, Math.min(...head.map((x) => x[0]))), e = Math.min(1, Math.max(...head.map((x) => x[1]))); for (const q of s.all) if (q !== T && seen(q) && far(q) - z < 2.6 && rows(q).some(([x, w, y]) => x < e && w > l && y > head[0][2] && y < 1.2 && head.some(([c, d]) => x < c || w > d))) r.bad.add(q.sq); }
            if (f.t > 1.2 || L) for (const q of s.all) if (!pair.includes(q) && q !== f.p && q !== f.v && seen(q) && far(q) < z - (f.quiet && !L ? 2 : .7) && rows(q).some(([x, w, y]) => x < .95 && w > -.95 && y > -.95)) r.front[q.sq] = (r.front[q.sq] || 0) + 1;
            if (!L && f.near < .5 && f.v && !f.v.gone) { const m = rows(f.p), l = Math.min(...m.map((x) => x[0])), e = Math.max(...m.map((x) => x[1])); r.vis = Math.min(r.vis, (Math.min(1, e) - Math.max(-1, l)) / (e - l)); } }
          r.bad = [...r.bad].join(' '); /* камера едет — вошедшая в кадр тает за четверть секунды */ r.front = Object.entries(r.front).filter((x) => x[1] > 7).map((x) => x[0]).join(' '); out.push(r); }
        Math.random = rnd; s.still = true; s.setPosition(home, true); return out;
      }, odd), no = (f) => r.filter(f).map((x) => `${x.id}: ${x.bad || x.front || Math.round(x.vis * 100) + ' %'}`).join(', ');
      h.ok(r.every((x) => x.big > 10), `${r.length} показов в тесноте: взятия, тихий мат, первый шах; крупные планы есть у всех`); h.ok(!no((x) => x.bad), 'у головы на крупном плане — никого' + (no((x) => x.bad) && ', кроме ' + no((x) => x.bad))); h.ok(!no((x) => x.front), 'передний план чистый' + (no((x) => x.front) && ', кроме ' + no((x) => x.front))); h.ok(!no((x) => x.vis < .9), 'нападающий на подходе и в ударе виден целиком' + (no((x) => x.vis < .9) && ', кроме ' + no((x) => x.vis < .9))); await h.same('статуи на местах');
    }]),
    // в кадре лица и пробуждения никто не выглядывает из-за головы, даже с другого края доски. Меряем по экрану: голова героя и чужие силуэты по точкам модели
    ...[['стоя', 393, 852], ['лёжа', 852, 393]].map(([how, w, hh]) => ['за головой никого: ' + how, { w, h: hh, moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      const r = await h.p.evaluate(async (all) => {
        const s = __app.stage, home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), M = s.camera.matrixWorld.constructor, m = new M(), CELL = 3, W = Math.ceil(s.w / CELL), H = Math.ceil(s.h / CELL), out = [], vary = s.vary, rnd = Math.random;
        // треугольники модели на экране: part — только голова
        const head = (K) => { if (K.testHead) return K.testHead; const P = K.body.attributes.position, I = K.body.index, E = K.bend.eyes, x = (E[0][0] + E[1][0]) / 2, y = (E[0][1] + E[1][1]) / 2, z = (E[0][2] + E[1][2]) / 2, n = K.cast ? K.cast[0] : I.count, l = []; const ok = (i) => P.getY(i) > y - .1 && Math.hypot(P.getX(i) - x, P.getZ(i) - z) < (K.letter === 'n' ? .3 : .25); for (let i = 0; i < n; i += 3) { const a = I.getX(i), b = I.getX(i + 1), c = I.getX(i + 2); if (ok(a) && ok(b) && ok(c)) l.push(a, b, c); } return (K.testHead = l); };
        const low = (K) => { if (K.testLow) return K.testLow; const I = K.body.index, [i0, n] = K.cast || [0, I.count], l = []; for (let i = i0; i < i0 + n; i++) l.push(I.getX(i)); return (K.testLow = l); };
        const draw = (p, list, fill) => { p.g.updateMatrixWorld(); m.multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).multiply(p.g.matrixWorld); const e = m.elements, P = p.K.body.attributes.position.array, memo = new Map(), at = (i) => { let v = memo.get(i); if (!v) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], w = e[3] * x + e[7] * y + e[11] * z + e[15]; v = w < .05 ? null : [((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2 * W, (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) / 2 * H]; memo.set(i, v || 0); } return v; };
          for (let i = 0; i < list.length; i += 3) { const a = at(list[i]), b = at(list[i + 1]), c = at(list[i + 2]); if (!a || !b || !c) continue; const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.floor(Math.max(a[1], b[1], c[1]))); if (x1 < x0 || y1 < y0) continue; const D = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + .5, Y = y + .5; if (D) { const u = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / D, v = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / D; if (u < -.01 || v < -.01 || u + v > 1.01) continue; } if (fill(x, y)) return true; } } return false; };
        const touch = (p) => { const own = new Uint8Array(W * H), near = new Uint8Array(W * H); let n = 0; draw(p, low(p.K), (x, y) => { own[y * W + x] = 1; }); draw(p, head(p.K), (x, y) => { n++; own[y * W + x] = 1; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (x + i >= 0 && x + i < W && y + j >= 0 && y + j < H) near[(y + j) * W + x + i] = 1; }); if (!n) return null;
          return [...s.all].filter((q) => q !== p && q.g.visible && q.mesh.visible && !(q.seen < .3) && draw(q, low(q.K), (x, y) => near[y * W + x] && !own[y * W + x])).map((q) => q.id + ' ' + q.sq); };
        for (const [i, [mv, map0, c]] of all.entries()) for (let way = 0; way < 3; way++) { const map = { ...home, ...map0 }; for (const q in map) if (!map[q]) delete map[q]; const from = mv.slice(0, 2), to = mv.slice(2), o = { id: `${map[from]} ${mv}`, way, n: 0, faces: new Set(), bad: {}, gone: 0 }; let seed = 11 + i * 3 + way, done = false;
          Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; s.vary = () => way;
          s.still = true; s.setPosition(map, true); for (let k = 0; k < 40; k++) s.step(1 / 20); s.still = false; s.shown = -1e9; s.play({ from, to, capture: c ? null : to, weight: 2, check: c ? { ...c, by: to, say: () => {} } : null }).then(() => c && c.mate && s.fall(c.k, to, () => {})).then(() => { done = true; });
          for (let k = 0; k < 400 && !(done && !s.film); k++) { await new Promise((q) => setTimeout(q)); s.step(1 / 30); const f = s.film; if (!f || f.k < 1 || f.fade > .3 || !f.goal || k % 3) continue; const L = f.look, p = L ? (L.size > 1.2 ? null : L.wake ? L.of || f.p : f.v) : f.near > .6 ? f.p : null; if (!p || !s.all.has(p)) continue; s.camera.updateMatrixWorld(); s.camera.updateProjectionMatrix(); const l = touch(p); if (!l) continue; o.n++; o.faces.add(p.id); if (L && L.gone) o.gone = Math.max(o.gone, L.gone.size); for (const q of l) o.bad[`${p.id}: ${q}`] = (o.bad[`${p.id}: ${q}`] || 0) + 1; }
          out.push({ ...o, faces: [...o.faces] }); }
        Math.random = rnd; s.vary = vary; s.still = true; s.setPosition(home, true); return out;
      }, [['e4d5', { d5: 'bp', e4: 'wp' }], ['c3d5', { b1: undefined, c3: 'wn' }], ['g5f7', { f1: undefined, g1: undefined, g5: 'wn', f7: 'br' }], ['c4d5', { f1: undefined, c4: 'wb', d5: 'bn', b8: undefined }], ['d4d5', { a1: undefined, d4: 'wr', d5: 'bb', c8: undefined }], ['f3d5', { d1: undefined, f3: 'wq' }], ['d4e5', { e1: undefined, d4: 'wk', e5: 'bp' }],
        ['d5e4', { e4: 'wn', g1: undefined }], ['f6e4', { g8: undefined, f6: 'bn' }], ['d8h4', { h2: undefined, h4: 'wb', f1: undefined, e7: undefined }], ['d8h4', { f2: undefined, f3: 'wp', g2: undefined, g4: 'wp', e7: undefined, e5: 'bp' }, { k: 'e1', mate: true }], ['f1b5', { d7: undefined, e2: undefined }, { k: 'e8' }]]), bad = r.filter((x) => Object.keys(x.bad).length);
      const faces = new Set(r.flatMap((x) => x.faces.map((q) => q[1]))); h.ok(faces.size === 6 && r.every((x) => x.n > 3), `${r.length} показов, лица всех шести фигур, кадров ${r.reduce((n, x) => n + x.n, 0)}`);
      h.ok(!bad.length, `за головой и рядом с ней никого (растворены: ${r.reduce((n, x) => n + x.gone, 0)})` + (bad.length ? `, кроме ${bad.length}: ` + bad.map((x) => `${x.id} №${x.way} — ${Object.entries(x.bad).map(([k, n]) => k + '×' + n).join(', ')}`).join('; ') : '')); await h.same('статуи на местах');
    }]),
    ['треугольники на показах взятия', { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // вся расстановка на доске, пара посередине; тяжелее всего — сразу после удара и когда камера уже вернулась к доске, а обломки ещё лежат. Последняя пара: взяли и тут же взяли в ответ
      const r = await h.p.evaluate(async () => {
        const s = __app.stage, R = s.renderer, dens = s.density, pr = R.getPixelRatio(), home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), out = [];
        s.still = false; s.density = () => {}; R.setPixelRatio(.1); R.setSize(s.w, s.h, false);
        for (const [A, V, back] of ['rp', 'bn', 'nb', 'qr', 'pq', 'bk', 'nbr']) {
          const map = { ...home }, take = (id) => { const q = Object.keys(map).find((k) => map[k] === id); delete map[q]; }; take('w' + A); take('b' + V); const a = A === 'n' ? 'c3' : 'e4', v = 'd5'; if (back) { take('b' + back); map.d6 = 'b' + back; } map[a] = 'w' + A; map[v] = 'b' + V; s.setPosition(map, true); s.shown = -1e9;
          let top = 0, hits = 0; const sh = s.shatter; s.shatter = function (...x) { hits++; return sh.apply(this, x); };
          for (const m of [{ from: a, to: v, capture: v }, back && { from: 'd6', to: v, capture: v }]) { if (!m) continue; let done = false; s.play(m).then(() => { done = true; }); await new Promise((q) => setTimeout(q)); for (let i = 0; i < 300 && !(done && !s.film); i++) { s.step(1 / 30); if (hits && i % 5 === 0) { s.shadows = true; shot(); top = Math.max(top, R.info.render.triangles); } await new Promise((q) => setTimeout(q)); } }
          s.shatter = sh; for (let i = 0; i < 60; i++) s.step(1 / 20); out.push([A + '×' + V + (back ? ', ' + back + '×' + A : ''), Math.round(top / 1000), hits]);
        }
        s.still = true; s.density = dens; R.setPixelRatio(pr); R.setSize(s.w, s.h, false); s.setPosition(home, true); return out;
      });
      h.ok(r.every((x) => x[2] === (x[0].includes(',') ? 2 : 1) && x[1] > 100 && x[1] <= 520), 'не больше 520 тысяч вместе с тенями: ' + r.map((x) => `${x[0]} — ${x[1]}`).join(', ')); await h.same('статуи на местах');
    }],
    ['треугольники: шах, превращение и мат', { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      const r = await h.p.evaluate(async () => {
        const s = __app.stage, R = s.renderer, dens = s.density, pr = R.getPixelRatio(), home = Object.fromEntries([...s.pieces].map(([q, p]) => [q, p.id])), out = [], say = () => {};
        s.still = false; s.density = () => {}; R.setPixelRatio(.1); R.setSize(s.w, s.h, false);
        for (const [name, off, on, m, k, by] of [['шах', 'd1 f7', { f5: 'bp', h5: 'wq' }, { from: 'h5', to: 'h5', check: { k: 'e8', by: 'h5', say } }], ['превращение', 'h2 h7 h8', { h7: 'wp' }, { from: 'h7', to: 'h8', promo: 'n' }], ['мат', 'd8 e7 f2 g2', { e5: 'bp', f3: 'wp', g4: 'wp', h4: 'bq' }, null, 'e1', 'h4'],
          ['взяла и мат', 'd1 e2 f1 e7 b8 g8', { e4: 'wp', h5: 'wq', c4: 'wb', e5: 'bp', c6: 'bn', f6: 'bn' }, { from: 'h5', to: 'f7', capture: 'f7', check: { k: 'e8', by: 'f7', mate: true, say } }, 'e8', 'f7']]) {
          const map = { ...home }; for (const q of off.split(' ')) delete map[q]; Object.assign(map, on); s.setPosition(map, true); s.shown = -1e9; let top = 0, done = false, seen = 0;
          (async () => { if (m) await s.play(m); if (k) await s.fall(k, by, say); done = true; })(); await new Promise((q) => setTimeout(q));
          for (let i = 0; i < 420 && !(done && !s.film); i++) { s.step(1 / 30); if (s.film && s.film.solo) seen++; if (i % 6 === 0) { s.shadows = true; shot(); top = Math.max(top, R.info.render.triangles); } await new Promise((q) => setTimeout(q)); }
          for (let i = 0; i < 60; i++) s.step(1 / 20); out.push([name, Math.round(top / 1000), seen]);
        }
        s.still = true; s.density = dens; R.setPixelRatio(pr); R.setSize(s.w, s.h, false); s.setPosition(home, true); return out;
      });
      h.ok(r.every((x) => x[2] > 30 && x[1] > 100 && x[1] <= 520), 'не больше 520 тысяч вместе с тенями: ' + r.map((x) => `${x[0]} — ${x[1]}`).join(', ')); await h.same('статуи на местах');
    }],
    ['фигуры видны на клетках', { moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'.split(' '), set: { spin: 'off' } }, async (h) => {
      // где какая фигура — узнаём, перекрасив сторону в пурпурный; дальше — средний цвет (Lab) фигур и клеток под ними
      const r = await h.p.evaluate(() => {
        const s = __app.stage, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), C = s.kinds.king.mat.w.userData.u.cStone.value.constructor;
        const read = () => { s.shadows = true; shot(); c.width = s.canvas.width; c.height = s.canvas.height; x.drawImage(s.canvas, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
        const lab = (d, i) => { const f = (v) => { v /= 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; }, [r, g, b] = [f(d[i]), f(d[i + 1]), f(d[i + 2])], q = (t) => (t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), X = q((.4124 * r + .3576 * g + .1805 * b) / .95047), Y = q(.2126 * r + .7152 * g + .0722 * b), Z = q((.0193 * r + .1192 * g + .9505 * b) / 1.08883); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
        const base = read(), mask = (side) => { const old = []; for (const K of Object.values(s.kinds)) for (const n of ['cStone', 'cDeep', 'cDust', 'cEdge']) { const u = K.mat[side].userData.u[n]; old.push([u, u.value]); u.value = new C(1, 0, 1); } const d = read(), m = []; for (const [u, v] of old) u.value = v; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - base[i]) + Math.abs(d[i + 1] - base[i + 1]) + Math.abs(d[i + 2] - base[i + 2]) > 40) m.push(i); return m; };
        const mid = (l) => [0, 1, 2].map((k) => l.map((q) => q[k]).sort((a, b) => a - b)[l.length >> 1]), side = (m) => mid(m.map((i) => lab(base, i))), W = mask('w'), B = mask('b'), box = s.canvas.getBoundingClientRect(), k = c.width / box.width, cell = { l: [], d: [] };
        for (const f of 'abcdefgh') for (const n of '3456') { const q = f + n; if (s.pieces.has(q) || ['f6'].includes(q)) continue; const [a, b] = s.screen(q, 0), l = cell[('abcdefgh'.indexOf(f) + +n) % 2 ? 'd' : 'l']; for (let u = -4; u < 5; u++) for (let v = -4; v < 5; v++) l.push(lab(base, 4 * (Math.round((b - box.top) * k + v) * c.width + Math.round((a - box.left) * k + u)))); }
        const L = side(W), D = side(B), l = mid(cell.l), d = mid(cell.d), e = (p, q) => Math.round(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return [W.length, B.length, l[0] - d[0], e(L, l), e(L, d), e(D, l), e(D, d)];
      });
      h.ok(r[0] > 5000 && r[1] > 5000 && r[2] > 20, `белые клетки светлее чёрных на ${Math.round(r[2])}`); h.ok(r[3] >= 12, `белые на белых клетках: отличие ${r[3]}, на чёрных — ${r[4]}`); h.ok(r[5] >= 12, `чёрные на белых клетках: отличие ${r[5]}, на чёрных — ${r[6]}`);
    }],
    ...[['крест короля: лицом к игроку', async (h) => { // сверху прямой крест — точка, поэтому он откинут; поворачивается только вместе с видом
        const see = (n = 1) => h.p.evaluate(async (n) => { let r = { face: 1, up: 1, big: 9 }; for (let i = 0; i < n; i++) { __app.stage.step(1 / 30); await new Promise((q) => setTimeout(q)); const c = cross(); for (const k of 'wb') { r.face = Math.min(r.face, c[k].face); r.up = Math.min(r.up, c[k].up); r.big = Math.min(r.big, c[k].big); } } r.az = +(Math.abs(__app.stage.az) % (2 * Math.PI)).toFixed(2); return r; }, n);
        const good = (r, t) => h.ok(r.face > .9 && r.up > .9 && r.big > 1.34, `${t}: оба креста развёрнуты к глазам на ${Math.round(r.face * 100)} %, верхом вверх, крупнее в ${r.big.toFixed(2)} раза`);
        good(await see(), 'ходят белые'); await h.move('g1', 'f3'); const turn = await see(90); h.ok(turn.az === 3.14, 'вдвоём доска повернулась к чёрным: ' + turn.az); good(turn, 'всё время поворота'); good(await see(), 'ходят чёрные'); await h.shot('cross-black');
        for (const [az, pol] of [[.7, .4], [1.5, .5], [1.65, .5], [2.4, .4], [-1.2, .4]]) good(await h.p.evaluate(([az, pol]) => { const s = __app.stage; s.setView({ az, pol, zoom: 1 }); s.step(0); const c = cross(); return { face: Math.min(c.w.face, c.b.face), up: Math.min(c.w.up, c.b.up), big: Math.min(c.w.big, c.b.big) }; }, [az, pol]), `свой вид, поворот ${az}`);
        const low = await h.p.evaluate(() => { const s = __app.stage; s.setView({ az: 0, pol: 1.3, zoom: 1 }); s.step(0); return Math.max(cross().w.tilt, cross().b.tilt); }); h.ok(low < .01, 'наклонили доску к залу — крест прямой'); await h.p.evaluate(() => { const s = __app.stage; s.setView({ az: 0, pol: s.home, zoom: 1 }); });
        const q = await h.p.evaluate(async () => { const s = __app.stage, o = {}; __app.set.spin = 'off'; __app.newGame('friend', 'fitil', 'w'); await pump(); s.setView({ az: 0, pol: s.home, zoom: 1 }); s.step(0); const was = JSON.stringify(cross()); let same = true, film = false; for (const m of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'e1e2', 'e8e7']) { let done = false; __app.go(m).then(() => { done = true; }); await new Promise((r) => setTimeout(r)); for (let i = 0; i < 300 && !(done && __app.idle); i++) { s.step(1 / 60); film = film || !!s.film; const c = cross(); same = same && [c.w.q, c.b.q].join() === [JSON.parse(was).w.q, JSON.parse(was).b.q].join(); if (i % 6 === 0) await new Promise((r) => setTimeout(r)); } } return { same, film }; });
        h.ok(q.same && !q.film, 'шесть ходов, и самих королей тоже, — крест не шевельнулся'); await h.same('статуи на местах');
        const fig = await h.p.evaluate(() => { const s = __app.stage, o = []; s.step(0); __app.openFigs(); for (const k of 'wb') { s.show.pick('king', k); s.step(1 / 30); o.push(cross(s.show.mesh.material).tilt); } __app.closeFigs(); s.step(0); return [Math.max(...o), cross().w.tilt]; }); h.ok(fig[0] < 1e-3 && fig[1] > .8, 'в просмотре фигур прямой, закрыли — снова к игроку');
        const lens = await h.p.evaluate(() => { const s = __app.stage; s.lens = () => {}; s.step(0); const t = Math.max(cross().w.tilt, cross().b.tilt); s.lens = null; s.step(0); return t; }); h.ok(lens < 1e-3, 'в заставке прямой');
      }], ['крест короля: в кино прямой, без рывка', async (h) => {
        // наклон меняется или плавно, пока летит камера, или в полной темноте; кадр показа — всегда с прямым крестом
        for (const [name, m, mv, set = {}] of [['взятие', 'e2e4 d7d5', 'e4d5'], ['взятие вдоль линии, вид сбоку', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8', { az: .9 }], ['короткий ответ', 'e2e4 d7d5 e4d5', 'd8d5', { short: 1 }], ['взятие, вид из-за чёрных', 'e2e4 d7d5', 'e4d5', { az: Math.PI }], ['тихий ход, «Всегда»', 'e2e4 d7d5', 'g1f3', { kino: 'all' }], ['шах', 'e2e4 f7f5', 'd1h5'], ['мат', 'f2f3 e7e5 g2g4', 'd8h4', { end: 1 }], ['пропуск касанием', 'e2e4 d7d5', 'e4d5', { skip: .5 }], ['мат без кино', 'f2f3 e7e5 g2g4', 'd8h4', { kino: 'off', end: 1 }]]) {
          const r = await h.p.evaluate(async ([m, mv, set]) => {
            const s = __app.stage, end = document.querySelector('#dlgEnd'); if (end.open) end.close(); __app.set.spin = 'off'; __app.newGame('friend', 'fitil', 'w'); for (const u of m.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); }
            const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; s.setPosition(map, true); await pump(); s.still = false; s.shown = set.short ? performance.now() : -1e9; s.kino = set.kino || 'hits'; s.setView({ az: set.az || 0, pol: s.home, zoom: 1 }); s.step(0);
            const was = cross(), o = { film: false, cut: false, film1: 0, jump: 0, dark: 0, wreck: 0, t: 0 }; let done = false, last = cross(), old = 0; __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
            for (let i = 0; i < 1500 && !(done && __app.idle && !s.film && !s.debris.size && !(set.end && last.w && last.b)); i++) {
              if (set.skip && !s.hurry && i / 60 >= set.skip) s.skip(); s.step(1 / 60); const c = cross(), f = s.film, fade = f ? f.fade : 0; o.t = i / 60; if (f) { o.film = true; o.cut = o.cut || f.cut; if (f.k === 1) for (const k of 'wb') if (c[k]) o.film1 = Math.max(o.film1, c[k].tilt, c[k].big - 1); }
              for (const k of 'wb') { if (!c[k] || !last[k]) continue; const d = 2 * Math.acos(Math.min(1, Math.abs(c[k].q.reduce((a, x, j) => a + x * last[k].q[j], 0)))); if (fade > .98 || old > .98 || s.hurry) o.dark = Math.max(o.dark, d); else o.jump = Math.max(o.jump, d); }
              if (last.w && last.b && !(c.w && c.b)) { const z = c.w ? last.b : last.w; o.wreck = Math.max(o.wreck, z.tilt, z.big - 1); } /* каким был крест за миг до обломков */ last = c; old = fade; if (i % 8 === 0) await new Promise((q) => setTimeout(q));
            }
            await pump(() => !s.film && !s.debris.size); if (set.end) o.fell = !(last.w && last.b); const c = cross(); o.back = 'wb'.split('').every((k) => !c[k] || c[k].q.every((x, j) => Math.abs(x - was[k].q[j]) < 1e-3)); if (end.open) end.close(); return o;
          }, [m, mv, set]);
          h.ok(r.film === (set.kino !== 'off') && r.film1 < .01 && r.jump < .09 && r.back && r.wreck < .02 && r.fell !== false, `${name}: ${r.film ? `в кадре прямой, выпрямляется ${r.cut ? 'за склейкой' : 'в пролёте'}` : 'у обломков крест тот же, что у стоящего'}, на свету не быстрее ${r.jump.toFixed(3)} рад за кадр, потом как был${r.film1 < .01 && r.back && r.wreck < .02 ? '' : ' — ' + JSON.stringify(r)}`);
        }
      }]].map(([t, fn]) => [t, { moves: 'e2e4 d7d5'.split(' '), set: { spin: 'on', kino: 'hits' } }, async (h) => {
      // face — насколько плоскость креста развёрнута к глазам (прямой с места игрока — .39), up — верх креста вверху экрана, tilt — на сколько отклонён от прямого, рад
      await h.p.evaluate(() => { const s = __app.stage, V = s.scene.position.constructor; window.cross = (mat) => {
        s.camera.updateMatrixWorld(); const E = new V(0, 0, 1).applyQuaternion(s.camera.quaternion), U = new V(0, 1, 0).applyQuaternion(s.camera.quaternion), of = (m, g) => { const t = m.userData.u.uTip.value, big = t.length(), q = t.clone().normalize(), to = (x, y, z) => new V(x, y, z).applyQuaternion(q).applyQuaternion(g); return { face: Math.abs(to(0, 0, 1).dot(E)), up: to(0, 1, 0).dot(U), tilt: 2 * Math.acos(Math.min(1, Math.abs(q.w))), big, q: q.toArray() }; };
        if (mat) return of(mat, s.camera.quaternion); const o = {}; for (const p of s.all) if (p.kind === 'k') o[p.side] = of(p.mesh.material, p.g.quaternion); return o; }; });
      await fn(h);
    }]),
    ['короны: статуя, тень и обломки одной формы', { moves: ['e2e4'], set: { spin: 'off' } }, async (h) => { // растягиваются при загрузке, js/stone.js: crown
      const r = await h.p.evaluate(() => {
        const s = __app.stage, o = {}; for (const [k, y0] of [['king', 1.84], ['queen', 1.62]]) {
          const K = s.kinds[k], P = K.body.attributes.position, box = (l) => [0, 1, 2].flatMap((c) => { const v = l.map((q) => q[c]); return [Math.min(...v), Math.max(...v)]; }), take = (a, from, to, c = [0, 0, 0], low = y0) => { const l = []; for (let i = from; i < to; i++) { const q = [a.getX(i) + c[0], a.getY(i) + c[1], a.getZ(i) + c[2]]; if (q[1] > low) l.push(q); } return l; };
          const body = take(P, 0, K.n), shade = take(P, K.n, P.count), parts = K.parts.flatMap((c) => take(c.geo.attributes.position, 0, c.geo.attributes.position.count, c.c.toArray(), y0 - .01)), far = (l, m) => { let w = 0; for (const q of l) { let b = 9; for (const z of m) b = Math.min(b, Math.hypot(q[0] - z[0], q[1] - z[1], q[2] - z[2])); w = Math.max(w, b); } return w; };
          const B = box(body), D = box(parts.filter((q) => q[1] > y0)), S = box(shade), off = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i]))), tip = K.body.attributes.tip; o[k] = { wide: B[1] - B[0], high: B[3], top: K.top, parts: off(B, D), near: far(body, parts), shade: off(B, S), tip: tip ? Math.max(...tip.array.subarray(0, K.n)) + '/' + Math.max(...tip.array.subarray(K.n)) : '', free: K.parts.every((c) => !c.geo.attributes.tip), own: [...s.all].filter((p) => p.K === K).every((p) => !tip || p.mesh.customDepthMaterial.uniforms.uTip.value === p.mesh.material.userData.u.uTip.value) };
        } return o;
      });
      for (const [k, name, wide] of [['king', 'крест короля', .14], ['queen', 'корона ферзя', .33]]) { const q = r[k]; h.ok(q.wide > wide && q.parts < .002 && q.near < .002, `${name}: ширина ${q.wide.toFixed(2)}, у обломков то же место (расхождение ${q.near.toFixed(4)})`); h.ok(q.shade < .04, `${name}: у тени та же форма (${q.shade.toFixed(3)})`); }
      h.ok(r.king.tip === '255/255' && r.queen.tip === '' && r.king.free && r.king.own, 'откидывается только крест короля и его тень, у обломков он прямой ' + JSON.stringify([r.king.tip, r.queen.tip, r.king.free, r.king.own]));
    }],
    ['цифры рядов на стоящем телефоне', { moves: ['e2e4', 'e7e5'], d: 2, set: { spin: 'off' } }, async (h) => { // слева от игрока, не ближе шести точек к краю экрана; на узком экране, где клетка из-за них стала бы уже 40 точек, — в углах клеток, и доска не меньше прежней (37,2)
      for (const [w, H, least, inside] of [[320, 640, 37.1, 'в углах клеток'], [390, 664, 43.7], [393, 852, 44.2]]) for (const me of 'wb') {
        await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForFunction(([w, H]) => __app.stage.w === w && __app.stage.h === H, [w, H]); await h.p.waitForTimeout(80);
        const r = await h.p.evaluate((me) => {
          const s = __app.stage, V = s.camera.position.constructor, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), S = me === 'w' ? 1 : -1; s.setView({ az: me === 'w' ? 0 : Math.PI, pol: s.home, zoom: 1 }); s.step(0); for (const p of s.all) p.g.visible = false; s.shadows = true; shot(); c.width = s.canvas.width; c.height = s.canvas.height; x.drawImage(s.canvas, 0, 0); for (const p of s.all) p.g.visible = true; s.shadows = true;
          const inside = !!s.nums && s.nums.visible, k = c.width / s.w, d = x.getImageData(0, 0, c.width, c.height).data; let none = null; if (inside) { for (const p of s.all) p.g.visible = false; s.scene.remove(s.nums); s.shadows = true; shot(); x.drawImage(s.canvas, 0, 0); none = x.getImageData(0, 0, c.width, c.height).data; s.scene.add(s.nums); for (const p of s.all) p.g.visible = true; s.shadows = true; }
          const xy = (X, z) => { const v = new V(X * S, 0, z * S).project(s.camera); return [(v.x + 1) / 2 * s.w, (1 - v.y) / 2 * s.h]; }, o = { left: 99, ink: [], cell: 0, inside };
          for (let i = 0; i < 8; i++) { const z = i - 3.5; let n = 0; for (let Z = z - .2; Z <= z + .2; Z += .01) { const [a, y] = inside ? xy(-3.99, Z - .33) : xy(-4.36, Z), [b] = inside ? xy(-3.67, Z - .33) : xy(-4.03, Z), Y = Math.round(y * k); for (let X = Math.max(0, Math.round(a * k)); X < Math.round(b * k); X++) { const q = (Y * c.width + X) * 4; if (inside ? Math.abs(d[q] - none[q]) + Math.abs(d[q + 2] - none[q + 2]) > 40 : d[q] > d[q + 2] * 1.25 && d[q] > 60) { n++; if (i === 7) o.left = Math.min(o.left, X / k); } } } o.ink.push(n); }
          const far = me === 'w' ? ['a8', 'h8'] : ['h1', 'a1']; o.cell = (s.screen(far[1])[0] - s.screen(far[0])[0]) / 7; return o;
        }, me);
        const who = `${w}×${H}, ${me === 'w' ? 'белыми, «1»' : 'чёрными, «8»'}`; h.ok(r.inside === !!inside, `${who}: цифры ${inside || 'на кайме'}`); h.ok(r.left >= (inside ? 3 : 6) && r.left < 14, `${who} — в ${r.left.toFixed(1)} точках от края`); h.ok(Math.min(...r.ink) > 25, `видны все восемь (${r.ink.join(' ')})`); h.ok(r.cell >= least, `клетка дальнего ряда ${r.cell.toFixed(1)}`); if (w < 393) await h.shot('nums-' + w + me);
      }
    }],
    ['палец в крайние клетки', { moves: ['e2e4', 'e7e5'], set: { spin: 'off' } }, async (h) => { // настоящее касание: линии a и h — в пяти местах клетки, остальные — в середину
      await h.p.evaluate(() => { const s = __app.stage; s.onGrab = () => null; s.onPick = (t) => { window.hit = t; }; });
      for (const [w, H] of [[320, 640], [390, 664], [393, 852], [852, 393]]) for (const me of 'wb') {
        await h.p.setViewportSize({ width: w, height: H }); await h.p.waitForFunction(([w, H]) => __app.stage.w === w && __app.stage.h === H, [w, H]); await h.p.waitForTimeout(80);
        const list = await h.p.evaluate((me) => { const s = __app.stage, V = s.camera.position.constructor, o = []; s.setView({ az: me === 'w' ? 0 : Math.PI, pol: s.home, zoom: 1 }); s.step(0); s.camera.updateMatrixWorld(); for (const f of 'abcdefgh') for (let r = 1; r < 9; r++) for (const [a, b] of 'ah'.includes(f) ? [[0, 0], [-.4, 0], [.4, 0], [0, -.4], [0, .4]] : [[0, 0]]) { const v = new V(f.charCodeAt(0) - 100.5 + a, 0, 4.5 - r + b).project(s.camera); o.push([f + r, (v.x + 1) / 2 * s.w, (1 - v.y) / 2 * s.h]); } return o; }, me);
        const bad = []; let edge = 99; for (const [sq, x, y] of list) { edge = Math.min(edge, x, w - x); await h.p.evaluate(() => { window.hit = null; }); await h.p.touchscreen.tap(x, y); const got = await h.p.evaluate(() => window.hit && window.hit.floor); if (got !== sq) bad.push(`${sq}→${got}`); }
        h.ok(!bad.length, `${w}×${H}, ${me === 'w' ? 'белыми' : 'чёрными'}: ${list.length} касаний, ближайшее в ${edge.toFixed(0)} точках от края${bad.length ? ' — мимо ' + bad.join(' ') : ''}`);
      }
    }],
    ['белые и чёрные', { moves: ['e2e4'], set: { spin: 'off' } }, async (h) => {
      const names = await h.p.evaluate(() => [document.querySelector('#side [data-v="w"]'), document.querySelector('#side [data-v="b"]'), document.querySelector('#figSide [data-v="w"]'), document.querySelector('#figSide [data-v="b"]'), document.querySelector('#status')].map((x) => x.textContent.trim()).join(' / '));
      h.ok(names === 'Белые / Чёрные / Белые / Чёрные / Ход: чёрные', 'выбор стороны, просмотр, чей ход: ' + names);
      const old = await h.p.evaluate(() => { __app.openFigs(); const t = document.documentElement.outerHTML.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, ''); __app.closeFigs(); return (t.match(/[^\s<>"]*(светл|т[её]мн)(ы[ейхм]|ая|ой|ую)[^\s<>"]*/gi) || []).join(', '); });
      const src = ['js/app.js', 'js/viewer.js', 'js/bots.js', 'index.html'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}])\/\/.*$/gm, '')).join('\n').match(/(светл|т[её]мн)ы[ехм]/gi);
      h.ok(!old && !src, 'прежних названий сторон не осталось' + (old || src ? ` — ${old} ${src}` : ''));
    }],
    ['удар у каждой фигуры свой', { moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'off' } }, async (h) => {
      // все шесть фигур бьют по очереди: рука поднялась, оружие дошло до камня (так и летят обломки), потом всё вернулось на место
      const hit = (mv) => h.p.evaluate(async (mv) => {
        const s = __app.stage, p = s.pieces.get(mv.slice(0, 2)), v = s.pieces.get(mv.slice(2)), K = p.K, r = { up: 0, at: null, near: null }, gaps = [], sh = s.shatter.bind(s), re = s.reach.bind(s); let done = false; s.still = false;
        s.reach = (...a) => { const w = re(...a); r.near = w.hit; return w; };
        s.shatter = (x, d, pt, ...o) => { r.at = [Math.hypot(pt.x - x.g.position.x, pt.z - x.g.position.z), pt.y / x.K.height]; r.held = p.mesh.geometry !== K.body; return sh(x, d, pt, ...o); };
        __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
        for (let t = 0; t < 20 && !(done && __app.idle); t += 1 / 30) { s.step(1 / 30); if (p.mesh.geometry !== K.body) r.up = Math.max(r.up, ...p.mesh.material.userData.u.uAng.value.map(Math.abs)); if (!r.at) gaps.push(p.ang ? re(p, v, 1, 1, () => p.ang) : null); await new Promise((q) => setTimeout(q)); }
        s.shatter = sh; s.reach = re; const up = gaps.slice(0, -11).filter(Boolean); r.touch = up.some((x) => x.hit); r.gap = Math.min(...up.map((x) => x.d)); // последние 11 кадров — сам удар
        r.back = p.mesh.geometry === K.body && p.mesh.material === K.mat[p.side] && p.turn === 0; r.bend = !!K.bend; return r;
      }, mv);
      const go = async (mv) => { await h.p.evaluate(async (mv) => { const s = __app.stage; let done = false; __app.go(mv).then(() => { done = true; }); for (let i = 0; i < 400 && !(done && __app.idle); i++) { s.step(1 / 20); await new Promise((q) => setTimeout(q)); } }, mv); };
      const play = async (name, mv) => {
        const r = await hit(mv); h.ok(r.bend && r.held && r.up > .5 && r.near && r.at[0] < .5 && r.at[1] > .4 && r.at[1] < 1.15, `${name}: рука поднялась и достала — ${r.at.map((x) => x.toFixed(2)).join(' от середины, высота ')}${r.near ? '' : ' (не коснулась)'}`);
        h.ok(r.back, `${name}: рука и корпус вернулись`); if (!name.startsWith('конь')) h.ok(!r.touch, `${name}: на замахе оружие идёт мимо жертвы, зазор ${r.gap.toFixed(2)}`);
      };
      await play('пешка', 'e4d5'); await play('ферзь', 'd8d5'); await go('b1c3'); await go('a7a6'); await play('конь', 'c3d5'); await go('c7c6'); await play('конь ещё раз', 'd5e7'); await play('слон', 'f8e7');
      await go('d1h5'); await go('a6a5'); await play('ферзь вдаль', 'h5f7'); await play('король', 'e8f7'); await h.same('статуи на местах');
    }],
    ['прыжок рыцаря: прервать и быстрый режим', { moves: 'e2e4 d7d5 b1c3 a7a6'.split(' '), set: { spin: 'off', kino: 'off' } }, async (h) => {
      // ход прервали в полёте, на ударе и сразу после него: конь на своей клетке, стоит прямо, рука опущена
      for (const [name, when] of [['в полёте', 's.leapT > .5'], ['на ударе', 's.hitT > 0'], ['сразу после удара', 's.hitT > .25']]) {
        const r = await h.p.evaluate(async (when) => {
          const s = __app.stage, p = s.pieces.get('c3'), K = p.K, sh = s.shatter.bind(s), ready = new Function('s', 'return ' + when), was = Object.fromEntries([...s.pieces].map(([q, x]) => [q, x.id])); let out = null; s.still = false; s.leapT = s.hitT = 0;
          s.shatter = (...a) => { s.hitT = 1e-6; return sh(...a); }; __app.go('c3d5');
          for (let i = 0; i < 400 && !out; i++) {
            s.step(1 / 60); if (s.hitT) s.hitT += 1 / 60; else if (p.g.position.y > .3) s.leapT += 1 / 60; await new Promise((q) => setTimeout(q));
            if (ready(s)) { const y = p.g.position.y; document.querySelector('#undo').click(); for (let k = 0; k < 200 && !(__app.idle && !s.moving); k++) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); } const n = s.pieces.get('c3'); out = [+y.toFixed(2), !!n && n.mesh.geometry === K.body && n.turn === 0 && Math.hypot(n.g.position.x + 1.5, n.g.position.y, n.g.position.z - 1.5) < 1e-6, s.pieces.size]; }
          }
          s.shatter = sh; return out;
        }, when);
        h.ok(r && r[1] && r[2] === 32, `отменили ход ${name} (высота ${r && r[0]}) — рыцарь на месте, жертва цела`); await h.same('статуи на местах');
      }
      const r = await h.p.evaluate(async () => { const s = __app.stage; s.still = false; s.effects = 'fast'; let done = false, t = 0; __app.go('c3d5').then(() => { done = true; }); await new Promise((q) => setTimeout(q)); for (; t < 20 && !(done && !s.film); t += 1 / 30) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); } const free = t; for (; t < 20 && !__app.idle; t += 1 / 30) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); } return [free, t]; });
      h.ok(r[0] > .3 && r[0] < 1.6 && r[1] < 2.8, `спокойный показ: ходить можно через ${r[0].toFixed(2)} с, обломки исчезли на ${r[1].toFixed(2)}`); await h.same('статуи на местах');
    }],
    ['заставка: три сцены, доска и вид после них прежние', { moves: 'e2e4 d7d5 e4d5 d8d5'.split(' '), store: { settings: { effects: 'full', sound: 'on', eco: 'off', spin: 'off' } } }, async (h) => {
      for (const [name, skip] of [['smash', 0], ['kings', 0], ['knight', 0], ['smash', .3], ['smash', 1.6], ['smash', 3.6], ['kings', 1], ['knight', 2], ['knight', 3]]) {
        const r = await h.p.evaluate(async ([name, skip]) => {
          const s = __app.stage, was = [s.az, s.pol, s.zoom, s.effects, s.sound, s.renderer.toneMappingExposure]; let done = false, noise = 0, t = 0, busy = true, tri = 0; const quiet = s.sound; s.sound = () => { noise++; }; was[4] = s.sound; const rest = s.anims.size; __app.replay(name).then(() => { done = true; });
          const old = new Set(s.anims); for (let i = 0; i < 1000 && !(document.body.classList.contains('opening') && [...s.anims].some((a) => !old.has(a))); i++) await new Promise((q) => setTimeout(q, 10)); let cut = 0; // часы — с настоящего начала, а не с подготовки
          for (; !done && t < 12; t += 1 / 30) { if (skip && !cut && t >= skip) { cut = t; document.querySelector('#splash').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise((q) => setTimeout(q)); } busy = busy && appBusy(); s.step(1 / 30); if (Math.round(t * 30) % 25 === 9) { shot(); tri = Math.max(tri, s.renderer.info.render.triangles); } await new Promise((q) => setTimeout(q)); }
          const now = [s.az, s.pol, s.zoom, s.effects, s.sound, s.renderer.toneMappingExposure], good = now.every((x, i) => (typeof x === 'number' ? Math.abs(x - was[i]) < 1e-6 : x === was[i])); s.sound = quiet;
          const b = document.body.classList; return { t: +(t - cut).toFixed(2), busy, tri, noise, view: good, clean: !document.querySelector('#splash') && !b.contains('opening') && !s.lens && s.marks.visible && !s.debris.size && !s.grits.length && !s.moving && !rest, idle: __app.idle };
        }, [name, skip]);
        const T = `${name}${skip ? `, коснулись на ${skip} с` : ''}`; h.ok(r.busy && r.idle && r.clean && r.view && !r.noise, `${T}: пока идёт, обновляться нельзя; потом ничего лишнего, вид прежний${r.busy && r.idle && r.clean && r.view && !r.noise ? '' : ' — ' + JSON.stringify(r)}`);
        h.ok(skip ? r.t < .5 : r.t > 3 && r.t < 5.2, `${T}: ${skip ? 'доска через' : 'всего'} ${r.t} с`); h.ok(r.tri > 0 && r.tri < 520000, `${T}: ${Math.round(r.tri / 1000)} тысяч треугольников`); await h.same('статуи на местах');
      }
    }],
    ['заставка: при каждом запуске другая', { motion: true, moves: ['e2e4'] }, async (h) => {
      await h.p.addInitScript(() => localStorage.removeItem('app--:seen')); // каждый запуск — с заставкой целиком
      const seen = [], now = () => h.p.evaluate(() => [magic.intro, !!document.querySelector('#splash'), appBusy()]);
      for (let i = 0; i < 4; i++) { if (i) { await h.p.reload(); await h.boot(); } const [name, on, busy] = await now(); seen.push(name); if (!i) h.ok(on && busy, 'идёт — обновляться нельзя'); await h.pump(); if (await h.p.evaluate(() => !!document.querySelector('#splash') || !__app.idle)) h.ok(false, name + ' не закончилась'); }
      h.ok(seen.join(' ') === 'smash kings knight smash', 'по кругу: ' + seen.join(', ')); await h.same('статуи на местах');
      await h.p.evaluate(() => { document.querySelector('#openSet').click(); document.querySelector('#smash [data-v="off"]').click(); }); await h.p.reload(); await h.boot(); h.ok((await now())[0] !== 'smash', 'разрушение выключено — пешку в заставке не разбивают'); await h.pump(); await h.same('статуи на местах');
    }],
    ['заставка: медленная сеть и касание', { motion: true, moves: ['e2e4'], store: { intro: 0 } }, async (h) => {
      await h.p.addInitScript(() => localStorage.removeItem('app--:seen')); // каждый запуск — с заставкой целиком
      for (const name of ['kings', 'knight', 'smash']) {
        let free; const wait = new Promise((r) => { free = r; }); await h.p.route('**/models/queen.bin', async (r) => { await wait; await r.continue(); }); await h.p.reload(); await h.p.waitForFunction(() => { const e = [...document.querySelectorAll('#splash img')]; return e.length && e.every((x) => x.complete && x.naturalWidth); }); await h.p.waitForTimeout(1500);
        const o = await h.p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), i = r('#splash img'), b = r('#load'); return [magic.intro, !__app.stage, i.height >= innerHeight && i.width >= innerWidth, b.width > 100 && b.bottom < innerHeight, appBusy()]; }); await h.p.screenshot({ path: path.join(WORK, `game-zastavka-${name}.png`) });
        h.ok(o.join() === [name, true, true, true, true].join(), `${name}: пока грузится, видна картинка во весь экран и полоса`); const early = name !== 'knight'; if (early) await h.p.touchscreen.tap(200, 400); free(); await h.boot(); await h.p.unroute('**/models/queen.bin');
        if (early) { const t = await h.p.evaluate(async () => { let t = 0; for (; t < 9 && (!__app.idle || document.querySelector('#splash')); t += 1 / 30) { __app.stage.step(1 / 30); await new Promise((r) => setTimeout(r, 5)); } return +t.toFixed(2); }); h.ok(t < 1.5, `${name}: коснулись, пока грузится, — доска без заставки, через ${t} с`); } else await h.p.touchscreen.tap(200, 400); h.ok(await h.until('__app.idle && !document.querySelector("#splash")'), `${name}: коснулись — доска`); h.ok(await h.moves() === 'e2e4' && !await h.p.evaluate(() => __app.stage.sel), 'касание не задело фигуры'); await h.same('статуи на местах');
      }
    }],
    ['заставка: вернулись к партии — сразу доска', { motion: true, moves: ['e2e4', 'e7e5'] }, async (h) => { // от запуска до хода — одно касание фигуры и одно клетки
      const run = () => h.p.evaluate(async () => { let t = 0; for (; t < 9 && (!__app.idle || document.querySelector('#splash')); t += 1 / 30) { __app.stage.step(1 / 30); await new Promise((r) => setTimeout(r, 5)); } return +t.toFixed(2); });
      h.ok(await h.p.evaluate(() => !magic.brief), 'первый запуск — заставка целиком'); const full = await run();
      await h.p.reload(); await h.boot(); const names = [await h.p.evaluate(() => magic.intro)]; h.ok(await h.p.evaluate(() => magic.brief), 'второй запуск, партия не кончена — коротко'); // заставка гаснет по настоящим часам, а не по шагам сцены, поэтому считаем кадры: когда уже можно ходить
      const n = await h.p.evaluate(async () => { let n = 0; for (; n < 90; n++) { const e = document.querySelector('#splash'); if (__app.idle && (!e || (e.classList.contains('go') && getComputedStyle(e).pointerEvents === 'none'))) break; __app.stage.step(1 / 30); await new Promise((r) => requestAnimationFrame(r)); } return n; }); h.ok(n <= 6 && full > 3, `доска через ${n} кадров, а не через ${full} с`); h.ok(await h.until("!document.querySelector('#splash')"), 'картинка погасла');
      await h.move('g1', 'f3'); h.ok((await h.moves()).endsWith('g1f3'), 'два касания — и ход сделан'); await h.pump();
      await h.p.reload(); await h.boot(); names.push(await h.p.evaluate(() => magic.intro)); h.ok(names[0] !== names[1], 'картинка каждый раз другая'); await run();
      await h.p.evaluate(() => { __app.newGame('friend', 'fitil', 'w'); }); await h.pump(); await h.p.reload(); await h.boot(); h.ok(await h.p.evaluate(() => !magic.brief), 'партии нет — заставка снова целиком');
    }],
    ['заставка: «Уменьшение движения»', { moves: ['e2e4'] }, async (h) => {
      const o = []; for (let i = 0; i < 3; i++) { if (i) { await h.p.reload(); await h.boot(); } o.push(await h.p.evaluate(() => { const e = document.querySelector('#splash'); return [magic.intro, !e || e.classList.contains('still'), document.body.classList.contains('opening')].join(); })); await h.pump(); }
      h.ok(o.join(' ') === 'kings,true,false smash,true,false kings,true,false', 'только неподвижная картинка: ' + o.join(' '));
    }],
    ['чёткий кадр в покое', { moves: ['e2e4'], d: 3 }, async (h) => {
      const at = (sharp) => h.p.waitForFunction((k) => __app.stage.sharp === k && (!k || !__app.stage.raf), sharp, { timeout: 20000 }).then(() => h.p.evaluate(() => __app.stage.canvas.width), () => 0);
      await h.p.evaluate(() => { __app.stage.manual = false; __app.stage.wake(); }); h.ok(await at(true) === 1179, 'сцена замерла — рисует в полной плотности экрана и больше не тратит заряд');
      await h.p.evaluate(() => { __app.stage.look({ az: 1, sec: 1.5 }); }); const w = await at(false); h.ok(w > 0 && w <= 786, `в движении точек меньше (${w})`);
      h.ok(await at(true) === 1179, 'остановилась — снова чётко');
      await h.p.evaluate(() => { __app.openFigs(); }); const f = await at(false); h.ok(f === 1179, `в просмотре фигур плотность полная и в движении (${f})`); await h.p.evaluate(() => __app.closeFigs()); h.ok(await at(true) === 1179, 'закрыли просмотр — доска снова чёткая и замерла'); await h.p.evaluate(() => { __app.stage.manual = true; });
    }],
    ...[['обломки не проходят сквозь фигуры: въезд', [['пешка', 'e2e4 d7d5', 'e4d5'], ['конь', 'e2e4 e7e5 g1f3 b8c6', 'f3e5'], ['слон', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6', 'b5c6'], ['ладья', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8'], ['ферзь', 'e2e4 e7e5 d1h5 b8c6', 'h5f7'], ['король', 'e2e4 e7e5 d1h5 b8c6 h5f7', 'e8f7']]],
      ['обломки не проходят сквозь фигуры: остальное', [['короткий показ', 'e2e4 d7d5 e4d5', 'd8d5', { short: 1 }], ['быстрое, без кино', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8', { effects: 'fast', kino: 'off' }], ['слон в тесноте, без кино', 'e2e4 e7e5 f1c4 a7a6', 'c4f7', { kino: 'off' }], ['конь в тесноте, без кино', 'e2e4 e7e5 g1f3 g8f6 f3g5 a7a6', 'g5f7', { kino: 'off' }], ['на проходе', 'e2e4 a7a6 e4e5 d7d5', 'e5d6'], ['взятие с превращением', 'h2h4 g7g5 h4g5 h7h6 g5h6 a7a6 h6h7 a6a5', 'h7g8q'], ['мат', 'f2f3 e7e5 g2g4', 'd8h4', { end: 1 }], ['мат без кино', 'f2f3 e7e5 g2g4', 'd8h4', { kino: 'off', end: 1 }]]],
      ['обломки отлетают от соседей: теснота, край и угол', [['ладья бьёт ферзя в тесноте', { d4: 'wr', d5: 'bq', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'd4d5', { hits: 8 }], ['рыцарь бьёт слона в тесноте', { c3: 'wn', d5: 'bb', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'c3d5', { hits: 8 }], ['король бьёт ладью в тесноте, без кино', { d4: 'wk', d5: 'br', c6: 'bp', d6: 'bp', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'd4d5', { hits: 8, kino: 'off' }], ['ладья бьёт рыцаря у края', { a4: 'wr', a5: 'bn', a6: 'bp', b5: 'bn', b6: 'bp', b4: 'wp' }, 'a4a5', { hits: 3 }], ['слон бьёт ладью в углу', { e5: 'wb', h8: 'br', g8: 'bk', h7: 'bp' }, 'e5h8', {}]]],
      ['обломки на другой скорости и на слабом устройстве', [['быстро: ладья бьёт ферзя', { d4: 'wr', d5: 'bq', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'd4d5', { hits: 8, tempo: 1.8 }], ['быстро, без кино: ладья бьёт ладью', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8', { kino: 'off', tempo: 1.8 }], ['медленно: рыцарь бьёт слона', { c3: 'wn', d5: 'bb', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'c3d5', { hits: 8, tempo: .7 }], ['проще: ладья бьёт ферзя', { d4: 'wr', d5: 'bq', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'd4d5', { hits: 4, easy: 1 }], ['проще: рыцарь бьёт слона', { c3: 'wn', d5: 'bb', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'c3d5', { hits: 4, easy: 1 }], ['проще, без кино: ладья бьёт ладью', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8', { kino: 'off', easy: 1 }]]],
      ['обломки в конце лежат, какой бы ни была случайность', [['ладья ладью', { h1: 'wr', h8: 'br', g8: 'bn', g7: 'bp', f8: 'bb', g6: 'wp' }, 'h1h8'], ['слон в тесноте', { c4: 'wb', f7: 'bp', e8: 'bk', f8: 'bb', g8: 'bn', e7: 'bp', g7: 'bp', d8: 'bq', h7: 'bp' }, 'c4f7'], ['ладья ферзя', { d4: 'wr', d5: 'bq', c6: 'bp', d6: 'bk', e6: 'bp', c5: 'bn', e5: 'bb', c4: 'wp', e4: 'wn' }, 'd4d5'], ['ладья рыцаря у края', { a4: 'wr', a5: 'bn', a6: 'bp', b5: 'bn', b6: 'bp', b4: 'wp' }, 'a4a5'], ['ферзь короля', { d4: 'wq', d5: 'bk' }, 'd4d5'], ['пешка слона', { e4: 'wp', d5: 'bb', c6: 'bp', e6: 'bp' }, 'e4d5'], ['рыцарь ферзя', { c3: 'wn', d5: 'bq', e7: 'bp', c6: 'bp' }, 'c3d5']], 8]].map(([title, list, seeds]) => [title, { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // каждый кадр: все вершины обломков против контура статуй (высота × угол). Случайность — одна и та же от прогона к прогону
      const show = (m, mv, set) => h.p.evaluate(async ([m, mv, set]) => {
          const s = __app.stage, V = s.camera.position.constructor, of = new Map(), rnd = Math.random, draw = s.draw; for (const K of Object.values(s.kinds)) K.parts.forEach((c) => of.set(c.geo, c)); let seed = 7 + (set.seed || 0) * 1013; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
          const line = (K) => { if (K.line) return K.line; const o = new Float32Array(80 * 36), p = K.body.attributes.position; for (let i = 0; i < K.n; i++) { const b = Math.min(79, Math.max(0, p.getY(i) / K.height * 80 | 0)) * 36 + ((Math.atan2(p.getZ(i), p.getX(i)) / 6.2832 + 1) % 1 * 36 | 0); o[b] = Math.max(o[b], Math.hypot(p.getX(i), p.getZ(i))); } return (K.line = o); };
          const own = typeof m !== 'string'; if (!set.lie) __app.newGame('friend', 'fitil', 'w'); if (!own) for (const u of m.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); __app.game.moves.push(u); } const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type;
          s.draw = () => {}; s.setPosition(own ? m : map, true); for (let i = 0; i < (set.lie ? 6 : 60); i++) s.step(1 / 20); s.still = false; s.shown = set.short ? performance.now() : -1e9; s.kino = set.kino || 'hits'; s.effects = set.effects || 'full'; s.tempo = set.tempo || 1; const end = document.querySelector('#dlgEnd'), was = new V(), v = new V(), r = { ride: 0, own: 0, near: 0, floor: 0, all: 0, met: 0, hits: 0, keep: [], hang: 0, edge: 0, roll: 0, lie: 0, lift: 0, sec: 0 }, a = mv.slice(0, 2), b = mv.slice(2, 4); let D = null, ms = 0, n = 0;
          const ch = new MessageChannel(), tick = () => new Promise((q) => { ch.port1.onmessage = q; ch.port2.postMessage(0); });
          // Как лежит кусок, когда начинает рассыпаться: по всем вершинам, без подсказок от самих обломков. Опора — пол, край доски, другой кусок, статуя; устойчив — центр тяжести над опорой
          const verts = (x) => { x.m.updateMatrixWorld(); const a = x.m.geometry.attributes.position, o = []; for (let i = 0; i < a.count; i++) o.push(new V().fromBufferAttribute(a, i).applyMatrix4(x.m.matrixWorld)); return o; }, out = (q) => Math.max(Math.abs(q.x), Math.abs(q.z)), floor = (q) => { const o = out(q); return o < 4.5 ? 0 : o < 5.2 ? -.14 : o < 5.7 ? -.28 : -.42; };
          const foot = (P) => { let g = 9; const on = []; for (const q of P) if (q.y > floor(q) || ![4.5, 5.2, 5.7].some((E) => out(q) < E && out(q) > E - .02)) g = Math.min(g, q.y - floor(q)); /* боком к борту — не провал */ for (const q of P) if (q.y - floor(q) < .015) on.push([q.x, q.z]); for (const [E, H] of [[4.5, 0], [5.2, -.14], [5.7, -.28]]) for (const u of P) if (out(u) < E && u.y >= H) for (const w of P) if (out(w) > E && w.y < H) { const k = (E - out(u)) / (out(w) - out(u)), y = u.y + (w.y - u.y) * k - H; g = Math.min(g, y); if (y < .015) on.push([u.x + (w.x - u.x) * k, u.z + (w.z - u.z) * k]); } return { g, on }; };
          const lies = (D) => { for (const x of D.list) { if (x.gone || x.spare || x.c.vol < .0006) continue; const c = x.m.position; (x.path = x.path || []).push(c.clone()); const old = x.path[Math.max(0, x.path.length - 7)]; if (!set.lie && x.rest && x.dust && x.sc > .3 && x.seen === 2) r.lift = Math.max(r.lift, Math.abs(foot(verts(x)).g)); if (!x.dust || x.seen) continue; x.seen = 1; r.lie++; if (old.distanceTo(c) > .02) { r.roll++; continue; }
            const P = verts(x), { g, on } = foot(P); let bodies = g < .010 ? 1 : 0, gap = g < .010 ? 0 : 9; if (bodies) x.seen = 2;
            for (const y of D.list) { if (y === x || y.gone || y.m.position.distanceTo(c) > x.r + y.r) continue; const Q = verts(y); let m = -9; for (let k = 0; k < 160; k++) { const h = 1 - 2 * (k + .5) / 160, l = Math.sqrt(1 - h * h), a = k * 2.399963, X = Math.cos(a) * l, Z = Math.sin(a) * l; let A = -9, B = 9; for (const q of P) A = Math.max(A, q.x * X + q.y * h + q.z * Z); for (const q of Q) B = Math.min(B, q.x * X + q.y * h + q.z * Z); m = Math.max(m, B - A); if (m > .03) break; } gap = Math.min(gap, Math.max(0, m)); if (m <= .022) bodies++; }
            for (const q of s.all) { if (Math.hypot(q.g.position.x - c.x, q.g.position.z - c.z) > q.K.radius + x.r + .1) continue; const H = q.K.height, L = line(q.K); for (const w of P) { const l = q.g.worldToLocal(w.clone()); if (l.y > 0 && l.y < H && Math.hypot(l.x, l.z) - L[Math.min(79, l.y / H * 80 | 0) * 36 + ((Math.atan2(l.z, l.x) / 6.2832 + 1) % 1 * 36 | 0)] < .05) { bodies++; gap = 0; break; } } }
            if (gap > .022) r.hang++; if (bodies === 1 && on.length) { let e = 9; for (let k = 0; k < 24; k++) { const X = Math.cos(k * .2618), Z = Math.sin(k * .2618); let m = -9; for (const [a, b] of on) m = Math.max(m, (a - c.x) * X + (b - c.z) * Z); e = Math.min(e, m); } if (e < .005) r.edge++; } } };
          let t = 0, hit = 0, done = false; (own ? s.play({ from: a, to: b, capture: b }) : __app.go(mv)).then(() => { done = true; }); await tick(); const p = [...s.all].find((q) => q.id === (own ? m[a] : map[a]) && (q.sq === a || q.sq === b));
          for (; t < 24 && !(done && __app.idle && (!set.end || end.open) && (!set.lie || !s.debris.size)); t += 1 / 30) {
            was.copy(p.g.position); if (set.easy && !D) s.easy = true; const t0 = performance.now(); s.step(1 / 30); if (D) { ms += performance.now() - t0; n++; } if (s.film) r.sec = t; await tick();
            if (!D && s.debris.size) { D = [...s.debris][0]; if (set.easy && !D.easy) D.ease(); const st = D.strike; D.strike = function (x, rx, ry, rz, nx, ny, ...w) { const v = x.vel.length(), u = st.call(this, x, rx, ry, rz, nx, ny, ...w); if (ny < .99 && u > .8 && x.r > .13 && Math.max(Math.abs(x.m.position.x), Math.abs(x.m.position.z)) < 4.4) { r.hits++; r.keep.push(x.vel.length() / v); } return u; }; }
            if (D) lies(D); if (set.lie) continue; // смотрим только, как лежат
            const go = was.distanceTo(p.g.position) > .003, L = s.scene.children.filter((x) => x.visible && x.scale.x > .25 && of.has(x.geometry) && of.get(x.geometry).vol > .0006); if (L.length && !hit) hit = t; const mine = D ? L.filter((x) => D.list.some((y) => y.m === x)).length : 0; r.all = Math.max(r.all, mine); if (hit && go && !r.met && t - hit > .4) r.met = mine;
            for (const x of L) { x.updateMatrixWorld(); const c = of.get(x.geometry), a = x.geometry.attributes.position, near = [...s.all].filter((q) => q.g.visible && q.mesh.visible && !(q.seen < .5) && Math.hypot(q.g.position.x - x.position.x, q.g.position.z - x.position.z) < q.K.radius + c.r + .2);
              for (let i = 0; i < a.count; i += 4) { v.fromBufferAttribute(a, i).applyMatrix4(x.matrixWorld); const e = Math.max(Math.abs(v.x), Math.abs(v.z)); if (e < 4.5) r.floor = Math.max(r.floor, Math.min(-v.y, 4.5 - e)); // и сквозь борт тоже нельзя
                for (const q of near) { const l = q.g.worldToLocal(v.clone()), H = q.K.height; if (l.y < 0 || l.y > H) continue; const pen = Math.min(line(q.K)[Math.min(79, l.y / H * 80 | 0) * 36 + ((Math.atan2(l.z, l.x) / 6.2832 + 1) % 1 * 36 | 0)] - Math.hypot(l.x, l.z), H - l.y, q.g.position.y > .02 ? l.y : 9), w = q !== p ? 'near' : go ? 'ride' : 'own'; if (pen > r[w]) r[w] = pen; } } }
          }
          Math.random = rnd; s.draw = draw; s.still = true; s.kino = 'hits'; s.effects = 'full'; s.tempo = 1; r.easy = !!(D && D.easy) === !!set.easy && !s.easy; if (end.open) end.close(); r.ms = ms / n; r.keep = r.keep.sort((x, y) => x - y)[r.keep.length >> 1] || 0; if (own && !set.lie) { s.setPosition(map, true); for (let i = 0; i < 20; i++) s.step(1 / 20); } return r;
        }, [m, mv, set]), f = (x) => x.toFixed(2);
      if (seeds) { // одно зерно может просто повезти: изредка кусок застывает на ребре. Поэтому считаем долю по кускам всех показов. Как есть (280 показов): на ребре 0,1–0,15 %, катятся 2,5–2,7 %; границы с запасом, числа — в docs/statues.md
        const all = { lie: 0, hang: 0, edge: 0, roll: 0 }, bad = []; for (const [who, m, mv] of list) for (let seed = 0; seed < seeds; seed++) { const r = await show(m, mv, { kino: 'off', lie: 1, seed }); for (const k in all) all[k] += r[k]; if (r.lie < 4 || r.hang || r.edge) bad.push(`${who} ${seed}`); }
        const pc = (x) => (x / all.lie * 100).toFixed(2) + ' %'; h.ok(all.lie > 900 && !all.hang, `ни один не висит: ${all.lie} кусков, показов ${list.length * seeds}`); h.ok(all.edge <= all.lie * .005, `на ребре ${all.edge} (${pc(all.edge)})${bad.length ? ': ' + bad.join(', ') : ''}`); h.ok(all.roll <= all.lie * .05, `ещё катятся ${all.roll} (${pc(all.roll)})`); return;
      }
      for (const [who, m, mv, set = {}] of list) {
        const r = await show(m, mv, set); h.ok(r.all > 10 && r.ride < .05 && r.own < .07, `${who}: нападающий не проходит сквозь обломки (на ходу ${f(r.ride)}, стоя ${f(r.own)} клетки)`); h.ok(r.near < .1 && r.floor < .1, `${who}: соседи и пол целы (${f(r.near)} и ${f(r.floor)})`); h.ok(r.easy, `${who}: ${set.easy ? 'расчёт упрощён только до конца показа' : 'расчёт полный'}`); h.ok(r.lie > (set.easy ? 4 : 8) && !r.hang && !r.edge && r.roll <= Math.max(2, r.lie * .15), `${who}: в конце куски лежат: из ${r.lie} висят ${r.hang}, на ребре ${r.edge}, ещё катятся ${r.roll}`); h.ok(r.lift < .02 && r.ms < 12, `${who}: рассыпаются на полу (${f(r.lift)}), расчёт ${r.ms.toFixed(1)} мс на кадр`); if (typeof m !== 'string') h.ok(r.sec <= 6 / Math.min(1, set.tempo || 1) && r.hits >= (set.hits || 0) && (r.hits < 4 || (r.keep > .3 && r.keep < .95)), `${who}: ударов о соседей ${r.hits}, скорости остаётся ${f(r.keep)}, показ ${r.sec.toFixed(1)} с`); if (r.met) h.ok(r.met > r.all * (set.easy ? .35 : .6), `${who}: обломки не исчезли до въезда, их ${r.met} из ${r.all}`);
      }
    }]),
    ['звук: каждый удар — в миг касания', { moves: [], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      // журнал звуков показа по часам сцены: кто проснулся, когда повернулся, взмахнул, ударил, рассыпался
      const play = (m, mv) => h.p.evaluate(async ([m, mv]) => {
        const s = __app.stage, log = [], was = s.sound; let t = 0, done = false; __app.newGame('friend', 'fitil', 'w'); for (const u of m.split(' ')) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); }
        const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type; s.setPosition(map, true); for (let i = 0; i < 40; i++) s.step(1 / 20); s.still = false; s.shown = -1e9; const play_ = __app.sound.play;
        __app.sound.play = function (...a) { log.push([+t.toFixed(3), ...a]); return play_.apply(this, a); }; __app.go(mv).then(() => { done = true; }); await new Promise((q) => setTimeout(q));
        for (; t < 24 && !(done && __app.idle); t += 1 / 30) { s.step(1 / 30); await new Promise((q) => setTimeout(q)); } __app.sound.play = play_; s.still = true; const d = document.querySelector('#dlgEnd'); if (d.open) d.close(); return log;
      }, [m, mv]);
      for (const [who, m, mv, K, V] of [['пешка', 'e2e4 d7d5', 'e4d5', 'p', 'p'], ['конь', 'e2e4 e7e5 g1f3 b8c6', 'f3e5', 'n', 'p'], ['слон', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6', 'b5c6', 'b', 'n'], ['ладья', 'h2h4 g7g5 h4g5 a7a6 g5g6 h7g6', 'h1h8', 'r', 'r'], ['ферзь', 'e2e4 d7d5 e4d5', 'd8d5', 'q', 'p'], ['король', 'e2e4 e7e5 d1h5 b8c6 h5f7', 'e8f7', 'k', 'q']]) {
        const L = await play(m, mv), at = (w, k) => L.filter((x) => x[1] === w && (!k || x[2] === k)).map((x) => x[0]), hit = at('hit', K), br = at('break', V), sw = L.find((x) => x[1] === 'swing'), fall = at('fall'), wake = at('wake', K), see = at('notice', V), turn = at('turn');
        h.ok(hit.length === 1 && br.length === 1 && hit[0] === br[0] && at('hit').length === 1, `${who}: удар и раскол — вместе, на ${hit[0]} с`);
        h.ok(sw && sw[2] === K && Math.abs(sw[0] + sw[3] - hit[0]) < .1, `${who}: свист оружия приходится на удар (${sw && (sw[0] + sw[3] - hit[0]).toFixed(2)} с)`);
        h.ok(wake.length === 1 && see.length === 1 && wake[0] < see[0] && see[0] < hit[0], `${who}: гул глаз — сначала свой, потом жертвы`); h.ok(turn.length && turn[0] < hit[0], `${who}: скрежет поворота`);
        h.ok(fall.length === 1 && fall[0] > hit[0] + .1 && fall[0] < hit[0] + 2 && at('clatter').length > 3, `${who}: обломки падают через ${(fall[0] - hit[0]).toFixed(1)} с, стуков ${at('clatter').length}`);
      }
      const near = (a, b, d = .12) => a !== undefined && Math.abs(a - b) < d, one = (L, w) => (L.find((x) => x[1] === w) || [])[0];
      const C = await play('e2e4 f7f5', 'd1h5'); h.ok(C.filter((x) => x[1] === 'check').length === 1 && !C.some((x) => x[1] === 'hit'), 'шах: свой звук, один раз');
      const P = await play('h2h4 g7g5 h4g5 h7h6 g5h6 g8f6 h6h7 h8g8 a2a3 g8g6', 'h7h8q'), mg = P.find((x) => x[1] === 'magic'); h.ok(mg && near(mg[0] + mg[3], one(P, 'break')) && one(P, 'rise') >= one(P, 'break') && one(P, 'land') > one(P, 'rise'), 'превращение: свет копится до раскола, потом поднимается фигура');
      const M = await play('f2f3 e7e5 g2g4', 'd8h4'); h.ok(['mate', 'dim', 'tip', 'doom'].every((w, i, a) => one(M, w) !== undefined && (!i || one(M, w) > one(M, a[i - 1]))) && near(one(M, 'tip') + 1.35, one(M, 'doom')) && !M.some((x) => x[1] === 'end'), 'мат: колокол, глаза гаснут, король падает, последний аккорд');
    }],
    ['вес хода, миг удара и соседи', { moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'hits' } }, async (h) => {
      const r = await h.p.evaluate(async () => {
        const s = __app.stage, tick = () => new Promise((q) => setTimeout(q)), o = {}, K = { p: 'пешка', r: 'ладья', b: 'слон', q: 'ферзь', k: 'король', n: 'рыцарь' };
        // всё в покое: модели ровно внутри своих мест, плиты вровень, трещины и поз нет
        const rest = () => { const bad = []; for (const x of s.all) { const q = x.mesh.quaternion, g = x.mesh.position; if (g.length() || q.x || q.y || q.z || q.w !== 1) bad.push(x.id + x.sq + ' качается'); if (x.ang || x.gape || x.mesh.geometry !== x.K.body || x.mesh.material !== x.rock) bad.push(x.id + x.sq + ' поза'); }
          const y = s.hall.board.geometry.attributes.position; let top = 0; for (let i = 0; i < y.count; i++) if (y.getY(i) > 1e-6 || ((y.count < 1280 || i % 20 < 4) && y.getY(i) < -1e-6)) top = 1; if (top) bad.push('плиты'); if (s.heft.busy) bad.push('дрожь'); if (s.limbs.size || s.freeze > 0) bad.push('не замерло'); return bad.join(', '); };
        // на сколько точек экрана сдвинулась фигура — вся, с наклоном
        const seen = (p, was) => { p.g.updateMatrixWorld(true); const a = p.mesh.geometry.attributes.position, o = [], v = p.g.position.clone(); let m = 0; for (let i = 0; i < a.count; i += Math.ceil(a.count / 400)) { v.fromBufferAttribute(a, i).applyMatrix4(p.mesh.matrixWorld).project(s.camera); o.push([v.x * s.w / 2, v.y * s.h / 2]); if (was) m = Math.max(m, Math.hypot(o.at(-1)[0] - was[o.length - 1][0], o.at(-1)[1] - was[o.length - 1][1])); } return was ? m : o; };
        const run = async (map, m, skip) => {
          s.setPosition(map, true); for (let i = 0; i < 6; i++) s.step(1 / 20); s.still = o.still || false; s.shown = -1e9; const p = s.pieces.get(m.from), a = p.g.position.clone(), b = s.spot(m.to), len = a.distanceTo(b), R = { free: 0, busy: 0, rock: 0, start: 0, seen: 0, jump: 0, stop: 0, look: 0, same: false, pol: 0, crack: 0, fast: 0 }; let done = false, was = 0, t = 0, D = null, T = 0, n = 0;
          const px = seen(p); s.play(m).then(() => { done = true; }); await tick();
          for (; t < 15 && !(done && !s.moving && !s.heft.busy); t += 1 / 60) {
            s.step(1 / 60); await tick(); if (!done) R.free = t + 1 / 60; if (s.heft.waves.length) R.busy++; const k = p.g.position.clone().sub(a).setY(0).length() / len; if (!m.capture) R.jump = Math.max(R.jump, Math.abs(k - was) * len * 60); was = k; if (!R.start && k > .2) R.start = t; if (!R.seen && !m.capture && seen(p, px) >= 2) R.seen = t + 1 / 60;
            if (done && !R.end) R.end = (p.g.position.distanceTo(b) > 1e-6 ? 'не на клетке ' : '') + (Math.abs(p.g.quaternion.x) + Math.abs(p.g.quaternion.z) > 1e-6 ? 'наклонена ' : '') || 'ровно'; if (done) R.rock = Math.max(R.rock, Math.hypot(p.mesh.quaternion.x, p.mesh.quaternion.z) * 2);
            if (s.film && s.film.shot) R.pol = s.film.shot.pol; const g = [...s.all].filter((x) => x.gape && x.gape.look > .5); if (g.length > R.look) R.look = g.length; if (new Set(g.map((x) => x.id)).size < g.length) R.same = true;
            if (!D && (D = [...s.debris][0])) { const d = D.list.map((x) => [x.late, x.vel.length() / Math.max(.6, Math.min(1.7, .018 / (x.c.vol + .006)))]).sort((x, y) => x[0] - y[0]), c = Math.ceil(d.length / 3), mid = (l) => l.reduce((x, y) => x + y[1], 0) / l.length; R.fast = mid(d.slice(0, c)) / mid(d.slice(-c)); T = D.t; } else if (D && !n) { if (D.t - T < 1e-9) R.stop++; else n = 1; } if (s.heft.crack.visible) R.crack++;
            if (skip && D && ++skip > 6) { s.skip(); skip = 0; }
          }
          R.rest = rest(); s.still = true; return R;
        };
        o.go = {}; for (const [k, a, b] of [['p', 'e2', 'e4'], ['r', 'd3', 'd5'], ['b', 'c3', 'e5'], ['q', 'd3', 'd5'], ['k', 'e2', 'e3'], ['n', 'g1', 'f3']]) o.go[K[k]] = await run({ [a]: 'w' + k, h8: 'bk' }, { from: a, to: b });
        const map = { e4: 'wp', d5: 'bp', c6: 'bn', e6: 'bb', c4: 'wb', f3: 'wn', e8: 'bk', e1: 'wk' }, hit = { from: 'e4', to: 'd5', capture: 'd5', weight: 2 };
        o.hit = await run(map, hit); o.short = await run(map, { ...hit, weight: 0 }); o.skip = await run(map, hit, 1);
        o.off = {}; for (const [name, set] of [['«Кино: нет»', { kino: 'off' }], ['«Уменьшение движения»', { still: true }], ['«Без разрушения»', { effects: 'off' }]]) { const was = [s.kino, s.effects]; if (set.kino) s.kino = set.kino; if (set.effects) s.effects = set.effects; o.still = set.still; const x = await run(map, hit), y = await run({ d3: 'wr', h8: 'bk' }, { from: 'd3', to: 'd5' }); o.off[name] = x.busy + y.busy + x.look + x.crack + x.stop + y.rock; [s.kino, s.effects] = was; o.still = false; }
        __app.put(__app.game); return o;
      });
      const G = r.go, L = Object.entries(G); h.ok(L.every(([, x]) => x.end === 'ровно' && !x.rest), 'встаёт ровно на клетку, после качки всё в покое ' + L.filter(([, x]) => x.end !== 'ровно' || x.rest).map(([n, x]) => n + ': ' + x.end + x.rest).join('; '));
      h.ok(L.every(([n, x]) => x.free <= (n === 'рыцарь' ? 1 : n === 'король' ? .75 : .95) && x.jump < 6), 'ждать не дольше прежнего, без рывков: ' + L.map(([n, x]) => `${n} ${x.free.toFixed(2)} с`).join(', '));
      h.ok(L.every(([, x]) => x.rock > .02 && x.busy > 5), 'встала — качнулась, и плиты дрогнули'); h.ok(L.every(([, x]) => x.seen && x.seen < .081), 'коснулись — сразу видно, что пошла: ' + L.map(([n, x]) => `${n} ${x.seen.toFixed(2)} с`).join(', '));
      h.ok(G['ладья'].start > G['пешка'].start + .04 && L.every(([, x]) => !x.look), `ладья разгоняется тяжелее пешки (${G['ладья'].start.toFixed(2)} и ${G['пешка'].start.toFixed(2)} с до пятой части пути), соседи в тихом ходе стоят`);
      for (const [n, x] of [['целиком', r.hit], ['коротко', r.short]]) h.ok(x.stop >= 2 && x.stop <= 4 && x.crack > 3 && x.fast > 1.3 && x.look >= 1 && x.look <= 3 && !x.same && !x.rest, `удар ${n}: замер на ${x.stop} кадра, трещина видна ${x.crack}, у места удара летят быстрее в ${x.fast.toFixed(1)} раза, оглянулись ${x.look} ${x.rest}`);
      h.ok(!r.skip.rest && r.skip.end === 'ровно', 'коснулись сразу после удара — всё в покое ' + r.skip.rest); h.ok(Object.values(r.off).every((x) => !x), 'движение прежнее: ' + Object.keys(r.off).join(', ') + ' ' + Object.values(r.off).join());
    }],
    ['скорость ходов и боёв', { moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'hits' } }, async (h) => { // в сохранении нет настройки скорости: так у всех, кто обновился
      const state = () => h.p.evaluate(() => ({ on: document.querySelector('[data-set=tempo] [aria-pressed=true]').textContent, k: __app.stage.tempo, saved: (JSON.parse(localStorage.getItem('app--:settings')) || {}).tempo }));
      let r = await state(); h.ok(r.on === 'Обычно' && r.k === 1, 'после обновления скорость обычная');
      const pick = async (v) => { await h.p.evaluate(() => document.querySelector('#openSet').click()); await h.p.click(`[data-set=tempo] [data-v=${v}]`); if (v === 'fast') await h.shot('tempo'); await h.p.evaluate(() => document.querySelector('#dlgSet').close()); return state(); };
      const play = (quiet) => h.p.evaluate(async (quiet) => { // взятие и простой ход: сколько длятся, попадает ли свист на удар. Случайность каждый раз одна и та же: изредка камера снимает с другой стороны, и поворот жертвы выходит короче
        const s = __app.stage, log = [], rnd = Math.random; let seed = 7; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; __app.newGame('friend', 'fitil', 'w'); for (const u of ['e2e4', 'd7d5']) { __app.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); __app.game.moves.push(u); } const map = {}; for (const row of __app.chess.board()) for (const x of row) if (x) map[x.square] = x.color + x.type;
        s.setPosition(map, true); for (let i = 0; i < 40; i++) s.step(1 / 20); s.still = false; s.shown = -1e9; const view = JSON.stringify(s.view()), was = __app.sound.play; let t = 0, free = 0, done = false; __app.sound.play = function (...a) { log.push([t, ...a]); return was.apply(this, a); };
        __app.go(quiet ? 'g1f3' : 'e4d5').then(() => { done = true; }); await new Promise((q) => setTimeout(q)); for (; t < 30 && !(done && __app.idle); t += 1 / 60) { s.step(1 / 60); if (!done || s.film) free = t; await new Promise((q) => setTimeout(q)); }
        __app.sound.play = was; Math.random = rnd; s.still = true; const hit = log.find((x) => x[1] === 'hit'), sw = log.find((x) => x[1] === 'swing'); return { free, t, off: hit && sw ? Math.abs(sw[0] + sw[3] - hit[0]) : 0, turns: log.filter((x) => x[1] === 'turn').map((x) => x[3]).sort((x, y) => x - y), view: view === JSON.stringify(s.view()), hit: !!hit };
      }, quiet);
      const A = await play(), a = await play(true); h.ok(A.hit && A.view, `обычно: взятие ${A.free.toFixed(1)} с, ход ${a.free.toFixed(2)} с`);
      for (const [v, name, k] of [['fast', 'Быстро', 1.8], ['slow', 'Медленно', .7]]) {
        r = await pick(v); h.ok(r.on === name && r.k === k && r.saved === v, `«${name}» выбрано и сохранено`);
        const B = await play(), b = await play(true); h.ok(Math.abs(B.free * k / A.free - 1) < .12 && Math.abs(b.free * k / a.free - 1) < .2 && B.t < B.free + 2.4 / k, `${name.toLowerCase()}: взятие ${B.free.toFixed(1)} с, ход ${b.free.toFixed(2)} с, обломки ещё ${(B.t - B.free).toFixed(1)}`);
        // нападающий и жертва начинают поворот почти в один миг, кто первый — случай, поэтому сверяем все повороты показа, каждый со своим
        h.ok(B.hit && B.off < .1 && B.turns.length > 1 && B.turns.length === A.turns.length && B.turns.every((x, i) => Math.abs(x * k / A.turns[i] - 1) < .05) && B.view, `${name.toLowerCase()}: звук идёт в ногу (${B.off.toFixed(2)} с), вид вернулся`); await h.same('статуи на местах');
      }
      h.ok(await h.p.evaluate(() => { const s = __app.stage, l = s.lens, w = s.show; s.lens = () => {}; const a = s.beat; s.lens = l; s.show = {}; const b = s.beat; s.show = w; return a === 1 && b === 1 && s.beat === .7; }), 'заставка и просмотр фигур идут с обычной скоростью'); await pick('norm');
    }],
    ['обломки: устройство не успевает', { moves: ['e2e4'] }, async (h) => {
      const r = await h.p.evaluate(() => { const s = __app.stage, feed = (n, ms, cost) => { for (let i = 0; i < n; i++) { s.cost = cost; s.strain(ms); } return s.easy; }, o = {}; o.good = feed(100, 16.7, 4); o.eco = feed(100, 33.4, 1.5); o.few = feed(3, 40, 12) || feed(1, 16.7, 4) || feed(3, 40, 12); s.late = 0; o.bad = feed(4, 40, 12); s.step(1 / 60); o.after = s.easy; return o; });
      h.ok(!r.good && !r.eco && !r.few, 'успевает, экономный режим или один сбой — расчёт обломков полный'); h.ok(r.bad && !r.after, 'четыре долгих кадра подряд из-за обломков — считаем проще, показ кончился — снова полностью');
    }],
    ['звуки и музыка порознь', { moves: ['e2e4', 'd7d5'], set: { spin: 'off', kino: 'hits' } }, async (h) => { // в сохранении нет настройки музыки: так у всех, кто обновился
      await h.tap('a3'); const S_ = () => h.p.evaluate(() => { const s = __app.sound; return { on: s.on, music: s.music, run: s.ctx && s.ctx.state, fire: !!s.fire, tune: !!s.tune, timer: !!s.timer, playing: s.playing, fx: s.fx && +s.fx.gain.value.toFixed(2), mus: s.mus && +s.mus.gain.value.toFixed(3) }; });
      await h.p.waitForFunction(() => __app.sound.full, null, { timeout: 60000 }); const list = await h.p.evaluate(async () => { const { LIST, make } = await import(new URL('js/foley.js', location.href).href), s = __app.sound, bad = []; for (const n in LIST) for (let v = 0; v < LIST[n][0]; v++) { const raw = (s.raw[n] || [])[v], b = raw || ((s.ready[n] || [])[v] || { getChannelData: () => [] }).getChannelData(0); let m = 0, nan = 0; for (const x of b) { if (x !== x) nan++; m = Math.max(m, Math.abs(x)); } if (nan || !(m > .01 && m <= 1)) bad.push(n + v + ' ' + m); } return { n: Object.keys(LIST).length, bad }; });
      h.ok(!list.bad.length, `посчитаны все ${list.n} звуков, пустых и оборванных нет ${list.bad.join(', ')}`);
      const echo = await h.p.evaluate(async () => { const { make } = await import(new URL('js/foley.js', location.href).href), S = __app.sound.constructor, out = []; for (const rate of [44100, 48000]) { const c = new OfflineAudioContext(2, rate * 2, rate), s = new S(); s.raw = { hall: [make('hall', 0), make('hall', 1)], tap: [make('tap', 0)] }; s.wire(c); s.clock = .05; s.play('tap'); const b = await c.startRendering(), d = b.getChannelData(0); let e = 0; for (let i = rate * .4 | 0; i < rate; i++) e += d[i] ** 2; out.push(Math.sqrt(e / rate)); } return out; });
      h.ok(echo[0] > 1e-6 && Math.abs(echo[1] / echo[0] - 1) < .25, `эхо зала есть и на 44,1, и на 48 кГц (iPhone): ${echo.map((x) => (x * 1e4).toFixed(2)).join(' и ')}`);
      const a = await S_(); h.ok(a.on && !a.music && a.run === 'running' && a.fire && !a.tune, 'после обновления: звуки включены, музыка выключена, факелы потрескивают'); await h.p.waitForTimeout(400); h.ok(!(await S_()).playing, 'треск факелов не мешает обновлению');
      const dumb = await h.p.evaluate(() => { const s = __app.sound, one = s.one, bad = new Set(); s.one = function (n, o) { const r = one.call(this, n, o); if (!r) bad.add(n); return r; }; for (const k of 'pnbrqk') for (const side of 'wb') for (const w of ['slide', 'turn', 'creak', 'stop', 'step', 'jump', 'land', 'wake', 'notice', 'snort', 'swing', 'hit', 'break', 'fall', 'clatter', 'magic', 'rise', 'check', 'mate', 'dim', 'tip', 'doom', 'end', 'tap']) { const n = s.busyTill; s.clat = 0; s.busyTill = 0; s.play(w, k, .5, .01, 0, side); if (!s.busyTill) bad.add(w + ':' + k); s.busyTill = Math.max(n, s.busyTill); } s.one = one; const l = s.live.size; s.play('cut'); return { bad: [...bad], l, left: s.live.size }; });
      h.ok(!dumb.bad.length, 'у каждого события каждой фигуры есть звук ' + dumb.bad.join(', ')); h.ok(dumb.l > 20 && !dumb.left, 'пропустили показ — длинные звуки стихают');
      await h.p.evaluate(() => document.querySelector('#openSet').click()); await h.p.click('[data-set=music] [data-v=on]'); await h.p.waitForTimeout(700); const b = await S_(); h.ok(b.on && b.music && b.tune && b.timer && b.mus > .1, 'включили музыку — играет вместе со звуками'); await h.shot('sound');
      await h.p.click('[data-set=sound] [data-v=off]'); await h.p.waitForTimeout(500); const c = await S_(); h.ok(!c.on && c.music && c.run === 'running' && !c.fire && c.tune && c.fx < .02, 'выключили звуки — осталась только музыка');
      h.ok(await h.p.evaluate(() => { const s = __app.sound, one = s.one; let n = 0; s.one = () => { n++; return null; }; s.play('hit', 'k'); s.one = one; return n === 0; }), 'удары при этом молчат'); await h.p.waitForTimeout(2600); h.ok(!(await S_()).playing, 'музыка не мешает обновлению');
      await h.p.click('[data-set=music] [data-v=off]'); await h.p.waitForTimeout(300); const d = await S_(); h.ok(!d.music && !d.tune && !d.timer && d.run === 'suspended', 'выключили всё — звук остановлен совсем, заряд не тратит');
      await h.p.click('[data-set=sound] [data-v=on]'); await h.p.waitForTimeout(300); await h.p.click('#more summary'); await h.p.click('[data-set=eco] [data-v=on]'); await h.p.waitForTimeout(100); const e = await S_(); h.ok(e.run === 'running' && !e.fire, 'экономный режим: факелы молчат, остальное слышно'); await h.p.click('[data-set=eco] [data-v=off]'); h.ok((await S_()).fire, 'обычный режим вернул факелы');
      const saved = await h.p.evaluate(() => JSON.parse(localStorage.getItem('app--:settings'))); h.ok(saved.music === 'off' && saved.sound === 'on', 'выбор сохранён');
      await h.p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await h.p.waitForTimeout(300); const f = await S_(); await h.p.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); }); await h.p.waitForTimeout(300); h.ok(f.run === 'suspended' && (await S_()).run === 'running', 'свернули — тихо, вернулись — слышно');
    }],
    ['плавность', { moves: ['e2e4'] }, async (h) => {
      const o = await h.p.evaluate(() => { const s = __app.stage, seen = [], see = () => { const v = `${s.scale < 1 ? 'мельче точки' : 'всё полное'}${s.lean ? ', проще тени' : ''}`; if (seen.at(-1) !== v) seen.push(v); };
        see(); for (let i = 0; i < 90; i++) s.tune(16.7); const calm = s.scale === 1 && !s.lean; for (let i = 0; i < 500; i++) { s.tune(30); see(); } const low = [s.scale, s.hall.key.shadow.mapSize.x];
        s.pacing = [...Array(100).fill(20), ...Array(20).fill(40)]; document.querySelector('#openSet').click(); const text = document.querySelector('#pace').textContent; document.querySelector('#dlgSet').close(); s.setEco(false);
        const cast = Object.values(s.kinds).filter((k) => k.cast); s.shadows = true; shot(); return { seen, calm, low, text, back: s.scale === 1 && !s.lean && s.hall.key.shadow.mapSize.x === 2048, n: cast.length, whole: cast.every((k) => k.body.drawRange.start === 0 && k.body.drawRange.count === k.cast[0]), tri: s.renderer.info.render.triangles }; });
      h.ok(o.calm && o.seen.join(' → ') === 'всё полное → мельче точки → мельче точки, проще тени' && o.low[0] >= .55 && o.low[1] === 1024, `не успевает — ${o.seen.join(' → ')}`);
      h.ok(o.back, 'настройка возвращает полную картинку'); h.ok(/50 кадров.*моменты 25/.test(o.text), `в настройках: «${o.text}»`);
      h.ok(o.n > 0 && o.whole, `модель для тени есть у ${o.n} фигур из 6, на экране рисуется основная`); h.ok(o.tri < 520000, `в движении ${Math.round(o.tri / 1000)} тысяч треугольников вместе с тенями`);
    }],
  ].filter((s, i) => { const part = /^(\d+)\/(\d+)$/.exec(only || ''); return part ? i % part[2] === part[1] - 1 : !only || s[0].includes(only); }); // «1/3» — каждый третий случай, начиная с первого: три таких прогона рядом — это весь набор
  const run = async () => { for (let s; (s = S.shift());) await scene(...s); };
  await Promise.all([run(), run(), run()]);
  await browser.close(); server.close();
  console.log(fails ? `\nНе прошло: ${fails}` : '\nИгра в порядке. Скриншоты — .work/game-*.png'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
