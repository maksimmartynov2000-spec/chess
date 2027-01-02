// Партия: правила, ход касанием, соперник, окна, сохранение.
import { Chess } from '../lib/chess.js';
import { Stage } from './stage.js';
import { Sound } from './sound.js';
import { BOTS, botById, heroFor, okRate, Engine, botMove, peaceful } from './bots.js';
import { Talk, games as metIn, hello, tale, last as lastWord } from './talk.js';
import { portrait } from './faces.js';
import { svg, sign, ICON } from './icons.js';
import { LETTER } from './stone.js';
import { Viewer, FIGURES } from './viewer.js';
import { Intro } from './intro.js';
import { Shelves, newId, rating, CALIB, score as scoreOf } from './progress.js';
import { Cloud } from './cloud.js';
import { Pair, letter } from './pair.js';
import { Review } from './review.js';
import { Signs } from './signs.js';
import { MARKS } from './marks.js';
import { why, WORDS } from './judge.js';
import { replay as after } from './two.js';

const M = window.magic, { store, $, toast } = M;
const NAME = { w: 'Белые', b: 'Чёрные' }, RU = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' }, VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const other = (c) => (c === 'w' ? 'b' : 'w');
const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- состояние ----------
// Сохранение партии: { v: 1, mode: 'bot' | 'friend', bot, rate (сила соперника), u (ход отменяли — в рейтинг не идёт), me, moves: ['e2e4', …], over: null | 'w' | 'b' (кто сдался) | 'd' (согласились на ничью), s — сколько было подсказок (d и s появятся с версии 24, читать их умеем уже), id, n, t, b }. Лежит на полке человека: js/progress.js
// С другом на двух экранах — mode: 'two': такая партия живёт в js/pair.js, в game её не пишем, и партия с соперником остаётся целой
const shelves = new Shelves(store);
// effects: 'full' — разрушение есть, 'off' — нет, 'calm' — есть, но спокойное: так при «Уменьшении движения»
const set = { effects: calm ? 'calm' : 'full', sound: 'on', music: 'off', eco: 'off', spin: 'on', kino: 'hits', tempo: 'norm', marks: 'off', ...store.get('settings', {}) };
// Картинка: auto, full или lite. До версии 33 был только экономный режим, eco. Его пишем и читаем по-прежнему: если он не сходится с pic, последней его меняла прежняя версия — верим ему
if (!['auto', 'full', 'lite'].includes(set.pic) || (set.eco === 'on') !== (set.pic === 'lite')) set.pic = set.eco === 'on' ? 'lite' : 'auto';
if (set.effects === 'fast') { // до версии 20 было «Быстрое» разрушение. Теперь быстроту задаёт скорость; при «Уменьшении движения» 'fast' стояло само — там всё остаётся как было
  if (calm) set.effects = 'calm'; else { set.effects = 'full'; if (set.tempo === 'norm') set.tempo = 'fast'; }
  store.set('settings', set);
}
if (set.effects === 'calm' && !calm) set.effects = 'full';
const wreck = () => (set.effects === 'calm' ? 'fast' : set.effects); // как это называет сцена
// свои настройки — у каждого человека (полки) свои, остальные — у устройства
const mineSet = () => ({ kino: set.kino, tempo: set.tempo, spin: set.spin, marks: set.marks, wreck: set.effects === 'off' ? 'off' : 'on' });
function readMine() {
  const m = shelves.mine(shelves.on); if (!m) { shelves.set(shelves.on, 'mine', { t: store.get('settings', null) ? 1 : 0, ...mineSet() }); return; }
  for (const k of ['kino', 'tempo', 'spin', 'marks']) if (m[k]) set[k] = m[k];
  if (m.wreck === 'off') set.effects = 'off'; else if (m.wreck && set.effects === 'off') set.effects = calm ? 'calm' : 'full';
}
function keepSet() { // человек поменял настройку
  store.set('settings', set); const m = shelves.mine(shelves.on) || {}, n = mineSet();
  if (Object.keys(n).some((k) => n[k] !== m[k])) { shelves.set(shelves.on, 'mine', { t: Date.now(), ...n }); cloud.touch(); }
}
readMine();
const TEMPO = { slow: .7, norm: 1, fast: 1.8 }; // скорость ходов и боёв
const reviewing = () => !!(rev && rev.on);
let game = null, chess = new Chess(), gen = 0, sel = null, thinking = false, playing = false, splash = !window.appUpdated, stage = null, pending = null;
const sound = new Sound(), engine = new Engine();
function hear() { sound.on = set.sound === 'on'; sound.music = set.music === 'on'; sound.calm = set.pic === 'lite'; } // звуки и музыка — порознь; на лёгкой картинке факелы молчат
hear();

const blank = () => ({ v: 1, mode: 'bot', bot: 'korica', rate: 600, u: false, me: 'w', moves: [], over: null, counted: false, id: '', n: {}, t: 0, b: 0 });
let kept = ''; const mark = () => JSON.stringify([game.id, game.moves, game.over, game.s || 0]);
const duo = () => game.mode === 'two'; // на доске партия с другом на двух экранах
function load() {
  if (pair.pal) { const d = pair.board(); chess = after(d.moves); game = { ...blank(), mode: 'two', ...d, counted: shelves.past(shelves.on).p.some((x) => x.i === d.id) }; kept = mark(); return true; }
  const r = shelves.game(shelves.on); chess = r ? r.chess : new Chess(); game = r ? r.game : blank(); kept = mark(); talk.clear(game.moves.length); return !!r; }
function save() { // партия поменялась: счётчик этого устройства — чтобы облако знало, чья запись новее
  if (duo()) { if (mark() !== kept) { kept = mark(); game.t = Date.now(); } pair.seen(game); store.set('open', !!game.moves.length && !over()); return; }
  const k = mark(); if (k !== kept) { kept = k; const d = shelves.dev(); if (!game.id) game.id = newId(); game.n = { ...game.n, [d]: (game.n[d] || 0) + 1 }; game.t = Date.now(); if (!game.b) game.b = game.t; }
  shelves.set(shelves.on, 'game', game); store.set('open', !!game.moves.length && !over()); cloud.touch();
}
const bot = () => botById(game.bot), foeName = () => (duo() ? pair.name : bot().name);
const mine = () => (game.mode === 'friend' ? chess.turn() : game.me);
const over = () => !!game.over || chess.isGameOver();
const boardMap = () => { const m = {}; for (const r of chess.board()) for (const p of r) if (p) m[p.square] = p.color + p.type; return m; };

// ---------- надписи ----------
const ruSan = (m) => (m.san[0] === 'O' ? m.san.replace(/O/g, '0') : RU[m.piece] + m.san.replace(/^[NBRQK]/, '').replace(/=([NBRQ])/, (_, k) => '=' + RU[k.toLowerCase()]));
function taken(by) { // сколько фигур не хватает у соперника
  const n = { p: 8, n: 2, b: 2, r: 2, q: 1 }, foe = other(by);
  for (const h of chess.history({ verbose: true })) if (h.captured && h.color === by) n[h.captured]--;
  const got = []; for (const k of 'qrbnp') for (let i = 0; i < ({ p: 8, n: 2, b: 2, r: 2, q: 1 })[k] - n[k]; i++) got.push(k);
  return { got, foe };
}
function material() { let s = 0; for (const r of chess.board()) for (const p of r) if (p && p.type !== 'k') s += (p.color === 'w' ? 1 : -1) * VAL[p.type]; return s; }
function result() {
  if (game.over === 'd') return { win: null, key: 'agree', why: 'Договорились на ничью.' };
  if (game.over) return { win: other(game.over), key: 'resign', why: game.mode === 'friend' ? `${NAME[game.over]} сдались.` : game.over === game.me ? 'Вы сдались.' : `${foeName()} сдаётся.` };
  if (chess.isCheckmate()) return { win: other(chess.turn()), key: 'mate', why: 'Мат: король под ударом, и спасения нет.' };
  return { win: null, ...(drawn(chess) || { key: 'draw', why: 'Ничья.' }) };
}
function drawn(c) { // каким правилом партия кончилась вничью: для окна итога и для просмотра
  if (c.isStalemate()) return { key: 'stale', why: 'Пат: шаха нет, но ходить нечем.' };
  if (c.isInsufficientMaterial()) return { key: 'few', why: 'Мата уже не поставить: не хватает фигур.' };
  if (c.isThreefoldRepetition()) return { key: 'three', why: 'Одна и та же позиция повторилась трижды.' };
  return c.isDrawByFiftyMoves() ? { key: 'fifty', why: 'Пятьдесят ходов без взятий и ходов пешками.' } : null;
}
const won = (r) => (r.win === null ? 'Ничья' : game.mode === 'friend' ? `Победили ${NAME[r.win].toLowerCase()}` : r.win === game.me ? 'Вы победили!' : `${foeName()} побеждает`);

