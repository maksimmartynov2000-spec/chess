// Звуковая дорожка к ролику: node mix.js <корень> <журнал sound.json из rec.js> <куда.wav> — тем же js/sound.js, что и в приложении, с факелами
//   node mix.js <корень> music <куда.wav>          — мелодия целиком, один круг с хвостом
//   node mix.js <корень> list <куда.wav> имя,имя,… — образцы подряд, через паузу (имена — события js/sound.js: hit:k, wake:q:b …)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [, , root, src, out, names] = process.argv, ROOT = path.resolve(root);
const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (q.url === '/') { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end('<!doctype html>'); } if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': 'text/javascript' }); s.end(fs.readFileSync(f)); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  const job = src === 'music' ? { music: true } : src === 'list' ? { log: names.split(',').map((n, i) => { const [w, k = 'q', s = 'w', a = '1'] = n.split(':'); return [.4 + i * 2.6, w, k, +a, 1, 0, s]; }), sec: names.split(',').length * 2.6 + 3, quiet: true } : JSON.parse(fs.readFileSync(src));
  const pcm = await p.evaluate(async (job) => {
    const { LIST, make, SR } = await import('/js/foley.js'), { Sound } = await import('/js/sound.js'), { NOTES, LONG } = await import('/js/music.js'); let seed = 7; Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const sec = job.music ? LONG + 5 : job.sec, c = new OfflineAudioContext(2, Math.ceil(sec * SR), SR), s = new Sound(); s.on = !job.music; s.music = !!job.music; for (const n in LIST) { s.raw[n] = []; for (let v = 0; v < LIST[n][0]; v++) s.raw[n][v] = make(n, v); }
    s.wire(c); if (job.music) for (const n of NOTES) { s.clock = 0; s.note(n, n.t + .3); } else { if (!job.quiet) { s.air(); s.fire.g.gain.cancelScheduledValues(0); s.fire.g.gain.value = .15; } for (const [t, ...a] of job.log) { s.clock = t; s.play(...a); } }
    const r = await c.startRendering(), L = r.getChannelData(0), R = r.getChannelData(1), o = new Int16Array(L.length * 2); for (let i = 0; i < L.length; i++) { o[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; o[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    const u = new Uint8Array(o.buffer); let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t);
  }, job);
  const d = Buffer.from(pcm, 'base64'), h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
  fs.writeFileSync(out, Buffer.concat([h, d])); console.log(path.basename(out), (d.length / 176400).toFixed(1), 'с'); await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
