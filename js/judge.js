// Разбор партии: где человек ошибся и почему. Экрана не касается; движок (Engine из js/bots.js) дают снаружи. Проверка — tools/check-judge.mjs, числа и пределы — docs/razbor.md.
// Главное правило: неверная причина хуже никакой. Каждое слово причины проверено на доске по правилам и совпадает с вариантом движка; не сошлось — честное «перевес», без догадок.
// review — вся партия, why — причина одного хода словами: одна функция и для разбора, и для подсказки.
// Сейчас слова выключены (WORDS): разбор показывает ход, сильнейший ответ и ход сильнее, словами называет только мат. Что нужно, чтобы вернуть остальное, — docs/razbor.md.
import { Chess } from '../lib/chess.js';

export const COST = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 }; // как учат в школе: конь и слон — три пешки, ладья — пять, ферзь — девять
export const WORDS = false; // слова о причинах. Пока false, разбор называет словами только мат, а подсказка в партии ничего не объясняет. Из последних тридцати причин чужие глаза нашли одну неверную и две не о главном, а условие было — ни одной неверной. Вернуть — true, но сначала docs/razbor.md, «Слова выключены»
export const EVEN = 4; // второй ход отстаёт от лучшего не больше чем на столько шансов — они почти равны
export const DROP = 300; // ход, который в шансах стоил мало, а оценку уронил не меньше чем на столько сотых пешки: конь под ферзём, когда партия уже клонится. При 250 по три хода показывали бы больше чем в половине партий
export const LIMIT = 15, BIG = 25, LOST = 10, WON = 90; // ошибка — ход, который отнял не меньше стольких шансов из ста; без доказанной причины показываем от BIG; ниже LOST и выше WON партия решена, там не считаем
export const chance = (cp) => (cp > 9000 ? 100 : cp < -9000 ? 0 : 100 / (1 + Math.exp(-.003 * cp))); // шансы на победу из ста. Число подобрано по партиям наших соперников силы 600–1800: docs/razbor.md

// ---------- доска: chess.js, но внутренними ходами — открытые считают ещё запись и FEN и в двадцать раз медленнее (версия закреплена в tools/lib/build.sh) ----------
const sq = (i) => 'abcdefgh'[i & 15] + (8 - (i >> 4)), other = (c) => (c === 'w' ? 'b' : 'w'), X = (s) => s.charCodeAt(0) - 97, Y = (s) => +s[1] - 1;
const all = (c) => c._moves().map((m) => ({ m, from: sq(m.from), to: sq(m.to), t: m.piece, got: m.captured || '', up: m.promotion || '' }));
const find = (c, u) => (u ? all(c).find((x) => x.from + x.to + x.up === u) : null);
const play = (c, x, f) => { c._makeMove(x.m); try { return f(); } finally { c._undoMove(); } };
const worth = (x) => (x.got ? COST[x.got] : 0) + (x.up ? COST[x.up] - 100 : 0);
const men = (c, side) => c.board().flat().filter((p) => p && p.color === side).map((p) => ({ t: p.type, sq: p.square }));
function flip(c) { const f = c.fen().split(' '); f[1] = other(f[1]); f[3] = '-'; try { return new Chess(f.join(' ')); } catch (e) { return null; } } // та же доска, но ход другой стороны: что нам грозит
const between = (a, m, z) => { // стоит ли m строго между a и z на одной линии
  const dx = X(z) - X(a), dy = Y(z) - Y(a), n = Math.max(Math.abs(dx), Math.abs(dy)); if (!n || (dx && dy && Math.abs(dx) !== Math.abs(dy))) return false;
  for (let i = 1; i < n; i++) if (X(a) + dx / n * i === X(m) && Y(a) + dy / n * i === Y(m)) return true; return false;
};

// Размен на клетке z: бьют самой дешёвой фигурой, пока выгодно. → сколько выиграет тот, чей ход
function swap(c, z) {
  const p = c.get(z); if (!p || p.color === c.turn() || p.type === 'k' || !c.attackers(z, c.turn()).length) return 0;
  let best = null; for (const x of all(c)) if (x.to === z && x.got && (!x.up || x.up === 'q') && (!best || (COST[x.t] || 5000) < (COST[best.t] || 5000))) best = x;
  return best ? Math.max(0, take(c, best)) : 0;
}
const take = (c, x) => worth(x) - play(c, x, () => swap(c, x.to)); // чем кончится именно это взятие
const hit = (c, from, z) => { const x = all(c).find((m) => m.from === from && m.to === z && m.got && (!m.up || m.up === 'q')); return x ? take(c, x) : -1; };
function settle(c) { let v = 0; for (const p of men(c, other(c.turn()))) v = Math.max(v, swap(c, p.sq)); return v; } // лучший размен на всей доске
// Взять на z и не поплатиться в другом месте: из добычи вычтено лучшее, что соперник возьмёт в ответ где угодно
function loot(c, z) { if (swap(c, z) < 80) return 0; let v = 0; for (const x of all(c)) if (x.to === z && x.got && (!x.up || x.up === 'q')) v = Math.max(v, worth(x) - play(c, x, () => (c.isCheckmate() ? 0 : settle(c)))); return v; }
// Сколько соперник возьмёт наверняка именно на клетках prey, что бы ему ни ответили: худший для него ответ. Фигура ушла — смотрим, где она теперь. Ниже 80 — спасение есть, дальше не считаем.
// Ответили шахом — от него сначала уходят (deep), и только потом берут. way — [откуда бьют, кого насквозь]: кто встал между ними или взял бьющего, тот тоже добыча
function sure(c, prey, deep = 1, way = null, have = 0) { // have — что уже взято по дороге
  const l = all(c); if (!l.length) return c.isCheck() ? 1e4 : 0; let v = 1e4;
  for (const x of l) {
    const now = prey.map((z) => (z === x.from ? x.to : z)); if (way && (x.to === way[0] || (way[1] && between(way[0], x.to, way[1])))) now.push(x.to); v = Math.min(v, play(c, x, () => {
      let s = Math.max(0, ...now.map((z) => swap(c, z))); if (s - worth(x) < 80 && deep && c.isCheck()) for (const y of all(c)) s = Math.max(s, worth(y) + play(c, y, () => sure(c, now.filter((z) => z !== y.to), 0, null, have - worth(x) + worth(y))));
      return s - worth(x);
    })); if (v + have < 80) break;
  }
  return v;
}
// Мат ли это в n ходов: перебор по правилам. left — сколько позиций можно посмотреть; не хватило — считаем, что не доказано
function mates(c, u, n, left) {
  const x = find(c, u); if (!x || left.n-- < 0) return false;
  return play(c, x, () => { const l = all(c); if (!l.length) return c.isCheck(); if (n < 2) return false; return l.every((y) => play(c, y, () => anyMate(c, n - 1, left))); });
}
function anyMate(c, n, left) { for (const x of all(c)) { if (left.n-- < 0) return false; if (play(c, x, () => (n > 1 || c.isCheck()) && mateAfter(c, n, left))) return true; } return false; }
function mateAfter(c, n, left) { const l = all(c); if (!l.length) return c.isCheck(); return n > 1 && l.every((y) => play(c, y, () => anyMate(c, n - 1, left))); }

// Вариант движка по фигурам: счёт глазами того, кто ходит первым. end — итог, когда размен закончен; mate — на доске в конце мат
function run(c, pv, n = 12) {
  const me = c.turn(), s = [], was = {}; let sum = 0, end = 0, k = 0, mate = false; // was — откуда пришла фигура, она же src у хода; o у взятия — где взятая стояла вначале, пусто — с места не сходила; paid — взявшего потом забрали на той же клетке
  for (const u of pv.slice(0, n)) { const x = find(c, u); if (!x) break; c._makeMove(x.m); k++; sum += (s.length % 2 ? -1 : 1) * worth(x); if (x.got && s.length && s[s.length - 1].to === x.to) s[s.length - 1].eaten = true; if (x.got) { const y = s.filter((z) => z.to === x.to).pop(); if (y && was[x.to]) y.paid = true; } s.push({ ...x, sum, o: was[x.to] || '', src: was[x.from] || x.from, chk: c.isCheck() }); was[x.to] = was[x.from] || x.from; delete was[x.from]; }
  if (k) { const l = s[k - 1]; end = sum + (l.got ? (c.turn() === me ? 1 : -1) * swap(c, l.to) : 0); mate = c.isCheckmate(); }
  while (k--) c._undoMove(); return { s, end, mate };
}
// Самое дорогое, что сторона k (0 — кто ходит первым) берёт в варианте за n полуходов: цена без того, что тут же отобьют. Новый ферзь — тоже добыча. skip — это берут и в другом варианте
function prize(s, k, skip = () => false, n = 8) {
  let v = 0; for (let i = 0; i < Math.min(s.length, n); i++) {
    if (s[i].up === 'q' && i % 2 === k && !s[i].eaten) v = Math.max(v, 800); if (!s[i].got || skip(s[i]) || (i && s[i - 1].got && s[i - 1].to === s[i].to)) continue;
    v = Math.max(v, (i % 2 === k ? 1 : -1) * chain(s, i));
  } return v;
}
const even = (s, j) => { const x = s[j], l = x.paid && !x.eaten ? s.slice(0, 8).filter((y, i) => i > j && y.got && y.to === x.to) : []; return l.length > 0 && l[l.length - 1].sum < 80 && l.reduce((v, y) => v + (s.indexOf(y) % 2 ? -1 : 1) * COST[y.got], COST[x.got]) < 80; }; // взявшего потом забрали там же, и вышло поровну: это размен, а не потеря
const chain = (s, i) => { let sum = 0, j = i; do sum += ((j - i) % 2 ? -1 : 1) * COST[s[j].got]; while (s[++j] && s[j].got && s[j].to === s[i].to); return sum; }; // размен на одной клетке подряд: сколько выиграл тот, кто начал
// Кто правда может брать на z по очереди: [клетки бьющих, клетки защитников]. Связанные не в счёт, тот, кто стоит за своим на той же линии, — в счёт; король рядом — защитник
function crew(c, z) {
  const me = c.turn(), H = new Set(), G = new Set(c.attackers(z, other(me)).filter((q) => c.get(q).type === 'k')); let k = 0;
  for (;;) { const l = all(c).filter((x) => x.to === z && x.got && (!x.up || x.up === 'q')); for (const x of l) (c.turn() === me ? H : G).add(x.from); if (!l.length) break; c._makeMove(l.sort((a, b) => (COST[a.t] || 5000) - (COST[b.t] || 5000))[0].m); k++; }
  while (k--) c._undoMove(); return [[...H], [...G]];
}