const low = () => (stage && Math.cos(stage.az) < 0 ? 'b' : 'w'); // чьи фигуры сейчас внизу экрана: вдвоём доска поворачивается, и подписи — вместе с ней
function render() {
  if (reviewing()) return; // экран занят другой партией: закроют её — нарисуем
  const friend = game.mode === 'friend', two = duo(), me = friend ? low() : game.me, foe = other(me), turn = chess.turn(), end = over();
  $('#foeFace').className = 'face ' + foe; $('#foeFace').innerHTML = two ? letter(foeName()) : friend ? svg('king') : portrait(game.bot);
  $('#foeName').textContent = friend ? NAME[foe] : foeName(); document.body.classList.toggle('two', two); for (const [k, on] of [['two-me', turn === me && !playing], ['two-foe', turn === foe && !playing]]) document.body.classList.toggle(k, two && !end && on); // чей ход — видно сразу: плашка или свет вокруг герба
  $('#foeInfo').innerHTML = two ? `играет ${foe === 'w' ? 'белыми' : 'чёрными'}` : !friend && thinking && !end ? 'думает…' : friend ? (turn === foe && !end ? 'сейчас их ход' : 'ждут') : `${bot().town}<i> · </i><u>${game.rate}</u>`; // лёжа сила — своей строкой, без точки
  const check = !end && chess.isCheck();
  $('#status').innerHTML = end ? won(result()) : friend ? (check ? `Шах ${turn === 'w' ? 'белым' : 'чёрным'}!<s> Их ход</s>` : `Ход: ${NAME[turn].toLowerCase()}`) : turn === game.me && (!playing || greeting()) ? (check ? 'Вам шах!<s> Ваш ход</s>' : 'Ваш ход') : `Ходит ${foeName()}`; $('#status').classList.toggle('long', $('#status').textContent.length > 16); // «Виктор Палыч побеждает», «Ходит Виктор Палыч»
  const sum = material();
  if (!playing) for (const [id, c] of [['#foeWon', foe], ['#myWon', me]]) { // пока идёт показ, взятая фигура ещё на доске
    const t = taken(c), adv = (c === 'w' ? 1 : -1) * sum; $(id).className = 'won ' + t.foe; $(id).innerHTML = t.got.map((k, i) => `<s${k === t.got[i - 1] ? '' : ' class="g"'}>${svg(LETTER[k])}</s>`).join('') + (adv > 0 ? `<i>+${adv}</i>` : ''); }
  const h = chess.history({ verbose: true }); let s = '';
  for (let i = 0; i < h.length; i += 2) s += `<span>${i / 2 + 1}.&nbsp;<b${i === h.length - 1 ? ' class="now"' : ''}>${ruSan(h[i])}</b>${h[i + 1] ? ` <b${i + 1 === h.length - 1 ? ' class="now"' : ''}>${ruSan(h[i + 1])}</b>` : ''}</span> `;
  $('#moves').innerHTML = s.trim();
  const n = h.length - 1 >> 1; $('#myInfo').textContent = two && !end && pair.off ? 'Ждём интернет' : two && !end && pair.held ? 'Ход уйдёт чуть позже' : two && !end && pair.quiet ? 'Ответа пока нет' : h.length ? `${n + 1}. ` + h.slice(n * 2).map(ruSan).join(' ') : friend ? 'Партия вдвоём' : `Вы играете за ${me === 'w' ? 'белых' : 'чёрных'}`;
  $('#undo').disabled = !canUndo(); document.body.classList.toggle('end', !!end && !playing); document.body.classList.toggle('fin', ending.g === gen); /* окно итога вот-вот откроется: кнопка под ним не мелькает */ if (end) { $('#anew span').textContent = won(result()); $('#anew b').textContent = $('#again').textContent = again(); } $('#again').disabled = $('#anew').disabled = two && !!pair.going; // нажали, а начинает друг: кнопка спокойная
  if (stage) { viewName(stage.isHome); layout(); }
  M.sayTop(); marks(); // ряд взятых мог перейти на строку ниже — реплика под ним
}
// Вид на доску: свой человек настраивает пальцами, игра его помнит (eye — поворот от своего места, наклон, приближение); кнопка возвращает обычный
let eye = store.get('view', null); if (!eye || ![eye.az, eye.pol, eye.zoom].every(Number.isFinite)) eye = null;
const seat = (white) => (white ? 0 : Math.PI) + (eye ? eye.az : 0);
const home = () => (game.mode !== 'friend' ? (game.me === 'w' ? 0 : Math.PI) : set.spin === 'on' && !over() ? (chess.turn() === 'w' ? 0 : Math.PI) : Math.round(stage.az / Math.PI) * Math.PI); // обычное место: свои фигуры всегда снизу, как бы ни закрутили доску
const viewName = (home) => { $('#viewTxt').textContent = home ? 'Вид сверху' : 'Обычный вид'; };
function keepView() {
  if (reviewing()) return; // в просмотре вид свой, на время: вид партии от него не меняется
  const v = stage.view(); eye = stage.isHome ? null : { az: v.az - Math.round(v.az / Math.PI) * Math.PI, pol: v.pol, zoom: v.zoom };
  if (!stage.isHome) once('home', 'Вернуть обычный вид — дважды коснитесь пустого места.', 4600);
  store.set('view', eye); store.set('top', false); viewName(stage.isHome); if (game.mode === 'friend') render();
}
function marks() {
  if (!stage || reviewing()) return; signs.sync();
  const l = [], h = chess.history({ verbose: true }), last = h[h.length - 1];
  if (last) l.push(['last', last.from], ['last', last.to]); if (last && !playing && duo() && pair.late) l.push(['late', last.to]); // часик: ход ещё не дошёл
  if (chess.isCheck() && !playing) { const k = chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn()); if (k) l.push(['check', k.square], ['alarm', k.square]); }
  if (sel) { l.push(['sel', sel]); const seen = new Set(), k = myTurn() ? '' : '2'; for (const m of legal(sel)) if (!seen.has(m.to)) { seen.add(m.to); l.push([(m.captured ? 'hit' : 'dot') + k, m.to]); } }
  if (tip.uci && tip.f === chess.fen() && !playing) l.push(['best', sel === tip.uci.slice(0, 2) ? tip.uci.slice(2, 4) : tip.uci.slice(0, 2)]); // подсказка: сначала фигура, коснулись её — клетка
  stage.setMarks([...l, ...signs.list(playing)]);
}
let tip = { f: '', uci: '' };
let callTm = 0;
function call(t, ms = 1300) { const e = $('#call'); e.textContent = t; e.classList.add('on'); clearTimeout(callTm); callTm = setTimeout(() => e.classList.remove('on'), ms); }
// Реплики соперника: о чём и когда — js/talk.js. Приходят, как сообщение: не в тот же миг, а через 0,6–1,2 с после хода, и не посреди показа
// Знаки ходов (настройка «Оценка ходов»): вдвоём их нет ни на одном экране, ни на двух. Оценка хода соперника — та же подсказка: партия дальше без рейтинга
const signs = new Signs({ level: () => (game.mode === 'bot' ? set.marks : 'off'), id: () => game.id, moves: () => game.moves, over: () => !!over(), mine: (i) => (i % 2 ? 'b' : 'w') === game.me, free: () => !over() && !playing && !thinking && !splash && myTurn(), at: (q) => (chess.get(q) || {}).color, quiet: () => !stage || !stage.pace.due || set.pic !== 'auto' || !(stage.prep.plan || stage.prep.timer || stage.prep.more), show: marks,
  hint: () => { if (!over() && !game.o) { game.o = 1; save(); } }, store: { get: () => shelves.get(shelves.on, 'signs', null), set: (v) => shelves.set(shelves.on, 'signs', v) } });
const talk = new Talk(), hailed = new Set(); // hailed — с кем уже знакомились, пока открыто приложение: партию могли и не закончить
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), utter = (t) => toast(t, 2400 + t.length * 55, true); // длинное читают дольше
async function chat(think, free = false) { // think — обещание: [о чём, big] для talk.say; free — начало партии, паузы не ждёт
  const g = gen, n = game.moves.length, wait = 600 + Math.random() * 600; let k = []; try { k = await think; } catch (e) { return; } if (!k.length) return;
  do await sleep(60); while (g === gen && (playing || performance.now() - stir < wait)); await figs.shut; const e = $('#say').classList; if (g !== gen || over() || game.moves.length > n + 1 || (e.contains('on') && !e.contains('foe'))) return; // ходить уже дальше или на экране совет игры — поздно
  const t = free ? talk.line(bot(), k[0], true) : talk.say(bot(), n, ...k); if (t) utter(t);
}

function layout() { // сколько места занято: сверху и снизу, а на широком экране — по бокам
  if (!stage) return; // зал ещё грузится или его нет совсем, а партия уже кончилась
  if (reviewing()) { stage.inset = rev.inset(); ended = false; stage.wake(); return; }
  const e = $('#dlgEnd').open && $('#dlgEnd');
  const t = $('#top').getBoundingClientRect(), b = $('#bottom').getBoundingClientRect(), side = t.right < innerWidth / 2, i = stage.inset;
  const n = side ? { top: 4, bottom: 4, left: t.right + 2, right: innerWidth - b.left + 2 } : { top: $('#foeFace').getBoundingClientRect().bottom + 8, bottom: innerHeight - b.top + 4, left: 0, right: 0 };
  if (e) { if (side) n.right = innerWidth - e.offsetLeft + 6; else n.bottom = innerHeight - e.offsetTop + 24; } // окно итога: доска с разбитым королём — в оставшемся месте
  const to = stage.bound || i; if (Object.keys(n).some((k) => Math.abs(to[k] - n[k]) > 1)) stage.slide(n, e || ended ? .38 : 0); ended = !!e;
}
let ended = false; // было ли открыто окно итога

// ---------- ходы ----------
// bodies — статуи под пальцем, floor — клетка пола под пальцем, off — насколько далеко от её середины
// Пока соперник думает, свою фигуру можно выбрать и посмотреть, куда она пойдёт: mine — кем хожу я, legal — ходы, как если бы ход был мой
const myTurn = () => !playing && !thinking && !over() && chess.turn() === mine();
let ghost = { f: '', c: null };
function legal(sq) {
  if (chess.turn() === mine()) return chess.moves({ square: sq, verbose: true });
  const f = chess.fen(); if (ghost.f !== f) { const l = f.split(' '); l[1] = mine(); l[3] = '-'; let c = null; try { c = new Chess(l.join(' ')); } catch (e) { c = null; } ghost = { f, c }; }
  return ghost.c ? ghost.c.moves({ square: sq, verbose: true }).filter((m) => m.captured !== 'k') : [];
}
async function useLater() {
  const g = gen; await stage.calm(); if (!later || g !== gen || playing) return; const [x, y] = later; later = null; const t = stage.under(x, y), own = (sq) => { const p = sq && chess.get(sq); return !!p && p.color === mine(); }; if ([...t.bodies, t.floor].some(own)) onPick(t);
}
// Совет, который говорим один раз на устройстве: экран партии чистый, и узнать о таком больше неоткуда
const told = new Set([].concat(store.get('tips', [])));
function once(k, text, ms = 4000) { if (told.has(k)) return; told.add(k); store.set('tips', [...told]); if (text) toast(text, ms); }
// Как пропустить показ — в самом начале первого же; показ кончился — и надпись больше не нужна
const SKIP = 'Показ можно пропустить: коснитесь экрана.';
// Ждёт обычного взятия: при шахе и мате в кадре лицо короля и лента, совет бы им мешал
function skipTip(on) {
  const e = $('#say'), f = stage.film; if (!on) { if (e.textContent === SKIP) e.classList.remove('on'); return; }
  if (f && !f.quiet && !f.solo && !f.tense) { once('skip', SKIP, 5000); if (e.textContent === SKIP) e.classList.add('low'); }
}
// Почему фигуре некуда пойти: новичок иначе думает, что игра зависла
let dull = 0;
function stuck(sq) {
  if (!sq || !myTurn() || legal(sq).length) return;
  const p = chess.get(sq), k = chess.board().flat().find((x) => x && x.type === 'k' && x.color === p.color).square, king = p.type === 'k'; let t = '';
  if (chess.isCheck()) t = king ? 'Шах, а королю уйти некуда. Поможет другая фигура.' : 'Шах! Эта фигура короля не спасёт, поищите другую.';
  else if (!king) { const c = new Chess(chess.fen()); c.remove(sq); if (c.isAttacked(k, other(p.color))) t = 'Эта фигура закрывает короля от шаха.'; }
  if (!t && ++dull <= 2) t = king ? 'Королю пока некуда: рядом свои или клетки под боем.' : 'Этой фигуре пока некуда пойти.'; // очевидное — не больше двух раз
  if (t) toast(t, 3600);
}
// ---------- начало партии ----------
// Первая партия с героем на этой полке — целиком, с его лицом и первыми словами (greet в js/stage.js); «Всегда» — каждая. Остальные — факелы вспыхивают ярче (flare). Без кино, при «Уменьшении движения» и в экономном режиме — сразу доска
// Встречались ли: законченная партия с ним есть среди записей или в прежнем счёте, начатая — та, что на доске. Своего поля в сохранении нет
const met = (id) => hailed.has(id) || !!metIn(shelves.past(shelves.on), id).length;
const showy = () => !!stage && !stage.still && !splash && set.kino !== 'off' && set.effects !== 'off' && set.pic !== 'lite';
let greet = { gen: -1, end: null }, glance = null; // greet — показ идёт, и какой партии: end — закончить его; glance — что было под пальцем, когда показа коснулись в первый раз
const greeting = () => greet.gen === gen;
addEventListener('pointerdown', (e) => { if (!greeting() || e.target.id !== 'hall') return; if (stage.hurry) { glance = null; return; } const f = stage.film, r = e.target.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (f && f.away) { f.peek = true; glance = stage.under(x, y); f.peek = false; } else glance = { x, y, floor: null, bodies: [], off: 1 }; }, true); // крупные кадры — доски не видно, это просто пропуск
async function meetFoe(words) {
  const g = gen, e = $('#meet'), card = (on) => e.classList.toggle('on', on), t = talk.line(bot(), words, true); let ended = false; playing = true; glance = null;
  e.classList.toggle('aside', bot().as === 'n'); $('#meetFace').innerHTML = portrait(game.bot); $('#meetName').textContent = bot().name; $('#meetInfo').textContent = bot().place; $('#meetSay').textContent = t; $('#meetSide').textContent = `Играет ${game.me === 'w' ? 'чёрными' : 'белыми'} · ${game.rate}`;
  const end = (touched) => {
    if (ended) return; ended = true; card(false); if (g !== gen) return; greet.gen = -1; playing = false; render(); utter(t); // дочитать можно уже за доской
    if (chess.turn() === mine() && !touched) call('Ваш ход'); wakeBot();
  };
  greet = { gen: g, end }; render();
  const like = chess.board().flat().filter((p) => p && p.type === bot().as && p.color === other(game.me)), off = (p) => Math.abs(p.square.charCodeAt(0) - 101); // из одинаковых — ближе к середине
  await stage.greet(like.reduce((a, p) => (off(p) < off(a) ? p : a)).square, () => card(!ended), () => card(false)); end();
}

