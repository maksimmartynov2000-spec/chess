// Разбор партии: где человек ошибся и почему. Экрана не касается; движок (Engine из js/bots.js) дают снаружи. Проверка — tools/check-judge.mjs, числа и пределы — docs/razbor.md.
// Главное правило: неверная причина хуже никакой. Каждое слово причины проверено на доске по правилам и совпадает с вариантом движка; не сошлось — честное «перевес», без догадок.
// review — вся партия, why — причина одного хода словами: одна функция и для разбора, и для подсказки.
import { Chess } from '../lib/chess.js';

export const COST = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 }; // как учат в школе: конь и слон — три пешки, ладья — пять, ферзь — девять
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
// Сколько соперник возьмёт наверняка именно на клетках prey, что бы ему ни ответили: худший для него ответ. Фигура ушла — смотрим, где она теперь. Ниже 80 — спасение есть, дальше не считаем.
// Ответили шахом — от него сначала уходят (deep), и только потом берут. way — [откуда бьют, кого насквозь]: кто встал между ними или взял бьющего, тот тоже добыча
function sure(c, prey, deep = 1, way = null) {
  const l = all(c); if (!l.length) return c.isCheck() ? 1e4 : 0; let v = 1e4;
  for (const x of l) {
    const now = prey.map((z) => (z === x.from ? x.to : z)); if (way && (x.to === way[0] || (way[1] && between(way[0], x.to, way[1])))) now.push(x.to); v = Math.min(v, play(c, x, () => {
      let s = Math.max(0, ...now.map((z) => swap(c, z))); if (s - worth(x) < 80 && deep && c.isCheck()) for (const y of all(c)) s = Math.max(s, worth(y) + play(c, y, () => sure(c, now.filter((z) => z !== y.to), 0)));
      return s - worth(x);
    })); if (v < 80) break;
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
  const me = c.turn(), s = [], was = {}; let sum = 0, end = 0, k = 0, mate = false; // was — откуда пришла фигура; o у взятия — где взятая стояла вначале, пусто — с места не сходила; paid — взявшего потом забрали на той же клетке
  for (const u of pv.slice(0, n)) { const x = find(c, u); if (!x) break; c._makeMove(x.m); k++; sum += (s.length % 2 ? -1 : 1) * worth(x); if (x.got && s.length && s[s.length - 1].to === x.to) s[s.length - 1].eaten = true; if (x.got) { const y = s.filter((z) => z.to === x.to).pop(); if (y && was[x.to]) y.paid = true; } s.push({ ...x, sum, o: was[x.to] || '' }); was[x.to] = was[x.from] || x.from; delete was[x.from]; }
  if (k) { const l = s[k - 1]; end = sum + (l.got ? (c.turn() === me ? 1 : -1) * swap(c, l.to) : 0); mate = c.isCheckmate(); }
  while (k--) c._undoMove(); return { s, end, mate };
}

// ---------- в чём приём ----------
// Чем хорош вариант pv для того, чей сейчас ход. base — чем для него кончилось бы дело без этого приёма (по фигурам). → { kind, v: сколько он выигрывает, hit: кто бьёт, prey: кого } или null. Фигуры — на клетках до первого хода варианта
const LONG = new Set(['b', 'r', 'q']);
function trick(c, pv, base = 0, wait = 4, other_ = [], sole = false, hint = false) { // sole — только этот ход и решает: первое же взятие в нём и есть причина. wait — через сколько полуходов ещё считается «просто взять»: про свой ход говорим только о нём самом. other_ — его же ходы, если играть иначе. hint — подсказка: удар доказан на доске, а что вариант потом отдаёт обратно, неважно
  const a = find(c, pv[0]); if (!a) return null; const me = c.turn(), foe = other(me), R = run(c, pv), top_ = pv.length > 6 ? Math.max(R.end, run(c, pv, 6).end) : R.end, net = (hint ? Math.max(top_, run(c, pv, 4).end) : R.end) - base, keep = (v) => net >= v * .6;
  // просто взять: сразу или после промежуточного хода; из двух взятий называем то, что заметно дороже
  let got = null; for (const j of [0, 2, 4]) {
    const x = R.s[j]; if (j > wait || !x || !x.got || x.up) continue; let from = x.from; for (let i = j - 2; i >= 0; i -= 2) if (R.s[i].to === from) from = R.s[i].from;
    const was = c.get(from), prey = c.get(x.to); if (!was || was.color !== me || !prey || prey.color === me || prey.type !== x.got || R.s.slice(0, j).some((y) => y.to === x.to)) continue;
    const v = hit(c, from, x.to), too = other_.find((y) => y.got === x.got && y.to === x.to), bare = !!too && too.kept && !x.paid && !c.attackers(x.to, foe).length; if (v < 80 || (got && v < got.v * 1.5) || (too && !bare) || !((!j && (sole || (hint && run(c, pv, 2).end >= v * .6 && run(c, pv, 4).end >= v * .3))) || keep(v) || (!j && top_ >= v * .6 && R.end >= v * .3 && top_ - base >= v * .6 - 200))) continue; // при лучшем ходе эту фигуру не взяли бы, и к концу варианта её не отыграть; 200 — на то, что варианты обрываются посреди игры
    const one = all(c).find((m) => m.from === from && m.to === x.to);
    got = { kind: 'take', v, at: j, bare, hit: { t: was.type, sq: from }, prey: [{ t: prey.type, sq: x.to }], ...play(c, one, () => ({ free: !c.attackers(x.to, foe).length, check: c.isCheck() })) };
  }
  const back = flip(c), most = (b, z) => Math.max(0, ...b.attackers(z, me).map((s) => hit(b, s, z))), old = Object.fromEntries(men(c, foe).map((p) => [p.sq, c.isCheck() && c.attackers(p.sq, me).length ? 5000 : most(c, p.sq)])); // что можно было взять и без этого хода: удар — это новое нападение
  const t = a.up || net < 80 || (got && got.v >= net * .6) ? null : play(c, a, () => { // удар следующим ходом: названную фигуру не спасает ни один ответ
    const q = flip(c), F = c.get(a.to); if (!q) return null;
    const lost = (z) => { if (!c.isCheck()) return true; const l = all(c).filter((x) => x.from !== z && x.to !== z); return l.length > 0 && l.filter((x) => play(c, x, () => swap(c, z)) >= 80).length * 2 >= l.length; }; // был шах: король уйдёт, и защита снова работает — смотрим после ответов
    const val = (p) => (p.t === 'k' ? 1e4 : COST[p.t]), aim = men(c, foe).map((p) => ({ ...p, by: c.attackers(p.sq, me).filter((s) => p.t === 'k' || (hit(q, s, p.sq) >= 80 && lost(p.sq))).sort((x, y) => (COST[c.get(x).type] || 5000) - (COST[c.get(y).type] || 5000)) })).filter((p) => p.by.length).sort((x, y) => val(y) - val(x));
    const again = other_.some((y) => y.from === a.from && y.to === a.to), same = (p) => other_.some((y) => y.got === p.t && y.to === p.sq), won = (p) => R.s.some((y, i) => !(i % 2) && y.got === p.t && y.to === p.sq && !y.o); // тот же удар и та же добыча есть и при другом ходе: дело не в нём
    const G = { t: F.type, sq: a.from, to: a.to, got: a.got }, P = (p) => ({ t: p.t, sq: p.sq }), one = aim.filter((p) => p.by.includes(a.to)), mans = aim.filter((p) => p.t !== 'k' && (old[p.sq] < 80 || most(q, p.sq) >= old[p.sq] + 200)), man = mans[0], list = [];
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
      if (man.by.includes(a.to)) list.push({ kind: 'trap', hit: G, prey: [P(man)], stuck: all(c).filter((x) => x.from === man.sq).every((x) => play(c, x, () => swap(c, x.to) - worth(x)) >= 80) });
    }
    if (again && list.some((x) => x.prey.some(same))) return null;
    for (const x of list) { const men_ = (x.only ? x.prey.slice(0, 1) : x.prey).filter((p) => p.t !== 'k'), real = men_.filter(won); if ((real.length ? real : men_).every(same) || (again && !real.length)) continue; const w = sure(c, men_.map((p) => p.sq), 1, x.way); if (w >= 80 && net >= w * .35 && (!hint || Math.max(...x.prey.map((p) => COST[p.t])) >= Math.min(net, 300) * .5)) return { ...x, v: Math.min(net, w) }; }
    return null;
  });
  const top = t && !(got && (got.v >= t.v || (!got.at && got.v >= 300))) ? t : got, big = top && top.v >= 300; // фигуру берут прямо сейчас — это и скажем, без вилок и пешек, которые будут потом
  const up = R.s.findIndex((x, i) => !(i % 2) && x.up === 'q'); // пешка проходит; если и при другом ходе (too) — дело не в ней, а нового ферзя тут же берут — нужно доказать
  if (up >= 0 && net >= 300 && R.end >= 300 && (!up || !big)) { let at = R.s[up].from; for (let i = up - 2; i >= 0; i -= 2) if (R.s[i].to === at) at = R.s[i].from; const p = c.get(at); let q = at; const too = other_.some((y) => y.from === q && y.t === 'p' && ((q = y.to), y.up === 'q' && !y.eaten)); if (!too && p && p.type === 'p' && p.color === me && (!R.s[up].eaten || runs(c, at, { n: 9000 }))) return { kind: 'pass', v: net, hit: { t: 'p', sq: at }, prey: [], now: up === 0, to: R.s[up].to }; }
  return top;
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
const went = (p) => (she(p.t) ? 'ушла' : 'ушёл'), both = (l) => l.map((p) => (p.t === 'k' ? 'короля' : `${whom(p)} ${p.sq}`)).join(' и ');

// Что показать на доске: squares — только фигуры и клетки, названные в тексте (more и добыча), стрелка by → from — сам ход: взятие или клетка, куда встаёт фигура. from и by равны — стрелки нет
const sign = (on, h, prey) => (kind, text, more = [h.sq], [by_, from] = [h.sq, h.to || prey[0].sq]) => ({ kind, text, from, by: by_, squares: [...new Set([...more, ...prey.map((x) => x.sq)])], on });

// Что потерял: P — доска до хода, m — сделанный ход, Q — доска после него, r — приём соперника
function saidLost(P, m, Q, r) {
  const h = r.hit, p = r.prey[0], res = sign('after', h, r.prey);
  if (r.kind === 'pass') { // держали ли её до хода: тот же вопрос на доске, где ходит соперник
    const end = r.now ? 'становится ферзём' : 'проходит в ферзи', F = P.isCheck() ? null : flip(P), was = F && runs(F, h.sq, { n: 9000 }), is = was === false && runs(Q, h.sq, { n: 9000 }), far = (s) => Math.max(Math.abs(X(s) - X(r.to)), Math.abs(Y(s) - Y(r.to)));
    const left = is && (m.t === 'k' ? far(m.to) > far(m.from) : (F.remove(m.from), runs(F, h.sq, { n: 9000 }))), mv = { t: m.t, sq: m.from }, go = [h.sq, r.to];
    if (left) return res('pass', `${Up(who(mv))} ${went(mv)} с ${m.from} и больше не держит ${on(h)}: она ${end}`, [m.from, h.sq], go);
    return res('pass', was ? `${Up(on(h))} не остановили: она ${end}` : is ? `Теперь ${by(h)} ${end}` : `Пешка соперника с ${h.sq} ${end}`, [h.sq], go);
  }
  if (r.kind === 'fork') return res('fork', `${Up(who(h))} соперника ${r.check ? 'с шахом ' : ''}${h.got ? `берёт ${WORD[h.got][3]} на ${h.to}, и` : `встаёт на ${h.to} —`} это вилка: ${they(h)} бьёт ${both(r.prey)}`, [h.sq, h.to]);
  if (r.kind === 'double') return res('double', `Соперник ${h.got ? `возьмёт ${WORD[h.got][3]}` : 'пойдёт'} на ${h.to}, и под ударом окажутся сразу ${r.prey.map((x) => `${who(x)} на ${x.sq}`).join(' и ')}`, [h.to]);
  if (r.kind === 'line') return res('line', r.prey[0].t === 'k' ? `Шах с ${h.to}: король отойдёт, а за ним ${who(r.prey[1])} на ${r.prey[1].sq} — ${it(r.prey[1])} возьмёт ${who(h)}` : `${Up(who(h))} нападает с ${h.to}: ${who(p)} отойдёт, а за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])} на ${r.prey[1].sq}`, [h.sq, h.to]);
  if (r.kind === 'pin') return h.to ? res('pin', `${Up(who(h))} соперника ${h.got ? 'берёт' : 'встаёт'} на ${h.to} и связывает ${whom(p)} ${p.sq}: за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`, [h.sq, h.to]) : res('pin', `${Up(who(p))} на ${p.sq} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} возьмёт ${who(r.by)}`, [r.by.sq], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('open', `${Up(who(r.mover))} соперника уходит с ${r.mover.sq} и открывает удар: ${by(h)} бьёт ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('guard', `Соперник возьмёт ${on(r.guard)}, а ${they(r.guard)} защищал${a_(r.guard)} ${on(p)}`, [r.guard.sq]);
  if (r.kind === 'trap') return res('trap', `${Up(who(h))} соперника нападёт с ${h.to} на ${whom(p)} ${p.sq}, и ${r.stuck ? `${to(p)} некуда уйти` : `спасти ${it(p)} нельзя`}`, [h.sq, h.to]);
  // взяли: почему это стало можно
  const chk = r.check && p.t === 'p', hits = `${it(p)} бьёт ${chk ? 'с шахом ' : ''}${by(h)}`, F = flip(P), moved = m.to === p.sq, was = F && hit(F, h.sq, p.sq) >= 80;
  if (moved && m.got) return res('trade', `Взяли ${WORD[m.got][3]} на ${p.sq}, но отдали ${whom(p)}: ${hits}`);
  if (moved) return res('into', F && F.attackers(m.from, Q.turn()).length && swap(F, m.from) >= 80 ? `${Up(who(p))} ${went(p)} из-под боя, но и на ${p.sq} ${it(p)} бьёт ${by(h)}` : `${Up(who(p))} встал${a_(p)} на ${p.sq} под удар: ${hits}`);
  if (was && r.bare) return res('left', `${Up(on(p))} не защитили: ${hits}`);
  if (was) return res('left', `${Up(who(p))} на ${p.sq} был${a_(p)} под боем и остал${she(p.t) ? 'ась' : 'ся'} там: ${hits}`);
  const mv = { t: m.t, sq: m.from };
  if (F && LONG.has(h.t) && between(h.sq, m.from, p.sq) && !P.attackers(p.sq, Q.turn()).includes(h.sq)) return res('open', `${Up(who(mv))} ${went(mv)} с ${m.from} и открыл${a_(mv)} дорогу: ${by(h)} бьёт ${on(p)}${chk ? ' с шахом' : ''}`, [h.sq, m.from]);
  if (P.attackers(p.sq, P.turn()).includes(m.from) && !Q.attackers(p.sq, P.turn()).includes(m.to)) return res('unguard', r.free ? `${Up(who(mv))} ${went(mv)} с ${m.from}, и ${who(p)} на ${p.sq} остал${she(p.t) ? 'ась' : 'ся'} без защиты: ${hits}` : `${Up(who(mv))} ${went(mv)} с ${m.from} и больше не защищает ${on(p)}: ${hits}`, [h.sq, m.from]);
  if (r.free) return res('hang', `${Up(who(p))} на ${p.sq} остал${she(p.t) ? 'ась' : 'ся'} без защиты, ${hits}`);
  if (COST[h.t] < COST[p.t]) return res('cheap', `${Up(on(p))} бьёт ${by(h)}, а ${who(h)} дешевле ${of(p)}`);
  return res('weak', `${Up(on(p))} бьёт ${by(h)}, и защиты не хватает`);
}
const they = (p) => (she(p.t) ? 'она' : 'он');

// Что упустил: P — доска до хода, r — свой приём, который был
function saidMissed(r, prev) {
  const h = r.hit, p = r.prey[0], res = sign('before', h, r.prey), could = (x) => (she(x.t) ? 'могла' : 'мог');
  if (r.kind === 'take') return prev && prev.captured && prev.to === p.sq ? res('back', `Соперник взял ${WORD[prev.captured][3]}, а вы не взяли в ответ: ${on(p)} ${could(h)} взять ${by(h)}`)
    : r.free ? res('free', `Не взяли ${on(p)}: ${they(p)} стоял${a_(p)} без защиты, ${it(p)} ${could(h)} взять ${by(h)}`)
      : COST[h.t] < COST[p.t] ? res('gain', `Не взяли ${on(p)}: ${it(p)} ${could(h)} взять ${by(h)}, а ${who(h)} дешевле`) : res('gain', `Не взяли ${on(p)}: ${it(p)} ${could(h)} взять ${by(h)}, защиты там не хватало`);
  if (r.kind === 'pass') return res('missPass', r.now ? `Не провели пешку: ${by(h)} могла стать ферзём` : `${Up(who(h))} с ${h.sq} могла пройти в ферзи`, [h.sq], [h.sq, r.to]);
  if (r.kind === 'fork') return res('missFork', `Упустили вилку: ${by(h)} ${could(h)} напасть сразу на ${both(r.prey)}`);
  if (r.kind === 'double') return res('missDouble', `Упустили двойной удар: под боем оказались бы ${r.prey.map((x) => `${who(x)} на ${x.sq}`).join(' и ')}`, []);
  if (r.kind === 'line') return res('missLine', `Упустили удар: ${by(h)} ${could(h)} напасть на ${whom(p)}, а за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])} на ${r.prey[1].sq}`);
  if (r.kind === 'pin') return h.to ? res('missPin', `Упустили связку: ${by(h)} ${could(h)} связать ${whom(p)} ${p.sq}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`) : res('missPin', `${Up(who(p))} на ${p.sq} был${a_(p)} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} можно было выиграть`, [], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('missOpen', `${Up(who(r.mover))} с ${r.mover.sq} ${could(r.mover)} уйти и открыть удар: ${by(h)} бил${a_(h)} ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('missGuard', `Можно было взять ${on(r.guard)}: ${they(r.guard)} защищал${a_(r.guard)} ${on(p)}`, [r.guard.sq]);
  return res('missTrap', `${Up(on(p))} можно было поймать: напасть на н${it(p)} ${could(h)} ${by(h)}`);
}

