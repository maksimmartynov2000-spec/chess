// Подставной сервер игры на двух экранах — для проверок. Своя короткая запись того, как отвечает настоящий: игроки, очередь, номера ходов. Данные — в памяти, настоящий адрес не трогается.
//   import { start } from './two-mock.mjs': const s = await start(); s.url; s.skip(мс) — время вперёд; s.fail = 'net' | 'busy' | 'often' | 'lost' | null; s.open = false; s.log — что спрашивали; await s.close()
//   node tools/two-mock.mjs 8788 — отдельно
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const TIME = 600e3, TRIES = 5, other = (c) => (c === 'w' ? 'b' : 'w');
class No extends Error { constructor(status, error, more = {}) { super(error); Object.assign(this, { status, error, more }); } }

function make(now) {
  let pairs = [], id = 0, bad = [];
  const pairOf = (k) => pairs.find((p) => (p.a === k || p.b === k) && (p.st === 2 || p.till > now())), last = (p) => p.games.at(-1) || null, side = (k, p, g) => ((p.a === k) === (g.white === 'a') ? 'w' : 'b');
  const view = (k) => {
    const p = pairOf(k); if (!p) return { state: 'none', tag: 'none' };
    if (p.st < 2) { const state = p.st ? (p.a === k ? 'asked' : 'wait') : 'open'; return { state, tag: state + '.' + p.id, left: Math.ceil((p.till - now()) / 1000), ...(p.st ? {} : { pin: p.pin }) }; }
    const g = last(p); if (!g) return { state: 'friends', tag: 'friends.' + p.id, game: null };
    return { state: 'friends', tag: `friends.${p.id}.${g.no}.${g.rev}`, game: { no: g.no, you: side(k, p, g), n: g.moves.length, moves: [...g.moves], offer: g.offer, over: g.over, why: g.why } };
  };
  const stale = (k, e = 'state') => { throw new No(409, e, view(k)); }, friends = (k) => { const p = pairOf(k); if (!p || p.st < 2) stale(k, 'pair'); return p; };
  const playing = (b) => { const p = friends(b.key), g = last(p); if (!Number.isSafeInteger(b.game)) throw new No(400, 'game'); if (!g || g.no !== b.game) stale(b.key); return { g, me: side(b.key, p, g) }; };
  const put = (g, set) => Object.assign(g, set, { rev: g.rev + 1 }), back = (g, c) => { const k = (g.moves.length % 2 ? 'b' : 'w') === c ? 2 : 1; return g.moves.length >= k ? k : 0; }, cut = (g, k) => put(g, { moves: g.moves.slice(0, g.moves.length - k), offer: null, over: null, why: null });
  const acts = {
    state() {},
    invite(b) { const p = pairOf(b.key); if (p) { if (p.st) stale(b.key); return; } pairs.push({ id: ++id, a: b.key, b: null, st: 0, till: now() + TIME, pin: String(100000 + ((id * 48271) % 900000)), games: [] }); },
    join(b) {
      if (!/^\d{6}$/.test(b.pin)) throw new No(400, 'pin'); const p = pairOf(b.key); if (p && p.st) { if (p.st === 1 && p.b === b.key) return; stale(b.key); }
      bad = bad.filter((t) => t > now() - TIME); if (bad.length >= TRIES) throw new No(429, 'tries', { wait: 600 }); const q = pairs.find((x) => x.pin === b.pin && !x.st && x.till > now() && x.a !== b.key); if (!q) { bad.push(now()); throw new No(404, 'pin'); }
      pairs = pairs.filter((x) => x.st === 2 || x === q || (x.a !== b.key && x.b !== b.key)); Object.assign(q, { b: b.key, st: 1, pin: null, till: now() + TIME });
    },
    confirm(b) { const p = pairOf(b.key); if (!p || p.a !== b.key || p.st !== 1) { if (p && p.st === 2 && b.yes) return; stale(b.key); } if (b.yes) p.st = 2; else pairs = pairs.filter((x) => x !== p); },
    start(b) { const p = friends(b.key), g = last(p); if ((g ? g.no : 0) !== b.after || (g && !g.over)) stale(b.key); p.games.push({ no: b.after + 1, white: (b.white === 'me') === (p.a === b.key) ? 'a' : 'b', moves: [], offer: null, over: null, why: null, rev: 0 }); },
    move(b) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(b.move)) throw new No(400, 'move'); if (b.end !== undefined && !['mate', 'draw'].includes(b.end)) throw new No(400, 'end');
      const { g, me } = playing(b), mine = (b.n % 2 ? 'b' : 'w') === me; if (mine && b.n === g.moves.length - 1 && g.moves[b.n] === b.move) return; if (!mine || b.n !== g.moves.length || g.over) stale(b.key);
      put(g, { moves: [...g.moves, b.move], offer: null, over: b.end === 'mate' ? me : b.end === 'draw' ? 'd' : null, why: b.end || null });
    },
    refuse(b) { const { g, me } = playing(b); if (b.n !== g.moves.length || !b.n || (b.n % 2 ? 'w' : 'b') === me || g.why === 'resign' || g.why === 'agree') stale(b.key); cut(g, 1); },
    offer(b) { const { g, me } = playing(b); if (g.offer && g.offer.from === me && g.offer.what === b.what) return; if (b.tag !== view(b.key).tag || g.over || g.offer || (b.what === 'undo' && !back(g, me))) stale(b.key); put(g, { offer: { from: me, what: b.what } }); },
    answer(b) { const { g, me } = playing(b); if (b.tag !== view(b.key).tag || g.over || !g.offer || g.offer.from === me) stale(b.key); if (!b.yes) put(g, { offer: null }); else if (g.offer.what === 'draw') put(g, { offer: null, over: 'd', why: 'agree' }); else cut(g, back(g, g.offer.from)); },
    resign(b) { const { g, me } = playing(b); if (g.over) { if (g.why === 'resign' && g.over !== me) return; stale(b.key); } put(g, { offer: null, over: other(me), why: 'resign' }); },
    leave(b) { const p = pairOf(b.key); if (p) pairs = pairs.filter((x) => x !== p); },
  };
  return (b) => { if (!/^[a-z0-9]{32}$/.test(b.key)) throw new No(400, 'key'); if (!Object.hasOwn(acts, b.do)) throw new No(400, 'do'); acts[b.do](b); const v = view(b.key); return b.do === 'state' && b.tag === v.tag ? { ok: 1, same: 1, tag: v.tag } : { ok: 1, ...v }; };
}