// Пропустил два показа подряд — значит, насмотрелся: до конца партии рядовые взятия идут коротко
let bored = 0, skipped = false;
addEventListener('pointerdown', (e) => { if (e.target.id === 'hall' && playing && stage && stage.film) { skipped = true; once('skip'); } }, true);
let later = null; // коснулись во время показа: он сразу кончится, и касание сработает как обычное
// Дважды коснулись пустого места — вид сверху, ещё дважды — обычный. Повернули доску сами — сначала она становится ровно.
// Случайно не должно случаться: только когда ничего не выбрано, на доске уже больше полсекунды ничего не меняется, ход ваш, а под пальцем и рядом с ним нет ни фигур, ни кнопок
let hole = null, stir = 0; // hole — где пусто коснулись в прошлый раз, stir — когда на доске последний раз что-то менялось
const idle = () => !sel && !playing && !stage.film && !over() && (eye ? true : myTurn()) && performance.now() - stir > 550; // свой вид можно вернуть и пока соперник думает
const SHY = 10; // ближе стольких точек к фигуре или кнопке — человек целился в неё и промахнулся. Больше — безопаснее не становится, а пустого места остаётся мало
function bare([x, y]) {
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, t = stage.under(x + SHY * Math.cos(a), y + SHY * Math.sin(a)); if ([...t.bodies, t.floor].some((q) => q && chess.get(q))) return false; }
  return !['#undo', '#menu', '#anew'].some((q) => { const r = $(q).getBoundingClientRect(); return r.width && x > r.left - SHY && x < r.right + SHY && y > r.top - SHY && y < r.bottom + SHY; });
}
function swap() {
  const top = eye ? stage.isTop : !stage.isTop; once('top'); stir = performance.now() + 150; // пока вид летит, новое касание — ещё не просьба лететь обратно
  eye = null; store.set('view', null); store.set('top', top); viewName(!top); stage.look({ top, az: home(), zoom: 1, sec: .6 }).then(render);
}
function onPick({ x, y, floor, bodies, off, twice }) {
  sound.unlock(); if (reviewing()) return;
  if (greeting()) { const seen = glance; glance = null; greet.end(true); if (seen) ({ floor, bodies, off } = seen); } // начало партии: доска готова сразу, своя фигура выбрана
  if (closing()) { curtail(); return; }
  const was = hole; hole = idle() && ![...bodies, floor].some((q) => q && chess.get(q)) ? [x, y] : null;
  if (twice && was && hole && bare(was) && bare(hole)) { hole = null; swap(); return; }
  if (playing || (stage.film && !stage.film.greet)) { later = [x, y]; stage.skip(); if (!playing) useLater(); return; } // показ или камера ещё возвращается
  if (over()) { showEnd(); return; } if (stage.spinning) return; // под пальцем уже не та клетка, в которую целились
  const own = (sq) => { const p = sq && chess.get(sq); return !!p && p.color === mine(); };
  if (sel && myTurn()) {
    const to = new Set(chess.moves({ square: sel, verbose: true }).map((m) => m.to));
    // статуя закрывает клетку за собой: если ткнули точно в подсвеченную клетку, важнее клетка
    const hit = bodies.find((q) => to.has(q)) || (floor && to.has(floor) && (!own(bodies[0]) || bodies[0] === sel || off < .36) ? floor : null);
    if (hit) { tryMove(sel, hit); return; }
  }
  // Свои статуи под пальцем: сначала те, которым есть куда ходить. Ткнули ещё раз туда же — следующая.
  const can = (sq) => legal(sq).length > 0;
  const mineAt = [...new Set([...bodies, floor])].filter(own), l = mineAt.filter(can).concat(mineAt.filter((q) => !can(q)));
  const i = l.indexOf(sel), next = i < 0 ? l[0] : l.filter(can)[i + 1];
  choose(next || null); stuck(next); if (next && tip.uci && tip.f === chess.fen() && next === tip.uci.slice(0, 2) && WORDS) reason();
}
// Фигура в руке: повели от своей — поднимается (grab), клетка под ней — ближайшая из возможных (near)
function grab({ floor, bodies }) {
  if (playing || over() || reviewing() || stage.spinning) return null; const own = (sq) => { const p = sq && chess.get(sq); return !!p && p.color === mine(); }, l = [...bodies, floor].filter(own);
  return l.includes(sel) ? sel : l.find((q) => legal(q).length) || l[0] || null;
}
function near(from, p) {
  if (!myTurn()) return null; let best = null, d = .85;
  for (const m of legal(from)) { const q = Math.hypot(m.to.charCodeAt(0) - 100.5 - p.x, 4.5 - m.to[1] - p.z); if (q < d) { d = q; best = m.to; } }
  return best && Math.hypot(from.charCodeAt(0) - 100.5 - p.x, 4.5 - from[1] - p.z) < d ? null : best; // к своей клетке ближе — значит, передумал
}
function choose(sq) { if (sel || sq) stir = performance.now(); sel = sq; if (stage) stage.select(sq); if (sq) sound.play('tap'); marks(); }

async function tryMove(from, to, held) { // held — фигуру принесли рукой: она уже над клеткой
  const back = () => { if (held && stage) { const p = stage.pieces.get(from); if (p) stage.putBack(p, stage.spot(from)); } };
  const list = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to); if (!list.length) { back(); return; }
  let promo = null;
  if (list[0].promotion) { promo = await askPromo(list[0].color); if (!promo || !chess.moves({ square: from, verbose: true }).some((m) => m.to === to)) { back(); return; } }
  choose(null); const uci = from + to + (promo || ''); if (duo() && !pair.move(uci)) { back(); follow(); return; } go(uci); // на двух экранах ход сначала записан и ушёл, потом показан
}
function askPromo(c) {
  return new Promise((res) => {
    const d = $('#dlgPromo'); let got = null;
    $('#promo').innerHTML = ['q', 'n', 'r', 'b'].map((k) => `<button type="button" data-k="${k}" aria-label="${{ q: 'Ферзь', n: 'Конь', r: 'Ладья', b: 'Слон' }[k]}">${svg(LETTER[k])}</button>`).join('');
    $('#promo').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { got = b.dataset.k; d.close(); } };
    d.addEventListener('close', () => res(got), { once: true }); open_('#dlgPromo');
  });
}

// Кто сейчас под шахом: k — клетка короля, by — кто нападает (лучше тот, кто только что пошёл), again — короля крупно уже показывали: при «Главном» — в этой партии, при «Всегда» — на прошлом ходу или в ответ на него; say — объявить, один раз: в кино — на лице короля, без него — после хода
function danger() {
  if (!chess.isCheck()) return null;
  const k = chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn()).square, by = chess.attackers(k, other(chess.turn())), last = game.moves.at(-1).slice(2, 4); let told = false;
  return { k, by: by.includes(last) ? last : by[0], mate: chess.isCheckmate(), again: chess.history().slice(set.kino === 'all' ? -3 : 0, -1).some((m) => m.endsWith('+')), say: () => { if (!told) { told = true; call('Шах'); sound.play('check'); } } };
}

