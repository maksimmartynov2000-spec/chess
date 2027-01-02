// Что говорят соперники и когда: слова (js/people.js) и правила (js/talk.js).
// Запуск: node tools/check-talk.mjs — около 20 секунд. node tools/check-talk.mjs games [минут] — сыграть партии, посчитать реплики и каждую перепроверить глубоким расчётом; журнал — .work/talk.jsonl
import { Chess } from '../lib/chess.js';
import { BOTS, Engine, botMove, botById } from '../js/bots.js';
import { PEOPLE } from '../js/people.js';
import { chance } from '../js/judge.js';
import { Talk, hello, tale, last, lost, plain, good, men, GAP, SINCE, TALE, WEEK } from '../js/talk.js';
import { make } from './check-bots.mjs';
import fs from 'node:fs';
let fails = 0; const ok = (c, t) => { console.log((c ? '✓ ' : '✗ ') + t); if (!c) fails++; };
const play = (l, fen) => { const c = new Chess(fen); for (const u of l.split(' ')) if (u) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return c; }, hist = (l, fen) => play(l, fen).history({ verbose: true });

// ---------- партии ----------
if (process.argv[2] === 'games') {
  const T = Date.now(), sec = (+process.argv[3] || 2) * 60, e = new Engine(make), d = new Engine(make), OUT = new URL('../.work/talk.jsonl', import.meta.url), all = [], bad = []; fs.mkdirSync(new URL('../.work/', import.meta.url), { recursive: true }); await e.start(); await d.start();
  const deep = async (fen, only) => (await d.think(fen, { depth: 18, ms: 4000, pv: only ? 3 : 1 })).lines;
  for (let g = 0; Date.now() - T < sec * 1000; g++) {
    const foe = BOTS[g % 11], me = BOTS[(g * 7 + 3) % 11], side = g & 1 ? 'w' : 'b', c = new Chess(), t = new Talk(), log = [];
    while (!c.isGameOver() && c.history().length < 240) {
      const his = c.turn() === side, r = await botMove(e, his ? foe : me, c, foe.rate); // человек — другой соперник той же силы
      if (!his) { c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] }); continue; }
      const h = c.history({ verbose: true }), n = h.length; if (n) { const [k, big] = await t.heard(foe, h, e), s = t.say(foe, n, k, big); if (s) log.push({ n, k, s, fen: h[n - 1].before, u: h[n - 1].from + h[n - 1].to }); }
      c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] }); if (c.isGameOver()) break;
      const H = c.history({ verbose: true }), [k] = await t.moved(foe, H, r.gift, e), s = t.say(foe, H.length, k); if (s) log.push({ n: H.length, k, s, fen: H[H.length - 1].before, u: r.uci });
    }
    for (const x of log) { // глубже: правда ли фигура потеряна, подарок — подарок, а похвала — за единственный ход
      if (x.k === 'good') { const l = await deep(x.fen, true), i = l.findIndex((y) => y.uci.slice(0, 4) === x.u.slice(0, 4)); x.deep = [i, Math.round(chance(l[0].cp)), l[1] ? Math.round(chance(l[1].cp)) : 0]; if (i !== 0 && !(i > 0 && chance(l[0].cp) - chance(l[i].cp) < 5)) bad.push(x); else if (i === 0 && l[1] && chance(l[0].cp) - chance(l[1].cp) < 7) bad.push(x); }
      if (x.k === 'oops' || x.k === 'gift') { const h = c.history({ verbose: true }).slice(0, x.n), was = await deep(h[x.n - 2].before), now = await deep(h[x.n - 1].after); x.deep = [Math.round(chance(was[0].cp)), Math.round(chance(now[0].cp))]; x.men = [men(h[x.n - 2].before, side), men(h[x.n - 1].after, side)]; // шансы того, кто отдал (oops — он, gift — вы): до своего хода и сейчас. Упали раньше, на прошлом ходу, — тогда сейчас ему уже плохо, это не спорно
        if (x.deep[0] - x.deep[1] < 5 && x.deep[1] > 25) bad.push(x); }
    }
    const row = { foe: foe.id, n: c.history().length, log }; all.push(row); fs.appendFileSync(OUT, JSON.stringify({ ...row, pgn: c.history().join(' ') }) + '\n');
  }
  const sum = (f) => all.reduce((a, x) => a + f(x), 0), per = {}; for (const x of all) for (const y of x.log) per[y.k] = (per[y.k] || 0) + 1;
  const num = all.map((x) => x.log.length + 2).sort((a, b) => a - b); console.log(`партий ${all.length}, реплик на партию вместе с началом и концом ${(sum((x) => x.log.length) / all.length + 2).toFixed(1)}, от ${num[0]} до ${num.at(-1)}, ходов в среднем ${Math.round(sum((x) => x.n) / all.length / 2)}`, per);
  for (const b of BOTS) { const l = all.filter((x) => x.foe === b.id); if (l.length) console.log(`  ${b.name}: партий ${l.length}, реплик ${(l.reduce((a, x) => a + x.log.length, 0) / l.length + 2).toFixed(1)}`); }
  const close = all.flatMap((x) => x.log.slice(1).map((y, i) => y.n - x.log[i].n)).sort((a, b) => a - b); console.log('самая короткая пауза между репликами, полуходов:', close[0]);
  console.log(`спорных после глубокого расчёта: ${bad.length}`); for (const x of bad) console.log(' ', JSON.stringify(x)); e.stop(); d.stop(); process.exit(0);
}

