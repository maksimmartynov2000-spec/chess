// Как думает соперник. Stockfish честно оценивает все ходы, а здесь решается, что из этого заметит игрок такой силы.
// Главная мысль: человек ошибается не случайно. Он просматривает угрозу, вилку или дальнюю диагональ — и тогда не видит её сразу для всех своих ходов.
// У каждого приёма своя трудность в пунктах рейтинга: равной силы игрок замечает его в половине случаев, на 350 пунктов сильнее — в десяти из одиннадцати.
// Экрана и движка не касается; проверяется в node (tools/check-mind.mjs), сила — турниром (tools/check-bots.mjs).

const COST = { p: 100, n: 300, b: 315, r: 490, q: 920, k: 0 };
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]], JUMP = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
export const at = (sq) => sq.charCodeAt(0) - 97 + (sq.charCodeAt(1) - 49) * 8; // a1 — 0, h8 — 63

const NAMES = Array.from({ length: 64 }, (_, i) => 'abcdefgh'[i & 7] + ((i >> 3) + 1));

// Доска без правил, только расстановка: по ней быстро проигрываются варианты движка
export class Desk {
  constructor(fen) {
    if (!fen) return; this.b = new Array(64).fill(null); const [p, t] = fen.split(' '); let r = 7, f = 0; this.turn = t;
    for (const c of p) if (c === '/') { r--; f = 0; } else if (c > '0' && c < '9') f += +c; else { this.b[r * 8 + f++] = { c: c < 'a' ? 'w' : 'b', t: c.toLowerCase() }; }
  }
  copy() { const d = new Desk(); d.b = this.b.slice(); d.turn = this.turn; return d; }
  move(u) { // → { who, got, up }: кто пошёл, кого взял, в кого превратился
    const a = at(u), z = at(u.slice(2)), p = this.b[a]; let got = this.b[z]; if (!p) return null;
    if (p.t === 'p' && !got && (a & 7) !== (z & 7)) { const k = (a & 56) + (z & 7); got = this.b[k]; this.b[k] = null; }          // взятие на проходе
    if (p.t === 'k' && Math.abs((a & 7) - (z & 7)) === 2) { const r = z > a ? a + 3 : a - 4; this.b[z > a ? a + 1 : a - 1] = this.b[r]; this.b[r] = null; } // рокировка
    this.b[a] = null; this.b[z] = u[4] ? { c: p.c, t: u[4] } : p; this.turn = p.c === 'w' ? 'b' : 'w'; return { who: p, got, up: u[4] || '' };
  }
  hits(a, z) { // бьёт ли фигура с клетки a клетку z
    const p = this.b[a]; if (!p || a === z) return false; const dx = (z & 7) - (a & 7), dy = (z >> 3) - (a >> 3), x = Math.abs(dx), y = Math.abs(dy);
    if (p.t === 'p') return x === 1 && dy === (p.c === 'w' ? 1 : -1); if (p.t === 'n') return x * y === 2; if (p.t === 'k') return x < 2 && y < 2;
    if (!((x === y && p.t !== 'r') || ((!x || !y) && p.t !== 'b'))) return false;
    const s = Math.sign(dx) + Math.sign(dy) * 8; for (let i = a + s; i !== z; i += s) if (this.b[i]) return false; return true;
  }
  by(z, c) { const l = []; for (let i = 0; i < 64; i++) if (this.b[i] && this.b[i].c === c && this.hits(i, z)) l.push(i); return l; }
  king(c) { return this.b.findIndex((p) => p && p.c === c && p.t === 'k'); }
  men(c) { let n = 0; for (const p of this.b) if (p && p.t !== 'p' && p.t !== 'k' && (!c || p.c === c)) n += COST[p.t]; return n; }
}

// Чем кончится размен на одной клетке, если бить самой дешёвой фигурой, пока это выгодно; settle — лучший такой размен на доске: движок иногда обрывает вариант раньше. → { v, l }: выигрыш того, чей ход, и сами взятия
function swap(d, z) {
  const me = d.turn, foe = me === 'w' ? 'b' : 'w', p = d.b[z], by = d.by(z, me); if (!p || p.c !== foe || !by.length) return { v: 0, l: [] };
  let a = by[0]; for (const i of by) if (d.b[i].t !== 'k' && (d.b[a].t === 'k' || COST[d.b[i].t] < COST[d.b[a].t])) a = i; if (d.b[a].t === 'k' && d.by(z, foe).length) return { v: 0, l: [] };
  if (p.t === 'k') return { v: 5000, l: [] }; const c = d.copy(); c.move(NAMES[a] + NAMES[z]); const n = swap(c, z), v = COST[p.t] - n.v; return v > 0 ? { v, l: [NAMES[a] + NAMES[z], ...n.l] } : { v: 0, l: [] };
}
function settle(d) { let best = { v: 0, l: [] }; for (let z = 0; z < 64; z++) if (d.b[z] && d.b[z].c !== d.turn) { const s = swap(d, z); if (s.v > best.v) best = s; } return best; }