// ---------- в чём приём ----------
// Чем хорош вариант pv для того, чей сейчас ход: все доказанные приёмы. base — чем для него кончилось бы дело без них (по фигурам). → [{ kind, v: сколько это стоит, at: на каком полуходе, hit: кто бьёт, prey: кого }]. Фигуры — на клетках до первого хода варианта
const LONG = new Set(['b', 'r', 'q']);
function tricks(c, pv, base = 0, wait = 4, other_ = [], sole = false, hint = false, cp = 0, foul = false) { // sole — только этот ход и решает: первое же взятие в нём и есть причина. wait — через сколько полуходов ещё считается «просто взять»: про свой ход говорим только о нём самом. other_ — его же ходы, если играть иначе. hint — подсказка: удар доказан на доске, а что вариант потом отдаёт обратно, неважно. cp — оценка движка глазами того, кто ходит, foul — ходит соперник
  const a = find(c, pv[0]), out = []; if (!a) return out; const ep = a.got && !c.get(a.to), me = c.turn(), foe = other(me), R = run(c, pv), top_ = pv.length > 6 ? Math.max(R.end, run(c, pv, 6).end) : R.end, net = (hint ? Math.max(top_, run(c, pv, 4).end) : R.end) - base, keep = (v) => net >= v * .6;
  // просто взять: сразу или после промежуточного хода
  for (const j of [0, 2, 4]) {
    const x = R.s[j]; if (j > wait || !x || !x.got || x.up) continue;
    const from = x.src, was = c.get(from), prey = c.get(x.to); if (!was || was.color !== me || !prey || prey.color === me || prey.type !== x.got || R.s.slice(0, j).some((y) => y.to === x.to)) continue;
    const gap = top_ - base, v = hit(c, from, x.to); if (even(R.s, j) || (v < COST[x.got] * .6 && COST[was.type] > COST[x.got] - 50)) continue; // ферзя взяли ферзём и тут же отдали, а теряют в этом размене коня: «отдали ферзя» — неправда
    const dear_ = !j && COST[x.got] >= 300 && R.end >= v * .3, too = other_.find((y) => y.got === x.got && y.to === x.to), bare = !!too && too.kept && !x.paid && !c.attackers(x.to, foe).length, soon = !!too && !bare && !foul && !hint && dear_ && v >= 200 && gap >= Math.max(200, v * .3); if (v < 80 || (too && !bare && !soon) || !((dear_ && gap >= 150) || (!j && (sole || (hint && run(c, pv, 2).end >= v * .6 && run(c, pv, 4).end >= v * .3))) || (j ? net >= v * .35 : keep(v)) || (!j && top_ >= v * .6 && R.end >= v * .3 && top_ - base >= v * .6 - 200))) continue; // при лучшем ходе эту фигуру не взяли бы, и к концу варианта её не отыграть; 200 — на то, что варианты обрываются посреди игры. dear_ — сразу берут фигуру дороже пешки: её называем, даже если при лучшем ходе она пропала бы на другой клетке, но не даром, — разница (gap) и есть причина. soon — её возьмут и так, но позже и за что-то
    out.push({ ...grab(c, from, x.to, v), at: j, bare, soon, real: Math.min(chain(R.s, j), COST[x.got]) });
  }
  const back = flip(c), most = (b, z) => Math.max(0, ...b.attackers(z, me).map((s) => hit(b, s, z))), old = Object.fromEntries(men(c, foe).map((p) => [p.sq, c.isCheck() && c.attackers(p.sq, me).length ? 5000 : most(c, p.sq)])); // что можно было взять и без этого хода: удар — это новое нападение
  const at0 = R.s.map((x, i) => (i > 1 && !(i % 2) && R.s[0].chk && x.got ? loot(c, x.to) : 0)); // это можно было взять и сразу: шахи ни при чём
  if (net >= 80) play(c, a, () => { // удар следующим ходом: названную фигуру не спасает ни один ответ
    const q = flip(c), F = c.get(a.to); if (!q) return;
    const lost = (z) => { if (!c.isCheck()) return true; const l = all(c).filter((x) => x.from !== z && x.to !== z); return l.length > 0 && l.filter((x) => play(c, x, () => swap(c, z)) >= 80).length * 2 >= l.length; }; // был шах: король уйдёт, и защита снова работает — смотрим после ответов
    const val = (p) => (p.t === 'k' ? 1e4 : COST[p.t]), fresh = (p) => p.t === 'k' || old[p.sq] < 80 || most(q, p.sq) >= old[p.sq] + 200; // взять можно только теперь: раньше не били или били себе в убыток
    const aim = men(c, foe).map((p) => ({ ...p, by: c.attackers(p.sq, me).filter((s) => p.t === 'k' || (hit(q, s, p.sq) >= 80 && lost(p.sq))).sort((x, y) => (COST[c.get(x).type] || 5000) - (COST[c.get(y).type] || 5000)) })).filter((p) => p.by.length && fresh(p)).sort((x, y) => val(y) - val(x));
    const same = (p) => other_.some((y) => y.got === p.t && y.to === p.sq), won = (p, by = '') => R.s.findIndex((y, i) => !(i % 2) && i && i < 7 && y.got === p.t && (y.o ? y.o === p.sq : y.to === p.sq) && (!by || y.src === by)), paid = R.s[1] && R.s[1].to === a.to && R.s[1].got && R.s[2] && R.s[2].to === a.to; // paid — бьющего взяли и потеряли того, кто взял: приём сработал // та же добыча есть и при другом ходе: дело не в нём
    const G = { t: a.t, sq: a.from, to: a.to, got: ep ? '' : a.got, up: a.up }, P = (p) => ({ t: p.t, sq: p.sq }), one = aim.filter((p) => p.by.includes(a.to)), mans = aim.filter((p) => p.t !== 'k'), man = mans[0], list = [];
    if (one.length > 1) list.push({ kind: 'fork', hit: G, prey: one.slice(0, 2).map(P), check: c.isCheck(), way: [a.to] });
    if (one.length && LONG.has(F.type)) { const front = one[0], rear = men(c, foe).find((p) => p.t !== 'p' && p.t !== 'k' && between(a.to, front.sq, p.sq) && clear(c, front.sq, p.sq)); if (rear && front.t !== 'p' && val(front) > COST[F.type] && (front.t !== 'k' || all(c).some((x) => x.t === 'k'))) list.push({ kind: 'line', hit: G, prey: [P(front), P(rear)], way: [a.to, front.sq] }); }
    if (man) {
      const pin = (L) => { // связка: за добычей стоит тот, кто дороже
        const z = c.attackers(man.sq, me).includes(L.sq) && men(c, foe).find((z) => (z.t === 'k' || (man.t !== 'p' && COST[z.t] > COST[man.t] + 100)) && between(L.sq, man.sq, z.sq) && clear(c, man.sq, z.sq)); if (!z) return;
        const h = man.by[0] === a.to ? G : { t: c.get(man.by[0]).type, sq: man.by[0] }; list.push({ kind: 'pin', hit: L.sq === a.to ? G : { t: L.t, sq: L.sq }, by: h, prey: [P(man), P(z)], only: true });
      };
      if (LONG.has(F.type)) pin({ t: F.type, sq: a.to }); if (mans.length > 1) list.push({ kind: 'double', hit: G, way: [a.to], prey: mans.slice(0, 2).map(P), by: mans.slice(0, 2).map((p) => ({ t: c.get(p.by[0]).type, sq: p.by[0] })) });
      for (const L of men(c, me)) if (LONG.has(L.t) && L.sq !== a.to) pin(L);
      const far = man.by.find((s) => s !== a.to && LONG.has(c.get(s).type) && between(s, a.from, man.sq)); if (far) list.push({ kind: 'open', mover: { t: a.t, sq: a.from }, hit: { t: c.get(far).type, sq: far }, prey: [P(man)] });
      if (a.got && back && back.attackers(man.sq, foe).includes(a.to)) list.push({ kind: 'guard', hit: G, guard: { t: a.got, sq: a.to }, prey: [P(man)], by: { t: c.get(man.by[0]).type, sq: man.by[0] } });
      if (man.by.includes(a.to)) list.push({ kind: 'trap', hit: G, prey: [P(man)], stuck: man.t !== 'p' && all(c).filter((x) => x.from === man.sq).every((x) => play(c, x, () => swap(c, x.to) - worth(x)) >= 80) });
    }
    const torn = (l) => all(c).every((x) => !l.includes(x.from) || play(c, x, () => c.isCheck() || Math.max(...l.map((z) => loot(c, z === x.from ? x.to : z))) - worth(x) >= 80)); // ушла одна — другую правда можно взять, не поплатившись в другом месте
    for (const x of a.up ? [] : list) { // названное правда берут в варианте, и при другом ходе этого бы не было
      const men_ = (x.only ? x.prey.slice(0, 1) : x.prey).filter((p) => p.t !== 'k'), src = { line: a.from, open: x.hit.sq }[x.kind], real = men_.filter((p) => won(p) > 0); if (src && !(paid && x.way) && !real.some((p) => won(p, src) > 0)) continue; if (!real.length && !hint && !paid && (men_.length > 1 || (x.kind === 'fork' && x.check && men_.length)) && !men_.some(same) && !men_.some((p) => loot(q, p.sq) < 80)) { const w = sure(c, men_.map((p) => p.sq), 1, x.way); if (w >= 200) out.maybe = { ...x, color: me, v: Math.min(w, COST[men_[0].t]), all: w, at: 2, real: 0 }; } // вариант увёл в сторону, но на доске удар доказан: решит движок
      if ((!real.length && !(paid && x.way)) || (real.length ? real.filter((p) => real.length < 2 || chain(R.s, won(p)) >= 80) : men_).every(same) || men_.some((p) => !real.includes(p) && loot(q, p.sq) < 80)) continue; // бьёт тот, кто назван (src); вторую спасут — но не потому, что взять её себе дороже
      if ((x.kind === 'fork' || (x.kind === 'double' && x.by.every((y) => y.sq === a.to))) && men_.length > 1 && real.length < men_.length && !torn(men_.map((p) => p.sq))) continue;
      const got = Math.max(0, ...real.map((p) => Math.min(chain(R.s, won(p)), COST[p.t]))); if (real.length && got < 80) continue; // в варианте это размен поровну
      const w = Math.min(sure(c, men_.map((p) => p.sq), 1, x.way), Math.max(...x.prey.map((p) => COST[p.t]))), too_ = a.got && /fork|double/.test(x.kind) && !other_.some((y) => y.got === a.got && y.to === a.to) ? COST[a.got] : 0; if (w >= 80 && (hint || net >= w * (real.length ? .3 : .35))) { out.push({ ...x, v: hint ? w + too_ : Math.min(net, w + too_), all: w + too_, too: too_, at: 2, real: got }); } // too_ — фигура, которую взяли самим ударом
    }
    // угроза мата в один ход. Отбить её можно — но что бы ни ответили, что-то потеряют. near — на кого ещё напал тот же, кто грозит; бьётся ли фигура сразу, неважно: её защитник уйдёт спасать короля
    const ends = a.up || c.isCheck() ? [] : all(q).filter((x) => (x.from === a.to || foul) && play(q, x, () => q.isCheckmate())), mate = ends.find((x) => x.from === a.to) || ends[0], near = mate && mate.from === a.to && back ? men(c, foe).filter((p) => p.t !== 'k' && COST[p.t] >= 300 && c.attackers(p.sq, me).includes(a.to) && !back.attackers(p.sq, me).includes(a.from) && !same(p)).sort((x, y) => val(y) - val(x)) : []; if (near.length || (mate && foul)) {
      let w = 1e4; const got = new Set(); for (const x of all(c)) { w = Math.min(w, play(c, x, () => { if (all(c).some((y) => play(c, y, () => c.isCheckmate()))) return 1e4; for (const p of near) if (x.from !== p.sq && c.attackers(p.sq, me).includes(a.to) && hit(c, a.to, p.sq) >= 200) got.add(p.sq); return settle(c) - worth(x); })); if (w < 200) break; }
      const p = near.find((y) => got.has(y.sq)); if (!p && !foul) w = 0; if (p) w = Math.min(w, COST[p.t]); if (w >= 200 && w < 1e4 && (hint || net >= w * .35)) out.push({ kind: 'threat', v: hint ? w : Math.min(net, w), all: w, at: 1, real: 0, hit: G, prey: p ? [P(p)] : [], mate: { t: mate.t, sq: mate.from, to: mate.to } });
    }
    // шах за шахом, а потом взятие: каждый ответ проверен. Начали новым ферзём, и его взяли, — отдана только пешка (plus)
    const wall = R.s[1], taken = R.s[2]; if (c.isCheck() && !a.up && taken && taken.got === 'q' && wall.t === 'q' && !wall.got && wall.to === taken.to && !other_.some((y) => y.got === 'q') && all(c).every((y) => y.t === 'q' || (y.t !== 'k' && play(c, y, () => all(c).some((z) => z.from === a.to && z.to === y.to && play(c, z, () => c.isCheck() && all(c).every((k) => k.t === 'q'))))))) { // от шаха закрывается только ферзь, и его берут; закрылся другой — его возьмут с шахом, и очередь всё равно за ферзём
      const w = Math.min(drive(c, 2, { n: 6000 }), COST.q); if (w >= 300 && (hint || net >= w * .35)) out.push({ kind: 'wall', v: hint ? w : Math.min(net, w), all: w, at: 2, real: 0, top: 500, hit: G, prey: [{ t: 'q', sq: wall.from }] });
    }
    for (let j = 2, x; j < 5 && R.s[j - 2] && R.s[j - 2].chk && (x = R.s[j]); j += 2) {
      if (!x.got || x.up || x.o || R.s.slice(0, j).some((y) => y.to === x.to) || same({ t: x.got, sq: x.to }) || at0[j] >= COST[x.got] * .6) continue;
      const from = x.src, plus = a.up ? 800 : 0, w = Math.min(drive(c, j / 2, { n: 6000 }, plus) + plus, COST[x.got]); if ((w >= COST[x.got] * .6 || (w >= 150 && x.eaten && COST[x.t] < COST[x.got])) && w >= 100 && (hint || net >= w * .35)) out.push({ kind: 'chase', v: hint ? w : Math.min(net, w), all: w, at: j, real: Math.min(chain(R.s, j), COST[x.got]), hit: G, from, taker: { t: x.t, sq: x.from }, prey: [{ t: x.got, sq: x.to }] });
    }
  });
  const [x0, x1, x2] = R.s; if (x0.got && !a.up && !x0.eaten && x2 && x2.src === a.from && COST[x2.got] >= 300 && COST[x2.got] > COST[a.got] && !out.some((y) => y.hit.to === a.to)) { // взяла и напала на ту, что дороже, а дальше в варианте взяла и её: цена — вся добыча
    const p = c.get(x2.to), took = (g, z) => other_.some((y) => y.got === g && y.to === z), more = Math.min(COST[x2.got], chain(R.s, 2) + (x2.up ? 800 : 0)) - worth(x1), v = (took(a.got, a.to) ? 0 : worth(a)) + more; if (p && !ep && p.color !== me && p.type === x2.got && !x2.o && hit(c, a.from, x2.to) < 80 && !took(x2.got, x2.to) && more >= 200 && more > worth(a) && top_ - base >= v * .6 && net >= v * .3 && play(c, a, () => { const q = flip(c); return !!q && hit(q, a.to, x2.to) >= 200; })) out.push({ kind: 'raid', v, at: 2, real: 0, hit: { t: a.t, sq: a.from, to: a.to, got: a.got }, prey: [{ t: a.got, sq: a.to }, { t: x2.got, sq: x2.to }] });
  }
  const up = R.s.findIndex((x, i) => !(i % 2) && x.up === 'q'); // пешка проходит; если и при другом ходе (too) — дело не в ней, а нового ферзя тут же берут — нужно доказать
  if (up >= 0 && net >= 300 && (R.end >= 300 || !R.s[up].eaten)) { const at = R.s[up].src, p = c.get(at); let q = at; const too = other_.some((y) => y.from === q && y.t === 'p' && ((q = y.to), y.up === 'q' && !y.eaten)); const go_ = up ? runs(c, at, { n: 9000 }) : play(c, a, () => swap(c, a.to) < 800), slow = go_ === false && cp < 570; // slow — остановить её можно, хоть и дорого, а партия ещё не решена: говорим «идёт», а не «проходит»
    if (!too && p && p.type === 'p' && p.color === me && (R.s[up].eaten ? go_ : !slow || foul || a.from === at)) out.push({ kind: 'pass', slow, v: Math.min(net, up ? 700 : 800), real: R.s[up].eaten ? 0 : 800, at: up, hit: { t: 'p', sq: at }, prey: [], now: up === 0, to: R.s[up].to }); }
  const lone = (x, y) => (y.kind === 'chase' ? y.at < 3 && x.kind !== 'chase' : y.kind === 'trap' && y.stuck && !x.check && /fork|double/.test(x.kind)) && x.prey[0].t !== 'k' && x.prey[0].sq === y.prey[0].sq; // первая из двух пропала бы и одна: от шаха или некуда уйти — вторая ни при чём
  const maybe = out.maybe, l = out.filter((x) => !(/trap|fork|double/.test(x.kind) && out.some((y) => y !== x && y.v >= x.v && lone(x, y))) && !(x.kind === 'chase' && x.at < 3 && out.some((y) => y.kind === 'fork' && y.prey[0].t === 'k' && y.prey.some((p) => p.sq === x.prey[0].sq)))).sort(dear); if (maybe) l.maybe = maybe; return l;
}
const rank = (v) => (v < 150 ? 0 : v < 250 ? 1 : v < 450 ? 2 : v < 750 ? 3 : v < 5000 ? 4 : 5), price = (x) => (x.top ? x.top : x.soon && !x.keen ? 0 : x.kind === 'take' ? Math.max(x.v, x.real || 0) : x.kind === 'pass' && x.at > 3 ? Math.min(x.v, 440) : x.v), when = (x) => (x.kind === 'take' ? 0 : x.at), place = (x) => { return x.v >= 9000 ? 9 : rank(price(x) + (x.also || 0)) + (x.plus ? .5 : 0); }, dear = (x, y) => place(y) - place(x) || when(x) - when(y) || (x.kind === 'chase') - (y.kind === 'chase'); // top — мат и отданный ферзь: они раньше всего остального. Сначала самое дорогое, при равных — что случится раньше; далёкая проходная — не раньше потерянной сейчас фигуры; взять можно и сразу, даже если в варианте сперва шах
const grab = (c, from, z, v = hit(c, from, z)) => ({ kind: 'take', v, at: 0, hit: { t: c.get(from).type, sq: from }, prey: [{ t: c.get(z).type, sq: z }], ...play(c, all(c).find((m) => m.from === from && m.to === z), () => ({ free: !c.attackers(z, c.turn()).length, check: c.isCheck() })) });
const grabs = (c) => men(c, other(c.turn())).map((p) => { const l = p.t === 'k' ? [] : all(c).filter((x) => x.to === p.sq && !x.up).map((x) => [take(c, x), x]).sort((a, b) => b[0] - a[0] || COST[a[1].t] - COST[b[1].t]); return l.length && l[0][0] >= 80 ? grab(c, l[0][1].from, p.sq, l[0][0]) : null; }).filter(Boolean); // всё, что сейчас выгодно взять
// Был шах, ходит тот, кому его дали. Сколько он потеряет самое меньшее, если дальше ему дают только шахи и берут фигуры
function drive(c, n, left, have = 0) {
  const l = all(c); if (!l.length) return c.isCheck() ? 1e4 : 0; if (left.n < 0) return 0; let v = 1e4;
  for (const x of l) { v = Math.min(v, play(c, x, () => {
    let s = 0; left.n--; for (const y of all(c)) s = Math.max(s, play(c, y, () => { const chk = c.isCheck(); if (chk && !all(c).length) return 1e4; return Math.max(y.got ? worth(y) - settle(c) : 0, chk && n > 1 ? worth(y) + drive(c, n - 1, left, have - worth(x) + worth(y)) : 0); }));
    return s - worth(x);
  })); if (v + have < 80) break; } return v;
}
// Дойдёт ли пешка с клетки from в ферзи, что бы ни ответили: ходит только она. Доказать не успели — null
function runs(c, from, left, n = 5) {
  let dunno = false; for (const x of all(c)) if (x.from === from && x.t === 'p' && (!x.up || x.up === 'q')) {
    const r = left.n-- < 0 || n < 1 ? null : play(c, x, () => { if (x.up) return swap(c, x.to) < 800; let v = true; for (const y of all(c)) { const w = y.to === x.to ? false : play(c, y, () => runs(c, x.to, left, n - 1)); if (w === false) return false; if (w === null) v = null; } return v; });
    if (r) return true; if (r === null) dunno = true;
  } return dunno ? null : false;
}
const clear = (c, a, z) => !men(c, 'w').concat(men(c, 'b')).some((p) => between(a, p.sq, z)); // между клетками никого

// ---------- слова ----------
const WORD = { p: ['пешка', 'пешки', 'пешке', 'пешку', 'пешкой'], n: ['конь', 'коня', 'коню', 'коня', 'конём'], b: ['слон', 'слона', 'слону', 'слона', 'слоном'], r: ['ладья', 'ладьи', 'ладье', 'ладью', 'ладьёй'], q: ['ферзь', 'ферзя', 'ферзю', 'ферзя', 'ферзём'], k: ['король', 'короля', 'королю', 'короля', 'королём'] };
const she = (t) => t === 'p' || t === 'r', who = (p) => WORD[p.t][0], whom = (p) => WORD[p.t][3], of = (p) => WORD[p.t][1], Up = (s) => s[0].toUpperCase() + s.slice(1);
const it = (p) => (she(p.t) ? 'её' : 'его'), to = (p) => (she(p.t) ? 'ей' : 'ему'), a_ = (p, s = '') => s + (she(p.t) ? 'а' : ''), on = (p) => `${whom(p)} на ${p.sq}`, by = (p) => `${who(p)} с ${p.sq}`;
const fit = (...l) => l.find((t) => t && t.length <= MAX) || l[l.length - 1], jump = (h, a, b) => (h.got ? `${a} ${on({ t: h.got, sq: h.to })}` : `${b} на ${h.to}`); // первая фраза, которая помещается; «берёт коня на d5» или «встаёт на d5»
const went = (p) => (she(p.t) ? 'ушла' : 'ушёл'), both = (l) => l.map((p) => (p.t === 'k' ? 'короля' : `${whom(p)} ${p.sq}`)).join(' и ');

// Что показать на доске: squares — только фигуры и клетки, названные в тексте (more и добыча), стрелка by → from — сам ход: взятие или клетка, куда встаёт фигура. from и by равны — стрелки нет
const sign = (on, h, prey) => (kind, text, more = [h.sq], [by_, from] = [h.sq, h.to || prey[0].sq]) => ({ kind, text, from, by: by_, squares: [...new Set([...more, ...prey.map((x) => x.sq)])], on });

// Счёт у клетки z: «бьют двое, а защищает один»; поровну — счётом не объяснить. Кто стоит за чужой фигурой — ещё не бьёт и не защищает: на доске этого не видно
const veiled = (c, q, z) => men(c, other(c.get(q).color)).some((p) => between(q, p.sq, z)), veil = (c, z) => c.get(z).type !== 'p' && crew(c, z)[1].every((q) => veiled(c, q, z)); // veil — защитник есть, но весь за чужой фигурой: счёта не называем, а взять можно
const cheaper = (h, p) => h.t !== 'k' && COST[h.t] < COST[p.t], HOW = ['', 'один', 'двое', 'трое', 'четверо', 'пятеро'], count = (c, z, was = '') => { const [H, G] = crew(c, z), n = H.length, k = G.length; return n > k && k && n < 6 && H.concat(G).every((q) => !veiled(c, q, z)) ? { text: was ? `бил${n > 1 ? 'и' : ''} ${HOW[n]}, а защищал${k > 1 ? 'и' : ''} ${HOW[k]}` : `бь${n > 1 ? 'ют' : 'ёт'} ${HOW[n]}, а защища${k > 1 ? 'ют' : 'ет'} ${HOW[k]}`, hits: H, guards: G } : null; };
// Как можно было спасти фигуру с клетки z: уйти, защитить, закрыться — и не потерять при этом другое. Был шах — только сам её ход. Взять того, кто бьёт, — это уже «не взяли».
// Под боем была и другая фигура — уход спас бы только эту: loose, тогда решает движок
function flee(P, z, v, foe) {
  const l = [], chk = P.isCheck(), F = flip(P), rest = F && !chk ? Math.max(0, ...men(P, P.turn()).filter((p) => p.sq !== z && p.t !== 'k').map((p) => swap(F, p.sq))) : 0;
  for (const x of all(P)) { if (x.to === foe || (chk && x.from !== z)) continue; const at = x.from === z ? x.to : z, left = play(P, x, () => (swap(P, at) >= 80 || (x.from !== z && P.isCheck()) ? 1e4 : settle(P))); if (left < v * .5 || left <= rest) l.push([left - (x.from === z ? 1 : 0), x.from + x.to + x.up]); }
  l.sort((a, b) => a[0] - b[0]); const free = l.filter((x) => x[0] < v * .5); return { out: (free.length ? free : l).map((x) => x[1]), loose: !free.length };
}