// Чем хорош ход для подсказки: тот же приём, но впереди
function saidHint(r, prev) {
  const h = r.hit, p = r.prey[0], res = sign('before', h, r.prey);
  if (r.kind === 'take') return prev && prev.captured && prev.to === p.sq ? res('back', `${Up(on(p))} можно взять в ответ`, []) : r.free ? res('free', `${Up(who(p))} на ${p.sq} стоит без защиты, ${it(p)} можно взять`, [])
    : COST[h.t] < COST[p.t] ? res('gain', `${Up(on(p))} бьёт ${by(h)}, а ${who(h)} дешевле ${of(p)}`) : res('gain', `${Up(on(p))} можно взять: защиты там не хватает`, []);
  if (r.kind === 'pass') return res('missPass', r.now ? 'Пешка станет ферзём' : `Пешка с ${h.sq} проходит в ферзи`, [h.sq], [h.sq, r.to]);
  if (r.kind === 'fork') return res('missFork', `Это вилка: ${who(h)} нападёт сразу на ${both(r.prey)}`);
  if (r.kind === 'double') return res('missDouble', `Двойной удар: под боем окажутся ${r.prey.map((x) => `${who(x)} на ${x.sq}`).join(' и ')}`, []);
  if (r.kind === 'line') return p.t === 'k' ? res('missLine', `Шах с ${h.to}: король отойдёт, а за ним ${who(r.prey[1])} на ${r.prey[1].sq}`, [h.to]) : res('missLine', `${Up(who(h))} нападёт на ${whom(p)}, а за ${she(p.t) ? 'ней' : 'ним'} — ${who(r.prey[1])} на ${r.prey[1].sq}`);
  if (r.kind === 'pin') return h.to ? res('missPin', `${Up(who(h))} свяжет ${whom(p)} ${p.sq}: за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}`) : res('missPin', `${Up(who(p))} на ${p.sq} связан${a_(p)}, за ${she(p.t) ? 'ней' : 'ним'} ${who(r.prey[1])}: ${it(p)} можно выиграть`, [], [r.by.sq, r.by.to || p.sq]);
  if (r.kind === 'open') return res('missOpen', `${Up(who(r.mover))} уйдёт и откроет удар: ${by(h)} бьёт ${on(p)}`, [h.sq, r.mover.sq]);
  if (r.kind === 'guard') return res('missGuard', `${Up(on(r.guard))} стоит взять: ${they(r.guard)} защищает ${on(p)}`, [r.guard.sq]);
  return res('missTrap', `${Up(who(p))} на ${p.sq} попадётся: ${r.stuck ? `${to(p)} некуда уйти` : `спасти ${it(p)} нельзя`}`, []);
}