// Насколько трудно увидеть само движение: издалека, по диагонали, конём, назад
function far(d, u, bl) {
  const a = at(u), z = at(u.slice(2)), p = d.b[a]; if (!p) return 0; const dx = Math.abs((a & 7) - (z & 7)), dy = (z >> 3) - (a >> 3), n = Math.max(dx, Math.abs(dy)), diag = dx === Math.abs(dy) && dx > 0; let s = 0;
  if (p.t === 'n') s += 90 + (bl.n || 0); else if (n > 3) s += diag ? 200 : 110; if (diag && p.t !== 'p' && p.t !== 'k') s += 40 + (bl.d || 0); if (dy * (p.c === 'w' ? 1 : -1) < 0) s += 110; if (p.t === 'p') s -= 40; return s;
}
const DEEP = [250, 420, 1000, 1080, 1400, 1450, 1720, 1760, 2000, 2050]; // трудность по тому, через сколько полуходов вариант приносит или отнимает фигуру

// Вариант движка глазами человека: чем он кончается по фигурам и что надо заметить. → { sum, key, hard, blind }: blind — сколько насчитает тот, кто не заметил
const bait = (p) => (p ? { q: 140, r: 50 }[p.t] || 0 : 0); // ферзь под боем бросается в глаза и новичку, ладья — чуть меньше
export function read(desk, line, bl = {}, ref = null) {
  const pv = line.pv, d = desk.copy(), me = desk.turn, run = []; let c = 0; const seen = [];
  for (const u of pv) { const before = seen.length < 2 ? d.copy() : null, m = d.move(u); if (!m) break; seen.push({ u, before, ...m }); const g = (m.got ? COST[m.got.t] : 0) + (m.up ? COST[m.up] - 100 : 0); c += m.who.c === me ? g : -g; run.push(c); }
  if (!run.length) return { sum: 0, key: '', hard: 0, blind: 0 };
  if (pv.length < 5 && Math.abs(line.cp) < 9000) { // вариант короткий: доиграть взятия самому, если так оценка движка понятнее
    const t = settle(d), g = d.turn === me ? t.v : -t.v, gap = (x) => Math.abs(line.cp - (ref === null ? 0 : ref) - x);
    if (t.v >= 80 && t.v < 4000 && gap(c + g) < gap(c) - 60) for (const u of t.l) { const before = d.copy(), m = d.move(u); if (!m) break; seen.push({ u, before, ...m }); c += m.who.c === me ? COST[m.got.t] : -COST[m.got.t]; run.push(c); }
  }
  const mate = Math.abs(line.cp) > 9000 ? Math.round((10000 - Math.abs(line.cp)) / 10) : 0, first = seen[0], reply = seen[1];
  if (mate) { // мат: свой — в n ходов, чужой — тоже
    const own = line.cp > 0, n = Math.max(1, mate), s = own ? first : reply, hard = (own ? [450, 1000, 1400, 1700] : [560, 1100, 1450, 1750])[Math.min(n, 4) - 1] + (s && s.before ? far(s.before, s.u, bl) : 0) + (own ? 0 : bl.k || 0);
    return { sum: run[run.length - 1], mate: own ? n : -n, key: (own ? 'g' : 'm') + (s ? s.u : ''), hard, blind: run[0] };
  }
  const sum = run[run.length - 1], sg = Math.sign(sum); if (Math.abs(sum) < 80) { // размен вничью: слабый может не увидеть, что возьмут в ответ
    if (first.got && reply && reply.got && at(reply.u.slice(2)) === at(first.u.slice(2)) && run[1] < run[0]) return { sum, key: 'l' + reply.u, hard: 120 + far(reply.before, reply.u, bl), blind: run[0] };
    return { sum, key: '', hard: 0, blind: sum };
  }
  const mid = (i) => i + 1 < seen.length && seen[i + 1].got && seen[i + 1].u.slice(2, 4) === seen[i].u.slice(2, 4); // посреди размена: сейчас возьмут в ответ, счёт ещё не окончательный
  let j = sg > 0 ? 0 : 1; for (; j < run.length; j += 2) { let ok = (run[j] - (j ? run[j - 1] : 0)) * sg > 0; for (let i = j; ok && i < run.length; i++) if (run[i] * sg < 80 && !mid(i)) ok = false; if (ok) break; }
  if (j >= run.length) return { sum, key: '', hard: 0, blind: sum };
  const s = seen[j]; let hard = DEEP[Math.min(j, DEEP.length - 1)];
  if (j === 0) hard += far(first.before, first.u, bl) - (bl.g || 0) - bait(first.got);
  else if (j === 1) { // берут сразу после моего хода
    const z = at(s.u.slice(2)), a = at(s.u), same = z === at(first.u.slice(2)), old = desk.hits(a, z) && desk.b[z] && desk.b[z].c === me;
    hard = (same ? (first.got ? 130 : 260) : old ? 380 : 640) + far(s.before, s.u, bl); if (first.got) hard += bl.g || 0; if (old) hard -= bait(s.got) / 2;
  } else { const k = sg > 0 ? first : reply; hard += (k.who.t === 'n' ? bl.f || 0 : 0) + (k.got ? -60 : 40); }
  return { sum, key: (sg > 0 ? 'g' + first.u : 'l' + (reply ? reply.u : '')), hard, blind: j ? run[j - 1] : 0 };
}
export const notice = (skill, hard) => 1 / (1 + 10 ** ((hard - skill) / 350));

