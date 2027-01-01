// Звук: когда, что и как громко. Сами звуки считает js/foley.js при запуске, в отдельном потоке; файлов нет.
// Две дорожки: звуки (бой, доска, факелы) и музыка. Играет и в приложении, и в роликах: туда вместо живого подаётся расчётный контекст.
import { SR, LIST, make } from './foley.js';
import { NOTES, LONG } from './music.js';

const BIG = { p: 0, b: .3, n: .5, q: .55, r: .85, k: 1 }; // тяжесть статуи
const SZ = { p: 'S', b: 'M', n: 'M', q: 'M', r: 'L', k: 'L' };
const PEAK = { p: .22, n: .30, b: .26, r: .28, q: .24, k: .44 }; // на какой секунде взмаха оружие быстрее всего (js/foley.js, swing…)
const RAISE = 1.2; // сколько в звуке превращения копится свет до раскола
const WET = .42, SOFT = .17, FIRE = .15; // эхо, громкость музыки и факелов
const lerp = (a, b, t) => a + (b - a) * t, rnd = (a) => 1 + (Math.random() * 2 - 1) * a;

export class Sound {
  constructor(ctx = null) { this.on = true; this.music = false; this.calm = false; this.ctx = null; this.busyTill = 0; this.clat = this.clock = 0; this.raw = {}; this.ready = {}; this.last = {}; this.live = new Set(); this.fire = null; this.tune = null; if (ctx) this.wire(ctx); }

  // ---------- включить и выключить ----------
  // Посчитать звуки заранее, пока человек смотрит на доску
  load() {
    if (this.loading) return; const put = (e) => { if (e.data) this.put(...e.data); else this.full = true; };
    const slow = async () => { for (const n in LIST) for (let v = 0; v < LIST[n][0]; v++) if (!(this.raw[n] || [])[v] && !(this.ready[n] || [])[v]) { this.put(n, v, make(n, v)); await new Promise((r) => setTimeout(r, 12)); } this.full = true; }; // нет отдельного потока — понемногу здесь
    this.loading = true; try { const w = new Worker(new URL('./foley.js', import.meta.url), { type: 'module' }); w.onmessage = put; w.onerror = (e) => { e.preventDefault(); if (!this.full) slow(); }; } catch (e) { slow(); }
  }
  put(n, v, x) { (this.raw[n] || (this.raw[n] = []))[v] = x; if (n.startsWith('fire')) this.air(); if (n === 'hall' && this.ctx) this.room(); }
  get wanted() { return this.on || this.music; }