// ---------- мат ----------
const kingOf = (c, side) => men(c, side).find((p) => p.t === 'k').sq;
const inN = (cp) => Math.round((10000 - Math.abs(cp)) / 10); // мат в стольких ходах, как его пишет Engine
const RU = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' }, ruSan = (m) => (m.san[0] === 'O' ? 'рокировкой' : RU[m.piece] + m.san.replace(/^[NBRQK]/, '').replace(/=([NBRQ])/, (_, k) => '=' + RU[k.toLowerCase()])).replace(/[+#]/, '');
const called = (c, x) => { const y = c.move({ from: x.from, to: x.to, promotion: x.up || undefined }), s = ruSan(y) + (c.isCheckmate() ? ' и поставит мат' : c.isCheck() ? ' с шахом' : ''); c.undo(); return s; }, begin = (c, x) => 'с ' + called(c, x).replace('рокировкой', 'рокировки'); // ход словами: «Фxh6 с шахом»; начнёт с него
function saidMate(P, m, Q, line) { // соперник ставит мат после хода m
  const x = find(Q, line.pv[1]); if (!x) return null; const h = { t: x.t, sq: x.from }, me = P.turn(), k = kingOf(Q, me), n = Math.max(1, inN(line.cp)), res = (kind, text, more = []) => ({ kind, text, from: x.to, by: h.sq, squares: [...new Set([...(/корол/i.test(text) ? [k] : []), h.sq, x.to, ...more])], on: 'after' });
  const home = me === 'w' ? '1' : '8', up = me === 'w' ? '2' : '7', lock = [-1, 0, 1].map((i) => String.fromCharCode(k.charCodeAt(0) + i)).filter((f) => f >= 'a' && f <= 'h').map((f) => Q.get(f + up)); // свои пешки перед королём
  const shut = k[1] === home && x.to[1] === home && (x.up || x.t === 'r' || x.t === 'q') && lock.every((p) => p && p.color === me && p.type === 'p');
  if (mates(Q, line.pv[1], 1, { n: 99 })) {
    if (shut) return res('back-rank', `Король заперт своими пешками: ${by(h)} ставит мат на ${x.to}`); const F = flip(P), y = F && find(F, line.pv[1]);
    if (y && play(F, y, () => F.isCheckmate())) return res('mate1', `${Up(by(h))} уже грозил${a_(h)} матом на ${x.to}, а король остался без защиты`);
    return m.t === 'k' ? res('mate1', `Король встал на ${k}, и теперь ${by(h)} ставит мат на ${x.to}`) : res('mate1', `${Up(who({ t: m.t }))} ${went({ t: m.t })} с ${m.from}, и теперь ${by(h)} ставит мат на ${x.to}`, [m.from]);
  }
  if (n === 2 && mates(Q, line.pv[1], 2, { n: 6000 })) return shut ? res('back-rank', `Король заперт своими пешками: ${by(h)} даст шах на ${x.to}, а потом мат`) : res('mate2', `Теперь короля не спасти: мат в два хода, соперник начнёт ${begin(Q, x)}`);
  return n > 1 && run(Q, line.pv.slice(1), 60).mate ? res('mateN', `Теперь короля не спасти: соперник начнёт ${begin(Q, x)}`) : null;
}
function saidMyMate(P, best, hint) { // свой мат
  const x = find(P, best.pv[0]); if (!x) return null; const h = { t: x.t, sq: x.from }, k = kingOf(P, other(P.turn())), n = Math.max(1, inN(best.cp)), res = (kind, text, squares) => ({ kind, text, from: x.to, by: h.sq, squares, on: 'before' }), go = [h.sq, x.to];
  if (mates(P, best.pv[0], 1, { n: 99 })) return hint ? res('missMate1', 'Это мат: у короля соперника не останется ни одного хода', [k]) : res('missMate1', `Здесь был мат в один ход: его ставил${a_(h)} ${by(h)} на ${x.to}`, go);
  if (n === 2 && mates(P, best.pv[0], 2, { n: 6000 })) return hint ? res('missMate2', `Отсюда мат в два хода, начинает ${by(h)}`, [h.sq]) : res('missMate2', `Здесь был мат в два хода: начать надо было ${begin(P, x)}`, go);
  return n > 1 && run(P, best.pv, 60).mate ? hint ? res('missMateN', `Король соперника пойман: дело идёт к мату, начинает ${by(h)}`, [k, h.sq]) : res('missMateN', `Упустили мат: король соперника был пойман, начать надо было ${begin(P, x)}`, [k, ...go]) : null;
}

