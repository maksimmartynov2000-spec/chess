// Как ошибаются соперники: разбирает партии турнира (.work/bots.jsonl) сильным движком. Для каждого — средняя потеря за ход в сотых пешки, зевки на партию и что именно он не увидел.
// Запуск: node tools/bots-faults.mjs [секунд] [часть/частей] — по умолчанию 40 секунд, партии берутся вперемешку
import { Chess } from '../lib/chess.js';
import { BOTS, Engine } from '../js/bots.js';
import { Desk, read } from '../js/mind.js';
import { make } from './check-bots.mjs';
import fs from 'node:fs';
const sec = Number(process.argv[2]) || 40, [part, of] = (process.argv[3] || '1/1').split('/').map(Number), T = Date.now(), e = new Engine(make), S = {}, cap = (x) => Math.max(-1000, Math.min(1000, x));
const all = fs.readFileSync(new URL('../.work/bots.jsonl', import.meta.url), 'utf8').trim().split('\n').map((x) => JSON.parse(x)).filter((_, i) => i % of === part - 1).sort((a, b) => a.h.length % 97 - b.h.length % 97);
for (const g of all) {
  if (Date.now() - T > sec * 1000) break; const c = new Chess(); let was = null; const L = g.h.split(' ');
  for (const u of L) { // оценка до хода и после него: разница — сколько ход стоил
    const now = await e.think(c.fen(), { depth: 10 }), n = c.turn() === 'w' ? g.w : g.b, fen = c.fen(); c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (c.isGameOver()) break;
    const then = await e.think(c.fen(), { depth: 10 }), a = cap(now.lines[0].cp), b = -cap(then.lines[0].cp), loss = Math.max(0, a - b), s = S[n] = S[n] || { n: 0, loss: 0, big: 0, games: new Set(), why: {}, queen: 0, ph: { o: [0, 0], m: [0, 0], e: [0, 0] }, run: 0, last: false };
    s.games.add(g); if (Math.abs(a) > 600) continue; const f = new Desk(fen).men() <= 2700 ? 'e' : c.history().length < 21 ? 'o' : 'm'; s.ph[f][0]++; s.ph[f][1] += Math.min(loss, 600); if (loss >= 200 && s.last) s.run++; s.last = loss >= 200; s.n++; s.loss += Math.min(loss, 600); // партия уже решена — такие ходы не в счёт
    if (loss >= 200) { s.big++; const best = read(new Desk(fen), now.lines[0]), bad = read(new Desk(fen), { uci: u, cp: b, pv: [u, ...then.lines[0].pv] }), t = bad.mate < 0 ? 'мат себе' : best.mate > 0 ? 'свой мат' : bad.sum < -80 && bad.key[0] === 'l' ? (bad.hard < 1000 ? 'фигура под боем' : bad.hard < 1300 ? 'вилка или удар в два хода' : 'длинная комбинация') : best.sum > 80 ? (best.hard < 700 ? 'не взял, что дают' : 'не нашёл удар') : 'позиция'; s.why[t] = (s.why[t] || 0) + 1; if (bad.sum < -700 && bad.hard < 1000) s.queen++; }
  }
}
e.stop(); let out = {}; for (const n in S) out[n] = { n: S[n].n, loss: S[n].loss, big: S[n].big, g: S[n].games.size, why: S[n].why, queen: S[n].queen, ph: S[n].ph, run: S[n].run }; if (process.env.RAW) { fs.writeFileSync(process.env.RAW, JSON.stringify(out)); process.exit(0); }

const avg = (x) => (x[0] ? (x[1] / x[0] / 100).toFixed(2) : '—');
for (const b of [...BOTS.map((x) => `${x.id}@${x.rate}`), ...Object.keys(out).filter((n) => n.startsWith('sf')).sort()]) { const s = out[b]; if (s) console.log(`${b.padEnd(14)} партий ${String(s.g).padStart(3)}, теряет за ход ${(s.loss / s.n / 100).toFixed(2)} пешки, зевков на партию ${(s.big / s.g).toFixed(1)} (ферзём ${(s.queen / s.g).toFixed(2)}, подряд ${Math.round(s.run / (s.big || 1) * 100)} %); начало ${avg(s.ph.o)}, середина ${avg(s.ph.m)}, конец ${avg(s.ph.e)}: ${Object.entries(s.why).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${Math.round(v / s.big * 100)} %`).join(', ')}`); }
