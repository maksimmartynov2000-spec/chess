// Просмотр партии: слой поверх той же сцены. Партия под ним стоит как была, соперник ждёт (figs.shut в js/app.js).
// Листаем ходы, а до трёх раз останавливаемся там, где шансы заметно упали («слабый ход»), и показываем на доске: ваш ход → ответ соперника → ход сильнее.
// Ищет такие ходы js/judge.js. Объяснять словами, чем ход плох, экран не берётся (WORDS): говорим только о мате, он проверен перебором.
import * as T from '../lib/three.js';
import { Chess } from '../lib/chess.js';
import { review, LIMIT, WORDS } from './judge.js'; // WORDS — можно ли говорить причины словами
import { marks, MARKS, Eye } from './marks.js';
import { sign } from './icons.js';

const RULES = 2, SIGNS = 1, KEEP = 30, MOST = 3; // RULES и SIGNS — вид записи слабых ходов и знаков: поменялся расчёт — поднять, и партии посмотрятся заново; KEEP — сколько последних помним; MOST — слабых ходов за партию, не больше
const $ = (s) => document.querySelector(s), X = (sq) => sq.charCodeAt(0) - 100.5, Z = (sq) => 4.5 - sq[1], foe = (c) => (c === 'w' ? 'b' : 'w');
const mapOf = (c) => { const m = {}; for (const r of c.board()) for (const p of r) if (p) m[p.square] = p.color + p.type; return m; };
const go = (c, u) => { try { return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { return null; } };
// Приложение свернули — расчёт ждёт, пока его не откроют снова: начатый вопрос кончится за секунду-две, нового не будет, и телефон в кармане не греется. over — просмотр за это время закрыли
const shown = () => new Promise((r) => { const f = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', f); r(); }; document.addEventListener('visibilitychange', f); f(); });
const calmly = (e, over) => { const start = e.start.bind(e); e.start = async () => { if (document.hidden) { await shown(); if (over()) throw new Error('закрыли'); } return start(); }; return e; };
const draw_ = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`, TICK = draw_('M5 13l5 5L19.500 7'), ARROW = draw_('M4 12H19M13 5.500L19.500 12L13 18.500');
const CODE = { brill: 'b', strong: 's', best: 't', slip: 'i', error: 'e', blunder: 'x' }, pack = (l, n) => Array.from({ length: n }, (_, i) => (l[i] === undefined ? '.' : CODE[l[i]] || '-')).join(''), unpack = (t) => [...t].map((c) => (c === '.' ? undefined : Object.keys(CODE).find((k) => CODE[k] === c) || '')); // знаки всех ходов — одной строкой; точка — ещё не посчитан
const kingOf = (c, side) => c.board().flat().find((p) => p && p.type === 'k' && p.color === side).square;

export class Review {
  // app: { stage, sound, engine: () => новый движок, notes: { get, set }, san, still, drawn, shut, more } — drawn(доска) → чем кончилась вничью, { key, why }, или null; shut зовём, когда закрыли; more(o) → { text, go } — вторая кнопка: сыграть ещё или вернуться к партии; seen(номер партии) → какие знаки человек уже видел за игрой; signed(полуход, знак) — знак посчитан, −1 — расчёт кончился
  constructor(app) { // going — статуя идёт или вот-вот пойдёт
    this.a = app; this.s = app.stage; this.on = false; this.run = 0;
    this.arrows = new T.Group(); this.arrows.visible = false; this.s.scene.add(this.arrows);
    const mat = (c, o, back) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false, toneMapped: false, side: T.DoubleSide, ...(back ? { depthFunc: 6 } : {}) }); // 6 — только там, где что-то стоит ближе: стрелку видно и за статуей
    this.mats = Object.fromEntries(Object.entries({ own: 0xffc64d, foe: 0xff5a34, best: 0x35b4ff }).map(([k, c]) => [k, [mat(c, .92), mat(c, .38, true)]])); // те же цвета — у полосок шагов на карточке
    $('#revPrev').onclick = () => { this.tap(); this.back(); }; $('#revNext').onclick = () => { this.tap(); this.step(this.at + 1, true); };
    $('#revAt').oninput = () => this.step(+$('#revAt').value); $('#revClose').onclick = () => this.close(); $('#revMain').onclick = () => { this.tap(); this.main(); }; $('#revMore').onclick = () => { this.tap(); this.more.go(); };
    document.addEventListener('keydown', (e) => { if (!this.on || document.querySelector('dialog[open]')) return; if (e.key === 'Escape') this.close(); else if (e.target.id !== 'revAt' && e.key === 'ArrowLeft') this.back(); else if (e.target.id !== 'revAt' && e.key === 'ArrowRight') this.step(this.at + 1, true); });
  }
  tap() { this.a.sound.play('tap'); }

  // o: { id, mode, me, moves: [uci], won: 'w' | 'b' | '' | null (не закончена), title, info }; at — на каком ходу открыть
  open(o, at) {
    const c = new Chess(); this.o = o; this.maps = [mapOf(c)]; this.mv = [];
    for (const u of o.moves) { this.mv.push(go(c, u)); this.maps.push(mapOf(c)); }
    this.on = true; this.n = this.mv.length; this.items = []; this.res = null; this.focus = null; this.k = 0; this.moved = false; this.pct = 0; this.fail = false; this.signs = []; this.seen = new Set(); this.t0 = performance.now(); this.more = this.a.more(o);
    this.fx = this.s.effects; this.beat = this.s.tempo; this.kino = this.s.kino; this.s.kino = 'off';
    $('#revName').textContent = o.title; $('#revInfo').innerHTML = o.info.split(' · ').map((t) => `<i>${t}</i>`).join('<i class="dot"> · </i>'); $('#revAt').max = this.n; $('#revMore').textContent = this.more.text; document.body.classList.add('rev'); $('#revName').focus({ preventScroll: true });
    this.stand(at === undefined ? this.n : Math.min(this.n, Math.max(0, at))); if (at !== undefined) this.moved = true;
    if (o.won !== null) this.study(); this.draw();
  }
  // Закрыли посреди расчёта — движок тут же остановлен, откроют снова — посмотрим партию заново: новая игра и ход соперника ничего не ждут
  close() {
    if (!this.on) return; this.keep(); this.on = false; this.run++; clearTimeout(this.tm); clearTimeout(this.tk); if (this.stop) this.stop.abort(); if (this.eng) this.eng.stop(); this.stop = this.eng = null;
    this.calm(); this.s.kino = this.kino; this.far = null; this.arrow(); document.body.classList.remove('rev'); this.a.shut();
  }

  // ---------- расчёт ----------
  async study() {
    const o = this.o, mine = this.a.notes.get().filter((x) => x.i === o.id), kept = mine.find((x) => x.v === RULES), old = mine.find((x) => x !== kept); if (kept) { this.done(kept.r); if (kept.w === SIGNS && kept.m) { this.signs = unpack(kept.m); this.draw(); } if (!this.told) this.tell(kept.r); return; } // old — запись прежнего расчёта: считаем заново, а не вышло — покажем её
    const stop = this.stop = new AbortController(), e = this.eng = calmly(this.a.engine(), () => this.stop !== stop);
    try {
      const r = await review(e, { moves: o.moves, me: o.me, mode: o.mode, won: o.won }, { signal: stop.signal, onProgress: (k) => { if (this.stop === stop) { this.pct = k; this.bar(); } }, onFirst: (m) => { if (this.stop === stop) this.found([m]); } });
      if (this.stop !== stop) return; e.stop(); this.stop = this.eng = null;
      this.a.notes.set([...this.a.notes.get().filter((x) => x.i !== o.id), { v: RULES, i: o.id, r }].slice(-KEEP)); this.done(r); this.tell(r);
    } catch (err) { if (this.stop !== stop) return; e.stop(); this.stop = this.eng = null; if (old) { this.done(old.r); return; } this.fail = true; this.draw(); } // движок отказал: листать ходы это не мешает
  }
  // Знаки — после слабых ходов и с оглядкой на них, у обеих сторон: сперва у самих слабых ходов, их показываем первыми, потом по порядку партии. Появляются по мере расчёта; закрыли раньше — в другой раз продолжим; не вышло — партию смотрят без них
  get told() { return this.signs.length >= this.n && !this.signs.includes(undefined); }
  keep() { if (this.res && this.signs.length) this.a.notes.set(this.a.notes.get().map((x) => (x.i === this.o.id && x.v === RULES ? { ...x, w: SIGNS, m: pack(this.signs, this.n) } : x))); }
  async tell(r) {
    const o = this.o, stop = this.stop = new AbortController(), e = this.eng = calmly(new Eye(), () => this.stop !== stop);
    try {
      let k = 0; const l = await marks(e, { moves: o.moves, known: r.mistakes, seen: this.a.seen(o.id), done: [...this.signs] }, { signal: stop.signal, onMark: (i, id) => { if (this.stop !== stop) return; this.signs[i] = id; if (id) { const x = this.focus; this.a.signed(i, id); if (i === (x ? x.ply : this.at - 1)) this.draw(); } if (++k % 20 === 0) this.keep(); } });
      if (this.stop === stop) { this.signs = l; this.keep(); }
    } catch (err) { /* закрыли или движок отказал */ } e.stop(); if (this.stop === stop) { this.stop = this.eng = null; this.a.signed(-1); }
  }
  found(l) { // слабые ходы — по порядку партии; первый показываем сразу, если человек ещё не листает сам. Ход, который почти не уступал лучшему, слабым не зовём; drop — шансы упали мало (стояли уже плохо), но отдана фигура: такие — на свободные места
    this.items = l.filter((m) => m && (m.drop || !(m.loss < LIMIT))).sort((a, b) => !!a.drop - !!b.drop || b.loss - a.loss).slice(0, MOST).sort((a, b) => a.ply - b.ply).map((m) => ({ ...m, steps: this.steps(m) })).filter((x) => x.steps.length); if (this.focus) { this.focus = this.items.find((x) => x.ply === this.focus.ply) || null; if (this.focus) this.k = Math.min(this.k, this.focus.steps.length - 1); else { this.k = 0; this.stand(this.at); } } // перепроверка могла ход и отменить: тогда показ прерываем
    if (!this.moved && !this.focus && this.items.length) { // короткая партия считается за секунды: немного подождём, чтобы показать по порядку, а долгую начнём с самого слабого
      const ms = 8000 - (performance.now() - this.t0), g = this.run; if (this.res || ms < 0) this.show(this.items[0]); else { clearTimeout(this.tm); this.tm = setTimeout(() => { if (this.on && g === this.run && !this.res && !this.moved && !this.focus && this.items.length) this.show(this.items[0]); }, ms); this.draw(); }
    } else this.draw();
  }
  done(r) { this.res = r; this.found(r.mistakes); }
  // Три шага: own — что сделали, foe — чем ответит соперник (партия этим ходом кончилась — шага нет), best — как было сильнее.
  // { who, side, ply — с какой доски, line — ходы, name — что сказать, fact — каким правилом кончилась, text — причина словами, если их можно говорить }
  steps(x) {
    const o = this.o, w = x.why || {}, b = x.best || {}, bw = b.why || {}, l = x.line || [], reply = x.reply !== undefined ? x.reply : l[1] || null, duo = o.mode === 'friend', [A, B] = x.side === 'w' ? ['Белые', 'Чёрные'] : ['Чёрные', 'Белые'], same = !!reply && o.moves[x.ply + 1] === reply;
    const doom = /^(mate|back-rank)/.test(w.kind), missed = /^missMate/.test(w.kind), hunt = missed || /^(mate|missMate|back-rank)/.test(bw.kind), long = l[1] === reply ? l.slice(1) : [reply], far = reply ? this.mates(x.ply + 1, long) : null, best = b.line && b.line[0] === b.uci ? b.line : [b.uci], win = b.uci ? this.mates(x.ply, best) : null;
    const end = this.a.drawn(this.game(x.ply + 1)), over = !reply && end ? { stale: 'Пат — ничья', three: 'Повторение — ничья' }[end.key] || 'Ничья' : ''; // партия этим ходом кончилась вничью: правило называем, это факт
    const own = { who: 'own', side: x.side, ply: x.ply, line: [o.moves[x.ply]], name: over || (duo ? `${A} пошли так` : 'Вы пошли так'), fact: over === 'Ничья' ? end.why : '', text: doom || missed ? '' : w.text };
    // ответ — один ход; если в нём ещё ничего не взяли — до первого взятия соперником (вилка: шах, король ушёл, ладья взята). Мат — всегда до конца; слово «мат» — только если он на доске или доказан в расчёте
    const answer = reply && { who: 'foe', side: foe(x.side), ply: x.ply + 1, line: long.slice(0, far && doom ? far : missed ? 1 : this.taken(x.ply + 1, long.slice(0, (x.show || w.show || 2) - 1))), name: far === 1 ? 'И это мат' : doom ? (w.kind === 'mateN' ? 'И дальше мат' : 'И мат в два хода') : duo ? (same ? `${B} так и ответили` : `${B} могли ответить так`) : same ? 'Соперник так и ответил' : 'Соперник мог ответить так', text: doom ? w.text : '' };
    const better = b.uci && { who: 'best', side: x.side, ply: x.ply, line: best.slice(0, hunt && win ? win : 1), name: win === 1 ? 'Здесь был мат' : hunt ? (/2$/.test(missed ? w.kind : bw.kind) ? 'Здесь был мат в два хода' : 'Здесь был мат') : x.even === false ? 'Сильнее было так' : 'Сильнее было, например, так', text: missed ? w.text : bw.text };
    return [own, answer, better].filter((q) => { if (!q) return false; const c = this.game(q.ply); return q.line.length && q.line.every((u) => u && go(c, u)); });
  }
  game(ply) { const c = new Chess(); for (const u of this.o.moves.slice(0, ply)) go(c, u); return c; }
  mates(ply, l) { const c = this.game(ply); for (let i = 0; i < l.length && i < 5; i++) { if (!go(c, l[i])) return null; if (c.isCheckmate()) return i + 1; } return null; } // на каком по счёту ходу линии мат; дальше пяти не смотрим
  taken(ply, l) { const c = this.game(ply); for (let i = 0; i < l.length && i < 3; i++) { const m = go(c, l[i]); if (!m) break; if (i % 2 === 0 && m.captured) return i + 1; } return 1; }

  // ---------- доска ----------
  stand(n) { this.run++; this.going = false; this.far = this.now = null; this.at = n; this.calm(); this.s.setPosition(this.maps[n], true); }
  calm() { this.s.effects = this.fx; this.s.tempo = this.beat; }
  get map() { return this.far || this.maps[this.at]; } // что стоит на доске, когда все дошли; far — доска показа
  // Ход на доске: статуя просто идёт, взятая уходит в пол — без боя, иначе листать долго
  async walk(m) {
    this.going = true; this.light(); const g = ++this.run, r = m.to[1], cap = m.captured ? (m.isEnPassant() ? m.to[0] + m.from[1] : m.to) : null, rook = m.isKingsideCastle() ? ['h' + r, 'f' + r] : m.isQueensideCastle() ? ['a' + r, 'd' + r] : null;
    if (cap) { this.s.effects = 'off'; this.s.tempo = .4; }
    await this.s.play({ from: m.from, to: m.to, capture: cap, weight: 0, promo: m.promotion || null, rook, check: null }); if (g !== this.run || !this.on) return false;
    this.going = false; this.calm(); return true;
  }
  step(n, on) { // листает сам: on — вперёд на один ход, статуя идёт
    if (n < 0 || n > this.n) return; this.moved = true; clearTimeout(this.tk); const near = on && n === this.at + 1 && !this.a.still;
    if (near) { if (this.s.moving || this.far) this.stand(this.at); this.at = n; } else this.stand(n);
    this.k = 0; this.focus = this.items.find((x) => x.ply + 1 === n) || null; if (this.focus) { const x = this.focus; this.tk = setTimeout(() => { if (this.on && this.focus === x) this.seen.add(x.ply); }, 700); } // пришли на слабый ход сами — это его первый шаг; ползунком проехали мимо — ещё не просмотрен
    if (near) this.walk(this.mv[n - 1]).then((ok) => { if (ok) this.draw(); }); this.draw();
  }
  back() { if (this.focus && this.k) this.play(this.k - 1); else this.step(this.at - 1); } // в показе — на шаг назад, дальше — по партии
  show(x) { this.focus = x; this.play(0); }
  // Один шаг показа: доска встаёт как перед ходом, видна стрелка, и фигура по ней идёт. От ответа соперника к началу доска возвращается тоже движением: видно, что ход взяли назад
  async play(k) {
    const x = this.focus, q = x.steps[k], c = this.game(q.ply), swift = this.a.still || q.who === 'own' || !this.far, pace = this.beat, side_ = (i) => (i % 2 ? (q.who === 'foe' ? 'own' : 'foe') : q.who); clearTimeout(this.tk); clearTimeout(this.tm); this.seen.add(x.ply); this.k = k; this.at = q.who === 'best' ? x.ply : x.ply + 1;
    this.calm(); let run = ++this.run; const live = () => run === this.run && this.on, start = mapOf(c), list = q.line.map((u) => { const m = go(c, u); return { m, map: mapOf(c), check: c.isCheck() ? kingOf(c, c.turn()) : '' }; }); this.going = true;
    const set = this.s.setPosition(start, swift), mark = (i, over) => { this.far = over ? list[i].map : i ? list[i - 1].map : start; this.now = { who: side_(i), m: list[i].m, check: over ? list[i].check : '', t: this.label(q.ply + i, list[i].m) }; this.draw(); }; mark(0); if (!swift) { await set; if (!live()) return; }
    for (const [i, y] of list.entries()) {
      if (i) mark(i); await this.s.wait((this.a.still ? (i ? 1 : 0) : i ? .5 : k ? .25 : .45) * pace); if (!live()) return;
      if (this.a.still) this.s.setPosition(y.map, true); else { this.far = y.map; if (!await this.walk(y.m)) return; run = this.run; } mark(i, true); this.going = i < list.length - 1;
    }
    this.draw();
  }
  next() { const now = this.focus ? this.focus.ply : this.at - 1, l = this.items.filter((x) => x !== this.focus && !this.seen.has(x.ply)); return l.find((x) => x.ply > now) || l[0] || null; } // что ещё не смотрели: сначала дальше по партии, потом пропущенное
  main() { // одна кнопка на всё: следующий шаг, следующий слабый ход, готово
    const x = this.focus; if (x && this.k < x.steps.length - 1) { this.play(this.k + 1); return; }
    if (!x && !this.next()) this.seen.clear(); const n = this.next(); if (n) this.show(n); else this.close();
  }

  // ---------- карточка ----------
  label(ply, m = this.mv[ply]) { return `${(ply >> 1) + 1}${m.color === 'w' ? '.' : '…'} ${this.a.san(m)}`; }
  bar() { $('#revLoad i').style.transform = `scaleX(${this.pct})`; }
  draw() {
    if (!this.on) return; const o = this.o, x = this.focus, duo = o.mode === 'friend', busy = o.won !== null && !this.res && !this.fail, next = this.next(), last = x && this.k === x.steps.length - 1, m = this.at ? this.mv[this.at - 1] : null;
    let cap = !this.at ? '' : this.at === this.n && o.won !== null ? 'Конец партии' : `Ход ${(this.at + 1) >> 1} из ${(this.n + 1) >> 1}`, h = m ? (duo ? (m.color === 'w' ? 'Ход белых' : 'Ход чёрных') : m.color === o.me ? 'Ваш ход' : 'Ход соперника') : 'Начало партии', t = m ? this.label(this.at - 1) : '', b = '';
    const id = m && !x && this.signs[this.at - 1]; if (id) { t = `${h}: ${t}`; h = MARKS[id].name; } const own = x && this.signs[x.ply];
    if (x) { // номер — по порядку просмотра
      const l = [...this.seen].filter((p) => this.items.some((q) => q.ply === p)), i = (l.includes(x.ply) ? l.indexOf(x.ply) : l.length) + 1, q = x.steps[this.k]; cap = `Слабый ход${duo ? (x.side === 'w' ? ' белых' : ' чёрных') : ''}${busy || this.items.length < 2 ? '' : ` ${i} из ${this.items.length}`}${own && MARKS[own].step < 0 ? ` · ${MARKS[own].name.toLowerCase()}` : ''}`;
      h = q.name; if (q.fact) cap = ''; t = q.fact || (WORDS && q.text && `${q.text}.`.replace(/([.!?…])\.$/, '$1')) || (this.now ? this.now.t : this.label(x.ply)); b = !last || next ? 'Дальше' : busy ? '' : 'Готово';
    } else if (o.won === null) { if (!this.moved) { cap = ''; h = 'Партия ещё идёт'; t = 'Слабые ходы покажу, когда она закончится.'; } }
    else if (busy) { if (!this.moved) { cap = ''; h = 'Смотрю партию…'; t = 'Ходы уже можно листать.'; } }
    else if (this.fail) { if (!this.moved) { cap = ''; h = 'Не получилось посмотреть'; t = 'Закройте и откройте ещё раз.'; } b = 'Готово'; }
    else if (!this.items.length) { if (!this.moved || this.at === this.n) { cap = ''; h = 'Крупных ошибок не вижу'; t = 'Ходы можно полистать.'; } b = 'Готово'; }
    else b = 'К слабому ходу';
    { const [a, b] = cap.split(' · '); $('#revCap').textContent = a; if (b) { const e = document.createElement('span'); e.textContent = ' · ' + b; $('#revCap').append(e); } /* название знака — только если помещается в ту же строку */ } $('#revHead').textContent = h; $('#revText').textContent = t; $('#revSteps').innerHTML = x ? x.steps.map((q, i) => `<i class="s-${q.who}${i <= this.k ? ' on' : ''}"></i>`).join('') : '';
    const plain = $('#revHead').textContent === (id && MARKS[id].name), who = x && x.steps[this.k].who; /* знак — только когда карточка говорит об этом ходе */ $('#revMark').className = who ? 's-' + who : ''; // в показе: знак хода, стрелка ответа, галочка — как сильнее
    $('#revMark').innerHTML = who ? { own: own ? sign(own) : '?', foe: ARROW, best: TICK }[who] : id && plain ? sign(id) : '';
    $('#revMain').textContent = b; $('#revMain').classList.toggle('hid', !b); $('#revLoad').classList.toggle('hid', !busy || !!b); this.bar();
    const r = $('#revAt'); r.value = this.at; r.setAttribute('aria-valuetext', m ? this.label(this.at - 1) : 'начало'); $('#revPrev').disabled = !this.at && !(x && this.k); $('#revNext').disabled = this.at === this.n;
    $('#revTicks').innerHTML = this.items.map((q) => `<i${q === x ? ' class="on"' : ''} style="left:${(q.ply + 1) / this.n * 100}%"></i>`).join('');
    this.light();
  }
  light() { // ход на доске и стрелка по нему, в показе — цветом шага; шах — красным под королём
    const x = this.focus, w = this.now, m = w ? w.m : this.at ? this.mv[this.at - 1] : null, who = w ? w.who : x ? 'own' : '', k = who === 'best' ? 'best' : 'last', l = m ? [[k, m.from], [k, m.to]] : [];
    const id = !this.going && m && (w ? w.who === 'own' && !(this.k) && this.signs[x.ply] : this.signs[this.at - 1]); if (id) l.push([id, m.to]); // знак — когда фигура уже на клетке
    if (w && w.check) l.push(['check', w.check]); this.s.setMarks(l); this.arrow(who && m ? [who, m.from, m.to] : null);
  }
  arrow(a) {
    for (const m of [...this.arrows.children]) { this.arrows.remove(m); m.geometry.dispose(); } this.arrows.visible = !!a; if (!a) { this.s.wake(); return; }
    const [kind, f, t] = a, dx = X(t) - X(f), dz = Z(t) - Z(f), L = Math.hypot(dx, dz), b = .30, e = L - .30, h = Math.min(.42, (e - b) * .6), w = .075, W = .21, g = new T.BufferGeometry(); // от постамента до постамента
    g.setAttribute('position', new T.Float32BufferAttribute([b, 0, -w, b, 0, w, e - h, 0, w, e - h, 0, -w, e - h, 0, -W, e - h, 0, W, e, 0, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6]);
    this.mats[kind].forEach((m, i) => { const q = new T.Mesh(i ? g.clone() : g, m); q.position.set(X(f), .012, Z(f)); q.rotation.y = -Math.atan2(dz, dx); q.renderOrder = 7; this.arrows.add(q); }); this.s.wake();
  }
  inset() { // место доски: стоя — между шапкой и карточкой, лёжа — слева от них
    const c = $('#revCard').getBoundingClientRect(), h = $('#revTop').getBoundingClientRect(); return c.left > innerWidth / 2 ? { top: 4, bottom: 4, left: parseFloat(getComputedStyle($('#rev')).paddingLeft) || 0, right: innerWidth - Math.min(c.left, h.left) + 4 } : { top: h.bottom + 4, bottom: innerHeight - c.top + 6, left: 0, right: 0 };
  }
  state() { return this.on ? { id: this.o.id, at: this.at } : null; }
}