// Что нравится самому герою; k — во сколько пешек он это ценит
function taste(love, desk, u, foeKing, opening) {
  const a = at(u), z = at(u.slice(2)), p = desk.b[a], got = desk.b[z], me = p.c, up = me === 'w' ? 1 : -1, y = me === 'w' ? z >> 3 : 7 - (z >> 3), y0 = me === 'w' ? a >> 3 : 7 - (a >> 3), x = z & 7; let s = 0;
  const near = (i) => Math.max(Math.abs((i & 7) - (foeKing & 7)), Math.abs((i >> 3) - (foeKing >> 3)));
  if (love.attack && p.t !== 'k') { s += love.attack * ((near(a) - near(z)) * .12 + (got ? .2 : 0)); const d = desk.copy(); d.move(u); if (d.hits(z, foeKing)) s += love.attack * .5; }
  if (love.take && got) s += love.take * (.35 + COST[got.t] / 900);
  if (love.trade && got) s += love.trade * (COST[got.t] >= COST[p.t] - 20 ? .7 : 0); if (love.trade < 0 && got) s += love.trade * .3;
  if (love.wall) { if (p.t === 'p') s += love.wall * (y < 4 ? .35 : .05); if (y > 4) s -= love.wall * .3; if (got) s -= love.wall * .25; }
  if (love.shut && p.t === 'p') { // запирает: упереться пешкой в пешку — хорошо, снять или создать напряжение — нет
    const on = desk.b[z + up * 8]; if (got) s -= love.shut * .7; else if (on && on.t === 'p' && on.c !== me) s += love.shut * .55; for (const i of [-1, 1]) { const q = x + i >= 0 && x + i < 8 && desk.b[z + up * 8 + i]; if (!got && q && q.t === 'p' && q.c !== me) s -= love.shut * .35; }
  }
  if (love.fort) { // верит в крепость: ладья для него всегда дороже лёгкой фигуры, пешек перед своим королём не трогает
    if (got && got.t === 'r' && (p.t === 'n' || p.t === 'b')) s += love.fort * 3; if (got && p.t === 'r' && (got.t === 'n' || got.t === 'b') && desk.by(z, got.c).length) s -= love.fort * 3;
    const k = desk.king(me); if (p.t === 'p' && Math.abs((k & 7) - (a & 7)) < 2 && y0 === 1 && (k >> 3) === (me === 'w' ? 0 : 7) && ((k & 7) > 5 || (k & 7) < 3)) s -= love.fort * .6;
  }
  if (love.knight && p.t === 'n') s += love.knight * (.3 + (y > 2 ? .15 : 0));
  if (love.queen && p.t === 'q') s += love.queen * (opening ? .5 : .2);
  if (love.bishop && p.t === 'b') { const l = x === (z >> 3) || x + (z >> 3) === 7; s += love.bishop * (.15 + (l ? .35 : 0)); }
  if (love.castle && p.t === 'k' && Math.abs(x - (a & 7)) === 2) s += love.castle;
  if (opening && !love.queen) { // общее для всех: сначала вывести фигуры
    if ((p.t === 'n' || p.t === 'b') && y0 === 0 && y > 0) s += .25; if (p.t === 'q' && y > 1) s -= .25; if (p.t === 'k' && Math.abs(x - (a & 7)) !== 2) s -= .4; if (p.t === 'n' && (x === 0 || x === 7)) s -= .5; if (p.t === 'r') s -= .4; if (p.t === 'n' && y === 0) s -= .4; if (p.t === 'p' && x > 1 && x < 5 && y > 2) s += .12;
    if (p.t === 'p' && !got && y0 === 1 && !love.trick && desk.b[me === 'w' ? 4 : 60] && desk.b[me === 'w' ? 4 : 60].t === 'k') { if (x === 5) s -= .6; if (x === 6 && y > 2) s -= .7; } // пешки у своего короля без нужды не трогают даже новички
  }
  return s;
}

