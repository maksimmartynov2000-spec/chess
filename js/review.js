// Просмотр и разбор партии: слой поверх той же сцены. Партия под ним стоит как была, соперник ждёт (figs.shut в js/app.js).
// Что было не так, считает js/judge.js; здесь — экран: карточка с причиной, шаги по ходам, подсветка и стрелка.
import * as T from '../lib/three.js';
import { Chess } from '../lib/chess.js';
import { review } from './judge.js';

const RULES = 1, KEEP = 30; // RULES — вид записи разбора: поменялся расчёт — поднять, и партии разберутся заново; KEEP — сколько последних разборов помним
const $ = (s) => document.querySelector(s), X = (sq) => sq.charCodeAt(0) - 100.5, Z = (sq) => 4.5 - sq[1];
const side = (c, m) => (m === 'friend' ? (c === 'w' ? ' белых' : ' чёрных') : '');
const mapOf = (c) => { const m = {}; for (const r of c.board()) for (const p of r) if (p) m[p.square] = p.color + p.type; return m; };

export class Review {
  // app: { stage, sound, engine: () => новый движок, notes: { get, set }, san, still, shut } — shut зовём, когда закрыли
  constructor(app) { // going — статуя идёт или вот-вот пойдёт
    this.a = app; this.s = app.stage; this.on = false; this.run = 0;
    this.arrows = new T.Group(); this.arrows.visible = false; this.s.scene.add(this.arrows);
    const mat = (c, o, back) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false, toneMapped: false, side: T.DoubleSide, ...(back ? { depthFunc: 6 } : {}) }); // 6 — только там, где что-то стоит ближе: стрелку видно и за статуей
    this.mats = { bad: [mat(0xff5a34, .92), mat(0xff5a34, .38, true)], best: [mat(0x35b4ff, .92), mat(0x35b4ff, .38, true)] };
    $('#revPrev').onclick = () => { this.tap(); this.step(this.at - 1); }; $('#revNext').onclick = () => { this.tap(); this.step(this.at + 1, true); };
    $('#revAt').oninput = () => this.step(+$('#revAt').value); $('#revClose').onclick = () => this.close(); $('#revA').onclick = () => { this.tap(); this.first(); }; $('#revB').onclick = () => { this.tap(); this.second(); };
    document.addEventListener('keydown', (e) => { if (!this.on || document.querySelector('dialog[open]')) return; if (e.key === 'Escape') this.close(); else if (e.target.id !== 'revAt' && e.key === 'ArrowLeft') this.step(this.at - 1); else if (e.target.id !== 'revAt' && e.key === 'ArrowRight') this.step(this.at + 1, true); });
  }
  tap() { this.a.sound.play('tap'); }

  // o: { id, mode, me, moves: [uci], won: 'w' | 'b' | '' | null (не закончена), title, info }; at — на каком ходу открыть
  open(o, at) {
    const c = new Chess(); this.o = o; this.maps = [mapOf(c)]; this.mv = [];
    for (const u of o.moves) { this.mv.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); this.maps.push(mapOf(c)); }
    this.on = true; this.n = this.mv.length; this.items = []; this.res = null; this.focus = null; this.alt = false; this.moved = false; this.pct = 0; this.fail = false; this.seen = new Set(); this.t0 = performance.now();
    this.fx = this.s.effects; this.beat = this.s.tempo; this.kino = this.s.kino; this.s.kino = 'off';
    $('#revName').textContent = o.title; $('#revInfo').textContent = o.info; $('#revAt').max = this.n; document.body.classList.add('rev'); $('#revName').focus({ preventScroll: true });
    this.stand(at === undefined ? this.n : Math.min(this.n, Math.max(0, at))); if (at !== undefined) this.moved = true;
    if (o.won !== null) this.study(); this.draw();
  }
  close() {
    if (!this.on) return; this.on = false; this.run++; clearTimeout(this.tm); clearTimeout(this.tk); if (this.stop) this.stop.abort(); if (this.eng) this.eng.stop(); this.stop = this.eng = null;
    this.s.kino = this.kino; this.s.effects = this.fx; this.s.tempo = this.beat; this.arrow(); this.arrows.visible = false; document.body.classList.remove('rev'); this.a.shut();
  }

  // ---------- расчёт ----------
  async study() {
    const o = this.o, kept = this.a.notes.get(), old = kept.find((x) => x.i === o.id && x.v === RULES); if (old) { this.done(old.r); return; }
    const stop = this.stop = new AbortController(), e = this.eng = this.a.engine();
    try {
      const r = await review(e, { moves: o.moves, me: o.me, mode: o.mode, won: o.won }, { signal: stop.signal, onProgress: (k) => { if (this.stop === stop) { this.pct = k; this.bar(); } }, onFirst: (m) => { if (this.stop === stop) this.found([m]); } });
      if (this.stop !== stop) return; e.stop(); this.stop = this.eng = null;
      this.a.notes.set([...this.a.notes.get().filter((x) => x.i !== o.id), { v: RULES, i: o.id, r }].slice(-KEEP)); this.done(r);
    } catch (err) { if (this.stop !== stop) return; e.stop(); this.stop = this.eng = null; this.fail = true; this.draw(); } // движок отказал: листать ходы это не мешает
  }
  found(l) { // ошибки по порядку ходов; первую показываем сразу, если человек ещё не листает сам
    this.items = l.map((m) => ({ ...m, t: 'bad' })); if (this.focus) this.focus = this.items.find((x) => x.ply === this.focus.ply) || null;
    if (!this.moved && !this.focus && this.items.length) { // разбор обычно занимает секунды: немного подождём, чтобы начать с первой по порядку
      const ms = 4000 - (performance.now() - this.t0), g = this.run; if (this.res || ms < 0) this.show(this.items[0]); else { clearTimeout(this.tm); this.tm = setTimeout(() => { if (this.on && g === this.run && !this.res && !this.moved && !this.focus && this.items.length) this.show(this.items[0]); }, ms); this.draw(); }
    } else this.draw();
  }
  done(r) { this.res = r; const first = !this.focus; this.found(r.mistakes); if (r.good) this.items.push({ ...r.good, t: 'good' }); if (first && !this.moved && !this.items.some((x) => x.t === 'bad') && r.good) this.focus = null; this.draw(); }

  // ---------- доска ----------
  stand(n) { this.run++; this.going = false; this.far = null; this.at = n; this.s.effects = this.fx; this.s.tempo = this.beat; this.s.setPosition(this.maps[n], true); }
  // Ход на доске: статуя просто идёт, взятая уходит в пол — без боя, иначе листать долго
  async walk(m) {
    this.going = true; this.light(); const g = ++this.run, r = m.to[1], cap = m.captured ? (m.isEnPassant() ? m.to[0] + m.from[1] : m.to) : null, rook = m.isKingsideCastle() ? ['h' + r, 'f' + r] : m.isQueensideCastle() ? ['a' + r, 'd' + r] : null;
    if (cap) { this.s.effects = 'off'; this.s.tempo = .4; }
    await this.s.play({ from: m.from, to: m.to, capture: cap, weight: 0, promo: m.promotion || null, rook, check: null }); if (g !== this.run || !this.on) return false;
    this.going = false; this.s.effects = this.fx; this.s.tempo = this.beat; return true;
  }
  step(n, go) { // листает сам: go — вперёд на один ход, статуя идёт
    if (n < 0 || n > this.n) return; this.moved = true; if ((this.alt || this.far) && this.focus && n === this.at - 1) { this.back(); return; }
    const near = go && !this.alt && !this.far && n === this.at + 1 && !this.a.still; this.alt = false;
    if (near) { if (this.s.moving) this.stand(this.at); this.at = n; this.walk(this.mv[n - 1]).then((ok) => { if (ok) this.draw(); }); } else this.stand(n);
    this.focus = this.items.find((x) => x.ply + 1 === n) || null; if (this.focus) this.linger(this.focus); this.draw();
  }
  linger(x) { clearTimeout(this.tk); this.tk = setTimeout(() => { if (this.on && this.focus === x) this.seen.add(x.ply); }, 700); } // ползунком проехали мимо — ошибка ещё не просмотрена
  // Показать ошибку: доска до неё, потом сам ход — видно, что поменялось. «Не взяли» и «упустили» смотрим на доске до хода
  async show(x) {
    this.focus = x; this.shown = ''; this.seen.add(x.ply); this.alt = false; const before = x.t === 'bad' && x.why.on === 'before'; this.stand(before ? x.ply : x.ply + (this.a.still ? 1 : 0)); this.going = !before && !this.a.still; this.draw(); if (!this.going) return;
    const g = this.run; await this.s.wait(.45 * this.beat); if (g !== this.run || !this.on) return; this.at = x.ply + 1; this.draw(); if (await this.walk(this.mv[x.ply])) this.draw();
  }
  back() { const x = this.focus; this.alt = false; this.stand(x.why.on === 'before' ? x.ply : x.ply + 1); this.draw(); }
  async better() { // лучший ход вместо сделанного
    const x = this.focus; this.alt = true; this.shown = ''; this.stand(x.ply); this.going = !this.a.still; this.draw(); const { c, m } = this.other(x.ply, x.best.uci); if (this.a.still) { this.s.setPosition(mapOf(c), true); return; }
    const g = this.run; await this.s.wait(.3 * this.beat); if (g === this.run && this.on && await this.walk(m)) this.light();
  }
  line() { const x = this.focus; if (!x || x.t !== 'bad') return null; const l = this.alt ? x.best.line : /^(edge|mate|threat|missThreat)/.test(x.why.kind) ? x.line : null, n = Math.min(l ? l.length : 0, this.alt ? x.best.show ?? 4 : x.why.show ?? 4); return n > 1 ? l.slice(0, n) : null; } // что показать кнопкой «Что дальше»: у самой ошибки — где словами не всё видно: мат, угроза и ответ соперника без причины
  told() { return this.shown === (this.alt ? 'best' : 'bad') + this.focus.ply; }
  async ahead() { // статуи сами проходят вариант, потом доска возвращается
    const x = this.focus, alt = this.alt, l = this.line(), c = new Chess(); this.shown = (alt ? 'best' : 'bad') + x.ply; for (const m of this.o.moves.slice(0, x.ply)) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    c.move({ from: l[0].slice(0, 2), to: l[0].slice(2, 4), promotion: l[0][4] }); this.run++; this.going = false; this.far = { ply: x.ply + 1, map: mapOf(c), m: null }; this.s.setPosition(this.far.map, true); this.draw(); let g = this.run;
    for (let i = 1; i < l.length; i++) {
      const u = l[i], m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), map = mapOf(c); await this.s.wait((this.a.still ? .9 : i > 1 ? .35 : .15) * this.beat); if (g !== this.run || !this.on) return;
      this.far = { ply: x.ply + i, map, m }; this.draw(); if (this.a.still) this.s.setPosition(map, true); else { if (!await this.walk(m)) return; g = this.run; } this.light();
    }
    await this.s.wait(1.6 * this.beat); if (g !== this.run || !this.on) return; this.far = null; this.run++; if (alt) { const { c: k } = this.other(x.ply, x.best.uci); this.s.setPosition(mapOf(k), true); } else { this.at = x.ply + 1; this.s.setPosition(this.maps[this.at], true); } this.draw();
  }
  next() { const now = this.focus ? this.focus.ply : this.at - 1, l = this.items.filter((x) => x !== this.focus && !this.seen.has(x.ply)); return l.find((x) => x.ply > now) || l[0] || null; } // что ещё не смотрели: сначала дальше по партии, потом пропущенное
  first() { const x = this.focus; if (x && x.t === 'bad') { if (!this.far && !this.told() && this.line()) this.ahead(); else if (this.alt) this.show(x); else this.better(); } else { const n = this.next() || this.items[0]; if (n) this.show(n); else this.close(); } }
  second() { const n = this.next(); if (n) this.show(n); else this.close(); }

  // ---------- карточка ----------
  label(ply) { const m = this.mv[ply]; return `${(ply >> 1) + 1}${m.color === 'w' ? '.' : '…'} ${this.a.san(m)}`; }
  bar() { $('#revLoad i').style.transform = `scaleX(${this.pct})`; }
  draw() {
    if (!this.on) return; const o = this.o, x = this.focus, busy = o.won !== null && !this.res && !this.fail, bad = this.items.filter((q) => q.t === 'bad'), next = this.next();
    let h = this.at ? this.label(this.at - 1) : 'Начало партии', side_ = '', t = '', A = '', B = '';
    if (x && x.t === 'bad') {
      // номер — по порядку просмотра: первой показываем самую важную, и она «1 из 3», где бы ни стояла в партии
      const l = [...this.seen].filter((p) => bad.some((q) => q.ply === p)), i = (l.includes(x.ply) ? l.indexOf(x.ply) : l.length) + 1; h = `Ошибка${side(x.side, o.mode)}${busy || bad.length < 2 ? '' : ` ${i} из ${bad.length}`}`; side_ = this.label(x.ply); t = `${x.why.text}.`; if (x.why.kind === 'edge' && /^Соперник (ответит|пойдёт)/.test(t) && !/, и /.test(t)) t = `Позиция стала хуже: ${t[0].toLowerCase()}${t.slice(1)}`; // фигур не потеряно — так и говорим, а не один ответ соперника
      if (this.res && this.res.turning && this.res.turning.ply === x.ply && !/^mate/.test(x.why.kind) && t.length < 78) t += ' Это решило партию.'; // про мат и так ясно; карточка — до трёх строк
      if (this.alt) { h = 'Лучше так'; side_ = this.best(x); t = x.best.why ? `${x.best.why.text}.` : x.before >= 60 ? 'Перевес оставался у вас.' : x.before > 40 ? 'Силы были равны.' : 'Так было бы легче держаться.'; if (o.mode === 'friend' && !x.best.why && x.before >= 60) t = `Перевес оставался у ${x.side === 'w' ? 'белых' : 'чёрных'}.`; }
      if (this.far) { h = 'Что было бы дальше'; side_ = this.far.m ? `${(this.far.ply >> 1) + 1}${this.far.m.color === 'w' ? '.' : '…'} ${this.a.san(this.far.m)}` : side_; }
      A = !this.far && !this.told() && this.line() ? 'Что дальше' : this.alt ? 'Как было' : 'Лучший ход'; B = next ? (next.t === 'good' ? 'Сильный ход' : 'Следующая') : busy ? '' : 'Готово';
    } else if (x) { h = 'Сильный ход'; side_ = this.label(x.ply); t = `${x.text}.`; B = next ? 'Следующая' : 'Готово'; }
    else if (busy) t = 'Смотрю партию. Ходы пока можно листать.';
    else if (o.won === null) { t = 'Разобрать ошибки можно, когда партия закончится.'; B = 'Вернуться к партии'; }
    else if (this.fail) { t = 'Разобрать не получилось. Закройте и попробуйте ещё раз.'; B = 'Готово'; }
    else if (!bad.length) { const u = this.res.turning; if (this.at === this.n) { h = 'Крупных ошибок нет'; t = (this.res.count ? 'Были только мелкие неточности.' : o.mode === 'friend' ? 'Обе стороны играли ровно.' : 'Вы ни разу не отдали большой перевес.') + (u && u.side !== o.me && o.mode !== 'friend' ? ` Партию решила ошибка соперника: ${this.label(u.ply)}.` : ''); } if (this.items.length) A = 'Сильный ход'; B = 'Готово'; }
    else { A = next ? (next.t === 'good' ? 'Сильный ход' : next.ply >= this.at ? 'Следующая ошибка' : 'К ошибке') : 'К первой ошибке'; }
    $('#revHead').textContent = h; $('#revSide').textContent = side_; $('#revText').textContent = t.replace(/([.!?…])\.$/, '$1'); $('#revHead').className = x && x.t === 'bad' && !this.alt && !this.far ? 'bad' : '';
    for (const [id, v] of [['#revA', A], ['#revB', B]]) { $(id).textContent = v; $(id).classList.toggle('hid', !v); } $('#revLoad').classList.toggle('hid', !busy || !!(A && B)); this.bar();
    $('#revB').classList.toggle('sec', !!A); const r = $('#revAt'); r.value = this.at; r.setAttribute('aria-valuetext', this.at ? this.label(this.at - 1) : 'начало'); $('#revPrev').disabled = !this.at && !this.alt && !this.far; $('#revNext').disabled = this.at === this.n;
    $('#revTicks').innerHTML = this.items.map((q) => `<i class="${q.t}${q === x ? ' on' : ''}" style="left:${(q.ply + 1) / this.n * 100}%"></i>`).join('');
    this.light();
  }
  other(ply, u) { const c = new Chess(); for (const m of [...this.o.moves.slice(0, ply), u]) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); return { c, m: c.history({ verbose: true }).at(-1) }; } // ход, которого в партии не было
  best(x) { const { m } = this.other(x.ply, x.best.uci); return `${(x.ply >> 1) + 1}${m.color === 'w' ? '.' : '…'} ${this.a.san(m)}`; }
  light() { // что подсветить: ход, о ком речь и кто бьёт
    const x = this.focus, l = [], w = x && (this.alt ? null : x.why), last = this.at && !this.alt ? this.mv[this.at - 1] : null; let a = null;
    const count = (kind, list) => { for (const q of list || []) if (this.maps[this.at][q] && !l.some((m) => m[1] === q && m[0] !== 'last')) l.push([kind, q]); }; // «бьют двое, защищает один»: синим — фигуры того, кто ошибся, красным — против него
    if (this.far) { if (this.far.m) l.push(['last', this.far.m.from], ['last', this.far.m.to]); }
    else if (this.alt) { const u = x.best.uci; l.push(['best', u.slice(0, 2)], ['best', u.slice(2, 4)]); a = ['best', u.slice(0, 2), u.slice(2, 4)]; }
    else {
      const before = w && w.on === 'before' && this.at === x.ply, after = w && w.on !== 'before' && this.at === x.ply + 1 && x.t === 'bad';
      if (last && !before) l.push(['last', last.from], ['last', last.to]);
      if (before) { for (const q of w.squares || []) if (!(w.guards || []).includes(q)) l.push(['best', q]); count('best', w.hits); count('check', w.guards); if (w.by && w.from && w.by !== w.from) a = ['best', w.by, w.from]; }
      if (after && w.kind === 'edge') { const u = x.line && x.line[1]; if (u) a = ['bad', u.slice(0, 2), u.slice(2, 4)]; }
      else if (after) { for (const q of w.squares || []) if (q !== w.by && this.maps[this.at][q] && !(w.guards || []).includes(q)) l.push(['check', q]); count('check', w.hits); count('best', w.guards); if (w.by && w.from && w.by !== w.from && this.maps[this.at][w.by]) a = ['bad', w.by, w.from]; }
    }
    if (this.going && !this.alt && !this.far) { a = null; l.splice(0, l.length, ...l.filter((m) => m[0] === 'last')); } this.s.setMarks(l); this.arrow(a); // пока статуя идёт, красного ещё нет: сначала ход, потом чем он плох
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