// Как показать взятие при «Главном»: 2 — целиком всегда (ферзь, первый шах партии, превращение, мат), 1 — целиком: такой бой, «кто кого», в этой партии впервые, 0 — коротко: такой уже видели, или это ответ на той же клетке.
// Считаем по ходам партии: отменили ход или начали новую — счёт сам вернулся
const COST = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
function weight() {
  const h = chess.history({ verbose: true }), seen = new Set(); let k = 1, checked = false;
  h.forEach((x, i) => {
    const first = !checked && /[+#]$/.test(x.san) || /#$/.test(x.san); checked = checked || first; if (!x.captured) return;
    const was = h[i - 1], back = was && was.captured && was.to === x.to, win = COST[x.captured] - (back ? COST[was.captured] : 0), pair = x.piece + x.captured + (x.isEnPassant() ? '*' : ''); // back — размен: считаем, что вышло в итоге. На проходе — свой бой: не всякий его знает
    k = first || x.promotion || (x.captured === 'q' && win >= 4) ? 2 : back || seen.has(pair) ? 0 : 1; if (k) seen.add(pair);
  });
  return k === 1 && bored > 1 ? 0 : k;
}

// Сделать ход: правила и сохранение — сразу, картинка догоняет
async function go(uci, sac = false) { // sac — соперник отдаёт фигуру нарочно
  later = null; const g = gen, m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  game.moves.push(uci); count(); save();
  if (sel && (sel === m.from || (m.captured && sel === m.to))) choose(null);
  playing = true; signs.moved(); render();
  const cap = m.captured ? (m.isEnPassant() ? m.to[0] + m.from[1] : m.to) : null, r = m.to[1];
  const rook = m.isKingsideCastle() ? ['h' + r, 'f' + r] : m.isQueensideCastle() ? ['a' + r, 'd' + r] : null;
  const next = nextBot(), c = danger(), h = game.mode === 'bot' ? chess.history({ verbose: true }) : null; // соперник думает, пока фигура идёт
  if (next) chat(next.chose.then(() => talk.heard(bot(), h, engine))); // выбрал ход — тогда и скажет о вашем: движок один
  if (stage) { await stage.ready(!!cap); if (g !== gen) return; stage.hurry = skipped = false; const w = cap ? weight() : 1; await stage.play({ from: m.from, to: m.to, capture: cap, weight: w, promo: m.promotion || null, rook, check: c && (c.mate || !c.again || set.kino === 'hits') ? c : null }); stage.hurry = false; if (cap && w && bored < 2) bored = skipped ? bored + 1 : 0; }
  if (g !== gen) return;
  playing = false; stir = performance.now();
  const byBot = game.mode === 'bot' && m.color !== game.me;
  if (over()) { if (next) next.catch(() => {}); if (stage) await stage.calm(); if (g === gen) finish(); return; }
  if (c) c.say(); if (byBot) chat(talk.moved(bot(), h, sac, engine));
  render(); if (later && stage) useLater();
  if (byBot && game.moves.length > 5 && game.moves.length - talk.spoke > 1 && stage && stage.isHome) once('top', 'Тесно? Дважды коснитесь пустого места — вид сверху.');
  if (game.mode === 'friend' && set.spin === 'on' && stage) stage.look({ az: seat(chess.turn() === 'w'), zoom: eye ? eye.zoom : 1, sec: .9 }).then(() => { if (g === gen) render(); });
  if (next) answer(next, g);
  if (duo()) { if (m.color !== game.me) sound.play('ring', 'q', .5); follow(); }
}
function nextBot() {
  if (game.mode !== 'bot' || over() || chess.turn() === game.me) return null;
  thinking = true;
  const c = new Chess(), t = Date.now(); for (const m of game.moves) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); // партия целиком: соперник видит повторения
  const chose = botMove(engine, bot(), c, game.rate), u = chose.then(async ({ uci, hard, gift }) => { // простое — сразу, над трудным думает: от полсекунды до четырёх; у каждого свой темп
    const back = c.history({ verbose: true }).at(-1); if (back && back.captured && uci.slice(2, 4) === back.to) hard *= .2; // взять в ответ — долго думать не о чем
    const rest = (450 + (hard ? 250 : 0) + hard * 2600 + Math.random() * 450) * (bot().pace || 1) * (set.tempo === 'fast' ? .45 : 1) - (Date.now() - t); if (rest > 0) await new Promise((r) => setTimeout(r, rest)); return { uci, gift };
  });
  u.chose = chose; u.catch(() => {}); return u; // движок может отказать, пока фигура ещё идёт: разберётся answer
}
async function answer(next, g) {
  render();
  let u = null; try { u = await next; } catch (e) { u = null; }
  if (g !== gen) return;
  if (!u) { // движок не ответил — перезапускаем один раз, иначе честно говорим
    engine.stop(); try { u = (await botMove(engine, bot(), new Chess(chess.fen()), game.rate)); } catch (e) { u = null; }
    if (g !== gen) return;
    if (!u) { await figs.shut; thinking = false; render(); toast('Соперник не отвечает. Закройте приложение и откройте заново — партия сохранена.', 6000); return; }
  }
  await figs.shut; if (g !== gen) return; // смотрят фигуры — соперник подождёт с ходом
  thinking = false; go(u.uci, u.gift);
}
function wakeBot(rest) { const n = nextBot(); if (n) answer(rest ? n.then(async (u) => { await rest; return u; }) : n, gen); } // rest — раньше этого не ходить

const canUndo = () => { if (duo()) return pair.canBack; const n = game.moves.length; if (game.over) return true; return game.mode === 'friend' ? n > 0 : n > (game.me === 'w' ? 0 : 1); };
function reset() { gen++; playing = thinking = false; sel = null; stir = performance.now(); engine.stop(); if (stage) stage.select(null); }
function undo() {
  if (!canUndo()) return; if (duo()) { pair.ask('undo'); return; } // на двух экранах ход возвращает друг
  const gave = !!game.over; reset(); game.over = null; if (game.mode === 'bot') game.u = true;
  // сдачу и ничью отменяем саму, ходы остаются
  if (!gave) do { chess.undo(); game.moves.pop(); } while (game.mode === 'bot' && chess.turn() !== game.me);
  save(); sound.play('step', 'r');
  if (stage) stage.setPosition(boardMap(), set.effects === 'off');
  render();
  if (game.mode === 'friend' && set.spin === 'on' && stage) stage.look({ az: seat(chess.turn() === 'w'), zoom: eye ? eye.zoom : 1, sec: .9 }).then(render);
  if (!gave) chat(Promise.resolve(['undo'])); else wakeBot(); // сдались, пока соперник думал, — пусть додумает
}

function lineUp() { // фигуры встают для новой партии; ответ — сколько мс их подождать
  let rest = 0; if (stage) {
    const az = seat(game.me === 'w'), king = stage.pomp && !!stage.ruins && Math.cos(az - stage.az) < .9; rest = king ? 1500 : stage.pomp ? 800 : 0; // король собирается из обломков: доска поворачивается чуть погодя, чтобы это было видно
    stage.muster(boardMap(), set.effects === 'off'); stage.look({ az, zoom: eye ? eye.zoom : 1, sec: king ? .9 : 1.1, late: king ? .6 : 0 }); stage.flare();
  } return rest;
}
function newGame(mode, id, side, rate = 0) {
  if (duo()) { pair.sit(null); load(); } // партия с другом ждёт, эта сменит прежнюю с соперником
  if (stage) stage.pace.round();
  const full = mode === 'bot' && showy() && (set.kino === 'all' || !met(id)); let hi = mode === 'bot' ? hello(shelves.past(shelves.on), id) : ''; if (hi === 'first' && hailed.has(id)) hi = 'start'; if (hi) hailed.add(id);
  reset(); talk.clear(); bored = 0;
  const me = side === 'r' ? (Math.random() < .5 ? 'w' : 'b') : side;
  chess = new Chess(); game = { v: 1, mode, bot: id, rate: okRate(rate) || botById(id).rate, u: false, me: mode === 'friend' ? 'w' : me, moves: [], over: null, counted: false, id: newId(), n: game.n, t: 0, b: 0 }; save(); // счётчики общие с прежней партией: новая её сменяет
  if (full) { stage.setPosition(boardMap(), true); stage.look({ az: seat(game.me === 'w'), zoom: eye ? eye.zoom : 1, sec: 0 }); render(); meetFoe(hi); return; }
  const rest = lineUp();
  render(); if (hi) chat(Promise.resolve([hi]), true);
  wakeBot(rest && new Promise((r) => setTimeout(r, rest))); // фигуры ещё встают: соперник подождёт
}

// Законченная партия: i — номер, b и e — начало и конец, m — с кем, f — соперник, q — его сила (рейтинг), k — сколько сделано ходов обеими сторонами, u: 1 — ход отменяли, s — сколько было подсказок, o: 1 — видели оценки ходов соперника, a — версия приложения,
// d: 2 — с другом на двух экранах (m при этом friend, имени в записи нет), c — сторона человека, r — кто победил ('' — ничья), y — почему закончилась (key в result), h — ходы. Начальная позиция обычная; будет другая — поле z.
// До версии 23 вместо q, k и u было l — сила прежних соперников [глубина, разброс, доля зевков, мс на ход]; такие партии в рейтинг не идут
function rec(r, g = game) {
  const o = { i: g.id, b: g.b, e: Date.now(), m: g.mode === 'two' ? 'friend' : g.mode, f: g.bot, c: g.me, r: r.win || '', y: r.key, h: g.moves.join(' '), a: +document.querySelector('meta[name="app-version"]').content };
  o.k = g.moves.length; if (g.mode === 'bot') { o.q = g.rate; if (g.u || g.s || g.o) o.u = 1; if (g.s) o.s = g.s; if (g.o) o.o = 1; } if (g.mode === 'two') o.d = 2; return o; // u и для подсказки, и для оценок: версия 23 знает только его
}
function count() { if (over() && !game.counted && (!duo() || pair.sealed(game.no))) { shelves.record(shelves.on, rec(result())); game.counted = true; if (duo()) cloud.touch(); } } // сразу, до показа: закроют игру посреди него — победа не пропадёт
// Чем закончить показ (curtain в js/stage.js): full — победа целиком, первая над этим героем или с новым лучшим рейтингом; brief — обычная; grim — поражение; '' — без финала. Вдвоём салютуют победителю, проигравших нет
function grade(r) {
  if (!r.win) return ''; if (r.key === 'resign') return game.mode === 'friend' || r.win === game.me ? 'brief' : 'grim'; if (game.mode === 'friend') return 'full'; if (r.win !== game.me) return 'grim'; if (duo()) return 'full';
  const past = shelves.past(shelves.on), s = scoreOf(past)[game.bot], R = rating(past), now = R.by[game.id], all = Object.keys(R.by), best = Math.max(0, ...all.slice(CALIB - 1).filter((id) => id !== game.id).map((id) => R.by[id][1]));
  return (s && s[0] === 1) || (now && all.indexOf(game.id) >= CALIB && now[1] > best) ? 'full' : 'brief';
}
let came = 0; // когда открылось окно итога: касанием мимо него человек в этот миг ещё торопит показ, а не закрывает окно
let ending = { g: -1 }, looked = -1; // ending — финал идёт: в какой партии, открывали ли окно (shown), коснулись ли экрана (fast); looked — партия, итог которой уже закрыли, чтобы осмотреть доску: фигуры расставлены, финала больше нет
const closing = () => over() && !$('#dlgEnd').open && (playing || ending.g === gen); // мат уже поставлен или король падает: касание — сразу к итогу
function curtail() { stage.skip(); skipped = true; if (ending.g !== gen) ending = { g: gen }; ending.fast = ending.shown = true; showEnd(); }
async function finish() {
  const r = result(), g = gen; if (looked === g) return;
  count(); save(); if (ending.g !== g || !ending.fast) ending = { g }; const show = async () => { if (ending.g !== g || ending.shown) return; ending.shown = true; await figs.shut; if (g === gen) showEnd(); };
  let told = false; const say = () => { if (!told && g === gen) { told = true; if (!$('#dlgEnd').open) call(chess.isCheckmate() ? 'Мат' : r.win ? 'Партия окончена' : 'Ничья', 1900); sound.play(chess.isCheckmate() ? 'mate' : 'end'); } };
  render(); if (stage && r.win) { const k = chess.board().flat().find((p) => p && p.type === 'k' && p.color !== r.win); if (k) await stage.fall(k.square, chess.isCheckmate() ? danger().by : null, say, { how: grade(r), side: r.win, open: show }); say(); } else { say(); if (stage) await stage.bow(); }
  if (g !== gen || looked === g) return; if (stage) stage.hurry = false; await show(); if (ending.g === g) { ending.g = -1; document.body.classList.remove('fin'); }
}
// ---------- подсказка и ничья ----------
// tip.line — вариант движка: по нему why из js/judge.js объясняет ход словами
async function hint() {
  if (duo()) return; // с другом подсказок нет
  if (over() || playing || thinking) { toast(over() ? 'Партия окончена.' : 'Подсказка будет, когда ваш ход.'); return; }
  const f = chess.fen(), g = gen; if (tip.f === f && tip.uci) { choose(tip.uci.slice(0, 2)); return; } // вторая подсказка подряд — сразу куда
  toast('Смотрю на доску…', 1600); let r = null; try { r = await engine.think(f, { depth: 14, ms: 1500 }); } catch (e) { r = null; } if (g !== gen || chess.fen() !== f) return;
  if (!r || !r.best) { toast('Подсказка не получилась. Попробуйте ещё раз.'); return; }
  tip = { f, uci: r.best, line: r.lines[0] || null }; game.s = (game.s || 0) + 1; save(); choose(null); sound.play('tap'); toast('Походите этой фигурой. Коснитесь её — увидите куда.', 4000);
}
function reason() { // почему совет хорош — словами, один раз на совет. Пока молчит: WORDS в js/judge.js
  if (tip.told || !tip.line) return; tip.told = true; let w = null; try { w = why(tip.f, tip.line, { prev: chess.history({ verbose: true }).at(-1) }); } catch (e) { w = null; } if (w && w.kind !== 'edge') toast(`${w.text}.`, 4200);
}
let peace = { id: '', n: 0 }; // в какой партии и на каком полуходе уже просили ничью
async function offer() {
  if (duo()) { pair.ask('draw'); return; }
  if (over() || playing || thinking) { toast(over() ? 'Партия окончена.' : 'Предложите, когда будет ваш ход.'); return; }
  if (game.mode === 'friend') { open_('#dlgDraw'); return; }
  const n = game.moves.length, g = gen; if (peace.id === game.id && n - peace.n < 10 && n >= peace.n) { toast(`${bot().name} уже ответил${SHE.has(game.bot) ? 'а' : ''}. Спросите через несколько ходов.`); return; }
  peace = { id: game.id, n }; let yes = false; try { yes = await peaceful(engine, bot(), chess, other(game.me)); } catch (e) { yes = false; } if (g !== gen || game.moves.length !== n || over()) return;
  if (yes) agree(); else utter(talk.line(bot(), 'no', true));
}
const SHE = new Set(['korica', 'soroka', 'garda', 'ineya']);
function agree() { reset(); if (stage) stage.setPosition(boardMap(), true); game.over = 'd'; save(); finish(); }
$('#hint').onclick = () => { $('#dlgMenu').close(); hint(); }; $('#draw').onclick = () => { $('#dlgMenu').close(); offer(); }; $('#agree').onclick = () => { $('#dlgDraw').close(); if (!over()) agree(); };