// ---------- слова ----------
{
  const all = Object.values(PEOPLE).flatMap((p) => Object.entries(p).filter(([, v]) => Array.isArray(v)).flatMap(([k, v]) => v.map((t) => [k, t]))), keys = { first: 1, start: 3, lost: 2, won: 2, back: 1, oops: 3, gift: 2, good: 3, undo: 2, long: 1, no: 2, draw: 2, win: 3, end: 3, resign: 2, swift: 1, stung: 1, tales: 6 };
  ok(Object.keys(PEOPLE).join() === BOTS.map((b) => b.id).join() && all.length === 446 && new Set(all.map((x) => x[1])).size === 446, `одиннадцать человек, строк ${all.length}, ни одной одинаковой`);
  ok(BOTS.every((b) => b.name && b.above && b.town && b.place.startsWith(b.town) && b.about && Object.keys(keys).every((k) => b.say[k].length === keys[k])), 'у каждого имя, город, занятие и слова на все случаи');
  ok(all.every(([k, t]) => t.length <= (k === 'tales' ? 125 : 72) && /[.!?…]$/.test(t) && !/[«»]/.test(t)), 'реплики не длиннее 72 знаков, рассказы — 125');
  ok(BOTS.filter((b) => b.say.sac).map((b) => b.id).join() === 'bubenec' && BOTS.filter((b) => b.say.late).map((b) => b.id).join() === 'svitok,ineya', 'нарочно отдаёт только Горан, об эндшпиле говорят Давид и Ингрид');
  const OLD = /Фитил|Кориц[аеуы]|Скрип[аоу]?\b|Дед[а-я]* Мох|Сорок[аиуео]й?\b|Свит(ок|к)|Гард[аойуы]|Бубен(ец|ц)|Алембик|Ине[яйию]|Обсидиан|обитател|повариха|привратник|оруженосец|летописец|алхимик|стражи\b|хранитель зала/; // прежние имена и слова замка
  const left = ['index.html', 'README.md', 'docs/kino.md', ...fs.readdirSync(new URL('../js/', import.meta.url)).map((f) => 'js/' + f)].filter((f) => OLD.test(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\/\/ Скрежет[^\n]*/g, ''))); ok(!left.length, 'прежних имён и слов замка нигде не осталось: ' + left.join(', '));
}
// ---------- начало, конец, рассказы ----------
{
  const now = 1e12, rec = (i, o = {}) => ({ i: 'partiya' + (1000 + i), e: now - 1e6 + i, m: 'bot', f: 'korica', c: 'w', r: 'w', y: 'mate', k: 60, a: SINCE, ...o }), P = (...p) => ({ o: {}, p }), h = (p, r = 0.9) => hello(p, 'korica', now, () => r);
  ok(h(P()) === 'first' && h(P(rec(1, { f: 'moh' }))) === 'first' && h(P(rec(1, { a: 35 }))) === 'first' && h(P(rec(1, { m: 'friend' }))) === 'first', 'первая встреча: с этим человеком ещё не играли (партии с прежними обитателями — не с ним)');
  ok(h(P(rec(1))) === 'lost' && h(P(rec(1, { r: 'b' }))) === 'won' && h(P(rec(1, { c: 'b' }))) === 'won' && h(P(rec(1, { r: '' }))) === 'start' && h(P(rec(1)), .1) === 'start', 'помнит, кто выиграл; через раз — обычное начало; ничья — тоже');
  ok(h(P(rec(1), rec(2, { r: 'b' }))) === 'won' && h(P(rec(1, { r: 'b', y: 'resign', k: 4 }))) === 'start', 'считается последняя партия; сдались на втором ходу — не победа'); ok(h(P(rec(1, { e: now - WEEK }))) === 'back' && h(P(rec(1, { e: now - WEEK + 5 }))) === 'lost', 'не играли неделю — «давно не виделись»');
  const p = P(rec(1), rec(2, { k: TALE - 1 }), rec(3, { a: 35 }), rec(4), rec(5, { f: 'moh' }), rec(6), rec(7)), t = (i) => tale(p, 'korica', 'partiya' + (1000 + i)); ok(t(1) === -1 && t(2) < 0 && t(4) === 0 && t(6) === 1 && t(7) === 2, 'рассказы: первая партия — без, потом по порядку; короткая партия не считается');
  const w = (win, key) => last({ win, key }, 'w', false), q = (win, key) => last({ win, key }, 'w', true); ok(w(null) === 'draw' && w('w', 'mate') === 'end' && w('b', 'mate') === 'win' && w('b', 'resign') === 'resign' && q('b', 'mate') === 'swift' && q('w', 'mate') === 'stung', 'последняя фраза — по итогу');
}
// ---------- когда говорить ----------
{
  const e = new Engine(make); await e.start(); const L = (l) => lost(e, hist(l)), no = async (l, t) => ok(!await L(l), t), is = async (l, v, t) => { const r = await L(l); ok(r === v, `${t} (${r})`); }; // примеры — из сыгранных ботами партий
  await is('g1h3 d7d5 a2a3 d8d7 c2c3 d7a4 d1a4', 9, 'отдал ферзя ни за что'); await is('d2d4 g8f6 e2e3 c7c5 g1f3 h7h5 f1c4 d7d5 h2h4 d5c4', 2, 'зевнул слона под пешку, пешку потом вернёт'); await is('e2e4 b8c6 b1c3 g8f6 g1h3 d7d5 e4d5 c6b4 a2a3 b4d5 c3d5 f6d5 d2d3 e7e6 c1g5 d8f6 g5f6', 9, 'ферзь ушёл под слона');
  await no('e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6', 'слон взял коня, его возьмут — размен, молчит'); await no('e2e4 e7e5 f1c4 g8f6 c4f7', 'взяли пешку — молчит'); await no('e2e4 d7d5 e4d5 d8d5 b1c3 d5e5 f1e2 c8g4 d2d4 g4e2 g1e2', 'размен слонов — молчит');
  await no('d2d4 g8f6 c2c4 b8c6 g2g3 d7d5 f1g2 f6e4 c4d5 d8d5 d1d2 e4d2', 'взял ферзя, но тут же отдаёт своего — размен ферзей, молчит'); await no('e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f7 e8f7', 'конь за две пешки и раскрытого короля — жертва, молчит'); await no('e2e4 e7e5 g1f3 b8c6', 'никто никого не взял');
  const pl = (l) => plain(hist(l)); ok(pl('e2e4 e7e5') && pl('e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6') && pl('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1g1 g8f6 d2d3 d7d6 c1g5 c5f2 f1f2'), 'не хвалит за начало и за взятие в ответ'); ok(pl('e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 b7b5 a4b3'), 'не хвалит за то, что увели фигуру из-под боя'); ok(!pl('e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 h7h6 g5f7'), 'жертва на f7 — не простой ход');
  const G = (l) => good(e, hist(l)), A = 'b1c3 b8c6 e2e4 e7e5 g1f3 g8f6 f1b5 f8b4 c3d5 b4c5 d5f6 d8f6 b5e2 f6e6 a2a4 e6h6 ', B = 'd2d4 b8c6 b1a3 e7e5 d4e5 c6e5 g1f3 e5f3 g2f3 c7c6 d1d4 g8e7 c2c3 e7f5 d4e5 f5e7 ', C = 'd2d4 d7d5 c2c4 e7e5 d4e5 d5d4 g2g3 b8d7 d1d4 f8c5 d4c3 d8e7 c1d2 d7e5 f1g2 a8b8 c3c1 '; // единственный ход найден глубоким расчётом: d4, Kc4, Kd3+
  ok(await G(A + 'd2d4') && await G(B + 'a3c4') && await G(C + 'e5d3'), 'хвалит за единственный сильный ход'); ok(!await G(A + 'e1g1') && !await G(B + 'c1f4') && !await G(C + 'c8f5'), 'за другой ход в той же позиции — нет'); ok(!await G('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3'), 'обычный ход — молчит');
  const t = new Talk(), b = botById('fitil'); t.clear(); let n = 0; for (let i = 1; i <= 200; i++) if (t.say(b, i, i % 2 ? 'oops' : 'good')) n++; ok(n >= 3 && n <= 6, `за сто ходов одних событий — ${n} реплик, не больше, и без повторов`); t.clear(); ok(!t.say(b, 2 * GAP - 1, 'oops') && t.say(b, 2 * GAP, 'oops') && !t.say(b, 2 * GAP + 3, 'oops', true) && t.say(b, 2 * GAP + 4, 'oops', true), 'пауза — пять его ходов, потерянный ферзь — раньше');
  e.stop();
}
console.log(fails ? `\nНе сошлось: ${fails}` : '\nВсё сошлось'); process.exit(fails ? 1 : 0);
