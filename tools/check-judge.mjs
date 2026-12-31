// Разбор партий (js/judge.js): находит ли ошибку и верно ли называет причину.
// Запуск: node tools/check-judge.mjs [секунд на партии соперников, по умолчанию 60] [папка с партиями, по умолчанию .work] [часть названия — прогнать только эти случаи] [-v — показать все причины]
// Партии пишет node tools/check-bots.mjs. SEED — другие партии, TOP=1200 — только слабее этой силы, LOG=файл — сложить найденное. Каждую причину перепроверяет код ниже: он читает готовую фразу, смотрит на свою доску (не chess.js и не judge.js) и спрашивает движок, правда ли от этого хуже.
import { Engine } from '../js/bots.js';
import { review, why, reel, chance, LIMIT, BIG, LOST, WON } from '../js/judge.js';
import { make } from './check-bots.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let fails = 0; const ok = (c, t) => { console.log((c ? '✓ ' : '✗ ') + t); if (!c) fails++; return c; };

// ---------- своя доска: клетки 0…63, a1 — 0 ----------
const at = (s) => s.charCodeAt(0) - 97 + (s.charCodeAt(1) - 49) * 8, nm = (i) => 'abcdefgh'[i % 8] + (Math.floor(i / 8) + 1), PRICE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const JUMP = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], ROOK = [[1, 0], [-1, 0], [0, 1], [0, -1]], BISHOP = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
export function board(fen) { const [p, turn, , ep] = fen.split(' '), b = new Array(64).fill(''); p.split('/').forEach((row, i) => { let f = 0; for (const c of row) if (c > '0' && c < '9') f += +c; else b[(7 - i) * 8 + f++] = c; }); return { b, turn, ep: ep && ep !== '-' ? at(ep) : -1 }; }
const col = (c) => (c ? (c < 'a' ? 'w' : 'b') : ''), typ = (c) => c.toLowerCase(), foe = (c) => (c === 'w' ? 'b' : 'w');
function reach(B, i) { // клетки, которые фигура бьёт
  const c = B.b[i], x = i % 8, y = Math.floor(i / 8), out = [], step = (l, far) => { for (const [dx, dy] of l) for (let k = 1; k <= far; k++) { const a = x + dx * k, b = y + dy * k; if (a < 0 || a > 7 || b < 0 || b > 7) break; out.push(b * 8 + a); if (B.b[b * 8 + a]) break; } };
  const t = typ(c); if (t === 'p') step(col(c) === 'w' ? [[-1, 1], [1, 1]] : [[-1, -1], [1, -1]], 1); if (t === 'n') step(JUMP, 1); if (t === 'k') step([...ROOK, ...BISHOP], 1); if (t === 'r' || t === 'q') step(ROOK, 8); if (t === 'b' || t === 'q') step(BISHOP, 8); return out;
}
const hitters = (B, z, side) => B.b.map((c, i) => i).filter((i) => col(B.b[i]) === side && reach(B, i).includes(z)), king = (B, side) => B.b.indexOf(side === 'w' ? 'K' : 'k'), inCheck = (B, side) => hitters(B, king(B, side), foe(side)).length > 0;
export function go(B, u) { const N = { b: B.b.slice(), turn: foe(B.turn), ep: -1 }, a = at(u), z = at(u.slice(2, 4)), c = N.b[a], t = typ(c); if (t === 'p' && z === B.ep && !N.b[z] && a % 8 !== z % 8) N.b[z + (B.turn === 'w' ? -8 : 8)] = ''; if (t === 'p' && Math.abs(a - z) === 16) N.ep = (a + z) / 2; if (t === 'k' && Math.abs(a - z) === 2) { const r = z > a ? a + 3 : a - 4; N.b[(a + z) / 2] = N.b[r]; N.b[r] = ''; } N.b[a] = ''; N.b[z] = u[4] ? (B.turn === 'w' ? u[4].toUpperCase() : u[4]) : c; return N; }
export function legal(B) { // все ходы, кроме рокировок: на мат, пат и взятия они не влияют
  const out = [], me = B.turn; for (let i = 0; i < 64; i++) if (col(B.b[i]) === me) {
    const t = typ(B.b[i]); let to = reach(B, i).filter((z) => col(B.b[z]) !== me); if (t === 'p') { const d = me === 'w' ? 8 : -8; to = to.filter((z) => B.b[z] || z === B.ep); if (!B.b[i + d]) { to.push(i + d); if (Math.floor(i / 8) === (me === 'w' ? 1 : 6) && !B.b[i + 2 * d]) to.push(i + 2 * d); } }
    for (const z of to) for (const up of t === 'p' && (z > 55 || z < 8) ? ['q', 'r', 'b', 'n'] : ['']) { const u = nm(i) + nm(z) + up; if (!inCheck(go(B, u), me)) out.push(u); }
  } return out;
}
const mated = (B) => inCheck(B, B.turn) && !legal(B).length, turned = (B) => ({ b: B.b, turn: foe(B.turn), ep: -1 });
// Сколько выиграет тот, чей ход, если брать только на клетке z: полный перебор взятий, а не «самой дешёвой фигурой»
function spoils(B, z) { let v = 0; if (typ(B.b[z]) === 'k') return 0; for (const i of hitters(B, z, B.turn)) { const last = z > 55 || z < 8, u = nm(i) + nm(z) + (typ(B.b[i]) === 'p' && last ? 'q' : ''); if (B.b[z] && col(B.b[z]) !== B.turn && !inCheck(go(B, u), B.turn)) v = Math.max(v, gain(B, u)); } return v; }
function gain(B, u) { const z = at(u.slice(2, 4)), t = B.b[z] ? PRICE[typ(B.b[z])] : typ(B.b[at(u)]) === 'p' && z === B.ep ? 1 : 0; return t + (u[4] ? PRICE[u[4]] - 1 : 0) - spoils(go(B, u), z); }
const can = (B, u) => legal(B).find((x) => x.slice(0, 4) === u) || '', strict = (a, m, z) => { const dx = Math.sign(z % 8 - a % 8), dy = Math.sign(Math.floor(z / 8) - Math.floor(a / 8)); for (let i = a + dx + dy * 8, k = 0; i !== z && k < 8 && i >= 0 && i < 64; i += dx + dy * 8, k++) if (i === m) return true; return false; };
const best = (B) => { let v = 0; for (let z = 0; z < 64; z++) if (B.b[z] && col(B.b[z]) !== B.turn) v = Math.max(v, spoils(B, z)); return v; }; // лучший размен на доске
// Что возьмут наверняка именно на клетках zs, что бы ни ответил тот, чей ход; от шаха сначала уходят. way — [откуда бьют, кого насквозь]: кто закрылся или взял бьющего, того берут самого
const falls = (B, zs, deep = 1, way = []) => { const l = legal(B); if (!l.length) return inCheck(B, B.turn) ? 99 : 0; return Math.min(...l.map((u) => {
  const a = at(u), z = at(u.slice(2, 4)), M = go(B, u), t = zs.map((x) => (x === a ? z : x)).concat(z === way[0] || (way.length > 1 && strict(way[0], z, way[1])) ? z : []), paid = (B.b[z] ? PRICE[typ(B.b[z])] : 0) + (u[4] ? PRICE[u[4]] - 1 : 0); let v = Math.max(0, ...t.map((x) => spoils(M, x)));
  if (v - paid < .8 && deep && inCheck(M, M.turn)) for (const y of legal(M)) { const c = at(y.slice(2, 4)); v = Math.max(v, (M.b[c] ? PRICE[typ(M.b[c])] : 0) + falls(go(M, y), t.filter((x) => x !== c), 0)); } return v - paid; })); };
const forced = (B, u, n) => { const N = go(B, u), l = legal(N); if (!l.length) return inCheck(N, N.turn); return n > 1 && l.every((r) => { const M = go(N, r); return legal(M).some((x) => forced(M, x, n - 1)); }); };