// Что потерял: P — доска до хода, m — сделанный ход, Q — доска после него, r — приём соперника. Объяснить нечем — null
function saidLost(P, m, Q, r, best = '', ask = false) { // best — лучший ход; ask — спорное потом проверит движок
  const h = r.hit, p = r.prey[0], res = sign('after', h, r.prey);
  if (r.kind === 'pass') { // держали ли её до хода: тот же вопрос на доске, где ходит соперник
    const end = r.now ? 'становится ферзём' : 'проходит в ферзи', F = P.isCheck() ? null : flip(P), was = F && runs(F, h.sq, { n: 9000 }), is = was === false && runs(Q, h.sq, { n: 9000 }), far = (s) => Math.max(Math.abs(X(s) - X(r.to)), Math.abs(Y(s) - Y(r.to)));
    const left = is && (m.t === 'k' ? far(m.to) > far(m.from) : (F.remove(m.from), runs(F, h.sq, { n: 9000 }))), mv = { t: m.t, sq: m.from }, go = [h.sq, r.to];
    if (r.now && r.to === m.to) { const x = { t: m.up || m.t, sq: m.to }; return res('pass', `${Up(who(x))} встал${a_(x)} на ${m.to} под удар: ${by(h)} возьмёт ${it(x)} и станет ферзём`, [m.to, h.sq], go); }
    if (!r.now && !m.got && find(Q, h.sq + m.to) && COST[m.t] >= 300) return res('pass', `${Up(who(m))} встал${a_(m)} на ${m.to} под удар: ${by(h)} возьмёт ${it(m)} и пройдёт в ферзи`, [m.to, h.sq], go); // сперва она возьмёт того, кто пошёл
    if (left && (m.t === 'k' || X(m.from) === X(h.sq) || !Q.attackers(r.to, P.turn()).includes(m.to))) return res('pass', `${Up(who(mv))} ${went(mv)} с ${m.from} и больше не держит ${on(h)}: она ${end}`, [m.from, h.sq], go);
    return res('pass', r.slow ? `Пешка соперника с ${h.sq} идёт в ферзи` : was ? `${Up(on(h))} не остановили: она ${end}` : is ? `Теперь ${by(h)} ${end}` : `Пешка соперника с ${h.sq} ${end}`, [h.sq], go);
  }
  if (r.kind === 'fork') return res('fork', `${Up(who(h))} соперника ${r.check ? 'с шахом ' : ''}${h.got ? `берёт ${WORD[h.got][3]} на ${h.to}, и` : `встаёт на ${h.to} —`} это вилка: ${they(h)} бьёт ${both(r.prey)}`, [h.sq, h.to]);
  if (r.kind === 'raid') { if (p.sq === m.to) return null; const go = `${by(h)} возьмёт ${on(p)} и нападёт на ${whom(r.prey[1])} ${r.prey[1].sq}`, mv = { t: m.t, sq: m.from }, off = P.attackers(p.sq, P.turn()).includes(m.from) && !Q.attackers(p.sq, P.turn()).includes(m.to) && `${Up(who(mv))} ${went(mv)} с ${m.from}: ${go}`, is = off && off.length <= MAX; return res('raid', is ? off : Up(go), is ? [h.sq, m.from] : [h.sq]); }
  if (r.kind === 'double') { const o = opener(r), go = `${Up(who(h))} соперника ${jump(h, 'возьмёт', 'пойдёт')}`; return res('double', o ? `${go}, ударит ${whom(o.near)} ${o.near.sq} и откроет ${whom(o.gun)} ${o.gun.sq}, а ${they(o.gun)} бьёт ${whom(o.far)} ${o.far.sq}` : `${go}, и под ударом окажутся сразу ${r.prey.map((x) => `${who(x)} ${x.sq}`).join(' и ')}`, o ? [h.sq, h.to, o.gun.sq] : [h.sq, h.to]); }
  if (r.kind === 'threat' && !p) { const go = (l) => `${Up(who(h))} соперника ${jump(h, 'возьмёт', l)}`, z = r.mate, on_ = z.sq === h.to; return res('threat', fit(...['встанет', 'пойдёт'].flatMap((l) => (on_ ? [`${go(l)} и пригрозит матом на ${z.to}: без потерь не защититься`] : [by(z), who(z)].map((x) => `${go(l)}, и ${x} пригрозит матом на ${z.to}: без потерь не защититься`))), `${go('пойдёт')}${on_ ? ' и' : `, и ${who(z)}`} пригрозит матом на ${z.to}`), [h.sq, h.to, z.to, ...(on_ ? [] : [z.sq])]); }
  if (r.kind === 'threat') return res('threat', fit(...[['возьмёт', 'встанет'], ['возьмёт', 'пойдёт']].map((l) => `${Up(who(h))} соперника ${jump(h, ...l)}: нападёт на ${whom(p)} ${p.sq} и пригрозит матом на ${r.mate.to}`)), [h.sq, h.to, r.mate.to]);
  if (r.kind === 'line') return res('line', r.prey[0].t === 'k' ? `${Up(who(h))} соперника даст шах с ${h.to}: король отойдёт, а за ним ${who(r.prey[1])} на ${r.prey[1].sq}` : `${Up(who(h))} нападает с ${h.to}: ${who(p)} отойдёт, а за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])} на ${r.prey[1].sq}`, [h.sq, h.to]);
  if (r.kind === 'pin') return h.to ? res('pin', `${Up(who(h))} соперника ${h.got ? 'берёт' : 'встаёт'} на ${h.to} и связывает ${whom(p)} ${p.sq}: за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`, [h.sq, h.to]) : res('pin', `${Up(who(p))} на ${p.sq} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} возьмёт ${who(r.by)}`, [r.by.sq], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('open', `${Up(who(r.mover))} соперника уходит с ${r.mover.sq} и открывает удар: ${by(h)} бьёт ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('guard', `${Up(who(h))} соперника возьмёт ${on(r.guard)}, а ${they(r.guard)} защищал${a_(r.guard)} ${on(p)}`, [h.sq, r.guard.sq]);
  if (r.kind === 'trap') return res('trap', `${Up(who(h))} соперника нападёт с ${h.to} на ${whom(p)} ${p.sq}, и ${r.stuck ? `${to(p)} некуда уйти` : `спасти ${it(p)} нельзя`}`, [h.sq, h.to]);
  if (r.kind === 'wall') return res('chase', `Соперник начнёт ${begin(Q, find(Q, h.sq + h.to))}, и ферзю придётся закрыть короля собой`, [h.sq, p.sq]);
  if (r.kind === 'chase') return res('chase', `Соперник начнёт ${begin(Q, find(Q, h.sq + h.to + (h.up || '')))}${r.from === h.sq ? ' и заберёт' : `, и ${by({ t: r.taker.t, sq: r.from })} заберёт`} ${on(p)}`, r.from === h.sq ? [h.sq] : [h.sq, r.from]);
  // взяли: почему это стало можно
  const chk = r.check && p.t === 'p', hits = `${it(p)} бьёт ${chk ? 'с шахом ' : ''}${by(h)}`, F = flip(P), moved = m.to === p.sq, was = F && hit(F, h.sq, p.sq) >= 80, mv = { t: m.t, sq: m.from }, low = cheaper(h, p); // low — бьёт тот, кто дешевле: защита тут не помогла бы
  const near = play(Q, find(Q, h.sq + p.sq) || find(Q, h.sq + p.sq + 'q'), () => { const l = Q.attackers(p.sq, P.turn()), g = Q.attackers(p.sq, other(P.turn())); return l.length === 1 && Q.get(l[0]).type === 'k' && g.length ? { t: Q.get(g[0]).type, sq: g[0] } : null; }); // рядом только король, но взявшего ему не взять: его защищают
  const shut = (kind, t, out) => { const w = near && `${t}, а ${whom(h)} защищает ${by(near)}`; return { ...(w && w.length <= MAX ? res(kind, w, [h.sq, near.sq]) : res(kind, t)), ...(out ? { out } : {}) }; };
  if (moved && !best.startsWith(m.from) && COST[p.t] >= 300 && p.t !== 'q' && F && swap(F, m.from) >= 200) { // она и раньше стояла под боем: отдали — причина, только если её можно было спасти
    const l = flee(P, m.from, r.v, F.attackers(m.from, Q.turn()).find((z) => hit(F, z, m.from) >= 200) || h.sq).out.filter((x) => x.startsWith(m.from) && x.slice(2, 4) !== m.to && !find(P, x).got); if (!l.length) return null; r = { ...r, out: l };
  }
  if (moved && m.got) return shut('trade', `Взяли ${WORD[m.got][3]} на ${p.sq}, но отдали ${whom(p)}: ${hits}`, r.out);
  if (moved) return shut('into', F && F.attackers(m.from, Q.turn()).length && swap(F, m.from) >= 80 ? `${Up(who(p))} ${went(p)} из-под боя, но и на ${p.sq} ${it(p)} бьёт ${by(h)}` : `${Up(who(p))} встал${a_(p)} на ${p.sq} под удар: ${hits}`, r.out);
  if (was && r.bare) { const b = find(P, best), x = b && play(P, b, () => { const y = find(P, h.sq + p.sq) || find(P, h.sq + p.sq + 'q'); return !!y && play(P, y, () => !P.attackers(p.sq, P.turn()).length); }); return x ? null : { ...res('left', `${Up(on(p))} не защитили: ${hits}`), t: p.t }; } // после лучшего хода её взяли бы так же даром: дело не в защите
  if (was && mv.t !== p.t && mv.t !== 'k' && swap(F, m.from) >= 80 && swap(Q, m.to) < 80 && ((x) => x.loose || !x.out.length)(flee(P, p.sq, r.v, h.sq))) return res('both', `Под боем были и ${who(mv)}, и ${who(p)} на ${p.sq}: ${who(mv)} ${went(mv)}, а ${whom(p)} возьмёт ${by(h)}`);
  if (was) {
    const eat = best.slice(2, 4) === h.sq && find(P, best); if (eat && take(P, eat) > -50 && (eat.from === p.sq || play(P, eat, () => swap(P, p.sq)) < 80)) return { ...res('leftFoe', `Не взяли ${on(h)}: ${they(h)} бил${a_(h)} ${on(p)} и теперь возьмёт ${it(p)}`), need: p.sq };
    const f = flee(P, p.sq, r.v, h.sq); return f.out.length && (!f.loose || f.out.includes(best) || ask) ? { ...res('left', `${Up(who(p))} на ${p.sq} был${a_(p)} под боем и остал${she(p.t) ? 'ась' : 'ся'} там: ${hits}`), t: p.t, out: f.out } : null; // уйти было нельзя или незачем — не в этом дело
  }
  if (F && LONG.has(h.t) && between(h.sq, m.from, p.sq) && !P.attackers(p.sq, Q.turn()).includes(h.sq)) return res('open', `${Up(who(mv))} ${went(mv)} с ${m.from} и открыл${a_(mv)} дорогу: ${by(h)} бьёт ${on(p)}${chk ? ' с шахом' : ''}`, [h.sq, m.from]);
  if (!low && P.attackers(p.sq, P.turn()).includes(m.from) && !Q.attackers(p.sq, P.turn()).includes(m.to)) return res('unguard', r.free ? `${Up(who(mv))} ${went(mv)} с ${m.from}, и ${who(p)} на ${p.sq} остал${she(p.t) ? 'ась' : 'ся'} без защиты: ${hits}` : `${Up(who(mv))} ${went(mv)} с ${m.from} и больше не защищает ${on(p)}: ${hits}`, [h.sq, m.from]);
  if (low) return res('cheap', `${Up(on(p))} бьёт ${by(h)}, а ${who(h)} дешевле ${of(p)}`);
  if (r.free) return res('hang', `${Up(who(p))} на ${p.sq} остал${she(p.t) ? 'ась' : 'ся'} без защиты, ${hits}`);
  const n = count(Q, p.sq); return n && { ...res('weak', `${Up(on(p))} ${n.text}`, []), hits: n.hits, guards: n.guards };
}
const they = (p) => (she(p.t) ? 'она' : 'он');
// Двойной удар: одного бьёт тот, кто пошёл (near), второго (far) — тот, кому он открыл дорогу (gun). Иначе пусто
const opener = (r) => { const h = r.hit, k = r.by.findIndex((x) => x.sq !== h.to), gun = r.by[k], near = r.prey[1 - k], far = r.prey[k]; return k >= 0 && r.by[1 - k].sq === h.to && LONG.has(gun.t) && between(gun.sq, h.sq, far.sq) ? { near, far, gun } : null; };

const steps = (P, r) => { const s = begin(P, find(P, r.hit.sq + r.hit.to + (r.hit.up || ''))).slice(2).replace('шаха', 'шах').replace('хода', 'ход'); return r.at > 2 ? `${s}, ещё шах, и` : `сначала ${s}, потом`; }; // «сначала шах ферзём на a6, потом», «шах ферзём на a6, ещё шах, и»
// Что упустил: P — доска до хода, r — свой приём, который был
function saidMissed(P, r, prev) {
  const h = r.hit, p = r.prey[0], res = sign('before', h, r.prey), could = (x) => (she(x.t) ? 'могла' : 'мог');
  if (r.kind === 'take') {
    const back = prev && prev.captured && prev.to === p.sq && res('back', `Соперник взял ${WORD[prev.captured][3]}, а вы не взяли в ответ: ${on(p)} ${could(h)} взять ${by(h)}`); if (back && COST[prev.captured] >= COST[p.t]) return back; // взял мелочь и сам остался под боем — важнее, что он под боем
    if (cheaper(h, p)) return res('gain', `Не взяли ${on(p)}: ${it(p)} ${could(h)} взять ${by(h)}${r.free ? '' : `, а ${who(h)} дешевле`}`); if (r.free) return res('free', `Не взяли ${on(p)}: ${they(p)} стоял${a_(p)} без защиты, ${it(p)} ${could(h)} взять ${by(h)}`);
    const n = count(P, p.sq, 'was'); return !n ? back || (veil(P, p.sq) ? res('gain', `Не взяли ${on(p)}: ${it(p)} ${could(h)} взять ${by(h)}`) : null) : { ...res('gain', `Не взяли ${on(p)}: ${it(p)} ${n.text}`, []), hits: n.hits, guards: n.guards };
  }
  if (r.kind === 'wall') return res('missChase', `Упустили ферзя: ${begin(P, find(P, h.sq + h.to)).slice(2).replace('шаха', 'шах').replace('хода', 'ход')}, и ему пришлось бы закрыть короля собой`, [h.sq, p.sq]);
  if (r.kind === 'chase') return res('missChase', `Упустили удар: ${steps(P, r)} ${r.from === h.sq ? who(r.taker) : by({ t: r.taker.t, sq: r.from })} возьмёт ${on(p)}`, r.from === h.sq ? [h.sq] : [h.sq, r.from]);
  if (r.kind === 'pass' && !r.now && all(P).some((x) => x.from === h.sq && COST[x.got] >= 300 && hit(P, h.sq, x.to) >= 200)) return null; // она могла взять фигуру: понятнее сказать об этом
  if (r.kind === 'pass') return res('missPass', r.slow ? `${Up(on(h))} надо было вести вперёд, в ферзи` : r.now ? `Не провели пешку: ${by(h)} могла стать ферзём` : `${Up(who(h))} с ${h.sq} могла пройти в ферзи`, [h.sq], [h.sq, r.to]);
  if (r.kind === 'fork') return res('missFork', fit(...[by(h), who(h)].flatMap((x) => [' сразу', ''].map((y) => `Упустили вилку: ${x} ${could(h)} ${jump(h, 'взять', 'встать')} и напасть${y} на ${both(r.prey)}`))), [h.sq, h.to]);
  if (r.kind === 'raid') return res('missRaid', `Упустили удар: ${by(h)} ${could(h)} взять ${on(p)} и напасть на ${whom(r.prey[1])} ${r.prey[1].sq}`);
  if (r.kind === 'threat') return res('missThreat', fit(...[by(h), who(h)].map((x) => `Упустили удар: ${x} ${could(h)} ${jump(h, 'взять', 'встать')}, напасть на ${whom(p)} ${p.sq} и грозить матом`)), [h.sq, h.to]);
  if (r.kind === 'double') { const o = opener(r), go = `Упустили двойной удар: ${who(h)} ${h.got ? `брал${a_(h)} ${on({ t: h.got, sq: h.to })}` : `ш${she(h.t) ? 'ла' : 'ёл'} на ${h.to}`}`; return res('missDouble', o ? `${go} и бил${a_(h)} ${whom(o.near)} ${o.near.sq}, а ${who(o.gun)} ${o.gun.sq} — ${whom(o.far)} ${o.far.sq}` : `${go}, и под боем были сразу ${r.prey.map((x) => `${who(x)} ${x.sq}`).join(' и ')}`, o ? [h.sq, h.to, o.gun.sq] : [h.sq, h.to]); }
  if (r.kind === 'line') { const l = [`${jump(h, 'взять', 'встать')} и `, ''].map((x) => `Упустили удар: ${by(h)} ${could(h)} ${x}напасть на ${whom(p)}, а за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])} на ${r.prey[1].sq}`), t = fit(...l); return res('missLine', t, t === l[0] ? [h.sq, h.to] : [h.sq]); }
  if (r.kind === 'pin') return h.to ? res('missPin', `Упустили связку: ${by(h)} ${could(h)} связать ${whom(p)} ${p.sq}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`) : res('missPin', `${Up(who(p))} на ${p.sq} был${a_(p)} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} можно было выиграть`, [], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('missOpen', `${Up(who(r.mover))} с ${r.mover.sq} ${could(r.mover)} уйти и открыть удар: ${by(h)} бил${a_(h)} ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('missGuard', `Можно было взять ${on(r.guard)}: ${they(r.guard)} защищал${a_(r.guard)} ${on(p)}`, [r.guard.sq]);
  return res('missTrap', `${Up(on(p))} можно было поймать: напасть на н${it(p)} ${could(h)} ${by(h)}`);
}