const mix = (x, t) => { for (let i = 1; i < t.length; i++) if (x <= t[i][0] || i === t.length - 1) { const [a, p] = t[i - 1], [b, q] = t[i], k = Math.max(0, Math.min(1, (x - a) / (b - a))); return p + (q - p) * k; } };
export function plan(skill, rnd = Math.random) { // сколько считать движку. Глубина растёт плавно: между двумя целыми решает случай, иначе на ползунке были бы ступеньки. ms — потолок для медленного устройства
  const d = mix(skill, [[900, 5], [1500, 6], [1900, 8], [2300, 10], [2600, 12]]), n = Math.floor(d); return { depth: n + (rnd() < d - n ? 1 : 0), pv: Math.round(mix(skill, [[1600, 40], [1900, 14], [2300, 8], [2600, 6]])), ms: 2500 };
}
const fog = (skill) => mix(skill, [[200, 150], [600, 100], [1000, 70], [1400, 46], [1800, 27], [2200, 12], [2600, 3]]); // насколько размыта оценка позиции, сотые пешки
const sense = (skill) => mix(skill, [[200, .35], [1000, .6], [1600, .85], [2000, 1]]);                                 // насколько чувствует позицию

// Насколько прижат одинокий король: к краю, к моему королю и без свободных клеток
function press(desk, u, k) {
  const d = desk.copy(); d.move(u); const me = desk.turn, f = me === 'w' ? 'b' : 'w', x = k & 7, y = k >> 3, m = d.king(me), dist = Math.abs((m & 7) - x) + Math.abs((m >> 3) - y); let free = 0;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if ((i || j) && x + i >= 0 && x + i < 8 && y + j >= 0 && y + j < 8) { const z = (y + j) * 8 + x + i; if (!(d.b[z] && d.b[z].c === f) && !d.by(z, me).length) free++; }
  return 4 * (Math.max(3 - x, x - 4) + Math.max(3 - y, y - 4)) - 1.5 * dist - 2 * free;
}

// Сколько моих прошлых ходов подряд уже стояла та же угроза (или та же возможность): её замечают не сразу, но чем дольше, тем вернее
function age(key, past) { const a = at(key.slice(1)), z = at(key.slice(3)); let n = 0; for (const d of past) { const now = past.now, p = d.b[a], q = d.b[z], P = now.b[a], Q = now.b[z]; if (!P || !p || p.t !== P.t || p.c !== P.c || (Q ? !q || q.t !== Q.t || q.c !== Q.c : !!q) || !d.hits(a, z)) break; n++; } return n; }

