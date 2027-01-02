// Проверки облака (js/cloud.js, js/progress.js, js/cloud-common.js) на подставном сервере (tools/cloud-mock.js): два устройства по очереди, порознь и сразу,
// прежний счёт, расхождение партий, две полки на одном iPad, обрыв и потерянный ответ, выход, прежние сохранения, вид.
// Настоящий сервер не трогает, коды вымышленные. Зал не открывается, кроме последней части.
//   node tools/cloud.js [only=2,5] [-v]     снимки — в .work/cloud-*.png
const { chromium } = require('playwright'), { mock } = require('./cloud-mock.js');
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.resolve(__dirname, '..'), WORK = path.join(ROOT, '.work'); fs.mkdirSync(WORK, { recursive: true });
const TYPES = { js: 'text/javascript', html: 'text/html; charset=utf-8', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png' };
const server = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(s); });
let fails = 0, oks = 0; const VERB = process.argv.includes('-v'), ONLY = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5).split(',').filter(Boolean);
const A = 'TEST-2222', B = 'TEST-3333', OFF = 'TEST-4444', PAPA = 'Щукарь', TWO = /TWO_URL = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'js/two.js'), 'utf8'))[1], J = JSON.stringify, nap = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const jobs = [], part = (name, fn) => { if (!ONLY.length || ONLY.includes(name.split('.')[0])) jobs.push([name, fn]); };
  const run = async ([name, fn]) => {
    const log = [], ok = (c, t) => { if (c) oks++; else fails++; if (!c || VERB) log.push((c ? '  ✓ ' : '  ✗ ') + t); return !!c; }, open = [];
    const srv = (o) => mock({ codes: [A, B], off: [OFF], apps: ['chess'], ...o });
    // новое устройство: своё хранилище; data — что уже лежит на нём
    const dev = async (S, data, o = {}) => {
      const ctx = await br.newContext({ viewport: { width: o.w || 393, height: o.h || 852 }, deviceScaleFactor: 1, hasTouch: true, locale: 'ru-RU', serviceWorkers: 'block', reducedMotion: 'reduce' }); ctx.setDefaultTimeout(20000);
      const alien = []; await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => { const u = r.request().url(); if (!(data && data.two && u === TWO)) alien.push(u); return r.abort(); }); /* друзья на двух экранах — на своём сервере, здесь его нет */ await S.route(ctx); // чужие адреса закрыты, адрес облака отвечает подставной сервер
      await ctx.addInitScript(([d, hall, bot]) => {
        if (!hall) window.__noHall = true;
        if (!bot) { const W = window.Worker; window.Worker = class extends EventTarget { constructor(u, o) { super(); if (!String(u).includes('stockfish')) return new W(u, o); setTimeout(() => this.onerror && this.onerror({ preventDefault() {} })); } postMessage() {} terminate() {} }; } // соперник не ходит: ходы за обе стороны делает проверка
        if (!localStorage.getItem('был')) { localStorage.setItem('был', '1'); for (const k in d) localStorage.setItem('app--:' + k, JSON.stringify(d[k])); }
        let hid = false; Object.defineProperty(document, 'hidden', { get: () => hid }); Object.defineProperty(document, 'visibilityState', { get: () => (hid ? 'hidden' : 'visible') });
        window.__hide = (v) => { hid = v; document.dispatchEvent(new Event('visibilitychange')); }; window.__skip = (ms) => { const n = Date.now; Date.now = () => n() + ms; }; // часы вперёд
      }, [data || {}, !!o.hall, !!o.bot]);
      const p = await ctx.newPage(); p.errs = []; p.alien = alien; p.on('pageerror', (e) => p.errs.push(String((e && e.stack) || e))); open.push(p); await load(p); return p;
    };
    const load = async (p) => { await p.goto(url); await p.waitForFunction(() => window.__app && __app.game, null, { timeout: 90000, polling: 100 }); await nap(150); };
    // ждём опросом, а не через waitForFunction: тот считает кадры, а рядом с залом на медленной видеокарте кадров у других страниц почти нет
    const until = async (p, f, t) => { for (let i = 0; i < 150; i++) { if (await p.evaluate(f)) return true; await nap(100); } return ok(false, 'не дождались: ' + t); };
    const X = {
      until,
      ok, srv, dev, load, login: (p, c) => p.evaluate((c) => __app.cloud.login(c), c),
      sync: (p, read = true) => p.evaluate(async (read) => { for (let k = 0; k < 5; k++) { __skip(61000); await __app.cloud.now.sync(read ? { read: 1 } : {}); await new Promise((r) => setTimeout(r, 40)); if (__app.cloud.now.state[0] !== 'go') return; } }, read), // запись могла уже идти: тогда новое уйдёт следующей, не чаще раза в минуту
      rec: (S, c = A) => { const d = S.db[c + '/chess']; return d && d.data ? JSON.parse(zlib.inflateSync(Buffer.from(d.data, 'base64url')).toString()) : null; },
      // ходы: за обе стороны, чтобы не ждать соперника (движок в этих проверках выключен)
      play: (p, l) => p.evaluate(async (l) => { for (const u of l.split(' ')) await __app.go(u); }, l),
      start: (p, mode = 'friend', bot = 'fitil', me = 'w') => p.evaluate(([m, b, c]) => { __app.newGame(m, b, c); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }, [mode, bot, me]),
      st: (p) => p.evaluate(() => ({ moves: __app.game.moves.join(' '), id: __app.game.id, bot: __app.game.bot, mode: __app.game.mode, over: __app.game.over, score: __app.score(), past: __app.shelves.past(__app.shelves.on).p, on: __app.shelves.on, list: __app.shelves.list, tempo: __app.set.tempo, kino: __app.set.kino, wreck: __app.set.effects, state: __app.cloud.now.on() ? __app.cloud.now.state.join() : '', which: document.querySelector('#dlgWhich').open, row: document.querySelector('#cloudVal').textContent, say: document.querySelector('#say').textContent })),
      keys: (p) => p.evaluate(() => Object.keys(localStorage).sort()), text: (p, q) => p.evaluate((q) => document.querySelector(q).textContent.replace(/\s+/g, ' ').trim(), q)
    };
    try { await fn(X); } catch (e) { ok(false, String(e.stack || e).split('\n').slice(0, 3).join(' ')); }
    for (const p of open) { ok(!p.errs.length, 'без ошибок JS ' + p.errs.slice(0, 2).join(' | ')); ok(!p.alien.length, 'в чужие адреса ничего не уходит ' + p.alien.join()); await p.context().close(); }
    console.log((log.some((x) => x.includes('✗')) ? '✗ ' : '✓ ') + name + (log.length ? '\n' + log.join('\n') : ''));
  };
  const MATE = 'f2f3 e7e5 g2g4 d8h4', OLD = { game: { v: 1, mode: 'bot', bot: 'moh', me: 'w', moves: ['e2e4', 'e7e5'], over: null, counted: false }, score: { moh: [2, 1, 3], fitil: [4, 0, 0] }, settings: { effects: 'full', sound: 'off', eco: 'on', spin: 'off', kino: 'all', tempo: 'fast' } };

  part('1. Без кода — как раньше, в сеть ничего', async ({ ok, srv, dev, start, play, st }) => {
    const S = srv(), p = await dev(S, OLD); let r = await st(p); ok(r.moves === 'e2e4 e7e5' && r.bot === 'moh' && J(r.score) === J({ fitil: [4, 0, 0], moh: [2, 1, 3] }) && r.tempo === 'fast' && r.kino === 'all', 'прежние партия, счёт и настройки на месте');
    ok(r.row === 'нет', 'в настройках: облака нет'); await start(p, 'bot', 'moh', 'b'); await play(p, MATE); await nap(1100); r = await st(p);
    ok(J(r.score.moh) === J([3, 1, 3]) && r.past.length === 1, 'победа добавилась к прежнему счёту');
    const q = r.past[0]; ok(q.y === 'mate' && q.r === 'b' && q.c === 'b' && q.f === 'moh' && q.q === 1000 && q.k === 4 && q.h === MATE && q.a >= 21 && q.b > 0 && q.e >= q.b, 'в записи партии всё для разбора: ' + J(q));
    await p.evaluate(async () => { __hide(true); __hide(false); window.dispatchEvent(new Event('online')); await new Promise((r) => setTimeout(r, 400)); }); ok(!S.log.length, 'ни одного запроса к облаку');
  });
  part('2. Вход: код, ошибки, окно', async ({ ok, srv, dev, login, st, text }) => {
    const S = srv(), p = await dev(S, OLD); ok(await login(p, 'TEST-22') === 'form' && !S.log.length, 'неполный код в сеть не уходит'); ok(await login(p, 'TEST-9999') === 'code' && await login(p, OFF) === 'off', 'неизвестный и отключённый код не подходят');
    S.fail = 'net'; ok(await login(p, A) === 'net', 'нет связи — не вошли'); S.fail = 'app'; ok(await login(p, A) === 'app', 'облако не знает игру — не вошли'); S.fail = null; let r = await st(p); ok(r.state === '' && r.moves === 'e2e4 e7e5' && r.list.length === 1, 'после ошибок всё как было');
    await p.evaluate(() => document.querySelector('#openSet').click()); await p.click('#openCloud'); ok(/Партии, которые уже есть здесь/.test(await text(p, '#cloudBox')), 'сказано, что здесь уже есть партии'); await p.screenshot({ path: path.join(WORK, 'cloud-form.png') });
    await p.fill('#cloudCode', 'test 9999'); await p.click('#cloudForm button'); await p.waitForFunction(() => /Такого личного кода нет/.test(document.querySelector('#cloudMsg').textContent)); ok(await p.inputValue('#cloudCode') === 'test 9999', 'ошибка видна, введённое не стёрлось');
    await p.fill('#cloudCode', 'test 2222'); await p.click('#cloudForm button'); await p.waitForSelector('#cloudLine'); r = await st(p); ok(r.state === 'ok,ok' && r.row === 'сохранено' && r.moves === 'e2e4 e7e5', 'вошли из окна: ' + r.row);
    const t = await text(p, '#dlgCloud'); ok(/••••.2222/.test(t) && !/TEST/.test(await p.evaluate(() => document.body.innerText)), 'код целиком на экране не виден'); await p.screenshot({ path: path.join(WORK, 'cloud-in.png') });
    ok(S.log.every((x) => x.method === 'POST' && x.type.startsWith('text/plain')), 'запросы — как у всех приложений');
  });
  part('3. Продолжили на другом устройстве', async ({ ok, srv, dev, login, sync, start, play, st, rec, load }) => {
    const S = srv(), a = await dev(S), b = await dev(S); await login(a, A); await login(b, A); await start(a); await play(a, 'e2e4 e7e5 g1f3'); await sync(a, false); ok(rec(S).g.moves.length === 3, 'партия ушла в облако'); await sync(b);
    let r = await st(b); ok(r.moves === 'e2e4 e7e5 g1f3' && !r.which && r.say === 'Партия с другого устройства.', 'на втором — та же партия, без вопросов'); await play(b, 'b8c6 f1b5'); await sync(b, false); await load(a); await sync(a); r = await st(a); ok(r.moves.endsWith('f1b5') && !r.which, 'вернулись к первому — продолжение на месте');
    await a.evaluate(() => { __app.undo(); }); await sync(a, false); await sync(b); r = await st(b); ok(r.moves.endsWith('b8c6') && !r.which, 'отменили ход — отмена тоже дошла'); await start(b); await sync(b, false); await sync(a); r = await st(a); ok(r.moves === '' && !r.which, 'начали новую — прежняя не возвращается');
    const n = S.writes().length; await sync(a); await sync(b); await sync(a); ok(S.writes().length === n, 'ничего не поменялось — ничего и не пишем');
  });
  part('4. Два устройства без связи: счёт складывается, партия одна — одна', async ({ ok, srv, dev, login, sync, start, play, st }) => {
    const S = srv(), a = await dev(S), b = await dev(S); await login(a, A); await login(b, A); await start(a, 'bot', 'moh', 'b'); await play(a, MATE); await nap(1000); await start(b, 'bot', 'garda', 'w'); await play(b, MATE); await nap(1000);
    await sync(a, false); await sync(b); await sync(a); let x = await st(a), y = await st(b); ok(J(x.score) === J({ moh: [1, 0, 0], garda: [0, 0, 1] }) || J(x.score) === J({ garda: [0, 0, 1], moh: [1, 0, 0] }), 'засчитаны обе: ' + J(x.score)); const flat = (l) => J(l.map((r) => Object.entries(r).sort())); ok(flat(x.past) === flat(y.past) && x.past.length === 2, 'записи одинаковые');
    await start(a, 'bot', 'fitil', 'b'); await play(a, 'f2f3 e7e5 g2g4'); await sync(a, false); await sync(b); await play(a, 'd8h4'); await play(b, 'd8h4'); await nap(1000); await sync(a); await sync(b); await sync(a); x = await st(a); y = await st(b); ok(J(x.score.fitil) === J([1, 0, 0]) && J(y.score.fitil) === J([1, 0, 0]) && x.past.length === 3 && !x.which && !y.which, 'одну партию доиграли на двух — победа одна');
  });
  part('5. Прежний счёт не удваивается', async ({ ok, srv, dev, login, sync, st, load }) => {
    const S = srv(), a = await dev(S, OLD), b = await dev(S, { score: { moh: [1, 0, 0] } }); await login(a, A); await login(b, A); await sync(a); await sync(b); const want = J({ fitil: [4, 0, 0], moh: [3, 1, 3] }), same = async (p) => { const s = (await st(p)).score; return J({ fitil: s.fitil, moh: s.moh }) === want; };
    ok(await same(a) && await same(b), 'счёт двух устройств сложился один раз'); for (let i = 0; i < 3; i++) { await load(a); await sync(a); await sync(b); } ok(await same(a) && await same(b), 'повторные запуски ничего не добавили');
    S.fail = 'lost'; await a.evaluate(() => { __app.newGame('friend', 'fitil', 'w'); }); await sync(a, false).catch(() => {}); S.fail = null; await sync(a); ok(await same(a), 'потерянный ответ — тоже');
    await a.evaluate(() => { __app.cloud.leave(); }); ok(J((await st(a)).score) === '{}', 'вышли — на устройстве счёта нет'); await login(a, A); await sync(b); ok(await same(a) && await same(b), 'вошли снова тем же кодом — счёт прежний, не двойной');
  });
  part('19. Рейтинг на двух устройствах один; записи версии 22', async ({ ok, srv, dev, login, sync, start, play, st, rec }) => {
    const S = srv(), a = await dev(S), b = await dev(S), R = (p) => p.evaluate(() => __app.rating()); await login(a, A); await login(b, A);
    for (const [p, r] of [[a, 800], [b, 1200], [a, 1000], [b, 900]]) { await p.evaluate((r) => { __app.newGame('bot', 'moh', 'b', r); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }, r); await play(p, MATE); await nap(1100); } await sync(a); await sync(b); await sync(a); const x = await R(a), y = await R(b);
    ok(x.n === 4 && J(x) === J(y) && x.r > 1000, `четыре победы на двух устройствах — рейтинг один: ${x.r} и ${y.r}`); ok(rec(S).v === 2, 'вид записи — 2: приложение версии 22 такую не тронет');
    await a.evaluate(() => { __app.newGame('bot', 'alembik', 'w', 1950); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }); await play(a, 'e2e4 e7e5'); await a.evaluate(() => __app.undo()); await play(a, 'd2d4 d7d5'); await sync(a, false); await sync(b); const g = await b.evaluate(() => [__app.game.bot, __app.game.rate, __app.game.u, __app.game.moves.join(' ')].join()); ok(g === 'alembik,1950,true,d2d4 d7d5', 'сила соперника и отметка об отмене дошли: ' + g);
    // запись, которую сделала версия 22: читаем, ничего не теряем, рейтинга за те партии нет
    const put = (S, d) => { S.db[A + '/chess'] = { rev: 1, data: zlib.deflateSync(JSON.stringify(d)).toString('base64url') }; };
    const T = srv(), old = { v: 1, g: { id: 'oldgame111', n: { dev1dev1dev1dev1: 3 }, t: 5, b: 1, mode: 'bot', bot: 'garda', me: 'w', moves: ['e2e4', 'e7e5'], over: null }, p: [{ i: 'oldgame000', b: 1, e: 2, m: 'bot', f: 'moh', c: 'w', r: 'w', y: 'mate', h: 'e2e4', a: 22, l: [5, 85, .09, 0] }], o: { dev1dev1dev1dev1: { moh: [2, 1, 3] } }, s: null };
    put(T, old); const c = await dev(T); await login(c, A); await sync(c); const q = await st(c), z = await R(c); ok(q.moves === 'e2e4 e7e5' && q.bot === 'garda' && J(q.score) === J({ moh: [3, 1, 3] }) && !z.n, 'запись версии 22 прочитана: партия, счёт; в рейтинг не идёт'); await play(c, 'g1f3 b8c6'); await sync(c, false); const n = rec(T); ok(n.v === 2 && n.g.moves.length === 4 && n.p.length === 1 && n.p[0].l, 'дальше — в новом виде, прежние партии целы');
    const U = srv(); put(U, { ...old, v: 3 }); const d = await dev(U); const res = await login(d, A); ok(res === 'new' && !U.writes().length, 'запись из ещё более новой версии не трогаем: ' + res);
  });
  part('6. Партии разошлись: спрашиваем один раз', async ({ ok, srv, dev, login, sync, start, play, st, text, rec, load }) => {
    const S = srv(), a = await dev(S), b = await dev(S); await login(a, A); await login(b, A); await start(a); await play(a, 'e2e4 e7e5'); await sync(a, false); await sync(b); await play(a, 'g1f3'); await play(b, 'd2d4 e5d4'); await sync(a, false); await sync(b); let r = await st(b);
    ok(r.which && r.moves.endsWith('e5d4'), 'спросили, открытую партию не тронули'); ok(/Ходов: 2/.test(await text(b, '[data-g=here]')) && /С другого устройства/.test(await text(b, '[data-g=there]')), 'видно, где какая'); await b.screenshot({ path: path.join(WORK, 'cloud-which.png') });
    await b.click('[data-g=there]'); await sync(b, false); await sync(a); r = await st(b); ok(r.moves === 'e2e4 e7e5 g1f3' && !r.which && !(await st(a)).which, 'выбрали с другого устройства — второй раз не спрашивают нигде');
    await play(a, 'b8c6'); await play(b, 'g8f6'); await sync(a, false); await sync(b); await b.click('[data-g=here]'); await sync(b, false); await sync(a); r = await st(a); ok(r.moves.endsWith('g8f6') && !r.which, 'выбрали свою — она и на первом');
    await start(a); await play(a, 'd2d4'); await play(b, 'f1c4'); await sync(a, false); await sync(b); ok((await st(b)).which, 'разные партии — тоже вопрос'); await b.keyboard.press('Escape'); await sync(b); await nap(900); r = await st(b); ok(r.moves.endsWith('f1c4') && !r.which && rec(S).g.moves.join() === 'd2d4', 'закрыли вопрос — остаётся своя, а в облаке цела другая; снова не спрашиваем'); await load(b); await sync(b); await nap(900); ok((await st(b)).which, 'открыли заново — вопрос опять есть');
  });
  part('7. Ответ соперника на двух устройствах — не расхождение', async ({ ok, srv, dev, login, sync, start, play, st }) => {
    const S = srv(), a = await dev(S), b = await dev(S); await login(a, A); await login(b, A); await start(a, 'bot', 'moh', 'w'); await play(a, 'e2e4'); await sync(a, false); await sync(b); await play(b, 'e7e5 g1f3'); await sync(b, false); await play(a, 'c7c5'); await sync(a); const r = await st(a);
    ok(r.moves === 'e2e4 e7e5 g1f3' && !r.which, 'соперник успел ответить по-другому — берём партию, где ходил человек: ' + r.moves);
  });
  part('16. Партия пришла на ход соперника — он отвечает', async ({ ok, srv, dev, login, sync, start, play, st, until }) => {
    const S = srv(), a = await dev(S), b = await dev(S, {}, { bot: true }); await login(a, A); await start(a, 'bot', 'moh', 'w'); await play(a, 'e2e4'); await sync(a, false); await login(b, A); await until(b, () => __app.game.moves.length === 2, 'ответ соперника'); await nap(200); await sync(b, false); await sync(a); const x = await st(a), y = await st(b); ok(x.moves === y.moves && !x.which && !y.which, 'ответ виден на обоих: ' + y.moves);
  });
  part('8. Две полки на одном iPad не смешиваются', async ({ ok, srv, dev, login, sync, start, play, st, rec, load, text }) => {
    const S = srv(), p = await dev(S, OLD); await login(p, A); await sync(p); const one = await st(p); ok(await login(p, B) === '', 'второй код принят'); let r = await st(p); ok(r.moves === '' && J(r.score) === '{}' && !r.past.length && r.on !== one.on && r.list.length === 2, 'у второго кода пусто: ни партий, ни счёта первого');
    await start(p, 'bot', 'garda', 'b'); await play(p, MATE); await nap(1000); await p.evaluate(() => { document.querySelector('[data-set=tempo] [data-v=slow]').click(); }); await sync(p, false);
    ok(J(rec(S, A).g.moves) === J(['e2e4', 'e7e5']) && !rec(S, A).p.length && rec(S, B).p.length === 1 && !Object.keys(rec(S, B).o).length, 'в облаке у каждого кода только своё');
    await p.evaluate(() => { __app.cloud.window(); document.querySelector('#dlgCloud').showModal(); }); await p.fill('#cloudName', PAPA); await p.click('[data-shelf=""]'); r = await st(p); ok(r.moves === 'e2e4 e7e5' && r.tempo === 'fast' && J(r.score.moh) === J([2, 1, 3]), 'переключились без ввода кода: партия, счёт и скорость первого'); ok(r.list.some((x) => x.name === PAPA), 'имя, введённое перед касанием, сохранилось');
    await p.screenshot({ path: path.join(WORK, 'cloud-two.png') }); await p.click(`[data-shelf="${r.list[1].id}"]`); r = await st(p); ok(r.tempo === 'slow' && r.past.length === 1 && r.row.startsWith(PAPA), 'и обратно: ' + r.row); await load(p); r = await st(p); ok(r.past.length === 1 && r.tempo === 'slow', 'после перезапуска открыта та же полка');
    await sync(p); ok(![rec(S, A), rec(S, B)].some((d) => J(d).includes(PAPA)), 'имя в облако не ушло'); ok(await login(p, A) === '' && (await st(p)).list.length === 2 && (await st(p)).moves === 'e2e4 e7e5', 'код, который здесь уже есть, открывает свою полку');
  });
  part('9. Ответ облака после переключения ложится на свою полку', async ({ ok, srv, dev, login, sync, start, play, st, until }) => {
    const S = srv(), p = await dev(S), q = await dev(S); await login(p, A); await login(q, A); await start(q); await play(q, 'd2d4 d7d5'); await sync(q, false); await login(p, B); await start(p); await play(p, 'c2c4'); const two = (await st(p)).on; await p.evaluate(() => __app.cloud.open('')); await nap(300); await p.evaluate((id) => __app.cloud.open(id), two); await nap(200);
    S.delay = 500; await p.evaluate(async (id) => { __app.cloud.open(''); await new Promise((r) => setTimeout(r, 80)); __app.cloud.open(id); }, two); await nap(1600); S.delay = 0; const r = await st(p); ok(r.moves === 'c2c4' && r.on === two, 'открытая партия не подменилась: ' + r.moves); await p.evaluate(() => __app.cloud.open('')); await until(p, () => __app.game.moves.join(' ') === 'd2d4 d7d5', 'своя партия на первой полке'); ok((await st(p)).on === '', 'а на первой полке — своя');
  });
  part('10. Уже есть партии: «Оставить отдельно»', async ({ ok, srv, dev, st, rec, keys }) => {
    const S = srv(), p = await dev(S, OLD); await p.evaluate(() => { __app.cloud.window(); document.querySelector('#dlgCloud').showModal(); }); await p.click('#cloudApart [data-v=apart]'); await p.fill('#cloudCode', 'TEST-9999'); await p.click('#cloudForm button'); await p.waitForFunction(() => document.querySelector('#cloudMsg').classList.contains('bad')); let r = await st(p); ok(r.list.length === 1 && r.moves === 'e2e4 e7e5' && !(await keys(p)).some((k) => k.includes(':s-')), 'код не подошёл — лишней полки нет');
    await p.fill('#cloudCode', A); await p.click('#cloudForm button'); await p.waitForSelector('#cloudLine'); r = await st(p); ok(r.moves === '' && r.list.length === 2 && !Object.keys((rec(S) || { o: {} }).o).length, 'с кодом — чистая полка, прежние партии в облако не ушли'); await p.click('[data-shelf=""]'); r = await st(p); ok(r.moves === 'e2e4 e7e5' && J(r.score.moh) === J([2, 1, 3]) && r.row === 'нет', 'прежние — отдельно, «Без кода»');
  });
  part('11. Выйти и убрать с устройства', async ({ ok, srv, dev, login, sync, start, play, st, rec, keys, text }) => {
    const S = srv(), p = await dev(S, OLD); await login(p, A); await login(p, B); await start(p); await play(p, 'e2e4'); S.fail = 'net'; await sync(p, false); await p.evaluate(() => { __app.cloud.window(); document.querySelector('#dlgCloud').showModal(); }); await p.click('[data-c=out]'); ok(/ещё не сохранены/.test(await text(p, '#cloudBox')), 'есть несохранённое — предупреждаем'); await p.screenshot({ path: path.join(WORK, 'cloud-out.png') });
    S.fail = null; await p.click('[data-c=again]'); await p.evaluate(() => __skip(61000)); await p.evaluate(() => __app.cloud.now.sync({})); await p.waitForFunction(() => /останутся в облаке/.test(document.querySelector('#cloudBox').textContent)); ok(rec(S, B).g.moves.length === 1, 'сохранили сначала — предупреждение ушло');
    const id = (await st(p)).on; await p.click('[data-c=leave]'); const r = await st(p); ok(r.on === '' && r.moves === 'e2e4 e7e5' && r.list.length === 1 && !(await keys(p)).some((k) => k.includes(id)), 'полка убрана вся, открылась вторая'); ok(rec(S, B).g.moves.length === 1, 'в облаке партии остались'); ok(await login(p, B) === '' && (await st(p)).moves === 'e2e4', 'вошли снова — партия вернулась');
  });
  part('12. Обрыв связи, потерянный ответ, запись частями', async ({ ok, srv, dev, login, sync, start, play, st, rec }) => {
    const S = srv({ part: 60 }), a = await dev(S), b = await dev(S); await login(a, A); await start(a); await play(a, 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6'); S.fail = 'net'; await sync(a, false); let r = await st(a); ok(r.row === 'нет связи' && r.moves.endsWith('a7a6'), 'без связи играем дальше: ' + r.row); S.fail = 'lost'; await sync(a, false); S.fail = null;
    await play(a, 'b5a4'); await sync(a); r = await st(a); ok(rec(S).g.moves.length === 7 && r.state === 'ok,ok' && !r.which, 'связь вернулась — всё сохранилось, лишних вопросов нет'); await login(b, A); ok((await st(b)).moves.endsWith('b5a4'), 'большая запись читается по частям');
    await a.evaluate(() => { __skip(61000); __app.go('g8f6'); }); await nap(150); await a.evaluate(() => { __hide(true); }); await nap(300); ok(rec(S).g.moves.length === 8, 'свернули — ушло сразу');
  });
  part('13. Настройки — за человеком, устройство — само', async ({ ok, srv, dev, login, sync, st, rec }) => {
    const S = srv(), a = await dev(S, OLD), b = await dev(S); await login(a, A); await sync(a); await login(b, A); let r = await st(b); ok(r.tempo === 'fast' && r.kino === 'all', 'скорость и кино пришли'); const d = J(rec(S)); ok(!/eco|pic|smooth|sound|music|view/.test(d), 'звук, музыка, экономный режим и вид не уходят');
    await b.evaluate(() => { document.querySelector('#smash [data-v=off]').click(); }); await sync(b, false); await sync(a); r = await st(a); ok(r.wreck === 'off', 'поменяли на втором — поменялось на первом'); ok(await a.evaluate(() => __app.set.eco === 'on' && __app.set.sound === 'off'), 'экономный режим и звук первого не тронуты');
    // «Оценка ходов» — за человеком, а сами знаки остаются на устройстве; o: 1 — видели оценку хода соперника, на втором устройстве партия тоже без рейтинга
    await a.evaluate(async () => { document.querySelector('[data-set=marks] [data-v=mine]').click(); __app.game.o = 1; __app.shelves.set(__app.shelves.on, 'signs', { id: __app.game.id, l: { 0: 'best' } }); await __app.go('g1f3'); }); await sync(a, false); await sync(b);
    const m = await b.evaluate(() => [__app.set.marks, __app.game.o, __app.game.moves.length > 2, document.querySelector('[data-set=marks] [aria-pressed=true], [data-set=marks] .on')?.dataset.v || '', !!__app.shelves.get(__app.shelves.on, 'signs', null)]); ok(m[0] === 'mine' && m[1] === 1 && m[2] && !m[4] && !/signs|notes/.test(J(rec(S))), 'оценка ходов и пометка в партии пришли, знаки остались на своём устройстве: ' + m);
  });
  part('17. Закрыли посреди показа; обмен посреди хода', async ({ ok, srv, dev, login, sync, start, play, st, load, until }) => {
    const S = srv(), a = await dev(S), b = await dev(S, {}, { hall: true }); await until(b, () => !!__app.stage && !document.querySelector('#splash'), 'зал'); await b.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }); await login(a, A); await login(b, A); await start(b, 'bot', 'moh', 'b'); await play(b, 'f2f3 e7e5 g2g4');
    await b.evaluate(() => { __app.stage.manual = true; __app.go('d8h4'); }); ok(J((await st(b)).score) === J({ moh: [1, 0, 0] }) && !(await b.evaluate(() => __app.idle)), 'мат ещё показывают, а победа уже записана'); await load(b); await until(b, () => !!__app.stage, 'зал'); ok(J((await st(b)).score) === J({ moh: [1, 0, 0] }), 'закрыли посреди показа — победа на месте, одна');
    await until(b, () => __app.idle, 'зал'); await sync(b, false); await start(b, 'friend'); await until(b, () => __app.idle, 'расставили'); await sync(b, false); await sync(a); await a.evaluate(() => { document.querySelector('[data-set=tempo] [data-v=fast]').click(); }); await sync(a, false);
    const r = await b.evaluate(async () => { const s = __app.stage; let done = false; s.manual = true; __app.go('e2e4').then(() => { done = true; }); __skip(61000); __hide(true); await __app.cloud.now.sync({ read: 1 }); await new Promise((r) => setTimeout(r, 100)); const o = { tempo: __app.set.tempo, early: done, thinks: __app.idle }; __hide(false); s.manual = false; s.wake(); for (let i = 0; i < 300 && !done; i++) await new Promise((r) => setTimeout(r, 100)); return { ...o, done, idle: __app.idle, moves: __app.game.moves.join() }; });
    ok(r.tempo === 'fast' && !r.early && !r.thinks && r.done && r.idle && r.moves === 'e2e4', 'настройки пришли посреди хода — ход доигран: ' + J(r));
  });
  part('18. Переключились, пока соперник думает (настоящий движок)', async ({ ok, srv, dev, login, start, st, until }) => {
    const S = srv(), p = await dev(S, {}, { bot: true }); await p.evaluate(() => { window.__said = []; const e = document.querySelector('#say'); new MutationObserver(() => __said.push(e.textContent)).observe(e, { childList: true, characterData: true, subtree: true }); });
    await login(p, A); await start(p, 'bot', 'obsidian', 'w'); await login(p, B); await start(p, 'bot', 'garda', 'w'); const two = (await st(p)).on;
    // ход человека на обеих полках, и сразу переключаемся: туда, обратно, ещё раз — соперник каждый раз начинает думать заново
    const seen = await p.evaluate(async (two) => { const nap = (ms) => new Promise((r) => setTimeout(r, ms)), think = []; __app.go('e2e4'); await nap(150); think.push(__app.game.moves.length === 1); __app.cloud.open(''); __app.go('d2d4'); await nap(200); think.push(__app.game.moves.length === 1); for (const [id, ms] of [[two, 60], ['', 250], [two, 20], ['', 120], [two, 0]]) { __app.cloud.open(id); await nap(ms); } return think; }, two);
    ok(seen.every(Boolean), 'переключались, пока соперник ещё думал'); await until(p, () => __app.game.moves.length === 2, 'ответ на второй полке'); let r = await st(p); ok(r.on === two && r.bot === 'garda' && r.moves.startsWith('e2e4 '), 'на второй — ответ в её партии: ' + r.moves);
    await p.evaluate(() => __app.cloud.open('')); await until(p, () => __app.game.moves.length === 2, 'ответ на первой полке'); r = await st(p); ok(r.on === '' && r.bot === 'obsidian' && r.moves.startsWith('d2d4 '), 'на первой — в её: ' + r.moves); await nap(1500); r = await st(p); ok(r.moves.split(' ').length === 2, 'лишних ходов нет');
    const said = await p.evaluate(() => __said); ok(!said.some((t) => /не отвечает/.test(t)), 'надписи «Соперник не отвечает» не было: ' + J(said));
  });
  part('14. Больше партий, чем помещается', async ({ ok, srv, dev, login, sync, st, rec }) => {
    const S = srv(), p = [], hex = '0123456789abcdef', rnd = (n) => Array.from({ length: n }, () => hex[Math.random() * 16 | 0]).join(''), sq = () => 'abcdefgh'[Math.random() * 8 | 0] + (1 + (Math.random() * 8 | 0));
    for (let i = 0; i < 1500; i++) p.push({ i: rnd(10), b: 17e11 + i * 9e5, e: 17e11 + i * 9e5 + 6e5, m: 'bot', f: 'moh', c: 'w', r: i % 3 ? 'w' : 'b', y: 'mate', h: Array.from({ length: 80 }, () => sq() + sq()).join(' '), a: 21, l: [5, 85, .09, 0] });
    const a = await dev(S, { past: { v: 1, o: {}, p } }), b = await dev(S); await login(a, A); await sync(a); const r = await st(a); ok(r.state === 'ok,ok', 'полторы тысячи партий поместились: ' + r.state); await login(b, A); const q = await st(b), D = S.db[A + '/chess'].data.length;
    ok(J(q.score) === J({ moh: [1000, 500, 0].map((x, i) => [1000, 0, 500][i]) }) && q.past.length === 1500, 'счёт целый: ' + J(q.score)); ok(q.past.filter((x) => x.h).length >= 100, `с ходами — последние ${q.past.filter((x) => x.h).length}, запись ${Math.round(D / 1000)} тысяч знаков`); const n = S.writes().length; await sync(a); await sync(b); ok(S.writes().length === n, 'и повторно не пишется');
  });
  part('15. В зале: партия приходит, фигуры на местах', async ({ ok, srv, dev, login, sync, start, play, st, until }) => {
    const S = srv(), a = await dev(S), b = await dev(S, { game: OLD.game, settings: OLD.settings }, { hall: true }); await until(b, () => !!__app.stage && __app.idle, 'зал'); await login(a, A); await start(a); await play(a, 'e2e4 d7d5 e4d5'); await sync(a, false); await login(b, A); ok(await until(b, () => document.querySelector('#dlgWhich').open, 'вопрос о партии'), 'на втором своя партия — спросили'); await b.click('[data-g=there]');
    const same = () => b.evaluate(() => { const w = {}; for (const r of __app.chess.board()) for (const x of r) if (x) w[x.square] = x.color + x.type; const s = __app.stage; return [...s.pieces].every(([q, x]) => w[q] === x.id) && s.pieces.size === Object.keys(w).length && s.all.size === s.pieces.size; });
    ok((await st(b)).moves === 'e2e4 d7d5 e4d5' && await same(), 'фигуры — как в партии'); await play(a, 'd8d5'); await sync(a, false); await b.evaluate(() => { __hide(true); __skip(6000); __hide(false); }); await until(b, () => __app.game.moves.length === 4, 'ход с другого устройства'); ok(await same(), 'вернулись в игру — новый ход на доске'); await nap(4000); ok(await b.evaluate(() => __app.idle && !__app.stage.raf), 'кадр дорисован'); await b.screenshot({ path: path.join(WORK, 'cloud-hall.png') });
  });
  part('20. Друг на двух экранах: партии в облаке, имени и ключа там нет', async ({ ok, srv, dev, login, sync, st, rec, start, play }) => {
    const KEY = 'a'.repeat(32), game = (k) => ({ i: 'drug0000x' + k, b: k, e: k + 1, m: 'friend', f: 'korica', c: 'w', r: 'w', y: 'mate', h: 'e2e4 e7e5', k: 2, d: 2, a: 34 }), two = { v: 1, on: 'drug0000', l: [{ id: 'drug0000', key: KEY, name: 'Аня', st: 'friends', pin: '', till: 0, tag: '', g: { no: 3, you: 'w', moves: ['e2e4'], offer: null, over: null, why: null }, out: null, saw: { no: 3, me: 'w', b: 1, t: 1, end: false, l: ['e2e4'] } }] };
    const S = srv(), a = await dev(S, { ...OLD, past: { v: 1, o: {}, p: [game(1), game(2)] }, two }), b = await dev(S); ok((await st(a)).mode === 'two', 'на доске партия с другом'); await login(a, A); await sync(a, false); const t = J(rec(S));
    ok(!/Аня|aaaaaaaa|"two"/.test(t) && rec(S).p.length === 2 && rec(S).p.every((x) => x.d === 2), 'в облако ушли две партии, без имени и ключа'); ok((rec(S).g || { moves: [] }).moves.join(' ') === 'e2e4 e7e5', 'текущая партия в облаке — с соперником, а не с другом');
    await login(b, A); await sync(b); let r = await st(b); ok(r.past.length === 2 && r.past.every((x) => x.d === 2) && r.mode === 'bot', 'на другом устройстве партии есть, друга нет'); await start(b); await play(b, MATE); await sync(b, false); await sync(a); r = await st(a);
    ok(r.mode === 'two' && r.moves === 'e2e4' && r.past.length === 3, 'счёт пришёл, партия с другом на доске не тронута'); ok(await a.evaluate(() => __app.pair.total(__app.pair.pal).replace(/\s/g, ' ')) === '2 : 0', 'счёт с другом прежний');
  });

  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await run(jobs.shift()); }));
  await br.close(); server.close(); console.log(fails ? `\nНе прошло: ${fails} из ${fails + oks}` : `\nОблако в порядке: ${oks} проверок. Снимки — .work/cloud-*.png`); process.exit(fails ? 1 : 0);
})();