// Просто хороший ход: спасает, защищает от мата, прячет короля. pv — вариант: ушли с шахом, а потом берём то, что и так стояло под боем
function saidCalm(P, a, pv) {
  const me = P.turn(), foe = other(me), F = flip(P), h = { t: a.t, sq: a.from }, res = (kind, text, from, by_, more = [a.from]) => ({ kind, text, from, by: by_, squares: [...new Set([from, by_, ...more])], on: 'before' });
  if (F && !P.isCheck()) {
    const threat = all(F).find((x) => play(F, x, () => F.isCheckmate())), k = kingOf(P, me), after = play(P, a, () => all(P).some((x) => play(P, x, () => P.isCheckmate())));
    if (threat && !after) return res('stopMate', `${Up(by({ t: threat.t, sq: threat.from }))} грозит матом на ${threat.to}, этот ход спасает короля`, threat.to, threat.from, [k]);
    const pawn = men(F, foe).find((p) => p.t === 'p' && Math.abs(Y(p.sq) - (foe === 'w' ? 7 : 0)) < 4 && runs(F, p.sq, { n: 3000 }) && play(P, a, () => runs(P, p.sq, { n: 3000 })) === false); // без этого хода она прошла бы
    if (pawn && !after && a.to === pawn.sq) return res('stopPass', `${Up(who(h))} берёт ${on(pawn)}: иначе она прошла бы в ферзи`, pawn.sq, a.from);
    const way = pawn && [1, 2, 3, 4].map((i) => pawn.sq[0] + (+pawn.sq[1] + (foe === 'w' ? i : -i))).filter((z) => /[1-8]$/.test(z) && z.length < 3).concat(pawn.sq); // стережёт сама: стоит на пути или бьёт его
    if (pawn && !after && play(P, a, () => way.some((z) => z === a.to || P.attackers(z, me).includes(a.to)))) return { ...res('stopPass', `${Up(who(h))} не пускает в ферзи ${on(pawn)}`, a.to, a.from), squares: [a.from, pawn.sq] };
    const need = men(P, me).filter((p) => p.t !== 'k').map((p) => ({ ...p, v: swap(F, p.sq) })).filter((p) => p.v >= 80).sort((x, y) => y.v - x.v)[0]; // кто под боем
    const pay = play(P, a, () => settle(P)), clash = need && a.got && need.sq !== a.from && F.attackers(need.sq, foe).includes(a.to) ? worth(a) : 0; // взяли того, кто бил, и нас взяли в ответ — размен
    if (need && !after && pay - clash < 80) { // после хода терять нечего; чем именно он помог — только если видно на доске
      const z = need.sq, foes = F.attackers(z, foe).filter((q) => hit(F, q, z) >= 80).map((q) => ({ t: F.get(q).type, sq: q })), by_ = foes[0] || h, castle = a.t === 'k' && Math.abs(X(a.from) - X(a.to)) === 2, left = play(P, a, () => foes.filter((q) => q.sq !== a.to && P.attackers(z, foe).includes(q.sq)));
      if (foes.length && z === a.from) {
        const chk = play(P, a, () => P.isCheck()), y = chk && run(P, pv, 3).s[2];
        if (y && y.got && y.from !== a.to && y.to !== a.to && hit(P, y.from, y.to) >= 80 && play(P, a, () => sure(P, [y.to])) >= 80) return res('save', `${Up(who(need))} уходит из-под боя с шахом, а потом ${by({ t: y.t, sq: y.from })} возьмёт ${on({ t: y.got, sq: y.to })}`, y.to, y.from);
        return res('save', `${Up(who(need))} уходит из-под боя${chk ? ' с шахом' : ''}: на ${z} ${it(need)} бьёт ${by(by_)}`, z, by_.sq);
      }
      const eat = foes.find((q) => q.sq === a.to); if (eat && !left.length) return res('save', `${Up(who(h))} берёт ${whom(eat)}, котор${she(eat.t) ? 'ая' : 'ый'} бил${a_(eat)} ${on(need)}`, z, eat.sq);
      const shut = foes.find((q) => LONG.has(q.t) && between(q.sq, a.to, z)); if (shut && !a.got && !left.length) return res('save', `${Up(by(h))} закрывает дорогу: ${by(shut)} бьёт ${on(need)}`, z, shut.sq);
      if (left.length && !castle && !P.attackers(z, me).includes(a.from) && play(P, a, () => P.attackers(z, me).includes(a.to))) return res('save', `${Up(by(h))} защищает ${on(need)}: ${it(need)} бьёт ${by(left[0])}`, z, left[0].sq);
    }
  }
  if (a.t === 'k' && Math.abs(X(a.from) - X(a.to)) === 2) return res('castle', 'Рокировка прячет короля и выводит ладью', a.from, a.from);
  return null;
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
  const of_ = (g, f) => 'qrbnp'.split('').filter((t) => d[t] * g > 0).map((t) => (Math.abs(d[t]) > 4 ? '' : much(t, Math.abs(d[t]), f))), got = of_(1, 0), lost = of_(-1, got.length ? 3 : 1); if (!lost.length || lost.concat(got).includes('')) return '';
  return got.length ? `у вас ${row(got)} за ${row(lost)}` : `вы останетесь без ${row(lost)}`;
}
// Причина не доказана: говорим только то, что видно на доске, — ответ соперника и, если фигур к спокойному концу варианта стало меньше, а при лучшем ходе не стало, чего не хватит
function tale(fen, Q, line, best) {
  const u = line.pv[1], x = u && find(Q, u); if (!x) return null; const first = `Соперник ответит ${called(Q, x)}`;
  const calm = walk(fen, line.pv, 12).filter((w) => w.calm && w.k > 1), last = calm.filter((w) => w.k < 9).pop(), end = last && calm.find((w) => w.k < 9 && Math.abs(w.net - last.net) <= 50 && calm.every((x) => x.k < w.k || x.net <= w.net + 50)), B = walk(fen, best.pv, 8), b = B.filter((w) => w.calm).pop() || B[B.length - 1];
  const said = end && end.net <= -80 && b && b.net >= end.net + 80 && trade(end), n = end ? end.k >> 1 : 0, text = said ? `${first}, и ${n > 1 ? `через ${['два', 'три', 'четыре'][n - 2]} хода ` : ''}${said}` : first;
  return { x, text: text.length > 90 ? first : text, k: said && text.length <= 90 ? end.k : 0 };
}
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
export function why(fen, line, { best = null, prev = null, plain = false, wait = 4, only = '' } = {}) {
  let P; try { P = new Chess(fen); } catch (e) { return null; } line = line_(line); const m = find(P, line.pv[0]); if (!m) return null;
  if (!best) { const own = line.cp > 9000 && saidMyMate(P, line, true); if (own) return own; const t = trick(P, line.pv, 0, 0, [], false, true), u = !t || (t.kind === 'take' && t.prey[0].t === 'p') ? saidCalm(P, m, line.pv) : null; return t && !(u && u.kind === 'stopPass') ? saidHint(t, prev) : u; } // пешка чуть не прошла — это важнее, чем «её можно взять»
  best = line_(best); const Q = new Chess(fen); Q._makeMove(m.m);
  const edge = () => {
    const t = tale(fen, Q, line, best), a = chance(best.cp), z = chance(line.cp); if (t) return { kind: 'edge', text: t.text, from: t.x.to, by: t.x.from, squares: t.x.t === 'k' && Math.abs(X(t.x.from) - X(t.x.to)) === 2 ? [t.x.from] : [t.x.from, t.x.to], on: 'after', ...(t.k ? { show: Math.min(t.k, FAR) } : {}) };
    return { kind: 'edge', text: a <= 42 ? 'Соперник и так стоял лучше, а после этого хода — намного лучше' : z <= 42 ? 'После этого хода у соперника перевес' : a >= 60 && z <= 58 ? 'После этого хода перевес пропал: силы равны' : a >= 60 ? 'После этого хода перевес стал меньше' : 'После этого хода играть стало труднее', from: m.to, by: m.to, squares: [m.to], on: 'after' }; // ответа в варианте нет
  };
  if (Q.isStalemate()) return { kind: 'stale', text: 'Это пат: король не под шахом, а ходить сопернику нечем. Вместо победы — ничья', from: m.to, by: m.to, squares: [kingOf(Q, Q.turn())], on: 'after' };
  if (Q.isCheckmate()) return null; if (plain) return edge();
  // мат ближе двух ходов важнее всего
  const theirs = line.cp < -9000 ? saidMate(P, m, Q, line) : null, ours = best.cp > 9000 && line.cp < 9000 ? saidMyMate(P, best) : null;
  if (theirs && theirs.kind !== 'mateN') return theirs; if (ours && ours.kind !== 'missMateN') return ours;
  // фигуры: что отдали и что не взяли. Причина должна объяснять заметную часть потери (фигуры всегда довольно), а лучший ход — её избегать
  const L = run(P, line.pv), B = run(P, best.pv), drop = cut(best.cp) - cut(line.cp), fits = (r, k = .22, one = '') => r && (r.v >= Math.min(drop * (r.at ? .3 : k), 300) || (r.kind === 'take' && !r.at && one && only.includes(one)));
  // Названная потеря должна пропадать при другом ходе: ту же фигуру на той же клетке берут и там — причина не в ней. Не в счёт, если туда пришла другая; kept — там её отбили бы, а здесь она без защиты
  const met = (l, k) => l.filter((_, i) => i % 2 === k).map((y) => (!y.got ? y : y.o && !(k && y.o === m.from && y.to === m.to) ? { ...y, got: '' } : { ...y, kept: !!k && !!y.paid }));
  const seek = (had, got) => { // had и got — чем кончатся варианты сыгранного и лучшего хода
    const foe = trick(Q, line.pv.slice(1), worth(m) - got, wait, met(B.s, 1), only.includes('-')), own = trick(P, best.pv, had, 0, met(L.s, 0), only.includes('+'));
    const l = fits(foe, .22, '-') && !(foe.kind === 'take' && foe.v < worth(m) + 80) && foe, o = fits(own, prev && prev.captured && own && own.kind === 'take' && own.prey[0].sq === prev.to ? .15 : .22, '+') && !(m.got && own.prey.some((x) => x.sq === m.to)) && own; // размен поровну — не «отдали»; взяли ту же фигуру — не «не взяли»
    // ладью или ферзя можно было взять прямо сейчас — это виднее, чем пешка, которая пройдёт потом
    return l && (!o || (l.v >= o.v && !(l.kind === 'pass' && !l.now && o.kind === 'take' && o.v >= 500))) ? { r: l, say: () => saidLost(P, m, Q, l) } : o ? { r: o, say: () => saidMissed(o, prev) } : null;
  };
  let top = seek(L.end, B.end); if (!top) { const [x, y] = [[line, L], [best, B]].map(([l, r]) => (r.mate ? r.end : (walk(fen, l.pv, 12).filter((w) => w.calm).pop() || { net: r.end }).net)); if (x !== L.end || y !== B.end) top = seek(x, y); } // вариант мог оборваться посреди размена: тогда верим последней спокойной доске
  const far = theirs || ours; if (far && (!top || top.r.v < 500)) return far; // дальний мат важнее мелочи, но потерянную ладью или ферзя понять проще
  if (top) return top.say();
  // фигуры целы, но король сам отказался от рокировки, а в лучшем варианте она есть
  const b = find(P, best.pv[0]), rook = (c) => /[KQ]/.test(c.fen().split(' ')[2].replace(P.turn() === 'w' ? /[kq]/g : /[KQ]/g, '').toUpperCase());
  if (m.t === 'k' && !m.got && Math.abs(X(m.from) - X(m.to)) === 1 && b && b.t !== 'k' && L.end >= B.end && B.s.some((x, i) => !(i % 2) && x.t === 'k' && Math.abs(X(x.from) - X(x.to)) === 2) && rook(P) && men(P, other(P.turn())).some((p) => p.t === 'q')) return { kind: 'castle', text: `Король ушёл с ${m.from}: рокировки больше не будет, а в центре ему опасно`, from: m.to, by: m.to, squares: [m.from, m.to], on: 'after' };
  return edge();
}

