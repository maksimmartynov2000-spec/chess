// Как соперники думают: что замечают, что просматривают и похоже ли это на людей. Силу меряет tools/check-bots.mjs.
// Запуск: node tools/check-mind.mjs — около 40 секунд
import { Chess } from '../lib/chess.js';
import { BOTS, Engine, botMove, skillOf, heroFor, okRate, LOW, HIGH, STEP } from '../js/bots.js';
import { Desk, read, decide, notice, fromBook } from '../js/mind.js';
import { rating, rated, CALIB, FIRST } from '../js/progress.js';
import { ICON, CREST } from '../js/icons.js';
import { make } from './check-bots.mjs';
let fails = 0; const ok = (c, t) => { console.log((c ? '✓ ' : '✗ ') + t); if (!c) fails++; };
const dice = (n) => () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }, uci = (m) => m.from + m.to + (m.promotion || '');

// 1. Доска без правил ходит так же, как chess.js: случайные партии с рокировками, взятиями на проходе и превращениями
{
  const rnd = dice(7), same = (d, c) => c.board().flat().every((p, i) => { const q = d.b[(7 - (i >> 3)) * 8 + (i & 7)]; return p ? !!q && q.c === p.color && q.t === p.type : !q; }); let bad = 0, n = 0; const kinds = {};
  for (let g = 0; g < 40; g++) { const c = new Chess(), d = new Desk(c.fen()); let k = 0; while (!c.isGameOver() && k++ < 200) { const l = c.moves({ verbose: true }), rare = l.filter((m) => /[eqkp]/.test(m.flags)), m = rare.length && rnd() < .7 ? rare[rnd() * rare.length | 0] : l[rnd() * l.length | 0]; c.move(m); d.move(uci(m)); for (const f of m.flags) kinds[f] = (kinds[f] || 0) + 1; n++; if (!same(d, c)) { bad++; break; } } }
  ok(!bad && kinds.e > 5 && kinds.k > 5 && kinds.q > 5 && kinds.p > 20, `расстановка верна после ${n} ходов: рокировок ${kinds.k + kinds.q}, на проходе ${kinds.e}, превращений ${kinds.p}`);
}
// 2. Герои
{
  ok(BOTS.length === 11 && BOTS.every((b, i) => b.rate === 400 + i * 200), 'одиннадцать соперников, от 400 до 2400 через 200'); ok(['fitil', 'moh', 'garda', 'obsidian'].every((id) => BOTS.some((b) => b.id === id)), 'прежние четверо на месте: их счёт не потеряется');
  const keys = { start: 4, again: 3, take: 4, lose: 4, check: 4, fork: 2, sac: 2, long: 2, win: 3, swift: 2, end: 3, stung: 2, draw: 3 }, words = BOTS.flatMap((b) => Object.values(b.say).flat());
  ok(BOTS.every((b) => /^[a-z]{2,20}$/.test(b.id) && b.name && b.title && b.about.length < 90 && Object.keys(keys).every((k) => b.say[k].length >= keys[k])) && new Set(BOTS.map((b) => b.about)).size === 11, 'у каждого имя, занятие, повадки и реплики на все случаи');
  ok(new Set(words).size === words.length && words.every((t) => t.length <= 48 && /[.!?…]$/.test(t)), `реплик ${words.length}, ни одной одинаковой, все короткие: ${words.filter((t) => t.length > 48).join(' | ')}`);
  ok(BOTS.every((b) => CREST[b.id] && !ICON[b.id]) && Object.keys(CREST).length === 11, 'у каждого свой герб'); let wrong = [];
  for (const b of BOTS) for (const side of ['w', 'b']) for (const l of b.book[side]) { const c = new Chess(); try { for (const u of l.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); } catch (e) { wrong.push(b.id + ' ' + l); } if (l.split(' ').length < 2) wrong.push(b.id + ' коротко'); }
  ok(!wrong.length, `дебюты без ошибок: ${BOTS.reduce((s, b) => s + b.book.w.length + b.book.b.length, 0)} линий ${wrong.join()}`);
  let up = true; for (const b of BOTS) for (let r = LOW + STEP; r <= HIGH; r += STEP) if (skillOf(b, r) <= skillOf(b, r - STEP)) up = false; ok(up && BOTS.every((b) => skillOf(b, b.rate) === b.skill), 'ползунок: сильнее — всегда сильнее'); ok(heroFor(400).id === 'fitil' && heroFor(950).id === 'moh' && heroFor(2400).id === 'obsidian' && okRate(40) === 400 && okRate(9999) === 2400 && okRate(NaN) === 0, 'ползунок находит ближайшего соперника');
  const w = BOTS[5].book.w, strong = new Set(), weak = new Set(); for (let i = 0; i < 200; i++) { const m = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6'.split(' '); strong.add(fromBook(w, m, 2000)); weak.add(fromBook(w, m, 800)); } ok(strong.has('e1g1') && weak.size === 1 && weak.has(null), 'сильный помнит начало дальше, слабый быстро забывает');
}
// 3. Рейтинг человека
{
  const rec = (i, q, r, o = {}) => ({ i: 'game' + String(1000 + i), e: i, m: 'bot', f: 'moh', c: 'w', r, y: 'mate', q, k: 60, ...o }), R = (p) => rating({ p });
  ok(R([]).r === FIRST && !R([]).n && !R([]).sure, 'пока партий нет, рейтинга нет'); ok(!rated(rec(1, 800, 'w', { u: 1 })) && !rated(rec(1, 0, 'w')) && !rated(rec(1, undefined, 'w')) && !rated({ ...rec(1, 800, 'w'), m: 'friend' }) && !rated(rec(1, 800, 'b', { y: 'resign', k: 9 })) && rated(rec(1, 800, 'b', { y: 'resign', k: 10 })), 'не идут: с отменой, вдвоём, сдача в первые ходы, партии прежних версий');
  const rnd = dice(3), real = (S, n = 60) => { const p = []; for (let i = 0; i < n; i++) { const q = okRate(R(p).r); p.push(rec(i, q, rnd() < 1 / (1 + 10 ** ((q - S) / 400)) ? 'w' : 'b')); } return R(p); };
  for (const S of [450, 900, 1500, 2200]) { const l = Array.from({ length: 30 }, () => real(S).r), m = l.reduce((a, b) => a + b) / 30, five = Array.from({ length: 30 }, () => real(S, CALIB).r).reduce((a, b) => a + b) / 30; ok(Math.abs(m - S) < 70, `игрок силы ${S}: после 5 партий в среднем ${Math.round(five)}, после 60 — ${Math.round(m)}`); }
  const p = [rec(1, 800, 'w'), rec(2, 900, ''), rec(3, 900, 'b')]; ok(JSON.stringify(R(p)) === JSON.stringify(R(JSON.parse(JSON.stringify(p)))) && Object.keys(R(p).by).length === 3 && R(p).by.game1001[1] > FIRST, 'рейтинг зависит только от списка партий');
}
// 4. Что они видят: одна и та же позиция глазами слабого и сильного
{
  const e = new Engine(make), share = async (fen, bot, rate, hit, n = 250) => { const c = new Chess(fen), s = skillOf(bot, rate), r = await e.think(fen, { depth: 6, pv: 40 }), rnd = dice(11); let k = 0; for (let i = 0; i < n; i++) { const u = decide(bot, s, fen, r.lines, undefined, rnd).uci; if (hit(u, c)) k++; else if (process.env.SHOW) console.log(rate, u, JSON.stringify(r.lines.find((l) => l.uci === u))); } return Math.round(k / n * 100); }, by = (id) => BOTS.find((b) => b.id === id), plain = { ...by('obsidian'), love: {}, blind: {} };
  const grow = async (t, fen, hit, lo, hi) => { const v = []; for (const r of [400, 1000, 1600, 2200]) v.push(await share(fen, plain, r, hit)); ok(v[0] >= lo[0] && v[0] <= lo[1] && v[3] >= hi && v[0] <= v[1] + 6 && v[1] <= v[2] + 6, `${t}: 400 — ${v[0]} %, 1000 — ${v[1]} %, 1600 — ${v[2]} %, 2200 — ${v[3]} %`); };
  await grow('взять ферзя, стоящего без защиты', 'rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3', (u) => u === 'f3g5', [45, 90], 99);
  await grow('мат в один ход', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', (u) => u === 'h5f7', [15, 75], 98);
  await grow('вилка конём', 'r3k3/pp3ppp/8/3N4/8/8/PP3PPP/4K3 w - - 0 1', (u) => u === 'd5c7', [3, 45], 90);
  await grow('спасти слона, на которого напали', 'rnbqkbnr/2p2ppp/p2p4/1p2p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5', (u) => u.startsWith('a4'), [40, 97], 97);
  const s = notice(800, 800); ok(s === .5 && notice(1150, 800) > .9, 'равной силы замечает через раз, на 350 сильнее — почти всегда');
  { // по кругу не ходит: лучший ход ведёт в позицию, которая уже была дважды
    const fen = '6k1/5pp1/7p/8/8/8/4RPPP/6K1 w - - 0 30', r = await e.think(fen, { depth: 6, pv: 40 }), count = (again) => { const rnd = dice(3), t = {}; for (let i = 0; i < 300; i++) { const u = decide(plain, 1500, fen, r.lines, again, rnd).uci; t[u] = (t[u] || 0) + 1; } return t; }, free = count(() => 0), top = Object.entries(free).sort((a, b) => b[1] - a[1])[0][0], held = count((u) => (u === top ? 2 : 0));
    ok((held[top] || 0) < free[top] / 3, `повторять позицию не хочет: ${top} — ${free[top]} раз из 300, а если уже было дважды — ${held[top] || 0}`);
  }
  // Партия должна заканчиваться: даже слабый ставит мат ферзём и ладьёй одинокому королю, пусть и долго
  const finish = async (id, fen, limit) => { const e = new Engine(make); let good = 0, len = 0, how = {}; const N = 5; for (let g = 0; g < N; g++) { const c = new Chess(fen), rnd = dice(31 + g * 7), b = by(id); let k = 0; while (!c.isGameOver() && k < limit * 2) { const u = c.turn() === 'w' ? (await botMove(e, b, c, b.rate, rnd)).uci : (await e.think(c.fen(), { depth: 6 })).best; c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); k++; } const r = c.isCheckmate() ? 'мат' : c.isStalemate() ? 'пат' : c.isGameOver() ? 'ничья' : 'не успел'; how[r] = (how[r] || 0) + 1; if (r === 'мат') { good++; len += k / 2; } } e.stop(); return [good / N, good ? Math.round(len / good) : 0, JSON.stringify(how)]; };
  const weak = ['fitil', 'korica', 'skrip'], mates = await Promise.all(weak.map(async (id) => [await finish(id, '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', 45), await finish(id, '8/8/8/4k3/8/8/8/R3K3 w - - 0 1', 50)])); // три движка рядом
  for (const [i, id] of weak.entries()) { const [q, r] = mates[i]; ok(q[0] >= .8 && r[0] >= .5, `${by(id).name}: мат ферзём ${q[2]}, в среднем за ${q[1]} ходов; ладьёй ${r[2]}, за ${r[1]}`); }
  // Старую угрозу замечают всё вернее: слон под боем пешки первый, второй и третий ход подряд
  { const fen = 'rnbqkbnr/2p2ppp/p2p4/1p2p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5', r = await e.think(fen, { depth: 6, pv: 40 }), see = (past) => { const rnd = dice(17); let k = 0; for (let i = 0; i < 400; i++) if (decide(plain, 380, fen, r.lines, undefined, rnd, past).uci.startsWith('a4')) k++; return Math.round(k / 4); }, a = see([]), b = see([fen]), c = see([fen, fen]); ok(b > a + 8 && c > b && c > 80, `слон под боем замечен на первом ходу в ${a} %, на втором в ${b} %, на третьем в ${c} %`); }
  // Слабость Обсидиана можно найти: он берёт ладью конём или слоном, даже когда жертва качества верна
  { const at = ['r2q2k1/1p4p1/1bp1pr1p/p2n4/PnBPN3/5NB1/1P1Q1PPP/R5K1 w - - 2 18 e4f6', '3q1rk1/1bpnb1pp/rp2p3/p2pNp2/3P1P2/PPnBPQ2/3N2PP/R1B2RK1 w - - 6 16 d3a6', 'rr6/3b2kp/7b/pp3pNP/2pP1Bn1/P1N5/2P3P1/R4RK1 w - - 2 26 f4b8'], v = [0, 0];
    for (const l of at) { const i = l.lastIndexOf(' '), fen = l.slice(0, i), u = l.slice(i + 1), r = await e.think(fen, { depth: 7, pv: 40 }); [by('obsidian'), plain].forEach((b, k) => { const rnd = dice(5); for (let j = 0; j < 200; j++) if (decide(b, skillOf(b, 2400), fen, r.lines, undefined, rnd).uci === u) v[k]++; }); }
    ok(v[0] > v[1] * 1.5 && v[0] > 180 && v[0] < 390, /* заметно, но не каждый раз: иначе его ловили бы на одно и то же */ `Обсидиан верит, что ладья дороже: берёт на жертву качества в ${Math.round(v[0] / 6)} % случаев, без характера — в ${Math.round(v[1] / 6)} %`); }
  // Характер: одни и те же позиции, все на силе 1200 — меняется только герой
  const seen = [], g = new Chess(), rnd = dice(21); while (seen.length < 60) { const l = g.moves({ verbose: true }); if (!l.length || g.history().length > 50) { g.reset(); continue; } const fen = g.fen(), r = await e.think(fen, { depth: 5, pv: 40 }); if (g.history().length > 7) seen.push({ fen, lines: r.lines, info: Object.fromEntries(l.map((m) => [uci(m), m])) }); const n = r.lines[Math.min(r.lines.length - 1, rnd() * 5 | 0)].uci; g.move({ from: n.slice(0, 2), to: n.slice(2, 4), promotion: n[4] }); }
  const habit = (b, hit) => { let k = 0, n = 0; const r = dice(9); for (const p of seen) for (let i = 0; i < 25; i++) { n++; if (hit(p.info[decide(b, skillOf(b, 1200), p.fen, p.lines, undefined, r).uci])) k++; } return Math.round(k / n * 100); }, more = (id, t, hit, by_) => { const a = habit(by(id), hit), z = habit(plain, hit); ok((a - z) * Math.sign(by_) >= Math.abs(by_), `${by(id).name} ${t}: ${a} % ходов, без характера ${z} %`); };
  more('korica', 'берёт чаще', (m) => m.captured, 3); more('skrip', 'чаще ходит пешками', (m) => m.piece === 'p', 6); more('skrip', 'реже берёт', (m) => m.captured, -2); more('skrip', 'не открывает позицию: реже берёт пешкой', (m) => m.captured && m.piece === 'p', -2); more('soroka', 'чаще скачет конями', (m) => m.piece === 'n', 5); more('alembik', 'чаще ходит слонами', (m) => m.piece === 'b', 3); more('fitil', 'чаще ходит ферзём', (m) => m.piece === 'q', 3);
  e.stop();
}
console.log(fails ? `\nОШИБОК: ${fails}` : '\nВсё в порядке'); process.exit(fails ? 1 : 0);
