// Сцена: камера, фигуры на доске, движение и разрушение. О правилах шахмат ничего не знает.
import * as T from '../lib/three.js';
import { loadPieces, shared, own, raw, LETTER, GROW } from './stone.js';
import { buildHall, makeEnv, soft, FLOOR, EDGE, NUMS } from './hall.js';
import { drawIcon, drawSign, SIGN } from './icons.js';
import { Film, GLIMPSE, skull } from './film.js';
import { Rubble, Gather, Crown, CLOSE, warm, waist, wide, ground } from './rubble.js';
import { Heft, HEFT } from './heft.js';
import { Prep } from './prep.js';
import { Pace, RUNGS } from './pace.js';

const { Vector3: V3, Quaternion: Q4 } = T;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t), easeOut = (t) => 1 - (1 - t) ** 3, easeIn = (t) => t * t * t;
export const at = (sq) => new V3(sq.charCodeAt(0) - 97 - 3.5, 0, 4.5 - Number(sq[1]));
export const squareAt = (x, z) => { const f = Math.floor(x + 4), r = Math.floor(4 - z); return f < 0 || f > 7 || r < 0 || r > 7 ? null : 'abcdefgh'[f] + (r + 1); };
const GRITS = 150, CRUMB = { w: 0xc9b592, b: 0x5b6573 }; // крошек сразу и цвет крошки: тот же, что у излома
const UP = new V3(0, 1, 0), FOV_HALL = 34, FOV_TOP = 11, FAR = 36, FAR_TALL = 47; // FAR — откуда смотрим во время игры: издалека дальний ряд почти не меньше ближнего. На стоящем телефоне — ещё дальше: там важна каждая точка ширины
const POL_MIN = .02, POL_MAX = 1.47, POL_TOP = .02, LOW = .9; // LOW — ниже доску уже не прочесть: полюбовались, отпустили — вид пружинит сюда
const HOME = .40, BADGE = HOME - .06, GLASS = .6; // HOME — наклон обычного вида; BADGE — отсюда начинаются жетоны вида сверху; GLASS — насколько просвечивает тот, кто закрыл ход

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Упрощённая модель для тени лежит в той же геометрии после основной: в проход теней идёт только она.
// Лишних вызовов отрисовки нет, на экране её не видно
function lighter(K) {
  const a = K.body, b = K.shadow; if (!b) return;
  const n = a.attributes.position.count, i = a.index.count, all = n + b.attributes.position.count;
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['bend', 4], ['bend2', 4], ['tip', 1]]) {
    if (!a.attributes[name]) continue;
    const x = a.attributes[name], y = b.attributes[name], c = new x.array.constructor(all * size); c.set(x.array); if (y) c.set(y.array, n * size);
    a.setAttribute(name, new T.BufferAttribute(c, size, x.normalized));
  }
  const ix = new (all > 65535 ? Uint32Array : Uint16Array)(i + b.index.count); ix.set(a.index.array); for (let k = 0; k < b.index.count; k++) ix[i + k] = b.index.array[k] + n;
  a.setIndex(new T.BufferAttribute(ix, 1)); a.setDrawRange(0, i); K.cast = [i, b.index.count]; K.shadow = null;
  K.n = n; // дальше этой вершины — тень
  if (K.bend) { K.swing = { w: {}, b: {} }; const q = K.bend.A[K.bend.id.pitch]; K.bend.fwd = q ? Math.atan2(-q.z, q.x) : 0; } // fwd — куда смотрит сама статуя: конь стоит вполоборота
}

// Своя модель фигуры в движении: материал с углами суставов и места вершин тени (их считает flush, саму статую поворачивает шейдер)
function moving(K, side) {
  if (K.swing[side]) return K.swing[side].geo ? K.swing[side] : Object.assign(K.swing[side], make(K, side));
}
function jointed(K, side) { // камень с подвижными суставами
  const mat = K.make(side), u = mat.userData.u, B = K.bend; u.uLive.value = 1;
  B.J.forEach((q, i) => { u.uJoint.value[i].copy(q); u.uAxis.value.set([B.A[i].x, B.A[i].y, B.A[i].z, B.move[i]], i * 4); }); return mat;
}
// Пешки одной стороны стоят по-разному: поворот корпуса и головы, рука со щитом, меч. Суставы те же, что в бою, форма общая, вызовов не больше; первая — как вылеплена.
// Поза покоя складывается с движением: ожила — уходит вместе со взглядом, уснула — возвращается
const REST = { p: [null, { yaw: .10, hy: .42, hp: -.10, l0: .20, l1: .16 }, { yaw: -.14, hy: -.34, hp: .10, l0: -.12, l1: .34, a0: .10 }, { yaw: .05, hy: -.12, hp: .20, l0: .30, l1: -.12, a0: -.08 }] };
const restOf = (K, kind, no) => { const l = K.bend && REST[kind], n = l ? no % l.length : 0; return n ? { n, v: K.bend.J.map((_, i) => l[n][Object.keys(K.bend.id).find((k) => K.bend.id[k] === i)] || 0) } : null; };
// Камень стоящей фигуры: общий на сторону или на позу. fresh — отдельный: подсветить или сделать прозрачной
function skin(p, fresh) {
  const K = p.K, r = p.rest; if (!r) return fresh ? K.make(p.side) : K.mat[p.side];
  const set = K.rest || (K.rest = {}), k = p.side + r.n; if (!fresh && set[k]) return set[k];
  const m = jointed(K, p.side), u = m.userData.u; r.v.forEach((x, i) => { u.uAng.value[i] = x; }); if (fresh) return m;
  const base = K.mat[p.side].userData.u; for (const n in base) if (/^[ct][A-Z]/.test(n)) u[n] = base[n]; return (set[k] = m);
}
// Запас отдельных материалов. Выбрасывать их нельзя: вместе с последним прозрачным three.js удаляет его шейдер, и следующая просвечивающая статуя собирает его заново — при наклонённом виде это каждый выбор хода.
// Поэтому снятый материал ждёт здесь следующего раза. what — зачем брали: veil — растворить, own — подсветить, hail — салют
function lend(p, what) {
  const K = p.K, n = what !== 'hail' && p.rest ? p.rest.n : 0, key = what + p.side + n, l = (K.spare || (K.spare = {}))[key] || (K.spare[key] = []); let m = l.pop();
  if (!m) { m = what === 'hail' ? seeing(K, p.side) : skin(p, true); m.userData.home = l; if (what === 'veil') m.transparent = true; }
  const u = m.userData.u; u.uGlow.value = 0; if (u.uEyes) u.uEyes.value = 0; if (u.uAng) u.uAng.value.forEach((_, i, a) => { a[i] = n ? p.rest.v[i] || 0 : 0; }); m.opacity = 1; return m;
}
const back = (m) => { m.userData.home.push(m); };
function make(K, side) {
  const a = K.body, g = new T.BufferGeometry(); for (const k in a.attributes) g.setAttribute(k, a.attributes[k]);
  g.setAttribute('position', a.attributes.position.clone()); g.setIndex(a.index); g.setDrawRange(0, K.cast[0]);
  return { geo: g, mat: seeing(K, side) };
}
function seeing(K, side) { // камень с суставами и глазами
  const mat = jointed(K, side), u = mat.userData.u, B = K.bend; if (B.eyes) { u.uEye.value.set(B.eyes.flat()); const s = [].concat((WAKE[K.letter] || {}).slit || 1); u.uSlit.value = [0, 1, 2, 3].map((i) => s[i % s.length]); } return mat;
}

// Точка после поворота суставов: от концов к корню, сначала кисть, потом локоть, плечо, торс. ang — углы, w — веса точки, turn — сюда сложить общий поворот
const BQ = new T.Quaternion();
// Сколы (вторая часть обломка) в тень не рисуем. Без них обломок полый, поэтому оставшееся рисуется в тень с обеих сторон: иначе тень пропадает, когда он повёрнут к свету камнем
const outer = (r, o, c, sc, geo, mat, group) => { mat.side = T.DoubleSide; if (group && group.materialIndex) geo.setDrawRange(0, 0); }, whole = (r, o, c, sc, geo) => geo.setDrawRange(0, Infinity);
function bent({ J, A, move }, v, ang, w, turn) {
  for (let i = J.length - 1; i >= 0; i--) {
    const a = ang[i] * w[i]; if (!a) continue;
    if (move[i]) { v.addScaledVector(A[i], a); continue; }
    BQ.setFromAxisAngle(A[i], a); v.sub(J[i]).applyQuaternion(BQ).add(J[i]); if (turn) turn.premultiply(BQ);
  }
  return v;
}
// Куча обломков одной моделью: два вызова (камень и излом) вместо двух на каждый. Близкие вершины слиты в одну, со своей развёрткой у каждого лоскута: издалека форма та же, треугольников втрое меньше
function heap(list, scale, cell) {
  const P = [], U = [], Q = [], I = [[], []], v = new V3();
  for (const { geo, at: [x, z], turn } of list) {
    const p = geo.attributes.position, uv = geo.attributes.uv, ix = geo.index.array, n = p.count, top = Array.from({ length: n }, (_, i) => i), root = (i) => { while (top[i] !== i) i = top[i] = top[top[i]]; return i; };
    for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]); top[root(ix[t + 1])] = a; top[root(ix[t + 2])] = a; }
    const cells = new Map(), key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((q) => Math.round(q / cell)).join();
    const where = []; for (let i = 0; i < n; i++) { const k = key(i), c = cells.get(k) || { s: new V3(), n: 0, by: new Map() }; cells.set(k, c); c.s.add(v.fromBufferAttribute(p, i)); c.n++; const r = root(i), b = c.by.get(r) || { u: 0, v: 0, n: 0 }; c.by.set(r, b); b.u += uv.getX(i); b.v += uv.getY(i); b.n++; where.push([c, b]); }
    let low = Infinity; for (const c of cells.values()) { c.s.divideScalar(c.n).multiplyScalar(scale).applyQuaternion(turn); low = Math.min(low, c.s.y); }
    for (const c of cells.values()) for (const b of c.by.values()) { b.i = P.length / 3; P.push(c.s.x + x, c.s.y - low, c.s.z + z); U.push(b.u / b.n, b.v / b.n); Q.push(turn.x, turn.y, turn.z, turn.w); }
    geo.groups.forEach((g, m) => { for (let t = g.start; t < g.start + g.count; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => where[ix[t + k]]); if (a[0] !== b[0] && b[0] !== c[0] && c[0] !== a[0]) I[m].push(a[1].i, b[1].i, c[1].i); } });
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setAttribute('bend', new T.Float32BufferAttribute(Q, 4)); g.setAttribute('rim', new T.BufferAttribute(Float32Array.from(P, (_, i) => i % 3 === 1 ? 19 : 10), 3));
  g.setIndex([...I[0], ...I[1]]); g.addGroup(0, I[0].length, 0); g.addGroup(I[0].length, I[1].length, 1); g.computeVertexNormals(); return g;
}
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// Как бьёт рукой каждая фигура. Углы — плечо, локоть, кисть: вперёд и вверх — плюс. up — замах, low — конец удара; lag — во сколько раз сустав быстрее плеча;
// even — в замахе суставы идут вместе, иначе локоть и кисть чуть позже плеча; twist — доворот корпуса в замахе; round — ещё и отвернуться посреди замаха: клинок, пока поднимается, идёт сбоку, а не сквозь жертву; shot — свой ракурс кино (off — угол от взгляда нападающего); lean и push — наклон и подача вперёд в замахе и в ударе; sec — замах, пауза, удар, пронос, возврат
const BLOW = {
  r: { up: [2.45, 1.45, 0], low: [.55, .1, 0], lag: [1, 1.7, 1], twist: -.28, lean: [-.07, .15], push: [-.10, .06], sec: [.46, .1, .17, .16, .42] },
  n: { up: [.8, .35, .3], low: [.35, -.3, -2.0], lag: [1, 1.2, 1.25] }, // рубит в прыжке, см. charge
  b: { up: [1.25, .35, -1.45], low: [.5, 0, -2.3], lag: [1, 1.5, 1.1], even: true, twist: .1, aim: .12, lean: [-.06, .14], push: [-.08, .13], sec: [.5, .1, .2, .16, .46] }, // третий угол — посох: верхом вперёд
  k: { up: [1.55, .1, 1.75], low: [.6, 0, 0], lag: [1, 1, 1.5], twist: 0, round: -.65, lean: [-.08, .15], push: [-.10, .06], sec: [.75, .2, .26, .2, .6] }, // двумя руками, медленно и тяжело
  q: { up: [.45, 1.0, .45], low: [-.55, .35, -1.6], lag: [1.1, 1.5, 1.2], twist: .4, aim: 0, lean: [-.05, .22], push: [-.04, .18], sec: [.42, .1, .2, .14, .45] }, // наотмашь: плечо вокруг вертикали, подъём, локоть
  p: { up: [2.5, 1.2, 0], low: [.55, .15, 0], lag: [1, 1.7, 1], twist: -.3, round: -.55, lean: [-.08, .16], push: [-.08, .08], sec: [.42, .08, .16, .15, .4] },
};