// ---------- вся партия ----------
const GRAB = new Set(['into', 'left', 'trade', 'hang', 'unguard', 'open', 'cheap', 'weak']); // причины вида «его бьёт такой-то»
const EASE = { 'back-rank': 0, mate1: 0, missMate1: 0, stale: 0, trade: 1, into: 1, left: 1, unguard: 1, hang: 1, free: 1, back: 1, cheap: 1, gain: 1, mate2: 2, missMate2: 2, pass: 2, missPass: 2, weak: 2, castle: 2, open: 2, fork: 2, missFork: 2, double: 2, missDouble: 2, trap: 3, missTrap: 3, line: 3, missLine: 3, pin: 3, missPin: 3, guard: 3, missOpen: 3, missGuard: 3, mateN: 5, missMateN: 5, edge: 9 }; // что ребёнку понять проще
export const stopped = () => Object.assign(new Error('Разбор отменён'), { name: 'AbortError' });
// Один вопрос движку: ждём очередь, спрашиваем, а при отмене снимаем только свой вопрос — чужой не трогаем
async function ask(engine, fen, o, signal) {
  const halt = () => { if (signal && signal.aborted) throw stopped(); }; halt();
  for (let q = null; q !== engine.seq;) { q = engine.seq; await q.catch(() => {}); halt(); }
  if (o.fresh && engine.w) engine.w.postMessage('ucinewgame'); // забыть прежние позиции: та же партия — тот же разбор
  const job = engine.think(fen, o); if (!signal) return job;
  return new Promise((res, rej) => { const off = () => { if (engine.w) engine.w.postMessage('stop'); rej(stopped()); }; signal.addEventListener('abort', off, { once: true }); job.then(res, rej).finally(() => signal.removeEventListener('abort', off)); });
}