// Осмысленность хода. Слабый не видит, чем ход плох, но зачем-то его делает: нападает, идёт вперёд, ведёт пешку, прячется от удара. Ходить туда-обратно — бессмысленно.
// last — мой прошлый ход [откуда, куда]
function sense_(desk, u, foeKing, last, opening) {
  const a = at(u), z = at(u.slice(2)), p = desk.b[a], me = p.c, foe = me === 'w' ? 'b' : 'w', got = desk.b[z], y = me === 'w' ? z >> 3 : 7 - (z >> 3), y0 = me === 'w' ? a >> 3 : 7 - (a >> 3), men = desk.men(); let s = 0;
  if (last) { if (a === last[1] && z === last[0]) s -= 1.6; else if (a === last[1] && !got) s -= .35; } // вернуться откуда пришёл; гонять одну и ту же фигуру
  const hurt = p.t !== 'p' && desk.by(a, foe).length > 0; if (hurt) s += .5; // увести из-под удара
  const d = desk.copy(); d.move(u); let hit = 0;
  for (let i = 0; i < 64; i++) { const q = d.b[i]; if (!q || q.c !== foe || q.t === 'k' || !d.hits(z, i)) continue; const free = !d.by(i, foe).length; hit = Math.max(hit, COST[q.t] > COST[p.t] + 50 ? .9 : free ? .7 : .15); } s += hit; // напал: на старшую или на беззащитную
  if (p.t === 'p') { let free = true; for (let r = z + (me === 'w' ? 8 : -8); r >= 0 && r < 64; r += me === 'w' ? 8 : -8) if (d.b[r] && d.b[r].t === 'p') free = false; s += free && men < 5000 ? .25 + y * .12 : opening ? 0 : .15; }
  else if (p.t === 'k') { if (Math.abs((z & 7) - (a & 7)) !== 2) s += men > 4200 ? -.9 : .1 * (Math.min(z & 7, 7 - (z & 7)) - Math.min(a & 7, 7 - (a & 7))) + .12 * (y - y0); }
  else if (!got && !hurt) { if (y < y0) s -= y ? .3 : .8; else if (y === 0 && y0 === 0 && p.t !== 'r') s -= .9; else if (y0 < 2) s += .35; }
  return s;
}