function rateLine() { // что стало с рейтингом после этой партии
  if (duo()) { const r = result(); return `Счёт <b>${pair.total(pair.pal, game.counted ? undefined : r.win === null ? .5 : r.win === game.me ? 1 : 0)}</b>`; } // итог ещё идёт к другу, но уже ясен
  if (game.mode === 'friend') return ''; const R = rating(shelves.past(shelves.on)), w = R.by[game.id];
  const sofar = R.sure ? '' : ` Засчитано партий: ${R.n} из ${CALIB}.`;
  if (!w) return (game.s ? 'Была подсказка, поэтому рейтинг не меняется.' : game.o ? 'Вы видели оценки ходов соперника, поэтому рейтинг не меняется.' : game.u ? 'Ход отменяли, поэтому рейтинг не меняется.' : 'В рейтинг эта партия не идёт.') + sofar; const at = Object.keys(R.by).indexOf(game.id) + 1, d = w[1] - w[0];
  return at < CALIB ? `Определяем вашу силу: партия ${at} из ${CALIB}.` : at === CALIB ? `Ваша сила — примерно <b>${w[1]}</b>.` : `Ваш рейтинг: <b data-from="${w[0]}">${w[1]}</b>${d ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : ''}.`;
}
function showEnd() { if ($('#dlgEnd').open) return;
  const r = result(), vs = game.mode === 'bot', quick = chess.isCheckmate() && game.moves.length <= 40; $('#hEnd').textContent = won(r);
  $('#endTalk').classList.toggle('hid', !vs); $('#endTale').textContent = ''; if (vs) { $('#endFace').innerHTML = portrait(game.bot); $('#endSay').textContent = talk.line(bot(), lastWord(r, game.me, quick), true); $('#endTale').textContent = game.counted ? bot().say.tales[tale(shelves.past(shelves.on), game.bot, game.id)] || '' : ''; } $('#dlgEnd').classList.toggle('vs', vs); $('#dlgEnd').classList.toggle('tale', !!$('#endTale').textContent); // под последней фразой — рассказ: со второй партии, по порядку
  const was = shelves.past(shelves.on).p.find((x) => x.i === game.id), kept = was && was.r !== (r.win || '') ? ' В счёте остался прежний итог этой партии.' : ''; // закончилась, отменили и доиграли иначе
  $('#dlgEnd .p-msg').textContent = duo() && pair.going ? pair.soon(pair.going) : ''; $('#endFirst').textContent = duo() && pair.next ? `${pair.name} зовёт играть` : game.mode === 'bot' && r.win === game.me && (scoreOf(shelves.past(shelves.on))[game.bot] || [])[0] === 1 ? `Первая победа над ${bot().above}` : '';
  $('#endWhy').textContent = r.why + kept; $('#endRate').innerHTML = rateLine(); $('#toReview').classList.toggle('hid', game.moves.length < 10); $('#call').classList.remove('on'); open_('#dlgEnd'); came = performance.now(); endGen = gen; tally(); layout();
}
// Рейтинг досчитывается на глазах, не дольше 0,8 с. Кнопки работают сразу
function tally() {
  const b = $('#endRate b'), from = b && +b.dataset.from, to = b && +b.textContent, t0 = performance.now(); if (!from || from === to || calmly()) return; b.textContent = from;
  const step = () => { if (!b.isConnected) return; const t = Math.min(1, (performance.now() - t0) / 700), k = 1 - (1 - t) ** 3; b.textContent = Math.round(from + (to - from) * k); if (t < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
}
const calmly = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let endGen = -1;

// ---------- окна ----------
// Доска отвечает, когда палец поднят, а браузер следом шлёт click в ту же точку. Окно, которое за это мгновение открылось, такой click закрыл бы или нажал бы в нём кнопку.
// Поэтому в окне считается только нажатие, начатое после его открытия; а если окно открыла доска — не раньше чем через треть секунды: второй удар двойного касания тоже не для него.
// Время берём у самого касания (timeStamp): страница могла задуматься и заметить второй удар позже, чем он был
let press = { t: 0, up: -1e9, board: false, out: false }, opened = 0; // up: 0 — палец ещё на экране
addEventListener('pointerdown', (e) => { press = { t: Math.min(e.timeStamp || Infinity, performance.now()), up: 0, board: e.target.id === 'hall', out: e.target.nodeName === 'DIALOG' }; }, true);
for (const q of ['pointerup', 'pointercancel']) addEventListener(q, () => { press.up = performance.now(); }, true);
addEventListener('click', (e) => { if (e.detail && press.t < opened && (!press.up || Math.min(e.timeStamp || Infinity, performance.now()) - press.up < 700)) { e.stopPropagation(); e.preventDefault(); } }, true); // detail 0 — с клавиатуры; палец ещё на экране — это click от прошлого касания; давно не касались — нажал голосовой помощник
const open_ = (id) => { const d = $(id); if (!d.open) { const now = performance.now(); opened = now + (press.board && (!press.up || now - press.up < 400) ? 350 : 0); d.showModal(); if (now - press.up < 400) press.up = performance.now(); /* окно открывалось долго — click от того же касания ещё впереди */ } };
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  d.addEventListener('click', (e) => { if (e.target === d && press.out && !d.hasAttribute('data-firm') /* на вопрос друга отвечают кнопкой */ && !(d.id === 'dlgEnd' && performance.now() - came < 800)) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
});
const seg = (box, v, cb) => { box.querySelectorAll('button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.v === v)); if (cb) b.onclick = () => { seg(box, b.dataset.v); cb(b.dataset.v); }; }); };

// pick — выбор в окне новой партии: с кем, какой силы, за кого; auto — силу подбирает игра
let pick = { mode: 'bot', bot: 'fitil', side: 'w', ...store.get('pick', {}) }; pick.bot = botById(pick.bot).id;
if (!okRate(pick.rate)) { pick.rate = store.get('pick', null) ? botById(pick.bot).rate : 600; pick.auto = !store.get('pick', null); }
let asked = false, askOne = null; // asked — окно новой партии уже показывали, askOne — в нём выбрали «На одном экране»
const LEVEL = [[600, 'новичок'], [1050, 'любитель'], [1500, 'крепкий любитель'], [1950, 'сильный'], [9999, 'мастер']]; // число ничего не говорит тому, кто не играл на рейтинг
function drawFoe(score, slide) { // кто выбран: карточка, лента и ползунок показывают одно и то же
  const b = botById(pick.bot), c = $('#foeCard'), s = score[b.id]; $('#rate').value = pick.rate; $('#rate').setAttribute('aria-valuetext', `${pick.rate}, ${LEVEL.find((x) => pick.rate <= x[0])[1]}, ${b.name}`);
  c.querySelector('.face').innerHTML = portrait(b.id); c.querySelector('b').textContent = b.name; c.querySelector('em').textContent = b.place; c.querySelector('strong').innerHTML = `${pick.rate}<i>${LEVEL.find((x) => pick.rate <= x[0])[1]}</i>`;
  c.querySelector('p').textContent = b.about + (s ? ` Счёт ${s[0]} : ${s[2]}${s[1] ? `, ничьих ${s[1]}` : ''}.` : '');
  $('#foes').querySelectorAll('button').forEach((x) => { const on = x.dataset.id === b.id; x.setAttribute('aria-pressed', String(on)); if (on) $('#foes').scrollTo({ left: x.offsetLeft - ($('#foes').clientWidth - x.clientWidth) / 2, behavior: slide ? 'smooth' : 'auto' }); });
  $('#fit').setAttribute('aria-pressed', String(!!pick.auto));
}
function openNew() {
  asked = true;
  const past = shelves.past(shelves.on), score = scoreOf(past), R = rating(past), near = R.n ? okRate(R.r) : pick.rate;
  const choose = (rate, id, auto) => { pick = { ...pick, rate, bot: id || heroFor(rate).id, auto }; drawFoe(score, true); };
  if (pick.auto) pick = { ...pick, rate: near, bot: heroFor(near).id };
  $('#foes').innerHTML = BOTS.map((b) => `<button type="button" data-id="${b.id}" aria-label="${b.name}, ${b.place}, сила ${b.rate}"><span class="face b">${portrait(b.id)}</span>${b.rate}</button>`).join('');
  $('#foes').onclick = (e) => { const b = e.target.closest('button'); if (b) choose(botById(b.dataset.id).rate, b.dataset.id, false); };
  $('#rate').oninput = () => choose(okRate(+$('#rate').value), '', false); $('#fit').onclick = () => choose(near, '', true);
  $('#fitBox p').innerHTML = R.sure ? `Ваша сила — примерно <b>${R.r}</b>.` : R.n ? `Определяем вашу силу: сыграно ${R.n} из ${CALIB}.` : 'Сила примерная. За пять партий игра узнает и вашу.'; $('#fit').classList.toggle('hid', !R.n);
  // Партия, которую сменит новая. С другом на двух экранах она ни при чём: та живёт отдельно, и если сейчас на доске она, к этой можно вернуться одним касанием
  const w = duo() ? shelves.game(shelves.on) : { game, chess }, n = w ? w.game.moves.length : 0, live = n > (duo() ? 0 : 1) && !w.game.over && !w.chess.isGameOver(), pal = live && w.game.mode === 'friend', who = live ? botById(w.game.bot).name : '', turn = `ход ${(n >> 1) + 1}`;
  let one = false; const foot = () => { // на двух экранах ничего не сменится, поэтому о незаконченной партии говорим, только когда выбрали «На одном экране»
    const f = pick.mode === 'friend'; $('#start').classList.toggle('hid', f && !one); $('#goOn').classList.toggle('hid', !live || !duo() || one); $('#pairBox').classList.toggle('one', one);
    $('#oldNote').textContent = live && (f ? one : !duo()) ? `Не закончена ${pal ? 'партия вдвоём' : `партия, соперник — ${who}`}, ${turn}. Новая её заменит.` : '';
  };
  askOne = () => { if (live && !one) { one = true; foot(); $('#start').scrollIntoView({ block: 'nearest' }); } else if (!live) $('#start').click(); };
  $('#goOn').textContent = `Продолжить: ${pal ? 'вдвоём' : who}, ${turn}`; if (duo()) pick.mode = 'friend';
  const mode = (v) => { const f = v === 'friend'; pick.mode = v; one = false; $('#botBox').classList.toggle('hid', f); $('#pairBox').classList.toggle('hid', !f); if (f) pair.card(true); else drawFoe(score); foot();};
  seg($('#mode'), pick.mode, mode); seg($('#side'), pick.side, (v) => { pick.side = v; }); open_('#dlgNew'); mode(pick.mode); $('#dlgNew').scrollTop = 0;
}
let began = false; $('#dlgNew').addEventListener('close', () => { if (!began && !duo() && !game.moves.length && !game.over) newGame(pick.mode, pick.bot, pick.side, pick.rate); began = false; }); // закрыли крестиком, а партии ещё нет — за доской тот, кого видели в окне
$('#goOn').onclick = () => { shutNew(); toFoe(); };
const shutNew = () => { if ($('#dlgNew').open) { began = true; $('#dlgNew').close(); } };
$('#start').onclick = () => { began = true; sound.unlock(); $('#dlgNew').close(); store.set('pick', pick); newGame(pick.mode, pick.bot, pick.side, pick.rate); };
$('#menu').onclick = () => {
  $('#rateNote').classList.toggle('hid', !rated()); $('#hint').classList.toggle('hid', duo());
  $('#resign').parentNode.classList.toggle('hid', over() || (!game.moves.length && !duo())); open_('#dlgMenu');
};
const leave = () => $('#dlgMenu').close(); // выбрали в меню — оно закрывается
$('#toNew').onclick = () => { leave(); openNew(); };
$('#resign').onclick = () => { leave(); if (!over()) open_('#dlgQuit'); };
$('#quit').onclick = () => {
  $('#dlgQuit').close(); if (over()) return; if (duo()) { pair.resign(); return; }
  const who = mine(); reset(); if (stage) stage.setPosition(boardMap(), true); game.over = who; save(); finish();
};
$('#dlgEnd').addEventListener('close', () => { if ($('#dlgEnd').open) return; if (endGen === gen && over()) { looked = gen; ending.g = -1; playing = false; document.body.classList.remove('fin'); if (reviewing()) return; /* ушли смотреть партию: доску уже занял он */ if (stage) stage.setPosition(boardMap(), true); render(); } else if (stage) layout(); }); // gen — та же ли партия: событие close приходит не сразу // осмотреть доску: разбитый король снова стоит на своей клетке, позиция целая
const again = () => (duo() && pair.going ? 'Ждём друга…' : duo() && pair.next ? `Играть ${pair.next.you === 'w' ? 'белыми' : 'чёрными'}` : game.mode === 'friend' || (pick.side === 'r' && !duo()) ? 'Сыграть ещё' : `Сыграть ещё ${game.me === 'w' ? 'чёрными' : 'белыми'}`); // цвета меняются по очереди — говорим заранее
$('#again').onclick = $('#anew').onclick = () => { sound.unlock(); if (duo()) { pair.play(pair.pal, other(game.me)); return; } $('#dlgEnd').close(); newGame(game.mode, game.bot, pick.side === 'r' ? 'r' : other(game.me), game.rate); };
$('#other').onclick = () => { $('#dlgEnd').close(); openNew(); };
const rated = () => game.mode === 'bot' && !over() && !game.u && !game.s && !game.o;
$('#undo').onclick = () => { sound.unlock(); if (rated() && canUndo()) open_('#dlgBack'); else undo(); }; // отмена снимает партию с рейтинга — спросить до неё, один раз
$('#back').onclick = () => { $('#dlgBack').close(); undo(); };
$('#view').onclick = () => {
  leave(); if (!stage) return; const top = stage.isHome; if (top) once('top'); eye = null; store.set('view', null); store.set('top', top); viewName(!top);
  stage.look({ top, az: home(), zoom: 1, sec: .9 }).then(render);
};
$('#turn').onclick = () => { leave(); if (stage) stage.look({ az: Math.round(stage.az / Math.PI) * Math.PI + Math.PI + (eye ? eye.az : 0), sec: 1.0 }); };
// Как идут кадры на этом устройстве — одной строкой, чтобы её можно было прислать: по ней видно, какая ступень, кто её выбрал и где не успевает
function smooth() {
  if (!stage) return ''; const r = stage.report(), m = r.mem, n = (x) => String(Math.round(x * 10) / 10).replace('.', ','), L = ['полная', 'чёткость чуть ниже', 'чёткость ниже', 'чёткость ниже, тени проще', 'самая лёгкая'];
  const who = r.mode === 'lite' ? 'картинка «Легко»' : r.mode === 'full' ? 'картинка «Красиво»' : `ступень ${r.rung + 1} из ${L.length} (${L[r.rung]}), ` + (!m ? 'замера ещё не было' : m.by === 'probe' ? `выбрал замер при запуске, версия ${m.v}: ${n(m.ms)} мс` : 'выбрана во время игры');
  return `Плавность: ${who}. ` + (r.mid ? `Кадр обычно ${n(r.mid)} мс, в тяжёлые моменты ${n(r.low)}, самый долгий ${n(r.top)}${r.first ? `, в первом бою ${n(r.first)}` : ''}. Экран: ${r.hz} кадров в секунду${r.saver ? ', похоже на энергосбережение' : ''}. ` : 'Сделайте несколько ходов, и здесь будут числа. ') + `Точек: ${n(r.move)} в движении, ${n(r.rest)} в покое.`;
}
$('#openSet').onclick = () => {
  leave(); $('#more').open = false;
  $('#pace').textContent = smooth();
  open_('#dlgSet');
};
$('#more').ontoggle = () => { if ($('#more').open) $('#more').scrollIntoView({ block: 'start' }); };
$('#openAbout').onclick = () => { $('#dlgSet').close(); open_('#dlgAbout'); };
function drawSet() {
  document.querySelectorAll('[data-set]').forEach((b) => seg(b, set[b.dataset.set], (v) => { set[b.dataset.set] = v; if (b.dataset.set === 'pic') set.eco = v === 'lite' ? 'on' : 'off'; keepSet(); apply(); }));
  seg($('#smash'), set.effects === 'off' ? 'off' : 'on', (v) => { set.effects = v === 'off' ? 'off' : calm ? 'calm' : 'full'; keepSet(); apply(); });
}
drawSet();
const KINO = $('#kinoHint').textContent; // что значит «Главное» — написано в index.html
function kinoHint() { $('#kinoHint').textContent = calm ? 'На устройстве включено «Уменьшение движения» — кино не показывается.' : set.effects === 'off' ? 'Без разрушения кино не показывается.' : KINO; }
const MARKS_HINT = { off: 'Знаки на доске не показываются. В «Посмотреть партию» они есть всегда.', mine: 'Значок у вашей фигуры после хода. У обычного хода значка нет.', all: 'Видно и зевки соперника, а это подсказка. Партия в вашу силу не идёт.' };
const marksHint = () => { $('#marksHint').textContent = MARKS_HINT[set.marks] || MARKS_HINT.off; $('#marksKey').hidden = set.marks === 'off'; }; $('#marksKey').innerHTML = Object.keys(MARKS).map((k) => `<span>${sign(k)}${MARKS[k].name}</span>`).join(''); marksHint();
kinoHint();
function apply() {
  hear(); sound.set(); sound.unlock();
  kinoHint(); marksHint(); marks();
  if (!stage) return; stage.effects = wreck(); stage.kino = set.kino; stage.tempo = TEMPO[set.tempo] || 1; if (stage.pic !== set.pic) stage.setPic(set.pic); stage.prep.go();
}
for (const e of ['pointerup', 'click', 'keydown']) document.addEventListener(e, () => { if (!sound.ctx || sound.ctx.state !== 'running') sound.unlock(); }, true); // любое первое касание, не только доски
document.addEventListener('visibilitychange', () => { signs.nap(); if (document.visibilityState === 'hidden') sound.sleep(); else { if (sound.ctx) sound.unlock(); if (stage) { stage.last = 0; stage.wake(); } } });

// ---------- облако и полки ----------
let other_ = null, asking = '', passed = '', whichTm = 0, stale = false; // other_ — партия с другого устройства, которая разошлась с этой: выбирает человек; passed — закрыл вопрос, не ответив: до следующего запуска о той же не спрашиваем
const viewing = () => !!(figs.v && figs.v.on) || reviewing(), free = () => !splash && !playing && !thinking && !viewing() && !(stage && stage.moving), keyOf = (g) => JSON.stringify([g.id, g.n]);
// stale — партия поменялась, пока на сцене заставка или просмотр фигур: доску расставим после них
const settleBoard = () => { if (stale && stage) { stale = false; place(); stage.az = home_(); stage.wake(); } };
const home_ = () => seat(game.me === 'w' && (game.mode !== 'friend' || chess.turn() === 'w' || set.spin !== 'on'));
function reload(moved) { // партия и настройки с открытой полки — на экран; moved — полка теперь другая
  const look = (g) => JSON.stringify([g.moves, g.over, g.mode, g.bot, g.me]), r = shelves.game(shelves.on), same = moved ? false : duo() || look(r ? r.game : blank()) === look(game);
  if (same && duo()) { /* из облака пришла партия с соперником, а на доске — с другом: она его и дождётся */ } else if (same) { game = r ? r.game : blank(); kept = mark(); } else { reset(); load(); } // партия та же (пришли счёт или настройки) — начатый ход и раздумья соперника не прерываем
  readMine(); store.set('settings', set); drawSet(); apply();
  if (!same) { stale = true; if (!splash && !viewing()) settleBoard(); }
  render(); return !same;
}
const rouse = () => { if (!splash && !over() && !thinking && !playing) wakeBot(); };
const cloud = new Cloud(shelves, {
  busy: () => !free(),
  fresh: (id) => { if (id === shelves.on && reload()) { if ($('#dlgEnd').open) $('#dlgEnd').close(); if (!splash) { toast('Партия с другого устройства.', 2600); rouse(); } } },
  ask: (id, g) => { if (id !== shelves.on) return; other_ = g && keyOf(g) !== passed ? g : null; if ($('#dlgWhich').open && (!other_ || keyOf(g) !== asking)) $('#dlgWhich').close(); }, // пока вопрос висел, партия там поменялась — спросим заново
  open: (id, first) => { reset(); if (first) { pair.quit(); first(); } other_ = null; shelves.open(id); pair.load(); reload(true); rouse(); pair.wake(); follow(); },
  changed: () => which()
});
$('#openCloud').onclick = () => { $('#dlgSet').close(); cloud.window(); open_('#dlgCloud'); };
$('#dlgCloud .x').addEventListener('click', () => open_('#dlgSet')); // пришли из настроек — туда и вернулись
const when = (t) => (t ? new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');
function which() { // спросить, когда человеку не мешаем: доска стоит, окон нет; занято — заглянем позже
  clearTimeout(whichTm); if (!other_ || duo()) return; // на доске партия с другом — спросим, когда вернёмся к соперникам
  if (!free() || document.hidden || document.querySelector('dialog[open]')) { whichTm = setTimeout(which, 700); return; }
  const there = other_, here = game, card = (g, t) => `<div class="face ${other(g.me)}">${g.mode === 'friend' ? svg('king') : portrait(g.bot)}</div><div><b>${t}</b><small>${g.mode === 'friend' ? 'Партия вдвоём' : botById(g.bot).name}. Ходов: ${Math.ceil(g.moves.length / 2)}.${g.t ? ` ${when(g.t)}` : ''}</small></div>`;
  const pickG = (g, o) => { other_ = null; $('#dlgWhich').close(); shelves.settle(shelves.on, g, o); reload(); cloud.touch(); rouse(); };
  for (const [k, g, o, t] of [['here', here, there, 'Которая открыта здесь'], ['there', there, here, 'С другого устройства']]) { const b = $(`#dlgWhich [data-g=${k}]`); b.innerHTML = card(g, t); b.onclick = () => pickG(g, o); }
  asking = keyOf(there); open_('#dlgWhich');
}
$('#dlgWhich').addEventListener('close', () => { if (other_ && keyOf(other_) === asking) { passed = asking; other_ = null; } }); // закрыли, не выбрав: здесь остаётся своя, в облаке — та
cloud.row();

// ---------- партия с другом на двух экранах ----------
// Доска не верит отдельным новостям, а догоняет связь (pair.live): сравнивает свои ходы с её ходами. Занята показом, заставкой или просмотром — догонит, когда освободится
const pair = new Pair(shelves, { follow: () => follow(), draw: () => { if (duo()) render(); }, sit: (f) => sitWith(f), gone: () => toFoe(), toast,
  past: (f, p) => { // итог партии, которую закончил я: сервер показывает уже следующую
    const d = pair.gid(f, p.no), r = p.why === 'mate' || p.why === 'resign' ? { win: p.over, key: p.why } : { win: null, key: p.why === 'agree' ? 'agree' : (drawn(after(p.moves)) || { key: 'draw' }).key };
    shelves.record(shelves.on, rec(r, { ...blank(), mode: 'two', id: d, b: f.saw.b, me: f.saw.me, moves: p.moves })); cloud.touch(); if (!duo() || game.id !== d) return;
    if (!over()) { reset(); chess = after(p.moves); game.moves = [...p.moves]; game.over = pair.end(p); if (stage) place(); } game.counted = true; save();
  },
  open: open_, free: () => free() && !document.hidden && [...document.querySelectorAll('dialog[open]')].every((d) => d.id === 'dlgNew' && !duo() && !game.id && !game.moves.length), /* окно новой партии при первом запуске открылось само: друг важнее */ ready: () => !splash && !figs.done && [...document.querySelectorAll('dialog[open]')].every((d) => ['dlgEnd', 'dlgNew', 'dlgPair'].includes(d.id)),
  spin: () => set.spin === 'on', hide: () => shutNew(), fresh: () => { pick.mode = 'friend'; openNew(); },
  one: () => askOne(), left: () => { if (!duo() && !game.id && !game.moves.length) openNew(); } }); // left — позвать передумали, а партии ещё нет
const invited = () => { if (pair.next && $('#dlgEnd').open) { $('#endFirst').textContent = `${pair.name} зовёт играть`; layout(); } };
function follow() {
  if (!duo() || splash || playing) return; if (figs.done) { figs.shut.then(follow); return; }
  const t = pair.live; if (!t) { invited(); render(); pair.knock(); return; } // друг уже начал следующую
  const to = t.moves; let c = 0; while (c < game.moves.length && game.moves[c] === to[c]) c++;
  if (c < game.moves.length || to.length > c + 1) { // ход вернули — или пришло сразу несколько: показываем только последний
    const back = c < game.moves.length; reset(); if (back && $('#dlgEnd').open) $('#dlgEnd').close();
    game.moves = to.slice(0, to.length > c ? -1 : undefined); game.over = null; chess = after(game.moves); save(); if (back) sound.play('step', 'r'); if (stage) stage.setPosition(boardMap(), set.effects === 'off' || !back);
  }
  if (to.length > game.moves.length) { go(to.at(-1)); return; }
  const end = t.g.over ? pair.end(t.g) : null; if (end && !game.over) { reset(); if (stage) stage.setPosition(boardMap(), true); game.over = end; count(); save(); finish(); return; } // сдались или согласились на ничью
  if (over() && !game.counted) { count(); save(); } render(); pair.knock();
}
function sitWith(f) { // партия с другом — на доску: новая или начатая
  for (const d of document.querySelectorAll('dialog[open]')) d.close(); reset(); bored = 0; pair.sit(f); load(); let rest = 0; if (stage && !game.moves.length) stage.pace.round();
  if (!game.moves.length) rest = lineUp(); else if (stage) { stage.setPosition(boardMap(), true); stage.look({ az: seat(game.me === 'w'), zoom: eye ? eye.zoom : 1, sec: .9 }); }
  save(); render(); const g = gen; setTimeout(() => { if (g === gen) follow(); }, rest);
}
function toFoe() { // обратно к партии с соперником: она ждала там, где её оставили
  for (const q of ['#dlgEnd', '#dlgQuit']) if ($(q).open) $(q).close(); /* друг закрыл игру, а на экране ещё её итог */ reset(); pair.sit(null); const was = load(); if (stage) { stage.setPosition(boardMap(), true); stage.look({ az: home_(), zoom: eye ? eye.zoom : 1, sec: .9 }); } render(); if (!was) openNew(); else if (!over()) wakeBot(); which();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) pair.wake(); }); addEventListener('online', () => pair.wake());

// ---------- просмотр фигур ----------
// Партия под ним стоит как была: начатый ход доигрывается до открытия, соперник ходит после закрытия (figs.shut)
const FIG = { king: 'Король', queen: 'Ферзь', rook: 'Ладья', bishop: 'Слон', knight: 'Конь', pawn: 'Пешка' };
const figs = { v: null, shut: Promise.resolve(), done: null, kind: 'king', side: 'w', wait: null };
function figRoom() {
  if (!figs.v || !figs.v.on) return;
  figs.v.room = { top: $('#figTop').getBoundingClientRect().bottom + 6, bottom: innerHeight - $('#figRow').getBoundingClientRect().top + 8 }; stage.wake();
}
function figShow(kind, side) {
  figs.kind = kind; figs.side = side; $('#figName').textContent = FIG[kind];
  $('#figRow').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === kind)));
  if (figs.v.on) figs.v.pick(kind, side);
}
async function openFigs(v) {
  if (!stage || figs.done) return;
  figs.shut = new Promise((r) => { figs.done = r; });
  while (playing) { stage.hurry = true; await new Promise((r) => setTimeout(r, 30)); }
  if (!figs.v) figs.v = new Viewer(stage, $('#figPad'));
  if (v) { figs.kind = v.kind; figs.side = v.side; }
  document.body.classList.add('figs');
  $('#figRow').innerHTML = FIGURES.map((k) => `<button type="button" data-k="${k}" aria-label="${FIG[k]}">${svg(k)}</button>`).join('');
  seg($('#figSide'), figs.side, (s) => { sound.play('tap'); figShow(figs.kind, s); });
  figShow(figs.kind, figs.side); figs.v.open(figs.kind, figs.side, calm, v); figRoom(); $('#figName').focus({ preventScroll: true });
}
function closeFigs() {
  if (!figs.v || !figs.v.on) return;
  figs.v.close(); document.body.classList.remove('figs'); settleBoard(); layout(); render(); const r = figs.done; figs.done = null; r();
}
$('#figRow').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { sound.play('tap'); figShow(b.dataset.k, figs.side); } };
$('#figClose').onclick = closeFigs;
document.querySelectorAll('[data-figs]').forEach((b) => { b.onclick = () => { sound.unlock(); b.closest('dialog').close(); openFigs(); }; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFigs(); });

