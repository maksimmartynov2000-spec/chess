// Звук камня: всё синтезируется на лету, файлов нет.
const M = { p: .55, n: .85, b: .75, r: 1.15, q: 1, k: 1.2 }; // «вес» фигуры

export class Sound {
  constructor() { this.on = true; this.ctx = null; this.busyTill = 0; this.clat = 0; }

  // Звук на iPhone включается только из касания
  unlock() {
    if (!this.on) return;
    if (!this.ctx) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      const c = this.ctx = new A();
      this.out = c.createGain(); this.out.gain.value = .8;
      const lim = c.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 8;
      this.out.connect(lim); lim.connect(c.destination);
      // эхо большого зала
      const len = c.sampleRate * 1.9 | 0, ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let i = 0; i < len; i++) { const t = i / len; y += ((Math.random() * 2 - 1) - y) * (.55 - .42 * t); d[i] = y * (1 - t) ** 3.2; } }
      this.rev = c.createConvolver(); this.rev.buffer = ir; const w = c.createGain(); w.gain.value = .34; this.rev.connect(w); w.connect(this.out);
      // запас шума: ровный и «зернистый» — камень о камень
      const n = c.sampleRate * 2, mk = (f) => { const b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); f(d, c.sampleRate); return b; };
      this.white = mk((d) => { for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; });
      this.grain = mk((d, sr) => {
        let e = 0, lp = 0; for (let i = 0; i < n; i++) { if (Math.random() < 260 / sr) e = Math.max(e, .3 + Math.random() * .7); e *= .9975; lp += ((Math.random() * 2 - 1) - lp) * .32; d[i] = lp * (.22 + e); }
        const k = sr * .05 | 0; for (let i = 0; i < k; i++) { const a = i / k; d[i] = d[i] * a + d[n - k + i] * (1 - a); }
      });
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
  sleep() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  get playing() { return !!this.ctx && this.ctx.currentTime < this.busyTill; }

  node(src, type, f, q, peak, a, d, t0 = 0, wet = 1) {
    const c = this.ctx, t = c.currentTime + t0, fl = c.createBiquadFilter(), g = c.createGain();
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, .0002), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d);
    src.connect(fl); fl.connect(g); g.connect(this.out); if (wet) g.connect(this.rev);
    src.start(t, src.buffer ? Math.random() * 1.2 : undefined); src.stop(t + a + d + .02);
    this.busyTill = Math.max(this.busyTill, t + a + d); return { fl, g, t };
  }
  noise(b, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; return s; }
  thump(f, peak, d, t0 = 0) {
    const c = this.ctx, o = c.createOscillator(), t = c.currentTime + t0; o.type = 'sine'; o.frequency.setValueAtTime(f * 2.1, t); o.frequency.exponentialRampToValueAtTime(f, t + .06); o.frequency.exponentialRampToValueAtTime(f * .6, t + d);
    this.node(o, 'lowpass', 400, .3, peak, .004, d, t0, .5);
  }

  play(what, kind, a = 1, vol = 1) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return;
    const m = M[kind] || 1;
    switch (what) {
      case 'slide': { // камень едет по камню
        const d = a, g1 = this.node(this.noise(this.grain, .8 / Math.sqrt(m)), 'bandpass', 420 / m, .8, .5 * vol, d * .22, d * .85);
        g1.fl.frequency.linearRampToValueAtTime(640 / m, g1.t + d * .5); g1.fl.frequency.linearRampToValueAtTime(330 / m, g1.t + d);
        this.node(this.noise(this.grain, .42), 'lowpass', 150, .7, .75 * vol * m, d * .2, d * .85);
        break; }
      case 'stop': this.thump(62 / m, .5 * m, .2); this.node(this.noise(this.white), 'bandpass', 900 / m, 1.1, .11, .002, .07); break;
      case 'step': this.thump(80 / m, .4 * m, .13); this.node(this.noise(this.white), 'bandpass', 1300 / m, 1.4, .14, .002, .05); break;
      case 'jump': this.node(this.noise(this.grain, 1.2), 'bandpass', 700, .7, .3, .01, .22); this.node(this.noise(this.white), 'bandpass', 380, .6, .05, .16, .35); break;
      case 'land': this.thump(46 / m, .95 * m, .42); this.node(this.noise(this.grain, .9), 'lowpass', 900, .5, .5, .003, .3); break;
      case 'break': { // удар, треск, осыпь
        this.thump(38 / m, 1.15 * m * a, .6); this.thump(95 / m, .6, .16);
        this.node(this.noise(this.white), 'lowpass', 3600, .4, .75 * a, .001, .11);
        this.node(this.noise(this.white), 'bandpass', 1500 / m, .7, .5 * a, .002, .3);
        this.node(this.noise(this.grain, 1.5), 'bandpass', 1100 / m, .5, .85 * a, .01, .8);
        this.node(this.noise(this.grain, .6), 'lowpass', 260, .5, .8 * a, .02, 1.1);
        for (let i = 0; i < 9; i++) this.click(.18 + Math.random() ** .8 * 1.1, .16 * Math.random() + .04);
        break; }
      case 'clatter': { const now = this.ctx.currentTime; if (now - this.clat < .035) return; this.clat = now; this.click(0, .05 + .24 * a, 1 - .5 * a); if (a > .35) this.thump(90, .35 * a, .1); break; }
      case 'magic': this.node(this.noise(this.grain, .5), 'lowpass', 300, .6, .7, .3, .9); [196, 293.7, 392, 587.3].forEach((f, i) => { const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; this.node(o, 'lowpass', 2400, .2, .055, .4 + i * .12, 1.5, i * .1); }); break;
      case 'check': [98, 146.8, 233].forEach((f, i) => { const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; this.node(o, 'lowpass', 900, .3, .16 / (i + 1), .006, 1.3); }); break; // дальний колокол
      case 'end': [65.4, 98, 130.8, 196, 311].forEach((f, i) => { const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; this.node(o, 'lowpass', 1100, .3, .2 / (i * .6 + 1), .01, 3.2, i * .02); }); break;
      case 'tap': this.node(this.noise(this.white), 'bandpass', 2100, 2.5, .08, .001, .035, 0, 0); break;
      default:
    }
  }
  click(t0, v, pitch = 1) { this.node(this.noise(this.white), 'bandpass', (1300 + Math.random() * 2600) * pitch, 5, v * 1.6, .001, .02 + Math.random() * .05, t0); }
}