// Как статуя просыпается перед взятием (только в кино). Кто бьёт: rise, yaw, pitch — торс в замахе и в конце удара: приподняться, довернуться, откинуться (плюс — назад);
// кого бьют: guard — поза защиты, half — полширины крупного кадра с лицом. look — насколько поворачивается голова (без него .8). n0 — голова коня. slit — глаза сплющены: у ладьи они светят сквозь щель шлема
const GRIM = .34; // насколько темнеет зал, когда человек проиграл: доску по-прежнему видно
const STIR = .6; // какая доля этой позы набрана ещё до замаха, при пробуждении
const WAKE = {
  r: { slit: 3.4, rise: [.035, 0], pitch: [.16, -.16], l0: [.10, 0], half: .16, guard: { rise: .02, l0: .55, pitch: .12 } },
  n: { slit: [3, 3, 1.4, 1.4], pitch: [.10, -.12], n0: [.24, -.05], look: .7, half: .25, guard: { a0: .5, a1: .5, a2: 0, pitch: .12, n0: .28 } },
  b: { slit: 1.1, pitch: [.10, -.12], look: .5, guard: { a0: .7, a1: .3, a2: -.6, pitch: .10 } },
  k: { slit: 1.1, pitch: [.10, -.12], look: .45 }, // короля не бьют, защищаться ему не от кого
  q: { slit: 1.1, pitch: [.08, -.12], look: .5, guard: { a0: -.1, a1: .5, a2: .4, pitch: .12 } },
  p: { slit: 1.1, pitch: [.12, -.14], half: .17, guard: { l0: 1.35, l1: -1.2, pitch: .10 } },
};
// Первая встреча с героем, кадр по фигуре: far — размер первого кадра (король — 1), wide и tall — размер крупного на лежащем и стоящем экране, pol — наклон (больше 1,57 — смотрим снизу), side — насколько статуя повёрнута от камеры, left — середина кадра левее лица: там посох
const GREET = {
  k: { far: 1, wide: 1, tall: 1, pol: 1.53 }, q: { far: 1, wide: 1, tall: 1, pol: 1.53 }, b: { far: .95, wide: 1, tall: 1.4, pol: 1.53, left: .05 },
  r: { far: .85, wide: 1.1, tall: 1.35, pol: 1.58 }, n: { far: .9, wide: 1.2, tall: 1.75, pol: 1.56, side: .75, aside: .34 }, p: { far: .75, wide: .75, tall: .75, pol: 1.74 }
};
// Салют победителя: плечо, локоть, кисть и торс, пока оружие поднято
const HAIL = {
  p: { a0: 2.35, a1: .75, pitch: .10 }, r: { a0: 2.2, a1: 1.0, pitch: .12 }, n: { a0: .95, a1: .25, a2: .35, pitch: .08, n0: .22 }, b: { a0: 1.0, a1: .35, a2: -1.15, pitch: .08 }, q: { a0: -.1, a1: 1.6, a2: -1.2, pitch: .08 }, k: { a0: 2.35, a1: 0, a2: .6, pitch: .08 },
};
const SLIM = 40; // клетка дальнего ряда уже стольких точек — цифры рядов не на кайме, а в углах клеток: доска важнее
const LEAN = .87; // насколько крест короля откинут в обычном виде: больше — читается лучше, но ложится на корону
const LIFT = .62, QA = new Q4(), QB = new Q4(), AX = new V3(); // LIFT — насколько поднята фигура в руке
const SHORT = new Set(['stop', 'lift', 'step', 'land', 'hit', 'break', 'fall', 'clatter', 'doom']), EAR = new V3(); // эти звуки слышны и при промотке
const LONG = new Set(['slide', 'turn', 'creak', 'swing', 'magic', 'rise', 'gather', 'muster']); // у этих второе число — секунды: они идут в ногу со скоростью боя
const pivotTime = (d) => (Math.abs(d) < .02 ? 0 : .28 + .24 * Math.abs(d)); // сколько статуя поворачивается на такой угол
const OPEN = .35; // жертва стоит лицом к нападающему, но чуть развёрнута к зрителю
const stepTime = (d) => .34 + .27 * Math.sqrt(d) + .05 * d; // сколько фигура идёт это расстояние
const NEAR = 1.5; // мат взятием: нападающий показан уже рядом с жертвой, столько ему осталось проехать
const MATE = .62; // сколько длится ход, которым ставят мат: дольше — начало пути остаётся за склейкой
const STOP = .05; // на сколько секунд всё замирает в миг касания
const STAND = .72, ASIDE = .8, TAKEOFF = .3; // конь: за сколько до жертвы рубит, насколько левее неё летит (доля выноса меча), сколько секунд виден взлёт
const TURN = { n: .8 }; // конь стоит вполоборота: прямо со спины его голову закрывает всадник, и фигуру не узнать
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default', stencil: false });
    const r = this.renderer;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.3;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    this.scene = new T.Scene();
    this.fogColor = new T.Color(0x0a1326);
    this.scene.background = this.fogColor;
    this.scene.fog = new T.FogExp2(this.fogColor, .010);
    this.camera = new T.PerspectiveCamera(FOV_HALL, 1, .5, 140);
    this.az = 0; this.pol = .8; this.zoom = 1; this.vAz = 0; this.vPol = 0;
    this.inset = { top: 0, bottom: 0, left: 0, right: 0 };
    this.anims = new Set(); this.limbs = new Set(); this.fallen = new Set(); /* куски павшего короля, когда улеглись */ this.gapers = []; this.effects = 'full'; this.pic = 'auto'; this.eco = false; this.scale = 1; this.lean = false; this.odd = false; this.plumb = { w: 0, b: 0 }; // plumb — крест этого короля выпрямляется: он падает
    this.pieces = new Map(); this.all = new Set(); this.brushed = new Set(); this.hurry = false; this.debris = new Set();
    this.awake = 0; this.live = 0; this.last = 0; this.shake = 0; this.frames = []; this.dot = new Uint8Array(4);
    this.pace = new Pace({ finish: () => this.sync(), away: () => document.visibilityState === 'hidden' || this.lost });
    this.manual = false; this.lost = false; this.sharp = false; this.quiet = 0; this.turned = 0;
    this.sound = () => {}; this.onPick = () => {}; this.onGrab = () => null; this.onLift = this.onDrop = this.onOver = () => {}; this.onCarry = () => null; this.held = null; this.tall = 0; this.onFilm = () => {}; this.film = null; this.slow = 9; this.shown = -1e9; this.gloom = this.night = this.mood = this.tint = this.act = 0; this.took = {}; this.still = false; this.kino = 'hits'; this.tempo = 1; this.easy = false; this.late = 0; this.cost = 0; this.freeze = 0;
    this.show = null; this.lens = null; // show — открыт просмотр одной фигуры (js/viewer.js)
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.scene.environment = makeEnv(this.renderer); this.shadows = true; this.wake(); this.prep.forget(); });
  }

  async load(progress) {
    const tl = new T.TextureLoader();
    let done = 0; const all = 25, tick = () => progress && progress(Math.min(1, ++done / all));
    const tex = async (u, srgb, rep) => { const t = await tl.loadAsync(u); if (srgb) t.colorSpace = T.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; tick(); return t; };
    const [kinds, board, boardN, floor, wall] = await Promise.all([loadPieces(this.renderer, tick), tex('img/board-c.webp', 1), tex('img/board-n.webp'), tex('img/floor-c.webp', 1, 1), tex('img/wall-c.webp', 1, 1)]);
    this.kinds = kinds; for (const l in LETTER) { kinds[LETTER[l]].letter = l; lighter(kinds[LETTER[l]]); warm(kinds[LETTER[l]]); }
    this.hall = buildHall(this.scene, { board, boardN, floor, wall }, this.renderer);
    this.scene.environment = makeEnv(this.renderer);
    this.buildMarks(); this.buildDust(); this.buildBadges(); this.buildRuin(); this.heft = new Heft(this); this.prep = new Prep(this, { lend, back, moving, outer, whole }); this.bindInput();
    this.setPic(this.pic); this.pol = this.home;
  }
  sync() { const g = this.renderer.getContext(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, this.dot); } // дождаться, пока видеокарта всё нарисует

  // ---------- вспомогательные картинки ----------
  buildMarks() {
    const flat = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mk = (draw, op, add) => ({ geo: flat, mat: new T.MeshBasicMaterial({ map: canvasTex(128, draw), transparent: true, depthWrite: false, opacity: op, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: add ? T.AdditiveBlending : T.NormalBlending, fog: false, toneMapped: false }) });
    const ringOf = (col, r0, r1, glow) => (x, n) => {
      const c = n / 2; x.strokeStyle = col; x.shadowColor = col; x.shadowBlur = glow; x.lineWidth = (r1 - r0) * n; x.beginPath(); x.arc(c, c, (r0 + r1) / 2 * n, 0, 7); x.stroke(); x.stroke();
    };
    const corners = (fill, stroke) => (x, n) => { x.fillStyle = fill; x.fillRect(3, 3, n - 6, n - 6); x.strokeStyle = stroke; x.lineWidth = 5; const a = 6, b = n * .2, c = n - 6, d = n - b; for (const [u, v, w, z] of [[a, a, b, b], [c, a, d, b], [a, c, b, d], [c, c, d, d]]) { x.beginPath(); x.moveTo(u, z); x.lineTo(u, v); x.lineTo(w, v); x.stroke(); } };
    this.markKind = {
      dot: mk((x, n) => { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n * .235); g.addColorStop(0, 'rgba(246,214,146,1)'); g.addColorStop(.56, 'rgba(224,174,84,1)'); g.addColorStop(.68, 'rgba(120,82,30,.7)'); g.addColorStop(.80, 'rgba(34,22,8,.36)'); g.addColorStop(1, 'rgba(20,10,2,0)');   /* тёмный ободок — чтобы точка читалась и в лунном пятне */ x.fillStyle = g; x.fillRect(0, 0, n, n); }, .95),
      hit: mk((x, n) => { ringOf('rgba(255,78,40,1)', .400, .457, 10)(x, n); }, 1),
      sel: mk((x, n) => { x.fillStyle = 'rgba(255,196,92,.38)'; x.fillRect(4, 4, n - 8, n - 8); x.strokeStyle = 'rgba(255,226,146,1)'; x.lineWidth = 6.5; x.strokeRect(6, 6, n - 12, n - 12); }, 1),
      last: mk(corners('rgba(246,182,64,.42)', 'rgba(255,220,140,.95)'), 1), // уголки: видно и на тёмной клетке, с рамкой выбранной фигуры не спутать
      check: mk((x, n) => { const g = x.createRadialGradient(n / 2, n / 2, n * .1, n / 2, n / 2, n * .5); g.addColorStop(0, 'rgba(255,60,28,1)'); g.addColorStop(.6, 'rgba(238,40,18,.74)'); g.addColorStop(1, 'rgba(200,20,10,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); }, 1),
    };
    // на белой клетке те же отметки гуще и темнее (lit): жёлтое и голубое на светло-сером иначе вдвое бледнее, чем на чёрной
    const dot = (x, n) => { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n * .235); g.addColorStop(0, 'rgba(238,186,86,1)'); g.addColorStop(.56, 'rgba(206,142,34,1)'); g.addColorStop(.68, 'rgba(96,56,8,.9)'); g.addColorStop(.80, 'rgba(34,18,4,.5)'); g.addColorStop(1, 'rgba(20,10,2,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); };
    const frame = (stroke, fill, w, a, glow) => (x, n) => { x.fillStyle = fill; x.fillRect(a, a, n - 2 * a, n - 2 * a); x.strokeStyle = stroke; x.shadowColor = glow; x.shadowBlur = glow ? 10 : 0; x.lineWidth = w; x.strokeRect(a, a, n - 2 * a, n - 2 * a); };
    this.markKind.dot.lit = mk(dot, .95).mat; this.markKind.last.lit = mk(corners('rgba(240,162,34,.52)', 'rgba(255,196,60,1)'), 1).mat; this.markKind.sel.lit = mk(frame('rgba(255,178,28,1)', 'rgba(250,172,44,.42)', 6.5, 6), 1).mat;
    for (const [k, on, lit] of [['dot', .50, .51], ['hit', .42, .49]]) { const m = this.markKind[k], a = m.mat.clone(), b = (m.lit || m.mat).clone(); a.opacity = on; b.opacity = lit; this.markKind[k + '2'] = { geo: m.geo, mat: a, lit: b }; } // ход соперника: куда пойдёт моя фигура — бледнее
    for (const k of ['dot', 'hit', 'dot2', 'hit2']) { const b = this.markKind[k].back = this.markKind[k].mat.clone(); b.depthFunc = 6; b.opacity *= .62; } // 6 — «рисовать только там, где что-то стоит ближе»
    this.markKind.best = mk((x, n) => { x.strokeStyle = 'rgba(150,235,255,.95)'; x.shadowColor = 'rgba(90,200,255,1)'; x.shadowBlur = 12; x.lineWidth = 7; x.strokeRect(12, 12, n - 24, n - 24); x.fillStyle = 'rgba(90,190,255,.20)'; x.fillRect(12, 12, n - 24, n - 24); }, 1); // подсказка: холодный свет, с ходом не спутать
    this.markKind.best.lit = mk(frame('rgba(0,136,228,1)', 'rgba(20,146,236,.34)', 8, 12, 'rgba(120,210,255,1)'), 1).mat;
    this.markKind.late = mk((x, n) => { const c = n * .80, r = n * .145; x.fillStyle = 'rgba(8,13,30,.94)'; x.strokeStyle = 'rgba(241,213,154,1)'; x.lineWidth = n * .032; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.arc(c, c, r, 0, 7); x.fill(); x.stroke(); x.beginPath(); x.moveTo(c, c - r * .55); x.lineTo(c, c); x.lineTo(c + r * .42, c + r * .26); x.stroke(); }, 1); // часик в ближнем углу клетки: ход ещё не дошёл до друга. Статуи его не закрывают
    this.markKind.late.mat.depthTest = false;
    this.markKind.alarm = mk((x, n) => { ringOf('rgba(255,46,24,1)', .40, .485, 12)(x, n); }, 1); // шах: кольцо шире жетона, видно и сверху
    const aim = mk((x, n) => { x.fillStyle = 'rgba(255,205,110,.34)'; x.fillRect(5, 5, n - 10, n - 10); x.strokeStyle = 'rgba(255,226,150,1)'; x.shadowColor = 'rgba(255,190,80,1)'; x.shadowBlur = 8; x.lineWidth = 8; x.strokeRect(9, 9, n - 18, n - 18); }, 1);
    this.aim = new T.Mesh(aim.geo, aim.mat); this.aim.renderOrder = 6; this.aim.visible = false; this.scene.add(this.aim); const halo = mk((x, n) => { ringOf('rgba(255,222,150,.95)', .435, .465, 9)(x, n); }, 1); this.halo = new T.Mesh(halo.geo, halo.mat); this.halo.scale.setScalar(2.3); this.halo.position.y = .004; this.halo.renderOrder = 6; this.halo.visible = false; this.aim.add(this.halo); // клетка, куда встанет фигура под пальцем
    this.marks = new T.Group(); this.scene.add(this.marks); this.signs = {}; this.tags = [];
    // тень в месте касания: у самого края постамента плита почти чёрная, дальше быстро светлеет
    this.blobs = new T.InstancedMesh(new T.PlaneGeometry(1.36, 1.36).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: canvasTex(128, (x, n) => { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n * .5); for (const [o, a] of [[0, .88], [.50, .88], [.56, .70], [.64, .40], [.74, .19], [.86, .06], [1, 0]]) g.addColorStop(o, `rgba(2,3,8,${a})`); x.fillStyle = g; x.fillRect(0, 0, n, n); }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 120);
    this.blobs.frustumCulled = false; this.blobs.renderOrder = -1; this.scene.add(this.blobs);
  }

  setMarks(list) { // [[вид, клетка], …]
    this.marks.clear(); this.marked = list; this.behind = []; this.tags = [];
    const o = { last: 1, check: 2, alarm: 5, sel: 3, dot: 4, hit: 4, dot2: 4, hit2: 4, best: 5, late: 7 };
    for (const [kind, sq] of list) {
      if (SIGN[kind]) { // знак хода: кружок в ближнем правом углу клетки, всегда лицом к зрителю, статуи его не закрывают
        const m = this.signs[kind] = this.signs[kind] || new T.SpriteMaterial({ map: canvasTex(128, (x, n) => drawSign(x, kind, n)), transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }), q = new T.Sprite(m), s = Math.cos(this.az) < 0 ? -1 : 1;
        q.position.copy(at(sq)); q.position.x += Math.min(.36, 3.78 - q.position.x * s) * s; /* у края доски — ближе к фигуре: на телефоне там край экрана */ q.position.z += .36 * s; q.position.y = .05; q.scale.setScalar(.44); q.renderOrder = 8; q.visible = !this.film; this.marks.add(q); this.tags.push(q); continue;
      }
      const k = this.markKind[kind], white = (sq.charCodeAt(0) + Number(sq[1])) % 2, m = new T.Mesh(k.geo, white && k.lit || k.mat); m.position.copy(at(sq)); m.position.y = .004; m.renderOrder = o[kind]; if (kind === 'late' && Math.cos(this.az) < 0) m.rotation.y = Math.PI; /* циферблат — к тому, кто играет */ this.marks.add(m);
      if (k.back) { const b = new T.Mesh(k.geo, k.back); b.renderOrder = 6; b.visible = kind[0] === 'd'; if (!b.visible) this.behind.push([sq, b]); m.add(b); } // та же отметка поверх статуи, которая её закрыла
    }
    this.glass(); this.wake();
  }

  // Цифры рядов — на кайме, как и буквы. На стоящем телефоне — только слева от игрока: справа кайма за краем экрана (место под них оставляет fit).
  // Узкий экран (slim): место на кайме отняло бы у клеток последнее, поэтому цифры в углах крайних клеток. white — смотрят белые
  coords(white) {
    const kind = this.tall > .5 ? this.slim ? 0 : 2 : 1, k = kind + (white ? 'w' : 'b'); if (k !== this.numsFor) { this.numsFor = k; this.hall.numbers(kind, white); }
    if (!kind && !this.nums) {
      const pos = [], uv = [], idx = [], S = .165; for (let v = 0; v < 2; v++) for (let i = 0; i < 8; i++) {
        const s = v ? -1 : 1, x = -3.83 * s, z = (i - 3.5 - .33) * s, b = pos.length / 3, k = v ? i : 7 - i; // сверху вниз с места игрока: у белых 8…1, у чёрных 1…8
        for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + a * S * s, .006, z + c * S * s); uv.push((k + (a + 1) / 2) / 8, 1 - ((v ? 1 - (k & 1) : k & 1) + (c + 1) / 2) / 2); } idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'); x.font = '700 60px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) { const X = i * 64 + 32, Y = r * 64 + 35; x.lineWidth = 7; x.lineJoin = 'round'; x.strokeStyle = r ? 'rgba(236,228,210,.75)' : 'rgba(6,10,26,.85)'; x.strokeText(String(i + 1), X, Y); x.fillStyle = r ? '#2b1d08' : '#ffdf9e'; x.fillText(String(i + 1), X, Y); } // обводка: читается и на прожилке, и на тени
      const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
      this.nums = new T.Mesh(g, new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); this.nums.renderOrder = 1; this.scene.add(this.nums);
    }
    if (this.nums) { this.nums.visible = !kind && !this.film; this.nums.geometry.setDrawRange(white ? 0 : 48, 48); }
  }

  // Крест короля. С места игрока, сверху, прямой крест — точка, поэтому он откинут и смотрит лицом на того, кто играет: поворачивается только вместе с видом, ходы его не трогают.
  // S — насколько крест сейчас прямой, 0…1: в кино он выпрямляется, пока летит камера (или за склейкой, в темноте), в заставке и просмотре фигур прямой всегда, у обломков — тоже (js/stone.js, tip)
  cross(S) {
    const t = LEAN * clamp((1.2 - this.pol) / (1.2 - HOME), 0, 1); let moved = false;
    for (const side of 'wb') {
      const a = wrap(this.az - (side === 'w' ? 0 : Math.PI)), back = Math.abs(a) > Math.PI / 2, k = 1 - Math.max(S, this.plumb[side]); // крест с двух сторон одинаков: больше чем на четверть он не поворачивается
      QA.setFromAxisAngle(UP, (back ? wrap(a - Math.PI) : a) * k * clamp(t * 4, 0, 1)).multiply(QB.setFromAxisAngle(AX.set(1, 0, 0), (back ? t : -t) * k));
      const q = shared.tip[side].value, n = 1 + (GROW - 1) * k * t / LEAN; QA.set(QA.x * n, QA.y * n, QA.z * n, QA.w * n); // откинут — ещё и крупнее: издалека
      if (Math.abs(q.x - QA.x) + Math.abs(q.y - QA.y) + Math.abs(q.z - QA.z) + Math.abs(q.w - QA.w) > 1e-6) { q.copy(QA); moved = true; }
    }
    if (moved) this.crossed = true; else if (this.crossed) { this.crossed = false; this.shadows = true; } // тень креста — когда он остановился: ради неё тени в повороте не пересчитываем
  }

  buildBadges() { // сверху статуи не прочитать — над каждой появляется медальон
    const flat = new T.PlaneGeometry(.92, .92).rotateX(-Math.PI / 2);
    this.badgeMat = {};
    for (const side of 'wb') for (const k in LETTER) {
      const map = canvasTex(192, (x, n) => {
        const c = n / 2, w = side === 'w', disc = (r, f) => { x.fillStyle = f; x.beginPath(); x.arc(c, c, r * n, 0, 7); x.fill(); };
        x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 8; x.shadowOffsetY = 3; disc(.455, w ? '#8a5a1c' : '#c08a3e'); x.shadowColor = 'transparent';
        disc(.435, w ? '#5d3c12' : '#0b1020');
        const g = x.createRadialGradient(c * .8, c * .7, 4, c, c, n * .44); g.addColorStop(0, w ? '#fff3d8' : '#2c3c66'); g.addColorStop(1, w ? '#dcbf8c' : '#111a34'); disc(.415, g);
        drawIcon(x, LETTER[k], c, c, n * .60, w ? '#2b1a08' : '#f0c878', w ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.5)');
      });
      this.badgeMat[side + k] = new T.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
    }
    this.badgeGeo = flat;
  }

  buildDust() {
    this.puffs = [];
    const mat = new T.SpriteMaterial({ map: soft, color: 0x8d97ab, transparent: true, depthWrite: false, opacity: 0 });
    // у самого камня клуб тает: иначе доска или пол режут его прямой линией
    const melt = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying float vUp;\nvoid main() {').replace('#include <fog_vertex>', `#include <fog_vertex>\n vUp = dot(viewMatrix[1].xyz, mvPosition.xyz - viewMatrix[3].xyz) - (modelMatrix[3].y > -.03 ? 0. : ${FLOOR.toFixed(3)});`);
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying float vUp;\nvoid main() {').replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n diffuseColor.a *= smoothstep(0., .22, vUp);');
    };
    for (let i = 0; i < 46; i++) { const s = new T.Sprite(mat.clone()); s.material.onBeforeCompile = melt; s.visible = false; s.userData = { v: new V3() }; this.scene.add(s); this.puffs.push(s); }
    // мелкая крошка
    const g = new T.SphereGeometry(1, 6, 4), p = g.attributes.position;   // неровный кусочек камня, не кристалл: вмятины и бугры, грани сглажены, зерно — как на изломе
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .26 * Math.sin(x * 3.1 + y * 4.7 + 1) + .22 * Math.sin(z * 5.3 - y * 3.9) + .12 * Math.sin((x - z) * 8.3); p.setXYZ(i, x * k, y * k * .72, z * k * .86); }
    g.computeVertexNormals(); this.grit = new T.InstancedMesh(g, raw('', true), GRITS); this.grit.frustumCulled = false; this.grit.count = 0; this.scene.add(this.grit); this.grits = [];
    // вспышка удара
    this.flash = new T.Sprite(new T.SpriteMaterial({ map: soft, color: 0xffd9a0, transparent: true, depthWrite: false, opacity: 0, blending: T.AdditiveBlending, fog: false })); this.flash.visible = false; this.scene.add(this.flash);
  }

  buildRuin() { // разбитая пешка у края помоста — как след прошлой партии
    const p = this.kinds.pawn, spot = [[5.95, 1.7], [6.35, 2.25], [5.9, 2.7], [6.7, 1.6], [6.25, 1.25], [6.8, 2.7], [5.95, 3.3], [6.5, 3.35]];
    const list = [...p.parts].sort((a, b) => b.vol - a.vol).slice(0, 8).map((c, i) => ({ geo: c.geo, at: spot[i], turn: new Q4().setFromEuler(new T.Euler(i * 1.9 + .6, i * 2.7, i * 1.3 + 1.2)) }));
    const m = heap(list, 1.5, .036), mat = p.make('b'); mat.userData.u.uLive.value = -1; // −1: поворот рисунка лежит в вершинах, у каждого куска свой
    this.ruin = new T.Mesh(m, [mat, p.cut.b]); this.ruin.position.y = FLOOR - .02; this.ruin.receiveShadow = true; this.scene.add(this.ruin);
  }

  // ---------- фигуры ----------
  makePiece(id, sq) { // id: 'wp'
    const side = id[0], K = this.kinds[LETTER[id[1]]], g = new T.Group();
    const mesh = new T.Mesh(K.body, K.mat[side]); mesh.castShadow = mesh.receiveShadow = true; if (K.shade) mesh.customDepthMaterial = K.shade[side]; g.add(mesh);
    let no = 0; for (const busy = new Set([...this.all].filter((q) => q.id === id).map((q) => q.no)); busy.has(no);) no++; // какая она по счёту среди таких же: по номеру — своё зерно, оттенок и чуть свой поворот
    mesh.scale.setScalar(own(no + (side === 'b' ? 8 : 0) + id.charCodeAt(1)));
    if (K.cast) { mesh.onBeforeShadow = (r, o, c, sc, geo) => geo.setDrawRange(K.cast[0], K.cast[1]); mesh.onAfterShadow = (r, o, c, sc, geo) => geo.setDrawRange(0, K.cast[0]); }
    const badge = new T.Mesh(this.badgeGeo, this.badgeMat[id]); badge.renderOrder = 20; badge.position.y = .5; badge.visible = false; this.scene.add(badge);
    const p = { id, no, side, kind: id[1], K, g, mesh, badge, sq, rest: restOf(K, id[1], no), face: (side === 'w' ? 0 : Math.PI) + (TURN[id[1]] || 0) + (id[1] === 'p' ? .16 * Math.sin(no * 2.4 + 1) : 0), blob: 1, turn: 0 };
    mesh.material = p.rock = skin(p); // rock — камень покоя: у пешек он свой на каждую позу
    g.rotation.y = p.face; g.position.copy(at(sq)); this.scene.add(g); this.all.add(p);
    return p;
  }

  drop(p) { this.all.delete(p); this.limbs.delete(p); this.heft.drop(p); this.scene.remove(p.g, p.badge); for (const k of ['own', 'veil', 'hail']) if (p[k]) { back(p[k]); p[k] = null; } if (this.pieces.get(p.sq) === p) this.pieces.delete(p.sq); this.shadows = true; }

  // Расставить как в позиции. quick — без движения, иначе лишние уходят в пол, недостающие встают, остальные скользят.
  // raise — как встают недостающие (обычно просто поднимаются из пола)
  setPosition(map, quick, raise) {
    this.finish();
    const want = new Map(Object.entries(map)), free = [];
    for (const [sq, p] of [...this.pieces]) if (want.get(sq) === p.id) want.delete(sq); else { this.pieces.delete(sq); free.push(p); }
    const jobs = [];
    for (const [sq, id] of want) {
      let best = -1; free.forEach((p, i) => { if (p.id === id && (best < 0 || p.g.position.distanceTo(at(sq)) < free[best].g.position.distanceTo(at(sq)))) best = i; });
      if (best >= 0) {
        const p = free.splice(best, 1)[0], a = p.g.position.clone(), b = at(sq); p.sq = sq; this.pieces.set(sq, p);
        if (quick) p.g.position.copy(b); else jobs.push(this.tween(.42, (t) => { p.g.position.lerpVectors(a, b, ease(t)); p.g.position.y = Math.sin(t * Math.PI) * (p.kind === 'n' ? .5 : .12); }));
      } else {
        const p = this.makePiece(id, sq); this.pieces.set(sq, p);
        if (!quick) jobs.push(raise ? raise(p) : this.tween(.5, (t) => { p.g.position.y = -(p.K.height + .1) * (1 - easeOut(t)); }));
      }
    }
    for (const p of free) { if (quick) this.drop(p); else jobs.push(this.tween(.42, (t) => { p.g.position.y = -(p.K.height + .1) * easeIn(t); if (t === 1) this.drop(p); })); }
    this.shadows = true; this.wake(); this.prep.go();
    return Promise.all(jobs);
  }

  // ---------- новая партия ----------
  // Павший король собирается из своих же кусков, остальные взятые поднимаются из пыли волной от середины к краям. Ходить можно сразу: кого тронули, тот уже на месте (arrive), остальные встают дальше.
  // pomp — с показом: без кино, при «Уменьшении движения» и в экономном режиме расставляем как обычно. Королю негде взять куски (их убрали, открыли игру заново) — он встаёт, как все
  get pomp() { return this.heavy && !this.eco; }
  get ruins() { return [...this.fallen, ...this.debris].find((d) => d.keep); } // что осталось от павшего короля
  muster(map, quick) {
    if (!this.pomp) return this.setPosition(map, quick);
    const left = this.ruins; if (left) { this.fallen.delete(left); this.debris.delete(left); if (left.crown) left.crown.rest(); } let used = false, far = 0;
    const done = this.setPosition(map, false, (p) => {
      if (left && p.kind === 'k' && p.side === left.side) { used = true; return this.gather(p, left); }
      const g = p.g.position, under = !!left && left.list.some(({ m }) => Math.hypot(m.position.x - g.x, m.position.z - g.z) < .7), /* на клетке лежат куски: пусть сперва поднимутся */ wait = Math.max(under ? .24 : 0, .12 * (Math.abs(g.x) - .5) + (Math.abs(g.z) > 3 ? .08 : 0)), H = p.K.height + .1, sec = .52; g.y = -H; far = Math.max(far, wait + sec);
      this.wait(wait).then(() => { if (p.due) { this.heft.breath(g, .7, p.K.radius * 2.1); this.puff(at(p.sq), .28, .30, 1, .5); this.crumbs(at(p.sq).setY(.02), 4, p.side, .36, .01); } });
      return this.come(p, wait + sec, (t) => { g.y = -H * (1 - easeOut(clamp((t * (wait + sec) - wait) / sec, 0, 1))); });
    });
    if (left && !used) left.kill(); if (far) this.sound('muster', 'r', far / this.beat, 1, 0, 'w'); return done;
  }
  // Фигура встаёт на своё место: fn(t), 1 — стоит
  come(p, sec, fn) { p.due = fn; return this.tween(sec, (t) => { if (p.due !== fn) return; if (t === 1) p.due = null; fn(t); }); }
  arrive(p) { const f = p && p.due; if (f) { p.due = null; f(1); this.shadows = true; this.wake(); } } // сразу на место
  gather(p, left) {
    const G = new Gather(this, p, left), g = p.g, sec = 1.25, from = .56, glow = .27; let shut = false, lit = false, now = 0; this.heft.ready(p.K); this.plumb[p.side] = 1; g.visible = false; this.emit('gather', p, CLOSE);
    return this.come(p, sec, (t) => {
      now = t * sec; if (!shut) { if (t < 1) G.put(now); g.position.y = -1.25 * (1 - clamp((now - .42) / .2, 0, 1)); } // тень-пятно — вместе с постаментом
      if (!lit && now >= from && t < 1) { lit = true; this.heft.split(p, G.seats, g.position, () => clamp((now - CLOSE - .02) / glow, 0, 1), (CLOSE - from) * .85 / this.beat); }
      if (!shut && now >= CLOSE) { shut = true; G.end(); g.visible = true; g.position.y = 0; if (t < 1) { this.emit('stop', p, 1, .85); this.puff(at(p.sq), .40, .42, 5, .7); this.heft.breath(g.position, .8); } }
      const F = this.flash, k = clamp((now - .30) / (CLOSE - .30), 0, 1), u = clamp((now - CLOSE) / (sec - CLOSE), 0, 1); F.visible = t < 1 && k > 0; F.position.copy(g.position).setY(p.K.height * .5); F.scale.setScalar(shut ? 2.1 + 1.5 * easeOut(u) : 1.1 + k); F.material.opacity = shut ? .95 * (1 - u) ** 1.5 : .42 * k * k; // тёплый свет внутри: разгорается, пока куски сходятся, и вспыхивает, когда сошлись, — с доски короля видно среди остальных
      if (shut) this.plumb[p.side] = 1 - ease(clamp((now - CLOSE) / (sec - CLOSE), 0, 1));
    });
  }

  // ---------- время ----------
  tween(sec, fn, cam) { /* cam: true — по настоящему времени, промотка и расстановка его не трогают; 'soft' — обычное движение, но тени от него не меняются */ return new Promise((res) => { const a = { t: 0, sec: Math.max(sec, .001), fn, res, cam }; this.anims.add(a); this.wake(); }); }
  wait(sec) { return this.tween(sec, () => {}); }
  // Звук от статуи p (или обломка): слышно с той стороны экрана, где она стоит. a — сила или длительность, список — в js/sound.js. Проматывают — длинное не начинаем
  emit(what, p, a = 1, vol = 1) { if (this.hurry && !SHORT.has(what)) return; this.sound(what, p.kind, LONG.has(what) ? a / this.beat : a, vol, clamp(EAR.copy(p.g.position).project(this.camera).x, -1, 1) * .55, p.side); }
  // Прервать ход: незаконченные движения бросаем (их обещания не исполнятся), а порядок на доске наведёт setPosition
  finish() {
    this.act++; // финал, который ещё доигрывает, — уже не наш
    for (const a of [...this.anims]) if (a.cam !== true) this.anims.delete(a); // и фигура в руке: дальше она встанет на свою клетку
    for (const d of [...this.debris, ...this.fallen]) d.kill(); for (const p of this.all) { this.arrive(p); this.stand(p); } this.blaze(0); this.rare = 0;
    this.held = null; this.aim.visible = false; for (const p of this.all) p.air = false; this.heft.reset(); this.freeze = 0; this.gapers = []; this.plumb = { w: 0, b: 0 };
    for (const q of [...this.brushed || [], ...this.clear || []]) this.unveil(q); this.clear = new Set(); this.brushed = new Set(); this.flash.visible = false; this.hurry = false; this.sel = null; this.slow = 9; this.darken(0); this.warmth(0); if (this.film) this.film.stop(true); this.sound('cut');
    const kept = new Set(this.pieces.values());
    for (const p of [...this.all]) {
      if (!kept.has(p)) { this.drop(p); continue; }
      p.g.position.copy(at(p.sq)); p.turn = 0; p.g.rotation.set(0, p.face, 0); this.sleep(p); if (p.own) { p.mesh.material = skin(p); back(p.own); p.own = null; }
    }
  }
  // ---------- показ хода ----------
  // Когда показывать: all — каждый ход, hits — только взятия, off — никогда. При «Уменьшении движения» (still) — никогда
  shoot(o) {
    if (this.still || this.effects === 'off' || !(this.kino === 'all' || (this.kino === 'hits' && (!o.quiet || o.mate)))) return null;
    const old = this.film, lit = old && !old.over; if (old) this.unroll(); const hits = this.kino !== 'all' && !o.quiet;
    o.short = hits && !o.solo && (this.weight === 0 || (this.weight === undefined && performance.now() - this.shown < 5000)); o.brisk = hits && !o.short; o.fatal = o.brisk && !!o.v && !!o.mate; /* мат взятием: впереди лицо короля, поэтому без крупного плана нападающего */ // что целиком, а что коротко, решает игра: weight в js/app.js. «Всегда» — всё целиком и без спешки
    const film = this.film = new Film(this, o);
    if (lit && old.fade === 1) { film.fade = 1; if (film.board) film.k = 1; } else if (lit && old.k) film.prev = old; // прежний показ не досмотрен: сменяем его, пока темно, или из-под его возврата
    return film;
  }
  unroll() { const f = this.film; this.film = null; if (f) { f.back(); f.rest(); f.over = true; for (const q of this.all) this.unveil(q); f.ends.forEach((r) => r()); } this.dark(0); this.onFilm(0); }
  dark(k) { if (k !== this.darkK) { this.darkK = k; this.canvas.style.opacity = k ? 1 - k : ''; } } // затемнение на смене кадра
  calm() { return this.film && !this.film.hold ? this.film.done() : Promise.resolve(); } // камера вернулась в обычный вид
  // Можно показывать следующий ход: камера уже почти вернулась. next — за ним сразу взятие. «Всегда» — без спешки
  ready(next) {
    const f = this.film; if (!f || f.hold || f.goal || this.kino === 'all') return this.calm(); if (next && f.board) return Promise.resolve(); if (next && !f.cut && f.k > .6) { f.cut = true; f.out = .38; } // из короткого показа — прямо в следующий; далеко — не летим назад, а меняем кадр
    return new Promise((r) => { f.ends.push(r); f.soon = r; });
  }
  skip() { this.hurry = true; this.sound('cut'); if (this.film) this.film.stop(true); this.wake(); } // коснулись во время показа — сразу к концу
  dim(p, k) { // прозрачная статуя: свой материал только на время показа
    if (k >= 1) return this.unveil(p);
    if (!p.veil) { p.veil = lend(p, 'veil'); p.mesh.material = p.veil; }
    p.seen = k; p.veil.opacity = k; p.mesh.visible = k > .01; p.mesh.castShadow = k > .45;
  }
  // Пока выбираем ход: кто встал перед выбранной фигурой или перед клеткой её хода — слегка просвечивает
  glass() {
    const C = this.camera.position, was = this.clear, now = this.clear = new Set(), hid = new Set(), p = this.sel, pts = [];
    if (p && !this.film && !this.isTop) { for (const [k, sq] of this.marked || []) if (k[0] === 'd' || k[0] === 'h') pts.push([sq, at(sq), 0]); for (const f of [.3, .75]) pts.push([p.sq, at(p.sq), p.K.height * f]); }
    for (const [sq, A, y] of pts) for (const q of this.pieces.values()) {
      if (q === p || q.sq === sq) continue; const g = q.g.position, dx = A.x - C.x, dz = A.z - C.z, t = ((g.x - C.x) * dx + (g.z - C.z) * dz) / (dx * dx + dz * dz || 1e-6), h = lerp(C.y, y, t);
      if (t < 1 && h < q.K.height && Math.hypot(C.x + dx * t - g.x, C.z + dz * t - g.z) < waist(q.K, Math.max(0, h)) + .04) { now.add(q); hid.add(sq); }
    }
    for (const q of now) if (!was || !was.has(q)) { const a = q.seen === undefined ? 1 : q.seen; this.tween(.16, (t) => { if (this.clear.has(q) && !this.film) this.dim(q, lerp(a, GLASS, t)); }, true); }
    for (const q of was || []) if (!now.has(q)) { const a = q.seen === undefined ? 1 : q.seen; this.tween(.16, (t) => { if (!this.clear.has(q) && !this.film && !(this.brushed && this.brushed.has(q))) this.dim(q, lerp(a, 1, t)); }, true); }
    for (const [sq, b] of this.behind || []) b.visible = hid.has(sq);
  }
  // Кого заденет нападающий: на время удара растворяются. В кино это делает камера (veil), без него — здесь
  brush(list, film) {
    const was = this.brushed; this.brushed = new Set(list); if (film) return;
    for (const q of list) this.tween(.18 / this.rate, (t) => { if (this.brushed.has(q)) this.dim(q, 1 - t); });
    if (!this.film) for (const q of was || []) if (!this.brushed.has(q)) this.tween(.2 / this.rate, (t) => this.dim(q, t));
  }
  unveil(p) { p.seen = 1; p.mesh.visible = p.mesh.castShadow = true; if (!p.veil) return; p.mesh.material = p.own || skin(p); back(p.veil); p.veil = null; }

  remove(sq) { const p = this.pieces.get(sq); if (p) { this.drop(p); this.wake(); } }
  get moving() { return !!this.film || !!this.held || this.debris.size > 0 || [...this.anims].some((a) => a.cam !== true); }
  // Скорость ходов и боёв из настроек; в просмотре фигур и на заставке — всегда обычная
  get beat() { return this.show || this.lens ? 1 : this.tempo; }
  // Вес, замирание удара, дрожь плит и соседей, трещина, оглядка соседей, низкая камера — всё это вместе. При «Уменьшении движения», «Кино: нет», без разрушения и в заставке движение прежнее
  get heavy() { return !this.still && this.kino !== 'off' && this.effects === 'full' && !this.show && !this.lens; }
  get rate() { const f = this.film; return f && (f.goal || !f.short) ? (f.short ? 1.9 : 1) : this.effects === 'fast' ? 1.9 : 1; }

  // ---------- ход ----------
  // m: { from, to, capture: клетка сбитой фигуры или null, promo: 'q' или null, rook: [откуда, куда] или null }
  async play(m) {
    const p = this.pieces.get(m.from); if (!p) return;
    this.drop_(); for (const q of [m.from, m.capture, m.rook && m.rook[0]]) this.arrive(this.pieces.get(q)); this.weight = m.weight; this.passed = false; if (m.check && m.check.mate && this.heavy) this.darken(1, .4); const air = p.air; p.air = false;
    const a = at(m.from), b = at(m.to), victim = m.capture ? this.pieces.get(m.capture) : null, hop = p.kind === 'n';
    this.pieces.delete(m.from); if (victim) this.pieces.delete(m.capture);
    p.sq = m.to; this.pieces.set(m.to, p);
    if (this.effects === 'off') {
      this.emit('step', p);
      const jobs = [this.glide(p, air ? p.g.position.clone() : a, b, .16, true)];
      if (victim) jobs.push(this.tween(.16, (t) => { victim.g.position.y = -(victim.K.height + .1) * easeIn(t); if (t === 1) this.drop(victim); }));
      if (m.rook) jobs.push(this.castleRook(m.rook, true));
      await Promise.all(jobs);
      if (m.promo) this.swap(p, m.promo);
      return;
    }
    if (air && victim) await this.putBack(p, a); // бить будет со своей клетки, как обычно
    const dir = b.clone().sub(a).setY(0), len = dir.length(); dir.normalize();
    // на проходе бьёт вбок, с новой клетки; stand — откуда ударит, конь — над чем окажется, когда рубит
    const ep = victim && m.capture !== m.to, hitDir = ep ? at(m.capture).sub(b).normalize() : dir, stand = !victim || ep ? b : b.clone().addScaledVector(dir, hop ? -STAND : -Math.min(p.K.radius + victim.K.radius + .03, len));
    if (victim && !this.hushed) this.pace.battle(true); if (victim && this.heavy) this.heft.ready(victim.K); // швы для трещины считаем заранее, пока никто не движется
    let film = victim ? this.shootHit(p, victim, a, b, stand, m.check) : air ? null : this.shoot(this.quietly(p, a, b, m.promo ? null : m.check)); // превращение снимает себя само
    let fresh = false; const live = film && film.wakes, R = this.rate; // в кино статуя просыпается, пока камера подлетает
    const brisk = !!film && !!victim && (film.short || film.brisk), quick = !!film && !film.short && brisk; // brisk — без пустых мест: так идут все взятия, кроме «Всегда»
    const from = film ? (film.short || film.fatal ? 0 : film.cut ? .20 : quick ? .32 : .48) : 0, pre = film ? (film.fatal ? film.blink : victim ? (film.short ? .02 : film.cut ? (quick ? .22 : .28) : quick ? .36 : .5) + (live ? (film.short ? .04 : quick ? .34 : .42) : 0) : film.mate ? (hop ? .5 : .66) : .22) : 0; // когда просыпается, когда трогается
    const far = stand.distanceTo(a), walk = film ? Math.min(stepTime(far), film.fatal ? .36 : quick ? .76 : 1) / R : 0, meet = live && !film.short && !film.mate; // перед ударом — лицо жертвы крупно; мат — без него: впереди лицо короля
    if (film) { film.pre = pre; film.walk = walk; } let turned = null, seen = null, turn = 0; // по ним камера заранее знает свой путь
    if (live) {
      // обе поворачиваются друг к другу всем телом: нападающий — к концу пробуждения и на ходу, жертва — к своему крупному плану
      // rod — слон начинает раньше: посох проходит перед его лицом, пока кадр ещё светлеет
      const yaw = this.toward(p, hitDir), T = pivotTime(yaw - p.turn) / R, rod = p.kind === 'b' && film.look ? .2 : 0, go = clamp(pre + (hop ? 0 : walk * .5) - T - rod, Math.min(from + .15 - rod * .75, pre), pre), there = hop ? Math.max(pre, go + T) + (.2 + TAKEOFF) / R : Math.max(pre + walk, go + T);
      const see = !meet ? pre + .12 / R : hop ? there : Math.max(pre, there - .26); turn = this.turnTo(victim, stand, film); const Tv = pivotTime(turn) / R;
      if (meet && !hop && film.look && see - film.blink < 2 * GLIMPSE) { // на лицо нападающего и общий план вместе меньше секунды
        film.stay = true; film.ride(stand.clone().sub(a).multiplyScalar(walk ? Math.min(1, (see - pre) / walk) : 1)); }
      this.wait(from).then(() => this.rouse(p, victim, film.short ? .55 : quick ? .7 : .8, 0, film.short ? 0 : film.way));
      turned = this.wait(go).then(() => this.pivot(p, yaw, T)); this.wait(clamp(see + .1 - Tv, 0, see)).then(() => this.pivot(victim, turn, Tv));
      if (!meet) this.wait(see).then(() => { if (this.film === film) this.notice(victim, p); }); else if (!hop) seen = this.wait(see).then(() => this.meet(film, victim, p, stand, turn));
    }
    if (film && victim && this.heavy) this.onlook(film, p, victim, Math.max(pre, .2));
    if (film && film.mate && !victim) film.after = () => this.settle(film.by); // пропустили — снова камень
    if (film && film.mate && !victim) this.wait(.18).then(() => { if (this.film === film && film.goal) /* уже пропустили: поза сброшена, не будить */ this.rouse(film.by, this.pieces.get(m.check.k) || p, .6); });
    if (film) await this.wait(pre); if (film && film.mate && !victim) { if (!hop) { film.meet = b; film.tgt.copy(b).setY(.55); } film.back(); }
    const wide = () => { film.close = 0; film.back(); }; if (live && !hop) { if (film.stay) film.close = 0; else wide(); } // пошла — камера отъезжает к обеим
    if (!victim) {
      const rook = m.rook ? this.wait((air ? .08 : .25) / this.rate).then(() => this.castleRook(m.rook)) : null; // рокировка — одним движением: ладья трогается вслед за королём
      let sec; if (!film && !air && !m.promo && m.check && !m.check.mate && !m.check.again && this.kino !== 'all') { // первый шах: экран темнеет, пока фигура доезжает, и крупный кадр начинается в миг, когда она встала
        const d = a.distanceTo(b), T = (hop ? .76 + .05 * d : Math.min(.95, stepTime(d) * (this.heavy ? HEFT[p.kind].sec : 1))) / this.rate; if (!hop) sec = T; this.wait(Math.max(0, T - .15)).then(() => { if (!film && !this.hurry) { film = this.expose(m.check); fresh = !!film; } });
      }
      let skip = 0; if (film && film.mate && !hop) { const T = HEFT[p.kind].sec * stepTime(a.distanceTo(b)) / this.rate; skip = this.heavy ? clamp(1 - MATE / T, 0, .7) : 0; } // мат: склейка — и фигура уже подъезжает к своей клетке, весь перелёт через доску не показываем
      if (air) await this.setDown(p, b); else if (hop) await this.leap(p, a, b); else await this.glide(p, a, b, sec, false, 1, skip);
      await rook;
    } else if (hop) {
      await turned; if (live) wide(); await this.leap(p, a, b, victim, meet ? () => this.meet(film, victim, p, stand, turn) : null);
    } else {
      if (!live) turned = p.K.bend || ep ? this.face(p, this.toward(p, hitDir)) : null; // к кому бьёт рукой или назад, на проходе, — к тому сперва поворачивается
      if (far > .02) await Promise.all([turned, seen, this.glide(p, film && film.fatal ? a.clone().lerp(stand, 1 - Math.min(1, NEAR / far)) : a, stand, walk)]); else { p.g.position.copy(stand); await Promise.all([turned, seen]); }
      await this.strike(p, victim, hitDir, stand, brisk);
      if (film && film.fatal && film.goal) { this.release(.3 / this.rate); } else { // мат: оружие ещё в обломках, а дальше лицо короля. На клетку нападающий встанет за склейкой, см. fall
      if (film && !brisk) await this.wait(.05);
      this.release(.38 / this.rate); const last = Promise.all([this.faceBack(p, brisk), ep ? null : this.glide(p, p.g.position.clone(), b, (film && !brisk ? .5 : .42) / this.rate, true, .5)]);
      if (brisk && !m.promo && !m.check && film.goal) await Promise.race([last, this.wait(.24 / this.rate)]); else await last; // встаёт на клетку уже под следующий ход
      }
    }
    for (const q of [...this.limbs]) if (q.gape) this.sleep(q); this.gapers = []; // дальше — шах, превращение или мат: там оживают другие
    if (m.promo) film = await this.promote(p, m.promo, film, m.check && m.check.mate);
    const c = m.check, moved = !film || film.p === p || !!m.promo; // своим ходом или из-за спины ушедшей фигуры
    if (c && !c.mate) film = await this.inCheck(c, film, !!film && !fresh && moved && c.by === m.to);
    if (film && c && c.mate) { if (film.goal) { film.hold = true; return; } this.passed = true; } // мат: показ продолжит fall; passed — его пропустили касанием, заново не начинаем
    if (film) { if (victim && !live) await this.wait(.12 / this.rate); film.stop(); if (victim || film.solo) this.shown = performance.now(); } // ход сделан: камера возвращается сама, ждать её не нужно — см. calm
  }

  // Тихий ход. Мат показываем с того, кто его ставит: by — сама фигура или та, кому она открыла путь
  quietly(p, a, b, c) {
    const by = c && c.mate && (c.by === p.sq ? p : this.pieces.get(c.by)), k = by && this.pieces.get(c.k), o = { p, a, b, quiet: true }; if (!k || !by.K.bend || !by.K.bend.eyes) return o;
    return { ...o, mate: true, by, king: k.g.position, heading: by.face + by.turn + (by.K.bend.fwd || 0) };
  }

  shootHit(p, v, a, b, stand, c) {
    const wakes = !!(p.K.bend && p.K.bend.eyes);
    return this.shoot({ p, v, a, b, at: at(v.sq), wakes, tense: !!c, mate: !!(c && c.mate), way: wakes ? this.vary(p.kind, 3) : 0, heading: p.face + p.turn + (p.K.bend ? p.K.bend.fwd : 0), view: 1, stand, ...(BLOW[p.kind] || 0).shot });
  }

  // ---------- фигура в руке ----------
  // Повели от своей фигуры — она поднимается и идёт за пальцем. Клетка — та, что под пальцем; сама фигура держится чуть выше, а вокруг клетки кольцо шире пальца: видно и что несёшь, и куда
  lift(sq, touch) {
    const p = this.pieces.get(sq); if (!p || this.film || p.busy) return null; this.arrive(p); p.tok = {}; // начатое движение этой фигуры больше не в счёт
    this.held = { p, sq, up: touch ? 34 : 0, k: 0, to: null, at: p.g.position.clone(), see: p.g.position.clone(), v: new V3() }; p.air = false; this.halo.visible = !!touch; this.onLift(sq); this.emit('lift', p); this.wake(); return this.held;
  }
  carry(x, y) { // at — точка пола под пальцем, по ней игра выбирает клетку; see — где держится фигура: на телефоне чуть выше пальца
    const h = this.held; if (!h) return; this.camera.updateMatrixWorld(); h.x = x; h.y = y;
    const ray = new T.Raycaster(), floor = (dy, to) => { ray.setFromCamera(new T.Vector2(x / this.w * 2 - 1, 1 - (y - dy) / this.h * 2), this.camera); const c = ray.ray.intersectPlane(new T.Plane(UP, 0), new V3()); if (c) to.set(clamp(c.x, -4.6, 4.6), 0, clamp(c.z, -4.6, 4.6)); return !!c; }; if (!floor(0, h.at)) return; floor(h.up * h.k, h.see);
    const to = this.onCarry(h.sq, h.at); if (to !== h.to) { h.to = to; this.aim.visible = !!to; if (to) { this.aim.position.copy(at(to)).setY(.005); this.onOver(to); } } this.wake();
  }
  sway(dt) { // тяжёлая: догоняет палец не мгновенно и чуть отклоняется назад
    const h = this.held, g = h.p.g, was = g.position.clone(); h.k = Math.min(1, h.k + dt * 7); if (h.k < 1) this.carry(h.x, h.y); const k = 1 - Math.exp(-dt * 20), aim = h.see;
    g.position.x = lerp(g.position.x, aim.x, k); g.position.z = lerp(g.position.z, aim.z, k); g.position.y = LIFT * ease(h.k);
    h.v.lerp(g.position.clone().sub(was).setY(0).divideScalar(Math.max(dt, .001)), .25); const s = Math.min(h.v.length() * .035, .22); QA.setFromAxisAngle(UP, h.p.face + h.p.turn); if (s > .002) { QB.setFromAxisAngle(AX.set(-h.v.z, 0, h.v.x).normalize(), s); g.quaternion.copy(QB).multiply(QA); } else g.quaternion.copy(QA);
    this.shadows = true;
  }
  letGo(ok) { // отпустили: на подсвеченную клетку — ход, мимо — вернулась
    const h = this.held; if (!h) return; this.held = null; this.aim.visible = false; h.p.air = true; const to = ok ? h.to : null;
    if (to) { const s = h.p.g.position.clone(), e = at(to).setY(LIFT); this.tween(.1, (t) => { if (h.p.air) h.p.g.position.lerpVectors(s, e, t); }); this.onDrop(h.sq, to); } else { h.p.air = false; this.putBack(h.p, at(h.sq)); }
  }
  spot(sq) { return at(sq); }
  drop_() { if (this.held) this.letGo(false); } // соперник пошёл раньше, чем отпустили
  putBack(p, to) { p.air = false; return this.fall_(p, to, .2, .3); }
  setDown(p, to) { return this.fall_(p, to, .14, 1); }
  fall_(p, to, sec, vol) {
    const s = p.g.position.clone(), q = p.g.quaternion.clone(), e = new Q4().setFromAxisAngle(UP, p.face + p.turn), y = s.y, id = p.tok = {};
    return this.tween(sec / this.rate, (t) => { if (p.tok !== id) return; p.g.position.lerpVectors(s, to, easeOut(t)).setY(y * (1 - t * t)); p.g.quaternion.slerpQuaternions(q, e, t); if (t === 1) p.g.position.copy(to); }).then(() => { if (p.tok !== id) return; this.emit('stop', p, 1, vol); if (vol > .5) { this.puff(to, .3, .42, 3); this.shake = Math.max(this.shake, .012); if (this.heavy) { const a = Math.random() * 7; this.heft.rock(p, { x: Math.sin(a), z: Math.cos(a) }, 0, .22 + .16 * HEFT[p.kind].m); this.heft.jolt(to, .16 + .22 * HEFT[p.kind].m, p); this.heft.breath(to, HEFT[p.kind].m); } } });
  }

  // Каменный шаг: дрогнула, пошла, встала. Стоит ровно там, где была, и останавливается ровно в центре клетки.
  glide(p, a, b, sec, soft_, vol = 1, from = 0) { // from — с какой доли пути начать
    const d = a.distanceTo(b); if (d < .001) return Promise.resolve(); if (this.heavy && !(soft_ && vol === 1)) return this.stride(p, a, b, sec, vol, soft_, from);
    const full = !soft_, T0 = sec || stepTime(d) / this.rate, lean = clamp(d * .05, .02, .07);
    const ax = new V3(b.z - a.z, 0, a.x - b.x).normalize(), face = new Q4(), q = new Q4();
    if (vol) this.emit('slide', p, T0, vol);
    let puff = 0;
    return this.tween(T0, (t) => {
      const k = t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); // разгон и торможение
      p.g.position.lerpVectors(a, b, k);
      const env = Math.sin(Math.PI * t);
      let ang = full ? lean * (t < .5 ? -Math.sin(t * 2 * Math.PI) * .8 : Math.sin((t - .5) * 2 * Math.PI)) : 0; // отстаёт на старте, клонится вперёд при остановке
      if (full) { ang += Math.sin(t * T0 * 68) * .006 * env; p.g.position.y = Math.abs(Math.sin(t * T0 * 41)) * .008 * env; }
      face.setFromAxisAngle(UP, p.face + p.turn); q.setFromAxisAngle(ax, ang); p.g.quaternion.copy(q).multiply(face);
      if (full && t - puff > .16 && t < .92) { puff = t; this.puff(p.g.position, .16, .3, 1); }
      if (t === 1) { p.g.position.copy(b); p.g.quaternion.copy(face); }
    }).then(() => { if (full) { this.puff(b, .3, .42, 3); this.emit('stop', p); this.shake = Math.max(this.shake, .012); } });
  }

  // Тяжёлый шаг: сорвалась с места, упёрлась, набрала ход, встала и качнулась — у каждой фигуры по-своему (HEFT в js/heft.js). Идти дальше можно, как только встала: качка никого не держит
  stride(p, a, b, sec, vol = 1, soft_, from = 0) {
    const H = HEFT[p.kind], d = a.distanceTo(b), T0 = sec || H.sec * stepTime(d) / this.rate, dir = b.clone().sub(a).setY(0).normalize(), ax = new V3(dir.z, 0, -dir.x), face = new Q4(), q = new Q4(), k = soft_ ? .5 : 1, g = k * this.heft.tall; let puff = 0, foot = 0, go = H.m > .8 && !soft_;
    this.emit('slide', p, T0 * (1 - from), vol);
    return this.tween(T0 * (1 - from), (k_) => {
      const t = from + (1 - from) * k_, o = this.heft.go(H, t, d, T0), far = o.k * d; p.g.position.lerpVectors(a, b, o.k).setY(o.hop * k); face.setFromAxisAngle(UP, p.face + p.turn + o.yaw * k);
      p.g.quaternion.setFromAxisAngle(dir, o.roll * g).multiply(q.setFromAxisAngle(ax, o.pitch * g)).multiply(face);
      if (go) { go = false; this.heft.breath(a, H.m * .5); } // сорвалась с места
      if (!soft_ && far - puff > .55 - .2 * H.m && t < .95) { puff = far; this.puff(p.g.position, .2, .26 + .12 * H.m, 1 + Math.round(H.m), .4); } // пыль — по пути, а не по времени
      if (o.step > foot && t < .95) { foot = o.step; this.emit('stop', p, 1, .22 * vol); } // переступила
      if (t < 1) return; p.g.position.copy(b); p.g.quaternion.setFromAxisAngle(UP, p.face + p.turn); this.grounded(p, b, dir, H.nod * g * clamp(d, .4, 1), vol);
    });
  }
  // Встала: стук, пыль, плита под ней просела, а верх по инерции клонится вперёд и качается обратно
  grounded(p, at, dir, nod, vol = 1) {
    const m = HEFT[p.kind].m; if (nod) this.heft.rock(p, dir, nod, 0, 0, .25 * vol); this.emit('stop', p, 1, vol); if (vol < 1) return;
    this.puff(at, .32, .34 + .16 * m, 3 + Math.round(3 * m)); this.shake = Math.max(this.shake, .010 + .014 * m); this.heft.jolt(at, .16 + .22 * m, p); this.heft.breath(at, m);
  }

  // Прыжок коня: присел, взлетел дугой, приземлился. Если внизу чужая фигура — charge (или копытами сверху, если рука у всадника не поднимается)
  async leap(p, a, b, victim, meet) {
    if (victim && p.K.bend) return this.charge(p, a, b, victim, meet);
    const d = a.distanceTo(b), face = new Q4().setFromAxisAngle(UP, p.face), q = new Q4(), tl = new V3(1, 0, 0).applyQuaternion(face), R = this.rate;
    const fwd = new V3(0, 0, -1).applyQuaternion(face).dot(b.clone().sub(a).normalize()) >= 0 ? 1 : -1;
    const top = victim ? victim.K.height + .55 : 1.25;
    this.emit('creak', p, .22 / R);
    await this.tween(.2 / R, (t) => { q.setFromAxisAngle(tl, .07 * fwd * Math.sin(t * Math.PI / 2)); p.g.quaternion.copy(q).multiply(face); });
    this.puff(a, .3, .4, 4); this.emit('jump', p);
    const land = victim ? victim.K.height + p.K.radius * .2 : 0, // удар — когда край наклонённого постамента коснулся макушки
      T1 = (.5 + .05 * d) / R;
    const heavy = this.heavy, high = (t) => (heavy ? t ** 1.18 : t); // тяжёлый: взлетает с трудом, падает быстрее
    await this.tween(T1, (t) => {
      p.g.position.lerpVectors(a, b, t); const u = high(t);
      p.g.position.y = land * t + 4 * (top - land * .5) * u * (1 - u);
      q.setFromAxisAngle(tl, fwd * lerp(.07, victim ? -.26 : -.05, ease(t)) + fwd * .24 * Math.sin(t * Math.PI) * (1 - t)); p.g.quaternion.copy(q).multiply(face);
    });
    if (victim) {
      this.shatter(victim, b.clone().sub(a).normalize(), p.g.position.clone().setY(victim.K.height * .75), 1.15, true);
      await this.tween(.3 / R, (t) => { p.g.position.y = land * (1 - t ** 1.7); q.setFromAxisAngle(tl, fwd * lerp(-.26, 0, ease(t))); p.g.quaternion.copy(q).multiply(face); });
    } else if (!heavy) await this.tween(.1 / R, (t) => { q.setFromAxisAngle(tl, fwd * lerp(-.05, 0, t)); p.g.quaternion.copy(q).multiply(face); });
    p.g.position.copy(b); p.g.quaternion.copy(face); this.landed(p, b, b.clone().sub(a).setY(0).normalize());
    await this.tween((heavy ? .06 : .16) / R, () => {});
  }

  // Конь берёт: поворачивается мордой на клетку жертвы, прыгает прямо на неё, чуть левее — меч в правой руке; опускаясь, рубит сверху; проносится сквозь обломки на её клетку
  // и встаёт как стоял. meet — лицо жертвы крупно, пока он в воздухе
  async charge(p, a, b, v, meet) {
    const R = this.rate, B = p.K.bend, M = BLOW.n, dir = b.clone().sub(a).setY(0).normalize(), H = v.K.height, to = this.toward(p, dir), aside = new V3(dir.z, 0, -dir.x).multiplyScalar(B.tips[0].at.dot(B.A[B.id.a0]) * ASIDE);
    const c = b.clone().addScaledVector(dir, -STAND).add(aside), low = clamp(H - 1.05, .12, .9), top = Math.max(1.3, low + .75), face = new Q4(), q = new Q4(), ax = new V3(dir.z, 0, -dir.x);
    const pose = (tilt) => { face.setFromAxisAngle(UP, p.face + p.turn); q.setFromAxisAngle(ax, tilt); p.g.quaternion.copy(q).multiply(face); };
    if (Math.abs(p.turn - to) > .01) await this.face(p, to); p.turn = to;
    this.emit('creak', p, .22 / R);
    await this.tween(.2 / R, (t) => pose(.07 * Math.sin(t * Math.PI / 2)));
    this.puff(a, .3, .4, 4); this.emit('jump', p);
    const L = p.life, act = (ang, k, down = 0) => (L ? this.stir(p, k, down, 0, ang) : this.arm(p, ang)); // ожил — в деле и торс всадника, и голова коня
    const UPTO = .5, CUT = .6, cut = (t) => clamp((t - CUT) / (1 - CUT), 0, 1) ** 2; // доля полёта: рука поднята; начал рубить
    const fly = (t) => {
      p.g.position.lerpVectors(a, c, t).setY(low * t + 4 * (top - low * .5) * t * (1 - t));
      const k = ease(Math.min(1, t / UPTO)); pose(lerp(.07, .12, ease(t)) + .24 * Math.sin(t * Math.PI) * (1 - t)); if (v.life) v.life.at.copy(p.g.position).setY(p.g.position.y + p.K.height * .75); // жертва следит за прыжком
      const ang = t < CUT ? M.up.map((x) => x * k) : this.blow(M, cut(t)); return act(ang, lerp(STIR, 1, k), cut(t));
    };
    if (v.life) { fly(1); this.gaze(v, { ...v.life, look: 1 }, v.ang); this.guard(v, 1); }
    let got = this.reach(p, v, CUT, .008, fly); for (let i = 0, more = 0; i < 2 && !got.hit; i++) { more = Math.min(.14, more + got.d); c.copy(b).addScaledVector(dir, more - STAND).add(aside); got = this.reach(p, v, CUT, .008, fly); } // не дотянулся — приземляется ближе
    const { end, at: point } = got; p.g.position.copy(a); pose(.07); act(null, STIR);
    const rise = (sec) => { if (v.life) this.tween(sec, (t) => this.guard(v, ease(t))); }; if (v.life) this.guard(v, 0);
    const T = (.56 + .05 * a.distanceTo(b)) / R * end, u = Math.min(.4, TAKEOFF / R / T);
    // между соседними клетками постаменту коня не пройти: кого он задел бы, приземляясь, тот на это время растворяется
    const c0 = p.g.position.clone(), way = [.55, .65, .75, .85, .93, 1].map((t) => { fly(t * end); return p.g.position.clone(); }); way.push(c.clone().lerp(b, .5).setY(0)); p.g.position.copy(c0); pose(.07); act(null, STIR);
    const near = [...this.all].filter((q) => q !== p && q !== v && way.some((w) => w.y < q.K.height && Math.hypot(w.x - q.g.position.x, w.z - q.g.position.z) < p.K.radius + q.K.radius + .06)); this.brush(near, !!this.film);
    if (meet) { // пока на экране лицо жертвы, прыжок почти замирает: удар зритель увидит целиком
      await this.tween(TAKEOFF / R, (t) => fly(t * u * end)); rise(.5);
      await Promise.all([meet(), this.tween(.5, (t) => fly(lerp(u, u + .08, t) * end))]); this.emit('swing', p, T * (.92 - u)); await this.tween(T * (.92 - u), (t) => fly(lerp(u + .08, 1, t) * end));
    } else { rise(T * .8); this.emit('swing', p, T); await this.tween(T, (t) => fly(t * end)); }
    this.emit('hit', p); this.shatter(v, dir, point, 1.15); if (L) L.at.copy(b).addScaledVector(dir, 3).setY(p.K.height * .86); // проносится сквозь обломки и смотрит вперёд
    await this.tween(.05 / R, () => {});
    const from = p.g.position.clone(), s0 = cut(end), tilt = lerp(.07, .12, ease(end));
    await this.tween(.36 / R, (t) => {
      const k = easeOut(t) * .5 + t * .5; p.g.position.lerpVectors(from, b, k).setY(from.y * (1 - t ** 1.7)); pose(lerp(tilt, 0, ease(t)));
      const d = ease(clamp((t - .4) / .6, 0, 1)); act(t < .4 ? this.blow(M, lerp(s0, 1, t / .4)) : M.low.map((x) => x * (1 - d)), 1 - d, lerp(s0, 1, Math.min(1, t / .4)));
      if (L) L.look = 1 - ease(clamp(t * 1.2, 0, 1));
    });
    this.brush([]); p.g.position.copy(b); act(null, 0); pose(0); if (L) this.tween(.22 / R, (t) => { if (p.life === L) { L.eyes = 1 - ease(t); if (t === 1) this.sleep(p); } });
    this.landed(p, b, dir); this.release(.32 / R);
    await this.tween(.1 / R, () => {}); const f = this.film, brisk = f && (f.short || f.brisk), turn = this.faceBack(p, brisk); if (!brisk) await turn; // разворачивается обратно уже под следующий ход
  }

  // Рыцарь приземлился: пыль кольцом, обломки подскакивают, плиты проседают, соседи вздрагивают, сам он качается
  landed(p, at, dir) {
    this.puff(at, .42, .6, 8); this.emit('land', p); for (const d of this.debris) d.quake(at, 1.2); this.shake = Math.max(this.shake, .05);
    if (this.heavy) { this.heft.rock(p, dir, HEFT.n.nod * this.heft.tall, .2, 0, .3); this.heft.jolt(at, .75, p); this.heft.breath(at, 1, 1.08); }
  }

  // Удар: замах, рывок, касание
  async strike(p, v, dir, stand, brisk) {
    if (p.K.bend) return this.swing(p, v, dir, stand, brisk);
    const R = this.rate, face = new Q4().setFromAxisAngle(UP, p.face + p.turn), q = new Q4(), ax = new V3(dir.z, 0, -dir.x);
    const back = stand.clone().addScaledVector(dir, -.16), hit = stand.clone().addScaledVector(dir, .07);
    const pose = (ang) => { q.setFromAxisAngle(ax, ang); p.g.quaternion.copy(q).multiply(face); p.g.position.y = Math.abs(Math.sin(ang)) * p.K.radius * .55; };
    this.emit('creak', p, .3 / R);
    await this.tween(.3 / R, (t) => { const k = ease(t); p.g.position.lerpVectors(stand, back, k); pose(-.17 * k); });
    this.emit('swing', p, .22 / R); await this.tween(.09 / R, () => {});
    await this.tween(.13 / R, (t) => { const k = easeIn(t); p.g.position.lerpVectors(back, hit, k); pose(lerp(-.17, .24, k)); });
    const pt = v.g.position.clone().addScaledVector(dir, -v.K.radius * .7).setY(Math.min(p.K.height, v.K.height) * .72);
    this.emit('hit', p); this.shatter(v, dir, pt, 1);
    await this.tween(.07 / R, () => {}); // мгновение неподвижности в точке удара
    await this.tween(.3 / R, (t) => { const k = ease(t); p.g.position.lerpVectors(hit, stand, k); pose(lerp(.24, 0, k)); });
    p.g.position.copy(stand); p.g.quaternion.copy(face);
  }

  // Обратно в обычное положение; brisk — успеть, пока возвращается камера
  faceBack(p, brisk) { return this.face(p, 0, brisk ? Math.min(.22 + .16 * Math.abs(p.turn), .4) / this.rate : 0); }

  // Повернуться на месте: to — угол от обычного положения
  face(p, to, sec, vol = 1) {
    const from = p.turn, q = new Q4(), d = Math.abs(to - from), me = p.spin; if (d < .01) return Promise.resolve();
    if (d > .3) this.emit('turn', p, sec || (.22 + .16 * d) / this.rate, .5 * vol);
    return this.tween(sec || (.22 + .16 * d) / this.rate, (t) => { if (p.spin !== me) return; p.turn = lerp(from, to, ease(t)); p.g.quaternion.copy(q.setFromAxisAngle(UP, p.face + p.turn)); });
  }

  // На какой угол от обычного положения повернуться, чтобы встать лицом по направлению dir
  toward(p, dir) { return wrap(Math.atan2(-dir.x, -dir.z) - p.face - (p.K.bend ? p.K.bend.fwd : 0)); }

  // Тяжёлый поворот всем телом, вместе с постаментом: короткий разгон, остановка с лёгкой отдачей, пыль из-под камня
  pivot(p, to, sec) {
    const from = p.turn, d = to - from, q = new Q4(); if (Math.abs(d) < .02 || p.gone) return Promise.resolve();
    const A = .3, Z = .24, V = 1 / (1 - (A + Z) / 2), STOP = .84, over = clamp(d * .05, -.045, .045); let puffed = 0, hit = false; const me = p.spin = {}; this.emit('turn', p, sec, clamp(.5 + Math.abs(d) * .4, .5, 1)); // spin — чей поворот сейчас идёт: settle его отменяет
    return this.tween(sec, (t) => {
      if (p.spin !== me) return;
      const u = Math.min(1, t / STOP), k = u < A ? V * u * u / (2 * A) : u < 1 - Z ? V * (u - A / 2) : 1 - V * (1 - u) ** 2 / (2 * Z), s = clamp((t - STOP) / (1 - STOP), 0, 1);
      p.turn = t === 1 ? to : from + d * k + over * Math.sin(s * Math.PI) * (1 - s * .4); p.g.quaternion.copy(q.setFromAxisAngle(UP, p.face + p.turn));
      if (t - puffed > .2 && t < STOP) { puffed = t; this.puff(p.g.position, p.K.radius * .9, .24, 2, .35); }
      if (!hit && t >= STOP) { hit = true; this.puff(p.g.position, p.K.radius * .95, .3, 3, .4); if (Math.abs(d) > .5) { this.emit('stop', p); this.shake = Math.max(this.shake, .008); } }
    });
  }

  // Поднять руку с оружием на углы ang (плечо, локоть, кисть); без углов — опустить. o — другие суставы по именам
  arm(p, ang, o) {
    const B = p.K.bend; if (!B) return null;
    const v = p.ang || (p.ang = B.J.map(() => 0)); for (let i = 0; i < 3; i++) if (B.id['a' + i] !== undefined) v[B.id['a' + i]] = ang ? ang[i] || 0 : 0;
    for (const k in o) if (B.id[k] !== undefined) v[B.id[k]] = o[k];
    if (p.life || v.some((x) => x)) this.limbs.add(p); else this.sleep(p);
    return v;
  }

  // Всё на место, глаза погасли: снова обычная неподвижная статуя
  sleep(p) { p.ang = p.life = p.gape = null; p.glow = 0; this.limbs.delete(p); if (p.K.swing && p.mesh.geometry !== p.K.body) { p.mesh.geometry = p.K.body; p.mesh.material = p.own || skin(p); this.shadows = true; } }

  // Углы на этот миг: движение и то, что осталось от позы покоя
  now(p) { const r = p.rest, v = p.ang, L = p.life || p.gape, k = 1 - (L ? L.look : 0); return r && k ? r.v.map((x, i) => x * k + (v ? v[i] : 0)) : v; }

  // Поза на этот кадр: взгляд, углы в шейдер, вершины тени
  flush(p) {
    if (p.gape && p.veil) { p.ang = p.gape = null; this.limbs.delete(p); p.mesh.geometry = p.K.body; return; } // соседа растворила камера
    const K = p.K, B = K.bend, M = moving(K, p.side), v = p.ang || (p.ang = B.J.map(() => 0)), L = p.life; if (L) this.gaze(p, L, v); else if (p.gape && !this.gawk(p, v)) return;
    const u = M.mat.userData.u, a = this.now(p); p.mesh.geometry = M.geo; p.mesh.material = M.mat; a.forEach((x, i) => { u.uAng.value[i] = x; }); u.uEyes.value = L ? L.eyes : 0; u.uGlow.value = p.glow || 0;
    const pos = M.geo.attributes.position; this.shape(K, a, K.n, pos.count, 1, pos.array, K.n * 3); pos.needsUpdate = true; this.shadows = true;
  }

  // Вершины фигуры в позе v: от from до to через step. Для тени — её грубая модель, для места касания — каждая вторая вершина самой статуи
  shape(K, v, from, to, step, out, at_) {
    const p = K.body.attributes.position, B = v && v.some((x) => x) && K.bend, b = K.body.attributes, o = new V3(), w = B ? B.J.map(() => 0) : null;
    for (let i = from, k = at_; i < to; i += step, k += 3) { o.fromBufferAttribute(p, i); if (B) { for (let j = 0; j < w.length; j++) w[j] = (j < 4 ? b.bend : b.bend2).getComponent(i, j & 3); bent(B, o, v, w); } o.toArray(out, k); }
    return out;
  }

  // ---------- статуя оживает ----------
  // Взгляд: голова поворачивается к цели насколько может, share — какую часть поворота берёт на себя торс
  gaze(p, L, v) {
    const B = p.K.bend, g = p.g.position, dx = L.at.x - g.x, dz = L.at.z - g.z, to = wrap(Math.atan2(-dx, -dz) - p.face - p.turn - B.fwd), max = (WAKE[p.kind] || 0).look || .8;
    if (L.share) v[B.id.yaw] = clamp(to * L.share, -.35, .35) * L.look;
    v[B.id.hy] = clamp(to - v[B.id.yaw], -max, max) * L.look; v[B.id.hp] = clamp(Math.atan2(L.at.y - g.y - p.K.height * .86, Math.hypot(dx, dz)) - v[B.id.pitch], -.34, L.up || .3) * L.look;
  }

  // Который из n вариантов взять: случайный, но не тот, что был в прошлый раз
  vary(what, n) { const T = this.took, was = T[what]; let i = Math.floor(Math.random() * n); if (i === was) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n; return (T[what] = i); }

  // Пробуждение: загораются глаза, сыплется пыль, голова поворачивается к цели q, share — с нею и торс.
  // way — как просыпается: 0 — сразу смотрит на цель, 1 — роняет голову и поднимает взгляд, 2 — сперва озирается в другую сторону
  rouse(p, q, sec, share = 0, way = 0, vol = 1) {
    if (!p.K.bend || !p.K.bend.eyes) return Promise.resolve();
    const L = p.life = { eyes: 0, look: 0, share, at: q.g.position.clone().setY(q.K.height * .86) }; let fell = 0, snorts = p.K.bend.nose ? [.45, .6] : []; p.glow = 0; this.arm(p);
    const g = p.g.position, to = L.at.clone(), first = way ? to.clone().sub(g).setY(0).normalize() : null; if (way === 1) first.multiplyScalar(.8).add(g).setY(0); else if (way) first.applyAxisAngle(UP, wrap(Math.atan2(-first.x, -first.z) - p.face - p.turn - p.K.bend.fwd) > 0 ? -1.3 : 1.3).add(g).setY(to.y);
    this.emit(share ? 'notice' : 'wake', p, 1, vol);
    return this.tween(sec / this.rate, (t) => {
      if (p.life !== L) return;
      if (t > snorts[0]) { if (snorts.length > 1) this.emit('snort', p, 1, vol < 1 ? .35 : 1); snorts.shift(); this.snort(p); }
      L.eyes = ease(clamp(t / .35, 0, 1)); L.look = first ? ease(clamp((t - .04) / .32, 0, 1)) : ease(clamp((t - .22) / .7, 0, 1));
      if (first) L.at.lerpVectors(first, to, ease(clamp((t - .42) / .42, 0, 1)));
      if (!share) this.stir(p, ease(clamp((t - .15) / .75, 0, 1)) * STIR); // расправляет плечи
      if (t - fell > .06) { fell = t; if (share) this.shed(p, 4, Math.random() < .25 ? 1 : 0); else this.shed(p, 8, this.film && this.film.look ? 1 : 2); } // крупно лицо — пыли в воздухе меньше, крошка та же
    });
  }

  // Торс и вторая рука нападающего: k — насколько в работе, down — от замаха (0) к концу удара (1), yaw — доворот
  stir(p, k, down = 0, yaw = 0, ang = null) {
    const W = WAKE[p.kind], o = { yaw }; for (const n of ['rise', 'pitch', 'l0', 'l1', 'n0']) if (W[n]) o[n] = lerp(W[n][0], W[n][1], down) * k;
    return this.arm(p, ang, o);
  }

  // Конь фыркает: из ноздрей — струйки каменной пыли
  snort(p) {
    if (this.effects === 'off') return; const B = p.K.bend, w = B.J.map((x, i) => (i === B.id.n0 ? 1 : 0)), o = new V3(), f = new V3(-Math.sin(B.fwd), -.55, -Math.cos(B.fwd)).applyQuaternion(p.g.quaternion); p.g.updateMatrixWorld();
    for (const q of B.nose) for (let i = 0; i < 2; i++) {
      const s = this.puffs.find((x) => !x.visible); if (!s) return; p.g.localToWorld(bent(B, o.copy(q), p.ang, w)); s.position.copy(o); s.userData.v.copy(f).multiplyScalar(.5 + i * .35);
      Object.assign(s.userData, { t: 0, life: .6 + i * .2, size: .10 + i * .05, o: .5 }); s.visible = true; s.material.opacity = 0; s.material.rotation = Math.random() * 6;
    }
  }

  // Каменная пыль и крошка осыпаются с плеч и головы
  shed(p, n, fog = 2) {
    const S = p.K.bend.shed; if (!S || this.effects === 'off') return; p.g.updateMatrixWorld();
    for (let i = 0; i < n && this.grits.length < GRITS; i++) {
      const q = p.g.localToWorld(S[Math.floor(Math.random() * S.length)].clone()), r = Math.random();
      this.grits.push({ p: q.add(new V3(Math.random() - .5, 0, Math.random() - .5).multiplyScalar(.09)), v: new V3(Math.random() - .5, .1, Math.random() - .5).multiplyScalar(.5), s: .005 + r ** 3 * .016, t: 0, life: .7 + Math.random() * .5, a: r * 6, w: (r - .5) * 14, c: CRUMB[p.side] });
      if (i < fog) { const s = this.puffs.find((x) => !x.visible); if (s) { s.position.copy(q); Object.assign(s.userData, { t: 0, life: .8 + r * .5, size: .2 + r * .2, o: .30 }); s.userData.v.set((r - .5) * .2, -.28, (Math.random() - .5) * .2); s.visible = true; s.material.opacity = 0; } }
    }
  }

  // Лицо жертвы крупно, полсекунды: глаза загорелись, она заметила нападающего. from — откуда он ударит, turn — на сколько она к нему повернулась
  async meet(film, v, p, from, turn) {
    if (this.film !== film || !v.K.bend || !v.K.bend.eyes) return;
    this.notice(v, p, .4, from); const B = v.K.bend, E = B.eyes, to = wrap(Math.atan2(v.g.position.x - from.x, v.g.position.z - from.z) - v.face - B.fwd - turn), max = (WAKE[v.kind] || 0).look || .8, yaw = clamp(to * .35, -.35, .35);
    const hy = clamp(to - yaw, -max, max), ang = B.J.map(() => 0), all = ang.map((x, i) => (B.J[i] && ['yaw', 'hy'].some((k) => B.id[k] === i) ? 1 : 0)); ang[B.id.yaw] = yaw; ang[B.id.hy] = hy;
    const at = bent(B, new V3(...E[0]).add(new V3(...E[1])).multiplyScalar(.5), ang, all);
    at.applyAxisAngle(UP, v.face + turn).add(v.g.position); at.y -= .02;
    film.face({ at, half: (WAKE[v.kind] || 0).half || .14, head: v.face + turn + B.fwd + yaw + hy, body: v.face + turn + B.fwd, from, mask: this.mask(v, ang, turn), up: p.kind === 'n' ? .2 : 0 });
    await this.wait(.5); film.back();
  }

  // Что у самой статуи может закрыть ей лицо: посох, щит, рука, морда коня. Точки в мире для позы ang и поворота постамента turn; eyes — глаза и рот
  mask(p, ang = p.K.bend.J.map(() => 0), turn = p.turn) {
    const K = p.K, B = K.bend, E = B.eyes, A = K.body.attributes, w = B.J.map(() => 0), o = new V3(), h = p.face + turn, c = Math.cos(h), s = Math.sin(h), g = p.g.position, weigh = (i) => { for (let j = 0; j < w.length; j++) w[j] = (j < 4 ? A.bend : A.bend2).getComponent(i, j & 3); return w; }, out = (v) => v.set(v.x * c + v.z * s + g.x, v.y + g.y, v.z * c - v.x * s + g.z);
    if (!K.masks) { const y = (E[0][1] + E[1][1]) / 2, seen = new Set(), l = []; for (let i = 0; i < K.n; i++) { const Y = A.position.getY(i); if (Y < y - .6 || Y > y + .4 || weigh(i)[B.id.hy] > .5) continue; const k = [A.position.getX(i), Y, A.position.getZ(i)].map((x) => Math.round(x / .035)).join(); if (!seen.has(k)) { seen.add(k); l.push(i); } } K.masks = l; }
    const pts = new Float32Array(K.masks.length * 3); K.masks.forEach((i, n) => out(bent(B, o.fromBufferAttribute(A.position, i), ang, weigh(i))).toArray(pts, n * 3));
    const all = B.J.map((x, i) => (['rise', 'yaw', 'pitch', 'hy', 'hp'].some((k) => B.id[k] === i) ? 1 : 0)), eyes = E.slice(0, 2).map((e) => new V3(...e)); eyes.push(eyes[0].clone().add(eyes[1]).multiplyScalar(.5)); eyes[2].y -= .08; eyes.forEach((e) => out(bent(B, e, ang, all))); return { eyes, pts };
  }

  // Где сейчас середина головы
  head(p) { const K = p.K, B = K.bend, S = skull(K), h = p.face + p.turn, all = B.J.map((x, i) => (['rise', 'yaw', 'pitch', 'hy', 'hp'].some((k) => B.id[k] === i) ? 1 : 0)); return bent(B, new V3(S.cx, S.lo + .1, S.cz), p.ang || all.map(() => 0), all).applyAxisAngle(UP, h).add(p.g.position); }

  // На сколько жертве повернуться на постаменте: лицом к тому, кто ударит с места from, и чуть к зрителю
  turnTo(v, from, film) {
    const g = at(v.sq), h = Math.atan2(g.x - from.x, g.z - from.z), open = clamp(wrap(film.shot.az - Math.PI - h), -OPEN, OPEN); return wrap(h + open - v.face - (v.K.bend ? v.K.bend.fwd : 0));
  }

  // Жертва заметила: глаза, взгляд. Конь бьёт в прыжке — смотрит на него вверх
  notice(v, p, sec = .5, from = p.g.position) {
    if (!v.K.bend || !v.K.bend.eyes) return;
    this.rouse(v, p, sec, .35); v.life.at.copy(from).setY(p.K.height * .86); if (p.kind === 'n') v.life.up = .45;
  }

  // Поза, в которой жертву застанет удар: щит вверх, корпус назад; k — насколько уже встала в неё
  guard(v, k) {
    const G = (WAKE[v.kind] || {}).guard, o = {}; if (!v.life || !G) return null;
    for (const n in G) o[n] = G[n] * k;
    return this.arm(v, null, o);
  }

  // ---------- соседи ----------
  // До трёх ближайших к бою статуй поворачивают к нему голову, в миг удара вздрагивают и, пока победитель встаёт на клетку, снова замирают.
  // Оживлённая модель одна на фигуру и сторону, поэтому таких же, как бойцы, и двух одинаковых среди них нет; кого камера растворяет — тоже
  onlook(film, p, v, sec) {
    const c = v.g.position, key = (q) => q.kind + q.side, used = new Set([key(p), key(v)]), far = (q) => Math.hypot(q.g.position.x - c.x, q.g.position.z - c.z), list = this.gapers = [];
    for (const q of [...this.all].sort((x, y) => far(x) - far(y))) { if (list.length === 3 || far(q) > 2.5) break; if (q === p || q === v || used.has(key(q)) || q.veil || !q.K.bend || !q.K.bend.eyes) continue; used.add(key(q)); list.push(q); }
    list.forEach((q, i) => this.wait(sec * (.3 + .3 * i)).then(() => {
      if (this.gapers !== list || this.film !== film || !this.all.has(q) || q.veil || q.ang) return; const G = q.gape = { at: c.clone().setY(v.K.height * .7), look: 0, jerk: 0, share: .3 }; this.limbs.add(q);
      this.tween((.4 + .1 * i) / this.rate, (t) => { if (this.gapers === list) G.look = .85 * ease(t); });
    }));
  }
  flinch(at) { // вздрогнули: ближние раньше. По настоящему времени: замедление удара их не касается
    for (const q of this.gapers) if (q.gape) { const G = q.gape, d = Math.min(.25, q.g.position.distanceTo(at) * .09); this.tween(.5, (t) => { const u = clamp((t - d) / (1 - d), 0, 1); G.jerk = u < .16 ? easeOut(u / .16) : 1 - ease((u - .16) / .84); }, true); }
  }
  release(sec) { // отвернулись и снова камень
    for (const q of this.gapers) { const G = q.gape; if (!G) continue; const k = G.look; this.tween(sec, (t) => { if (q.gape !== G) return; G.look = k * (1 - ease(t)); G.fade = 1 - t; if (t === 1) this.sleep(q); }); } this.gapers = [];
  }
  gawk(p, v) { // поза соседа на этот кадр; ничего не изменилось — вершины тени не пересчитываем
    const G = p.gape, W = (WAKE[p.kind] || {}).guard || { pitch: .12 }, B = p.K.bend, k = G.jerk * (G.fade ?? 1), s = G.look + k * 7; if (s === G.was) return false; G.was = s;
    for (const n in W) if (B.id[n] !== undefined) v[B.id[n]] = W[n] * k * (n === 'pitch' ? .8 : .3); this.gaze(p, G, v); return true;
  }

  // Углы руки по ходу удара: s — 0 замах, 1 — рука внизу
  blow(M, s) { return M.up.map((u, i) => lerp(u, M.low[i], Math.min(1, s * M.lag[i]))); }

  // Когда и где оружие достанет жертву: step(t) ставит нападающего в положение t и возвращает углы руки. Точки оружия против вершин её оболочки; не достало —
  // берём миг, когда оно ближе всего. Возвращает { end — когда, at — место на жертве, hit — коснулось ли, d — зазор }
  reach(p, v, from, dt, step) {
    const hull = this.shape(v.K, v.life ? v.ang : this.now(v), 0, v.K.n, 2, new Float32Array(Math.ceil(v.K.n / 2) * 3), 0), o = new V3(), vq = v.g.quaternion.clone().invert(), best = { d: 1e9, i: 0, end: 1, hit: false };
    for (let t = from; t <= 1 && !best.hit; t += dt) {
      const ang = step(t); p.g.updateMatrixWorld();
      for (const { at: q, r } of p.K.bend.tips) {
        p.g.localToWorld(bent(p.K.bend, o.copy(q), ang, p.K.bend.tipw)).sub(v.g.position).applyQuaternion(vq);
        const near = Math.max(r * .8, .06) ** 2; // вершины оболочки редкие: тонкий клинок прошёл бы между ними
        for (let i = 0; i < hull.length; i += 3) {
          const d = (hull[i] - o.x) ** 2 + (hull[i + 1] - o.y) ** 2 + (hull[i + 2] - o.z) ** 2;
          if (d < best.d) { best.d = d; best.i = i; best.end = t; if (d < near) best.hit = true; }
        }
        if (best.hit) break;
      }
    }
    best.at = v.g.localToWorld(new V3().fromArray(hull, best.i)); best.d = Math.sqrt(best.d); return best;
  }

  // Удар рукой: замах с доворотом корпуса, рука идёт сверху вниз и останавливается там, где оружие коснулось камня; оттуда и летят обломки.
  // Ожившая фигура доворачивается торсом, а не вся вместе с постаментом, расправляет плечи, а потом застывает
  async swing(p, v, dir, stand, brisk) {
    const R = this.rate, B = p.K.bend, M = BLOW[p.kind], L = p.life, W = L && WAKE[p.kind], ax = new V3(dir.z, 0, -dir.x), face = new Q4(), q = new Q4(), base = p.turn;
    const tip = B.tips[0].at, aim = M.aim ?? Math.atan2(tip.x, B.J[B.id.a0].distanceTo(tip)); // оружие сбоку от середины: на столько довернуться, чтобы попасть
    const room = Math.hypot(v.g.position.x - stand.x, v.g.position.z - stand.z) - p.K.radius - v.K.radius - .006, tall = Math.min(p.K.height, v.K.height) * .85; // постамент подъезжает вплотную, но не въезжает в чужой: остальное — наклоном
    const pose = (ang, twist, lean, push, k = 0, down = 0) => { // k — насколько торс в работе, down — от замаха к концу удара
      const far = Math.max(0, push - room), tilt = Math.min(.29, lean * (W ? .55 : 1) + far / tall);
      p.turn = base + (W ? 0 : twist); face.setFromAxisAngle(UP, p.face + p.turn); q.setFromAxisAngle(ax, tilt); p.g.quaternion.copy(q).multiply(face);
      p.g.position.copy(stand).addScaledVector(dir, push - far).setY(Math.abs(Math.sin(tilt)) * p.K.radius);
      return W ? this.stir(p, k, down, twist, ang) : this.arm(p, ang);
    };
    let more = 0; // не дотянулась — подаётся вперёд ещё на столько
    const blow = (s) => { const k = Math.min(1, s * 1.6); return pose(this.blow(M, s), lerp(M.twist, aim, k), lerp(M.lean[0], M.lean[1], k), lerp(M.push[0], M.push[1] + more, k), 1, k); };
    const p0 = p.g.position.clone(), q0 = p.g.quaternion.clone(); if (v.life) { this.gaze(v, { ...v.life, look: 1 }, v.ang); this.guard(v, 1); }
    let got = this.reach(p, v, .2, .02, blow); for (let i = 0; i < 2 && !got.hit; i++) { more = Math.min(.14, more + got.d); got = this.reach(p, v, .2, .02, blow); }
    const { end, at: point } = got;
    if (v.life) this.guard(v, 0); p.turn = base; p.g.position.copy(p0); p.g.quaternion.copy(q0); if (W) this.stir(p, STIR); else this.arm(p);
    const T = M.sec, on = Math.max(end, .87), last = this.blow(M, on); // после касания оружие проходит дальше, сквозь обломки
    this.emit('creak', p, T[0] / R); let fell = 0;
    if (v.life) this.tween((T[0] + T[1]) / R, (t) => this.guard(v, ease(clamp(t * 1.25 - .15, 0, 1))));
    await this.tween(T[0] / R, (t) => {
      const k = ease(t), e = ease(clamp(t * 1.5 - .5, 0, 1)); pose(M.up.map((u, i) => u * (i && !M.even ? e : k)), M.twist * k + (M.round || 0) * Math.sin(Math.PI * ease(clamp(t * 1.1, 0, 1))), M.lean[0] * k, M.push[0] * k, lerp(STIR, 1, k));
      if (L && t - fell > .16) { fell = t; this.shed(p, 5); }
    });
    this.emit('swing', p, (T[1] + T[2]) / R); await this.tween(T[1] / R, () => {});
    await this.tween(T[2] / R, (t) => blow(end * t * t));
    this.emit('hit', p); this.shatter(v, dir, point, 1.1);
    await this.tween(.06 / R, () => {}); // мгновение неподвижности в точке удара
    await this.tween(T[3] / R, (t) => blow(lerp(end, on, easeOut(t))));
    const k0 = Math.min(1, on * 1.6);
    const f = this.film; if (f && f.fatal && f.goal && !this.hurry) return; // мат: так и застывает до склейки
    if (brisk && L && W) { // выпрямилась — и сразу на клетку, рука опускается уже на ходу
      await this.tween(.18 / R, (t) => { const e = 1 - ease(t); pose(last.map((x) => x * lerp(.55, 1, e)), aim * lerp(.55, 1, e), M.lean[1] * k0 * e, (M.push[1] + more) * k0 * e, lerp(.55, 1, e), 1); });
      p.turn = base; p.g.position.copy(stand); p.g.quaternion.setFromAxisAngle(UP, p.face + base);
      this.tween(T[4] * .8 / R, (t) => { if (p.life !== L) return; const k = .55 * (1 - ease(t)); this.stir(p, k, 1, aim * k, last.map((x) => x * k)); L.look = 1 - ease(clamp(t * 1.3, 0, 1)); L.eyes = 1 - ease(clamp(t * 1.5 - .5, 0, 1)); if (t === 1) this.sleep(p); }); return;
    }
    await this.tween((T[4] + (L ? .06 : 0)) / R, (t) => {
      const k = (1 - ease(t)) * k0; pose(last.map((x) => x * k / k0), aim * k, M.lean[1] * k, (M.push[1] + more) * k, k / k0, 1);
      if (L) { L.look = 1 - ease(clamp(t * 1.3, 0, 1)); L.eyes = 1 - ease(clamp(t * 1.5 - .5, 0, 1)); }
    });
    p.turn = base; p.g.position.copy(stand); p.g.quaternion.setFromAxisAngle(UP, p.face + base); this.sleep(p);
  }

  shatter(v, dir, point, power = 1, down, keep, trail) { // keep — куски не рассыпаются в пыль, а остаются лежать; trail(откуда) — дорога для короны короля
    const R = this.rate, K = v.K, g = v.g, mats = [K.mat[v.side], K.cut[v.side]], list = [], rnd = Math.random, pose = this.now(v), heavy = this.heavy && !dir.y; // heavy — удар, а не превращение: оно раскалывает пешку изнутри (dir вверх)
    g.updateMatrixWorld();
    const eye = this.film && !this.film.quiet ? this.film.toEye() : null, side = eye && new V3(eye.z, 0, -eye.x); // в кино обломки летят к зрителю и в стороны, а не за край кадра
    const hat = eye && K.parts.reduce((a, c) => (c.c.y > a.c.y ? c : a)); // верхушка (шляпа, корона, митра) — прямо на зрителя, чуть мимо
    for (const c of K.parts) {
      const m = new T.Mesh(c.geo, mats); m.castShadow = c.cast; m.receiveShadow = true; m.onBeforeShadow = outer; m.onAfterShadow = whole;
      const own = new Q4(); m.position.copy(c.w && pose ? bent(K.bend, c.c.clone(), pose, c.w, own) : c.c).applyMatrix4(g.matrixWorld); m.quaternion.copy(g.quaternion).multiply(own); this.scene.add(m); // из той позы, в которой застал удар
      const o = m.position.clone().sub(point), dist = o.length(), k = power * (heavy ? clamp(1.85 - dist * 1.25, .30, 1.7) : clamp(1.65 - dist * .95, .35, 1.5)), small = clamp(.018 / (c.vol + .006), .6, 1.7);
      const vel = o.normalize().multiplyScalar((down ? 1.5 : 1.1) * k * small).addScaledVector(dir, (down ? .5 : 1.7) * k * small);
      vel.y = Math.abs(vel.y) * .45 + (.4 + rnd() * 1.0) * k * small * (m.position.y > .3 ? 1 : .5);
      vel.x += (rnd() - .5) * .8; vel.z += (rnd() - .5) * .8;
      if (eye) { vel.addScaledVector(dir, -(down ? .3 : 1.0) * k * small).addScaledVector(eye, (.3 + rnd() * .9) * k * small).addScaledVector(side, (rnd() - .5) * 2.2 * k * small); if (c === hat) vel.copy(eye).multiplyScalar(2.3).addScaledVector(side, rnd() < .5 ? -.45 : .45).setY(3.1); if (c.r > .07 && !this.film.solo) this.film.steer(m.position, vel, c.r); }
      list.push({ m, c, vel, spin: new V3(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(7 * k * small), late: dist * .09, f: 2.2 + rnd() * .45 });
    }
    v.gone = g.position.clone(); this.drop(v); if (this.film) this.slow = this.film.short ? .22 : 0; // удар: время почти замирает
    this.emit('break', v, power);
    this.shake = Math.max(this.shake, (.05 + K.height * .05) * power);
    this.flash.position.copy(point); this.flash.visible = true;
    if (heavy) this.impact(v, point, dir, power); else this.tween(.2, (t) => { this.flash.scale.setScalar(.5 + 1.6 * easeOut(t)); this.flash.material.opacity = .85 * (1 - t); if (t === 1) this.flash.visible = false; });
    const base = g.position.clone().setY(0);
    this.puff(base, .5, 1.0, 9, 1.1); this.puff(base.clone().setY(K.height * .5), .35, .8, 6, 1); this.spray(point, dir, v.side, 34);
    for (const p of this.all) (p.was || (p.was = new V3())).copy(p.g.position);
    for (const d of this.debris) for (const x of d.list) x.f = Math.min(x.f, d.t); // прежние обломки уступают место новым
    const top = trail && list.find((x) => x.c === K.crown), way = top && trail(top.m.position), D = new Rubble(this, way ? list.filter((x) => x !== top) : list, { rate: R, from: g.position.clone(), height: K.height, side: v.side, kind: v.kind, wave: heavy, keep }); if (heavy) this.heft.split(v, list, point, () => D.apart); if (way) D.crown = new Crown(D, top.c, top.m, way); if (this.easy) D.ease(); if (eye && !this.film.solo) D.seen = 0; this.debris.add(D); this.wake();
  }

  // Миг касания: всё замирает на три кадра, из-под оружия бьёт пыль, плиты и соседи вздрагивают — в тот же кадр, что и звук
  impact(v, at, dir, power) {
    this.freeze = STOP; this.emit('quake', v, power); this.flinch(at); this.heft.jolt(v.g.position, .8 * power + .25 * HEFT[v.kind].m, v);
    this.tween(.16, (t) => { this.flash.scale.setScalar(.22 + .75 * easeOut(t)); this.flash.material.opacity = .9 * (1 - t) ** 1.5; if (t === 1) this.flash.visible = false; }, true); // короткая вспышка: трещину она не закрывает
    const side = new V3(dir.z, 0, -dir.x), c = new V3();
    for (let i = 0; i < 12; i++) { // пыль — веером вбок и вверх от места удара, самая быстрая — сразу
      const s = this.puffs.find((x) => !x.visible); if (!s) return; const a = i * 2.4, f = .5 + Math.random(); c.copy(side).multiplyScalar(Math.cos(a) * 1.9 * f).addScaledVector(dir, (.6 - (i % 3)) * f); c.y = (Math.sin(a) * 1.3 + .35) * f;
      s.position.copy(at).addScaledVector(c, .04); s.userData.v.copy(c); Object.assign(s.userData, { t: 0, life: .55 + Math.random() * .5, size: .10 + Math.random() * .26, o: .55, fast: .4 }); s.visible = true; s.material.opacity = 0; s.material.rotation = a;
    }
  }

  puff(pos, r, size, n, power = .6) {
    if (this.effects === 'off') return;
    for (let i = 0; i < n; i++) {
      const s = this.puffs.find((x) => !x.visible); if (!s) return;
      const a = Math.random() * 6.283, sp = r * (.6 + Math.random());
      s.position.set(pos.x + Math.cos(a) * r, pos.y + .06 + Math.random() * .1, pos.z + Math.sin(a) * r);
      Object.assign(s.userData, { t: 0, life: .7 + Math.random() * .7, size: size * (.7 + Math.random() * .6), o: .30 * Math.min(1, power + .2) }); s.userData.v.set(Math.cos(a) * sp * power * 1.6, .12 + Math.random() * .3 * power, Math.sin(a) * sp * power * 1.6);
      s.visible = true; s.material.opacity = 0; s.material.rotation = a;
    }
    this.wake();
  }

  // Крошка на месте раздавленного или рассыпавшегося обломка
  crumbs(pos, n, side, r, h) {
    if (this.effects === 'off') return;
    for (let i = 0; i < n && this.grits.length < GRITS; i++) {
      const a = Math.random() * 6.283, d = Math.random(), v = new V3(Math.cos(a) * (.3 + d * .6), Math.random() * .5, Math.sin(a) * (.3 + d * .6)); this.grits.push({ p: new V3(pos.x + Math.cos(a) * d * r, pos.y - h + Math.random() * h, pos.z + Math.sin(a) * d * r), v, s: .008 + Math.random() ** 3 * .030, t: 0, life: .8 + Math.random() * .7, a, w: (Math.random() - .5) * 16, c: CRUMB[side] });
    }
  }

  spray(pos, dir, side, n) {
    for (let i = 0; i < n && this.grits.length < GRITS; i++) {
      const v = new V3(Math.random() - .5, Math.random() * .9, Math.random() - .5).normalize().multiplyScalar(1 + Math.random() * 2.4).addScaledVector(dir, 1.2);
      this.grits.push({ p: pos.clone(), v, s: .009 + Math.random() ** 3 * .034, t: 0, life: 1.1 + Math.random() * .8, a: Math.random() * 6, w: (Math.random() - .5) * 16, c: CRUMB[side] });
    }
  }

  async castleRook([f, t], quick) {
    const p = this.pieces.get(f); if (!p) return;
    const a = at(f), b = at(t); this.pieces.delete(f); p.sq = t; this.pieces.set(t, p);
    if (quick) return this.glide(p, a, b, .16, true);
    // ладья обходит короля сзади, по краю доски
    const out = Math.sign(a.z) * .86, m1 = a.clone(), m2 = b.clone(), face = p.g.quaternion.clone(); m1.z += out; m2.z += out;
    const T0 = .9 / this.rate, c = new T.CatmullRomCurve3([a, a.clone().lerp(m1, .8).lerp(m2, .12), a.clone().lerp(b, .5).setZ(a.z + out), m2.clone().lerp(b, .2).lerp(m1, .12), b], false, 'catmullrom', .5);
    this.emit('slide', p, T0);
    if (this.heavy) { // той же тяжёлой поступью, что и обычный шаг, наклон — вдоль поворота пути
      const H = HEFT.r, L = c.getLength(), e = new V3(); return this.tween(T0, (k) => {
        const o = this.heft.go(H, k, L, T0), u = clamp(o.k, 0, 1); c.getPointAt(u, p.g.position); c.getTangentAt(u, e); e.setY(0).normalize(); p.g.quaternion.setFromAxisAngle(AX.set(e.z, 0, -e.x), o.pitch * this.heft.tall).multiply(face);
        if (k === 1) { p.g.position.copy(b); p.g.quaternion.copy(face); this.grounded(p, b, e, H.nod * this.heft.tall); }
      });
    }
    await this.tween(T0, (k) => { c.getPoint(ease(k), p.g.position); p.g.position.y = Math.abs(Math.sin(k * T0 * 41)) * .008 * Math.sin(k * Math.PI); if (k === 1) { p.g.position.copy(b); p.g.quaternion.copy(face); } });
    this.puff(b, .3, .42, 3); this.emit('stop', p);
  }

  swap(p, k) { const sq = p.sq; this.drop(p); const n = this.makePiece(p.side + k, sq); this.pieces.set(sq, n); return n; }

  // ---------- шах, превращение и мат в кино ----------
  // Встать как стояла: без поворота, глаза погасли
  settle(p) { if (!p || !this.all.has(p)) return; p.spin = null; p.turn = 0; p.g.quaternion.setFromAxisAngle(UP, p.face); this.sleep(p); }

  // С какой стороны снимать: статуя поворачивается — оттуда, откуда она начала, тогда в кадре лицо, а не затылок
  sides(d, l) { return Math.abs(d) > .3 ? l.map((x) => -Math.sign(d) * x) : l.flatMap((x) => [x, -x]); }

  // Повернуться в крупном кадре. Если далеко, начало поворота остаётся за склейкой: иначе в кадре сначала затылок
  pivotIn(film, p, to, sec) {
    const go = () => { if (!p.life) return; const d = to - p.turn; if (Math.abs(d) > .8) { p.turn = to - Math.sign(d) * .8; p.g.quaternion.setFromAxisAngle(UP, p.face + p.turn); this.shadows = true; } return this.wait(.12).then(() => p.life && this.pivot(p, to, sec)); };
    if (film.k === 1) go(); else this.wait(film.blink).then(go); // первый кадр: картинка гаснет за 0,16 с
  }

  // Та, что нападает на короля, крупно: просыпается, поворачивается к нему, приподнимает оружие
  async threat(film, q, k, sec, mate) { // mate — смотрим снизу, от самой доски: не спутать с шахом
    const to = this.toward(q, k.g.position.clone().sub(q.g.position).setY(0).normalize()), T = Math.min(.6, pivotTime(to - q.turn)), knight = q.kind === 'n', up = (BLOW[q.kind] || {}).up;
    if (!film.single({ p: q, at: q.g.position.clone().setY(q.K.height * (knight ? .66 : .74) * (mate ? .86 : 1)), size: film.bust(q) * (mate ? 1.35 : 1.08), pol: mate ? 1.74 : 1.5, head: q.face + to + q.K.bend.fwd, offs: knight ? [.3, .5, .7, .9] : this.sides(to - q.turn, [.4, .6, .85]), sec })) return;
    const up_ = this.rouse(q, k, .5, 0, mate ? 0 : this.vary(q.kind, 3)); this.pivotIn(film, q, to, T); await up_;
    await this.tween(Math.max(.1, sec - .5), (t) => { if (q.life) this.stir(q, lerp(STIR, 1, ease(t)), 0, 0, up && up.map((x) => x * .35 * ease(t))); });
  }

  // Лицо короля крупно: глаза загорелись, он поворачивается к тому, кто нападает. lost — это мат: опускает голову, глаза гаснут
  async alarm(film, k, q, sec, say, lost) {
    const g = k.g.position, dir = q ? q.g.position.clone().sub(g).setY(0).normalize() : new V3(0, 0, -1).applyAxisAngle(UP, k.face), to = this.toward(k, dir), turn = Math.abs(to) > .6 ? to - Math.sign(to) * .4 : 0, at_ = g.clone().addScaledVector(dir, .06);
    // шах — один из трёх кадров: вровень с глазами, снизу или с наездом от пояса; мат — сверху, на опущенную голову
    const V = lost ? { pol: 1.18, size: 1.25, offs: [.4, .6, .8] } : [{ pol: 1.5, size: 1, offs: [.25, .4, .6, .8] }, { pol: 1.66, size: 1.12, offs: [.55, .75, .95] }, { pol: 1.47, size: 1.75, offs: [.3, .5, .7], push: .92 }][this.vary('лицо', 3)], size = Math.max(.33, .17 / film.asp); at_.setY(k.K.height * .845);
    if (!film.single({ p: k, at: at_, size: size * V.size, head: k.face + to, offs: this.sides(turn - k.turn, V.offs), pol: V.pol, fov: 28, sec })) return say(); if (V.push) film.move(at_.clone(), size * V.push, .45);
    if (film.k === 1) say(); else this.wait(film.blink).then(say); // объявляем, когда в кадре уже король
    this.rouse(k, q || { g: { position: g.clone().add(dir) }, K: k.K }, .5, .35, lost ? 0 : this.vary('взгляд', 3)); this.pivotIn(film, k, turn, Math.min(.6, pivotTime(turn))); const L = k.life, eye = L.at.clone(), down = g.clone().addScaledVector(dir, .9).setY(.2);
    if (!lost) return this.wait(sec);
    await this.wait(sec * .55); this.emit('dim', k); L.up = .3; await this.tween(sec * .45, (t) => { if (k.life === L) { L.at.lerpVectors(eye, down, ease(t)); L.eyes = 1 - ease(clamp((t - .35) / .6, 0, 1)) * (.85 + .15 * Math.sin(t * 40)); } });
  }

  // Мат: зал темнеет уже на последнем ходу, остаются лунный свет и глаза
  // Свет по итогу партии, см. tone в js/hall.js: 1 — теплеет, −1 — холоднеет, 0 — обычный
  warmth(to, sec = .5) { if (to === this.mood && !this.turning) return; const from = this.mood, me = this.turning = {}; this.tween(sec, (t) => { if (this.turning !== me) return; this.mood = lerp(from, to, ease(t)); if (t === 1) this.turning = null; }, true); }
  darken(to, sec) { const from = this.gloom, me = this.dusking = {}; if (!sec) { this.gloom = to; this.wake(); } else this.tween(sec, (t) => { if (this.dusking === me) this.gloom = lerp(from, to, t); }, true); }

  // Шах не первый за партию: крупно лицо не показываем — король вспыхивает изнутри, глаза горят. Ждать этого никому не нужно
  glint(k) {
    if (!k || !k.K.bend || !k.K.bend.eyes || k.life || this.still || this.kino === 'off' || this.effects === 'off') return;
    const L = k.life = { eyes: 0, look: 0, share: 0, at: k.g.position.clone().setY(k.K.height) }; this.arm(k);
    this.tween(.95, (t) => { if (k.life !== L) return; const f = Math.min(1, t / .16) * (1 - ease(clamp((t - .4) / .6, 0, 1))); L.eyes = f; k.glow = 1.1 * f; if (t === 1) this.sleep(k); });
  }

  // Шах. c: { k — клетка короля, by — клетка того, кто нападает, say — объявить }. seen — нападающего только что показали. Возвращает показ, если он идёт
  // Показ шаха из одних крупных кадров
  expose(c) { const k = this.pieces.get(c.k), q = this.pieces.get(c.by); return k && q && k.K.bend && k.K.bend.eyes && q.K.bend && q.K.bend.eyes ? this.shoot({ p: q, a: q.g.position, solo: true }) : null; }
  async inCheck(c, film, seen) {
    const k = this.pieces.get(c.k), q = this.pieces.get(c.by); if (c.again) { this.glint(k); c.say(); return film; }
    const can = k && q && k.K.bend && k.K.bend.eyes && q.K.bend && q.K.bend.eyes, all = this.kino === 'all'; if (!film) film = this.expose(c);
    if (!film || !can || !film.goal) { c.say(); return film; }
    if (!film.quiet && !film.solo) { this.settle(film.p); this.brush([], true); } const brief = film.short; film.short = false; film.after = () => { this.settle(q); this.settle(k); };
    if (!seen && !brief) await this.threat(film, q, k, all ? 1 : .8 - .14 * film.fade); // .8 — вместе с затемнением
    await this.alarm(film, k, q, seen || brief ? .95 : all ? 1.2 : .9, c.say); return film;
  }

  // Превращение: пешка трескается, из-под камня поднимается новая статуя. В кино — поднимает голову и светится изнутри, камера отъезжает за новой фигурой. Возвращает показ, если он идёт
  async promote(p, k, film, mate) { // mate — быстрее: впереди ещё король
    const sq = p.sq, y = p.g.position.y, g = p.g.position.clone(), ahead = new V3(0, 0, -1).applyAxisAngle(UP, p.face), offs = [.45, -.45, .65, -.65, .9, -.9, 1.15, -1.15];
    const R = mate ? 2 : film ? 1.35 : 1; if (!film && p.K.bend && p.K.bend.eyes) film = this.shoot({ p, a: g, solo: true }); if (film) film.short = false; // после взятия — быстрее
    const big = film && film.goal && film.single({ p, at: g.clone().setY(p.K.height * .76), size: film.bust(p), head: p.face, offs, sec: 3.2, pol: 1.53 }), up = (K) => [g.clone().setY(K.height * .60), K.height * (K.letter === 'n' ? .78 : .62)]; if (big) film.expect(...up(this.kinds[LETTER[k]]));
    if (big) {
      this.settle(p); this.brush([], true); await this.wait(.16 / R); this.rouse(p, p, .5 / R); this.emit('magic', p, 1.2 / R); p.life.at.copy(g).addScaledVector(ahead, 1).setY(2.3); p.life.up = .5; await this.wait(.5 / R); let fell = 0;
      await this.tween(.7 / R, (t) => { if (!p.life) return; p.glow = 1.6 * easeIn(t); p.g.position.y = y + Math.abs(Math.sin(t * 60)) * .010 * t; if (t - fell > .1) { fell = t; this.shed(p, 8, 1); } });
    } else { this.emit('magic', p, .45 / this.rate); await this.tween(.45 / this.rate, (t) => { p.g.position.y = y + Math.abs(Math.sin(t * 60)) * .012 * t; }); }
    p.g.position.y = y;
    this.shatter(p, new V3(0, .001, 0), g.clone().setY(.35), .8);
    const n = this.makePiece(p.side + k, sq); this.pieces.set(sq, n); n.g.position.y = -(n.K.height + .05);
    const own = lend(n, 'own'); n.mesh.material = own; n.own = own; own.userData.u.uGlow.value = 1; const shot = big && film.goal;
    if (shot) { film.p = film.v = n; film.after = () => this.settle(n); film.move(...up(n.K), 1.3); }
    this.emit('rise', n, (shot ? 1.15 / R : .95) / this.rate);
    await this.tween((shot ? 1.15 / R : .95) / this.rate, (t) => { n.g.position.y = -(n.K.height + .05) * (1 - easeOut(clamp((t - .1) / .9, 0, 1))); own.userData.u.uGlow.value = 1 - .5 * ease(t); });
    this.puff(at(sq), .42, .6, 7); this.shake = Math.max(this.shake, .04); this.emit('land', n); n.glow = .5; if (this.heavy) { this.heft.jolt(g, .6, n); this.heft.breath(g, 1); }
    this.tween(.6, (t) => { if (n.own !== own) return; n.glow = own.userData.u.uGlow.value = .5 * (1 - ease(t)); if (t === 1) { if (!n.life) n.mesh.material = skin(n); n.own = null; back(own); } });
    if (shot && film.goal) { const foe = [...this.all].find((q) => q.kind === 'k' && q.side !== n.side); this.rouse(n, foe || n, .5); n.life.at.copy(g).addScaledVector(ahead, 2).setY(n.K.height * .86); await this.wait((mate ? .2 : .85) / R); }
    return film;
  }

  // Мат: побеждённый король падает. by — клетка того, кто дал мат. В кино: угроза, лицо короля, он опрокидывается и разбивается
  // say — объявить: на лице короля, а без кино сразу. end — чем кончить (см. «финал»): { how, side — кто победил, open — открыть окно итога }
  async fall(sq, by, say, end = {}) {
    const p = this.pieces.get(sq), q = by ? this.pieces.get(by) : null; if (!p || this.effects === 'off') return;
    if (this.heavy) this.heft.ready(p.K); // швы и места кусков считаем заранее, пока гаснет картинка
    let film = this.film && this.film.hold ? this.film : null; const seen = !!film && (film.p === q || film.by === q);
    if (!film && !this.passed && p.K.bend && p.K.bend.eyes) film = this.shoot({ p: q || p, a: p.g.position, solo: true });
    if (film) {
      const hero = film.p, was = hero.g.position.clone(); film.hold = film.short = false; if (!film.solo) { if (film.fatal && film.goal) { this.wait(film.blink).then(() => { if (this.all.has(hero)) { this.settle(hero); hero.g.position.copy(at(hero.sq)); } }); hero.g.position.copy(at(hero.sq)); } else this.settle(hero); this.brush([], true); } film.after = () => this.settle(q);
      if (q && !seen && q.K.bend) await this.threat(film, q, p, 1, true);
      if (q && film.goal) { const job = this.alarm(film, p, q, 1.5, say, true); hero.g.position.copy(was); await job; } else say(); // сдались — сразу падает. Кадр выбран так, будто нападающий уже на своей клетке, а гаснет прежняя картинка — с ним на старом месте
      await this.topple(film, p, q, end); if (end.how === 'full' && film.goal && this.pomp) { await this.salute(film, end.side); (end.open || (() => {}))(); }
      const back = film.after, act = this.act; let last = null; film.after = () => { if (back) back(); if (act !== this.act) return; /* окно закрыли, пока камера возвращалась: доска уже обычная */ for (const x of this.all) this.stand(x); this.darken(0); last = this.curtain({ ...end, now: !q }); }; film.stop(); await film.done(); this.brush([], true); this.shown = performance.now(); return last;
    }
    say(); await this.tween(.35, (t) => { this.plumb[p.side] = ease(t); }); // падает и разбивается король с прямым крестом: такой же он и у обломков
    const face = new Q4().setFromAxisAngle(UP, p.face), q_ = new Q4();
    this.emit('creak', p, .5, 2);
    await this.tween(.5, (t) => { q_.setFromAxisAngle(new V3(1, 0, 0), Math.sin(t * 40) * .012 * t); p.g.quaternion.copy(q_).multiply(face); });
    p.g.quaternion.copy(face);
    const out = p.side === 'w' ? 1 : -1; this.pieces.delete(sq); this.plumb[p.side] = 0; this.shatter(p, new V3(0, 0, this.pomp && p.g.position.z * out > 2 ? -out : out), /* у своего края — внутрь доски: обломки останутся видны над окном итога */ p.g.position.clone().setY(1.3), 1.05, false, this.pomp, this.road(p, end)); this.emit('doom', p);
    await this.wait(end.how ? .5 : 1.2); this.darken(0); return this.curtain(end);
  }

  // Король опрокидывается через край постамента, во весь рост, и разбивается о доску. Падает лицом вниз, к ногам победителя foe, но не на него самого; лучше туда, где доска свободна. Кто стоит на пути, растворяется
  async topple(film, p, foe, end = {}) {
    if (this.pomp && end.how) this.warmth(end.how === 'grim' ? -1 : 1, 1.2); // король падает — и по свету уже видно, чья это была партия
    const g = p.g.position.clone(), H = p.K.height, r = p.K.radius * .92, d = new V3(), face = p.g.quaternion.clone(), q = new Q4(), v = new V3(), fwd = new V3(0, 0, -1).applyAxisAngle(UP, p.face + p.turn); let best = null;
    const path = (e) => [...this.all].filter((x) => { if (x === p) return false; const X = x.g.position.x - g.x, Z = x.g.position.z - g.z, s = clamp(X * e.x + Z * e.z, 0, H * 1.05); return Math.hypot(X - e.x * s, Z - e.z * s) < x.K.radius + .42; });
    for (let i = 0; i < 16; i++) { const e = new V3(Math.sin(i * Math.PI / 8), 0, Math.cos(i * Math.PI / 8)), near = path(e), out = Math.max(Math.abs(g.x + e.x * H), Math.abs(g.z + e.z * H)) - 4; const cost = .9 * (1 - e.dot(fwd)) + .35 * near.length + (near.includes(foe) ? 1.5 : 0) + (out > 0 ? .6 + out : 0); if (!best || cost < best.cost) best = { cost, e, near }; }
    d.copy(best.e); this.brush(best.near, true);
    film.single({ p, at: g.clone().addScaledVector(d, .45).setY(H * .42), size: Math.max(H * .62, .80 / film.asp), head: Math.atan2(d.x, d.z) - Math.PI, offs: [.5, -.5, .7, -.7, .95, -.95], pol: 1.44, sec: 2.6, whole: true }); let end_ = null; if (film.look) { const lat = Math.abs(Math.sin(film.look.az - Math.atan2(d.x, d.z))), top = H * 1.1 + r; end_ = [g.clone().addScaledVector(d, top * .5).setY(H * .28), Math.max(H * .62, (top * .5 * lat + .42) / film.asp)]; film.expect(...end_); } // камера поведёт падение: корона остаётся в кадре и на узком экране
    const E = g.clone().addScaledVector(d, r), ax = new V3(d.z, 0, -d.x), pose = (a) => { const o = a < 0 ? g.clone().addScaledVector(d, -r) : E; q.setFromAxisAngle(ax, a); p.g.position.copy(v.copy(g).sub(o).applyQuaternion(q).add(o)); p.g.quaternion.copy(q).multiply(face); };
    this.emit('tip', p); let fell = 0;
    await this.tween(.55, (t) => { pose(-.05 * Math.sin(t * Math.PI) + Math.sin(t * 38) * .008 * t); if (p.life && t - fell > .1) { fell = t; this.shed(p, 8, 1); } });
    if (film.look && end_) film.move(...end_, .75);
    await this.tween(.8, (t) => pose(1.44 * t ** 2.7));
    if (this.pieces.get(p.sq) === p) this.pieces.delete(p.sq);
    this.shatter(p, d.clone(), g.clone().addScaledVector(d, H * .8).setY(.2), 1.1, false, this.pomp, this.road(p, end)); this.emit('land', p); this.emit('doom', p); this.shake = Math.max(this.shake, .1); for (const s of [.35, .75, 1.1]) this.puff(g.clone().addScaledVector(d, H * s * .8), .34, .8, 4, .9);
    await this.wait(end.how ? .34 : .85);
  }

  // ---------- финал ----------
  // Чем кончается партия, пока вид возвращается к доске. how: full — победа целиком: строй победителей поднимает оружие, факелы разгораются; brief — у победителей вспыхивают глаза, окно уже открыто; grim — поражение: у победителей глаза гаснут, зал темнеет.
  // Показываем только с кино и не в экономном режиме (pomp), иначе сразу окно. Прервать можно в любой миг: finish ставит всё на место
  curtain({ how, side, now, open = () => {} }) { // now — окно сразу: человек сдался сам
    this.rare = 0; this.shadows = true; if (this.pomp && how) this.warmth(how === 'grim' ? -1 : 1, .6);
    if (!this.pomp || !how || this.hurry) { if (how === 'grim' && this.pomp) this.darken(GRIM, .3); if (this.blazed) this.blaze(0); open(); return null; }
    if (how === 'full') { this.tween(.9, (t) => { if (this.blazed) this.blaze(1 - ease(t)); }, 'soft'); open(); return null; }
    const host = [...this.pieces.values()].filter((p) => p.side === side);
    if (how === 'brief') { open(); return this.ranks(host, .6, (p, t, u) => { const f = Math.min(1, t / .22) * (1 - ease(clamp((t - .4) / .6, 0, 1))); u.uEyes.value = f; u.uGlow.value = .85 * f; }); }
    this.darken(GRIM, .6); this.emit('dim', host.find((p) => p.kind === 'k') || host[0]); if (now) open(); return this.ranks(host, .6, (p, t, u) => { const f = 1 - ease(clamp((t - .15 - .25 * (p.no * .37 % 1)) / .55, 0, 1)); u.uEyes.value = f; u.uGlow.value = .5 * f; }).then(now ? null : open);
  }
  // Строй: у каждой фигуры на это время свой камень с суставами, fn(p, t, u) меняет его углы, глаза и свет изнутри. Двигает вершины видеокарта, тени остаются прежними: шестнадцать фигур стоят не дороже одной
  ranks(list, sec, fn) {
    const own = list.filter((p) => p.K.bend && p.K.bend.eyes && !p.veil && !p.own).map((p) => { this.stand(p); p.hail = lend(p, 'hail'); p.mesh.material = p.hail; return [p, p.hail]; });
    return this.tween(sec, (t) => { for (const [p, m] of own) if (p.hail === m) { const u = m.userData.u, r = p.rest; if (r) r.v.forEach((x, i) => { u.uAng.value[i] = x; }); fn(p, t, u); if (t === 1) this.stand(p); } }, 'soft');
  }
  stand(p) { if (!p.hail) return; if (p.mesh.material === p.hail) p.mesh.material = p.own || skin(p); back(p.hail); p.hail = null; } // снова обычный камень
  blaze(k) { this.blazed = k; if (this.hall && this.hall.blaze) this.hall.blaze(k); } // факелы ярче: 0 — как всегда
  // Салют: камера напротив победителей, низко; оружие поднимается волной от середины строя
  salute(film, side) {
    const all = [...this.pieces.values()].filter((p) => p.side === side), king = all.find((p) => p.kind === 'k'), c = king.g.position, mid = new V3(), host = all.filter((p) => (p.g.position.z - c.z) * (side === 'w' ? -1 : 1) < 3.2); // кто ушёл далеко вперёд, тот стоит под самой камерой: его не снимаем
    for (const p of host) mid.addScaledVector(p.g.position, 1 / host.length); mid.lerp(c, .5);
    const B = king.K.bend, raise = (s, late) => { const e = ease(clamp((s - late) / .5, 0, 1)); return [e, e + .10 * Math.sin(Math.PI * clamp((s - late - .36) / .4, 0, 1))]; }; // насколько поднято оружие: торс и кисть, рука — с лёгким перелётом
    const sword = (s) => { const [e, up] = raise(s, .10), v = B.J.map(() => 0); for (const n in HAIL.k) if (B.id[n] !== undefined) v[B.id[n]] = HAIL.k[n] * (n[0] === 'a' ? up : e); return B.tips.map(({ at: q }) => king.g.localToWorld(bent(B, q.clone(), v, B.tipw))); };
    king.g.updateMatrixWorld(); film.host(host, mid, side === 'w' ? Math.PI : 0, sword, this.hall.flames.map((m) => m.position)); this.emit('hail', king, 1); this.emit('kindle', king, 1); this.darken(0, .4); this.rare = 1; // rare — тени через три кадра: строй стоит, двигаются только обломки за кадром, а фигур в кадре много
    return this.ranks(host, 1.5, (p, t, u) => {
      const s = t * 1.5, g = p.g.position, late = .10 + .045 * Math.hypot(g.x - c.x, g.z - c.z), [e, up] = raise(s, late), H = HAIL[p.kind], id = p.K.bend.id, r = p.rest;
      if (p === king) this.blaze(ease(clamp(s / .6, 0, 1))); for (const n in H) if (id[n] !== undefined) u.uAng.value[id[n]] = (r ? r.v[id[n]] * (1 - e) : 0) + H[n] * (n[0] === 'a' ? up : e); u.uEyes.value = ease(clamp(s / .25, 0, 1)); u.uGlow.value = .16 * Math.sin(Math.PI * clamp((s - late) / .9, 0, 1));
    });
  }
  // Ничья: короли поворачиваются друг к другу и склоняют головы. Один общий кадр на секунду, потом доска: они так и стоят под окном
  async bow() {
    const K = ['w', 'b'].map((s) => [...this.pieces.values()].find((p) => p.kind === 'k' && p.side === s)); if (!this.pomp || !K[0] || !K[1] || !K[0].K.bend || !K[0].K.bend.eyes) return this.wait(this.still ? .4 : .9);
    const close = (p) => p.g.position.x * Math.sin(this.az) + p.g.position.z * Math.cos(this.az); if (close(K[1]) > close(K[0])) K.reverse(); // первый — кто ближе к зрителю
    const aim = K.map((p, i) => K[1 - i].g.position.clone().sub(p.g.position).setY(0).normalize());
    let film = this.hurry ? null : this.shoot({ p: K[0], a: K[0].g.position, solo: true }); if (film && !film.pair(K[0], K[1], 1.3)) { film.stop(true); film = null; } const live = !!film; // обоих не показать крупнее, чем на доске, — кланяются на ней
    K.forEach((p, i) => { const to = this.toward(p, aim[i]); this.rouse(p, K[1 - i], .4, .2, 0, .5); this.pivot(p, to, Math.min(.55, pivotTime(to))); }); await this.wait(live ? .50 : .55);
    const L = K.map((p) => p.life), from = L.map((l) => l && l.at.clone()), to = K.map((p, i) => p.g.position.clone().addScaledVector(aim[i], .7).setY(.3));
    await this.tween(.42, (t) => K.forEach((p, i) => { if (!p.life || p.life !== L[i]) return; const k = ease(t); L[i].at.lerpVectors(from[i], to[i], k); L[i].look = 1; this.arm(p, null, { pitch: (live ? -.32 : -.24) * k }); })); await this.wait(live ? .30 : .23);
    if (film && this.film === film) { film.stop(); await this.wait(film.blink + .02); this.shown = performance.now(); }
  }
  // Дорога короны: к зрителю, на кайму доски, между постаментами. Поражение — катиться некуда: упадёт рядом, как любой кусок
  road(p, { how }) { return how === 'full' || how === 'brief' ? (from) => this.trail(from, p) : null; }
  trail(from, king) {
    const C = .125, N = 73, at_ = (i) => -4.5 + i * C, side = Math.round(this.az / (Math.PI / 2)), nx = Math.round(Math.sin(side * Math.PI / 2)), nz = Math.round(Math.cos(side * Math.PI / 2)), S = [...this.pieces.values()].filter((q) => q !== king).map((q) => [q.g.position.x, q.g.position.z, Math.max(q.K.radius, wide(q.K, 0, .3)) + .165]);
    const shut = (x, z) => Math.hypot(x - from.x, z - from.z) > .4 && (Math.max(Math.abs(x), Math.abs(z)) > 4.26 || S.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < r * r)), wall = Uint8Array.from({ length: N * N }, (_, i) => (shut(at_(Math.floor(i / N)), at_(i % N)) ? 1 : 0)), dist = new Float32Array(N * N).fill(1e9), prev = new Int32Array(N * N).fill(-1), i0 = clamp(Math.round((from.x + 4.5) / C), 0, N - 1) * N + clamp(Math.round((from.z + 4.5) / C), 0, N - 1); dist[i0] = 0;
    for (let q = [i0]; q.length;) { const next = new Set(); for (const i of q) { const x = Math.floor(i / N), z = i % N; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = x + a, Z = z + b, j = X * N + Z, d = dist[i] + C * Math.hypot(a, b); if (X < 0 || Z < 0 || X >= N || Z >= N || wall[j] || d >= dist[j] - 1e-4) continue; dist[j] = d; prev[j] = i; next.add(j); } } q = [...next]; }
    let best = null; for (let i = 0; i < N * N; i++) { const x = at_(Math.floor(i / N)), z = at_(i % N), on = x * nx + z * nz, off = Math.abs(x * nz - z * nx); if (on < 4.2 || off > 3.4 || dist[i] > 12) continue; const cost = dist[i] + .15 * off; if (!best || cost < best.cost) best = { cost, i }; } if (!best) return null;
    let way = []; for (let i = best.i; i >= 0; i = prev[i]) way.unshift(new V3(at_(Math.floor(i / N)), 0, at_(i % N))); way[0].set(from.x, 0, from.z); if (way.length < 4) return null;
    for (let k = 0; k < 40; k++) way = way.map((q, i) => { if (!i || i === way.length - 1) return q; const m = way[i - 1].clone().add(way[i + 1]).multiplyScalar(.5).lerp(q, .4); return shut(m.x, m.z) ? q : m; }); return way; // клетчатый путь — в плавный
  }

  // ---------- начало партии ----------
  // Первая встреча с героем, три кадра. Тёмный зал, на доске одна чужая статуя, та, на которую герой похож (`as` в js/bots.js); факелы вспыхивают от дальних к ближним. Её лицо: загораются глаза, взгляд поднимается на игрока (here — пора назвать героя).
  // Камера отходит на место игрока, и на доску ряд за рядом поднимаются остальные (gone — она пошла назад или показ прервали). sq — клетка этой статуи. false — показывать нельзя
  async greet(sq, here, gone) {
    const k = this.pieces.get(sq), film = k && k.K.bend && k.K.bend.eyes ? this.shoot({ p: k, a: k.g.position, solo: true, greet: true }) : null; if (!film) return false;
    const g = k.g.position.clone(), rest = [...this.pieces.values()].filter((p) => p !== k), seat = k.side === 'b' ? 0 : Math.PI, back = Math.cos(seat), W = GREET[k.kind], tall = film.tall, hall = this.hall;
    // пока их нет — далеко под полом: там их не видит ни камера, ни тень, а прервут показ — finish вернёт каждую на клетку
    for (const p of rest) p.g.position.set(0, -60, 90); film.after = () => { gone(); for (const p of rest) if (p.g.position.y < -50) p.g.position.copy(at(p.sq)); this.night = 0; hall.kindle(null); this.settle(k); this.shadows = true; };
    film.fade = film.k = 1; this.night = 1; hall.kindle(-30, seat);
    this.shed(k, 1, 1); // пылинка, пока экран чёрный: крошка и пыль впервые рисуются сейчас, а не на склейке к лицу, — иначе кадр там запинается
    // статуя — ровно против окна: камера, она и середина окна на одной прямой
    const on = Math.atan2(g.x * back, 27 + g.z * back), off = on + .14 * Math.sign(g.x * back);
    if (W.side) { k.turn = wrap(seat + off - Math.PI - W.side - k.face - k.K.bend.fwd); k.g.quaternion.setFromAxisAngle(UP, k.face + k.turn); }
    film.look = { az: seat + on, turn: 0, size: lerp(1.5, 3.3, tall) * W.far, tgt: g.clone().setY(lerp(1.1, 1.75, tall) * W.far), t: 0, fov: lerp(34, 50, tall), pol: lerp(1.52, 1.56, tall), sec: 1, wake: true, gone: new Set() };
    const due = [[-14, .18], [-4, .15], [2, .12], [8, .10]]; // где стоят факелы и как громко вспыхивает каждая пара
    this.tween(.95, (t) => { if (!film.goal && film.cut) return; const to = lerp(-26, 26, clamp((t - .08) / .92, 0, 1)); hall.kindle(to, seat); this.night = 1 - .6 * ease(t); if (due.length && to > due[0][0]) this.emit('kindle', k, 1, due.shift()[1] / .2); });
    await this.wait(.85);
    // лицо. Держимся за глаза, а не за рост: короны разной высоты. Камера чуть сбоку — с той стороны, откуда за короной окно, а не факел; в нижней части кадра — место для имени
    const size = Math.max(.33, .17 / film.asp) * lerp(1.4 * W.wide, 1.3 * W.tall, tall), P = g.clone().setY(k.K.bend.eyes[0][1] - .017 - size * lerp(.16, .2, tall)); const left = W.left || (W.aside || 0) * (1 - tall) * size; if (left) P.addScaledVector(new V3(-Math.cos(seat + off), 0, Math.sin(seat + off)), left); // aside — лёжа отойти вправо: слева слова
    if (film.single({ p: k, at: P, size, head: seat + Math.PI, offs: [off], fov: 28, pol: W.pol, sec: 1.4 })) {
      const E = film.eye(); here(); this.tween(1, (t) => { if (film.goal) this.night = lerp(.9, k.side === 'w' ? .45 : .2, ease(clamp((t - .15) / .7, 0, 1))); });
      this.rouse(k, { g: { position: E }, K: { height: E.y / .86 } }, .95, 0, 1, .7); await this.wait(1.38);
    }
    // домой, а доска за это время полна: ряды поднимаются от чужого края к своему
    if (film.goal) {
      gone(); film.leave(1.35); if (W.side) this.face(k, 0, .8, .5); const L = k.life, n = this.night; this.tween(.6, (t) => { this.night = n * (1 - t); if (k.life === L && L) { L.look = 1 - ease(t); L.eyes = 1 - ease(clamp(t * 1.6 - .6, 0, 1)); if (t === 1) this.sleep(k); } });
      for (const p of rest) {
        const row = p.side === k.side ? (p.kind === 'p' ? 1 : 0) : p.kind === 'p' ? 2 : 3, A = at(p.sq), low = -(p.K.height + .06), one = A.x === (A.z === g.z && g.x === -.5 ? .5 : -.5); p.g.position.copy(A).setY(low);
        this.wait([.14, .34, .78, .97][row] + .012 * Math.abs(A.x)).then(() => this.tween(.34, (t) => { p.g.position.y = t < .72 ? lerp(low, .10, easeOut(t / .72)) : .10 * (1 - ((t - .72) / .28) ** 2); })).then(() => {
          if (!this.all.has(p)) return; p.g.position.y = 0; if (this.hurry) return; this.puff(A, .30, .30, 1, .5);
          if (one) { this.emit('stop', p, 1, p.kind === 'p' ? .55 : .45); this.shake = Math.max(this.shake, .012); if (this.heavy) this.heft.jolt(A.clone().setX(0), .3, ...this.all); } // ряд стукнул один раз
        });
      }
      await this.wait(1.2);
    }
    await film.done(); this.hurry = false;
    return true;
  }
  // Обычное начало: факелы на миг вспыхивают ярче. Камера стоит, ходить можно сразу
  flare() { if (this.still || this.eco || this.kino === 'off' || this.effects === 'off') return; this.emit('kindle', { kind: 'k', side: 'w', g: { position: new V3() } }, 1, .6); this.tween(.9, (t) => !(this.film && this.film.greet) && this.hall.blaze(Math.min(1, t / .12) * (1 - ease(clamp((t - .12) / .88, 0, 1)))), true); }

  select(sq) {
    if (this.sel) { const p = this.sel; this.sel = null; if (p.own && !p.busy) { p.mesh.material = skin(p); back(p.own); p.own = null; } }
    const p = sq && this.pieces.get(sq); this.arrive(p);
    if (p && p.veil) { this.clear.delete(p); this.unveil(p); }
    if (p && !p.own) { p.own = lend(p, 'own'); p.own.userData.u.uGlow.value = .42; p.mesh.material = p.own; this.sel = p; }
    this.wake();
  }

  // ---------- камера ----------
  resize() {
    this.drop_(); // повернули телефон с фигурой в руке — она возвращается на место
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h;
    this.density(); this.camera.aspect = w / h; this.shadows = true; this.wake();
  }

  // Плотность точек: в движении — сколько успеваем, в покое — вся, какая есть у экрана, но не больше трёх
  density() {
    const dpr = devicePixelRatio || 1, k = this.show ? Math.min(dpr, 3) * (this.sharp ? 1 : this.show.scale) : this.sharp ? Math.min(dpr, 3) : Math.min(dpr, this.eco ? 1.35 : 2) * this.scale;
    this.renderer.setPixelRatio(k); this.renderer.setSize(this.w, this.h, false);
  }

  // Картинка: auto — ступень по силам устройства (js/pace.js), full — всегда полная, lite — экономный режим: 30 кадров, меньше греется
  // Смотрят законченную партию: боёв не будет, а рядом считает движок. Готовить нечего, и о силах устройства по таким кадрам не судим. Закрыли — подготовка идёт дальше с того же места
  hush(on) { this.hushed = on; if (on) this.pace.battle(false); else this.prep.go(); }
  setPic(mode) { this.pic = mode; this.eco = mode === 'lite'; this.pace.set(mode); this.rung(); this.resize(); }
  rung(n = this.eco ? 0 : this.pace.rung) { const r = RUNGS[n]; this.scale = r.scale; this.lean = !!r.lean; this.shadowSize(); if (this.w) this.density(); }

  shadowSize() {
    const plain = this.eco || this.lean; this.hall.shafts.visible = this.hall.dust.visible = !plain; shared.fine.value = plain ? 0 : 1; // слабое устройство и экономный режим: без лучей, пыли и мелкой отделки камня
    const s = this.hall.key.shadow, n = !this.show && (this.eco || this.lean) ? 1024 : 2048;
    if (s.mapSize.x !== n) { s.mapSize.set(n, n); if (s.map) { s.map.dispose(); s.map = null; } this.shadows = this.odd = true; } // odd: первый же кадр — с тенью, иначе она моргнёт
  }

  // расстояние, с которого доска целиком помещается в свободную часть экрана
  fit(pol, az) {
    const size = [this.w, this.h, ...Object.values(this.inset)].join(); if (size !== this.slimFor) { this.slimFor = size; this.slim = false; const q = this.fit(HOME, 0); this.slim = this.tall > .5 && this.h / 2 / Math.tan(q.fov * Math.PI / 360) / (q.d + 3.5 * Math.sin(HOME)) < SLIM; } // клетка дальнего ряда в обычном виде, с цифрами на кайме
    const c = this.camera, w = this.w, h = this.h, i = this.inset, topK = clamp((BADGE - pol) / (BADGE - .12), 0, 1), tall = clamp((h / w - 1.2) / .7, 0, 1), hall = tall * (1 - topK), rim = tall > .5 && !this.slim; // rim — цифры на кайме слева
    const fw = Math.max(80, w - i.left - i.right - (rim ? 0 : lerp(12, 2, tall))), fh = Math.max(80, h - i.top - i.bottom - 8);
    const s = Math.sin(pol), o = Math.cos(pol), ca = Math.cos(az), sa = Math.sin(az);
    // оси камеры
    const f = new V3(-s * sa, -o, -s * ca), r = new V3(ca, 0, -sa), u = new V3().crossVectors(r, f);
    const E = rim ? 4 : lerp(EDGE + .04, 4.02, tall), far = lerp(FAR, FAR_TALL, tall), pts = []; this.tall = tall; for (const x of [-E, E]) for (const z of [-E, E]) pts.push(new V3(x, 0, z));
    if (rim) { const L = (NUMS + 6.2 * 8.33 / fw) * ca; for (const z of [-3.63, 3.63]) pts.push(new V3(-L, 0, z)); } // стоящий телефон: справа доска до самого края экрана, слева — место под цифры и ещё шесть точек
    for (const x of [-3.5, 3.5]) for (const z of [-3.5, 3.5]) pts.push(new V3(x, topK > .9 ? .3 : 1.85, z));
    const P = pts.map((p) => [p.dot(r), p.dot(u), p.dot(f)]);
    const box = (d) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y, z] of P) { const e = Math.max(.1, d + z), X = x / e, Y = y / e; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } return [x0, x1, y0, y1]; };
    // угол зрения: для игры — такой, чтобы с расстояния FAR доска заняла всё место; наклонили к залу — широкий; сверху — почти плоский
    const wide = clamp(2 * Math.atan(.27 * h / w) * 180 / Math.PI, FOV_HALL, 58), b = box(far), need = Math.min(fw / (b[1] - b[0]), fh / (b[3] - b[2]));
    const play = Math.min(wide, 2 * Math.atan(h / 2 / need) * 180 / Math.PI), fov = lerp(lerp(play, wide, ease(clamp((pol - .66) / .5, 0, 1))), FOV_TOP, ease(topK)), px = h / 2 / Math.tan(fov * Math.PI / 360);
    let lo = 4, hi = 160, best = null, high = 0;
    for (let k = 0; k < 30; k++) {
      const d = (lo + hi) / 2, [x0, x1, y0, y1] = box(d).map((v) => v * px);
      if (x1 - x0 <= fw && y1 - y0 <= fh) { hi = d; best = [d, (x0 + x1) / 2, (y0 + y1) / 2]; high = y1 - y0; } else lo = d;
    }
    const [d, mx, my] = best || [hi, 0, 0];
    // сдвиг кадра, чтобы доска встала посередине свободного места
    const down = Math.max(0, fh - high) / 2 * hall * .62; // вертикальный экран: доска ниже середины — ближе к пальцам, а сверху видно окно
    return { fov, d, sx: mx - (i.left - i.right) / 2, sy: -my - (i.top - i.bottom) / 2 - down, f, topK };
  }

  place() {
    if (this.show) { this.cross(1); this.show.place(); return; }
    const c = this.camera, h = this.fit(this.pol, this.az), v = { az: this.az, pol: this.pol, fov: h.fov, d: h.d / this.zoom, sx: h.sx, sy: h.sy, tgt: new V3(), k: 0 }; this.usual = { ...v }; // usual — вид без кино
    if (this.film) Object.assign(v, this.film.mix(v));
    const { az, pol, d, tgt } = v, topK = clamp((BADGE - pol) / (BADGE - .12), 0, 1), flat = pol < .05;
    c.fov = v.fov; c.position.copy(tgt).add(new V3(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az)).multiplyScalar(d));
    c.up.set(flat ? -Math.sin(az) : 0, flat ? 0 : 1, flat ? -Math.cos(az) : 0); c.lookAt(tgt);
    c.position.y = Math.max(c.position.y, FLOOR + .5);
    if (this.shake > .0005) { c.position.x += (Math.random() - .5) * this.shake; c.position.y += (Math.random() - .5) * this.shake; }
    c.near = Math.max(clamp(d * .12, .12, .4), Math.min(d - 14, 30) * (1 - .9 * clamp((pol - .9) / .35, 0, 1))); c.far = d + 110; // раскрытый зал уходит дальше обычного; смотрим низко — ближняя граница у самых глаз, иначе она режет пол
    c.setViewOffset(this.w, this.h, v.sx, v.sy, this.w, this.h);
    this.scene.fog.density = .010 * Math.min(1, 19 / d); if (this.lens) this.lens(c); // заставка (js/intro.js) смотрит своей камерой
    this.hall.look(c.position, this.lens ? null : c);
    const o = ease(clamp((topK - .35) / .5, 0, 1)); this.badgeOn = o; this.coords(Math.cos(az) >= 0); let S = 0; for (let f = this.film; f; f = f.prev) S += (1 - S) * ease(f.k); this.cross(this.lens ? 1 : S);
    for (const k in this.badgeMat) this.badgeMat[k].opacity = o;
    this.markKind.last.mat.opacity = this.markKind.last.lit.opacity = this.markKind.check.mat.opacity = 1 - v.k; const fk = this.film ? Math.max(this.film.bars ?? v.k, this.film.fade) : v.k; if (fk !== this.filmK) { this.filmK = fk; this.onFilm(fk); } const g = this.gloom, n = this.night, H = this.hall, w = this.lamps || (this.lamps = [H.warm.intensity, H.fill.intensity, H.key.intensity]); H.dusk(v.k + g + .6 * n); H.warm.intensity = w[0] * (1 - .75 * g) * (1 - n); H.fill.intensity = w[1] * (1 - .65 * g) * (1 - .9 * n); H.key.intensity = w[2] * (1 - .5 * g * (1 - v.k)) * (1 - .74 * n); this.scene.environmentIntensity = 1 - .72 * n; // над доской гаснет и луна, а крупно лица остаются видны
    shared.fire.value = (1 - .5 * topK) * (1 - .6 * g) * (1 - n); if (this.blazed) { shared.fire.value *= 1 + .9 * this.blazed; H.warm.intensity *= 1 + .6 * this.blazed; }
    const m = this.mood; if (m !== this.tint) { this.tint = m; H.tone(m); } if (m) { shared.fire.value *= m > 0 ? 1 + .5 * m : 1 + .7 * m; H.warm.intensity *= m > 0 ? 1 + .5 * m : 1 + .35 * m; H.key.intensity *= 1 - .08 * m; }
    // отблеск огня всегда за доской от зрителя: за чёрных стороны видны так же ясно, как за белых
    const ca = Math.cos(az), sa = Math.sin(az), turn = (x, y, z, to) => to.set(x * ca + z * sa, y, z * ca - x * sa);
    turn(8, 5, -5, this.hall.warm.position); turn(-3, 7, 9, this.hall.fill.position); turn(.85, .25, -.45, shared.fireDir.value).normalize(); this.scene.environmentRotation.y = az;
  }

  // Свободная часть экрана сменилась плавно: открылось или закрылось окно итога
  slide(to, sec) { // bound — куда едет
    const f = this.film; if (f && f.greet && f.goal) sec = 0; // крупные кадры начала партии: доски не видно, место меняется сразу
    if (sec && f && f.cut && !f.over) { if (f.k || f.goal) { this.bound = this.lay = to; return; } if (f.fade === 1) sec = 0; } this.lay = null;
    if (!sec) { this.bound = null; this.inset = to; this.wake(); return; } let now = this.inset; const from = { ...now }; this.bound = to;
    this.tween(sec, (t) => { if (this.bound !== to) return; if (this.inset !== now) { this.bound = null; return; } const k = ease(t), o = {}; for (const n in to) o[n] = lerp(from[n], to[n], k); now = this.inset = o; if (t === 1) this.bound = null; }, true);
  }
  get home() { return HOME; }            // вид для игры: король не закрывает фигуру за собой, а лица и зал ещё видны
  get isHome() { return Math.abs(this.pol - this.home) < .03 && Math.abs(this.zoom - 1) < .04 && Math.abs(Math.sin(this.az)) < .04; }
  get isTop() { return this.pol < HOME - .12; }
  look({ top, az, zoom = 1, sec = .8, late = 0 }) { // late — повернуться чуть погодя
    const p0 = this.pol, a0 = this.az, z0 = this.zoom, p1 = top === undefined ? p0 : top ? POL_TOP : this.home;
    let a1 = az === undefined ? a0 : az; a1 = a0 + Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    if (Math.abs(Math.abs(a1 - a0) - Math.PI) < .01) a1 = a0 + Math.PI;
    this.vAz = this.vPol = 0;
    const id = this.lookId = {}, far = sec > 0 && Math.abs(a1 - a0) > .5; this.spin = null;
    const put = (t) => { if (this.lookId !== id) return; const k = ease(t); this.pol = lerp(p0, p1, k); this.az = lerp(a0, a1, k); this.zoom = lerp(z0, zoom, k); this.spin = far && Math.abs(this.az - a0) > .03 && Math.abs(a1 - this.az) > .06 ? id : null; };
    if (!sec) { put(1); this.wake(); return Promise.resolve(); }
    return this.tween(sec + late, (t) => put(clamp((t * (sec + late) - late) / sec, 0, 1)), true);
  }
  get spinning() { return !!this.spin && this.spin === this.lookId; } // доска разворачивается и ещё едет: прицелиться в клетку нельзя
  fly(v, sec) { // плавно к запомненному виду
    const a = this.view(), id = this.lookId = {}; this.vAz = this.vPol = 0;
    return this.tween(sec, (t) => { if (this.lookId !== id) return; const k = ease(t); this.az = lerp(a.az, v.az, k); this.pol = lerp(a.pol, v.pol, k); this.zoom = lerp(a.zoom, v.zoom, k); }, true);
  }
  view() { return { az: this.az, pol: this.pol, zoom: this.zoom }; }
  setView(v) { if (v && [v.az, v.pol, v.zoom].every(Number.isFinite)) { this.lookId = null; /* прежний поворот дальше не едет */ this.az = v.az; this.pol = clamp(v.pol, POL_MIN, POL_MAX); this.zoom = clamp(v.zoom, .75, 3); this.wake(); } }

  // Двойное касание: второе начато через 40–300 мс после первого и рядом с ним, оба короткие, между ними ни поворота, ни щипка, ни фигуры в руке, ни пропуска показа, а до первого экран 400 мс не трогали:
  // в череде быстрых касаний — выбрал, пошёл, коснулся ещё — пары не бывает.
  // Обычное касание из-за этого ничего не ждёт: игра узнаёт о нём сразу, а о втором — что оно второе. Что значит пара, решает игра
  bindInput() {
    const c = this.canvas, pts = new Map(); let start = null, moved = false, pinch = 0, own = null, late = false, tap = null, pair = false, down = 0, last = -1e9, fresh = false; const xy = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const lose = () => { if (this.held) { this.drop_(); own = null; pts.clear(); } }; addEventListener('blur', lose); addEventListener('pagehide', lose); document.addEventListener('visibilitychange', () => { if (document.hidden) lose(); }); // свернули, пришёл звонок, жест «назад» у края: касание не закончится само
    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* палец уже поднят */ }
      pts.set(e.pointerId, [e.clientX, e.clientY]); this.fingers = pts.size; this.touch();
      const gap = tap && e.timeStamp - tap.t; pair = pts.size === 1 && !!tap && gap > 40 && gap < 300 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30; tap = null; down = e.timeStamp; if (pts.size === 1) fresh = down - last > 400;
      if (pts.size === 1) { start = [e.clientX, e.clientY]; moved = false; this.vAz = this.vPol = 0; late = !!this.film; if (late) this.skip(); own = late || this.show ? null : this.onGrab(this.under(...xy(e))); } else { moved = true; this.drop_(); own = null; const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      if (pts.size === 1) {
        if (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 9) return;
        if (late) { moved = true; pts.set(e.pointerId, [e.clientX, e.clientY]); return; } // начали во время показа — вид не крутим
        if (own && !moved) { moved = true; if (!this.lift(own, e.pointerType === 'touch')) own = null; }
        if (own) { pts.set(e.pointerId, [e.clientX, e.clientY]); this.carry(...xy(e)); return; }
        moved = true; this.lookId = null; this.moved = true;
        const k = 4.2 / Math.max(320, Math.min(this.w, this.h));
        const kp = k * (this.pol > 1.1 && dy < 0 ? .3 : .6); // наклон спокойнее поворота, а у самого пола упирается: доску не теряют нечаянно
        this.az -= dx * k; this.pol = clamp(this.pol - dy * kp, POL_MIN, POL_MAX); this.vAz = lerp(this.vAz, -dx * k * 60, .4); this.vPol = lerp(this.vPol, -dy * kp * 30, .4); this.moveAt = this.turned = performance.now();
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch > 0) { this.lookId = null; this.moved = true; this.turned = performance.now(); this.zoom = clamp(this.zoom * d / pinch, .75, 3); } pinch = d; }
      this.touch();
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return; this.fingers = pts.size; last = e.timeStamp;
      if (this.held && !pts.size) { this.carry(...xy(e)); this.letGo(e.type === 'pointerup'); own = null; this.touch(); return; }
      if (e.type === 'pointerup' && !moved && !pts.size) { const brief = !late && e.timeStamp - down < 350; if (brief && fresh) tap = { t: e.timeStamp, x: e.clientX, y: e.clientY }; this.pick(...xy(e), brief && pair); }
      if (performance.now() - (this.moveAt || 0) > 60 || (!pts.size && this.pol > LOW)) this.vAz = this.vPol = 0;
      if (pts.size === 1) start = [...pts.values()][0];
      this.touch();
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.lookId = null; this.moved = true; this.turned = performance.now(); this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * .0012), .75, 3); this.touch(); }, { passive: false });
    c.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  // Куда ткнули: клетка на полу и статуя под пальцем — вместе, а что имелось в виду, решает игра
  pick(x, y, twice = false) { this.onPick({ ...this.under(x, y), twice }); } // twice — второе касание подряд
  under(x, y) {
    this.camera.updateMatrixWorld();
    const f = this.film; if (f && f.greet && !f.goal && !f.peek) return this.plain(x, y); // начало партии кончается, камера ещё летит: касаются уже доски
    const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(x / this.w * 2 - 1, 1 - y / this.h * 2), this.camera);
    const o = ray.ray, hit = o.intersectPlane(new T.Plane(UP, 0), new V3());
    const deep = (p) => !!(f && f.peek && p && p.g.position.y < -.2), found = [], O = o.origin, D = o.direction, h2 = D.x * D.x + D.z * D.z || 1e-9, c = new V3();
    if (!this.isTop) for (const p of this.pieces.values()) { if (deep(p)) continue; // расстояние от луча до вертикальной оси статуи. deep — ещё не поднялась из пола: её не видно
      const g = p.g.position.y < -50 ? at(p.sq) : p.g.position, H = p.K.height, t = ((g.x - O.x) * D.x + (g.z - O.z) * D.z) / h2; if (t < 0) continue; o.at(t, c); // t < 0 — стоит за спиной у камеры
      let d = Math.hypot(c.x - g.x, c.z - g.z); const y = c.y;
      if (y < 0 || y > H) d = o.distanceToPoint(c.set(g.x, clamp(y, 0, H), g.z));
      const rr = p.K.radius * (y > .3 * H ? .66 : .95);
      if (d < rr) found.push({ sq: p.sq, l: t, k: d / rr });
    }
    // ближняя важнее, но если её лишь задели краем, а в дальнюю попали точно — первой идёт дальняя
    found.sort((p, q) => p.l - q.l).forEach((p, n) => { p.k += n * .4; });
    let sq = hit ? squareAt(hit.x, hit.z) : null; if (sq && deep(this.pieces.get(sq))) sq = null;
    return { x, y, floor: sq, bodies: found.sort((p, q) => p.k - q.k).map((p) => p.sq), off: sq ? Math.hypot(hit.x - at(sq).x, hit.z - at(sq).z) : 1 };
  }

  // То же в обычном виде, где бы сейчас ни была камера показа
  plain(x, y) { const f = this.film, tell = this.onFilm; this.film = null; this.onFilm = () => {}; this.place(); const u = this.under(x, y); this.film = f; this.onFilm = tell; this.filmK = null; this.place(); return u; }

  screen(sq, y = 0) { this.place(); this.camera.updateMatrixWorld(); const v = at(sq).setY(y).project(this.camera); return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h]; }

  // ---------- кадры ----------
  // Рисуем, только когда есть что показать. Если в кадре огонь, после касания зал живёт ещё несколько секунд. Потом рисуем один чёткий кадр и замираем.
  touch() { this.touched = performance.now(); this.live = performance.now() + (this.eco ? 0 : 6000); this.wake(); }
  wake() { this.dirty = true; if (!this.raf && !this.manual) { this.last = 0; this.raf = requestAnimationFrame((t) => this.loop(t)); } }

  loop(now) {
    this.raf = 0;
    if (this.manual || document.visibilityState === 'hidden' || this.lost) return;
    const known = this.last > 0, raw_ = known ? now - this.last : 16.7;
    const moving = !!this.film || !!this.held || !!(this.show && this.show.moving) || this.anims.size > 0 || this.debris.size > 0 || Math.abs(this.vAz) + Math.abs(this.vPol) > .01 || this.shake > .001 || this.heft.busy || this.puffs.some((p) => p.visible) || this.grits.length > 0 || performance.now() - this.turned < 120;
    const busy = moving || this.dirty, alive = now < this.live && this.hall.lit(this.camera);
    if (busy) this.quiet = now;
    if (!busy && !alive) {
      if (this.sharp) { this.last = 0; return; }
      if (now - this.quiet < 220) { this.last = 0; this.raf = requestAnimationFrame((t) => this.loop(t)); return; } // вдруг сейчас двинут снова
      if (this.pace.turn()) this.rung(); this.pace.battle(false); this.sharp = true; this.density(); this.step(0); this.last = 0; return;
    }
    this.raf = requestAnimationFrame((t) => this.loop(t));
    if (known && raw_ < 30 && (!busy || this.eco)) return; // живой фон и экономный режим — 30 кадров в секунду; первый кадр после остановки (known — нет) рисуем всегда, иначе last так и останется нулём и сцена замрёт
    if (moving && !this.stirred && this.pace.turn()) this.rung(); this.stirred = moving; // ступень — между ходами, в миг, когда картинка и так меняет чёткость; в кино — на склейке (draw)
    if (this.sharp && (moving || !busy)) { this.sharp = false; this.frames = []; this.density(); }
    this.last = now; if (this.pace.fight && !this.film && !this.debris.size && !this.anims.size) this.pace.battle(false);
    if (moving && known && !this.sharp) { if (this.show) { if (!this.eco) this.tune(raw_); } else if (!this.hushed) this.pace.frame(raw_); }
    if (this.debris.size && known) this.strain(raw_);
    const t0 = performance.now(); this.step(Math.min(raw_, 50) / 1000);
    if (this.pace.ask && moving && !this.show && !this.hushed) { const cpu = performance.now() - t0; this.sync(); this.pace.weigh(cpu, performance.now() - t0); }
  }

  // Просмотр фигуры: не успеваем — мельче точки, но не медленнее движение. На доске за этим следит js/pace.js
  tune(ms) {
    if (ms > 200) return; this.frames.push(ms); if (this.frames.length < 45) return;
    const s = this.frames.sort((a, b) => a - b), m = s[Math.floor(s.length * .6)]; this.frames = [];
    if (m > 22 && this.show.scale > .55) { this.show.scale = Math.max(.55, this.show.scale * .86); this.density(); }
  }

  // Обломки не успевают посчитаться: несколько кадров подряд дольше 25 мс, и заметная часть — их расчёт. До конца показа считаем проще (ease в js/rubble.js).
  // Доля нужна потому, что в режиме энергосбережения iPhone сам даёт 30 кадров, и каждый кадр «долгий», хотя расчёт ни при чём
  strain(ms) {
    if (ms > 200 || this.easy) return; this.late = ms > 25 && this.cost > ms * .15 ? this.late + 1 : 0;
    if (this.late >= 4) { this.easy = true; for (const d of this.debris) d.ease(); }
  }

  // Плавность числами, для строки в настройках: к замерам — сколько точек рисуем на одну точку экрана в движении и в покое
  report() { const d = devicePixelRatio || 1, go = Math.min(d, this.eco ? 1.35 : 2) * this.scale; return { ...this.pace.report(), move: go, rest: Math.min(d, 3) }; }

  // Кадр только что сменился склейкой: камера прыгнула. Тогда и чёткость можно поменять незаметно
  jumped() { const c = this.camera, q = this.seen || (this.seen = { p: new V3(), q: new Q4() }), far = q.p.distanceTo(c.position) > 1.5 || q.q.angleTo(c.quaternion) > .5; q.p.copy(c.position); q.q.copy(c.quaternion); return far; }

  step(dt) {
    this.dirty = false;
    const wall = dt, beat = this.beat, rush = this.hurry ? (this.film ? 40 : 10) : 1; dt *= beat; const real = dt; // wall — настоящее время, real — с учётом скорости боя, dt — ещё и с замедлением в миг удара
    if (this.slow < .5) { if (rush > 1) this.slow = 9; else { this.slow += dt; dt *= this.slow < .2 ? .14 : lerp(.14, 1, clamp((this.slow - .2) / .3, 0, 1)); } } // замедление в миг удара
    if (this.freeze > 0) { if (rush > 1) this.freeze = 0; else { this.freeze -= real; dt = 0; } } // миг касания: первые кадры замедления — полная остановка, дольше от неё показ не становится
    for (const a of [...this.anims]) { a.t = Math.min(1, a.t + (a.cam === true ? wall * Math.max(1, beat) : dt * rush) / a.sec); a.fn(a.t); if (a.t >= 1) { this.anims.delete(a); a.res(); } if (!a.cam) this.shadows = true; }
    for (const p of [...this.limbs]) this.flush(p); if (this.held) this.sway(wall);
    if (this.heft.busy) { if (this.heft.stirs) this.shadows = true; this.heft.step(rush > 1 ? 9 : real); } // качка и дрожь замедления не ждут
    if (this.debris.size) { const t0 = performance.now(); for (const d of [...this.debris]) { d.step(dt); if (this.film) this.film.tidy(d, dt); } this.cost = performance.now() - t0; for (const p of this.all) (p.was || (p.was = new V3())).copy(p.g.position); } // was — где статуя была в прошлом кадре: обломкам важно, кто и куда едет
    if (this.film) { this.film.step(real); this.dark(this.film.fade); if (this.film.over) this.film = null; } else if (!this.debris.size) { this.easy = false; this.late = 0; } for (const q of this.tags) q.visible = !this.film; /* в кино знаков ходов нет */
    if (Math.abs(this.vAz) + Math.abs(this.vPol) > .01) { const g = dt / beat; this.az += this.vAz * g; this.pol = clamp(this.pol + this.vPol * g, POL_MIN, POL_MAX); const k = Math.exp(-g * 5.5); this.vAz *= k; this.vPol *= k; }
    else if (this.moved && !this.fingers) { this.moved = false; if (this.pol > LOW + .01) this.fly({ ...this.view(), pol: LOW }, .5).then(() => { if (!this.fingers && this.onView) { this.onView(); this.glass(); } }); else { if (this.onView) this.onView(); this.glass(); } } // вид повернули пальцем, и он успокоился
    this.shake *= Math.exp(-real * 7);
    // пыль расходится, у статуи огибает её и гаснет
    for (const s of this.puffs) if (s.visible) { const u = s.userData, h = u.fast > 0 ? Math.max(dt, real) : dt; if (u.fast > 0) u.fast -= real; /* пыль удара замирания не ждёт */ u.t += h; const k = u.t / u.life; if (k >= 1) { s.visible = false; continue; } s.position.addScaledVector(u.v, h); u.v.multiplyScalar(Math.exp(-h * 2.6)); const o = this.debris.size ? this.inside(s.position, .8) : null; if (o) { const d = Math.min(o.d, h * 1.5); s.position.x += o.x * d; s.position.z += o.z * d; u.o *= Math.exp(-h * 2); } s.scale.setScalar(u.size * (.5 + 1.2 * easeOut(k))); s.material.opacity = u.o * Math.min(1, k * 8) * (1 - k) ** 1.3; s.material.rotation += h * .3; }
    if (this.show) this.show.step(dt);
    this.moveGrit(dt); this.hall.update(wall); this.place(); this.draw();
  }

  // Крошка и пыль у статуи: ближайшая фигура, внутри которой точка оказалась; k — какую долю её ширины считать
  inside(p, k) {
    const q = this.pieces.get(squareAt(p.x, p.z)); if (!q || q.seen < .5 || !q.g.visible || p.y > q.K.height) return null; const c = q.g.position, x = p.x - c.x, z = p.z - c.z, L = Math.hypot(x, z) || .001, R = waist(q.K, p.y - c.y) * k; return L < R ? { x: x / L, z: z / L, d: R - L } : null;
  }

  moveGrit(dt) {
    const m = new T.Matrix4(), q = new Q4(), ax = new V3(.6, .5, .62), s = new V3(), c = new T.Color();
    this.grits = this.grits.filter((g) => (g.t += dt) < g.life);
    this.grits.forEach((g, i) => {
      g.v.y -= 7.2 * dt; g.p.addScaledVector(g.v, dt); const f = ground(g.p.x, g.p.z), o = this.inside(g.p, .9);
      if (o) { const n = g.v.x * o.x + g.v.z * o.z; g.p.x += o.x * o.d; g.p.z += o.z * o.d; if (n < 0) { g.v.x = (g.v.x - 1.3 * n * o.x) * .8; g.v.z = (g.v.z - 1.3 * n * o.z) * .8; g.w *= -.7; } } // отскочила от статуи
      if (g.p.y < f + g.s * .6 && g.v.y < 0) { g.p.y = f + g.s * .6; g.v.y *= -.35; g.v.x *= .6; g.v.z *= .6; g.w *= .5; }
      g.a += g.w * dt; q.setFromAxisAngle(ax, g.a); s.setScalar(g.s * Math.min(1, (g.life - g.t) * 4)); this.grit.setMatrixAt(i, m.compose(g.p, q, s)); this.grit.setColorAt(i, c.set(g.c));
    });
    this.grit.count = this.grits.length; if (this.grits.length) { this.grit.instanceMatrix.needsUpdate = true; this.grit.instanceColor.needsUpdate = true; }
  }

  draw() {
    const m = new T.Matrix4(), s = new V3(), q = new Q4(); let i = 0;
    for (const p of this.show ? [this.show] : this.all) {
      const y = p.g.position.y, k = clamp(1 - Math.abs(y) * .8, 0, 1) * (p.seen === undefined ? 1 : p.seen); if (i < 40) this.blobs.setMatrixAt(i++, m.compose(s.copy(p.g.position).setY(.002), q, new V3(k * (p.kind === 'p' ? .84 : 1) || .001, 1, k * (p.kind === 'p' ? .84 : 1) || .001)));
      if (this.show) continue;
      p.badge.visible = this.badgeOn > .01 && y > -.6; p.badge.position.set(p.g.position.x, .35 + Math.max(0, y), p.g.position.z); p.badge.rotation.y = this.az;
    }
    if (!this.show) for (const d of [...this.debris, ...this.fallen]) d.spots((at, a, b, w) => { if (i < 120) this.blobs.setMatrixAt(i++, m.compose(at, q.setFromAxisAngle(UP, w), s.set(a / .43, 1, b / .43))); });
    this.blobs.count = i; this.blobs.instanceMatrix.needsUpdate = true;
    if (this.jumped() && this.film && this.pace.turn()) this.rung();
    if (this.shadows && !(this.rare && this.rare++ % 4 !== 1) && !(this.lean && !this.sharp && (this.odd = !this.odd))) { this.renderer.shadowMap.needsUpdate = true; this.shadows = false; }
    this.renderer.info.reset(); this.renderer.render(this.scene, this.camera);
  }
}