// ---------- посмотреть партию ----------
// Просмотр партии занимает доску, как просмотр фигур: соперник и облако ждут (figs.shut)
let rev = null, back = '', revWait = null, seen = null; /* seen — вид партии на время просмотра */ // back — откуда пришли: туда и вернёмся
const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c), turns = (n) => { const k = Math.ceil(n / 2); return `${k} ${plural(k, 'ход', 'хода', 'ходов')}`; };
const outcome = (o) => (o.won === null ? 'не закончена' : o.won === '' ? 'ничья' : o.mode === 'friend' ? `победили ${NAME[o.won].toLowerCase()}` : o.won === o.me ? 'победа' : 'поражение');
const notes = { get: () => { const k = shelves.get(shelves.on, 'notes', null); return k && Array.isArray(k.l) ? k.l.filter((x) => x && x.i && x.r && Array.isArray(x.r.mistakes)) : []; }, set: (l) => shelves.set(shelves.on, 'notes', { v: 1, l }) }; // найденные слабые ходы — только на этом устройстве: в облако не идут, их можно посчитать заново
function album() { // все партии, у которых есть ходы: сначала та, что на доске
  const l = shelves.past(shelves.on).p.filter((r) => r.h).map((r) => ({ id: r.i, mode: r.m === 'friend' && r.d === 2 ? 'two' : r.m, bot: r.f, rate: r.q, me: r.c, moves: r.h.split(' '), won: r.r, t: r.e })).reverse(), now = l.find((x) => x.id === game.id);
  if (game.moves.length && !(over() && now && now.moves.length === game.moves.length)) l.unshift({ id: game.id, mode: game.mode, bot: game.bot, rate: duo() ? 0 : game.rate, me: game.me, moves: [...game.moves], won: over() ? result().win || '' : null, t: game.t, now: true });
  for (const o of l) { o.title = o.mode === 'two' ? (pair.of(o.id) || {}).name || 'Партия с другом' : o.mode === 'friend' ? 'Партия вдвоём' : botById(o.bot).name; o.info = `${outcome(o)} · ${turns(o.moves.length)}`; } return l;
}
function openGames() {
  const l = album(), seen = new Set(notes.get().map((x) => x.i));
  $('#games').innerHTML = l.length ? l.map((o, i) => { const r = o.won !== null && seen.has(o.id); return `<button type="button" class="foe" data-n="${i}"><span class="face ${o.mode === 'friend' ? 'w' : other(o.me)}">${o.mode === 'two' ? letter(o.title) : o.mode === 'friend' ? svg('king') : portrait(o.bot)}</span><span><b>${o.now && o.won === null ? 'Сейчас: ' : ''}${o.title}${o.rate ? ` · ${o.rate}` : ''}${o.t && o.won !== null ? `<i>${new Date(o.t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</i>` : ''}</b><small>${o.info[0].toUpperCase() + o.info.slice(1)}${r ? ' · просмотрена' : ''}</small></span></button>`; }).join('') : '<p>Здесь будут ваши партии: их можно посмотреть ход за ходом.</p>';
  $('#games').onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) { $('#dlgGames').close(); openReview(l[b.dataset.n], undefined, 'games'); } }; open_('#dlgGames'); $('#dlgGames').scrollTop = 0;
}
async function openReview(o, at, from = '') {
  if (!stage || figs.done || !o) return; back = from; figs.shut = new Promise((r) => { figs.done = r; });
  while (playing) { stage.hurry = true; await new Promise((r) => setTimeout(r, 30)); } await stage.calm(); choose(null);
  if (!rev) rev = new Review({ stage, sound, engine: () => new Engine(), notes, san: ruSan, still: calm, drawn, shut: shutReview, more, seen: (id) => { const k = shelves.get(shelves.on, 'signs', null); return k && k.id === id && k.l || {}; }, signed: (i, id) => { const b = $(`#moves [data-n="${i + 1}"]`); if (!reviewing() || !$('#dlgMoves').open) return; if (b && !b.querySelector('.sign')) b.insertAdjacentHTML('beforeend', mark_(id)); listInfo(); } });
  const v = stage.view(), top = stage.isTop; stage.hush(true); rev.open(o, at); if (reviewing()) { seen = v; stage.look({ top, az: o.mode === 'friend' || o.me === 'w' ? 0 : Math.PI, zoom: 1, sec: 0 }); layout(); stage.touch(); } // доска целиком и ровно, даже если в партии вид приближен: ошибка бывает и у края
}
// Вторая кнопка просмотра, одним касанием: партия на доске не кончена — к ней, кончена — сразу новая, с тем же соперником
function more(o) {
  const leave_ = () => { back = ''; sound.unlock(); rev.close(); }; if (!over() || (o.mode === 'two' && !(duo() && pair.of(o.id) === pair.pal))) return { text: 'К игре', go: leave_ };
  return { text: 'Сыграть ещё', go: () => { leave_(); if (over()) /* пока смотрели, из облака могла прийти другая, незаконченная: её не стираем */ if (o.mode === 'two') pair.play(pair.pal, other(game.me)); else newGame(o.mode, o.mode === 'friend' ? game.bot : botById(o.bot).id, pick.side === 'r' ? 'r' : other(o.me), o.rate); } };
}
function shutReview() {
  stage.hush(false); stale = false; place(); stage.setView(seen); seen = null; stage.az = home_(); const r = figs.done; figs.done = null; render(); layout(); stage.touch(); r();
  if (back === 'games') openGames(); else if (back === 'end' && over()) showEnd(); back = '';
}
$('#openGames').onclick = () => { leave(); openGames(); };
$('#toReview').onclick = () => { $('#dlgEnd').close(); openReview(album().find((x) => x.id === game.id), undefined, 'end'); };
const mark_ = (id) => sign(id, id && MARKS[id].name.toLowerCase()), listInfo = () => { $('#gameInfo').textContent = `${rev.o.title}, ${rev.o.info.replace(' · ', ', ')}.${rev.res && rev.eng ? ' Знаки ещё считаются.' : ''}`; };
$('#revList').onclick = () => { // запись партии: коснулись хода — доска на нём
  const m = rev.mv, bad = new Set(rev.items.map((x) => x.ply)), b = (i) => `<button type="button" data-n="${i + 1}" class="${i + 1 === rev.at ? 'now' : ''}${bad.has(i) ? ' bad' : ''}">${ruSan(m[i])}${mark_(rev.signs[i])}</button>`; let s = '';
  for (let i = 0; i < m.length; i += 2) s += `<span>${i / 2 + 1}. ${b(i)}${m[i + 1] ? b(i + 1) : ''}</span>`;
  listInfo(); $('#moves').innerHTML = s; $('#moves').onclick = (e) => { const q = e.target.closest('[data-n]'); if (q) { $('#dlgMoves').close(); rev.step(+q.dataset.n); } };
  open_('#dlgMoves'); const now = $('#moves .now'); if (now) now.scrollIntoView({ block: 'center' });
};