  // Звук на iPhone включается только из касания
  unlock() {
    if (!this.wanted) { this.sleep(); return; }
    this.load();
    if (!this.ctx) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) { /* старый Safari */ } // не прерывать музыку человека и слушаться беззвучного режима
      this.wire(new A());
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    this.set();
  }
  // Настройки поменялись
  set() { if (!this.ctx) return; const t = this.now; const to = (g, v, k) => g.gain.setTargetAtTime(v, t, k); to(this.fx, this.on ? 1 : 0, .05); to(this.wetFx, this.on ? WET : 0, .05); to(this.mus, this.music ? SOFT : 0, .25); to(this.wetMus, this.music ? SOFT : 0, .25); this.air(); this.song(); }
  sleep() { clearInterval(this.timer); this.timer = 0; if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  // Звучит ли что-то, что жаль оборвать. Факелы и музыка не в счёт: они звучат всегда
  get playing() { return !!this.ctx && this.ctx.state === 'running' && this.ctx.currentTime < this.busyTill; }
  get now() { return Math.max(this.ctx.currentTime, this.clock); }

  wire(c) {
    this.ctx = c; const g = (v, to) => { const n = c.createGain(); n.gain.value = v; n.connect(to); return n; };
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = .002; lim.release.value = .16; lim.connect(c.destination);
    this.out = g(.62, lim); this.fx = g(this.on ? 1 : 0, this.out); this.back = g(1, this.out); this.amb = g(1, this.back); this.mus = g(this.music ? SOFT : 0, this.back); // back — то, что отступает на время удара
    this.rev = c.createConvolver(); this.rev.normalize = false; this.wetFx = g(WET, this.rev); this.wetMus = g(this.music ? SOFT : 0, this.rev); this.rev.connect(this.out); this.room();
  }
  room() { // эхо зала, своё для каждого уха. Частота обязана совпасть с контекстом (на iPhone 48 кГц), иначе браузер откажет: пересчитываем
    if (this.rev.buffer || !this.raw.hall || !this.raw.hall[1]) return; const to = this.ctx.sampleRate, k = SR / to, L = this.raw.hall, n = Math.floor((L[0].length - 1) / k), b = this.ctx.createBuffer(2, n, to);
    for (let c = 0; c < 2; c++) { const x = L[c], y = b.getChannelData(c); for (let i = 0; i < n; i++) { const p = i * k, j = p | 0; y[i] = (x[j] + (x[j + 1] - x[j]) * (p - j)) * k; } } this.rev.buffer = b;
  }
  buf(n, v) { const L = this.ready[n] || (this.ready[n] = []); if (!L[v]) { const x = (this.raw[n] || [])[v]; if (!x) return null; const b = this.ctx.createBuffer(1, x.length, SR); b.getChannelData(0).set(x); L[v] = b; this.raw[n][v] = null; } return L[v]; }

  // ---------- один звук ----------
  // rate — выше или ниже, after — через сколько, skip — с какой секунды образца, wet — сколько эха, cut — можно ли оборвать, sec — крутить по кругу столько секунд
  one(name, { vol = 1, rate = 1, after = 0, skip = 0, wet = 1, pan = 0, cut = false, sec = 0, bus = this.fx, send = this.wetFx } = {}) {
    const have = Math.max((this.raw[name] || []).length, (this.ready[name] || []).length); if (!have) return null; // ещё не посчитан
    let v = Math.floor(Math.random() * have); if (have > 1 && v === this.last[name]) v = (v + 1) % have; this.last[name] = v; const b = this.buf(name, v); if (!b) return null; // дважды подряд один вариант не звучит
    const c = this.ctx, t = this.now + after, s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; s.connect(g); let end = g;
    if (pan && c.createStereoPanner) { end = c.createStereoPanner(); end.pan.value = pan; g.connect(end); }
    end.connect(bus); if (wet) { const w = c.createGain(); w.gain.value = wet; end.connect(w); w.connect(send); }
    const len = sec || (b.length / SR - skip) / rate; if (skip) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .03); } else g.gain.setValueAtTime(vol, t);
    if (sec) { s.loop = true; s.start(t, Math.random() * b.duration); s.stop(t + sec + .05); } else s.start(t, skip);
    if (bus === this.fx) this.busyTill = Math.max(this.busyTill, t + Math.min(len, 2.5));
    if (cut) { const o = { g, s, end: t + len }; for (const q of this.live) if (q.end < this.now) this.live.delete(q); this.live.add(o); }
    return { s, g, t, len };
  }
  // Камень едет по камню: громкость и высота идут за скоростью — тронулся, разогнался, остановился
  drag(name, sec, vol, rate, pan, wet = .6) {
    if (sec < .05) return; const x = this.one(name, { vol: 0, rate, sec, pan, wet, cut: true }); if (!x) return; const { s, g, t } = x, p = s.playbackRate;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * .7, t + sec * .12); g.gain.linearRampToValueAtTime(vol, t + sec * .45); g.gain.linearRampToValueAtTime(vol * .6, t + sec * .82); g.gain.linearRampToValueAtTime(0, t + sec);
    p.setValueAtTime(rate * .74, t); p.linearRampToValueAtTime(rate * 1.08, t + sec * .42); p.linearRampToValueAtTime(rate * .70, t + sec);
  }
  // Показ пропустили: всё длинное быстро стихает — с той громкости, что была, без щелчка
  cut() { if (!this.ctx) return; const t = this.now; for (const { g, s, end } of this.live) if (end > t) { const p = g.gain; if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t); else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); } p.setTargetAtTime(0, t, .03); try { s.stop(t + .2); } catch (e) { /* уже стоит */ } } this.live.clear(); this.busyTill = Math.min(this.busyTill, t + .3); }
  // Удар: факелы и музыка на миг отступают
  duck(k, sec) { const g = this.back.gain, t = this.now; g.cancelScheduledValues(t); g.setTargetAtTime(k, t, .02); g.setTargetAtTime(1, t + sec, .5); }

  // ---------- что случилось ----------
  // kind — чья фигура, a — сила или длительность, vol — громче или тише, pan — где на экране, side — сторона
  play(what, kind = 'q', a = 1, vol = 1, pan = 0, side = 'w') {
    if (what === 'cut') { this.cut(); return; }
    if (!this.on || !this.ctx || (this.ctx.state !== 'running' && !this.clock)) return;
    const m = BIG[kind] ?? .5, z = SZ[kind] || 'M', big = m > .4, S = (n, vol_, o) => this.one(n, { vol: vol_ * vol, pan, ...o });
    switch (what) {
      case 'slide': this.drag(big ? 'grindL' : 'grindS', a, .30 * vol, lerp(1.12, .84, m) * rnd(.04), pan); break;
      case 'turn': this.drag(big ? 'turnL' : 'turnS', a, .62 * vol, lerp(1.10, .86, m) * rnd(.04), pan, .8); break;
      case 'creak': this.drag('turnS', a, .30 * vol, lerp(1.25, .9, m) * rnd(.05), pan, .8); break;
      case 'stop': S(big ? 'setL' : 'setS', lerp(.32, .42, m), { rate: lerp(1.08, .9, m) * rnd(.03), wet: .7 }); break;
      case 'step': S('setS', .5, { rate: lerp(1.1, .85, m) * rnd(.03), wet: .6 }); break;
      case 'jump': S('jump', .33, { rate: rnd(.04) }); break;
      case 'land': S('slam', lerp(.46, .66, m), { rate: lerp(1.1, .9, m) * rnd(.03) }); break;
      // статуя ожила: a — длительность пробуждения. Жертву слышно тише и выше: это она заметила
      case 'wake': S(side === 'b' ? 'wakeB' : 'wakeW', .22, { rate: lerp(1.16, .88, m), wet: .9, cut: true }); S('dust', .12, { after: .08, rate: rnd(.08), wet: .5, cut: true }); break;
      case 'notice': S(side === 'b' ? 'wakeB' : 'wakeW', .12, { rate: lerp(1.42, 1.16, m), wet: 1, cut: true }); break;
      case 'kindle': S('gust', .14, { rate: rnd(.08), wet: 1, cut: true }); break; // вспыхнули факелы
      case 'snort': S('snort', .33, { rate: rnd(.05), wet: .7, cut: true }); break;
      // взмах: a — через сколько секунд оружие коснётся; свист громче всего именно тогда
      case 'swing': { const r = rnd(.03), p = PEAK[kind] / r; S('swing' + kind.toUpperCase(), .27, { rate: r, after: Math.max(0, a - p), skip: Math.max(0, p - a) * r, wet: .6, cut: true }); break; }
      case 'hit': S('hit' + kind.toUpperCase(), kind === 'k' || kind === 'r' ? 1 : .92, { rate: rnd(.025), wet: 1.1 }); this.duck(.35, .7); break;
      case 'break': /* чуть позже удара: сначала слышно оружие, потом треск */ S('crack' + z, .72 * Math.min(1.1, a), { rate: rnd(.04), after: .07 }); this.duck(.35, .7); break;
      case 'quake': S('boom', lerp(.34, .52, m) * Math.min(1.1, a), { rate: lerp(1.12, .92, m) * rnd(.03), wet: 1.1 }); break; // от удара загудел пол
      case 'fall': S('fall' + z, .42, { rate: rnd(.05), wet: .8 }); break; // первые обломки долетели до пола
      case 'clatter': { const t = this.now; if (t - this.clat < .030) return; this.clat = t; S(a > .55 ? 'chipL' : a > .22 ? 'chipM' : 'chipS', .12 + .48 * a, { rate: rnd(.12), wet: .7 }); break; }
      case 'shove': S(a > .5 ? 'chipL' : 'chipM', .07 + .20 * a, { rate: .86 * rnd(.10), wet: .6 }); break; // постамент отодвинул обломок
      case 'crush': S('dust', .10 + .14 * a, { rate: lerp(1.3, .95, a) * rnd(.08), wet: .5 }); S('chipS', .10 + .22 * a, { rate: .8 * rnd(.10), wet: .5 }); break; // раздавил в пыль
      case 'magic': S('magic', .40, { skip: Math.max(0, RAISE - a), after: Math.max(0, a - RAISE), cut: true }); break; // a — через сколько пешка расколется
      case 'rise': S('rise', .23, { wet: 1.2 }); this.drag('grindL', a, .24 * vol, .8, pan); break;
      case 'gather': this.drag('turnL', a, .22 * vol, .82 * rnd(.03), pan, .8); S('dust', .12, { rate: .8 * rnd(.06), wet: .6 }); break; // павший король собирается: куски сдвинулись с пола
      case 'seat': S(a > .5 ? 'chipM' : 'chipS', .08 + .10 * a, { rate: .84 * rnd(.10), wet: .5 }); break; // кусок встал на место
      case 'muster': this.drag('grindL', a, .17 * vol, .78, pan); break; // остальные поднимаются из пола, все разом
      case 'ring': S('crown', .05 + .17 * a, { rate: rnd(.08) * (1 + .12 * (1 - a)), wet: .9, cut: true }); if (a > .5) S('chipS', .10, { rate: .9 * rnd(.06), wet: .5 }); break; // корона павшего короля: прыгает, катится, ложится
      case 'hail': this.drag('turnL', .55, .16 * vol, .9 * rnd(.03), 0, .8); S('hail', .14, { pan: 0, wet: 1, cut: true }); break; // строй победителей поднял оружие
      case 'check': S('check', .48, { pan: 0 }); this.duck(.3, 1); break;
      case 'mate': S('mate', .50, { pan: 0 }); this.duck(.2, 2.5); break;
      case 'dim': S('dim', .17, { cut: true }); break;
      case 'tip': S('tip', .42, { cut: true }); break;
      case 'doom': S('doom', .40, { pan: 0 }); this.duck(.12, 3.5); break;
      case 'end': S('end', .31, { pan: 0 }); break;
      case 'tap': S('tap', .30, { rate: rnd(.06), wet: .3 }); break;
      default:
    }
  }

  // ---------- факелы ----------
  // Потрескивают слева и справа; в экономном режиме молчат
  air() {
    if (!this.ctx) return; const go = this.on && !this.calm;
    if (!go && this.fire) { const { l, g } = this.fire, t = this.now; g.gain.setTargetAtTime(0, t, .3); l.forEach((s) => s.stop(t + 2)); this.fire = null; }
    if (!go || this.fire) return; const L = ['fireA', 'fireB'].map((n) => this.buf(n, 0)); if (!L[0] || !L[1]) return;
    const g = this.ctx.createGain(), t = this.now; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(FIRE, t + 2.5); g.connect(this.amb);
    const l = L.map((b, i) => { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; let e = s; if (this.ctx.createStereoPanner) { e = this.ctx.createStereoPanner(); e.pan.value = i ? .7 : -.7; s.connect(e); } e.connect(g); s.start(t, Math.random() * b.duration); return s; }); this.fire = { l, g };
  }

  // ---------- музыка ----------
  // Ноты ставятся на пару секунд вперёд; приложение свернули — часы звука стоят, и мелодия продолжится с того же места
  song() {
    if (!this.music) { clearInterval(this.timer); this.timer = 0; this.tune = null; return; }
    const ahead = () => { const T = this.tune; if (!T || !this.raw.breath) return; for (;;) { const n = NOTES[T.i], t = T.t0 + n.t; if (t > this.now + 2.2) break; this.note(n, t); if (++T.i === NOTES.length) { T.i = 0; T.t0 += LONG; } } };
    if (!this.tune) this.tune = { t0: this.now + .6, i: 0 }; if (!this.timer) this.timer = setInterval(ahead, 600); ahead();
  }
  note(n, t) {
    const x = this.one(n.name, { vol: n.sec ? 0 : n.vol, rate: n.rate, after: Math.max(0, t - this.now), pan: n.pan, wet: n.sec ? .5 : .8, sec: n.sec ? n.sec + 1.6 : 0, bus: this.mus, send: this.wetMus }); if (!x || !n.sec) return;
    const g = x.g.gain; g.setValueAtTime(0, x.t); g.linearRampToValueAtTime(n.vol, x.t + 1.6); g.setValueAtTime(n.vol, x.t + n.sec); g.linearRampToValueAtTime(0, x.t + n.sec + 1.6); // соседние такты перетекают
  }
}