// Выбор хода. hero — { love, blind }, lines — от движка (uci, cp, pv), again(uci) — сколько раз такая позиция уже была, past — позиции на моих прошлых ходах, от последней. → { uci, hard }: hard от 0 до 1 — насколько трудный был выбор
export function decide(hero, skill, fen, lines, again = () => 0, rnd = Math.random, past = []) {
  if (!lines.length) return null; if (lines.length === 1) return { uci: lines[0].uci, hard: 0 };
  const desk = new Desk(fen), bl = hero.blind || {}, love = hero.love || {}, mid = lines[Math.min(lines.length - 1, 2)].cp, all = lines.map((l) => ({ l, r: read(desk, l, bl, Math.abs(mid) > 9000 ? null : mid) })), foeKing = desk.king(desk.turn === 'w' ? 'b' : 'w');
  const old = past.map((f) => new Desk(f)), least = {}; old.now = desk; for (const { r } of all) if (r.key) least[r.key] = Math.min(least[r.key] === undefined ? 1e9 : least[r.key], r.hard - (old.length ? 190 * age(r.key, old) : 0)); // одна угроза видна одинаково, каким бы ходом я на неё ни отвечал
  const mine = desk.men(desk.turn), won = !desk.men(desk.turn === 'w' ? 'b' : 'w') && (mine >= 490 || lines[0].cp > 900); // у соперника один король, может быть с пешками: тут каждый знает, что короля надо теснить
  // конец партии: фигур мало, ошибиться трудно, и слабый играл бы сильнее себя. Поэтому замечает он тут хуже (late), а какой ход лучше, почти не понимает
  const late = !won && desk.men() < 3000 ? mix(skill, [[250, 1.4], [600, .7], [1000, .1], [1200, 0]]) : 0;
  for (const { r } of all) if (r.key) r.hard = least[r.key] + 230 * late - (won && r.key[0] === 'l' ? 800 : 0); // и фигуру под одинокого короля почти не ставят
  const men = desk.men(), opening = men > 5200 && +fen.split(' ')[5] < 12, calm = all.filter((x) => !x.r.mate).map((x) => x.l.cp - x.r.sum).sort((a, b) => a - b), ref = calm.length ? calm[calm.length >> 1] : 0;
  const luck = new Map(), roll = (k) => { if (!luck.has(k)) luck.set(k, rnd()); return luck.get(k); }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.2832 * rnd());
  // know — одинокого короля и слабый теснит уверенно: этому учат на первых уроках, и партия не тянется без конца
  const top = lines[0].cp, eased = won ? .3 : Math.abs(top) > 500 ? .6 : 1, know = won ? Math.max(skill, 800) : skill, dim = fog(know) * (1 + 1.1 * late) * eased * (hero.end ? mix(men, [[1500, .5], [4500, 1.15]]) : 1) * (opening ? mix(skill, [[250, 1], [800, .6]]) : 1) * (hero.wise ? (opening ? .7 : 1.15) : 1), feel = sense(know) * (1 - .6 * late), taste_ = mix(skill, [[400, 95], [1400, 55], [2000, 26], [2400, 10]]) * eased;
  let last = null; if (old.length) { let f = -1, t = -1; for (let i = 0; i < 64; i++) { const was = old[0].b[i], now = desk.b[i], mine_ = (q) => q && q.c === desk.turn; if (mine_(was) && !mine_(now)) f = f < 0 || was.t === 'k' ? i : f; if (mine_(now) && !(mine_(was) && was.t === now.t)) t = t < 0 || now.t === 'k' ? i : t; } if (f >= 0 && t >= 0) last = [f, t]; }
  const aim = won ? 0 : mix(skill, [[300, 85], [900, 60], [1400, 30], [1900, 10], [2200, 0]]) * eased; // чем слабее, тем больше ходит «по смыслу», а не по расчёту
  let best = null; const view = [];
  for (const { l, r } of all) {
    const q = l.uci[4] && l.uci[4] !== 'q' && all.find((x) => x.l.uci === l.uci.slice(0, 4) + 'q'); if (q && q.l.cp > l.cp - 150) continue; // превращают в ферзя, если слабая фигура не нужна всерьёз
    const saw = !r.key || roll(r.key) < notice(skill, r.hard), sum = saw ? r.sum : r.blind; let v;
    if (r.mate && saw) v = r.mate > 0 ? 5000 - r.mate * 100 : -5000 - r.mate * 100;
    else if (won && r.mate > 0) v = ref + 900 - r.mate * 25; // мат в уме не досчитал, но чувствует, что король прижат
    else if (won && Math.abs(l.cp) < 20 && !r.sum && top > 400) v = ref - 700; // пат или потеря всей победы
    else v = ref + (r.mate ? 0 : (Math.max(-900, Math.min(900, l.cp - r.sum - ref))) * feel) + sum;
    v += (won && !r.mate ? press(desk, l.uci, foeKing) * 14 : taste(love, desk, l.uci, foeKing, opening) * taste_ + (aim ? sense_(desk, l.uci, foeKing, last, opening) * aim : 0)) + gauss() * dim;
    const n = again(l.uci); if (n) v += (v > 50 ? -90 : v < -150 ? 60 : -15) * n; // по кругу не ходит, если стоит лучше; проигрывая — не прочь повторить
    if (love.trick && l.cp > top - 80) { const d = desk.copy(); d.move(l.uci); if (settle(d).v >= 100) v += love.trick * taste_ * 1.3; } // приманка: взять можно, но это ничего не даёт
    view.push(v); if (!best || v > best.v) best = { v, uci: l.uci, r, saw };
  }
  const near = view.filter((v) => best.v - v < 60).length, first = desk.b[at(best.uci.slice(2))]; // трудно: много похожих ходов или тонкий приём; просто: взять в ответ или ход один
  const after = desk.copy(), got = after.move(best.uci).got, gift = !won && best.saw && best.r.sum > -80 && all.find((x) => x.l.uci === best.uci).l.cp > top - 60 && settle(after).v - (got ? COST[got.t] : 0) >= 200; // отдаёт фигуру нарочно, а не зевает
  return { uci: best.uci, gift, hard: Math.max(0, Math.min(1, (near - 1) / 8 + (best.r.hard > 900 && best.saw ? .35 : 0) + (men > 3000 ? .1 : 0) - (first ? .25 : 0) - (+fen.split(' ')[5] < 5 ? .4 : 0))) };
}

// Любимые дебюты: строки ходов. Сильный помнит дальше. rnd решает, свернёт ли раньше
export function fromBook(lines, moves, skill, rnd = Math.random) {
  if (!lines || moves.length >= mix(skill, [[400, 3], [1000, 6], [1600, 10], [2400, 16]])) return null;
  const k = moves.join(' '), next = []; for (const l of lines) if (!k || l === k || l.startsWith(k + ' ')) { const u = l.split(' ')[moves.length]; if (u) next.push(u); }
  return next.length && rnd() < mix(skill, [[400, .75], [1200, .92], [2400, .97]]) ? next[Math.floor(rnd() * next.length)] : null;
}