// ---------- для обновления: когда нельзя мешать и что вернуть ----------
M.busy = () => splash || playing || thinking || !!document.querySelector('dialog[open]') || sound.playing || !!(stage && stage.moving);
M.save = () => ({ view: stage ? seen || stage.view() : pending, fig: figs.v && figs.v.on ? figs.v.state() : figs.wait, rev: rev && rev.on ? { ...rev.state(), back } : revWait });
M.restore = (s) => {
  if (s && s.fig && FIG[s.fig.kind] && ['w', 'b'].includes(s.fig.side)) { if (stage && !splash) openFigs(s.fig); else figs.wait = s.fig; }
  if (s && s.rev && s.rev.id) { if (stage && !splash) reopen(s.rev); else revWait = s.rev; }
  if (s && s.view) { if (stage) { stage.setView(s.view); render(); } else pending = s.view; } };

const reopen = (r) => openReview(album().find((x) => x.id === r.id), Number.isInteger(r.at) ? r.at : undefined, r.back === 'games' || r.back === 'end' ? r.back : '');

// ---------- запуск ----------
const first = !load(); store.set('open', !!game.moves.length && !over()); // начатая партия: следующий запуск — сразу к доске
render(); M.opened();

async function opening(intro) {
  try {
    stage.pace.trial(true); intro.set(); intro.root.querySelector('.low').style.opacity = 0; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await intro.play();
  } catch (e) { console.error(e); intro.end(); intro.root.remove(); } // что бы ни случилось с заставкой, партия откроется
  stage.pace.trial(false); const b = document.body.classList; b.remove('opening'); render();
}
const SPLASH = $('#splash').cloneNode(true); // чтобы показать заставку ещё раз: для проверок и роликов
async function replay(name, hold) {
  const el = SPLASH.cloneNode(true), intro = new Intro(stage, name, el); M.dress(el, name); el.querySelector('.low').style.opacity = 0; document.body.append(el); await intro.load(); splash = true;
  if (hold) { intro.set(); return intro; }
  await opening(intro); splash = false;
}

