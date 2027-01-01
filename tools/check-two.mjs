// Связь двух экранов (js/two.js) на подставном сервере: node tools/check-two.mjs. TWO_MOCK=путь — взять другой подставной сервер с тем же устройством.
import { pathToFileURL } from 'node:url';
import { Two, newKey, replay, endOf } from '../js/two.js';
const { start } = await import(process.env.TWO_MOCK ? pathToFileURL(process.env.TWO_MOCK).href : './two-mock.mjs');
let bad = 0, n = 0; const ok = (x, t) => { n++; if (!x) bad++; console.log(`  ${x ? '✓' : '✗'} ${t}`); }, nap = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { for (const t = Date.now(); Date.now() - t < ms; await nap(20)) if (f()) return true; return false; };
const side = (s, f = { key: newKey() }) => { const ev = [], p = { f, ev, saved: '', shown: true }; p.t = new Two(f, { url: s.url, save: () => { p.saved = JSON.stringify(f); }, change: (e) => ev.push(e), awake: () => p.shown, net: (x) => ev.push({ net: x }) }); return p; };
const meet = async (s) => { const a = side(s), b = side(s); await a.t.invite(); await b.t.join(a.f.pin); await a.t.ask(); await a.t.confirm(true); await a.t.start('w'); await b.t.ask(); return { a, b }; };
const say = async (name, f) => { console.log(name + ':'); const s = await start(), t = []; try { await f(s, (p) => { t.push(p); return p; }); } catch (e) { ok(false, 'упало: ' + e.stack); } for (const p of t) p.t.watch(false); await s.close(); };

