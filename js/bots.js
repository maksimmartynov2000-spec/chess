// Соперники. Ходы считает Stockfish в отдельном потоке, а характер — то, какой из найденных ходов бот выберет.
// style: attack — тянет к чужому королю и к взятиям, calm — бережёт фигуры и меняется, trick — любит вилки и жертвы, pure — просто лучший ход.
export const BOTS = [
  { id: 'fitil', name: 'Фитиль', title: 'юный оруженосец', level: 'новичок', depth: 2, pv: 14, noise: 230, miss: .30, style: 'attack',
    about: 'Рвётся в бой и часто зевает.',
    say: { start: 'Ой, моя очередь? Я готов!', take: 'Получилось! Вы видели?', lose: 'Ай! Эта мне нравилась.', check: 'Шах! Я правильно говорю?', win: 'Я выиграл? Правда?', end: 'Ух, здорово вы! Ещё раз?', draw: 'Ничья! Это почти победа.' } },
  { id: 'moh', name: 'Дед Мох', title: 'садовник замка', level: 'любитель', depth: 5, pv: 9, noise: 85, miss: .09, style: 'calm',
    about: 'Бережёт фигуры, охотно меняется.',
    say: { start: 'Садитесь. Спешить нам некуда.', take: 'Сорняк — в корзину.', lose: 'Что ж, вырастет новая.', check: 'Королю сквозит.', win: 'Терпение, терпение.', end: 'Славно сыграно.', draw: 'Вот и посидели.' } },
  { id: 'garda', name: 'Гарда', title: 'капитан стражи', level: 'крепкий игрок', depth: 9, pv: 5, noise: 26, miss: 0, style: 'attack',
    about: 'Идёт на короля, ошибок не прощает.',
    say: { start: 'К доске. Без поблажек.', take: 'Минус один.', lose: 'Запомню.', check: 'Шах. Защищайтесь.', win: 'Стража не спит.', end: 'Достойный удар.', draw: 'Разойдёмся миром. Сегодня.' } },
  { id: 'obsidian', name: 'Обсидиан', title: 'хранитель зала', level: 'мастер', depth: 0, ms: 900, pv: 1, noise: 0, miss: 0, style: 'pure',
    about: 'Старейшая статуя. Почти не ошибается.',
    say: { start: 'Я ждал.', take: 'Предсказуемо.', lose: 'Любопытно.', check: 'Шах.', win: 'Камень помнит.', end: 'Впервые за сто лет.', draw: 'Равновесие.' } },
];
export const botById = (id) => BOTS.find((b) => b.id === id) || BOTS[0];

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// lines: [{ uci, cp }] от лучшего к худшему; moves — verbose-ходы chess.js. rnd подменяется в проверках.
export function choose(bot, lines, moves, rnd = Math.random) {
  if (!lines.length) return null;
  const best = lines[0].cp;
  // мат в один-два хода крепкие боты не упускают, а новичок — может
  if (!bot.noise) return lines[0].uci;
  const info = new Map(moves.map((m) => [m.from + m.to + (m.promotion || ''), m]));
  if (bot.miss && rnd() < bot.miss) { // «не заметил»: случайный ход, но не самый нелепый
    const l = lines.filter((x) => best - x.cp < 900 + bot.noise * 3); return l[Math.floor(rnd() * l.length)].uci;
  }
  let top = null, ts = -1e9;
  for (const l of lines) {
    const m = info.get(l.uci); if (!m) continue;
    let s = l.cp;
    const k = bot.noise * .55;
    if (bot.style === 'attack') { if (m.captured) s += k * .8; if (/[+#]/.test(m.san)) s += k; if (m.color === 'w' ? m.to[1] > m.from[1] : m.to[1] < m.from[1]) s += k * .4; }
    if (bot.style === 'calm') { if (m.captured && VAL[m.captured] >= VAL[m.piece]) s += k; if (/^O-O/.test(m.san)) s += k * 1.4; if (m.piece === 'q' && !m.captured) s -= k * .5; }
    s += bot.noise * (Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd())) * .8;
    if (s > ts) { ts = s; top = l.uci; }
  }
  return top || lines[0].uci;
}

export class Engine {
  constructor(make) { this.make = make || (() => new Worker('engine/stockfish-19-lite-single.js')); this.w = null; this.job = null; this.seq = Promise.resolve(); }
  start() {
    if (this.w) return this.ready;
    this.w = this.make(); this.lines = [];
    this.ready = new Promise((res, rej) => {
      this.w.onmessage = (e) => this.hear(typeof e === 'string' ? e : e.data, res);
      this.w.onerror = (e) => { e.preventDefault && e.preventDefault(); rej(new Error('engine')); if (this.job) this.job.rej(new Error('engine')); this.stop(); };
    });
    this.w.postMessage('uci');
    return this.ready;
  }
  hear(l, res) {
    if (typeof l !== 'string') return;
    if (l.startsWith('uciok')) { this.w.postMessage('setoption name Hash value 16'); this.w.postMessage('isready'); return; }
    if (l.startsWith('readyok')) { res(); return; }
    const j = this.job; if (!j) return;
    if (l.startsWith('info ') && l.includes(' pv ')) {
      const n = Number((l.match(/ multipv (\d+)/) || [0, 1])[1]), s = l.match(/ score (cp|mate) (-?\d+)/), pv = l.match(/ pv (\S+)/);
      if (s && !/ (upper|lower)bound/.test(l)) j.lines[n - 1] = { uci: pv[1], cp: s[1] === 'cp' ? Number(s[2]) : Math.sign(Number(s[2]) || -1) * (10000 - Math.abs(Number(s[2])) * 10) };
    } else if (l.startsWith('bestmove')) { this.job = null; j.res({ best: l.split(' ')[1], lines: j.lines.filter(Boolean) }); }
  }
  // Подумать над позицией
  think(fen, { depth, ms, pv = 1 }) {
    const run = async () => {
      await this.start();
      return new Promise((res, rej) => {
        this.job = { lines: [], res, rej };
        this.w.postMessage('setoption name MultiPV value ' + pv); this.w.postMessage('position fen ' + fen);
        this.w.postMessage(depth ? 'go depth ' + depth : 'go movetime ' + (ms || 500));
      });
    };
    return (this.seq = this.seq.then(run, run));
  }
  stop() { const w = this.w; this.w = null; this.job = null; this.seq = Promise.resolve(); if (w) try { w.terminate(); } catch (e) { /* уже остановлен */ } }
}

export async function botMove(engine, bot, chess) {
  const r = await engine.think(chess.fen(), { depth: bot.depth, ms: bot.ms, pv: bot.pv });
  return choose(bot, r.lines, chess.moves({ verbose: true })) || r.best;
}