// ---------- что сказано: разобрать фразу и сверить с доской ----------
const NOM = { пешка: 'p', конь: 'n', слон: 'b', ладья: 'r', ферзь: 'q', король: 'k' }, ACC = { пешку: 'p', коня: 'n', слона: 'b', ладью: 'r', ферзя: 'q', короля: 'k' }, GEN = { пешки: 'p', коня: 'n', слона: 'b', ладьи: 'r', ферзя: 'q' };
const rx = (s) => new RegExp('^' + s.replace(/\?/g, '\\?').replace(/\(/g, '(?:').replace(/NOM/g, `(${Object.keys(NOM).join('|')})`).replace(/ACC/g, `(${Object.keys(ACC).join('|')})`).replace(/GEN/g, `(${Object.keys(GEN).join('|')})`).replace(/SQ/g, '([a-h][1-8])') + '$', 'i');
const she = (t) => t === 'p' || t === 'r';
// P — до хода, Q — после, m — ход, S — чей удар: для потерь соперник, для упущенного сам. Возврат: '' — верно, иначе что не так; act — ход, который фраза обещает (его проверит движок)
const FACTS = []; const fact = (s, f) => FACTS.push([rx(s), f]);
const is = (B, s, t, side) => typ(B.b[at(s)]) === t && col(B.b[at(s)]) === side;
const sex = (text, t, words) => words.every(([f, m]) => !new RegExp(`(^|[^а-яё])(${f}|${m})([^а-яё]|$)`, 'i').test(text) || new RegExp(`(^|[^а-яё])${she(t) ? f : m}([^а-яё]|$)`, 'i').test(text)); // род: в фразе есть нужная форма
const strike = (B, h, z, H, X, me) => { const u = can(B, h + z); if (!is(B, h, H, foe(me))) return `на ${h} не та фигура`; if (!is(B, z, X, me)) return `на ${z} не та фигура`; if (!u) return `${h}${z} — так не ходят`; return gain(B, u) >= .8 ? '' : `${h}${z} ничего не выигрывает`; };
const bare = (B, u) => !hitters(go(B, u), at(u.slice(2, 4)), foe(B.turn)).length;
fact('ACC на SQ не защитили: (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, best }, [X, z, H, h]) => { const u = turned(P), N = go(P, best[0]), x = can(N, h + z); return strike(Q, h, z, NOM[H], ACC[X], me) || (!is(P, z, ACC[X], me) ? 'раньше там её не было' : spoils(u, at(z)) < .8 ? 'под боем не была' : !bare(Q, h + z) ? 'защита есть' : x && bare(N, x) ? 'и лучший ход не защищает' : '') || { act: h + z }; });
fact('NOM на SQ был(а|) под боем и остал(ся|ась) там: (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, m }, [X, z, H, h]) => (strike(Q, h, z, NOM[H], NOM[X], me) || (!is(P, z, NOM[X], me) ? 'раньше там её не было' : spoils(turned(P), at(z)) < .8 ? 'под боем не была' : '')) || { act: h + z });
fact('NOM (ушёл|ушла) из-под боя, но и на SQ (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, m }, [X, z, H, h]) => strike(Q, h, z, NOM[H], NOM[X], me) || (m.slice(2, 4) !== z ? 'пришла не туда' : spoils(turned(P), at(m)) < .8 ? 'под боем не была' : '') || { act: h + z });
fact('NOM встал(а|) на SQ под удар: (её|его) бьёт( с шахом|) NOM с SQ', ({ Q, me, m }, [X, z, H, h]) => strike(Q, h, z, NOM[H], NOM[X], me) || (m.slice(2, 4) !== z ? 'пришла не туда' : '') || { act: h + z });
fact('Взяли ACC на SQ, но отдали ACC: (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, m }, [G, z, X, H, h]) => strike(Q, h, z, NOM[H], ACC[X], me) || (m.slice(2, 4) !== z || !is(P, z, ACC[G], foe(me)) ? 'взяли не это' : gain(P, m) > -.8 ? 'размен не в убыток' : '') || { act: h + z });
fact('NOM (ушёл|ушла) с SQ и открыл(а|) дорогу: NOM с SQ бьёт ACC на SQ( с шахом|)', ({ P, Q, me, m }, [M, f, H, h, X, z]) => strike(Q, h, z, NOM[H], ACC[X], me) || (m.slice(0, 2) !== f || !is(P, f, NOM[M], me) ? 'ушла не она' : !strict(at(h), at(f), at(z)) ? 'не на линии' : reach(P, at(h)).includes(at(z)) ? 'и раньше била' : '') || { act: h + z });
fact('NOM (ушёл|ушла) с SQ, и NOM на SQ остал(ась|ся) без защиты: (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, m }, [M, f, X, z, H, h]) => strike(Q, h, z, NOM[H], NOM[X], me) || (m.slice(0, 2) !== f || !is(P, f, NOM[M], me) ? 'ушла не она' : !reach(P, at(f)).includes(at(z)) ? 'не защищала' : reach(Q, at(m.slice(2, 4))).includes(at(z)) ? 'защищает и дальше' : !bare(Q, h + z) ? 'защита есть' : '') || { act: h + z });
fact('NOM (ушёл|ушла) с SQ и больше не защищает ACC на SQ: (её|его) бьёт( с шахом|) NOM с SQ', ({ P, Q, me, m }, [M, f, X, z, H, h]) => strike(Q, h, z, NOM[H], ACC[X], me) || (m.slice(0, 2) !== f || !is(P, f, NOM[M], me) ? 'ушла не она' : !reach(P, at(f)).includes(at(z)) ? 'не защищала' : reach(Q, at(m.slice(2, 4))).includes(at(z)) ? 'защищает и дальше' : '') || { act: h + z });
fact('NOM на SQ остал(ась|ся) без защиты, (её|его) бьёт( с шахом|) NOM с SQ', ({ Q, me }, [X, z, H, h]) => strike(Q, h, z, NOM[H], NOM[X], me) || (!bare(Q, h + z) ? 'защита есть' : '') || { act: h + z });
fact('ACC на SQ бьёт NOM с SQ, а NOM дешевле GEN', ({ P, Q, me, hint }, [X, z, H, h, H2, X2]) => (hint ? strike(P, h, z, NOM[H], ACC[X], foe(P.turn)) : strike(Q, h, z, NOM[H], ACC[X], me)) || (PRICE[NOM[H]] >= PRICE[ACC[X]] || H !== H2.toLowerCase() || GEN[X2] !== ACC[X] ? 'не дешевле' : '') || { act: h + z });
fact('ACC на SQ бьёт NOM с SQ, и защиты не хватает', ({ Q, me }, [X, z, H, h]) => strike(Q, h, z, NOM[H], ACC[X], me) || { act: h + z });
const pair = (s) => s.split(' и ').map((x) => { const w = x.split(' '); return { t: ACC[w[0]] || NOM[w[0]], z: w.length > 1 ? w[w.length - 1] : '' }; });
const PAIR = '((?:короля|(?:пешку|коня|слона|ладью|ферзя) [a-h][1-8]) и (?:пешку|коня|слона|ладью|ферзя) [a-h][1-8])';
FACTS.push([new RegExp('^(пешка|конь|слон|ладья|ферзь|король) соперника (с шахом )?(?:встаёт на|берёт (пешку|коня|слона|ладью|ферзя) на) ([a-h][1-8])(?: —|, и) это вилка: (?:он|она) бьёт ' + PAIR + '$', 'i'), ({ Q, me, w }, [H, chk, G, t, two]) => ((G ? !is(Q, t, ACC[G], me) : Q.b[at(t)]) ? 'взятие названо неверно' : fork(Q, w.by, t, NOM[H.toLowerCase()], pair(two), me, !!chk))]);
FACTS.push([new RegExp('^Упустили вилку: (пешка|конь|слон|ладья|ферзь|король) с ([a-h][1-8]) (?:мог|могла) напасть сразу на ' + PAIR + '$', 'i'), ({ P, me, b }, [H, h, two]) => (b.slice(0, 2) !== h ? 'лучший ход не ей' : fork(P, h, b.slice(2, 4), NOM[H], pair(two), foe(me), null))]);
FACTS.push([new RegExp('^Это вилка: (пешка|конь|слон|ладья|ферзь|король) нападёт сразу на ' + PAIR + '$', 'i'), ({ P, b }, [H, two]) => fork(P, b.slice(0, 2), b.slice(2, 4), NOM[H], pair(two), foe(P.turn), null)]);
function fork(B, h, t, H, two, me, chk) { const u = can(B, h + t); if (!is(B, h, H, foe(me)) || !u) return `${h}${t} — так не ходят`; const N = go(B, u), F = at(t); if (chk !== null && chk !== inCheck(N, me)) return 'шах сказан неверно'; const T = turned(N);
  for (const x of two) { const z = x.t === 'k' ? king(N, me) : at(x.z); if (typ(N.b[z]) !== x.t || col(N.b[z]) !== me) return `нет фигуры на ${x.z}`; if (!reach(N, F).includes(z)) return `не бьёт ${x.z}`; if (x.t !== 'k' && gain(T, t + x.z) < .8) return `взятие ${x.z} ничего не даёт`; } return falls(N, two.filter((x) => x.t !== 'k').map((x) => at(x.z)), 1, [F]) >= .8 ? { act: u } : 'можно защититься'; }
const PAIR2 = '((?:пешка|конь|слон|ладья|ферзь) на [a-h][1-8] и (?:пешка|конь|слон|ладья|ферзь) на [a-h][1-8])';
// После шаха «ход пропустить» нельзя: фигура под боем, если её можно взять хотя бы после половины ответов, которые её не трогают
const calm = (N, z) => { if (!inCheck(N, N.turn)) return true; const v = legal(N).filter((u) => at(u) !== z && at(u.slice(2, 4)) !== z).map((u) => spoils(go(N, u), z) >= .8); return v.length > 0 && v.filter(Boolean).length >= v.length / 2; };
const twin = (B, u, two, me) => { if (!can(B, u.slice(0, 4))) return 'так не ходят'; const N = go(B, u), T = turned(N); if (two.some((x) => spoils(B, at(x.z)) >= .8 && spoils(T, at(x.z)) < spoils(B, at(x.z)) + 1.9)) return 'и так был под ударом'; for (const x of two) { if (!is(N, x.z, x.t, me)) return `нет фигуры на ${x.z}`; if (spoils(T, at(x.z)) < .8 || !calm(N, at(x.z))) return `${x.z} не под ударом`; } return falls(N, two.map((x) => at(x.z)), 1, [at(u.slice(2, 4))]) >= .8 ? { act: u } : 'можно защититься'; };
FACTS.push([new RegExp('^Соперник (?:пойдёт|возьмёт (пешку|коня|слона|ладью|ферзя)) на ([a-h][1-8]), и под ударом окажутся сразу ' + PAIR2 + '$'), ({ Q, me, w }, [G, t, two]) => ((G ? !is(Q, t, ACC[G], me) : Q.b[at(t)]) ? 'взятие названо неверно' : twin(Q, can(Q, w.by + t), pair(two), me))]);
FACTS.push([new RegExp('^(?:Упустили двойной удар: под боем оказались бы|Двойной удар: под боем окажутся) ' + PAIR2 + '$'), ({ P, b }, [two]) => twin(P, b, pair(two), foe(P.turn))]);
const behind = (N, t, a, z, me, X, Z) => (!is(N, nm(a), X, me) || !is(N, nm(z), Z, me) ? 'там другие фигуры' : !strict(at(t), a, z) || !reach(N, at(t)).includes(a) ? 'не на одной линии' : reach({ b: N.b.map((c, i) => (i === a ? '' : c)), turn: N.turn, ep: -1 }, at(t)).includes(z) ? '' : 'линия закрыта');
const push = (B, h, t, f, ...zs) => { const u = can(B, h + t); if (!u) return `${h}${t} — так не ходят`; const N = go(B, u), e = f(N); return e || (falls(N, zs.map(at)) >= .8 ? { act: u } : 'можно защититься'); };
const thru = (B, h, t, X, z, Z, me) => { const u = can(B, h + t); if (!u) return `${h}${t} — так не ходят`; const N = go(B, u), a = N.b.findIndex((c, i) => c && i !== at(t) && strict(at(t), i, at(z)) && reach(N, at(t)).includes(i)); if (a < 0) return 'на линии никого'; // первый на линии и тот, кто за ним
  const e = behind(N, t, a, at(z), me, X, Z); return e || (X === 'k' && !legal(N).some((v) => at(v) === a) ? 'королю некуда отойти' : falls(N, X === 'k' ? [at(z)] : [a, at(z)], 1, [at(t), a]) >= .8 ? { act: u } : 'можно защититься'); };
fact('Шах с SQ: король отойдёт, а за ним NOM на SQ — (её|его) возьмёт NOM', ({ Q, me, w }, [t, Z, z, H]) => (!is(Q, w.by, NOM[H], foe(me)) ? 'не та фигура' : thru(Q, w.by, t, 'k', z, NOM[Z], me)));
fact('Шах с SQ: король отойдёт, а за ним NOM на SQ', ({ P, b }, [t, Z, z]) => (b.slice(2, 4) !== t ? 'лучший ход другой' : thru(P, b.slice(0, 2), t, 'k', z, NOM[Z], foe(P.turn))));
fact('NOM нападает с SQ: NOM отойдёт, а за (ней|ним) NOM на SQ', ({ Q, me, w }, [H, t, X, Z, z]) => (!is(Q, w.by, NOM[H], foe(me)) ? 'не та фигура' : thru(Q, w.by, t, NOM[X], z, NOM[Z], me)));
fact('Упустили удар: NOM с SQ (мог|могла) напасть на ACC, а за (ней|ним) NOM на SQ', ({ P, me, b }, [H, h, X, Z, z]) => (!is(P, h, NOM[H], me) || b.slice(0, 2) !== h ? 'не та фигура' : thru(P, h, b.slice(2, 4), ACC[X], z, NOM[Z], foe(me))));
fact('NOM нападёт на ACC, а за (ней|ним) — NOM на SQ', ({ P, b }, [H, X, Z, z]) => (typ(P.b[at(b)]) !== NOM[H] ? 'не та фигура' : thru(P, b.slice(0, 2), b.slice(2, 4), ACC[X], z, NOM[Z], foe(P.turn))));
const pinned = (N, t, z, X, Z, me) => { const L = N.b.map((c, i) => i).filter((i) => typ(N.b[i]) === Z && col(N.b[i]) === me), e = L.map((i) => behind(N, t, at(z), i, me, X, Z)); return e.includes('') ? '' : e[0] || 'за ней никого'; }, held = (N, z, X, Z, me) => (N.b.some((c, i) => 'brq'.includes(typ(c) || '-') && col(c) === foe(me) && !pinned(N, nm(i), z, X, Z, me)) ? '' : 'никто не связывает');
fact('NOM соперника (встаёт|берёт) на SQ и связывает ACC SQ: за (ней|ним) NOM', ({ Q, me, w }, [H, t, X, z, Z]) => (!is(Q, w.by, NOM[H], foe(me)) ? 'не та фигура' : push(Q, w.by, t, (N) => pinned(N, t, z, ACC[X], NOM[Z], me), z)));
fact('Упустили связку: NOM с SQ (мог|могла) связать ACC SQ, за (ней|ним) NOM', ({ P, me, b }, [H, h, X, z, Z]) => (b.slice(0, 2) !== h || !is(P, h, NOM[H], me) ? 'не та фигура' : push(P, h, b.slice(2, 4), (N) => pinned(N, b.slice(2, 4), z, ACC[X], NOM[Z], foe(me)), z)));
fact('NOM свяжет ACC SQ: за (ней|ним) NOM', ({ P, b }, [H, X, z, Z]) => push(P, b.slice(0, 2), b.slice(2, 4), (N) => pinned(N, b.slice(2, 4), z, ACC[X], NOM[Z], foe(P.turn)), z));
fact('NOM на SQ связан(а|), за (ней|ним) NOM: (её|его) возьмёт NOM', ({ Q, me, w, line }, [X, z, Z, H]) => (!is(Q, w.by, NOM[H], foe(me)) ? 'возьмёт не та фигура' : push(Q, line[1].slice(0, 2), line[1].slice(2, 4), (N) => held(N, z, NOM[X], NOM[Z], me) || (spoils(turned(N), at(z)) < .8 || !reach(N, at(line[1].slice(0, 2) === w.by ? line[1].slice(2, 4) : w.by)).includes(at(z)) ? 'взять нечем' : ''), z)));
fact('NOM на SQ (был|была) связан(а|), за (ней|ним) NOM: (её|его) можно было выиграть', ({ P, me, b }, [X, z, Z]) => push(P, b.slice(0, 2), b.slice(2, 4), (N) => held(N, z, NOM[X], NOM[Z], foe(me)), z));
fact('NOM на SQ связан(а|), за (ней|ним) NOM: (её|его) можно выиграть', ({ P, b }, [X, z, Z]) => push(P, b.slice(0, 2), b.slice(2, 4), (N) => held(N, z, NOM[X], NOM[Z], foe(P.turn)), z));
const reveal = (B, f, h, z, M, H, X, me, u) => (!is(B, f, M, foe(me)) || !is(B, h, H, foe(me)) || !is(B, z, X, me) ? 'там другие фигуры' : reach(B, at(h)).includes(at(z)) || !strict(at(h), at(f), at(z)) ? 'не на линии' : u.slice(0, 2) !== f ? 'ходит не она' : push(B, f, u.slice(2, 4), (N) => (reach(N, at(h)).includes(at(z)) ? '' : 'линия не открылась'), z));
fact('NOM соперника уходит с SQ и открывает удар: NOM с SQ бьёт ACC на SQ', ({ Q, me, line }, [M, f, H, h, X, z]) => reveal(Q, f, h, z, NOM[M], NOM[H], ACC[X], me, line[1]));
fact('NOM с SQ (мог|могла) уйти и открыть удар: NOM с SQ бил(а|) ACC на SQ', ({ P, me, b }, [M, f, H, h, X, z]) => reveal(P, f, h, z, NOM[M], NOM[H], ACC[X], foe(me), b));
fact('NOM уйдёт и откроет удар: NOM с SQ бьёт ACC на SQ', ({ P, b }, [M, H, h, X, z]) => reveal(P, b.slice(0, 2), h, z, NOM[M], NOM[H], ACC[X], foe(P.turn), b));
const unguard = (B, d, D, z, X, me, u) => (u.slice(2, 4) !== d || !is(B, d, D, me) || !is(B, z, X, me) ? 'там другие фигуры' : !reach(B, at(d)).includes(at(z)) ? 'не защищала' : push(B, u.slice(0, 2), d, (N) => (spoils(turned(N), at(z)) >= .8 ? '' : 'всё равно не взять'), z));
fact('Соперник возьмёт ACC на SQ, а (она|он) защищал(а|) ACC на SQ', ({ Q, me, line }, [D, d, X, z]) => unguard(Q, d, ACC[D], z, ACC[X], me, line[1]));
fact('Можно было взять ACC на SQ: (она|он) защищал(а|) ACC на SQ', ({ P, me, b }, [D, d, X, z]) => unguard(P, d, ACC[D], z, ACC[X], foe(me), b));
fact('ACC на SQ стоит взять: (она|он) защищает ACC на SQ', ({ P, b }, [D, d, X, z]) => unguard(P, d, ACC[D], z, ACC[X], foe(P.turn), b));
const caught = (B, h, t, z, X, me, stuck) => (!is(B, z, X, me) ? `на ${z} не та фигура` : push(B, h, t, (N) => (!reach(N, at(t)).includes(at(z)) ? 'не нападает' : gain(turned(N), t + z) < .8 ? 'взять нельзя' : stuck && legal(N).some((u) => u.slice(0, 2) === z && spoils(go(N, u), at(u.slice(2, 4))) - (N.b[at(u.slice(2, 4))] ? PRICE[typ(N.b[at(u.slice(2, 4))])] : 0) < .8) ? 'уйти есть куда' : ''), z));
FACTS.push([/^(пешка|конь|слон|ладья|ферзь|король) соперника нападёт с ([a-h][1-8]) на (пешку|коня|слона|ладью|ферзя) ([a-h][1-8]), и (?:спасти (?:её|его) нельзя|(?:ей|ему) (некуда уйти))$/i, ({ Q, me, w }, [H, t, X, z, s]) => (!is(Q, w.by, NOM[H.toLowerCase()], foe(me)) ? 'не та фигура' : caught(Q, w.by, t, z, ACC[X], me, !!s))]);
fact('ACC на SQ можно было поймать: напасть на (неё|него) (мог|могла) NOM с SQ', ({ P, me, b }, [X, z, H, h]) => (!is(P, h, NOM[H], me) || b.slice(0, 2) !== h ? 'не та фигура' : caught(P, h, b.slice(2, 4), z, ACC[X], foe(me), false)));
FACTS.push([/^(пешка|конь|слон|ладья|ферзь) на ([a-h][1-8]) попадётся: (?:спасти (?:её|его) нельзя|(?:ей|ему) (некуда уйти))$/i, ({ P, b }, [X, z, s]) => caught(P, b.slice(0, 2), b.slice(2, 4), z, NOM[X.toLowerCase()], foe(P.turn), !!s)]);
// что не взяли
const mine = (P, h, z, H, X) => { const u = can(P, h + z); return !is(P, h, H, P.turn) || !is(P, z, X, foe(P.turn)) ? 'там другие фигуры' : !u ? `${h}${z} — так не ходят` : gain(P, u) >= .8 ? '' : 'взятие ничего не даёт'; }, took = (m, z) => (m.slice(2, 4) === z ? 'её как раз и взяли' : '');
fact('Соперник взял ACC, а вы не взяли в ответ: ACC на SQ (мог|могла) взять NOM с SQ', ({ P, m, prev, prior }, [G, X, z, H, h]) => mine(P, h, z, NOM[H], ACC[X]) || took(m, z) || (!prev || prev.slice(2, 4) !== z ? 'соперник туда не ходил' : !prior || !(is(prior, z, ACC[G], P.turn) || (ACC[G] === 'p' && at(z) === prior.ep && typ(P.b[at(z)]) === 'p')) ? 'взял он не это' : '') || { act: h + z });
fact('Не взяли ACC на SQ: (она|он) стоял(а|) без защиты, (её|его) (мог|могла) взять NOM с SQ', ({ P, m }, [X, z, H, h]) => mine(P, h, z, NOM[H], ACC[X]) || took(m, z) || (!bare(P, h + z) ? 'защита есть' : '') || { act: h + z });
fact('Не взяли ACC на SQ: (её|его) (мог|могла) взять NOM с SQ, а NOM дешевле', ({ P, m }, [X, z, H, h, H2]) => mine(P, h, z, NOM[H], ACC[X]) || took(m, z) || (H !== H2 || PRICE[NOM[H]] >= PRICE[ACC[X]] ? 'не дешевле' : '') || { act: h + z });
fact('Не взяли ACC на SQ: (её|его) (мог|могла) взять NOM с SQ, защиты там не хватало', ({ P, m }, [X, z, H, h]) => mine(P, h, z, NOM[H], ACC[X]) || took(m, z) || { act: h + z });
fact('ACC на SQ можно взять(: защиты там не хватает| в ответ)', ({ P, b }, [X, z]) => mine(P, b.slice(0, 2), z, typ(P.b[at(b)]), ACC[X]) || (b.slice(2, 4) !== z ? 'лучший ход другой' : '') || { act: b });
fact('NOM на SQ стоит без защиты, (её|его) можно взять', ({ P, b }, [X, z]) => mine(P, b.slice(0, 2), z, typ(P.b[at(b)]), NOM[X]) || (b.slice(2, 4) !== z ? 'лучший ход другой' : !bare(P, b) ? 'защита есть' : '') || { act: b });
// пешки в ферзи: пешка на месте, и в варианте движка доходит
const walks = (B, h, pv, k) => { let at_ = h; for (const [i, u] of pv.entries()) if (i % 2 === k) { if (u.slice(0, 2) === at_) { at_ = u.slice(2, 4); if (u[4] === 'q') return ''; } } return 'в варианте не доходит'; };
// Дойдёт ли пешка, если ходить только ею, а тот, кто против, отвечает чем угодно. Не хватило перебора — null
function dash(B, i, left = { n: 30000 }, n = 5) {
  let blank = false; for (const u of legal(B)) if (at(u) === i && (!u[4] || u[4] === 'q')) {
    if (n < 1) return null; const N = go(B, u), z = at(u.slice(2, 4)); let v = true; if (u[4]) { if (spoils(N, z) < 8) return true; continue; }
    for (const y of legal(N)) { const r = left.n-- < 0 ? null : at(y.slice(2, 4)) === z ? false : dash(go(N, y), z, left, n - 1); if (r === false) { v = false; break; } if (r === null) v = null; } if (v) return true; if (v === null) blank = true;
  } return blank ? null : false;
}
const queens = ({ P, Q, me, line, best }, h, t, f) => { const now = line[1].slice(0, 2) === h && line[1][4] === 'q'; if (!is(Q, h, 'p', foe(me)) || !is(P, h, 'p', foe(me))) return 'пешки там нет'; if (/становится/.test(t) !== now) return now ? 'станет ферзём сразу' : 'сразу ферзём не станет'; const e = walks(Q, h, line, 1); if (e) return e;
  let a = h; for (const [i, u] of best.slice(0, 12).entries()) if (i % 2 && u.slice(0, 2) === a) { a = u.slice(2, 4); if (u[4] === 'q' && (best[i + 1] || '').slice(2, 4) !== a) return 'и при лучшем ходе проходит'; } return f(at(h)) || { act: line[1] }; };
fact('Пешку на SQ не остановили: она (становится ферзём|проходит в ферзи)', (c, [h], t) => queens(c, h, t, (i) => (dash(turned(c.P), i) ? '' : 'раньше не проходила')));
fact('Теперь пешка с SQ (становится ферзём|проходит в ферзи)', (c, [h], t) => queens(c, h, t, (i) => (dash(turned(c.P), i) !== false ? 'и раньше проходила' : dash(c.Q, i) ? '' : 'проходит ли, не видно')));
fact('Пешка соперника с SQ (становится ферзём|проходит в ферзи)', (c, [h], t) => queens(c, h, t, () => ''));
fact('NOM (ушёл|ушла) с SQ и больше не держит пешку на SQ: она (становится ферзём|проходит в ферзи)', (c, [M, f, h], t) => queens(c, h, t, (i) => { const { P, Q, me, m } = c, T = turned(P), end = i % 8 + (col(P.b[i]) === 'w' ? 56 : 0), far = (z) => Math.max(Math.abs(z % 8 - end % 8), Math.abs((z >> 3) - (end >> 3)));
  if (m.slice(0, 2) !== f || !is(P, f, NOM[M], me)) return 'ушла не она'; if (dash(T, i) !== false) return 'и раньше не держала'; if (!dash(Q, i)) return 'проходит ли, не видно'; const E = { ...T, b: T.b.map((x, j) => (j === at(f) ? '' : x)) }; return (NOM[M] === 'k' ? far(at(m.slice(2, 4))) > far(at(f)) : dash(E, i)) ? '' : 'держала не она'; }));
fact('(Пешка с SQ могла пройти в ферзи|Пешка с SQ проходит в ферзи|Не провели пешку: пешка с SQ могла стать ферзём)', ({ P, best }, a) => { const h = a.find(Boolean); return (!is(P, h, 'p', P.turn) ? 'пешки там нет' : walks(P, h, best, 0)) || { act: best[0] }; });
fact('Пешка станет ферзём', ({ P, b }) => (typ(P.b[at(b)]) === 'p' && b[4] === 'q' ? { act: b } : 'это не превращение'));
// мат и ничья
const mate = (B, u, n) => (!can(B, u.slice(0, 4)) ? 'так не ходят' : forced(B, u, n) && (n < 2 || !legal(B).some((x) => forced(B, x, 1))) ? { act: u } : `не мат в ${n}`);
for (const [end, n] of [['ставит мат на SQ', 1], ['даст шах на SQ, а потом мат', 2]]) fact('Король заперт своими пешками: NOM с SQ ' + end, ({ Q, me }, [H, h, t]) => { const k = king(Q, me), d = me === 'w' ? 8 : -8; if (Math.floor(k / 8) !== (me === 'w' ? 0 : 7)) return 'король не на краю'; for (const i of [-1, 0, 1]) if (k % 8 + i >= 0 && k % 8 + i < 8 && Q.b[k + d + i] !== (me === 'w' ? 'P' : 'p')) return 'пешками не заперт'; return !is(Q, h, NOM[H], foe(me)) ? 'не та фигура' : mate(Q, can(Q, h + t), n); });
fact('NOM с SQ уже грозил(а|) матом на SQ, а король остался без защиты', ({ P, Q, me }, [H, h, t]) => (!is(P, h, NOM[H], foe(me)) || !can(turned(P), h + t) || !forced(turned(P), can(turned(P), h + t), 1) ? 'раньше не грозил' : mate(Q, can(Q, h + t), 1)));
fact('NOM (ушёл|ушла) с SQ, и теперь NOM с SQ ставит мат на SQ', ({ P, Q, me, m }, [M, f, H, h, t]) => (m.slice(0, 2) !== f || !is(P, f, NOM[M], me) || !is(Q, h, NOM[H], foe(me)) ? 'не та фигура' : can(turned(P), h + t) && forced(turned(P), can(turned(P), h + t), 1) ? 'мат был и раньше' : mate(Q, can(Q, h + t), 1)));
fact('Король встал на SQ, и теперь NOM с SQ ставит мат на SQ', ({ P, Q, me, m }, [k, H, h, t]) => (king(Q, me) !== at(k) || m.slice(2, 4) !== k && Math.abs(at(m) - at(m.slice(2, 4))) !== 2 || !is(Q, h, NOM[H], foe(me)) ? 'не та фигура' : can(turned(P), h + t) && forced(turned(P), can(turned(P), h + t), 1) ? 'мат был и раньше' : mate(Q, can(Q, h + t), 1)));
const long = (B, pv) => { for (const u of pv) { if (!can(B, u.slice(0, 4)) && typ(B.b[at(u)]) !== 'k') return 'вариант с невозможным ходом'; B = go(B, u); } return mated(B) ? '' : 'вариант не доходит до мата'; };
const sans = (t) => t.match(/(?:начнёт|было) с (\S+)( с шахом)?$/), opens = (B, u, t) => { const [, x, chk] = sans(t), N = go(B, u); return sanRu(B, u).replace('рокировкой', 'рокировки') !== x ? `ход записан неверно: ${sanRu(B, u)}` : !!chk !== inCheck(N, N.turn) ? 'шах сказан неверно' : ''; }, FIRST = ' с ([КСЛФрa-h1-8x=]+|рокировки)( с шахом)?$'; // первый ход мата назван записью
FACTS.push([new RegExp('^Теперь короля не спасти: (мат в два хода, )?соперник начнёт' + FIRST), ({ Q, line }, [two], t) => opens(Q, line[1], t) || (two ? mate(Q, line[1], 2) : long(Q, line.slice(1))) || { act: line[1], mate: true }]);
FACTS.push([new RegExp('^(?:Здесь был (мат в два хода): |Упустили мат: король соперника был пойман, )начать надо было' + FIRST), ({ P, best }, [two], t) => opens(P, best[0], t) || (two ? mate(P, best[0], 2) : long(P, best)) || { act: best[0], mate: true }]);
fact('Здесь был мат в один ход: его ставил(а|) NOM с SQ на SQ', ({ P, me, best }, [H, h, t]) => (!is(P, h, NOM[H], me) || best[0].slice(0, 4) !== h + t ? 'не та фигура' : mate(P, best[0], 1)));
fact('Король соперника пойман: дело идёт к мату, начинает NOM с SQ', ({ P, best }, [H, h]) => (!is(P, h, NOM[H], P.turn) || best[0].slice(0, 2) !== h ? 'не та фигура' : long(P, best)) || { act: best[0], mate: true });
fact('Это мат: у короля соперника не останется ни одного хода', ({ P, b }) => mate(P, b, 1)); fact('Отсюда мат в два хода, начинает NOM с SQ', ({ P, b }, [H, h]) => (b.slice(0, 2) !== h || !is(P, h, NOM[H], P.turn) ? 'не та фигура' : mate(P, b, 2)));
fact('Это пат: король не под шахом, а ходить сопернику нечем. Вместо победы — ничья', ({ Q }) => (!inCheck(Q, Q.turn) && !legal(Q).length ? {} : 'не пат'));
fact('Позиция повторилась третий раз, и это ничья, а перевес был', ({ seen }) => (seen >= 3 ? {} : 'не повторилась'));
fact('Король ушёл с SQ: рокировки больше не будет, а в центре ему опасно', ({ P, me, m, fen }, [f]) => (typ(P.b[at(f)]) !== 'k' || m.slice(0, 2) !== f || Math.abs(at(m) - at(m.slice(2, 4))) === 2 || !fen.split(' ')[2].split('').some((c) => col(c) === me) ? 'рокировки и не было' : {}));
// подсказка: просто хороший ход
const helps = (P, b, z, H, h, X, paid = 0) => (!is(P, z, X, P.turn) || !is(P, h, H, foe(P.turn)) ? 'там другие фигуры' : spoils(turned(P), at(z)) < .8 || !can(turned(P), h + z) ? 'под боем не стоит' : best(go(P, b)) - paid >= .8 ? 'после хода всё равно теряем' : {});
fact('NOM уходит из-под боя( с шахом|): на SQ (её|его) бьёт NOM с SQ', ({ P, b }, [X, z, H, h], t) => (b.slice(0, 2) !== z ? 'ходит не она' : / с шахом:/.test(t) !== inCheck(go(P, b), foe(P.turn)) ? 'шах сказан неверно' : helps(P, b, z, NOM[H], h, NOM[X])));
fact('NOM уходит из-под боя с шахом, а потом NOM с SQ возьмёт ACC на SQ', ({ P, b }, [X, H, h, V, z]) => { const N = go(P, b); return typ(P.b[at(b)]) !== NOM[X] || h === b.slice(0, 2) ? 'ходит не она' : spoils(turned(P), at(b)) < .8 ? 'под боем не стоит' : !inCheck(N, N.turn) ? 'шаха нет' : strike(P, h, z, NOM[H], ACC[V], foe(P.turn)) || (falls(N, [at(z)]) < .8 ? 'можно защититься' : best(N) >= .8 ? 'после хода всё равно теряем' : {}); });
const eats = ({ P, b, w }, [M, H, X, z]) => (typ(P.b[at(b)]) !== NOM[M] ? 'ходит не она' : helps(P, b, z, ACC[H], b.slice(2, 4), ACC[X], PRICE[ACC[H]])); fact('NOM берёт ACC, (который бил|которая била) ACC на SQ', eats);
fact('NOM с SQ закрывает дорогу: NOM с SQ бьёт ACC на SQ', ({ P, b }, [M, f, H, h, X, z]) => (b.slice(0, 2) !== f || typ(P.b[at(f)]) !== NOM[M] ? 'ходит не она' : !strict(at(h), at(b.slice(2, 4)), at(z)) || reach(go(P, b), at(h)).includes(at(z)) ? 'дорога не закрыта' : helps(P, b, z, NOM[H], h, ACC[X])));
fact('NOM с SQ защищает ACC на SQ: (её|его) бьёт NOM с SQ', ({ P, b }, [M, f, X, z, H, h]) => { const N = go(P, b), T = turned(N); return b.slice(0, 2) !== f || typ(P.b[at(f)]) !== NOM[M] ? 'ходит не она' : reach(P, at(f)).includes(at(z)) ? 'защищала и раньше' : !reach(T, at(b.slice(2, 4))).includes(at(z)) ? 'не защищает' : !reach(N, at(h)).includes(at(z)) ? 'дело не в защите' : helps(P, b, z, NOM[H], h, ACC[X]); });
fact('NOM с SQ грозит матом на SQ, этот ход спасает короля', ({ P, b }, [H, h, t]) => { const T = turned(P), N = go(P, b); return !is(P, h, NOM[H], foe(P.turn)) || !can(T, h + t) || !forced(T, can(T, h + t), 1) ? 'не грозит' : legal(N).some((u) => forced(N, u, 1)) ? 'мат остался' : {}; });
fact('NOM (не пускает в ферзи пешку на SQ|берёт пешку на SQ: иначе она прошла бы в ферзи)', ({ P, b }, [H, h1, h2], t) => { const h = h1 || h2, i = at(h), N = go(P, b), z = at(b.slice(2, 4)), d = P.turn === 'w' ? -8 : 8, road = [i]; for (let j = i + d; j >= 0 && j < 64; j += d) road.push(j);
  return typ(P.b[at(b)]) !== NOM[H] ? 'ходит не она' : !is(P, h, 'p', foe(P.turn)) ? 'пешки там нет' : !dash(turned(P), i) ? 'и так не проходила' : / берёт /.test(t) !== (z === i) ? 'взята или нет — сказано неверно' : z === i ? {} : dash(N, i) !== false ? 'всё равно проходит' : !road.some((j) => j === z || reach(N, z).includes(j)) ? 'стережёт не она' : {}; });
fact('Рокировка прячет короля и выводит ладью', ({ P, b }) => (typ(P.b[at(b)]) === 'k' && Math.abs(at(b) - at(b.slice(2, 4))) === 2 ? {} : 'это не рокировка'));
for (const t of ['Соперник и так стоял лучше, а после этого хода — намного лучше', 'После этого хода у соперника перевес', 'После этого хода перевес пропал: силы равны', 'После этого хода перевес стал меньше', 'После этого хода играть стало труднее']) fact(t, ({ z, a }) => ((t.includes('и так') ? a <= 42 : t.includes('у соперника') ? z <= 42 && a > 42 : t.includes('пропал') ? a >= 60 && z <= 58 : t.includes('меньше') ? a >= 60 && z > 42 : z > 42 && a < 60) ? {} : 'шансы другие'));

// Причина не доказана: ответ соперника и счёт фигур к спокойному концу варианта
const RUS = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' };
function sanRu(B, u) {
  const a = at(u), z = at(u.slice(2, 4)), t = typ(B.b[a]); if (t === 'k' && Math.abs(a - z) === 2) return 'рокировкой'; const x = B.b[z] || (t === 'p' && a % 8 !== z % 8) ? 'x' : ''; if (t === 'p') return (x ? nm(a)[0] + 'x' : '') + nm(z) + (u[4] ? '=' + RUS[u[4]] : '');
  const twins = legal(B).filter((v) => v.slice(2, 4) === nm(z) && at(v) !== a && typ(B.b[at(v)]) === t).map(at); return RUS[t] + (!twins.length ? '' : twins.every((i) => i % 8 !== a % 8) ? nm(a)[0] : twins.every((i) => i >> 3 !== a >> 3) ? nm(a)[1] : nm(a)) + x + nm(z);
}
const quiet = (B) => !inCheck(B, B.turn) && best(B) < .8 && !legal(B).some((u) => u[4] === 'q' && spoils(go(B, u), at(u.slice(2, 4))) < 8);
const tally = (B, me) => { const d = { p: 0, n: 0, b: 0, r: 0, q: 0, hq: 0 }; for (const c of B.b) if (c && typ(c) !== 'k') { d[typ(c)] += col(c) === me ? 1 : -1; if (typ(c) === 'q' && col(c) !== me) d.hq++; } return d; };
const track = (B, pv, me) => { const a = tally(B, me), out = []; for (const u of pv) { B = go(B, u); const z = tally(B, me), d = {}; for (const t in z) d[t] = z[t] - a[t]; out.push({ d, net: d.p + 3 * d.n + 3 * d.b + 5 * d.r + 9 * d.q, calm: quiet(B) }); } return out; };
const STEM = { пеш: 'p', кон: 'n', слон: 'b', лад: 'r', ферз: 'q' }, bag = (s) => { const d = { p: 0, n: 0, b: 0, r: 0, q: 0 }; for (const w of s.split(/, | и /)) { const k = Object.keys(STEM).find((x) => new RegExp('(^| )' + x).test(w)), n = /^дв/.test(w) ? 2 : /^тр/.test(w) ? 3 : /^четыр/.test(w) ? 4 : 1; if (!k) return null; d[STEM[k]] += n; } return d; };
FACTS.push([/^Соперник ответит ([КСЛФрa-h1-8x=]+|рокировкой)( с шахом| и поставит мат)?(?:, и (?:через (два|три|четыре) хода )?(?:(у соперника будет новый ферзь)|вы останетесь без ([а-яё, ]+)|у вас ([а-яё, ]+) за ([а-яё, ]+)))?$/, ({ P, Q, me, line, best: top }, [, chk, n, queen, less, got, paid], text) => {
  const said = text.match(/^Соперник ответит (\S+?),? /) || text.match(/^Соперник ответит (\S+)$/), u = line[1], N = go(Q, u); if (!legal(Q).includes(u) && typ(Q.b[at(u)]) !== 'k') return 'так не ходят'; if (sanRu(Q, u) !== said[1]) return `ход записан неверно: ${sanRu(Q, u)}`;
  if ((chk || '').includes('мат') !== mated(N) || (chk || '').includes('шах') !== (inCheck(N, me) && !mated(N))) return 'шах сказан неверно'; if (!queen && !less && !got) return {};
  const W = track(P, line.slice(0, 12), me), k = 2 * ({ два: 2, три: 3, четыре: 4 }[n] || 1), a = bag(got || 'пешка'), z = bag(queen ? 'пешка' : less || paid); if (!a || !z) return 'непонятные фигуры'; if (!got) a.p = 0;
  const fits = (w) => { if (!w || !w.calm || w.net > -.8) return false; if (queen) return w.d.hq > 0; const m = Object.fromEntries('pnbrq'.split('').map((t) => [t, a[t] - z[t] - w.d[t]])); return !m.p && !m.r && !m.q && m.n + m.b === 0; }, i = [k - 1, k].find((i) => fits(W[i])); if (i === undefined) return 'фигур к этому ходу не столько';
  const back = (i) => W.some((w, j) => j > i && w.calm && w.net > W[i].net + .5); if (back(i)) return 'потом отыгрывает'; if (W.some((w, j) => j > 0 && j < Math.min(i, k - 1) && fits(w) && !back(j))) return 'это случится раньше'; const B = track(P, top.slice(0, 8), me), b = B.filter((w) => w.calm).pop() || B[B.length - 1]; return b.net < W[i].net + .8 ? 'при лучшем ходе то же самое' : {};
}]);

// Обещанный удар есть и в другом варианте, скоро (8 полуходов), и там берут ту же фигуру — значит, потеря не из-за него
function again({ P, Q, me, line, best, hint, w }, text, v) {
  if (typeof v === 'string' || !v.act || hint || !line || !best) return v; const foul = w && w.on === 'after', alt = foul ? best : line, zs = new Set([...text.matchAll(/[a-h][1-8]/g)].map((x) => x[0])); let B = P, was = false; // zs — названные клетки, пока на них стоит та самая фигура
  if (/вилк|двойной удар|под ударом окажутся|отойдёт, а за|напасть на|связ|защищал|нападёт с|открыва|открыть/i.test(text)) { const now = foul ? Q : P, prey = [...zs].filter((z) => now.b[at(z)] && col(now.b[at(z)]) === (foul ? me : foe(me))); let N = B; const gone = new Set(); for (const u of alt.slice(0, 8)) { const z = u.slice(2, 4); if (!can(N, u.slice(0, 4))) break; if (((N.turn === me) !== foul) && prey.includes(z) && N.b[at(z)] === now.b[at(z)]) gone.add(z); N = go(N, u); } if (prey.length && prey.every((z) => gone.has(z))) return `${prey.join(' и ')} берут и в другом варианте`; }
  for (const u of alt.slice(0, 8)) { const x = can(B, u.slice(0, 4)); if (!x) break; const his = (B.turn === me) !== foul, z = u.slice(2, 4); if (his && was && B.b[at(z)] && zs.has(z)) return `то же самое и в другом варианте: ${v.act}, потом ${u}`; if (his && u.slice(0, 4) === v.act.slice(0, 4)) was = true; zs.delete(z); zs.delete(u.slice(0, 2)); B = go(B, u); } return v;
}
// Названная потеря должна пропадать при лучшем ходе, а названная выгода — в партии. Свой счёт: какие из названных фигур берут, пока они не сошли с места, в варианте с ошибкой и без неё
export function vain({ P, Q, me, m, line, best, w }, text) {
  if (!line || !best || !best.length || /^(edge|stale|repeat|castle|back-rank)$|mate/i.test(w.kind)) return ''; const foul = w.on === 'after', now = foul ? Q : P, own = foul ? me : foe(me);
  const walk_ = (pv, z, skip) => { let a = z; for (const [i, u] of pv.slice(0, 12).entries()) { if (i < skip) continue; if (u.slice(0, 2) === a) { a = u.slice(2, 4); if (u[4] === 'q') return (pv[i + 1] || '').slice(2, 4) !== a; } else if (u.slice(2, 4) === a) return false; } return false; };
  if (/ферз(и|ём)$|могла пройти в ферзи|проходит в ферзи/.test(text)) { const h = w.kind === 'pass' ? w.squares.find((z) => is(P, z, 'p', foe(me)) && text.includes(z) && walk_(line, z, 1)) : w.squares.find((z) => is(P, z, 'p', me)); return h && walk_(w.kind === 'pass' ? best : line, h, 0) ? `пешка ${h} и в другом варианте проходит` : ''; }
  const prey = [...new Set(text.match(/[a-h][1-8]/g) || [])].filter((z) => now.b[at(z)] && col(now.b[at(z)]) === own && typ(now.b[at(z)]) !== 'k' && !(z === w.from && /вилка/.test(text)));
  const eaten = (pv, z, skip) => { for (const [i, u] of pv.slice(0, 12).entries()) { if (i < skip) continue; if (u.slice(0, 2) === z) return 0; if (u.slice(2, 4) === z) { if (i % 2 !== (foul ? 1 : 0)) return 0; for (const y of pv.slice(i + 1, 12)) { if (y.slice(2, 4) === z) return 1; if (y.slice(0, 2) === z) return 2; } return 2; } } return 0; }; // 2 — даром, 1 — её отбили, 0 — не берут
  const [bad, good] = foul ? [line, best] : [best, line], lost = prey.filter((z) => eaten(bad, z, foul ? 1 : 0)), list = lost.length ? lost : prey, guard = foul && /без защиты|не защитили|не защищает|защищал/.test(text);
  if (!lost.length && /^(miss)?(fork|double|line|pin|open|guard|trap)$/i.test(w.kind) && good.some((u, i) => i % 2 === (foul ? 1 : 0) && u.slice(0, 4) === w.by + w.from)) return `тот же удар ${w.by}${w.from} есть и в другом варианте`;
  const same = (z) => { if (foul && z === m.slice(2, 4)) return false; const x = eaten(good, z, 0); return x === 2 || (x === 1 && !(guard && eaten(bad, z, 1) === 2)); }; return list.length && list.every(same) ? `${list.join(' и ')} берут и ${foul ? 'при лучшем ходе' : 'в партии'}` : '';
}
export function verify(ctx, text) { // → { bad: что не так, act: ход, который обещан }
  for (const [r, f] of FACTS) { const k = text.match(r); if (!k) continue; const v = again(ctx, text, f(ctx, k.slice(1).map((x) => (x && !/^[a-h][1-8]$/.test(x) ? x.toLowerCase() : x)), text)); if (typeof v !== 'string' && v.act && /бьёт с шахом|бьёт \S+ на \S+ с шахом$/.test(text) && !inCheck(go(ctx.Q, v.act), ctx.me)) return { bad: 'шаха нет' }; return typeof v === 'string' ? { bad: v } : v; } return { bad: 'незнакомая фраза' };
}
// Подсветка: обведены только фигуры и клетки из текста, названная клетка не забыта, а стрелка by → from — настоящий ход того, о ком речь
const NAMED = { p: /пешк/, n: /кон[ьяюе]/, b: /слон/, r: /ладь/, q: /ферз/, k: /корол|рокиров/ }, FIGURE = { К: 'n', С: 'b', Л: 'r', Ф: 'q', Кр: 'k' }; // ход записью («Фxh6») называет одну фигуру — ту, что ходит
export function shown({ P, Q, me, m, line, best }, w) {
  const B = w.on === 'after' ? Q : P, t = w.text.toLowerCase(), all = new Set(t.match(/[a-h][1-8]/g) || []), rec = w.text.match(/(?:ответит|начнёт с|было с) (Кр|[КСЛФ])?[a-h1-8x]/), who = 'pnbrqk'.split('').filter((x) => NAMED[x].test(t)), own = me || P.turn;
  if (!w.squares.length) return 'нечего подсветить'; if ([...w.squares, w.by, w.from].some((s) => !/^[a-h][1-8]$/.test(s))) return 'клетка записана неверно';
  if (rec && ((FIGURE[rec[1]] || 'p') !== typ(B.b[at(w.by)]) || !w.squares.includes(w.by))) return 'обведён не тот, кто ходит'; const odd = w.squares.find((s) => !all.has(s) && !(rec && s === w.by) && !who.includes(typ(B.b[at(s)])) && !(/хода/.test(t) || /повторилась/.test(t) ? s === m.slice(2, 4) : false)); if (odd) return `обведена ${odd}, а в тексте её нет`;
  const lost = [...all].find((s) => !w.squares.includes(s) && s !== w.from); if (lost) return `${lost} названа, но не обведена`; if (w.by === w.from) return ''; const c = B.b[at(w.by)], u = w.by + w.from; if (!c) return `стрелка с пустой клетки ${w.by}`;
  if (/рокировк/.test(t)) return typ(c) === 'k' ? '' : 'стрелка не от короля'; if (typ(c) === 'p' && /в ферзи|ферзём/.test(t) && w.from[1] === (col(c) === 'w' ? '8' : '1')) return ''; // пешка — сразу до последнего ряда
  if (/откр[а-я]+ удар/.test(t)) { const f = (w.on === 'after' ? line[1] : best[0]).slice(0, 2); return strict(at(w.by), at(f), at(w.from)) && !reach(B, at(w.by)).includes(at(w.from)) ? '' : 'стрелка не через ту, что уходит'; }
  return can(w.on === 'after' || col(c) === B.turn ? B : turned(B), u) && (w.on === 'after' ? col(c) !== own : true) ? '' : `стрелка ${u} — так не ходят`;
}
// Род и падеж: у каждой формы рядом своё слово
const GRAM = [[/(пешка|ладья)[^,.:]* (был|встал|ушёл|остался|стоял|мог|открыл|связан) /i, 'род'], [/(конь|слон|ферзь|король)( [а-я]+)? на [a-h][1-8] (была|встала|осталась|стояла|связана)/i, 'род'], [/(пешк[аиу]|ладь[яию]) на [a-h][1-8][^:а-яё]*( остал[а-я]+ без защиты)?: его /i, 'его/её'], [/(кон[ья]|слона?|ферз[ья]) на [a-h][1-8][^:а-яё]*( остал[а-я]+ без защиты)?: её /i, 'его/её'], [/undefined|null|NaN|  /, 'мусор']];
export const grammar = (t) => (t.length > 90 ? 'длинно: ' + t.length : (GRAM.find(([r]) => r.test(t)) || [])[1] || '');

if (process.argv[1] !== fileURLToPath(import.meta.url)) { /* только функции для других проверок */ } else {
  const a = process.argv.slice(2), loud = a.includes('-v'), rest = a.filter((x) => x !== '-v'), sec = /^\d+$/.test(rest[0] || '') ? +rest.shift() : 60, dir = rest[0] && fs.existsSync(rest[0]) ? rest.shift() : fileURLToPath(new URL('../.work', import.meta.url)), only = rest[0] || '';
  process.on('unhandledRejection', (e) => { ok(false, 'забытая ошибка: ' + (e && e.message)); });
  const e = new Engine(make), start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', split = (h) => h.split(' ').filter(Boolean); await e.start();
  // Проверить одну ошибку: фразу — по доске, обещанный ход — движком. deep — спросить движок
  async function judge(g, m, deep) {
    let B = board(g.z || start), n = 0; const key = (X) => X.b.join('.') + X.turn, all = [key(B)]; for (const u of g.h.slice(0, m.ply)) { B = go(B, u); all.push(key(B)); } const Q = go(B, m.uci); n = all.concat(key(Q)).filter((k) => k === key(Q)).length;
    const base = { P: B, Q, me: m.side, m: m.uci, line: m.line, best: m.best.line, b: m.best.uci, prev: m.ply ? g.h[m.ply - 1] : '', prior: m.ply ? g.h.slice(0, m.ply - 1).reduce(go, board(g.z || start)) : null, fen: g.z || start, z: m.after, a: m.before, seen: n }, r = { bad: '', act: '' };
    const v = verify({ ...base, w: m.why }, m.why.text); r.bad = v.bad || grammar(m.why.text) || shown(base, m.why); r.act = v.act || ''; r.vain = vain({ ...base, w: m.why }, m.why.text);
    if (m.best.why) { const h = verify({ ...base, w: m.best.why, hint: true }, m.best.why.text), t = h.bad || grammar(m.best.why.text) || shown({ ...base, line: m.best.line, m: m.best.uci }, m.best.why); if (t) r.hint = t; }
    for (const [l, n, far] of [[m.line, m.why.show, m.why.kind === 'edge' ? 7 : 5], [m.best.line, m.best.show, 5]]) if (l.length < 2 ? n !== 0 : !(n > 1 && n <= far && n <= l.length)) r.bad = r.bad || `показать ${n} полуходов из ${l.length}`;
    if (deep) { // движок с чистого листа: потеря есть, и обещанный ход её объясняет
      const ask = async (list) => { const t = await e.think((g.z || start) + ' moves ' + list.join(' '), { depth: 15, ms: 500 }); return t.lines[0] ? chance(t.lines[0].cp) : -1; }, h = g.h.slice(0, m.ply), a0 = await ask([...h]), a1 = 100 - await ask([...h, m.uci]); r.loss = a0 < 0 || a1 > 100 ? m.loss : a0 - a1;
      if (!r.bad && r.act && !v.mate) { const after = m.why.on === 'after', x = await ask([...h, ...(after ? [m.uci] : []), r.act]), me = x < 0 ? (after ? 0 : 100) : after ? x : 100 - x; if (after ? a0 - me < r.loss * .5 : me - a1 < r.loss * .5) r.bad = `ход ${r.act} этого не объясняет: было ${Math.round(a0)}, стало ${Math.round(a1)}, а с ним ${Math.round(me)}`; }
    } return r;
  }

  // 1. На каждую причину — партия, где ошибка известна: [название, полуход с нуля, вид, куда стрелка, откуда, ходы, начальная позиция]
  const CASES = [
    ['мат в один ход: угроза уже была', 5, 'mate1', 'f7', 'h5', 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7'],
    ['мат на последнем ряду', 0, 'back-rank', 'b8', 'b1', 'c6e5 b1b8', '6k1/5ppp/2n5/8/8/8/r4PPP/1R4K1 b - - 0 1'],
    ['мат на последнем ряду, ладья ещё может закрыться', 0, 'back-rank', 'b8', 'b1', 'd8d2 b1b8', '3r2k1/5ppp/8/8/8/8/P4PPP/1R4K1 b - - 0 1'],
    ['упущенный мат в один ход', 6, 'missMate1', 'f7', 'h5', 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f3 f8c5'],
    ['упущенный мат в два хода', 0, 'missMate2', 'e1', 'e8', 'd2b1 a4b3', 'r1b1r1k1/2pp1ppp/p2b4/1p6/BP5Q/P4P2/2Pn1RPP/RNB3K1 b - - 0 14'],
    ['упущенный мат подлиннее', 0, 'missMateN', 'h5', 'e2', 'e2f3 d8c7', 'r2qkbnr/1p1bp1p1/p2p1p2/7p/1P2n2N/2N5/P1P1BPPP/R1BQK2R w KQkq - 0 11'],
    ['мат в два хода', 0, 'mate2', 'g5', 'e5', 'c4a2 e5g5', 'r5k1/p2ppp1p/b1p2n1Q/4R3/2q5/2P2p1P/P4PP1/2R3K1 b - - 7 25'],
    ['пат вместо победы', 0, 'stale', 'f7', 'f7', 'f2f7', '7k/8/6K1/8/8/8/5Q2/8 w - - 0 1'],
    ['третье повторение вместо победы', 7, 'repeat', 'd1', 'd1', 'g8f8 d1d2 f8g8 d2d1 g8f8 d1d2 f8g8 d2d1', '6k1/5ppp/8/8/8/8/5PPP/3QR1K1 b - - 0 1'],
    ['встал под удар', 3, 'into', 'h4', 'f3', 'e2e4 e7e5 g1f3 d8h4 f3h4'],
    ['отдал дороже, чем взял', 4, 'trade', 'e5', 'c6', 'e2e4 e7e5 g1f3 b8c6 f3e5 c6e5'],
    ['не ушёл из-под удара', 6, 'left', 'b5', 'a6', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b1c3 a6b5'],
    ['оставил без защиты', 6, 'unguard', 'b2', 'b6', 'e2e4 c7c6 d2d4 d7d5 f2f3 d8b6 c1f4 e7e5'],
    ['открыл линию', 0, 'open', 'e2', 'e8', 'e4b1 e8e2', '4r1k1/5ppp/8/8/4B3/8/4QPPP/6K1 w - - 0 1'],
    ['открыл пешку у короля: пешка мала, но наказывает только это взятие', 0, 'open', 'g2', 'g8', 'g3e3 g8g2', '3bk1r1/r1qb1p1p/1pp2n2/p3P3/PnN1P3/1PN3Qp/4RPPB/1B3RK1 w - - 0 26'],
    ['не взял то, что стояло даром', 4, 'free', 'g5', 'f3', 'e2e4 e7e5 g1f3 d8g5 b1c3 g5g6'],
    ['не взял в ответ', 7, 'back', 'c6', '', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d8f6 c6a4'],
    ['вскрытое нападение', 0, 'open', 'd4', 'd1', 'h4d4 d3h7', '6k1/5ppp/8/8/7q/3B4/PP3PPP/3R2K1 b - - 0 1'],
    ['вилка конём', 0, 'fork', 'c7', 'b5', 'd8e7 b5c7', 'rnbqkbnr/p1pp1ppp/8/1N2p3/8/P7/1PPPPPPP/R1BQKBNR b KQkq - 0 3'],
    ['двойной удар', 0, 'double', 'd6', 'e4', 'a5b5 e4d6', '6k1/b3nppp/8/r7/4N3/6BP/5PP1/4R1K1 b - - 0 1'],
    ['связка', 0, 'pin', 'e1', '', 'b6e6 f1e1', '4k3/pp3ppp/1q6/8/8/8/PPP2PPP/R4RK1 b - - 0 1'],
    ['удар насквозь', 0, 'line', 'b2', 'c1', 'e5f6 c1b2', '7r/8/8/4k3/8/8/6PP/2B3K1 b - - 0 1'],
    ['вилка со вскрытым шахом', 9, 'fork', 'b7', 'c6', 'e2e4 e7e6 d2d4 d7d5 e4d5 a7a5 f1b5 c7c6 d5c6 f8d6 c6b7'],
    ['поймали ферзя', 6, 'trap', 'g6', 'g7', 'e2e4 e7e5 d1h5 f8e7 g1f3 d7d6 f1d3 g8f6'],
    ['пешку не остановить', 0, 'pass', 'b1', 'b4', 'd4e5 b4b3', '7k/8/8/8/1p1K4/8/8/8 w - - 0 1'],
    ['не провёл пешку', 0, 'missPass', 'b8', 'b7', 'g2g3 h8h7', '7k/1P4p1/7p/8/8/8/3r2PP/6K1 w - - 0 1'],
    ['упустил вилку', 0, 'missFork', 'c7', 'd5', 'g2g3 a8b8', 'r3k3/pp3ppp/8/3N4/8/8/PP3PPP/4K3 w q - 0 1'],
    ['упустил двойной удар', 0, 'missDouble', 'd6', 'e4', 'g1h1 b5b7', '6k1/b3nppp/8/1r6/4N3/6BP/5PP1/4R1K1 w - - 1 2'],
    ['упустил удар насквозь', 0, 'missLine', 'b2', 'c1', 'g1f2 f6g7', '7r/8/5k2/8/8/8/6PP/2B3K1 w - - 1 2'],
    ['не поймал фигуру', 0, 'missTrap', 'a5', 'a4', 'h2h3 a7a6', 'r3k2r/ppp2ppp/1b6/2p5/P7/2NP4/1PP2PPP/R4RK1 w kq - 0 1'],
    ['не взял того, кто дороже', 0, 'gain', 'f6', 'b2', 'c2c4 f6f2', '2kr1b1r/2p1pppp/p1n2q2/1p6/4P1P1/PP2p3/1BP1Q3/R3K1NR w KQ - 1 20'],
    ['король сам отказался от рокировки', 15, 'castle', '', '', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 b8d7 c1e3 d8a5 b1c3 g7g6 d1d3 g8f6 d3e2 e8d8 e4e5']
  ];
  const quick = e.think; e.think = (f, o) => quick.call(e, f, { ...o, ms: (o.ms || 500) * 10 }); // на загруженной машине решает глубина, а не время
  const SEEN = []; for (const [name, ply, kind, from, by, moves, z] of CASES) if (!only || name.includes(only)) {
    const g = { h: split(moves), z: z || '' }, B0 = board(g.z || start), side = ply % 2 ? foe(B0.turn) : B0.turn, r = await review(e, { moves, me: side, z: z || undefined }), m = r.mistakes.find((x) => x.ply === ply), v = m && await judge(g, m, true); if (m) SEEN.push([g, m]);
    ok(m && m.why.kind === kind && (!from || m.why.from === from) && (!by || m.why.by === by) && !v.bad && !v.vain && !v.hint && r.mistakes.every((x) => x.side === side), `${name}: ${m ? `${m.before}→${m.after} [${m.why.kind}] «${m.why.text}»${v.bad ? ' — ' + v.bad : ''}${m.best.why ? ` / лучше ${m.best.uci}: «${m.best.why.text}»${v.hint ? ' — ' + v.hint : ''}` : ` / лучше ${m.best.uci}`}${m.why.kind === kind ? '' : ` | ждали ${kind}; вариант ${m.line.join(' ')}; лучший ${m.best.line.join(' ')}`}` : 'не найдена, ошибок ' + r.count}`);
  }

  // Не слепа ли сама проверка: в верной фразе меняем клетку или фигуру — она обязана это заметить
  if (!only) { let n = 0; const miss = [], word = (x) => new RegExp(`(^|[^а-яё])${x}(?![а-яё])`, 'i'); for (const [g, m] of SEEN) { const t0 = m.why.text, alt = [...new Set(t0.match(/[a-h][1-8]/g) || [])].map((q) => t0.replaceAll(q, nm((at(q) + 9) % 64))); for (const [x, y] of [['конь', 'слон'], ['слон', 'конь'], ['ладья', 'пешка'], ['ферзь', 'слон'], ['коня', 'слона'], ['слона', 'коня'], ['ферзя', 'коня'], ['пешку', 'ладью'], ['ладью', 'пешку'], ['пешка', 'ладья']]) if (word(x).test(t0)) alt.push(t0.replace(word(x), '$1' + y)); for (const t of alt) { n++; const v = await judge(g, { ...m, why: { ...m.why, text: t }, best: { ...m.best, why: null } }, false); if (!v.bad) miss.push(t); } } ok(n > 60 && !miss.length, `подмену клетки или фигуры в фразе проверка замечает: ${n - miss.length} из ${n}${miss.length ? ' — ' + miss.join(' | ') : ''}`); }
  if (!only) { let n = 0; const miss = []; for (const [g, m] of SEEN) { const B = g.h.slice(0, m.ply + (m.why.on === 'after' ? 1 : 0)).reduce(go, board(g.z || start)), odd = B.b.findIndex((c, i) => c && !m.why.squares.includes(nm(i)) && nm(i) !== m.why.from && !new RegExp({ p: 'пешк', n: 'кон', b: 'слон', r: 'лад|рокир', q: 'ферз', k: 'корол' }[typ(c)], 'i').test(m.why.text)); for (const w of [odd >= 0 && { ...m.why, squares: [...m.why.squares, nm(odd)] }, m.why.by !== m.why.from && { ...m.why, from: nm((at(m.why.from) + 27) % 64) }, m.why.squares.length > 1 && { ...m.why, squares: m.why.squares.filter((s) => s === m.why.from) }]) if (w) { n++; const v = await judge(g, { ...m, why: w, best: { ...m.best, why: null } }, false); if (!v.bad) miss.push(`${m.why.text} ${w.squares.join()} ${w.by}${w.from}`); } } ok(n > 60 && !miss.length, `лишний кружок, забытую клетку и ложную стрелку проверка замечает: ${n - miss.length} из ${n}${miss.length ? ' — ' + miss.join(' | ') : ''}`); }
  // Похоже на правду, но нет: выигрывают не ту фигуру, что названа. Однажды такое прошло и расчёт, и проверку
  if (!only) for (const [z, b, from, by, t] of [
    ['rnbqk1nr/ppppbppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3', 'f1c4', 'f7', 'h5', 'Пешка на f7 связана, за ней король: её можно выиграть'],
    ['4kb2/8/p3p3/p3p3/1P2P1np/P4R2/2rP2PP/3R2K1 w - - 1 27', 'h2h3', 'g4', 'h2', 'Конь на g4 попадётся: спасти его нельзя'],
    ['r2qkbnr/2p1pppp/bp6/p7/1nBP4/4P3/PPQB1PPP/RN2K1NR w KQkq - 1 8', 'c2a4', 'a4', 'c2', 'Двойной удар: под боем окажутся слон на a6 и конь на b4'],
    ['rnb4r/p1p1kq1p/5n1b/1p1P4/2B1N3/8/PPP1NPPP/R1BK3R w - - 0 15', 'd5d6', 'd6', 'd5', 'Двойной удар: под боем окажутся ферзь на f7 и пешка на c7']]) {
    const B = board(z), v = verify({ P: B, me: B.turn, m: b, b, best: [b], line: [b], prev: '', fen: z, w: { from, by }, hint: true }, t), w = why(z, { cp: 100, pv: [b] }); ok(v.bad && (!w || w.text !== t), `неправда отвергнута: «${t}» — ${v.bad}`);
  }
  // Причина не доказана: ответ соперника и чего не хватит к спокойному концу. [доска, вариант, лучший вариант, фраза, сколько полуходов показать]
  if (!only) for (const [z, l, b, t, show] of [
    ['rnbqk2r/ppp2ppp/8/3Pp3/1b3P2/5N2/PPPP2PP/R1BQKB1R b KQkq - 0 6', 'a7a5 f4e5 d8d5 f1e2 b8d7 c2c3 b4e7 d2d4 c7c5 e1g1', 'e5e4 a2a3 e4f3 a3b4 c8g4 g2f3 d8h4 e1e2', 'Соперник ответит fxe5', 2],
    ['r1b1kb1r/ppq1pppp/1nn5/8/8/1BN2N2/PPPP1PPP/R1BQK2R b KQkq - 1 8', 'c8g4 b3f7 e8d8 f7b3 e7e5 h2h3 g4h5 d2d4 d8e8 c3b5', 'c8f5 d2d4 e7e6 d4d5 e6d5 c3d5 b6d5 d1d5', 'Соперник ответит Сxf7 с шахом, и вы останетесь без пешки', 3],
    ['1rb1k1nr/2p1qp1p/1p1p1b2/pN6/P7/1R3Q2/2PBPPPP/4KB1R w Kk - 6 14', 'f3e4 e7e4 b3e3 e4e3 d2e3 e8d8 e3f4 b8b7 e2e4 h7h5', 'b3e3 f6e5 f3c6 e7d7 c6c7 d7c7 b5c7 e8d8', 'Соперник ответит Фxe4, и через два хода вы останетесь без ладьи', 5],
    ['r1b2rk1/2p1qppp/1bpp4/p7/3PP3/P4N2/1B2QPPP/2R2RK1 w - - 0 17', 'c1c6 c8b7 d4d5 b7c6 d5c6 f8e8 f1e1 d6d5 e4e5 a8b8', 'e2c2 c8d7 f1e1 f8e8 a3a4 e7e6 h2h3 e6h6', 'Соперник ответит Сb7, и через два хода у вас слон и пешка за ладью', 5],
    ['r4b1r/p1pk1ppp/p2p2qn/P2Pp3/3NP1b1/RP4P1/2P1QP1P/1NB1K2R b K - 0 12', 'h6f5 e4f5 g4e2 f5g6 e2h5 d4c6 h5f3 e1g1 f3d5 c6b4 d5b7 g6f7', 'g4e2 d4e2 g6e4 e1g1 e4d5 c1h6 d5b7 h6g7', 'Соперник ответит exf5', 5],
    ['7k/8/8/8/1p1K4/8/8/8 w - - 0 1', 'd4e5 b4b3 e5d5 b3b2 d5c5 b2b1q c5d5', 'd4c4 h8g8 c4b4', 'Соперник ответит b3, и через три хода у соперника будет новый ферзь', 6]]) {
    const line = l.split(' '), best = b.split(' '), w = why(z, { cp: -400, pv: line }, { best: { cp: 0, pv: best }, plain: true }), P = board(z), ctx = { P, Q: go(P, line[0]), me: P.turn, m: line[0], line, best, b: best[0], fen: z, w }, v = verify(ctx, w.text), n = w.show || reel(z, line);
    const lies = [t.replace(/ответит (\S*?)([a-h])(\d)/, (_, x, f, r) => `ответит ${x}${f}${r % 8 + 1}`), t.replace('два хода', 'три хода'), t.replace('три хода', 'два хода'), t.replace(/без (пешки|ладьи)/, 'без слона'), t.replace('слон и пешка', 'слон'), t.includes('шахом') ? t.replace(' с шахом', '') : t.replace(/(ответит [^ ,]+)/, '$1 с шахом')].filter((x) => x !== t), missed = lies.filter((x) => !verify(ctx, x).bad);
    ok(w.kind === 'edge' && w.text === t && n === show && !v.bad && !grammar(w.text) && !missed.length, `не доказано: «${w.text}», показать ${n}${v.bad ? ' — ' + v.bad : ''}; подмен отвергнуто ${lies.length - missed.length} из ${lies.length}${missed.length ? ': ' + missed.join(' | ') : ''}`);
  }
  // Верно на доске, но не причина: ту же фигуру берут и при лучшем ходе, или взятие осталось и на следующий ход. [доска, вариант, лучший вариант, только ли этот ответ наказывает, ложная причина, верная фраза]
  if (!only) for (const [z, l, b, one, lie, t] of [
    ['r1bqkb1r/1pp3pp/2n2p2/p2np1N1/2B2P2/8/PPPP2PP/RNBQ1RK1 w kq - 0 8', 'd2d4 f6g5 f4e5 c8e6 c4b5 d5b6 c1e3 d8e7 d1d2 h7h6', 'b1c3 f6g5 c4d5 e5f4 f1e1 f8e7 d1h5 g7g6 h5g5 h8f8', '-', ['left', 'f6', 'g5', 'Конь на g5 был под боем и остался там: его бьёт пешка с f6'], 'Соперник ответит fxg5, и у вас пешка за коня'],
    ['rn2k2r/pb1p1ppp/1p1p4/1B2q3/N3n3/3P4/PPP2PPP/R1BQK2R w KQkq - 1 10', 'd3d4 e5b5 f2f3 b5a5 c1d2 e4d2 d1e2 e8d8 a4c3', 'd3e4 e5b5 a4c3 b5e5 c1e3 e8g8 d1d2 b7e4 e1c1 e4g6', '-', ['left', 'e5', 'b5', 'Слон на b5 был под боем и остался там: его бьёт ферзь с e5'], 'Не взяли коня на e4: его могла взять пешка с d3, а пешка дешевле'],
    ['4r3/1k5p/5Rp1/pp1p4/3K3P/bP5P/P2P4/B3R3 b - - 4 34', 'a3c5 d4c5 e8e1 a1d4 e1c1 c5d5 b5b4', 'e8e1 f6f7 b7c6 f7f6 c6d7 a1c3 b5b4 d4d5 b4c3 d2c3', '+', ['free', 'e8', 'e1', 'Не взяли ладью на e1: она стояла без защиты, её могла взять ладья с e8'], 'Слон встал на c5 под удар: его бьёт король с d4'],
    ['1rb1k3/ppN2ppp/3r4/1p6/8/8/PPK2nPP/R1BR4 b - - 3 22', 'e8f8 d1d6 c8f5 c2b3 b8c8 d6d5 f5e4 c1f4', 'e8e7 d1d6 c8f5 c2b3 e7d6 c1e3 f2d3 c7b5', '-', ['left', 'd1', 'd6', 'Ладья на d6 была под боем и осталась там: её бьёт ладья с d1'], 'Ладью на d6 не защитили: её бьёт ладья с d1'],
    ['rnb2knr/1ppp2p1/p4q1p/2bNpp1Q/2B1P3/N7/PPPP1PPP/R1B1K2R b KQ - 5 8', 'c7c6 d5f6 f8e7 h5e8 e7d6 e8c8 g8f6 c8h8 f6e4', 'f6g5 h5h3 g5d8 b2b4 c5a7 h3f5 g8f6 d5f6 d8f6 f5f6 g7f6', '-', null, 'Ферзь на f6 был под боем и остался там: его бьёт конь с d5'],
    ['3k4/5p2/rP2p1p1/p5N1/3q4/1P2r2P/P3NR2/2R1K3 w - - 3 29', 'g5e6 e3e6 c1d1 d4d1 e1d1 d8e8 b6b7', 'c1d1 d4d1 e1d1 a5a4 g5f7 d8d7 d1d2', '', ['missPin', 'c1', 'd1', 'Упустили связку: ладья с c1 могла связать ферзя d4, за ним король'], 'Взяли пешку на e6, но отдали коня: его бьёт ладья с e3']]) {
    const line = l.split(' '), best = b.split(' '), P = board(z), Q = go(P, line[0]), ctx = { P, Q, me: P.turn, m: line[0], line, best, b: best[0], fen: z }, w = why(z, { cp: -400, pv: line }, { best: { cp: 0, pv: best }, only: one }), v = verify({ ...ctx, w }, w.text).bad || vain({ ...ctx, w }, w.text) || shown(ctx, w) || grammar(w.text), no = lie && vain({ ...ctx, w: { kind: lie[0], on: /free|miss/.test(lie[0]) ? 'before' : 'after', by: lie[1], from: lie[2], squares: [lie[1], lie[2]] } }, lie[3]);
    ok(w.text === t && !v && (!lie || no), `потеря пропадает при лучшем ходе: «${w.text}»${v ? ' — ' + v : ''}${lie ? `; отвергнуто «${lie[3]}» — ${no || 'нет'}` : ''}`);
  }
  // Чем именно помогает хороший ход
  if (!only) for (const [z, l, t] of [
    ['rnbqkb1r/1ppppppp/8/pB2P3/4n3/3P4/PPP2PPP/RNBQK1NR b KQkq - 0 4', 'e4c5', 'Конь уходит из-под боя: на e4 его бьёт пешка с d3'],
    ['r1bqkbnr/pppp2pp/2n5/1B2pp2/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'b1c3', 'Конь с b1 защищает пешку на e4: её бьёт пешка с f5'],
    ['rnbqkbnr/p1pppppp/8/1p6/8/6P1/PPPPPPBP/RNBQK1NR b KQkq - 1 2', 'd7d5', 'Пешка с d7 закрывает дорогу: слон с g2 бьёт ладью на a8'],
    ['6k1/5p1p/6p1/5n2/3R4/3B4/5PPP/6K1 w - - 0 1', 'd3f5 g6f5 d4d7', 'Слон берёт коня, который бил ладью на d4'],
    ['7r/1r6/2k5/2p3pB/2P4P/1N4P1/PP6/1b1K1R2 w - - 0 31', 'h5f3 c6b6 f3b7 b6b7 h4g5 b1a2 b3d2 h8h5', 'Шах с f3: король отойдёт, а за ним ладья на b7'],
    ['rnb2knr/1ppp2p1/p4q1p/2b1pp1Q/2B1PN2/N7/PPPP1PPP/R1B1K2R w KQ - 4 8', 'f4g6 f8e8 g6h8 g7g6 h8g6 d7d5', 'Это вилка: конь нападёт сразу на короля и ладью h8'],
    ['r1b1k3/pp3pb1/3P2p1/2pp1n1P/1nP5/PP6/5P2/RNB1K1NR b KQq - 0 17', 'b4d3 e1f1 g7a1 h5g6 d3c1', 'Конь уходит из-под боя с шахом, а потом слон с g7 возьмёт ладью на a1'],
    ['r1b1kbnr/pp1p1ppp/1qn5/2p5/2Np1B2/5N2/PPP1PPPP/R2QKBR1 b Qkq - 5 6', 'b6b4 f3d2 d7d5 a2a3 b4b5', 'Ферзь уходит из-под боя с шахом: на b6 его бьёт конь с c4'],
    ['8/b7/4P2k/p7/Pp5p/1P6/8/3K4 b - - 12 59', 'a7c5 d1e2 h6g5 e2f3 g5f5', 'Слон не пускает в ферзи пешку на e6'],
    ['8/5P2/P6n/3NK3/2p4k/2p5/6P1/8 b - - 1 52', 'h6f7 e5e6 c3c2 g2g3 h4g5', 'Конь берёт пешку на f7: иначе она прошла бы в ферзи']]) {
    const best = l.split(' '), b = best[0], w = why(z, { cp: 0, pv: best }), P = board(z), ctx = { P, me: P.turn, m: b, b, best, line: best, prev: '', fen: z, w, hint: true }, v = w && (verify(ctx, w.text).bad || shown(ctx, w)); ok(w && w.text === t && !v && !grammar(t), `чем помогает: «${w && w.text}»${v ? ' — ' + v : ''}`);
  }
  // Проходная: «теперь» и «больше не держит» — только если до хода её держали
  if (!only) for (const [z, l, b, t] of [
    ['5QnB/8/p3k1pp/p7/2p5/8/4p2K/r7 w - - 0 43', 'h8d4 a1h1 h2h1 e2e1q h1g2', 'f8g8 e6f5 g8d5 f5f4 d5d4', 'Пешку на e2 не остановили: она проходит в ферзи'],
    ['8/1P3pk1/b5p1/7p/1R6/2P3q1/1KR3P1/8 b - - 2 39', 'a6f1 b7b8q g3b8 b4b8 h5h4', 'g3b8 b2b1 a6b7 c2b2 b8c8', 'Пешку на b7 не остановили: она становится ферзём'],
    ['8/1b6/5P1p/k5np/1pPp3P/1p1P4/8/3BK3 w - - 3 38', 'd1e2 b3b2 h4g5 b2b1q e1f2', 'h4g5 b3b2 d1c2 h6g5 f6f7 g5g4 f7f8q', 'Слон ушёл с d1 и больше не держит пешку на b3: она проходит в ферзи'],
    ['7k/8/5B2/8/8/8/p7/6K1 w - - 0 1', 'f6e7 a2a1q g1g2', 'f6e5 h8g8 g1f2', 'Слон ушёл с f6 и больше не держит пешку на a2: она становится ферзём'],
    ['6k1/8/8/8/8/8/p5K1/7R w - - 0 1', 'g2f1 a2a1q f1g2 a1h1 g2h1', 'h1a1 g8g7 a1a2', 'Теперь пешка с a2 становится ферзём'],
    ['6n1/8/P4P2/2pN3k/8/2p5/5KP1/4r3 b - - 4 48', 'e1e4 f6f7 g8h6 d5f6 h5h4 f7f8q h6g4', 'c3c2 d5f4 h5g4 f4d3 c2c1q d3c1 e1e6', 'Пешка соперника с f6 проходит в ферзи']]) {
    const line = l.split(' '), best = b.split(' '), w = why(z, { cp: -400, pv: line }, { best: { cp: 400, pv: best } }), P = board(z), ctx = { P, Q: go(P, line[0]), me: P.turn, m: line[0], line, best, b: best[0], fen: z, w }, v = verify(ctx, w.text), q = t.match(/[a-h][1-8]/g).pop();
    const e = t.match(/(становится ферзём|проходит в ферзи)$/)[0], lies = [`Пешку на ${q} не остановили: она ${e}`, t.includes('ушёл') ? '' : `Теперь пешка с ${q} ${e}`, t.replace(e, e[0] === 'с' ? 'проходит в ферзи' : 'становится ферзём')].filter((x) => x && x !== t), missed = lies.filter((x) => !verify(ctx, x).bad);
    ok(w.kind === 'pass' && w.text === t && !v.bad && !shown(ctx, w) && !grammar(t) && !missed.length, `проходная: «${w.text}»${v.bad ? ' — ' + v.bad : shown(ctx, w)}; подмен отвергнуто ${lies.length - missed.length} из ${lies.length}${missed.length ? ': ' + missed.join(' | ') : ''}`);
  }
  // 2. Партии без ошибок — пусто; пустая и оборванная — тоже
  if (!only) {
    const CLEAN = [['испанская', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 e8g8 d2d4 d7d6 c2c3 c8g4 c1e3 g4h5 h2h3 c6a5 d4e5 d6e5 b1d2 a5b3 d1b3 f6d7 b3d5 e7d6 a2a4 a8b8 a4b5 b8b5 d5a2 a6a5 e1b1 h5f3 d2f3 d8b8 b2b3 f8d8 c3c4 b5b7 a2a5 c7c5 b1d1 d6c7 a5a4 b7b4 a4a2 b4b3 e3g5 f7f6 g5e3 b3b2 a2a4 b2b4 a4c6 b4b6 c6d5 g8f8 f3h4 b6d6'], ['ферзевый гамбит', 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 h7h6 g5h4 e8g8 g1f3 f6e4 h4e7 d8e7 d1d3 e4c3 d3c3 d5c4 c3c4 c7c6 f1e2 b8d7 e1g1 e6e5 c4c3 f8e8 c3c2 e5d4 f3d4 d7f6 f1d1 c8e6 d4e6 e7e6 a2a4 a8d8 a4a5 a7a6 d1d8 e8d8 a1d1 d8d1 c2d1 e6e7 g2g3 g7g6 d1d4 h6h5 e2c4 g8g7 c4b3 e7c7'], ['ход туда-обратно', 'e2e4'], ['ни одного хода', '']];
    for (const [t, h] of CLEAN) { const r = await review(e, { moves: h, mode: 'friend' }); ok(!r.mistakes.length && !r.count && !r.turning, `без ошибок — пусто: ${t}, полуходов ${split(h).length}, ошибок ${r.count}`); }
    const two = await review(e, { moves: 'e2e4 e7e5 g1f3 d8g5 b1c3 g5g6', mode: 'friend' }), own = await review(e, { moves: 'e2e4 e7e5 g1f3 d8g5 b1c3 g5g6', me: 'w' }); ok(new Set(two.mistakes.map((m) => m.side)).size === 2 && own.mistakes.length && own.mistakes.every((m) => m.side === 'w'), 'вдвоём — ошибки обеих сторон, с соперником — только свои');
  }
  e.think = quick;
  // 3. Отмена в любой миг: обещание отклоняется сразу, движок отвечает на следующий вопрос, чужой вопрос не сбит
  if (!only) {
    const h = 'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6 f1d3 c5d4 c3d4 c6d4 f3d4 b6d4 d3b5 e8d8 d1d4', slow = [], after = []; let kept = 0, wrong = 0;
    for (const ms of [0, 1, 7, 40, 90, 160, 300, 520, 900]) { const c = new AbortController(), p = review(e, { moves: h, mode: 'friend' }, { signal: c.signal }).then(() => 'готово', (x) => x.name); if (!ms) c.abort(); else await new Promise((r) => setTimeout(r, ms)); const t = performance.now(); c.abort(); const r = await p; slow.push(performance.now() - t); if (r !== 'AbortError' && ms < 300) wrong++; const t2 = performance.now(), q = await e.think('7k/8/6K1/8/8/8/5Q2/8 w - - 0 1', { depth: 8 }); after.push(performance.now() - t2); if (q.best === 'f2f8' || q.lines[0].cp > 9900) kept++; }
    ok(!wrong && kept === 9 && Math.max(...slow) < 60 && Math.max(...after) < 700, `отмена: 9 раз в разные мгновения, ждали не дольше ${Math.max(...slow).toFixed(0)} мс, движок занят ещё не дольше ${Math.max(...after).toFixed(0)} мс`);
    const post = e.w.postMessage; let cuts = 0; e.w.postMessage = function (m) { if (m === 'stop') cuts++; return post.call(this, m); };
    const c = new AbortController(), other = e.think(start, { depth: 30, ms: 500 }), p = review(e, { moves: h }, { signal: c.signal }).catch((x) => x.name); setTimeout(() => c.abort(), 20); const [x, y] = await Promise.all([other, p]); e.w.postMessage = post; ok(!cuts && x.lines.length && y === 'AbortError', 'отмена не обрывает чужой вопрос, который стоял в очереди раньше');
    const steps = [], got = []; const r = await review(e, { moves: h, mode: 'friend' }, { onProgress: (v) => steps.push(v), onFirst: (m) => got.push(m) }); ok(steps.every((v, i) => !i || v >= steps[i - 1]) && steps[steps.length - 1] === 1 && got.length === 1 && r.mistakes.includes(got[0]), 'ход дела только растёт, первая ошибка отдана один раз и осталась в ответе');
  }
  // 4. Партии соперников: сколько ошибок, названа ли причина и верна ли она
  const files = !sec ? [] : fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.jsonl$/.test(f) && !/end/.test(f)) : [];
  if (sec && !files.length) console.log(`— партий нет в ${dir}: сначала node tools/check-bots.mjs`);
  if (files.length) {
    const rate = (n) => +(n.match(/[@:](\d+)/) || [0, 0])[1], pool = files.flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((g) => g.h && Math.max(rate(g.w), rate(g.b)) <= +(process.env.TOP || 1800)); // разбор нужен ученику, поэтому сильные партии не берём
    let seed = +(process.env.SEED || 1); const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, T0 = Date.now(), S = { games: 0, all: 0, shown: 0, named: 0, bad: [], vain: [], soft: 0, hint: 0, hints: 0, ms: [], pace: [], first: [], plies: 0, turn: 0, good: 0, zero: 0, mute: 0, per: [0, 0, 0, 0] }, kinds = {}, log = [];
    while (Date.now() - T0 < sec * 1000) {
      const x = pool[Math.floor(rnd() * pool.length)], me = rnd() < .5 ? 'w' : 'b', g = { h: split(x.h) }, t = performance.now(); let f = 0, top = null; const r = await review(e, { moves: x.h, me }, { onFirst: (m) => { f = performance.now() - t; top = m; } }); S.ms.push(performance.now() - t); S.pace.push([g.h.length, S.ms[S.ms.length - 1]]); if (f) S.first.push(f); S.games++; S.plies += g.h.length; S.all += r.count; if (!r.count) S.zero++; else if (!r.mistakes.length) S.mute++; S.per[r.mistakes.length]++; if ((top && !r.mistakes.includes(top)) || r.mistakes.some((m) => m.why.kind === 'edge' && m.loss < BIG) || r.count < r.mistakes.length || (!top && r.mistakes.length)) S.bad.push(`показано не то | ${x.h}`); if (r.turning) S.turn++; if (r.good) { S.good++; const h = g.h.slice(0, r.good.ply), B = h.reduce(go, board(start)), t = (await e.think(start + ' moves ' + h.join(' '), { depth: 15, pv: 2, ms: 700 })).lines, w = r.good.why, v = w && verify({ P: B, me: r.good.side, b: r.good.uci, m: r.good.uci, best: r.good.line, prev: h[h.length - 1], prior: h.slice(0, -1).reduce(go, board(start)), fen: start, w, hint: true }, w.text); if (t.length < 2 || t[0].uci !== r.good.uci || chance(t[0].cp) - chance(t[1].cp) < LIMIT) S.bad.push(`сильный ход ${r.good.uci} не единственный | ${h.join(' ')}`); if (v && v.bad) S.bad.push(`сильный ход ${r.good.uci} «${w.text}» — ${v.bad} | ${h.join(' ')}`); if (loud) console.log(`  сильный ${x.w}–${x.b} ${(r.good.ply >> 1) + 1}${r.good.ply % 2 ? '…' : '.'}${r.good.uci} ${r.good.text}${w ? ': ' + w.text : ''}`); }
      if (r.turning && loud) console.log(`  решил ${(r.turning.ply >> 1) + 1}${r.turning.ply % 2 ? '…' : '.'}${r.turning.uci} ${r.turning.before}→${r.turning.after}${r.turning.side === me ? ' (сам)' : ''}: ${r.turning.why.text}`);
      for (const m of r.mistakes) {
        S.shown++; kinds[m.why.kind] = (kinds[m.why.kind] || 0) + 1; const v = await judge(g, m, true); if (m.why.kind !== 'edge') S.named++; if (v.bad) S.bad.push(`${m.why.kind}: «${m.why.text}» — ${v.bad} | ${g.h.slice(0, m.ply + 1).join(' ')}`); if (v.vain) S.vain.push(`${m.why.kind}: «${m.why.text}» — ${v.vain} | ${g.h.slice(0, m.ply + 1).join(' ')}`); if (v.loss < LIMIT / 2 && m.after < WON) S.soft++; if (m.best.why) { S.hints++; if (v.hint) { S.hint++; S.bad.push(`подсказка ${m.best.uci} «${m.best.why.text}» — ${v.hint} | ${g.h.slice(0, m.ply + 1).join(' ')}`); } }
        log.push({ w: x.w, b: x.b, h: g.h.slice(0, m.ply + 6).join(' '), ...m, bad: v.bad, vain: v.vain, hint: v.hint, real: Math.round(v.loss) }); if (loud) console.log(`  ${x.w}–${x.b} ${(m.ply >> 1) + 1}${m.ply % 2 ? '…' : '.'}${m.uci} ${m.before}→${m.after} [${m.why.kind}] ${m.why.text}${v.bad ? '  ✗ ' + v.bad : ''}${m.best.why ? ` / ${m.best.uci}: ${m.best.why.text}${v.hint ? '  ✗ ' + v.hint : ''}` : ''}`);
      }
    }
    const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1] || 0, pct = (a, b) => (b ? Math.round(a / b * 100) : 0); if (process.env.LOG) fs.writeFileSync(process.env.LOG, JSON.stringify(log));
    console.log(`\nПартий ${S.games}, в среднем ${Math.round(S.plies / S.games)} полуходов. Ошибок на партию (одна сторона) ${(S.all / S.games).toFixed(1)}, показано ${S.shown} (${(S.shown / S.games).toFixed(1)} на партию; по три — ${S.per[3]}, две — ${S.per[2]}, одна — ${S.per[1]}), без ошибок ${S.zero} партий (${pct(S.zero, S.games)} %), ошибки есть, но показать нечего — ${S.mute} (${pct(S.mute, S.games)} %). Время: обычно ${(mid(S.ms) / 1000).toFixed(1)} с, самое долгое ${(Math.max(...S.ms) / 1000).toFixed(1)} с, первая ошибка через ${(mid(S.first) / 1000).toFixed(1)} с. Решающий ход найден в ${pct(S.turn, S.games)} %, сильный — в ${pct(S.good, S.games)} %`);
    const forty = S.pace.filter(([n]) => n >= 70 && n <= 90).map((x) => x[1]); console.log(`Партия около 40 ходов (${forty.length} таких): обычно ${(mid(forty) / 1000).toFixed(1)} с, самое долгое ${(Math.max(0, ...forty) / 1000).toFixed(1)} с${loud ? ' | ' + S.pace.map(([n, t]) => `${n}:${Math.round(t)}`).join(' ') : ''}`);
    console.log(Object.entries(kinds).sort((p, q) => q[1] - p[1]).map(([k, n]) => `${k} ${n}`).join(', ')); for (const b of [...S.bad, ...S.vain]) console.log('  ✗ ' + b);
    ok(S.named >= S.shown * .7 - 1.3 * Math.sqrt(S.shown * .21), /* цель 70 %; в коротком прогоне ошибок мало, доля гуляет */ `названа причина: ${S.named} из ${S.shown}, ${pct(S.named, S.shown)} %`); ok(!S.bad.length, `неверных причин ${S.bad.length - S.hint}, неверных подсказок ${S.hint} из ${S.hints}`); ok(!S.vain.length, `названная потеря пропадает при лучшем ходе: ${S.named - S.vain.length} из ${S.named}`); ok(S.soft <= S.shown * .05, `ошибка подтвердилась при повторном счёте: ${S.shown - S.soft} из ${S.shown}`);
  }
  e.stop(); console.log(fails ? `\nОШИБОК: ${fails}` : '\nВсё в порядке'); process.exit(fails ? 1 : 0);
}