function place() { stage.setPosition(boardMap(), true); } // расставить фигуры сразу, без движения; после мата король тоже стоит: позицию видно целиком, как после «Осмотреть доску»
async function begin() {
  pair.wake(); const synced = cloud.start(); // с кодом — сверяемся с облаком, пока открывается зал
  if (window.__noHall) { splash = false; $('#splash').remove(); return; } // проверкам обновления зал не нужен
  let s, intro = null;
  try {
    s = new Stage($('#hall')); s.effects = wreck(); s.kino = set.kino; s.tempo = TEMPO[set.tempo] || 1; s.pic = set.pic;
    s.pace.keep = (o) => store.set('smooth', o); s.pace.recall(store.get('smooth', null), +document.querySelector('meta[name=app-version]').content); // ступень — у этого устройства, в облако не уходит
    s.sound = (...a) => sound.play(...a); s.onPick = onPick; s.onGrab = (t) => { sound.unlock(); return grab(t); }; s.onLift = (sq) => { choose(sq); stuck(sq); }; s.onCarry = near; s.onDrop = (a, b) => tryMove(a, b, true); s.onOver = () => sound.play('tap'); s.still = calm;
    s.onFilm = (k) => { const b = document.body.classList, on = k > .02; if (on !== b.contains('kino')) { b.toggle('kino', on); $('#call').classList.remove('on'); skipTip(on); stir = performance.now(); } for (const q of ['#top', '#bottom', '#shade']) { const e = $(q).style, o = Math.max(0, 1 - 1.8 * k); e.opacity = o; e.visibility = o ? '' : 'hidden'; } }; // на время показа экран чистый
    if (splash && !calm && !M.brief) intro = new Intro(s, M.intro, $('#splash'));
    await Promise.all([s.load((k) => { $('#load i').style.transform = `scaleX(${k})`; }), intro && intro.load().catch((e) => { console.error(e); intro = null; })]);
  } catch (e) {
    console.error(e); for (const q of ['.name', '.low']) $('#splash ' + q).style.visibility = ''; $('#oops').textContent = navigator.onLine === false ? 'Нет интернета, а приложение ещё не скачалось целиком. Откройте его с интернетом один раз.' : 'Зал не открылся. Закройте приложение и откройте снова. Партия сохранена.';
    return;
  }
  if (sound.wanted) sound.load();
  stage = s; window.addEventListener('resize', () => { s.resize(); layout(); figRoom(); });
  stale = false; place(); s.az = home_(); s.onView = keepView;
  render(); layout(); s.pol = store.get('top', false) ? .02 : s.home; if (eye) s.setView({ az: s.az, pol: eye.pol, zoom: eye.zoom });
  if (pending) s.setView(pending);
  s.step(0); s.touch();
  if (intro) await opening(intro);
  else {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    $('#splash').classList.add('go'); setTimeout(() => $('#splash').remove(), 800);
  }
  splash = false; settleBoard(); render(); if (figs.wait) { openFigs(figs.wait); figs.wait = null; } if (revWait) { reopen(revWait); revWait = null; } follow(); pair.knock();
  if (first && !game.moves.length) { // первый запуск: предложить партию, но не поверх того, что человек успел открыть сам
    for (;;) { await figs.shut; const d = document.querySelector('dialog[open]'); if (!d) break; await new Promise((r) => d.addEventListener('close', r, { once: true })); }
    if (!asked && !duo() && !game.moves.length) openNew();
  } else if (!over()) { if (cloud.now.on()) await Promise.race([synced, new Promise((r) => setTimeout(r, 2500))]); if (free() && !over()) wakeBot(); } // соперник ответит после сверки: вдруг партию уже продолжили на другом устройстве
  which();
}
window.__app = { pair, follow, toFoe, get rev() { return rev; }, openReview, openGames, album, weight, told, shelves, cloud, score: () => scoreOf(shelves.past(shelves.on)), rating: () => rating(shelves.past(shelves.on)), talk, chat, signs, get set() { return set; }, figs, openFigs, closeFigs, get stage() { return stage; }, get game() { return game; }, get chess() { return chess; }, get idle() { return !!stage && !splash && !playing && !thinking && !stage.moving; }, go, onPick, engine, sound, newGame, undo, replay, put: (g) => { shelves.set(shelves.on, 'game', g); return reload(); } };
begin();