await say('знакомство', async (s, mine) => {
  const keys = new Set(Array.from({ length: 200 }, newKey)); ok(keys.size === 200 && [...keys].every((k) => /^[a-z0-9]{32}$/.test(k)), 'ключи разные, по 32 знака');
  const a = mine(side(s)), b = mine(side(s)); ok((await a.t.invite()).ok && /^\d{6}$/.test(a.f.pin) && a.f.st === 'open' && a.f.till > Date.now() + 590e3, `цифры ${a.f.pin.replace(/\d/g, '*')}, на 10 минут`);
  ok((await b.t.join(a.f.pin === '000000' ? '000001' : '000000')).error === 'pin' && b.f.st === 'none', 'неверные цифры — ошибка'); a.t.watch(true); await b.t.join(a.f.pin); ok(b.f.st === 'wait' && await until(() => a.f.st === 'asked'), 'верные: один ждёт, у другого спрашивают, кто это');
  b.t.watch(true); await a.t.confirm(true); await a.t.start('w'); ok(await until(() => b.t.g) && a.t.g.you === 'w' && b.t.g.you === 'b' && a.t.mine && !b.t.mine, 'подтвердили — партия у обоих, позвавший белыми');
  const c = mine(side(s)), d = mine(side(s)); await c.t.invite(); await d.t.join(c.f.pin); await c.t.confirm(false); ok(c.f.st === 'none' && (await d.t.ask()) && d.f.st === 'none' && d.ev.some((e) => e.st === 'wait'), '«Не знаю, кто это» — у обоих пусто');
  await c.t.invite(); s.skip(601e3); await c.t.ask(); ok(c.f.st === 'none' && c.ev.some((e) => e.st === 'open'), 'цифры устарели через 10 минут');
  for (let i = 0; i < 5; i++) await d.t.join('000000'); const k = s.log.length, r = await d.t.join('000000'), h = await d.t.join('000000'); ok(r.error === 'tries' && h.error === 'hold' && s.log.length === k + 1 && d.t.hold > 1000 && JSON.parse(d.saved).hold > Date.now(), 'много неверных — ждём, сколько просили, и больше не спрашиваем');
});
await say('партия до мата', async (s, mine) => {
  const { a, b } = await meet(s); mine(a); mine(b); a.t.watch(true); b.t.watch(true); const M = 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7'.split(' '); a.ev.length = b.ev.length = 0;
  for (const [i, u] of M.entries()) { const [x, y] = i % 2 ? [b, a] : [a, b]; if (!x.t.move(u)) ok(false, 'ход не принят ' + u); if (!await until(() => y.t.moves.length === i + 1)) ok(false, 'ход не дошёл ' + u); await until(() => !x.f.out); }
  ok(a.t.g.over === 'w' && b.t.g.over === 'w' && b.t.g.why === 'mate', 'мат виден обоим'); ok(b.ev.filter((e) => e.add).map((e) => e.add.join()).join(' ') === 'e2e4 d1h5 f1c4 h5f7' && a.ev.filter((e) => e.sent).length === 4, 'каждый ход друга пришёл один раз'); ok(!b.t.move('a7a6'), 'после мата хода нет');
  a.t.watch(false); b.t.watch(false); ok(!a.t.mayStart && b.t.mayStart, 'новую начинает тот, кому поставили мат: он его точно видел'); const [r] = await Promise.all([a.t.start('b'), b.t.start('w')]); await a.t.ask(); await b.t.ask(); ok(r.error === 'turn' && a.t.g.no === 2 && b.t.g.no === 2 && a.t.g.you !== b.t.g.you && !a.t.moves.length, '«Сыграть ещё» нажали оба разом — партия одна');
});
await say('связь пропадает', async (s, mine) => {
  const { a, b } = await meet(s); mine(a); mine(b); s.fail = 'net'; a.t.watch(true); ok(a.t.move('e2e4') && a.t.late && a.t.moves.join() === 'e2e4' && JSON.parse(a.saved).out.move === 'e2e4', 'без интернета ход записан и виден'); ok(await until(() => a.ev.some((e) => e.net === false)), 'сказано, что связи нет');
  const again = mine(side(s, JSON.parse(a.saved))); a.t.watch(false); s.fail = null; again.t.watch(true); ok(await until(() => !again.f.out) && again.ev.some((e) => e.sent), 'закрыли и открыли приложение — ход ушёл сам'); await b.t.ask(); ok(b.t.moves.join() === 'e2e4', 'у друга он один');
  s.fail = 'lost'; b.t.watch(true); b.t.move('e7e5'); await nap(300); s.fail = null; ok(await until(() => !b.f.out) && b.t.moves.join() === 'e2e4,e7e5' && !b.ev.some((e) => e.lost), 'ответ потерялся — ход не удвоился'); b.t.watch(false);
  s.fail = 'busy'; const r = await again.t.offer('draw'); ok(r.error === 'busy' && !again.t.g.offer, 'сервер занят — действие честно не сделано'); s.fail = null; await again.t.ask();
  s.fail = 'lost'; setTimeout(() => { s.fail = null; }, 300); await again.t.offer('draw'); ok(again.t.g.offer && again.t.g.offer.what === 'draw', 'ответ на предложение потерялся — повтор показал, что оно сделано');
  s.open = false; const k = s.log.length; again.t.watch(false); again.t.watch(true); await nap(200); again.t.poke(); await nap(200); ok(s.log.length === k + 1 && again.t.hold > 3500e3, 'сервер выключен — один вопрос, и молчим, сколько просили');
});
await say('сервер просит подождать, а ход уже сделан', async (s, mine) => {
  for (const [name, off, on, skip] of [['закрыт', () => { s.open = false; }, () => { s.open = true; }], ['слишком часто', () => { s.fail = 'often'; }, () => { s.fail = null; }, !!process.env.TWO_MOCK]]) {
    if (skip) continue; const { a, b } = await meet(s); mine(a); mine(b); a.t.watch(true); off(); a.ev.length = 0; a.t.move('e2e4'); ok(await until(() => a.t.hold > 1000) && a.t.late && a.t.moves.join() === 'e2e4' && !a.ev.some((e) => e.lost || e.back) && JSON.parse(a.saved).out.move === 'e2e4', `${name}: ход на доске и записан`);
    const k = s.log.length; a.t.poke(); await nap(200); ok(s.log.length === k, `${name}: пока просят ждать, не спрашиваем`); on(); a.f.hold = 0; a.t.poke(); ok(await until(() => !a.f.out) && (await b.t.ask()) && b.t.moves.join() === 'e2e4', `${name}: время вышло — ход ушёл сам, один раз`);
  }
  { const { a, b } = await meet(s); mine(a); mine(b); a.f.hold = Date.now() + 9e9; ok(a.t.hold === 0, 'часы переводили: сервер не мог просить ждать сто дней');
    const c = b.t.o.change; let n = 0; b.t.o.change = (ev) => { if (!n++) throw new Error('проверка: экран споткнулся'); c(ev); }; const quiet = () => {}; process.on('unhandledRejection', quiet); b.t.watch(true); a.f.hold = 0; a.t.move('e2e4'); ok(await until(() => n > 0), 'экран споткнулся на новости'); await until(() => !a.f.out); await a.t.offer('draw'); ok(await until(() => b.t.g.offer, 12000), 'и всё равно спрашивает дальше'); /* на своём ходу — раз в 10 с */ process.off('unhandledRejection', quiet); b.t.watch(false); }
  const { a, b } = await meet(s); mine(a); mine(b); a.f.out = { game: 1, n: 0, move: 'e2e9', end: null }; await a.t.flush(); ok(!a.f.out && a.ev.at(-1).lost, 'ход, которого не бывает, сервер отверг — не держим');
});
await say('вернуть ход, ничья, сдача, отказ', async (s, mine) => {
  const { a, b } = await meet(s); mine(a); mine(b); const go = async (x, y, u) => { x.t.move(u); await until(() => !x.f.out); await y.t.ask(); };
  await go(a, b, 'e2e4'); await go(b, a, 'e7e5'); await a.t.offer('undo'); await b.t.ask(); ok(b.ev.at(-1).offer.what === 'undo' && b.ev.at(-1).offer.from === 'w', 'просьба вернуть ход дошла'); await b.t.answer(true); await a.t.ask(); ok(!a.t.moves.length && a.ev.at(-1).back === 2 && b.ev.at(-1).back === 2, 'вернули оба хода');
  await go(a, b, 'd2d4'); await a.t.offer('undo'); await b.t.ask(); await b.t.answer(false); await a.t.ask(); ok(a.t.moves.length === 1 && a.ev.at(-1).offer === 'gone', 'отказ: ход на месте, просьба снята');
  await b.t.offer('draw'); await a.t.ask(); await a.t.answer(true); await b.t.ask(); ok(a.t.g.over === 'd' && b.ev.at(-1).over === 'd' && b.t.g.why === 'agree', 'ничья по согласию'); await b.t.start('w'); await a.t.ask(); await a.t.resign(); await b.t.ask(); ok(b.t.g.no === 2 && b.ev.at(-1).over === b.t.g.you, 'сдача: победил другой');
  await a.t.leave(); await b.t.ask(); ok(a.f.st === 'none' && b.f.st === 'none' && !b.t.g, '«Убрать друга» — у обоих');
});
await say('итог не теряется', async (s, mine) => {
  // каждый способ закончить партию: один закончил, ответ не дошёл, приложение закрыли; второй увидел итог и начал новую
  const mate = 'f2f3 e7e5 g2g4 d8h4'.split(' '), stale = 'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6'.split(' ');
  const play = async (a, b, M) => { for (const [i, u] of M.entries()) { const [x, y] = i % 2 ? [b, a] : [a, b]; x.t.move(u); await until(() => !x.f.out); await y.t.ask(); } };
  for (const [name, M, last, act, over, why] of [['мат', mate.slice(0, 3), 'b', (x) => x.t.move(mate[3]), 'b', 'mate'], ['пат', stale.slice(0, -1), 'a', (x) => x.t.move(stale.at(-1)), 'd', 'draw'], ['сдача', mate.slice(0, 2), 'a', (x) => x.t.resign(), 'b', 'resign'], ['ничья по согласию', mate.slice(0, 2), 'b', (x) => x.t.answer(true), 'd', 'agree']]) {
    const { a, b } = await meet(s); mine(a); mine(b); await play(a, b, M); const x = last === 'a' ? a : b, y = x === a ? b : a; if (why === 'agree') { await y.t.offer('draw'); await x.t.ask(); }
    s.fail = 'lost'; act(x); await until(() => x.saved && JSON.parse(x.saved).did, 3000); await nap(60); const z = mine(side(s, JSON.parse(x.saved))); await nap(5000); s.fail = null; x.t.send = async () => ({ ok: 0, error: 'net' }); x.t.watch(false);
    await y.t.ask(); const saw = y.t.g.over === over && y.t.g.why === why && y.t.mayStart; await y.t.start('w'); await z.t.ask(); const e = z.ev.find((q) => q.past), P = e && e.past;
    ok(saw && z.t.g.no === 2 && P && P.no === 1 && P.over === over && P.why === why && P.moves.length === M.length + (why === 'mate' || why === 'draw' ? 1 : 0) && !z.ev.some((q) => q.lost) && !z.f.did && !z.f.out, `${name}: итог знают оба, хотя ответ не дошёл и партия уже новая`);
  }
  const { a, b } = await meet(s); mine(a); mine(b); await play(a, b, mate.slice(0, 2)); s.fail = 'net'; await a.t.resign(); s.fail = null; await a.t.ask(); ok(!a.f.did && !a.t.g.over && a.t.mine, 'сдача не дошла совсем — партия идёт дальше, лишнего итога нет');
  await a.t.resign(); await b.t.ask(); ok(!a.t.mayStart && b.t.mayStart && (await a.t.start('w')).error === 'turn', 'сдался — новую начинает победитель');
});
await say('невозможный ход', async (s, mine) => {
  const { a, b } = await meet(s); mine(a); mine(b); const raw = (k, o) => fetch(s.url, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'http://localhost' }, body: JSON.stringify({ key: k, ...o }) }).then((r) => r.json());
  for (const [o, t] of [[{ move: 'e2e5' }, 'невозможный ход снят'], [{ move: 'e2e4', end: 'mate' }, 'мата нет, а сказано «мат» — снят']]) { await raw(a.f.key, { do: 'move', game: 1, n: 0, ...o }); b.ev.length = 0; await b.t.ask(); await until(() => !b.t.no); ok(b.ev[0].odd && !b.ev[0].add && !b.t.moves.length && !b.t.g.over && (await raw(a.f.key, { do: 'state' })).game.n === 0, t); }
  s.fail = null; await raw(a.f.key, { do: 'move', game: 1, n: 0, move: 'e2e5' }); const was = b.t.send; let once = true; b.t.send = function (o) { if (o.do === 'refuse' && once) { once = false; s.fail = 'net'; return was.call(this, o).then((r) => { s.fail = null; return r; }); } return was.call(this, o); }; await b.t.ask(); await until(() => !b.t.no); await b.t.ask(); await until(() => !b.t.no); await a.t.ask(); ok(!a.t.moves.length && !b.t.moves.length, 'отказ не дошёл с первого раза — дошёл со второго');
});
await say('как часто спрашиваем', async (s, mine) => {
  const { a, b } = await meet(s); mine(a); mine(b); ok(a.t.pause === 10000 && b.t.pause === 2000, 'мой ход — раз в 10 с, жду друга — раз в 2'); b.t.calm -= 121e3; ok(b.t.pause === 10000, 'друг молчит две минуты — раз в 10');
  b.shown = false; let k = s.log.length; b.t.watch(true); await nap(150); ok(s.log.length === k, 'приложение свёрнуто — ни одного вопроса'); b.shown = true; b.t.poke(); await nap(150); ok(s.log.length === k + 1, 'вернулись — один сразу'); b.t.watch(false); k = s.log.length; await nap(2300); ok(s.log.length === k, 'ушли с партии — тишина'); ok(side(s).t.pause === 0, 'друга нет — спрашивать не о чем');
});
ok(endOf(replay('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7'.split(' '))) === 'mate' && endOf(replay('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'.split(' '))) === 'draw' && !replay(['e2e5']), 'конец партии считается по правилам');
console.log(bad ? `\nНе прошло: ${bad} из ${n}` : `\nСвязь в порядке: ${n}`); process.exit(bad ? 1 : 0);