export async function start(port = 0) {
  let shift = 0; const s = { fail: null, open: true, log: [] }, act = make(() => Date.now() + shift);
  const srv = http.createServer(async (q, r) => {
    let text = ''; for await (const c of q) text += c; const head = { 'Access-Control-Allow-Origin': q.headers.origin || '*', 'Content-Type': 'application/json' }, send = (k, o) => { r.writeHead(k, head); r.end(JSON.stringify(o)); };
    const b = JSON.parse(text || '{}'); s.log.push(b); if (s.fail === 'net') return q.socket.destroy(); if (s.fail === 'busy') return send(503, { ok: 0, error: 'busy' }); if (s.fail === 'often') return send(429, { ok: 0, error: 'often', wait: 60 }); if (!s.open) return send(503, { ok: 0, error: 'closed', wait: 3600 });
    let k = 200, o; try { o = act(b); } catch (e) { if (!(e instanceof No)) throw e; k = e.status; o = { ok: 0, error: e.error, ...e.more }; } if (s.fail === 'lost') return q.socket.destroy(); return send(k, o); // lost — сделал, а ответ потерялся
  });
  await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
  return Object.assign(s, { url: `http://127.0.0.1:${srv.address().port}/v1/chess`, skip: (ms) => { shift += ms; }, close: () => new Promise((ok) => { srv.close(ok); srv.closeAllConnections(); }) });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log('Подставной сервер: ' + (await start(+process.argv[2] || 8788)).url);