// Чем хорош ход для подсказки: тот же приём, но впереди
function saidHint(P, r, prev) {
  const h = r.hit, p = r.prey[0], res = sign('before', h, r.prey);
  if (r.kind === 'take') {
    const back = prev && prev.captured && prev.to === p.sq && res('back', `${Up(on(p))} можно взять в ответ`, []); if (back && COST[prev.captured] >= COST[p.t]) return back; if (cheaper(h, p)) return r.free ? res('gain', `${Up(on(p))} можно взять ${WORD[h.t][4]}`) : res('gain', `${Up(on(p))} бьёт ${by(h)}, а ${who(h)} дешевле ${of(p)}`);
    if (r.free) return res('free', `${Up(who(p))} на ${p.sq} стоит без защиты, ${it(p)} можно взять`, []); const n = count(P, p.sq); return !n ? back || (veil(P, p.sq) ? res('gain', `${Up(on(p))} можно взять ${WORD[h.t][4]}`) : null) : { ...res('gain', `${Up(on(p))} можно взять: ${it(p)} ${n.text}`, []), hits: n.hits, guards: n.guards };
  }
  if (r.kind === 'wall') return res('missChase', `${Up(begin(P, find(P, h.sq + h.to)).slice(2).replace('шаха', 'шах').replace('хода', 'ход'))}, и ферзю придётся закрыть короля собой`, [h.sq, p.sq]);
  if (r.kind === 'chase') return res('missChase', `${Up(steps(P, r))} ${r.from === h.sq ? who(r.taker) : by({ t: r.taker.t, sq: r.from })} возьмёт ${on(p)}`, r.from === h.sq ? [h.sq] : [h.sq, r.from]);
  if (r.kind === 'pass') return res('missPass', r.slow ? `Пешка с ${h.sq} идёт в ферзи` : r.now ? 'Пешка станет ферзём' : `Пешка с ${h.sq} проходит в ферзи`, [h.sq], [h.sq, r.to]);
  if (r.kind === 'fork') return res('missFork', `Это вилка: ${who(h)} ${jump(h, 'берёт', 'встаёт')} и нападает сразу на ${both(r.prey)}`, [h.sq, h.to]);
  if (r.kind === 'raid') return res('missRaid', `${Up(by(h))} берёт ${on(p)} и нападает на ${whom(r.prey[1])} ${r.prey[1].sq}`);
  if (r.kind === 'threat') return res('missThreat', `${Up(who(h))} ${jump(h, 'возьмёт', 'встанет')}: нападёт на ${whom(p)} ${p.sq} и пригрозит матом на ${r.mate.to}`, [h.sq, h.to, r.mate.to]);
  if (r.kind === 'double') { const o = opener(r), go = `Двойной удар: ${who(h)} ${jump(h, 'берёт', 'идёт')}`; return res('missDouble', o ? `${go} и бьёт ${whom(o.near)} ${o.near.sq}, а ${who(o.gun)} ${o.gun.sq} — ${whom(o.far)} ${o.far.sq}` : `${go}, и под боем сразу ${r.prey.map((x) => `${who(x)} ${x.sq}`).join(' и ')}`, o ? [h.sq, h.to, o.gun.sq] : [h.sq, h.to]); }
  if (r.kind === 'line') return p.t === 'k' ? res('missLine', `${Up(who(h))} даст шах с ${h.to}: король отойдёт, а за ним ${who(r.prey[1])} на ${r.prey[1].sq}`, [h.sq, h.to]) : res('missLine', `${Up(who(h))} ${jump(h, 'возьмёт', 'встанет')} и нападёт на ${whom(p)}, а за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])} на ${r.prey[1].sq}`, [h.sq, h.to]);
  if (r.kind === 'pin') return h.to ? res('missPin', `${Up(who(h))} свяжет ${whom(p)} ${p.sq}: за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`) : res('missPin', `${Up(who(p))} на ${p.sq} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} можно выиграть`, [], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('missOpen', `${Up(who(r.mover))} уйдёт и откроет удар: ${by(h)} бьёт ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('missGuard', `${Up(on(r.guard))} стоит взять: ${they(r.guard)} защищает ${on(p)}`, [r.guard.sq]);
  return res('missTrap', `${Up(who(h))} ${h.got ? `берёт ${WORD[h.got][3]} и нападает` : 'нападёт'} на ${on(p)}: ${r.stuck ? `${to(p)} некуда уйти` : `спасти ${it(p)} нельзя`}`);
}

// ---------- мат ----------
const kingOf = (c, side) => men(c, side).find((p) => p.t === 'k').sq;
// Мат словами: соперник его ставит или свой упущен. В один и в два хода проверен перебором, дальний объявил движок, и его вариант кончается матом на доске
function fatal(P, m, Q, line, best) { const theirs = line.cp < -9000 ? saidMate(P, m, Q, line) : null, ours = best.cp > 9000 && line.cp < 9000 ? saidMyMate(P, best) : null; return theirs && theirs.kind !== 'mateN' ? theirs : ours && ours.kind !== 'missMateN' ? ours : theirs || ours; }
const inN = (cp) => Math.round((10000 - Math.abs(cp)) / 10); // мат в стольких ходах, как его пишет Engine
const begin = (c, x) => { const chk = play(c, x, () => c.isCheck()), own = chk && play(c, x, () => c.attackers(men(c, c.turn()).find((p) => p.t === 'k').sq, other(c.turn())).includes(x.to)); return x.t === 'k' && Math.abs(X(x.from) - X(x.to)) === 2 ? `с рокировки${chk ? ' с шахом' : ''}` : `с ${own ? 'шаха' : 'хода'} ${x.up ? `новым ${WORD[x.up][4]}` : WORD[x.t][4]} на ${x.to}${chk && !own ? ' с шахом' : ''}`; }; // начнёт «с шаха ферзём на h6», «с хода пешкой на h7»; шах дал тот, кто стоял сзади, — «с хода конём на c6 с шахом»
function saidMate(P, m, Q, line) { // соперник ставит мат после хода m
  const x = find(Q, line.pv[1]); if (!x) return null; const h = { t: x.t, sq: x.from }, me = P.turn(), k = kingOf(Q, me), n = Math.max(1, inN(line.cp)), res = (kind, text, more = []) => ({ kind, text, from: x.to, by: h.sq, squares: [...new Set([...(/корол/i.test(text) ? [k] : []), h.sq, x.to, ...more])], on: 'after' });
  const home = me === 'w' ? '1' : '8', up = me === 'w' ? '2' : '7', lock = [-1, 0, 1].map((i) => String.fromCharCode(k.charCodeAt(0) + i)).filter((f) => f >= 'a' && f <= 'h').map((f) => Q.get(f + up)); // свои пешки перед королём
  const shut = k[1] === home && x.to[1] === home && (x.up || x.t === 'r' || x.t === 'q') && lock.every((p) => p && p.color === me && p.type === 'p');
  if (mates(Q, line.pv[1], 1, { n: 99 })) {
    const end = x.got && x.to !== m.to ? `берёт ${on({ t: x.got, sq: x.to })} и ставит мат` : `ставит мат на ${x.to}`, came = { t: m.up || m.t }; // мат взятием: сказать, кого берут
    if (shut) return res('back-rank', `Король заперт своими пешками: ${by(h)} ${x.got ? `берёт ${on({ t: x.got, sq: x.to })} и ставит мат` : end}`); const F = flip(P), y = F && find(F, line.pv[1]);
    if (y && play(F, y, () => F.isCheckmate())) return res('mate1', `${Up(by(h))} уже грозил${a_(h)} матом на ${x.to}, а король остался без защиты`);
    return m.t === 'k' ? res('mate1', `Король встал на ${k}, и теперь ${by(h)} ${end}`) : x.to === m.to ? res('mate1', `${Up(who(came))} встал${a_(came)} на ${m.to}, а ${by(h)} берёт ${it(came)} и ставит мат`) : res('mate1', `${Up(who({ t: m.t }))} ${went({ t: m.t })} с ${m.from}, и теперь ${by(h)} ${end}`, [m.from]);
  }
  if (n === 2 && mates(Q, line.pv[1], 2, { n: 6000 })) return shut ? res('back-rank', `Король заперт своими пешками: ${by(h)} даст шах на ${x.to}, а потом мат`) : res('mate2', `Теперь короля не спасти: мат в два хода, соперник начнёт ${begin(Q, x)}`);
  return n > 1 && run(Q, line.pv.slice(1), 60).mate ? res('mateN', `Теперь мата не избежать: ${x.got || x.up ? `сначала с${reply(Q, x).slice(1)}` : `соперник начнёт ${begin(Q, x)}`}`) : null;
}
function saidMyMate(P, best, hint) { // свой мат
  const x = find(P, best.pv[0]); if (!x) return null; const h = { t: x.t, sq: x.from }, k = kingOf(P, other(P.turn())), n = Math.max(1, inN(best.cp)), res = (kind, text, squares) => ({ kind, text, from: x.to, by: h.sq, squares, on: 'before' }), go = [h.sq, x.to];
  if (mates(P, best.pv[0], 1, { n: 99 })) return hint ? res('missMate1', 'Это мат: королю шах, и уйти некуда', [k]) : res('missMate1', `Здесь был мат в один ход: его ставил${a_(h)} ${by(h)} на ${x.to}`, go);
  if (n === 2 && mates(P, best.pv[0], 2, { n: 6000 })) return hint ? res('missMate2', `Отсюда мат в два хода, начинает ${by(h)}`, [h.sq]) : res('missMate2', `Здесь был мат в два хода: начать надо было ${begin(P, x)}`, go);
  return n > 1 && run(P, best.pv, 60).mate ? hint ? res('missMateN', `Король соперника пойман: дело идёт к мату, начинает ${by(h)}`, [k, h.sq]) : res('missMateN', fit(`Упустили мат: король соперника был пойман, начать надо было ${begin(P, x)}`, `Упустили мат: начать надо было ${begin(P, x)}`), [k, ...go]) : null;
}

const dative = (p) => (p.t === 'k' ? 'королю' : `${WORD[p.t][2]} ${p.sq}`);
// Чем грозила вилкой фигура с клетки from: ходит её сторона. Названных после вилки не спасти, а сейчас они не под боем
function menace(c, from) {
  let r = null; const me = c.turn(), old = men(c, other(me)).filter((p) => p.t !== 'k' && swap(c, p.sq) >= 80).map((p) => p.sq); for (const x of all(c)) if (x.from === from && !x.up) { const w = play(c, x, () => {
    const q = flip(c), l = men(c, c.turn()).filter((p) => c.attackers(p.sq, me).includes(x.to) && (p.t === 'k' || (q && hit(q, x.to, p.sq) >= 80) || (!q && p.t !== 'p'))).sort((p, k) => (COST[k.t] || 5000) - (COST[p.t] || 5000)).slice(0, 2);
    if (l.length < 2 || l.some((p) => p.t === 'p' || old.includes(p.sq))) return null; return { v: Math.min(sure(c, l.filter((p) => p.t !== 'k').map((p) => p.sq), 1, [x.to]), Math.max(...l.map((p) => COST[p.t]))), to: x.to, prey: l }; }); if (w && w.v >= 200 && (!r || w.v > r.v)) r = w; }
  return r;
}
// Просто хороший ход: спасает, защищает от мата, прячет короля. pv — вариант: ушли с шахом, а потом берём то, что и так стояло под боем
function saidCalm(P, a, pv, fork = null) { // v — сколько стоит то, что он спасает; fork — тем же ходом нападает на двоих
  const me = P.turn(), foe = other(me), F = flip(P), h = { t: a.t, sq: a.from }, res = (kind, text, from, by_, more = [a.from], v = 0) => ({ v, kind, text, from, by: by_, squares: [...new Set([from, by_, ...more])], on: 'before' });
  if (F && !P.isCheck()) {
    const threat = all(F).find((x) => play(F, x, () => F.isCheckmate())), k = kingOf(P, me), after = play(P, a, () => all(P).some((x) => play(P, x, () => P.isCheckmate()))) || (threat && play(P, a, () => P.isCheck() && all(P).some((x) => play(P, x, () => { const q = flip(P), y = q && find(q, threat.from + threat.to + threat.up); return !!y && play(q, y, () => q.isCheckmate()); })))); // шах лишь откладывает мат
    if (threat && !after) return res('stopMate', `${Up(by({ t: threat.t, sq: threat.from }))} грозит матом на ${threat.to}, этот ход спасает короля`, threat.to, threat.from, [k], 1e4);
    const pawn = men(F, foe).find((p) => p.t === 'p' && Math.abs(Y(p.sq) - (foe === 'w' ? 7 : 0)) < 4 && runs(F, p.sq, { n: 3000 }) && play(P, a, () => runs(P, p.sq, { n: 3000 })) === false); // без этого хода она прошла бы
    if (pawn && !after && a.to === pawn.sq) return res('stopPass', `${Up(who(h))} берёт ${on(pawn)}: иначе она прошла бы в ферзи`, pawn.sq, a.from, [a.from], 800);
    const way = pawn && [1, 2, 3, 4].map((i) => pawn.sq[0] + (+pawn.sq[1] + (foe === 'w' ? i : -i))).filter((z) => /[1-8]$/.test(z) && z.length < 3).concat(pawn.sq); // стережёт сама: стоит на пути или бьёт его
    if (pawn && !after && play(P, a, () => way.some((z) => z === a.to || P.attackers(z, me).includes(a.to)))) return { ...res('stopPass', `${Up(who(h))} не пускает в ферзи ${on(pawn)}`, a.to, a.from, [], 800), squares: [a.from, pawn.sq] };
    const need = men(P, me).filter((p) => p.t !== 'k').map((p) => ({ ...p, v: swap(F, p.sq) })).filter((p) => p.v >= 80).sort((x, y) => y.v - x.v)[0]; // кто под боем
    // взяли того, кто сам грозил большим, чем стоит: превратиться или поставить вилку
    const prize0 = a.got && { t: a.got, sq: a.to }, that = prize0 && (she(a.got) ? 'та' : 'тот'), rush = a.got === 'p' && all(F).some((x) => x.from === a.to && x.up === 'q'), snare = prize0 && !after && !rush ? menace(F, a.to) : null, dative_ = snare && snare.prey.map(dative).join(' и ');
    if (rush && !after && !(need && need.v > 400 && !(F.attackers(need.sq, foe).length === 1 && F.attackers(need.sq, foe)[0] === a.to))) return { ...res('stopPass', `${Up(who(h))} берёт ${on(prize0)}: той оставался один шаг до ферзя`, a.to, a.from, [a.from], 400), eat: true };
    if (snare && snare.v >= COST[a.got] + 80 && !(need && need.v >= snare.v)) return { ...res('stopFork', `${Up(who(h))} берёт ${on(prize0)}: ${that} грозил${a_(prize0)} вилкой с ${snare.to} — ${dative_}`, a.to, a.from, [a.from, snare.to, ...snare.prey.map((p) => p.sq)], snare.v), eat: true, need: snare.prey.find((p) => p.t !== 'k').sq };
    const pay = play(P, a, () => settle(P)), clash = need && a.got && need.sq !== a.from && F.attackers(need.sq, foe).includes(a.to) ? worth(a) : 0; // взяли того, кто бил, и нас взяли в ответ — размен
    const flees = need && need.sq === a.from && need.v >= 200 && a.got && play(P, a, () => swap(P, a.to)) < 80; // ушла из-под боя со взятием и стоит спокойно: остальное фраза не обещает
    if (need && !after && (flees || pay - clash < Math.max(80, need.v * .3))) { // после хода терять нечего; чем именно он помог — только если видно на доске
      const z = need.sq, foes = F.attackers(z, foe).filter((q) => hit(F, q, z) >= 80).map((q) => ({ t: F.get(q).type, sq: q })), by_ = foes[0] || h, castle = a.t === 'k' && Math.abs(X(a.from) - X(a.to)) === 2, left = play(P, a, () => foes.filter((q) => q.sq !== a.to && P.attackers(z, foe).includes(q.sq)));
      const save = (text, from, by_, eat = false) => ({ ...res('save', text, from, by_, [a.from], need.v), eat, need: z }), eat = foes.find((q) => q.sq === a.to);
      if (foes.length && z === a.from) {
        if (eat) return save(`${Up(who(need))} берёт ${whom(eat)}, котор${she(eat.t) ? 'ая' : 'ый'} на н${it(need)} напал${a_(eat)}`, eat.sq, z, true);
        const chk = play(P, a, () => P.isCheck()), y = chk && !a.got && run(P, pv, 3).s[2], first = `${Up(by(by_))} бьёт ${on(need)}: ${they(need)}`, check = chk ? ' с шахом' : '', prize_ = a.got && on({ t: a.got, sq: a.to }), go = (t, more = [], from = a.to, by__ = z) => ({ ...save(t, from, by__), squares: [...new Set([z, by_.sq, ...more])] });
        const aim = !chk && play(P, a, () => { const q = flip(P), x = q && all(q).find((x) => x.from === a.to && play(q, x, () => q.isCheckmate())); return x ? x.to : ''; }); // ушла и сама грозит матом
        if (fork && fork.hit.sq === z) return go(fit(...[on(need), whom(need)].flatMap((x) => [' сразу', ''].map((q) => `${Up(by(by_))} бьёт ${x}: ${they(need)} ${a.got ? `берёт ${prize_}` : `уходит на ${a.to}`} и нападает${q} на ${both(fork.prey)}`))), [a.to, ...fork.prey.map((p) => p.sq)]);
        if (y && y.got && y.from !== a.to && y.to !== a.to && hit(P, y.from, y.to) >= 80 && play(P, a, () => sure(P, [y.to])) >= 80) return go(`${first} уходит с шахом, потом ${by({ t: y.t, sq: y.from })} возьмёт ${on({ t: y.got, sq: y.to })}`, [y.from, y.to], y.to, y.from);
        if (aim) return go(`${first} ${a.got ? `берёт ${prize_}` : `уходит на ${a.to}`} и грозит матом на ${aim}`, [a.to, aim]);
        return a.got ? go(`${first} уходит${check} и берёт ${prize_}`, [a.to]) : go(`${first} уходит${check || ' из-под боя'}`, [], z, by_.sq);
      }
      if (eat && !left.length) return save(`${Up(who(h))} берёт ${whom(eat)}, котор${she(eat.t) ? 'ая' : 'ый'} бил${a_(eat)} ${on(need)}`, z, eat.sq, true);
      const go = `${by(h)} встаёт на ${a.to} и`, shown = (text, q) => ({ ...save(text, z, q.sq), squares: [z, q.sq, a.from, a.to] });
      const shut = foes.find((q) => LONG.has(q.t) && between(q.sq, a.to, z)); if (shut && !a.got && !left.length && !play(P, a, () => all(P).some((x) => x.got && !P.get(x.to)))) return shown(`${Up(by(shut))} бьёт ${on(need)}: ${go} закрывает дорогу`, shut);
      if (left.length && !castle && !P.attackers(z, me).includes(a.from) && play(P, a, () => P.attackers(z, me).includes(a.to))) return a.got ? { ...res('save', `${Up(by(h))} берёт ${on({ t: a.got, sq: a.to })} и защищает ${on(need)}`, a.to, a.from, [z], need.v), need: z } : shown(`${Up(by(left[0]))} бьёт ${on(need)}: ${go} защищает ${it(need)}`, left[0]);
    }
  }
  if (a.t === 'k' && Math.abs(X(a.from) - X(a.to)) === 2) return res('castle', 'Рокировка прячет короля и выводит ладью', a.from, a.from);
  return null;
}

// Чем грозил соперник, если бы ход пропустили: вилка из его варианта pv, которой после хода a уже нет
function loom(P, a, F, pv, cp) {
  if (play(P, a, () => P.isCheck())) return null; // шах вилку лишь откладывает
  for (const r of tricks(F, pv, 0, 0, [], false, true, cp)) if (r.kind === 'fork' && a.to !== r.hit.sq) {
    const h = r.hit, l = r.prey.filter((p) => p.t !== 'k'); if (l.some((p) => p.t === 'p')) continue; const gone = play(P, a, () => { const y = find(P, h.sq + h.to); return !y || play(P, y, () => sure(P, l.map((p) => (p.sq === a.from ? a.to : p.sq)), 1, [h.to])) < 80; }), text = `${Up(by(h))} грозит вилкой с ${h.to} — ${r.prey.map(dative).join(' и ')}: этот ход её не допускает`;
    if (gone && text.length <= MAX) return { kind: 'stopFork', text, from: h.to, by: h.sq, squares: [h.sq, h.to, ...r.prey.map((p) => p.sq)], on: 'before', need: l[0].sq };
  } return null;
}

// ---------- что будет дальше ----------
const still = (c) => !c.isCheck() && settle(c) < 80 && !all(c).some((x) => x.up === 'q' && play(c, x, () => swap(c, x.to)) < 800); // спокойно: ни шаха, ни выгодного взятия, ни превращения у того, чей ход
// Фигуры по ходу варианта глазами того, кто ходит первым: k — сколько полуходов сыграно, net — насколько больше стало, d — каких фигур, calm — спокойно ли
function walk(fen, pv, n) {
  const c = new Chess(fen), me = c.turn(), count = () => { const s = {}; for (const p of c.board().flat()) if (p && p.type !== 'k') s[p.color + p.type] = (s[p.color + p.type] || 0) + 1; return s; }, a = count(), out = [];
  for (const u of pv.slice(0, n)) {
    const x = find(c, u); if (!x) break; c._makeMove(x.m); const z = count(), d = {}, more = (k) => (z[k] || 0) - (a[k] || 0); let net = 0; for (const t of 'pnbrq') { d[t] = more(me + t) - more(other(me) + t); net += d[t] * COST[t]; }
    out.push({ k: out.length + 1, net, d, new: 'nbrq'.split('').some((t) => more(me + t) > 0) ? 'me' : more(other(me) + 'q') > 0 ? 'foe' : '', mate: c.isCheckmate(), calm: still(c) });
  } return out;
}
const MANY = { p: 'пешек', n: 'коней', b: 'слонов', r: 'ладей', q: 'ферзей' }, much = (t, n, f) => (n === 1 ? WORD[t][f] : f === 1 || (f === 3 && !she(t)) ? `${['двух', 'трёх', 'четырёх'][n - 2]} ${MANY[t]}` : `${[she(t) ? 'две' : 'два', 'три', 'четыре'][n - 2]} ${WORD[t][1]}`), row = (l) => l.join(', ').replace(/, ([^,]*)$/, ' и $1'); // f: 0 — кто, 1 — без кого, 3 — за кого
// Размен словами: «у вас ладья и конь за ферзя», «вы останетесь без слона». Конь и слон стоят поровну
function trade(x) {
  if (x.new === 'me') return ''; if (x.new === 'foe') return 'у соперника будет новый ферзь'; const d = { ...x.d }; if (d.n * d.b < 0) { const k = Math.min(Math.abs(d.n), Math.abs(d.b)), g = Math.sign(d.n); d.n -= g * k; d.b += g * k; }
  const sum = (g, l = 'pnbrq') => l.split('').reduce((v, t) => v + Math.max(0, d[t] * g) * COST[t], 0), types = () => 'pnbrq'.split('').filter((t) => d[t]).length, low = sum(-1) - sum(1);
  if (types() > 2 && sum(-1, 'nbrq') && Math.abs(d.p) * 100 <= low * (d.p < 0 ? .5 : .35)) d.p = 0; if (types() > 2 && sum(1) * 3 <= sum(-1)) for (const t of 'pnbrq') d[t] = Math.min(0, d[t]); // «конь за ферзя, ладью и пешку» не разобрать: мелочь рядом с крупным не называем
  if (types() > 2) return ''; // три разные фигуры в одной фразе не разобрать
  const of_ = (g, f) => 'qrbnp'.split('').filter((t) => d[t] * g > 0).map((t) => (Math.abs(d[t]) > 4 ? '' : much(t, Math.abs(d[t]), f))), got = of_(1, 0), lost = of_(-1, got.length ? 3 : 1); if (!lost.length || lost.concat(got).includes('')) return '';
  return got.length ? `у вас ${row(got)} за ${row(lost)}` : `вы останетесь без ${row(lost)}`;
}
// На кого этим ходом напали: фигуру дороже пешки раньше взять было нельзя, а дальше в варианте её берут или уводят
function near(c, x, pv) {
  const me = c.turn(), hers = (z) => pv.slice(2, 8).some((u, i) => (i % 2 ? u.slice(2, 4) === z : !i && u.slice(0, 2) === z)), c0 = men(c, other(me)).map((p) => p.sq).filter((z) => hit(c, x.from, z) >= 80);
  return play(c, x, () => { const a = flip(c); return a && men(a, other(me)).filter((p) => p.t !== 'p' && p.t !== 'k' && hers(p.sq) && !(c0.includes(p.sq)) && a.attackers(p.sq, me).includes(x.to) && hit(a, x.to, p.sq) >= 200).sort((p, q) => COST[q.t] - COST[p.t])[0]; }) || null;
}
// Только ход соперника: чем и куда
const stride = (c, x) => `Соперник ответит ${x.t === 'k' && Math.abs(X(x.from) - X(x.to)) === 2 ? 'рокировкой' : `${WORD[x.t][4]} на ${x.to}`}${play(c, x, () => (c.isCheckmate() ? ' и поставит мат' : c.isCheck() ? ' с шахом' : ''))}`;
// Ответ соперника словами: кого берёт, чем ходит и куда
function reply(c, x, was = '', next = '', pv = []) { // was — куда только что взял сам игрок, next — его следующий ход: «возьмёт в ответ» и «разменяет» — не то же, что «отдали»
  const chk = play(c, x, () => (c.isCheckmate() ? ' и поставит мат' : c.isCheck() ? ' с шахом' : '')), z = x.got && !c.get(x.to) ? x.to[0] + x.from[1] : x.to; // z — взятая на проходе стоит не там, куда приходит пешка
  if (x.got && x.got !== 'p' && x.got === x.t && next.slice(2, 4) === x.to) return `Соперник разменяет ${{ n: 'коней', b: 'слонов', r: 'ладьи', q: 'ферзей' }[x.t]} на ${x.to}${chk}`;
  if (x.got) return `Соперник возьмёт ${was === x.to ? 'в ответ ' : ''}${on({ t: x.got, sq: z })} ${WORD[x.t][4]}${chk}`; if (x.up) return `Соперник проведёт пешку в ${{ q: 'ферзи', r: 'ладьи', b: 'слоны', n: 'кони' }[x.up]} на ${x.to}${chk}`;
  const p = !chk && near(c, x, pv);
  return `${stride(c, x)}${p ? ` и нападёт на ${whom(p)} ${p.sq}` : ''}`;
}
// Причина не доказана: говорим только ход соперника. Больше — если потеря названа: что он берёт (размен поровну — не потеря), чего не хватит к спокойному концу варианта (а при лучшем ходе хватало), или напал на фигуру, а ей некуда уйти: её ходы перебраны все.
// «Нападёт на ферзя» без потери не говорим: фигура уйдёт, а пропадёт другая (чтение 60f). queen — в ответе замешан ферзь: от этого зависит выбор причины (weak)
function tale(fen, Q, line, best, till = 9) { // till — потерю ищем раньше этого полухода: дальше движок её не подтвердил
  const u = line.pv[1], x = u && find(Q, u); if (!x) return null; const B0 = new Chess(fen), mine = find(B0, line.pv[0]), first = reply(Q, x, mine && mine.got ? mine.to : '', line.pv[2]), even_ = /разменяет/.test(first);
  const calm = walk(fen, line.pv, 12).filter((w) => w.calm && w.k > 1), last = calm.filter((w) => w.k < till).pop(), end = last && calm.find((w) => w.k < till && Math.abs(w.net - last.net) <= 50 && calm.every((x) => x.k < w.k || x.net <= w.net + 50)), B = walk(fen, best.pv, 8), b = B.filter((w) => w.calm).pop() || B[B.length - 1];
  const top = end && 'qrbnp'.split('').find((t) => end.d[t] < 0), big = even_ ? 80 : Math.max(80, .25 * (cut(best.cp) - cut(line.cp))), said = end && end.net <= -big && b && b.net >= end.net + big && (end.new || !top || top === x.got || b.d[top] > end.d[top] || b.net >= end.net + 400) && trade(end), n = end ? end.k >> 1 : 0; // пешка там, где пропала партия, — не о главном; самая дорогая (top) пропала бы и так — тоже, если не за что-то: там ферзь за ладью, здесь даром — это причина
  const twice = said && x.got && said === `вы останетесь без ${WORD[x.got][1]}`, own = said && x.got && x.got !== 'p' && said.endsWith(` за ${WORD[x.got][3]}`), gain_ = own && said.slice(6, -` за ${WORD[x.got][3]}`.length), full_ = said && (own ? `${first}, а у вас за ${she(x.got) ? 'неё' : 'него'} буд${/^(дв|тр|четыре)| и /.test(gain_) ? 'ут' : 'ет'} только ${gain_}` : x.got ? fit(...[first, first.replace('в ответ ', '')].flatMap((t) => [`${t}, а в итоге ${said}`, `${t}, потом ${said}`])) : `${first}, и ${n > 1 ? `через ${['два', 'три', 'четыре'][n - 2]} хода ` : ''}${said}`), told = said && (twice || full_.length <= MAX); // twice — эту фигуру уже назвали, own — за неё что-то взяли
  const bare = !told && till > 0 && x.got && u === best.pv[1] && (best.pv[2] || '').slice(2, 4) === x.to && !play(Q, x, () => all(Q).some((y) => y.to === x.to)); // то же взятие есть и при лучшем ходе, но там берут в ответ
  const p = !x.got && !x.up && !/ с шахом|рокировкой/.test(first) && near(Q, x, line.pv), from = p && (p.sq === mine.to ? mine.from : p.sq), L = p ? run(B0, line.pv) : null, j = p ? L.s.findIndex((y, i) => i > 2 && i < 7 && i % 2 && y.got === p.t && y.src === x.from && (y.o || y.to) === from) : -1, then = j > 0 && walk(fen, line.pv, 12)[j];
  const grip = !!then && j + 1 < till && chain(L.s, j) >= COST[p.t] * .6 && then.net <= -COST[p.t] * .6 && b && b.net >= then.net + 150 && !(told && COST[top] > COST[p.t]); // ответом напал на фигуру и дальше забрал её даром
  if (grip) { const stuck = play(Q, x, () => all(Q).filter((y) => y.from === p.sq).every((y) => play(Q, y, () => swap(Q, y.to) - worth(y)) >= 80)), text = `${Up(who(x))} соперника ${x.t === 'p' ? 'пойдёт' : 'встанет'} на ${x.to}${stuck ? ` и нападёт на ${whom(p)} ${p.sq}, а ${she(p.t) ? 'той' : 'тому'} некуда уйти` : `, нападёт на ${whom(p)} ${p.sq} и потом заберёт ${she(p.t) ? 'её' : 'его'}`}`; if (text.length <= MAX) return { x, queen: queen_(text), cost: COST[p.t], ...(stuck ? { text, k: j + 1, need: p.sq === mine.to ? mine.from : p.sq } : { text: stride(Q, x), k: 0 }) }; }
  const text = told && !twice ? full_ : bare ? `${first}, а взять в ответ нечем` : told || x.got ? first : reply(Q, x, '', '', line.pv), flat = x.got && ((mine.got && mine.to === x.to && COST[x.got] - COST[mine.got] <= 50) || ((line.pv[2] || '').slice(2, 4) === x.to && COST[x.got] - COST[x.t] <= 50)); // flat — берёт он то, что вы уже взяли или тут же отобьёте: размен поровну
  const only = (!x.got && !x.up && !(told && !twice)) || (flat && !(told && !twice)); // потеря не названа: остаётся один ход
  return { x, queen: queen_(text), text: only ? stride(Q, x) : text, k: told && !only ? end.k : 0, cost: said ? Math.max(0, ...'pnbrq'.split('').filter((t) => end.d[t] < 0).map((t) => COST[t])) : 0, ...(only ? {} : told ? { net: end.net } : bare ? { need: x.to === mine.to ? mine.from : x.to } : {}) }; // cost — самая дорогая из потерянных фигур; need и net — что потеряно: эту потерю проверяет holds
}
const queen_ = (text) => /ферз[яе]/.test(text.replace(/ ферзём/g, ''));
const MAX = 84; // длиннее фраза не помещается в три строки на телефоне
const SHOW = 5, FAR = 7; // столько полуходов варианта вместе с самим ходом показываем статуями, не больше; FAR — когда причина не доказана: «через три хода» досматриваем до потери
// Сколько полуходов варианта проиграть: до спокойной доски, где видна выгода (up — своя, иначе соперника); варианта нет — 0
export function reel(fen, pv, up = false) {
  const w = walk(fen, pv, 8); if (w.length < 2) return 0; const l = w.filter((x) => x.k > 1 && x.k <= SHOW), end = w.filter((x) => x.calm).pop(), seen = (x) => (up ? x.net >= 80 : x.net <= -80), last = (f) => l.filter(f).pop(), x = l.find((y) => y.mate) || l.find((y) => y.calm && seen(y) && Math.abs(y.net - end.net) <= 50) || l.find((y) => y.calm && seen(y)) || last(seen) || last((y) => y.calm) || l[l.length - 1]; return x.k;
}

// ---------- одна функция на двоих ----------
const line_ = (l) => ({ cp: l.cp, pv: l.pv && l.pv.length ? l.pv : [l.uci] });
const cut = (cp) => Math.max(-1000, Math.min(1000, cp));
// Почему ход таков. line — вариант движка, pv[0] — сам ход, cp — оценка глазами того, кто ходит.
// Без best — чем ход хорош (подсказка); сказать нечего — null. С best (лучший вариант из той же позиции) — чем он плох; не доказано — вид 'edge'. plain — без догадок, сразу 'edge'; wait — 0: говорить только о первом же ответе соперника. prev — прошлый ход соперника, как в chess.history({ verbose: true }): взятие в ответ называется иначе. only — '-', если только этот ответ соперника и наказывает, '+', если держал только лучший ход: тогда и малое взятие объясняет всю потерю.
// → { kind, text, by, from — стрелка: кто ходит и куда (взятие, мат, клетка, где встанет); равны — стрелки нет, squares — только фигуры и клетки из текста, on: 'before' | 'after' — на доске до хода или после него }
// При words: false — только мат, который ставят после хода или упустили, а без best — ничего: подсказка в партии причин не называет
export function why(fen, line, { best = null, prev = null, plain = false, wait = 4, only = '', words = WORDS } = {}) {
  if (!words && !best) return null; let P; try { P = new Chess(fen); } catch (e) { return null; } line = line_(line); const m = find(P, line.pv[0]); if (!m) return null;
  if (!words) { const Q = new Chess(fen); Q._makeMove(m.m); const w = all(Q).length ? fatal(P, m, Q, line, line_(best)) : null; return w && clean(w); }
  if (best) { const C = causes(fen, line, { best, prev, wait, only }); if (!C) return null; if (!plain) for (const x of [...C.list.filter((x) => x.must || (full(x) >= C.need && !x.twin && !x.calm)), ...C.list.filter((x) => weak(C, x) && !x.calm)]) { const w = x.say(), d = w && doom(fen, w, !!x.own, line, line_(best)); if (d && mute(d, false)) break; if (d) return clean(d); } return clean(C.edge()); }
  const l = hints(P, m, line, prev); return l.length && !mute(l[0], true) ? clean(l[0]) : null;
}
// Чем хорош ход m: всё, что доказано на доске, от главного к второстепенному. Без движка говорим первое, в разборе — первое, что прошло проверку holds
function hints(P, m, line, prev) {
  const mate = line.cp > 9000 && saidMyMate(P, line, true); if (mate) return [mate];
  const R = run(P, line.pv, 8), big = Math.min(R.end, prize(R.s, 0)) * .6, pay = play(P, m, () => settle(P)), paid = play(P, m, () => swap(P, m.to)), l = []; let t = null, v = 0; // big — выигрыш крупнее того, что можем назвать; pay — что соперник возьмёт в ответ: «возьмите пешку», когда под боем ладья, — не совет
  const T = tricks(P, line.pv, 0, 0, [], false, true, line.cp), forks = T.find((x) => x.kind === 'fork'); const soon = (x) => x.kind === 'pass' && !x.now && T.some((y) => y.kind === 'take' && COST[y.prey[0].t] >= 500); // этим ходом берут ладью или ферзя, а пешка пройдёт потом
  for (const x of T) { const w = !soon(x) && (x.v >= big || T.some(soon)) && (x.v >= pay - 50 || (x.kind === 'take' && pay <= paid + 50)) && saidHint(P, x, prev); if (w && !t) { t = w; v = x.v; } if (w) l.push(w); }
  const u = saidCalm(P, m.got && !P.get(m.to) ? { ...m, got: '' } : m, line.pv, forks), first = u && (!t || u.v >= 2 * v || (u.eat && u.v > v) || (u.kind === 'stopPass' && t.kind === 'missPass' && !T.some((x) => x.kind === 'pass' && x.now)) || (u.kind === 'save' && u.v >= 200 && u.v >= COST[m.got] * .6 && /уходит( с шахом)? и берёт /.test(u.text) && /^(free|cheap|gain|back)$/.test(t.kind))); // что он выигрывает — раньше, чем что спасает, если это не мелочь рядом
  const F = t && flip(P), risk = F ? Math.max(0, ...men(P, P.turn()).filter((p) => p.t !== 'k').map((p) => swap(F, p.sq))) : 0; // под боем стояло куда более дорогое, а как ход его спасает, не сказать: промолчим
  return risk > 2 * v ? (first ? [u] : []) : first ? [u, ...l] : u ? [...l, u] : l;
}
// ---------- главная ли это причина ----------
// Виды причин, о которых молчим: '-вид' — в причине ошибки, '+вид' — в словах о лучшем ходе, '-вид:p' — только если речь о пешке. Вид, где чужие глаза нашли ошибки, выключается одной строкой
// Выбор причины от этого не меняется: главной вышла выключенная — следующую по списку не берём, остаётся ответ соперника, а у лучшего хода — ничего
export const OFF = new Set(['-unguard', '-left:p', '+free']);
const mute = (w, hint) => [w.kind, `${w.kind}:${w.t}`].some((k) => OFF.has((hint ? '+' : '-') + k)), PROVEN = /^(mate|missMate|back-rank|stale|repeat|stopMate)/; // мат проверен перебором
// Случается ли названное и при другом ходе? pv → [сколько на этом теряют (для «не взяли» и добычи лучшего хода, gains, — берут), сделан ли тот самый удар]
const gains = (w, hint) => (hint ? !/^(save|stop)/.test(w.kind) : w.on === 'before' && w.kind !== 'leftFoe');
function seen(P, w, m, hint) {
  const own = gains(w, hint), side = own ? other(P.turn()) : P.turn(), turn = own ? 0 : 1, was = (z) => (!hint && z === m.to ? m.from : z), S = (pv) => run(P, pv, 12).s, its = (z, c, t) => { const p = P.get(z); return !!p && p.color === c && (t ? p.type === t : p.type !== 'k'); }, yes = (b) => [b ? 1 : 0, b];
  if (w.net !== undefined) return (pv) => yes((walk(P.fen(), pv, 12).filter((x) => x.calm).pop() || { net: 0 }).net <= w.net + 80);
  if (w.kind === 'castle') return (pv) => yes(hint ? S(pv).some((y, i) => !(i % 2) && i < 6 && y.t === 'k' && Math.abs(X(y.from) - X(y.to)) === 2) : pv[0].slice(0, 2) === m.from || P.get(pv[0].slice(0, 2)).type === 'k');
  if (/pass$/i.test(w.kind)) { const z = w.kind === 'stopPass' ? w.squares.find((q) => its(q, other(P.turn()), 'p')) : w.by; return Object.assign((pv) => yes(S(pv).some((y, i) => i % 2 === turn && y.up === 'q' && (own || y.src === z) && !y.eaten)), { safe: (x) => x.to === z || play(P, x, () => !P.isCheck() && runs(P, z, { n: 3000 }) === false && !all(P).some((y) => y.from === z && y.got && hit(P, z, y.to) >= 200)) }); }
  const taken = (s, z) => Math.max(0, ...s.map((y, i) => (i % 2 !== turn || i > 7 || !y.got || (y.o || y.to) !== z ? 0 : Math.max(y.eaten ? 0 : COST[y.got], chain(s, i)) - (i && s[i - 1].to === y.to ? COST[s[i - 1].got] || 0 : 0))));
  const one = w.need || (/^(into|trade|left|unguard|hang|open|cheap|weak|both|free|back|gain)$/.test(w.kind) ? was(w.from) : ''), prey = one ? [one] : w.squares.map(was).filter((z) => z !== w.by && its(z, side));
  return Object.assign((pv) => { const s = S(pv); return [Math.max(0, ...prey.map((z) => taken(s, z))), !one && w.kind !== 'chase' && s.some((y, i) => i < 6 && i % 2 === turn && y.src === w.by && y.to === w.from)]; }, { safe: (x) => { // по доске этот ход спасает: названную больше не взять, а удара нет или он не страшен; шах лишь откладывает
    const now = (z) => (z === x.from ? x.to : z); return play(P, x, () => { if (P.isCheck()) return false; if (one) return swap(P, now(one)) < 80; const y = find(P, w.by + w.from); return !y || play(P, y, () => sure(P, prey.map(now), 1, [w.from])) < 80; });
  } });
}
// Названо «конь был под боем» — берём другой ход, при котором коня не теряют. Он почти так же плох, как сделанный, — дело не в коне. Названо «не взяли» или «можно взять» — берём ход, который не берёт: он почти так же хорош — тоже не то.
// ask(ходы) — лучшие из этих ходов, глазами того, кто ходит: [{ uci, cp, pv }]; a — лучший ход, l — сделанный, оба с вариантом
const HOLD = 5000; // сколько мс на партию может занять эта проверка; вышло время — о причине молчим
const SAVES = .4, WORKS = .6; // доля потерянных шансов, которую другой ход возвращает: подобраны по отметкам читателя, docs/razbor.md
async function holds(P, w, m, hint, a, l, ask) {
  const ok = await holds_(P, w, m, hint, a, l, ask); if (!ok || ok > 1 || !hint || !/ уходит/.test(w.text) || PROVEN.test(w.kind)) return !!ok;
  // «Он уходит из-под боя», а двух хороших отступлений нет — посмотрим ходы других фигур: почти не хуже и с этой потерей — дело не в ней
  const z0 = chance(l.cp), all_ = all(P).filter((x) => x.from !== m.from).map((x) => x.from + x.to + x.up), r = all_.length ? await ask(all_) : [], f = seen(P, w, m, hint), cost = f(l.pv)[0]; if (!r) return false;
  for (const x of r) { const c = (chance(x.cp) - z0) / Math.max(1, chance(a.cp) - z0); if (c <= WORKS) break; return f(x.pv)[0] < Math.max(1, cost * .7); } return true;
}
async function holds_(P, w, m, hint, a, l, ask) {
  if (PROVEN.test(w.kind) || (w.kind === 'edge' && !w.need && w.net === undefined)) return true;
  const own = gains(w, hint), f = seen(P, w, m, hint), z0 = chance(l.cp), part = (x) => (chance(x.cp) - z0) / Math.max(1, chance(a.cp) - z0), [cost, act] = f(own ? a.pv : l.pv); if (!hint && cost < 1 && !act) return false; // названного нет в самом варианте
  const now = /^Не взяли сразу/.test(w.text), has = (pv) => { if (now || (own && /^(free|gain|back|cheap)$/.test(w.kind) && pv[0].slice(2, 4) !== w.from && !play(P, find(P, pv[0]), () => P.isCheck()))) return false; /* взять спокойно можно и потом — не взять сейчас не беда */ const [v, hit_] = f(pv); return hit_ || v >= Math.max(1, cost * .7); }, key = (x) => x.from + x.to + x.up, leaves = hint && / уходит/.test(w.text);
  const more = hint ? /берёт (коня|слона|ладью|ферзя)|возьмёт|нападает|матом/.test(w.text) || (w.kind === 'stopPass' && !!m.got) : w.kind === 'leftFoe' && COST[P.get(w.by) ? P.get(w.by).type : 'p'] >= 300; // сказано не только «спаслись», но и чем
  let rest = all(P).filter((x) => key(x) !== a.pv[0] && (hint || key(x) !== l.pv[0]) && (!now || x.to !== w.from) && (!leaves || x.from === w.need)), without = 0, n = 0; const two = leaves || w.net !== undefined ? 2 : 1, least = SAVES + (w.net !== undefined ? .1 : 0); // n — сколько других ходов спасают. «Ушёл» и «останетесь без коня» — слова общие: одного хода мало, он может быть хорош другим
  for (let k = 0; k < 3 && rest.length; k++) {
    const r = await ask(rest.map(key)); if (!r) return false; if (!r.length) break;
    for (const x of r) {
      const c = part(x), same = has(x.pv); if (own ? c <= WORKS : c < least) return own || ((more || (!!f.safe && !rest.some(f.safe))) && (n > 0 || without <= WORKS));
      const rich = !own && x.uci.slice(0, 2) !== w.need && x.uci.slice(2, 4) !== w.by && hit(P, x.uci.slice(0, 2), x.uci.slice(2, 4)) >= 200; // хорош тем, что сам берёт фигуру, — о названной потере это ничего не говорит
      if (!same && (own || (!rich && ++n >= two))) return own ? false : 2; // 2 — доказано с запасом
      if (same) without = Math.max(without, c); rest = rest.filter((y) => key(y) !== x.uci);
    } if (own) rest = rest.filter((x) => x.to !== w.from);
  } return own || n > 0 || without <= WORKS; // спасает один лучший ход
}
// Вариант кончается матом — фраза должна это сказать; не помещается — пусто: тогда скажем о самом мате. own — фраза о лучшем ходе
function doom(fen, w, own, l, a) {
  if (/мат/i.test(w.text)) return w; const ends = (x) => !!x && x.pv.length > 1 && run(new Chess(fen), x.pv, 60).mate, t = l.cp < -9000 && ends(l) ? (own ? ', а теперь вам мат' : ', а дальше мат') : own && a.cp > 9000 && ends(a) ? ', а дальше был мат' : '';
  return !t ? w : w.text.length + t.length > MAX ? null : { ...w, text: w.text + t };
}
const clean = ({ v, out, eat, need, net, queen, t, ...w }) => w, full = (x) => Math.max(x.v, x.real || 0, x.top || 0); // full — сколько названное стоит на деле: в варианте могли и не отбить
// Лучший ход — просто взять коня, слона, ладью или ферзя. Потеряли в итоге больше, но сказать об этом нечего — скажем хотя бы, что не взяли; ферзя в ответе соперника это не заслоняет
const weak = (C, x) => !!x.last && full(x) < C.need && !C.edge().queen;
// Всё, чем ход хуже лучшего: list — доказанные причины от дорогих к дешёвым ({ v, at, own — «не взяли», r — приём, say — словами }), need — причина дешевле — мелочь рядом с крупным, edge — причина не доказана
function causes(fen, line, { best, prev = null, wait = 4, only = '' }) {
  const P = new Chess(fen), Q = new Chess(fen), m = find(P, line.pv[0]); best = line_(best); Q._makeMove(m.m); const one = (w) => ({ list: [{ v: 1e5, at: 0, w, say: () => w }], need: 0, P, Q, m, edge });
  const edge = (till) => {
    const t = tale(fen, Q, line, best, till), a = chance(best.cp), z = chance(line.cp); if (t) return { kind: 'edge', text: t.text, from: t.x.to, by: t.x.from, squares: [...new Set([t.x.from, ...(t.text.match(/[a-h][1-8]/g) || [])])], on: 'after', queen: t.queen, ...(t.k ? { show: Math.min(t.k, FAR) } : {}), ...(t.need ? { need: t.need } : t.net !== undefined ? { net: t.net } : {}) };
    return { kind: 'edge', text: a <= 42 ? 'Соперник и так стоял лучше, а после этого хода — намного лучше' : z <= 42 ? 'После этого хода у соперника перевес' : a >= 60 && z <= 58 ? 'После этого хода перевес пропал: силы равны' : a >= 60 ? 'После этого хода перевес стал меньше' : 'После этого хода играть стало труднее', from: m.to, by: m.to, squares: [m.to], on: 'after' }; // ответа в варианте нет
  };
  if (Q.isStalemate()) return one({ kind: 'stale', text: 'Это пат: король не под шахом, а ходить сопернику нечем. Вместо победы — ничья', from: m.to, by: m.to, squares: [kingOf(Q, Q.turn())], on: 'after' });
  if (Q.isCheckmate()) return null;
  // мат ближе двух ходов важнее всего
  const end_ = fatal(P, m, Q, line, best); if (end_ && !/MateN$/i.test(end_.kind)) return one(end_);
  // фигуры: что отдали и что не взяли. Причина должна объяснять заметную часть потери (фигуры всегда довольно), а лучший ход — её избегать
  const L = run(P, line.pv), B = run(P, best.pv), drop = cut(best.cp) - cut(line.cp), fits = (r, k = .22, one = '') => full(r) >= Math.min(drop * (r.at ? .3 : k), 300) || (r.kind === 'take' && !r.at && one && only.includes(one));
  // Названная потеря должна пропадать при другом ходе: ту же фигуру на той же клетке берут и там — причина не в ней. Не в счёт, если туда пришла другая; kept — там её отбили бы, а здесь она без защиты
  const met = (l, k) => l.filter((_, i) => i % 2 === k).map((y) => (!y.got ? y : y.o && !(k && y.o === m.from && y.to === m.to) ? { ...y, got: '' } : { ...y, kept: !!k && !!y.paid }));
  const back = (r) => m.got && r.prey.some((p) => p.sq === m.to); // берут того, кто только что взял сам: за вычетом его добычи
  const b = find(P, best.pv[0]), twin = (r) => { if (r.kind !== 'take' || !b) return false; const z = r.prey[0].sq; return z !== m.to && b.from !== z && b.to !== r.hit.sq && play(P, b, () => !P.isCheck() && hit(P, r.hit.sq, z) >= r.v * .6 && loot(P, z) >= r.v * .6); }; // то же взятие стоит на доске и после лучшего хода: причина ли оно, решит только движок
  const still_ = (pv, k, r) => r.hit.to && (r.kind !== 'chase' || pv.some((u, i) => i % 2 === k && u.slice(2, 4) === r.prey[0].sq)) && pv.some((u, i) => i > 1 - k && i % 2 === k && u.slice(0, 4) === r.hit.sq + r.hit.to && r.prey.every((p) => p.t === 'k' || (p.sq !== m.to && !pv.slice(0, i).some((x) => x.slice(0, 2) === p.sq || x.slice(2, 4) === p.sq)))); // тот же удар есть и в другом варианте, только позже, и бьёт по тем же
  const quiet = (l, r) => (r.mate ? r.end : (walk(fen, l.pv, 12).filter((w) => w.calm && w.k < 10 && w.k > Math.min(r.s.length, 10) - 5).pop() || { net: r.end }).net), worse = quiet(best, B) - quiet(line, L), maybe = []; // worse — насколько меньше фигур к концу варианта, чем при лучшем ходе
  const asked = (l, say, own = false) => { if (l.maybe && !maybe.some((x) => x.own === own)) maybe.push({ ...l.maybe, r: l.maybe, own, say: () => say(l.maybe) }); return l; }; // удары, которых нет в варианте: их проверит движок
  // такая же по цене фигура и раньше стояла под боем, и при лучшем ходе её тут же берут: одной из двух не спасти, названная потеря ничего не объясняет
  const kin = (t) => (t === 'b' ? 'n' : t), F_ = flip(P), free_ = (s, i, t) => kin(s[i].got) === t && chain(s, i) - (i && s[i - 1].to === s[i].to ? COST[s[i - 1].got] || 0 : 0) >= COST[t] * .6, gone = (s, t) => s.reduce((v, _, i) => v + (i < 8 && free_(s, i, t) ? (i % 2 ? 1 : -1) : 0), 0);
  const alike = (r) => { const p = r.prey.find((x) => x.t !== 'k'), t = p && kin(p.t); return !!F_ && /^[nr]$/.test(t || '') && B.s.some((y, i) => i < 4 && i % 2 && free_(B.s, i, t) && y.to !== p.sq && !B.s.slice(0, i).some((x) => x.to === y.to) && hit(F_, y.from, y.to) >= 200) && gone(B.s, t) > 0 && gone(L.s, t) <= gone(B.s, t); };
  const ill_ = (z) => (F_ && loot(F_, z) >= 80 ? swap(F_, z) : 0); // удар наносит та, что сама под боем: лучший ход и спасал её, и выигрывал
  const doomed = !!F_ && COST[m.t] >= 300 && !!L.s[1] && L.s[1].got === m.t && L.s[1].to === m.to && swap(F_, m.from) >= 200; // отдали ту, что и так стояла под боем
  const miss = (had) => { const l = tricks(P, best.pv, had, 0, met(L.s, 0), only.includes('+'), false, best.cp); const v = doomed && b && !b.up && COST[b.got] >= 300 && !even(B.s, 0) && !l.some((x) => x.kind === 'take' && !x.at) ? Math.min(hit(P, b.from, b.to), chain(B.s, 0)) : 0; if (v >= 200) l.push({ ...grab(P, b.from, b.to, v), at: 0, soon: L.s.some((y, i) => i && !(i % 2) && y.got === b.got && y.to === b.to), real: v }); return l; }; // ту бы не спасти: главное, что не взяли дорогую сразу
  const seek = (had, got) => [ // had и got — чем кончатся варианты сыгранного и лучшего хода. Размен поровну — не «отдали»; взяли ту же фигуру — не «не взяли»
    ...asked(tricks(Q, line.pv.slice(1), worth(m) - got, wait, met(B.s, 1), only.includes('-'), false, -line.cp, true), (r) => saidLost(P, m, Q, r)).filter((r) => (r.kind === 'threat' || (fits(r, .22, '-') && !alike(r))) && !(still_(best.pv, 1, r) && !(r.kind === 'threat' && worse >= 200)) && !((r.kind === 'take' || back(r)) && (r.all || r.v) < worth(m) + 80)).map((r) => ({ ...r, ...(back(r) ? { v: Math.min(r.v, (r.all || r.v) - worth(m)), real: (r.real || 0) - worth(m) } : {}), ...(r.too && best.pv[0].slice(2, 4) === r.hit.sq ? { v: Math.min(r.v, r.all - r.too) } : {}), ...(r.kind === 'threat' ? { top: 9000 } : r.prey.some((p) => p.t === 'q') && (r.kind === 'take' || L.s.some((y, i) => i % 2 && i < 8 && y.got === 'q' && !even(L.s, i))) ? { top: 900 } : {}), r, twin: twin(r), say: (ask) => saidLost(P, m, Q, r, best.pv[0], ask) })),
    ...asked(miss(had), (r) => saidMissed(P, r, prev), true).filter((r) => fits(r, prev && prev.captured && r.kind === 'take' && r.prey[0].sq === prev.to ? .15 : .22, '+') && (!r.soon || worse >= 200 || B.end - L.end >= 400 || doomed) && !still_(line.pv, 0, r) && !(m.got && r.prey.some((x) => x.sq === m.to))).map((r) => ({ ...r, r, own: true, keen: !!r.soon && r.v >= 600 && B.end - L.end >= 600, plus: only.includes('+'), also: r.kind === 'chase' && r.taker ? ill_(r.taker.sq) : 0, last: r.kind === 'take' && !r.at && !r.soon && r.v >= 300 && r.hit.sq + r.prey[0].sq === best.pv[0].slice(0, 4), say: () => { const w = saidMissed(P, r, r.soon ? null : prev); return r.soon ? { ...w, text: w.text.replace('Не взяли ', 'Не взяли сразу ') } : w; } }))
  ].sort(dear);
  let list = seek(L.end, B.end); if (!list.length) { const [x, y] = [[line, L], [best, B]].map(([l, r]) => (r.mate ? r.end : (walk(fen, l.pv, 12).filter((w) => w.calm).pop() || { net: r.end }).net)); if (x !== L.end || y !== B.end) list = seek(x, y); } // вариант мог оборваться посреди размена: тогда верим последней спокойной доске
  const there = (l, k) => (y) => !y.o && l.some((z, i) => i % 2 === k && z.got === y.got && z.to === y.to && !z.o), need = .6 * Math.min(worse, Math.max(Math.min(prize(L.s, 1, there(B.s, 1)), (tale(fen, Q, line, best) || { cost: 0 }).cost || 300), prize(B.s, 0, there(L.s, 0))));
  if (end_) list.unshift({ v: 1e4, at: 1, must: true, own: end_.kind === 'missMateN', say: () => end_ }); // порядок причин: мат, отданный ферзь, самая дорогая потеря
  // фигуры целы, но король сам отказался от рокировки, а в лучшем варианте она есть
  const rook = (c) => /[KQ]/.test(c.fen().split(' ')[2].replace(P.turn() === 'w' ? /[kq]/g : /[KQ]/g, '').toUpperCase());
  if (m.t === 'k' && !m.got && Math.abs(X(m.from) - X(m.to)) === 1 && b && b.t !== 'k' && L.end >= B.end - 100 && B.s.some((x, i) => !(i % 2) && x.t === 'k' && Math.abs(X(x.from) - X(x.to)) === 2) && rook(P) && men(P, other(P.turn())).some((p) => p.t === 'q')) { const w = { kind: 'castle', text: `Король ушёл с ${m.from}: рокировки больше не будет, а в центре ему опасно`, from: m.to, by: m.to, squares: [m.from, m.to], on: 'after' }, sure_ = L.end >= B.end; if (sure_ || !list.some((x) => full(x) >= 200)) list.push(sure_ ? { v: 0, at: 9, w, say: () => w } : { v: 150, at: 9, last: true, calm: true, w, say: () => w }); }
  const nook = { h: 'k', a: 'q' }[m.from[0]], yard = P.turn() === 'w' ? '1' : '8';
  if (m.t === 'r' && !m.got && nook && m.from[1] === yard && P.fen().split(' ')[2].includes(P.turn() === 'w' ? nook.toUpperCase() : nook) && B.s.some((x, i) => !(i % 2) && x.t === 'k' && X(x.to) - X(x.from) === (nook === 'k' ? 2 : -2)) && !list.some((x) => full(x) >= 200) && men(P, other(P.turn())).some((p) => p.t === 'q')) { const w = { kind: 'castle', text: `Ладья ушла с ${m.from}: рокировки с ней больше не будет, а король остался в центре`, from: m.to, by: m.to, squares: [m.from, 'e' + yard], on: 'after' }; list.push({ v: 150, at: 9, last: true, calm: true, w, say: () => w }); } // calm — без проверки движком не говорим
  return { list, need, maybe, P, Q, m, edge, L, B, met, twin, alike };
}

// ---------- вся партия ----------
const EASE = { 'back-rank': 0, mate1: 0, missMate1: 0, stale: 0, trade: 1, into: 1, left: 1, both: 1, leftFoe: 1.5, unguard: 1, hang: 1, free: 1, back: 1, cheap: 1, gain: 1, mate2: 2, missMate2: 2, pass: 2, missPass: 2, weak: 2, castle: 2, open: 2, fork: 2, missFork: 2, raid: 2, missRaid: 2, double: 2, missDouble: 2, chase: 3.5, missChase: 3.5, trap: 3, missTrap: 3, line: 3, missLine: 3, pin: 3, missPin: 3, guard: 3, missOpen: 3, missGuard: 3, mateN: 5, missMateN: 5, edge: 9 }; // что ребёнку понять проще
export const stopped = () => Object.assign(new Error('Разбор отменён'), { name: 'AbortError' });
// Один вопрос движку: ждём очередь, спрашиваем, а при отмене снимаем только свой вопрос — чужой не трогаем
async function ask(engine, fen, o, signal) {
  const halt = () => { if (signal && signal.aborted) throw stopped(); }; halt();
  for (let q = null; q !== engine.seq;) { q = engine.seq; await q.catch(() => {}); halt(); }
  if (o.fresh && engine.w) engine.w.postMessage('ucinewgame'); // забыть прежние позиции: та же партия — тот же разбор
  const job = engine.think(fen, o); if (!signal) return job;
  return new Promise((res, rej) => { const off = () => { if (engine.w) engine.w.postMessage('stop'); rej(stopped()); }; signal.addEventListener('abort', off, { once: true }); job.then(res, rej).finally(() => signal.removeEventListener('abort', off)); });
}

// Разбор без слов: до трёх ходов, которые отняли больше всего шансов, — от LIMIT. Сыгранный и лучший ход оценивает один и тот же вопрос, поэтому глубина у них одна, и ход не хуже лучшего сюда не попадёт.
// Остались места — ходы, после которых оценка упала на DROP (drop: true, loss у них меньше LIMIT): партия уже клонилась, и шансы изменились мало, а фигура потеряна. Проигранной она ещё не была (до хода не хуже −9), а всё, что выше +9, считаем за +9: там отдать фигуру не страшно
// Ошибка: { ply, side, uci, before, after, loss, drop, even — второй ход почти равен лучшему, reply — сильнейший ответ на сделанный, null — партия кончилась, end — чем: '', 'stale', 'repeat', 'draw', line, show — сколько полуходов line показать, вместе с самим ходом, why — мат или null, best: { uci, line, show, why — мат или null } }
async function falls(think, { fens, step, over, again, mine }, onProgress, onFirst) {
  const n = step.length, key = (f) => f.split(' ').slice(0, 4).join(' '), pos = fens.map((f) => new Chess(f)), est = [], rest = [], later = [], val = [], now = [], cost = {}, more = {}, known = {}; let fresh = true;
  const cap = (cp) => Math.min(cp, 900), sank = (a, b) => (a < -900 || Math.abs(a) > 9000 || Math.abs(b) > 9000 ? 0 : cap(a) - b); // мат сюда не входит: он решается шансами
  const last = (i) => i === n - 1 && !!over, end = (i) => (!last(i) || over === 'mate' ? '' : again ? 'repeat' : pos[n].isStalemate() ? 'stale' : 'draw');
  const third = (i) => { const c = pos[i], l = fens.slice(0, i + 1).map(key), two = l.filter((f, k) => l.indexOf(f) !== k); return two.length ? all(c).filter((x) => two.includes(key(play(c, x, () => c.fen())))).map((x) => x.from + x.to + x.up) : []; }; // ходы, после которых позиция повторится в третий раз: это ничья, а движок партию не помнит
  // Сначала два лучших хода, потом лучший и сделанный одним вопросом, на одной глубине
  const fix = (i, l) => { const d = third(i); return l.map((x) => (d.includes(x.uci) ? { ...x, cp: 0, pv: [x.uci] } : x)); }, gone = (a, l) => ({ a, l, loss: chance(a.cp) - chance(l.cp), drop: sank(a.cp, l.cp) });
  const pair = async (i, a, depth, ms) => { const u = step[i].uci, B = fix(i, (await think(fens[i], { depth: `${depth} movetime ${ms} searchmoves ${a.uci} ${u}`, pv: 2 })).lines), l = B.find((x) => x.uci === u); return l && gone(B.find((x) => x.uci === a.uci) || a, l); };
  const weigh = async (i) => (i in known ? known[i] : (known[i] = await weigh_(i))), weigh_ = async (i) => {
    const u = step[i].uci, A = fix(i, (await think(fens[i], { depth: 14, pv: 2, ms: 800 })).lines); for (const y of third(i)) if (!A.some((x) => x.uci === y)) A.push({ uci: y, cp: 0, pv: [y] }); A.sort((x, y) => y.cp - x.cp); if (!A.length || A[0].uci === u) return null;
    const a = A[0], own = last(i) ? { uci: u, cp: over === 'mate' ? 10000 : 0, pv: [u] } : A.find((x) => x.uci === u), r = own ? gone(a, own) : await pair(i, a, 14, 800);
    return r && { ...r, even: A.some((x) => x !== a && x.uci !== u && (r.loss < LIMIT ? cap(a.cp) - cap(x.cp) <= 50 : chance(x.cp) >= chance(a.cp) - EVEN)) }; // в проигранной и в выигранной партии шансы стоят на месте — там «почти равны» меряем пешками
  };
  const deeper = async (i, r, depth = 16, ms = 1000) => { const q = last(i) ? r : await pair(i, r.a, depth, ms); return q && { ...q, even: r.even }; }; // у порога — те же два хода глубже
  const rate = async (i) => { let r = await weigh(i); if (r && Math.abs(r.loss - LIMIT) < 5 && top().length < 3) r = await deeper(i, r); return (cost[i] = r && r.loss >= LIMIT ? r : null); };
  for (let i = 0, S = null; i < n; i++) { // первый проход: быстро по всем своим ходам. Ход один, партия проиграна или сделан лучший — дальше не смотрим
    onProgress(.7 * i / n); if (!mine(i) || all(pos[i]).length < 2) { S = null; continue; }
    let a = S || (await think(fens[i], { depth: 12, ms: 500, fresh })).lines[0]; S = null; fresh = false; if (a && a.cp < 0 && third(i).length) a = { uci: '', cp: 0 }; if (a) val[i] = a.cp; if (!a || a.uci === step[i].uci) continue; if (chance(a.cp) < LIMIT - 4) { if (a.cp > -950) later.push([a.cp, i]); continue; }
    const z = last(i) ? { cp: over === 'mate' ? -10000 : 0 } : (await think(fens[i + 1], { depth: 12, ms: 500 })).lines[0]; if (!z) continue; if (!last(i) && i + 1 < n && mine(i + 1)) S = z; est.push([chance(a.cp) - chance(-z.cp), i]); rest.push([sank(a.cp, -z.cp), i]); now[i] = -z.cp;
  }
  const doubt = est.filter((x) => x[0] >= LIMIT - 4).sort((x, y) => y[0] - x[0]), card = {}, made = async (i) => {
    if (card[i]) return card[i]; const { a, l, loss, even } = cost[i] || more[i], u = l.uci; let line = l.pv; if (line.length < 2 && !last(i)) line = [u, ...((await think(fens[i + 1], { depth: 13, ms: 800 })).lines[0] || { pv: [] }).pv];
    const P = pos[i], w = last(i) ? null : why(fens[i], { cp: l.cp, pv: line }, { best: a, words: false }), mate = a.cp > 9000 ? saidMyMate(P, a, true) : null;
    return (card[i] = { ply: i, side: step[i].side, uci: u, before: Math.round(chance(a.cp)), after: Math.round(chance(l.cp)), loss: Math.round(loss), drop: loss < LIMIT, even, reply: line[1] || null, end: end(i), line, show: reel(fens[i], line), why: w, best: { uci: a.uci, line: a.pv, show: reel(fens[i], a.pv, true), why: mate && clean(mate) } });
  };
  // от больших к маленьким. Три набрались, а следующий меньше третьего с запасом — не перепроверяем, остаётся только в count
  let less = 0, told = false; const top = () => Object.keys(cost).map(Number).filter((i) => cost[i]).sort((x, y) => cost[y].loss - cost[x].loss);
  for (const [k, [v, i]] of doubt.entries()) {
    const l = top(); onProgress(.7 + .2 * k / doubt.length); if (l.length > 2 && cost[l[2]].loss >= v + 10) { if (v >= LIMIT) less++; continue; }
    await rate(i); const t = top(); if (!told && t.length && doubt.slice(k + 1).filter((x) => x[0] + 10 > cost[t[0]].loss).length < 3) { told = true; onFirst(await made(t[0])); } // крупнее неё может оказаться не больше двух — она останется в ответе
  }
  const l = top(), free = 3 - l.length, add = () => Object.keys(more).map(Number).sort((x, y) => more[y].drop - more[x].drop), mistakes = []; onProgress(.9);
  if (free > 0) { // места остались: большие падения оценки, самые большие первыми. Показываем, только если глубже упало столько же
    for (const [cp, i] of later) { const z = last(i) ? null : (await think(fens[i + 1], { depth: 12, ms: 500 })).lines[0]; if (z) rest.push([sank(cp, -z.cp), i]); } onProgress(.93);
    for (const [v, i] of rest.filter((x) => x[0] >= DROP - 70 && !cost[x[1]]).sort((x, y) => y[0] - x[0])) {
      const t = add(); if (t.length >= free && more[t[free - 1]].drop >= v + 150) break; const r = await weigh(i), q = r && r.drop >= DROP - 70 ? await deeper(i, r) : null; if (q && q.drop >= DROP) more[i] = q;
    }
  }
  if (!l.length && !add().length) { // пусто — значит, «хорошая игра»: сперва глубже смотрим три самых подозрительных хода. Подозрителен тот, после которого оценка просела сразу или к следующему своему ходу, когда соперник уже ответил: там видно дальше. Порог здесь 2,5 пешки: выше его подняли только затем, чтобы не показывать по три хода слишком часто
    const fell = (a, b) => (b === undefined ? 0 : Math.max(sank(a, b), (chance(a) - chance(b)) * 12)), odd = val.map((a, i) => [Math.max(fell(a, now[i]), fell(a, val[i + 2])), i]).filter((x) => x && x[0] >= 120).sort((x, y) => y[0] - x[0]).slice(0, 3); // 12 сотых за шанс: столько он стоит при равной игре
    for (const [, i] of odd) { const r = await weigh(i), q = r && (r.drop >= 150 || r.loss >= 10) ? await deeper(i, r, 18, 1500) : null; if (q && (q.drop >= DROP - 50 || q.loss >= LIMIT)) more[i] = q; }
  }
  const extra = add().slice(0, Math.max(0, free)); for (const i of [...l.slice(0, 3), ...extra].sort((x, y) => x - y)) mistakes.push(await made(i)); onProgress(1); return { mistakes, count: l.length + less + extra.length };
}

// moves — ходы партии (строка или массив uci), me — сторона человека, mode — 'friend': смотрим обе стороны, won — кто победил ('w', 'b', ''), если известно, z — начальная позиция, если необычная.
// onFirst(ошибка) — первая найденная, она точно останется в ответе; onProgress(0…1); signal — отмена: обещание тут же отклоняется с AbortError, движок свободен.
// words: false — причин не ищем, кроме мата (falls); остальное описание — для words: true.
// → { turning, mistakes, count, good }. mistakes может быть пуст и при count > 0: ошибки мелкие, причина не доказана. Ошибка: { ply — номер полухода с нуля, side, uci, before, after, loss — шансы, why, line — чем накажут, best: { uci, line, show, why } }. show (у why и у best) — сколько полуходов line показать, вместе с самим ходом
export async function review(engine, { moves, me = 'w', mode = 'bot', won, z, words = WORDS }, { onProgress = () => {}, onFirst = () => {}, signal = null } = {}) {
  const list = Array.isArray(moves) ? moves : String(moves || '').split(' ').filter(Boolean), g = z ? new Chess(z) : new Chess(), fens = [g.fen()], step = [];
  for (const u of list) { let m; try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; } step.push({ uci: u, side: m.color, captured: m.captured || '', to: m.to }); fens.push(g.fen()); }
  const n = step.length, over = g.isCheckmate() ? 'mate' : g.isDraw() || g.isThreefoldRepetition() ? 'draw' : '', again = g.isThreefoldRepetition() && !g.isStalemate(), S = [], both_ = mode === 'friend', mine = (i) => both_ || step[i].side === me;
  const think = (fen, o) => ask(engine, fen, o, signal), empty = { turning: null, mistakes: [], count: 0, good: null }; if (!n) return empty;
  if (!words) return { ...empty, ...await falls(think, { fens, step, over, again, mine }, onProgress, onFirst) };
  const score = async (i, o) => (i === n && over ? { cp: over === 'mate' ? -10000 : 0, lines: [] } : ((r) => ({ cp: r.lines[0] ? r.lines[0].cp : 0, lines: r.lines }))(await think(fens[i], o)));
  const lost = (i, a = S[i], z = S[i + 1]) => (a.lines[0] && a.lines[0].uci === step[i].uci ? 0 : chance(a.cp) - chance(-z.cp));
  const live = (i, a = S[i], z = S[i + 1]) => chance(a.cp) > LOST && chance(-z.cp) < WON;
  const near = (i) => a_mate(S[i].cp) && S[i + 1].cp > -9000 && !(over === 'mate' && n - i <= 5), a_mate = (cp) => cp > 9000 && inN(cp) <= 1; // выигрывал и так, но пропустил мат в один ход; поставил его через ход-другой — не ошибка

  let spent = 0; const others = (i) => async (l) => { if (spent > HOLD) return null; const t = Date.now(), r = await think(fens[i], { depth: `14 movetime 800 searchmoves ${l.join(' ')}`, pv: 3 }); spent += Date.now() - t; return r.lines; }; // лучшие из названных ходов позиции i (searchmoves забирает всю строку до конца, поэтому время — перед ним); null — время проверки вышло
  // Спорное место глубже: и ход, и лучший ход, по нескольку вариантов — причину берём ту, что проще понять
  const rated = {}, rate = async (i) => { // точно ли это ошибка: оценка глубже, без причины
    if (i in rated) return rated[i]; const A = await score(i, { depth: 14, pv: 2, ms: 800 }), Z = await score(i + 1, { depth: 13, pv: 3, ms: 800 });
    if (Math.abs(lost(i, A, Z) - LIMIT) < 5 && A.lines.length && Z.lines.length) for (const [k, x] of [[i, A], [i + 1, Z]]) { const d = await score(k, { depth: 16, ms: 1000 }), t = d.lines[0], old = x.lines.findIndex((l) => l.uci === t.uci); x.cp = d.cp; if (old >= 0) x.lines.splice(old, 1); x.lines.unshift(t); } // на самой границе — ещё глубже
    const loss = lost(i, A, Z), gap = (l) => l.length > 1 && chance(l[0].cp) - chance(l[1].cp) >= loss * .5, only = (gap(Z.lines) ? '-' : '') + (gap(A.lines) ? '+' : ''), easy = a_mate(A.cp) && Z.cp > -9000; S[i] = { ...S[i], cp: A.cp }; S[i + 1] = { ...S[i + 1], cp: Z.cp };
    return (rated[i] = !A.lines.length || (easy ? chance(-Z.cp) < WON && loss < LIMIT : loss < LIMIT || !live(i, A, Z)) ? null : { A, Z, loss, only });
  };
  const deep = {}; const check = async (i) => {
    if (i in deep) return deep[i]; const r_ = await rate(i); if (!r_) return (deep[i] = null); const { A, Z, loss, only } = r_, u = step[i].uci, prev = i ? step[i - 1] : null, mk = (l) => ({ uci: u, cp: l ? -l.cp : -Z.cp, pv: [u, ...(l ? l.pv : [])] }), pool = [], a0 = chance(A.cp), z0 = chance(-Z.cp); let base = null, asked = 0;
    const told = new Map(), after = async (c, uci, depth = 12) => { const x = find(c, uci), key = uci + c.fen() + depth; if (told.has(key)) return told.get(key); if (!x || asked++ > 9) return null; const f = play(c, x, () => c.fen()), d = (await think(f, { depth, ms: depth > 12 ? 800 : 500 })).lines[0]; told.set(key, d ? { cp: -d.cp, pv: [uci, ...d.pv] } : null); return told.get(key); }; // чем кончится именно этот ход, глазами того, кто его делает
    for (const [ai, a] of A.lines.entries()) if (a.uci !== u && chance(a.cp) >= a0 - 4) for (const [zi, z] of (Z.lines.length ? Z.lines : [null]).entries()) {
      const l = mk(z); if (zi && chance(a.cp) - chance(l.cp) < Math.max(LIMIT, loss * .7)) continue;
      const C = causes(fens[i], line_(l), { best: a, prev, only: only.replace(zi ? '-' : '', '').replace(ai ? '+' : '', '') }); if (!C) continue; base = base || { C, l, a };
      for (const x of C.list) { const w = x.say(true); if (w && (x.must || full(x) >= C.need || weak(C, x))) pool.push({ ...x, weak: weak(C, x), w, l, a, hard: (EASE[w.kind] || 0) + (when(x) > 1 ? 1 : 0) + ai + zi * .6 + (/[rbn]$/.test(a.uci.slice(4)) ? 1.5 : 0) }); } // в ладью вместо ферзя превращаем, только если ферзь хуже
    }
    if (!base) return (deep[i] = null); const { C, l: l0, a: b0 } = base, { P, Q, m } = C, bill = place; let top = null;
    if (i === n - 1 && again) top = { l: l0, a: b0, w: { kind: 'repeat', text: 'Позиция повторилась третий раз, и это ничья, а перевес был', from: step[i].to, by: step[i].to, squares: [step[i].to], on: 'after' } };
    else if (C.met) { // простое взятие, которого в вариантах нет: движок играет тоньше, а объясняет дело и оно. Спросим о нём отдельно
      const add = (r, own, w) => w && pool.push({ ...r, r, own, w, weak: !own && r.prey[0].sq === m.to && r.v >= 300 && full(r) < C.need, twin: !own && C.twin(r), l: l0, a: b0, ask: true, hard: (EASE[w.kind] || 0) + 1.5 }), was = (l, r) => l.some((y) => y.got === r.prey[0].t && y.to === r.prey[0].sq);
      for (const r of grabs(Q)) if (r.v >= worth(m) + 80 && l0.pv[1] && !l0.pv[1].startsWith(r.hit.sq + r.prey[0].sq) && !was(C.met(C.B.s, 1), r)) add(r, false, saidLost(P, m, Q, r, b0.uci, true));
      for (const r of grabs(P)) if (r.hit.sq + r.prey[0].sq !== b0.uci && r.prey[0].sq !== m.to && !was(C.met(C.L.s, 0), r)) add(r, true, saidMissed(P, r, prev));
    }
    // от дорогих к дешёвым, из равных — ту, что проще понять. Что вариантом не показано, спрашиваем у движка
    const idle = (x, k) => !!x.own && !!x.r && x.r.kind === 'take' && A.lines.some((o) => o.uci !== x.a.uci && chance(o.cp) >= a0 - loss * k && !(o.pv || [o.uci]).some((y, i) => !(i % 2) && i < 6 && y.slice(2, 4) === x.r.prey[0].sq)); // другой ход не хуже, а этого не берёт: дело не в том, что не взяли
    for (const x of pool) if (!x.must && !x.weak && idle(x, .2)) x.late = true;
    let usual; const calm = async () => { // обычные ходы — рокировка, спокойные, развитие — дали бы заметно больше: плох сам ход, а не то, что кого-то не взяли
      if (usual !== undefined) return usual; const k = P.turn() === 'w' ? '1' : '8', f = flip(P), had = f ? settle(f) : 0, key = (y) => y.from + y.to, top_ = A.lines.map((o) => o.uci), first_ = (y) => (y.t === 'k' ? 0 : top_.includes(key(y)) ? 1 : y.t === 'n' && y.from[1] === k && /[cf]/.test(y.to[0]) ? 2 : /[nb]/.test(y.t) && y.from[1] === k ? 3 : y.t === 'p' && /[ah]/.test(y.from[0]) ? 4 : 5);
      const l = all(P).filter((y) => !y.got && !y.up && y.from !== m.from && (y.t === 'k' ? Math.abs(X(y.from) - X(y.to)) === 2 : y.t !== 'q' || top_.includes(key(y))) && play(P, y, () => !P.isCheck() && settle(P) <= had + 50)).sort((x, y) => first_(x) - first_(y)).slice(0, 4); let n = 0;
      for (const y of l) { const d = await after(P, key(y)); if (d && chance(d.cp) - z0 >= loss * .4 && ++n > 1) break; } return (usual = n > 1);
    };
    const pair = async (x, pv) => { // вилка: и вторую, которую в варианте не берут, взять правда выгодно
      const c = new Chess(x.own ? fens[i] : Q.fen()), k = find(c, pv[0]); if (!k || !x.r) return true; c._makeMove(k.m); const N = c.fen(), l = (await think(N, { depth: 12, pv: 5, ms: 500 })).lines, end = l[0] ? 100 - chance(l[0].cp) : 0;
      for (const [n_, p] of x.r.prey.entries()) for (const y of l) { const u = y.uci, z = p.sq, by_ = (x.r.by && x.r.by[n_] ? x.r.by[n_].sq : k.to) + z; if (p.t === 'k' || pv.slice(0, 6).includes(by_)) break; if (u.slice(0, 2) === z || u.slice(2, 4) === k.to) continue; const d = new Chess(N); d._makeMove(find(d, u).m); if (!find(d, by_)) continue; const r = await after(d, by_); if (r && chance(r.cp) < end - 10) return false; break; } return true;
    };
    const main = (w, l, a, hint = false) => holds(P, w, m, hint, a, l, others(i)); // главная ли это причина
    for (const x of pool.sort((x, y) => !!(x.weak || x.late) - !!(y.weak || y.late) || bill(y) - bill(x) || x.hard - y.hard)) {
      if (top) break; if ((!x.own && x.r && !x.weak && C.alike && C.alike(x.r)) || (!x.must && !x.weak && full(x) < C.need)) continue; if (x.calm ? !await calm() : x.own && x.r && x.r.kind === 'take' && x.r.v < 200 && !x.r.at && idle(x, .5) && await calm()) continue; let { l, a } = x; const act = x.r && x.r.kind === 'take' && x.r.hit.sq + x.r.prey[0].sq;
      if (act && !x.own && !(l.pv[1] || '').startsWith(act)) { const d = await after(Q, act + (find(Q, act) ? '' : 'q')); if (!d || a0 - chance(-d.cp) < loss * (x.weak ? .8 : .6)) continue; l = { ...l, pv: [u, ...d.pv] }; } // «его бьёт слон», а соперник в варианте сперва ходит иначе: объясняет ли именно это взятие хотя бы шесть десятых потери
      if (!x.own && !x.must && !x.weak && x.r && x.r.kind !== 'pass' && l === x.l && l.pv[1]) { const d = await after(Q, l.pv[1], 15); if (d && a0 - chance(-d.cp) < loss * .6) continue; } // глубже соперник отвечает иначе, а это взятие потери не объясняет
      if (x.twin && x.r.v < 200) continue; if (x.twin) { const y = find(P, a.uci), c = y && new Chess(play(P, y, () => P.fen())), d = c && await after(c, act + (find(c, act) ? '' : 'q')); if (!d || a0 - chance(-d.cp) > loss * .5) continue; } // а после лучшего хода это взятие уже не страшно?
      if (x.own && x.ask) { const d = await after(P, act); if (!d || a0 - chance(d.cp) > Math.min(loss * .4, 12)) continue; a = { uci: act, ...d }; }
      if (x.w.out && !x.w.out.includes(a.uci)) { let ok = false; for (const y of x.w.out.slice(0, 2)) { const d = await after(P, y); if (d && chance(d.cp) - z0 >= loss * .5) { ok = true; break; } } if (!ok) continue; } // «остался под боем» — только если уйти и правда помогало
      if ((l !== x.l || a !== x.a) && full(x) < causes(fens[i], line_(l), { best: a }).need) continue; const s_ = act && (x.own ? run(P, a.pv) : run(Q, l.pv.slice(1))).s; if (s_ && s_[0] && s_[0].from + s_[0].to === act && even(s_, 0)) continue; const w = doom(fens[i], x.w, !!x.own, l, a); if (w && /fork|double/i.test(w.kind) && !await pair(x, x.own ? a.pv : l.pv.slice(1))) continue; if (w && await main(w, l, a)) top = { l, a, w };
    }
    if (!top) for (const x of C.maybe || []) { // удар доказан на доске, а в варианте ответили так, что названных не взяли сразу: возьмём после того же ответа — не стало ли хуже
      const pv = x.own ? b0.pv : l0.pv.slice(1), c = new Chess(x.own ? fens[i] : Q.fen()), [f, g] = pv; for (const y of [f, g]) { const k = y && find(c, y); if (k) c._makeMove(k.m); } if (!g || c.turn() !== x.r.color) continue;
      const y = all(c).filter((k) => k.got && x.r.prey.some((p) => (g.slice(0, 2) === p.sq ? g.slice(2, 4) : p.sq) === k.to)).map((k) => [take(c, k), k]).sort((p, q) => q[0] - p[0])[0], d = y && y[0] >= 200 && await after(c, y[1].from + y[1].to + y[1].up), slack = Math.max(6, loss * .25); if (!d) continue;
      if (x.own ? chance(d.cp) < a0 - slack : 100 - chance(d.cp) > z0 + slack) continue; const l = x.own ? l0 : { ...l0, pv: [u, f, g, ...d.pv] }, a = x.own ? { ...b0, pv: [f, g, ...d.pv] } : b0, w = x.say(), t = w && doom(fens[i], w, !!x.own, l, a); if (t && await main(t, l, a)) { top = { l, a, w: t }; break; }
    }
    if (top && mute(top.w, false)) top = null; if (top) top.w = clean(top.w); // вид выключен — остаётся ответ соперника, а не следующая по списку причина
    if (!top) { // не доказано. Потерю в фигурах называем, только если движок согласен с ней в конце показа: хвост варианта он считает мельком
      let w = C.edge(); for (let k; (k = w.show);) { const c = new Chess(fens[i]); for (const y of l0.pv.slice(0, k)) c._makeMove(find(c, y).m); const d = (await think(c.fen(), { depth: 12, ms: 500 })).lines[0], v = d && cut(k % 2 ? -d.cp : d.cp); if (d && v >= cut(l0.cp) - 120 && chance(v) <= z0 + 10) break; w = C.edge(k); } if (!await main(w, l0, b0)) w = C.edge(0); top = { l: l0, a: b0, w: clean(w) };
    }
    let aid = null, off = false; for (const w of hints(P, find(P, top.a.uci), top.a, prev)) if (await main(w, l0, top.a, true)) { off = mute(w, true); aid = off ? null : clean(w); break; } // чем помогал лучший ход: первое, что проходит ту же проверку
    const F = aid || off ? null : flip(P); if (F && !P.isCheck() && all(F).length) { const d = (await think(F.fen(), { depth: 12, ms: 500 })).lines[0], w = d && loom(P, find(P, top.a.uci), F, d.pv, d.cp); if (w && !mute(w, true) && await main(w, l0, top.a, true)) aid = clean(w); } // …или угроза, которую он снимал: что сделал бы соперник, если бы ход пропустили. Ничего — промолчим
    top.w.show = top.w.show || reel(fens[i], top.l.pv); return (deep[i] = { ply: i, side: step[i].side, uci: u, before: Math.round(a0), after: Math.round(z0), loss: Math.round(loss), why: top.w, line: top.l.pv, drop: false, show: top.w.show, reply: top.l.pv[1] || null, end: i === n - 1 && over ? (again ? 'repeat' : g.isStalemate() ? 'stale' : 'draw') : '', even: A.lines.some((x) => x.uci !== top.a.uci && x.uci !== u && chance(x.cp) >= chance(top.a.cp) - EVEN), best: { uci: top.a.uci, line: top.a.pv, show: reel(fens[i], top.a.pv, true), why: aid } });
  };
  const small = (m) => m.why.kind === 'edge' && m.loss < BIG; // мелкую без доказанной причины не показываем: сказать о ней нечего
  let first = null; const tell = (m) => { if (!first && m && !small(m)) { first = m; onFirst(m); } };

  for (let i = 0; i <= n; i++) { // первый проход: быстро по всем позициям
    S[i] = await score(i, { depth: 12, ms: 500, fresh: !i }); onProgress(.7 * (i + 1) / (n + 1));
    if (i && !first && mine(i - 1) && live(i - 1) && lost(i - 1) >= 2 * LIMIT) { const m = await check(i - 1); if (m && m.loss >= BIG) tell(m); }
  }
  const C = S.map((s, i) => { const w = fens[i].split(' ')[1] === 'w'; return w ? chance(s.cp) : 100 - chance(s.cp); }), open = step.map((_, i) => i), size = (i) => lost(i);
  const doubt = open.filter((i) => mine(i) && live(i) && size(i) >= LIMIT - 4).map((i) => [size(i), i]), mate = open.find((i) => mine(i) && near(i) && !live(i)); if (mate !== undefined) doubt.push([LIMIT, mate]);
  doubt.sort((a, b) => b[0] - a[0]); const found = [], sure_ = []; let less = 0;
  // три главных: по потере шансов; без названной причины — только крупные и с уступкой, одну и ту же беду дважды не показываем. Мелкие без причины остаются в count
  const heavy = (m) => Math.max(m.loss, LIMIT) * (m.why.kind === 'edge' ? .7 : 1), same = (a, b) => a.side === b.side && a.why.kind === b.why.kind && a.why.from === b.why.from && a.why.by === b.why.by && Math.abs(a.ply - b.ply) < 7;
  const top3 = () => { const l = first ? [first] : []; for (const m of [...found].sort((a, b) => heavy(b) - heavy(a))) if (l.length < 3 && !small(m) && !l.some((x) => x === m || same(x, m))) l.push(m); return l; };
  const explain = async (i) => { const m = await check(i); if (m && !found.includes(m)) { found.push(m); tell(m); } };
  // от больших к маленьким. Тройка набралась, а следующей в неё уже не попасть — причину не ищем, а если она меньше с запасом, то и не перепроверяем: остаётся только в count
  for (const [k, [v, i]] of doubt.entries()) {
    const l = top3().filter((m) => m !== first), low = l.length + !!first > 2 ? Math.min(...l.map(heavy)) : 0; onProgress(.7 + .2 * k / doubt.length); if (low >= v + 10 && !(i in rated)) { if (v >= LIMIT) less++; continue; }
    const r = await rate(i); if (r) sure_.push(i); if (r && Math.max(r.loss, LIMIT) > low) await explain(i);
  }
  const main = top3().sort((a, b) => a.ply - b.ply), count = less + sure_.filter((i) => deep[i] !== null).length;

  // какой ход решил партию: самая большая потеря проигравшего после того, как силы в последний раз были равны
  const last = C[n], win = over === 'draw' ? '' : over === 'mate' ? step[n - 1].side : won !== undefined ? won : last >= 75 ? 'w' : last <= 25 ? 'b' : ''; let turning = null;
  if (win) { const W = C.map((c) => (win === 'w' ? c : 100 - c)); let j = n; while (j > 0 && W[j] >= 55) j--; const k = open.filter((i) => i >= j && step[i].side !== win).sort((a, b) => W[b + 1] - W[b] - (W[a + 1] - W[a]))[0]; if (k !== undefined && W[k + 1] - W[k] >= LIMIT) { const m = await check(k); if (m) turning = { ply: k, side: step[k].side, uci: step[k].uci, before: m.before, after: m.after, why: m.why }; } }
  onProgress(.93);

  // сильный ход: единственный, который выигрывал или спасал, и не само собой разумеется — не взятие даром, не ответное взятие
  let good = null; const strong = [];
  for (const i of open) if (mine(i) && i > 7 && S[i].lines[0] && S[i].lines[0].uci === step[i].uci && chance(S[i].cp) >= 40 && !(step[i].captured && step[i - 1].to === step[i].to)) { const c = new Chess(fens[i]), a = find(c, step[i].uci); if (a && all(c).length > 3 && !(a.got && take(c, a) >= 80)) strong.push(i); }
  for (const i of strong) { const r = await think(fens[i], { depth: 9, pv: 2, ms: 500 }), l = r.lines; if (l.length > 1 && l[0].uci === step[i].uci && chance(l[0].cp) - chance(l[1].cp) >= 25) { const d = await think(fens[i], { depth: 14, pv: 2, ms: 1000 }), [x, y] = d.lines; if (!y || x.uci !== step[i].uci) continue; const a = chance(x.cp), z = chance(y.cp); if (a - z < 25 || a < 40 || (good && good.gap >= a - z)) continue; good = { ply: i, side: step[i].side, uci: step[i].uci, gap: Math.round(a - z), text: a >= 70 ? 'Единственный ход, который вёл к победе' : z <= 30 ? 'Единственный ход, который спасал партию' : 'Единственный ход, который держал равновесие', line: x.pv, show: reel(fens[i], x.pv, true), why: null }; if (y) { const P = new Chess(fens[i]), m = find(P, x.uci); for (const w of hints(P, m, x, i ? step[i - 1] : null)) if (await holds(P, w, m, true, x, y, others(i))) { good.why = mute(w, true) ? null : clean(w); break; } } } }
  onProgress(1); return { turning, mistakes: main, count, good };
}