// moves — ходы партии (строка или массив uci), me — сторона человека, mode — 'friend': смотрим обе стороны, won — кто победил ('w', 'b', ''), если известно, z — начальная позиция, если необычная.
// onFirst(ошибка) — первая найденная, она точно останется в ответе; onProgress(0…1); signal — отмена: обещание тут же отклоняется с AbortError, движок свободен.
// → { turning, mistakes, count, good }. mistakes может быть пуст и при count > 0: ошибки мелкие, причина не доказана. Ошибка: { ply — номер полухода с нуля, side, uci, before, after, loss — шансы, why, line — чем накажут, best: { uci, line, show, why } }. show (у why и у best) — сколько полуходов line показать, вместе с самим ходом
export async function review(engine, { moves, me = 'w', mode = 'bot', won, z }, { onProgress = () => {}, onFirst = () => {}, signal = null } = {}) {
  const list = Array.isArray(moves) ? moves : String(moves || '').split(' ').filter(Boolean), g = z ? new Chess(z) : new Chess(), fens = [g.fen()], step = [];
  for (const u of list) { let m; try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; } step.push({ uci: u, side: m.color, captured: m.captured || '', to: m.to }); fens.push(g.fen()); }
  const n = step.length, over = g.isCheckmate() ? 'mate' : g.isDraw() || g.isThreefoldRepetition() ? 'draw' : '', again = g.isThreefoldRepetition() && !g.isStalemate(), S = [], both_ = mode === 'friend', mine = (i) => both_ || step[i].side === me;
  const think = (fen, o) => ask(engine, fen, o, signal), empty = { turning: null, mistakes: [], count: 0, good: null }; if (!n) return empty;
  const score = async (i, o) => (i === n && over ? { cp: over === 'mate' ? -10000 : 0, lines: [] } : ((r) => ({ cp: r.lines[0] ? r.lines[0].cp : 0, lines: r.lines }))(await think(fens[i], o)));
  const lost = (i, a = S[i], z = S[i + 1]) => (a.lines[0] && a.lines[0].uci === step[i].uci ? 0 : chance(a.cp) - chance(-z.cp));
  const live = (i, a = S[i], z = S[i + 1]) => chance(a.cp) > LOST && chance(-z.cp) < WON;
  const near = (i) => a_mate(S[i].cp) && S[i + 1].cp > -9000 && !(over === 'mate' && n - i <= 5), a_mate = (cp) => cp > 9000 && inN(cp) <= 1; // выигрывал и так, но пропустил мат в один ход; поставил его через ход-другой — не ошибка

  // Спорное место глубже: и ход, и лучший ход, по нескольку вариантов — причину берём ту, что проще понять
  const deep = {}; const check = async (i) => {
    if (i in deep) return deep[i]; const A = await score(i, { depth: 14, pv: 2, ms: 300 }), Z = await score(i + 1, { depth: 13, pv: 3, ms: 300 });
    if (Math.abs(lost(i, A, Z) - LIMIT) < 5 && A.lines.length && Z.lines.length) for (const [k, x] of [[i, A], [i + 1, Z]]) { const d = await score(k, { depth: 16, ms: 400 }), t = d.lines[0], old = x.lines.findIndex((l) => l.uci === t.uci); x.cp = d.cp; if (old >= 0) x.lines.splice(old, 1); x.lines.unshift(t); } // на самой границе — ещё глубже
    const loss = lost(i, A, Z), gap = (l) => l.length > 1 && chance(l[0].cp) - chance(l[1].cp) >= loss * .5, only = (gap(Z.lines) ? '-' : '') + (gap(A.lines) ? '+' : ''), easy = a_mate(A.cp) && Z.cp > -9000; S[i] = { ...S[i], cp: A.cp }; S[i + 1] = { ...S[i + 1], cp: Z.cp };
    if (!A.lines.length || (easy ? chance(-Z.cp) < WON && loss < LIMIT : loss < LIMIT || !live(i, A, Z))) return (deep[i] = null);
    const u = step[i].uci, prev = i ? step[i - 1] : null, mk = (l) => ({ uci: u, cp: l ? -l.cp : -Z.cp, pv: [u, ...(l ? l.pv : [])] }), list = [];
    for (const [ai, a] of A.lines.entries()) if (a.uci !== u && chance(a.cp) >= chance(A.cp) - 4) for (const [zi, z] of (Z.lines.length ? Z.lines : [null]).entries()) {
      const l = mk(z); if (zi && chance(a.cp) - chance(l.cp) < Math.max(LIMIT, loss * .7)) continue;
      const w = i === n - 1 && again ? { kind: 'repeat', text: 'Позиция повторилась третий раз, и это ничья, а перевес был', from: step[i].to, by: step[i].to, squares: [step[i].to], on: 'after' } : why(fens[i], l, { best: a, prev, only: only.replace(zi ? '-' : '', '').replace(ai ? '+' : '', '') }), v = (EASE[w ? w.kind : 'edge'] || 0) + ai + zi * .6 + (/[rbn]$/.test(a.uci.slice(4)) ? 1.5 : 0); // в ладью вместо ферзя превращаем, только если ферзь хуже
      if (w) list.push({ v, w, l, a, far: ai + zi });
    }
    // «его бьёт слон», но в варианте соперник сперва ходит иначе: спросим движок, объясняет ли именно это взятие большую часть потери
    let top = null; for (const x of list.sort((a, b) => a.v - b.v)) {
      const act = x.w.by + x.w.from, c = new Chess(fens[i + 1]), y = find(c, act) || find(c, act + 'q'); if (!GRAB.has(x.w.kind) || (x.l.pv[1] || '').startsWith(act) || (!y && x.w.kind === 'open')) { top = x; break; } // вскрытый удар начинают другим ходом
      if (!y) continue; c._makeMove(y.m); const d = await think(c.fen(), { depth: 12, ms: 200 }); if (d.lines[0] && chance(A.cp) - chance(d.lines[0].cp) >= loss * .6) { top = x; break; }
      const w = why(fens[i], x.l, { best: x.a, prev, wait: 0 }); if (w && w.kind !== 'edge') { top = { ...x, w }; break; } // не оно: что даёт первый же ответ
    }
    if (list.length && (!top || top.w.kind === 'edge')) { const { l, a } = [...list].sort((x, y) => x.far - y.far)[0]; top = { l, a, w: why(fens[i], l, { best: a, plain: true }) }; }
    if (!top) return (deep[i] = null); top.w.show = top.w.show || reel(fens[i], top.l.pv); return (deep[i] = { ply: i, side: step[i].side, uci: u, before: Math.round(chance(A.cp)), after: Math.round(chance(-Z.cp)), loss: Math.round(loss), why: top.w, line: top.l.pv, best: { uci: top.a.uci, line: top.a.pv, show: reel(fens[i], top.a.pv, true), why: why(fens[i], top.a, { prev }) } });
  };
  const small = (m) => m.why.kind === 'edge' && m.loss < BIG; // мелкую без доказанной причины не показываем: сказать о ней нечего
  let first = null; const tell = (m) => { if (!first && m && !small(m)) { first = m; onFirst(m); } };

  for (let i = 0; i <= n; i++) { // первый проход: быстро по всем позициям
    S[i] = await score(i, { depth: 12, ms: 200, fresh: !i }); onProgress(.7 * (i + 1) / (n + 1));
    if (i && !first && mine(i - 1) && live(i - 1) && lost(i - 1) >= 2 * LIMIT) { const m = await check(i - 1); if (m && m.loss >= BIG) tell(m); }
  }
  const C = S.map((s, i) => { const w = fens[i].split(' ')[1] === 'w'; return w ? chance(s.cp) : 100 - chance(s.cp); }), open = step.map((_, i) => i), size = (i) => lost(i);
  const doubt = open.filter((i) => mine(i) && live(i) && size(i) >= LIMIT - 4).map((i) => [size(i), i]), mate = open.find((i) => mine(i) && near(i) && !live(i)); if (mate !== undefined) doubt.push([LIMIT, mate]);
  doubt.sort((a, b) => b[0] - a[0]); const found = []; for (const [k, [, i]] of doubt.entries()) { const m = await check(i); if (m) { found.push(m); tell(m); } onProgress(.7 + .2 * (k + 1) / doubt.length); }
  // три главных: по потере шансов; без названной причины — только крупные и с уступкой, одну и ту же беду дважды не показываем. Мелкие без причины остаются в count
  const heavy = (m) => Math.max(m.loss, LIMIT) * (m.why.kind === 'edge' ? .7 : 1), same = (a, b) => a.side === b.side && a.why.kind === b.why.kind && a.why.from === b.why.from && a.why.by === b.why.by && Math.abs(a.ply - b.ply) < 7, main = first ? [first] : [];
  for (const m of [...found].sort((a, b) => heavy(b) - heavy(a))) if (main.length < 3 && !small(m) && !main.some((x) => x === m || same(x, m))) main.push(m); main.sort((a, b) => a.ply - b.ply);

  // какой ход решил партию: самая большая потеря проигравшего после того, как силы в последний раз были равны
  const last = C[n], win = over === 'draw' ? '' : over === 'mate' ? step[n - 1].side : won !== undefined ? won : last >= 75 ? 'w' : last <= 25 ? 'b' : ''; let turning = null;
  if (win) { const W = C.map((c) => (win === 'w' ? c : 100 - c)); let j = n; while (j > 0 && W[j] >= 55) j--; const k = open.filter((i) => i >= j && step[i].side !== win).sort((a, b) => W[b + 1] - W[b] - (W[a + 1] - W[a]))[0]; if (k !== undefined && W[k + 1] - W[k] >= LIMIT) { const m = await check(k); if (m) turning = { ply: k, side: step[k].side, uci: step[k].uci, before: m.before, after: m.after, why: m.why }; } }
  onProgress(.93);

  // сильный ход: единственный, который выигрывал или спасал, и не само собой разумеется — не взятие даром, не ответное взятие
  let good = null; const strong = [];
  for (const i of open) if (mine(i) && i > 7 && S[i].lines[0] && S[i].lines[0].uci === step[i].uci && chance(S[i].cp) >= 40 && !(step[i].captured && step[i - 1].to === step[i].to)) { const c = new Chess(fens[i]), a = find(c, step[i].uci); if (a && all(c).length > 3 && !(a.got && take(c, a) >= 80)) strong.push(i); }
  for (const i of strong) { const r = await think(fens[i], { depth: 9, pv: 2, ms: 200 }), l = r.lines; if (l.length > 1 && l[0].uci === step[i].uci && chance(l[0].cp) - chance(l[1].cp) >= 25) { const d = await think(fens[i], { depth: 14, pv: 2, ms: 500 }), [x, y] = d.lines; if (!y || x.uci !== step[i].uci) continue; const a = chance(x.cp), z = chance(y.cp); if (a - z < 25 || a < 40 || (good && good.gap >= a - z)) continue; good = { ply: i, side: step[i].side, uci: step[i].uci, gap: Math.round(a - z), text: a >= 70 ? 'Единственный ход, который вёл к победе' : z <= 30 ? 'Единственный ход, который спасал партию' : 'Единственный ход, который держал равновесие', line: x.pv, show: reel(fens[i], x.pv, true), why: why(fens[i], x) }; } }
  onProgress(1); return { turning, mistakes: main, count: found.length, good };
}
