"""Конь формулами: скелет из опорных точек по пропорциям лошади, мышцы — объёмы, сглаженное объединение.
Здесь же общий для коня и всадника набор: тела-формулы, поле расстояний на решётке и быстрый показ без Blender.
Оси коня («сагиттальные»): X вперёд, Y влево, Z вверх от верха постамента; единица — высота в холке стоящего коня."""
import numpy as np

F = np.float32


def unit(v):
    v = np.asarray(v, float)
    return v / max(np.linalg.norm(v), 1e-12)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * (k * .25)


def smax(a, b, k):
    return -smin(-a, -b, k)


# ---------- тела ----------
class RCone:
    """Круглый конус между точками a и b с радиусами r1, r2. ys — во сколько раз тело уже поперёк (по Y)."""

    def __init__(self, a, b, r1, r2=None, ys=1.0):
        r2 = r1 if r2 is None else r2
        self.a, self.b, self.r1, self.r2, self.ys = np.asarray(a, float), np.asarray(b, float), float(r1), float(r2), float(ys)
        r = max(r1, r2)
        e = np.array([r, r / ys, r])
        self.lo, self.hi = np.minimum(self.a, self.b) - e, np.maximum(self.a, self.b) + e

    def __call__(self, p):
        s = np.array([1, self.ys, 1], F)
        a, b = (self.a * s).astype(F), (self.b * s).astype(F)
        r1, r2 = F(self.r1), F(self.r2)
        ba = b - a
        l2 = F(max(ba @ ba, 1e-12)); rr = r1 - r2; a2 = l2 - rr * rr; il2 = F(1) / l2
        pa = p * s - a
        y = pa @ ba; z = y - l2
        x2 = ((pa * l2 - ba[None] * y[:, None]) ** 2).sum(1)
        y2 = y * y * l2; z2 = z * z * l2
        k = np.sign(rr) * rr * rr * x2
        d = np.where(np.sign(z) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - r2,
                     np.where(np.sign(y) * a2 * y2 < k, np.sqrt(x2 + y2) * il2 - r1, (np.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1))
        if self.ys != 1:
            t = np.clip(y * il2, 0, 1)
            v = pa - ba[None] * t[:, None]
            n = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
            d = d / np.sqrt(1 + (self.ys ** 2 - 1) * n[:, 1] ** 2)
        return d.astype(F)


class Ell:
    """Эллипсоид: центр c, полуоси r = (вдоль dir, поперёк, третья). Вторая ось — ближайшая к side (по умолчанию Y)."""

    def __init__(self, c, r, dir=(1, 0, 0), side=(0, 1, 0)):
        self.c = np.asarray(c, float); self.r = np.asarray(r, float) * np.ones(3)
        d = unit(dir); s = np.asarray(side, float); s = unit(s - d * (s @ d)); t = np.cross(d, s)
        self.M = np.stack([d, s, t])
        e = np.sqrt(((self.M * self.r[:, None]) ** 2).sum(0))
        self.lo, self.hi = self.c - e, self.c + e

    def __call__(self, p):
        q = (p - self.c.astype(F)) @ self.M.T.astype(F)
        r = self.r.astype(F)
        k0 = np.linalg.norm(q / r, axis=1); k1 = np.linalg.norm(q / (r * r), axis=1)
        return (k0 * (k0 - 1) / np.maximum(k1, 1e-6)).astype(F)


class Fn:
    """Произвольная формула с границами."""

    def __init__(self, fn, lo, hi):
        self.fn, self.lo, self.hi = fn, np.asarray(lo, float), np.asarray(hi, float)

    def __call__(self, p):
        return self.fn(p).astype(F)


class Sym:
    """То же тело с обеих сторон (зеркало по Y)."""

    def __init__(self, prim):
        self.p = prim
        self.lo, self.hi = prim.lo.copy(), prim.hi.copy()
        m = max(abs(prim.lo[1]), abs(prim.hi[1]))
        self.lo[1], self.hi[1] = -m, m

    def __call__(self, p):
        q = p.copy(); q[:, 1] = np.abs(q[:, 1])
        return self.p(q)


class Shape:
    """Тело из многих: add — прибавить со сглаживанием k, cut — вынуть. Каждое считается только возле себя."""

    def __init__(self, exact=False):
        self.ops = []
        self.exact = exact                 # считать все части везде: медленнее, зато расстояние верно и вдали от тела (по нему строятся оболочки — ткань, ремни)

    def add(self, prim, k=0.):
        self.ops.append((prim, float(k), 1)); return self

    def cut(self, prim, k=0.):
        self.ops.append((prim, float(k), -1)); return self

    def both(self, prim, k=0.):
        return self.add(Sym(prim), k)

    @property
    def lo(self):
        return np.min([o[0].lo for o in self.ops if o[2] > 0], 0)

    @property
    def hi(self):
        return np.max([o[0].hi for o in self.ops if o[2] > 0], 0)

    def __call__(self, p):
        d = np.full(len(p), 4., F); far = d.copy()
        for prim, k, sg in self.ops:
            pad = 9. if self.exact else 2.4 * k + .025
            out = np.maximum(np.maximum((prim.lo - pad).astype(F) - p, p - (prim.hi + pad).astype(F)), 0)
            d2 = (out * out).sum(1)
            m = d2 == 0
            if sg > 0:
                far = np.where(m, far, np.minimum(far, np.sqrt(d2) + F(pad * .5)))      # вне границ тела — только оценка снизу, в сглаживание она не идёт
                if m.any():
                    d[m] = smin(d[m], prim(p[m]), k)
            elif m.any():
                d[m] = smax(d[m], -prim(p[m]), k)
        return np.minimum(d, far)


class Placed:
    """Тело, заданное в своих осях, в осях статуи: p_своё = (p − o) @ R.T / s."""

    def __init__(self, shape, o, R, s):
        self.shape, self.o, self.R, self.s = shape, np.asarray(o, float), np.asarray(R, float), float(s)
        lo, hi = shape.lo, shape.hi
        c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) * s @ self.R + self.o
        self.lo, self.hi = c.min(0), c.max(0)

    def __call__(self, p):
        return self.shape(((p - self.o.astype(F)) @ self.R.T.astype(F) / F(self.s)).astype(F)) * F(self.s)


# ---------- поле на решётке ----------
def _up(d, f):
    """Растянуть решётку в f раз (узлы совпадают), линейно."""
    for ax in range(3):
        d = np.moveaxis(d, ax, 0)
        m = d.shape[0]
        o = np.empty(((m - 1) * f + 1,) + d.shape[1:], F)
        for j in range(f):
            o[j:-1:f] = d[:-1] * F(1 - j / f) + d[1:] * F(j / f)
        o[-1] = d[-1]
        d = np.moveaxis(o, 0, ax)
    return d


def field(fn, lo, hi, h, levels=(8, 2, 1), chunk=300000):
    """Значения формулы в узлах lo + i·h. Точно — только возле поверхности, дальше — грубая оценка расстояния."""
    lo = np.asarray(lo, float)
    n = (np.ceil((np.asarray(hi, float) - lo) / h).astype(int) // levels[0] + 1) * levels[0] + 1

    def ev(P):
        return np.concatenate([fn(P[i:i + chunk]) for i in range(0, len(P), chunk)]) if len(P) else np.zeros(0, F)
    d, ps = None, None
    for st in levels:
        if d is None:
            ax = [(lo[i] + np.arange(0, n[i], st) * h).astype(F) for i in range(3)]
            P = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
            d = ev(P).reshape([len(a) for a in ax])
        else:
            d = _up(d, ps // st)
            I = np.nonzero(np.abs(d) < ps * h * 1.35)
            P = (np.stack(I, 1) * (st * h) + lo).astype(F)
            d[I] = ev(P)
        ps = st
    return d


def mesh_of(fn, lo, hi, h):
    """Поверхность формулы: вершины, треугольники (наружу) и нормали по формуле."""
    from skimage.measure import marching_cubes
    lo = np.asarray(lo, float)
    d = field(fn, lo, hi, h)
    v, f, _, _ = marching_cubes(d, 0)
    V = v * h + lo
    return V, f.astype(np.int32)


def normals_of(fn, V, e=.0012, chunk=300000):
    P = np.asarray(V, F); N = np.zeros((len(P), 3), F)
    for i in range(0, len(P), chunk):
        q = P[i:i + chunk]
        for a in range(3):
            o = np.zeros(3, F); o[a] = e
            N[i:i + chunk, a] = fn(q + o) - fn(q - o)
    return (N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)).astype(np.float64)


# ---------- быстрый показ ----------
def look(fields, lo, h, path, views=((0, 8), (90, 8), (180, 8)), size=(420, 640), center=(0, 0, .92), span=1.75, colors=None, black=False):
    """fields — поля на одной решётке (узлы lo + i·h). views — (откуда смотрим: 0 — спереди, 180 — сзади, 90 — справа от фигуры… ; наклон). Картинки в ряд."""
    from scipy.ndimage import map_coordinates
    from PIL import Image
    lo = np.asarray(lo, float)
    allf = np.min(fields, 0) if len(fields) > 1 else fields[0]
    colors = colors or [(.62, .64, .68)] * len(fields)

    def at(A, P, order=1):
        return map_coordinates(A, ((P - lo) / h).T, order=order, mode='nearest')
    W, H = size
    ims = []
    for az, el in views:
        a, e = np.radians(az), np.radians(el)
        back = np.array([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)])      # от фигуры к зрителю
        right = unit(np.cross([0, 0, 1], back)) * -1
        up = np.cross(right, back) * -1
        if up[2] < 0:
            up = -up
        right = np.cross(up, back)
        u = (np.arange(W) + .5) / W - .5; v = .5 - (np.arange(H) + .5) / H
        U, Vv = np.meshgrid(u * span * W / H, v * span)
        O = np.asarray(center) + back * 2.2 + U[..., None] * right + Vv[..., None] * up
        O = O.reshape(-1, 3); t = np.zeros(len(O)); alive = np.ones(len(O), bool); hit = np.zeros(len(O), bool)
        for _ in range(90):
            idx = np.nonzero(alive)[0]
            if not len(idx):
                break
            P = O[idx] - back * t[idx, None]
            d = at(allf, P)
            hh = d < h * .25
            hit[idx[hh]] = True; alive[idx[hh]] = False
            t[idx] += np.maximum(d, h * .3) * .9
            alive[idx[t[idx] > 4.4]] = False
        img = np.full((len(O), 3), 1.0 if black else .07)
        if black:
            img[hit] = 0
        else:
            P = O[hit] - back * t[hit, None]
            N = np.stack([at(allf, P + np.eye(3)[i] * h) - at(allf, P - np.eye(3)[i] * h) for i in range(3)], 1)
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            col = np.array(colors)[np.argmin([at(f, P) for f in fields], 0)] if len(fields) > 1 else np.array(colors[0])[None]
            L1 = unit(back * .6 + up * .8 - right * .6); L2 = unit(back * .5 + right * .9 + up * .1); L3 = unit(-back * .8 + up * .5 + right * .3)
            ao = np.clip(at(allf, P + N * .02) / .02, 0, 1) * .5 + np.clip(at(allf, P + N * .07) / .07, 0, 1) * .5
            sh = .16 + .85 * np.clip(N @ L1, 0, 1) + .28 * np.clip(N @ L2, 0, 1) + .3 * np.clip(N @ L3, 0, 1) ** 2
            img[hit] = np.clip(col * (sh * (.35 + .65 * ao))[:, None], 0, 1)
        ims.append(img.reshape(H, W, 3))
    out = np.concatenate(ims, 1)
    Image.fromarray((np.clip(out, 0, 1) ** (1 / 1.8) * 255).astype(np.uint8)).save(path)


# ---------- конь ----------
def ry(deg):
    """Поворот в сагиттальной плоскости: нос вверх на угол."""
    t = np.radians(deg); c, s = np.cos(t), np.sin(t)
    return np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]])


def ang(deg, y=0.0):
    """Направление в сагиттальной плоскости: угол от «вперёд» к «вверх»; y — уклон вбок."""
    t = np.radians(deg)
    return unit([np.cos(t), y, np.sin(t)])


def palmar(d):
    """Задняя (сгибательная) сторона ноги для отрезка с направлением d."""
    return unit([d[2], 0, -d[0]])


POSE = dict(
    pitch=30,                     # насколько корпус поднят на дыбы
    hip=(0.0, .61),               # тазобедренный сустав: X и высота
    hind=((.10, .135), (.19, .14)),      # задние копыта: X подошвы и отступ вбок (правое, левое)
    hind_cannon=(24, 30),         # наклон плюсны назад от вертикали
    fore_arm=(-18, 12),           # предплечье: угол к горизонту (правая, левая)
    fore_cannon=(-118, -108),     # пясть
    fore_pastern=(-150, -140),
    poll=(.80, 1.53),             # затылок
    face=-80,                     # куда смотрит морда: угол линии затылок — губы
    turn=0.0,                     # поворот головы вбок (сдвиг затылка по Y)
)

# стоящий конь: опорные точки (X, |Y|, Z), холка = 1
CAN = dict(hip=(-.39, .10, .76), withers=(.20, 0, 1.0), chest=(.42, 0, .62), shoulder=(.40, .105, .64), elbow=(.20, .125, .56),
           buttock=(-.54, .075, .78), dock=(-.53, 0, .88), seat=(-.02, 0, .955))
LEN = dict(thigh=.242, gaskin=.334, hcannon=.225, pastern=.078, hoof=.078, humerus=.215, forearm=.233, fcannon=.215)
HS = 1.20                         # голова крупнее живой: по ней коня узнают издали
THICK = 1.22                      # ноги ниже запястья и скакательного сустава толще живых: камень и размер фигуры


class Horse:
    def __init__(self, **kw):
        self.P = P = dict(POSE, **kw)
        self.Rt = ry(P['pitch'])
        self.Hw = np.array([P['hip'][0], 0, P['hip'][1]])
        self.J = J = {}
        for name, c in CAN.items():
            for sx, s in ((-1, 'R'), (1, 'L')):
                J[name + s] = self.tw(np.array(c) * [1, sx, 1])
            J[name] = self.tw(np.array(c) * [1, 0, 1])
        for i, s in enumerate('RL'):
            sx = -1 if s == 'R' else 1
            # задняя нога: от копыта вверх, колено (stifle) — по двум длинам
            fx, fy = P['hind'][i]
            sole = np.array([fx, sx * fy, 0.])
            cor = sole + [-.022, 0, LEN['hoof'] * .9]
            fet = cor + LEN['pastern'] * ang(90 + 38)
            hock = fet + LEN['hcannon'] * ang(90 + P['hind_cannon'][i])
            hj = J['hip' + s]
            v = hock - hj; d = np.linalg.norm(v); d = min(d, LEN['thigh'] + LEN['gaskin'] - 1e-3)
            a = (LEN['thigh'] ** 2 - LEN['gaskin'] ** 2 + d * d) / (2 * d); hh = np.sqrt(max(LEN['thigh'] ** 2 - a * a, 0))
            fw = np.array([1, sx * .28, 0.]); fw = unit(fw - unit(v) * (fw @ unit(v)))
            J['stifle' + s] = hj + unit(v) * a + fw * hh
            J['hock' + s], J['hfet' + s], J['hcor' + s], J['hsole' + s] = hock, fet, cor, sole
            # передняя нога: от плеча вниз
            sh = J['shoulder' + s]
            el = sh + LEN['humerus'] * ang(201.8 + P['pitch'] + 6, sx * .10)
            kn = el + LEN['forearm'] * ang(P['fore_arm'][i], sx * .02)
            fe = kn + LEN['fcannon'] * ang(P['fore_cannon'][i], -sx * .03)
            co = fe + LEN['pastern'] * ang(P['fore_pastern'][i])
            so = co + LEN['hoof'] * ang(P['fore_pastern'][i] - 8)
            J['elbow' + s], J['knee' + s], J['ffet' + s], J['fcor' + s], J['fsole' + s] = el, kn, fe, co, so
        J['poll'] = np.array([P['poll'][0], P['turn'], P['poll'][1]])
        self.u = ang(P['face']); self.w = unit([-self.u[2], 0, self.u[0]])       # вдоль морды и «вперёд от лба»
        J['nose'] = self.hd(.40, 0, 0)

    def tw(self, c):
        """Точка стоящего коня → на своё место в позе."""
        return self.Hw + self.Rt @ (np.asarray(c, float) - [CAN['hip'][0], 0, CAN['hip'][2]])

    def td(self, v):
        return self.Rt @ np.asarray(v, float)

    def hd(self, u, y, w):
        """Точка головы: u — от затылка к губам, y — вбок, w — вперёд от лба."""
        return self.J['poll'] + (self.u * u + np.array([0, y, 0]) + self.w * w) * HS

    # --- тело ---
    def body(self):
        S = Shape()
        self.torso(S)
        for s in 'RL':
            self.hind(S, s); self.fore(S, s)
        self.neck(S); self.head(S)
        return S

    def trunk(self):
        """Корпус с шеей, бёдрами и плечами, без головы и ног ниже колена и локтя: на нём лежат попона, седло и ремни. Считается точно везде."""
        S = Shape(exact=True)
        self.torso(S)
        for s in 'RL':
            self.hind(S, s, upper=True); self.fore(S, s, upper=True)
        self.neck(S)
        return S

    def torso(self, S):
        J, tw, td = self.J, self.tw, self.td
        K = .10
        S.add(Ell(tw((.02, 0, .74)), (.34, .165, .225), td((1, 0, 0))))
        S.add(Ell(tw((.25, 0, .755)), (.19, .138, .205), td((1, 0, -.15))), K)
        S.add(RCone(tw((.36, 0, .60)), tw((.10, 0, .52)), .075, .09), K)
        S.add(Ell(tw((-.33, 0, .775)), (.23, .168, .21), td((1, 0, 0))), K)
        S.add(RCone(tw((.10, 0, .86)), tw((-.37, 0, .88)), .10, .105), K)
        S.add(Ell(tw((.19, 0, .925)), (.14, .05, .08), td((1, 0, 0))), .06)
        # мышцы корпуса
        S.both(Ell(tw((.285, .118, .80)), (.19, .045, .085), td((.22, 0, -.33))), .05)          # лопатка
        S.both(Ell(tw((.395, .10, .655)), (.06, .05, .06), td((1, 0, 0))), .04)                 # плечевой сустав
        S.both(Ell(tw((.215, .132, .67)), (.12, .045, .07), td((.06, 0, -.2))), .04)            # трицепс
        S.both(Ell(tw((.405, .06, .61)), (.075, .062, .09), td((1, 0, 0))), .03)                # грудные
        S.both(Ell(tw((-.30, .09, .885)), (.17, .08, .085), td((1, 0, .1))), .05)               # круп
        S.both(Ell(tw((-.245, .15, .875)), (.045, .03, .04), td((1, 0, 0))), .04)                # маклок

    def lower(self, S, a, b, c, t=THICK):
        """Пясть или плюсна (a → b) с сухожилием сзади, путовый сустав и бабка (b → c)."""
        d = unit(b - a); pm = palmar(d)
        S.add(RCone(a, b, .026 * t, .024 * t), .02)
        S.add(RCone(a + pm * .026 * t, b + pm * .022 * t, .014 * t, .016 * t), .012 * t)
        S.add(Ell(b, (.036 * t, .032 * t, .037 * t), d), .015)
        S.add(Ell(b + pm * .022 * t, (.022 * t,) * 3), .015)
        S.add(RCone(b, c, .029 * t, .031 * t), .015)

    def hind(self, S, s, upper=False):
        J = self.J
        hj, st, hk, fe, co = J['hip' + s], J['stifle' + s], J['hock' + s], J['hfet' + s], J['hcor' + s]
        sx = -1 if s == 'R' else 1
        d1, d2, d3 = unit(st - hj), unit(hk - st), unit(fe - hk)
        back2 = palmar(d2)
        g = st + (hk - st) * .45
        S.add(Ell((hj + st) / 2 + palmar(d1) * .03 + [0, sx * .02, 0], (.17, .078, .13), d1), .06)        # бедро
        S.add(RCone(J['buttock' + s], g + back2 * .03, .078, .045), .05)                                  # ягодица и задняя группа
        S.add(Ell(st + [.01, 0, 0], (.05, .045, .055), d1), .04)                                           # коленный сустав
        if upper:
            return
        S.add(RCone(st, hk, .07, .037), .04)                                                               # голень
        S.add(Ell(hk, (.052, .037, .042), d3), .02)                                                        # скакательный сустав
        kp = hk + palmar(d3) * .048 - d3 * .035                                                            # пяточный бугор
        S.add(RCone(hk, kp, .03, .022), .015)
        S.add(RCone(kp, g + back2 * .04, .017, .034), .02)                                                 # ахиллово сухожилие
        self.lower(S, hk, fe, co)

    def fore(self, S, s, upper=False):
        J = self.J
        sh, el, kn, fe, co = J['shoulder' + s], J['elbow' + s], J['knee' + s], J['ffet' + s], J['fcor' + s]
        d1, d2 = unit(kn - el), unit(fe - kn)
        S.add(RCone(sh, el, .075, .062), .05)
        S.add(Ell(el - d1 * .03, (.036,) * 3), .03)                                                        # локтевой бугор
        if upper:
            return
        S.add(RCone(el, kn, .068, .034), .04)
        S.add(Ell(el + (kn - el) * .28 - palmar(d1) * .02, (.095, .045, .055), d1), .03)                     # разгибатели
        S.add(Ell(kn, (.046, .038, .039), d1 + d2), .02)                                                   # запястье
        S.add(Ell(kn + palmar(unit(d1 + d2)) * .032, (.021,) * 3), .015)
        self.lower(S, kn, fe, co)

    def neck_line(self):
        """Ось шеи: от основания в корпусе дугой к затылку. Точки и радиусы (в сагиттальной плоскости)."""
        J = self.J
        a = self.tw((.30, 0, .84)); b = self.hd(.035, 0, -.08)
        c = (a + b) / 2 + np.array([-.07, 0, .10])                                                         # дуга: гребень шеи выгнут вверх-назад
        t = np.linspace(0, 1, 5)[:, None]
        P = (1 - t) ** 2 * a + 2 * t * (1 - t) * c + t ** 2 * b
        return P, np.array([.175, .15, .122, .098, .08])

    def neck(self, S):
        P, r = self.neck_line()
        for i in range(len(P) - 1):
            S.add(RCone(P[i], P[i + 1], r[i], r[i + 1], ys=1.6), .05)

    def head(self, S):
        hd = self.hd
        def Ell_(c, r, *a): return Ell(c, np.asarray(r) * HS, *a)
        def RC(a, b, r1, r2=None): return RCone(a, b, r1 * HS, (r1 if r2 is None else r2) * HS)
        u, w = self.u, self.w
        S.add(Ell_(hd(.06, 0, -.005), (.085, .072, .062), u), .05)                                          # череп
        S.add(RC(hd(.05, 0, 0), hd(.34, 0, 0), .06, .043), .03)                                         # спинка носа
        S.both(Ell_(hd(.135, .028, -.075), (.085, .042, .075), u), .03)                                     # ганаш
        S.both(RC(hd(.16, .03, -.11), hd(.36, .022, -.05), .032, .026), .03)                            # нижняя челюсть
        S.add(Ell_(hd(.355, 0, -.012), (.055, .052, .052), u), .03)                                         # храп
        S.add(Ell_(hd(.375, 0, -.058), (.03, .03, .025), u), .02)                                           # подбородок
        S.both(Ell_(hd(.368, .036, .012), (.026, .018, .02), u), .012)                                      # крыло ноздри
        S.cut(Sym(Ell_(hd(.378, .041, .020), (.017, .009, .011), u + w * .3)), .006)                        # ноздря
        S.cut(Sym(RC(hd(.335, .062, -.03), hd(.405, .0, -.04), .005)), .004)                            # рот
        S.both(Ell_(hd(.118, .062, .022), (.03, .018, .016), u), .02)                                       # надбровье
        S.cut(Sym(Ell_(hd(.142, .074, .004), (.024, .014, .017), u)), .008)                                 # глазница
        S.both(Ell_(hd(.14, .060, .006), (.019,) * 3), .004)                                                # глаз
        S.both(RC(hd(.165, .058, -.022), hd(.255, .05, -.02), .011, .008), .02)                         # скуловой гребень
        eb, et = hd(.0, .04, -.01), hd(-.095, .055, .015)
        S.both(RC(eb, et, .028, .006), .015)                                                            # ухо
        S.cut(Sym(Ell_(eb + (et - eb) * .5 + w * .018 + [0, .008, 0], (.042, .012, .016), et - eb)), .006)

    def hooves(self):
        S, J = Shape(), self.J
        for s in 'RL':
            for a, b, ground in ((J['hcor' + s], J['hsole' + s], True), (J['fcor' + s], J['fsole' + s], False)):
                t = THICK
                d = unit(b - a)
                top = a - d * .012
                cone = RCone(top, b + d * .03, .034 * t, .052 * t)
                n, c0 = (np.array([0, 0, -1.]), np.array([0, 0, 0.])) if ground else (d, b)
                S.add(Fn(lambda p, cone=cone, n=n, c0=c0: np.maximum(cone(p), (p - c0.astype(F)) @ n.astype(F)), cone.lo, cone.hi))
        return S

    # --- грива, хвост ---
    def crest(self, n=80):
        """Гребень шеи: точки оси, радиусы, касательные и направление «к гребню»."""
        P, r = self.neck_line()
        t = np.linspace(0, 1, n); k = np.linspace(0, 1, len(P))
        C = np.stack([np.interp(t, k, P[:, i]) for i in range(3)], 1)
        R = np.interp(t, k, r)
        tg = np.gradient(C, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True)
        up = np.stack([-tg[:, 2], 0 * tg[:, 0], tg[:, 0]], 1)
        return C, R, tg, up

    def mane_locks(self):
        """Пряди гривы: каждая начинается на гребне шеи, переваливает на левую сторону и лежит по шее вниз и назад, к холке; концы волной.
        Список (точки оси, радиусы)."""
        C, R, tg, up = self.crest()
        side = np.array([0, 1., 0])
        n = 7
        out = []
        for i in range(n):
            k = int(9 + (len(C) - 16) * i / (n - 1))
            r0 = R[k]
            ln = 1 + .18 * (i % 2) - .25 * (i == n - 1)                                             # длина прядей разная, у затылка короче
            pts, rad = [], []
            for a_, c_, r_ in ((.0, -.02, .026), (.022, .0, .038), (.070, .028, .042), (.135, .072, .038), (.200, .118, .030), (.255, .150, .020), (.292, .150, .010)):
                a_, c_ = a_ * ln, c_ * ln
                lat = (r0 / 1.6) * np.sqrt(max(1 - ((r0 - a_) / r0) ** 2, 0)) if a_ > 0 else 0.
                lat = min(lat, r0 / 1.6) if a_ < r0 else r0 / 1.6 * max(1 - (a_ - r0) / (r0 * 1.2), .55)
                pts.append(C[k] + up[k] * (r0 + .010 - a_) + side * (lat + .018 * (a_ > 0)) - tg[k] * (c_ + .014 * np.sin(a_ * 26 + i)))
                rad.append(r_)
            out.append((np.array(pts), np.array(rad)))
        ks = np.arange(6, len(C) - 3, 6)                                                            # валик по гребню: с другой стороны шеи грива видна ровной каменной грядой
        out.append((np.array([C[k] + up[k] * (R[k] + .004) + side * .012 for k in ks]), np.full(len(ks), .034)))
        f0 = self.hd(-.02, 0, .0)                                                                   # чёлка
        out.append((np.array([f0, self.hd(.03, .012, .062), self.hd(.085, .03, .078), self.hd(.125, .05, .066)]), np.array([.03, .03, .024, .018]) * HS))
        return out

    def mane(self):
        """Грива: крупные вытянутые пряди лежат по шее на одну сторону, внахлёст, как черепица; чёлка между ушей."""
        S = Shape()
        for pts, rad in self.mane_locks():
            for j in range(len(pts) - 1):
                S.add(RCone(pts[j], pts[j + 1], rad[j], rad[j + 1]), .014 if j else 0.)
        return S

    def tail_line(self):
        d = self.J['dock']
        k = np.array([d + [.04, 0, -.01], d + self.td((-.07, 0, .035)), d + [-.115, .01, -.10], np.array([d[0] - .085, .03, d[2] - .27]),
                      np.array([d[0] - .125, .0, d[2] - .42]), np.array([d[0] - .09, -.035, .10]), np.array([d[0] - .02, -.02, .012])])
        rad = np.array([.035, .05, .07, .08, .075, .058, .03])
        t = np.linspace(0, 1, 15); kk = np.linspace(0, 1, len(k))
        from scipy.interpolate import CubicSpline
        return CubicSpline(kk, k)(t), np.interp(t, kk, rad)

    def tail_locks(self):
        """Пряди хвоста: шесть толстых, свитых вокруг общей оси, и сердцевина. Список (точки оси, радиусы)."""
        C, R = self.tail_line()
        tg = np.gradient(C, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True)
        side = np.array([0, 1., 0])
        n = 6
        out = []
        for j in range(n):
            pts = []
            for i in range(len(C)):
                a = 2 * np.pi * j / n + 1.9 * i / (len(C) - 1) * np.pi
                nb = unit(np.cross(tg[i], side))
                pts.append(C[i] + (side * np.cos(a) * 1.25 + nb * np.sin(a) * .8) * R[i] * .56)
            out.append((np.array(pts), R * .50))
        out.append((C, R * .62))
        return out

    def tail(self):
        """Хвост: широкий, S-образный, шесть толстых прядей, свитых вокруг общей оси; концом касается постамента."""
        S = Shape()
        L = self.tail_locks()
        for n_, (pts, rad) in enumerate(L):
            for i in range(len(pts) - 1):
                S.add(RCone(pts[i], pts[i + 1], rad[i], rad[i + 1]), .01 if n_ == len(L) - 1 else .008)
        return S

    # --- сбруя и попона ---
    def can(self, p):
        """Точки позы → в оси стоящего коня."""
        return (p - self.Hw.astype(F)) @ self.Rt.astype(F) + np.array([CAN['hip'][0], 0, CAN['hip'][2]], F)

    def box(self, lo, hi):
        c = np.array([self.tw((x, y, z)) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
        return c.min(0), c.max(0)

    def collar_co(self, c):
        """Воротник у основания шеи: расстояние за плоскостью ворота (sc), угол вокруг шеи (0 — холка, ±π — грудь), расстояние от середины основания шеи."""
        sc = (c[:, 0] - F(.25)) * F(.66) + (c[:, 2] - F(1.0)) * F(.75)
        m = -(c[:, 0] - F(.30)) * F(.75) + (c[:, 2] - F(.83)) * F(.66)
        th = np.arctan2(c[:, 1], m)
        rho = np.sqrt((c[:, 0] - F(.30)) ** 2 + c[:, 1] ** 2 + (c[:, 2] - F(.83)) ** 2)
        return sc, th, rho

    STRAP_A, STRAP_N = np.array([.455, 0, .60]), np.array([.539, 0, .842])
    HEM, TEETH, TOOTH = .60, .085, .05          # край попоны: высота (в осях стоящего коня), шаг и глубина зубцов
    CLOTH, COLLAR, STRAP = .012, .025, .036     # толщины слоёв над телом: попона, воротник, ремни

    def strap_co(self, c):
        """Нагрудный ремень: поперёк ремня (0 — середина), угол вдоль ремня вокруг груди (0 — спереди)."""
        v = (c[:, 0] - F(self.STRAP_A[0])) * F(self.STRAP_N[0]) + (c[:, 2] - F(self.STRAP_A[2])) * F(self.STRAP_N[2])
        al = (c[:, 0] - F(.22)) * F(.842) - (c[:, 2] - F(.72)) * F(.539)
        return v, np.arctan2(c[:, 1], al)

    def hem(self, c):
        """Высота зубчатого края попоны над точкой (в осях стоящего коня)."""
        return F(self.HEM) - F(self.TOOTH) * tri((c[:, 0] + F(.28)) * F(1 / self.TEETH))

    def cloth_co(self, p):
        """Попона: расстояние до корпуса (d0), до корпуса с провисшей тканью (d), место в осях стоящего коня и толщина ткани со складками."""
        T = self.trunk_s
        c = self.can(p)
        d0 = T(p)
        L = F(.10) * smooth_(c[:, 0], -.50, -.36)                                                       # ткань висит отвесно: корпус, «протянутый» вниз
        d = d0
        up = np.array([0, 0, 1], F)
        for i in (1, 2, 3):
            s_ = L * F(i / 3)
            d = np.minimum(d, T(p + up[None] * s_[:, None]) + F(.10) * s_)
        dep = smooth_(F(.84) - c[:, 2], 0, .22)                                                         # складки растут к краю, идут отвесно
        fl = np.cos(p[:, 0] * F(2 * np.pi / .078) + np.where(p[:, 1] > 0, F(1.3), F(0)))
        ze = self.hem(c)
        t = F(self.CLOTH) + F(.013) * dep * (F(.5) + F(.5) * fl) + F(.005) * smooth_(ze + F(.05) - c[:, 2], 0, .05)
        return d0, d, c, t, ze

    def cloth(self):
        """Попона: цельная ткань по крупу, бокам и груди, край зубцами; у основания шеи поверх неё воротник с зубцами."""
        def fn(p):
            d0, d, c, t, ze = self.cloth_co(p)
            sc, th, rho = self.collar_co(c)
            inner = -(d0 + F(.03))
            cl = np.maximum(np.maximum(d - t, inner), np.maximum(np.maximum((ze - c[:, 2]) * F(.62), F(-.50) - c[:, 0]), sc - F(.02)))
            Rr = F(.225) + F(.075) * tri(th * F(11 / (2 * np.pi)))
            col = np.maximum(np.maximum(d0 - (F(self.COLLAR) + F(.006) * smooth_(sc, -.005, .025)), inner), np.maximum(sc - F(.032), (rho - Rr) * F(.66)))
            return np.minimum(cl, col)
        lo, hi = self.box((-.56, -.26, .46), (.62, .26, 1.12))
        lo[2] -= .12
        return Fn(fn, lo, hi)

    PLAQUE = (.088, .047)              # бляха нагрудного ремня: полуширина и полувысота

    def plaque_at(self):
        """Бляха нагрудного ремня: середина лицевой плоскости и оси (наружу, вбок, вверх по ремню). Плоскость — перед самой выпуклой точкой груди
        под бляхой: грудные мышцы под ней не выпирают двумя буграми."""
        dr = np.array([.842, 0, -.539])
        s_ = np.linspace(.3, -.2, 200)
        best = -9.
        for y in (0, .03, .06, .08):
            pts = np.array([self.tw(self.STRAP_A + [0, y, 0] + dr * x) for x in s_])
            d = self.trunk_s(pts.astype(F))
            best = max(best, float(s_[int(np.argmax(d < self.STRAP))]))
        return self.tw(self.STRAP_A + dr * (best + .006)), self.td(dr), np.array([0, 1., 0]), self.td(self.STRAP_N)

    def plaque_co(self, p):
        """Место на бляхе: наружу от лицевой плоскости, вбок, вверх и «расстояние» до её края (минус — внутри)."""
        c, n, sd, v = self.plaque_at() if not hasattr(self, '_plq') else self._plq
        self._plq = (c, n, sd, v)
        q = p - c.astype(F)
        a, y, t = q @ n.astype(F), q @ sd.astype(F), q @ v.astype(F)
        W, Hh = self.PLAQUE
        e = ((np.abs(y) / F(W)) ** 4 + (np.abs(t) / F(Hh)) ** 4) ** F(.25) - 1
        return a, y, t, e * F(Hh)

    def strap(self):
        """Ремни поверх попоны: нагрудный с зубцами-подвесками и одной плоской бляхой спереди уходит под седло; подхвостный — по крупу от седла к хвосту."""
        T = self.trunk_s

        def fn(p):
            d = T(p); c = self.can(p)
            inner = -(d + F(.03))
            v, a = self.strap_co(c)
            tab = tri(a * F(16 / (2 * np.pi)) + F(.5)) * (F(1) - smooth_(np.abs(a), 1.0, 1.25))
            br = np.maximum(np.maximum(d - F(self.STRAP), inner), np.maximum(np.maximum(v - F(.026), (F(-.026) - F(.046) * tab - v) * F(.62)), F(-.03) - c[:, 0]))
            cr = np.maximum(np.maximum(d - F(.024), inner), np.maximum(np.maximum(np.abs(c[:, 1]) - F(.021), c[:, 0] + F(.24)), np.maximum(F(-.535) - c[:, 0], F(.80) - c[:, 2])))
            pa, py, pt, pe = self.plaque_co(p)
            pl = np.maximum(np.maximum(pe, pa), -(pa + F(.09)))
            return np.minimum(np.minimum(br, pl), cr)
        lo, hi = self.box((-.56, -.24, .45), (.60, .24, 1.04))
        return Fn(fn, lo, hi)

    def saddle(self):
        """Боевое седло: подушка, высокая передняя лука и высокая задняя, охватывающая бёдра всадника; крылья по бокам."""
        S, tw, td = Shape(), self.tw, self.td
        S.add(Ell(tw((-.03, 0, .975)), (.185, .115, .050), td((1, 0, 0))))
        S.add(Ell(tw((.140, 0, 1.035)), (.028, .082, .092), td((1, 0, .30))), .012)                 # передняя лука
        S.add(Ell(tw((-.215, 0, 1.040)), (.028, .140, .100), td((1, 0, -.28))), .012)               # задняя лука: одна широкая пластина
        S.both(Ell(tw((-.02, .150, .87)), (.105, .020, .085), td((1, 0, 0))), .012)                 # крылья седла под бедром всадника
        return S

    DRAPE = dict(top=.895, bot=.335, x0=.815, back=.115, w0=.082, w1=.15, t=.030)

    def drape_co(self, p):
        """Свисающее полотнище попоны: место поверхности X(y, z), полуширина и уклоны."""
        D = self.DRAPE
        y, z = p[:, 1], p[:, 2]
        k = np.clip((F(D['top']) - z) / F(D['top'] - D['bot']), 0, 1.2)
        w = F(D['w0']) + F(D['w1'] - D['w0']) * smooth_(F(.50) - z, 0, .14)
        u = y / w
        amp = F(.030) * smooth_(k, .05, .75)
        fl = np.cos(u * F(7.2) + F(.5)) * F(.62) + np.cos(u * F(12.5) - F(1.1) + k * F(1.3)) * F(.38)
        X = F(D['x0']) - F(D['back']) * k ** F(1.35) + amp * fl
        Xy = amp * (-np.sin(u * F(7.2) + F(.5)) * F(.62 * 7.2) - np.sin(u * F(12.5) - F(1.1) + k * F(1.3)) * F(.38 * 12.5)) / w
        return X, Xy, w, k, u

    def drape(self):
        """Попона спереди: из-под нагрудного ремня тяжёлое полотнище крупными складками висит между передних ног почти до скалы."""
        D = self.DRAPE

        def fn(p):
            X, Xy, w, k, u = self.drape_co(p)
            g = np.sqrt(F(1) + Xy * Xy + F(.05))
            d = np.abs(p[:, 0] - X) / g - F(D['t'] / 2)
            hem = F(D['bot']) + F(.03) * tri(u * F(2.5) + F(.5)) * (np.abs(u) < 1)
            return np.maximum(np.maximum(d, np.abs(p[:, 1]) - w), np.maximum(hem - p[:, 2], p[:, 2] - F(D['top'])))
        return Fn(fn, (D['x0'] - D['back'] * 1.3 - .07, -D['w1'] - .01, D['bot'] - .01), (D['x0'] + .07, D['w1'] + .01, D['top'] + .01))

    def chanfron(self):
        """Стальной налобник: пластина по лбу и спинке носа с ребром посередине, вырезы для глаз с отогнутым краем, розетка с коротким шипом на лбу."""
        H_ = Shape(exact=True); self.head(H_)
        J, u, w = self.J, self.u.astype(F), self.w.astype(F)
        po = J['poll'].astype(F)
        eye = [self.hd(.14, sg * .062, .008) for sg in (-1, 1)]

        def fn(p):
            d = H_(p)
            q = (p - po) / F(HS)
            cu, cy, cw = q @ u, q[:, 1], q @ w
            t = F(.010) + F(.007) * np.exp(-(cy / F(.011)) ** 2) * smooth_(cu, .0, .05)
            edge = F(-.022) + F(.030) * smooth_(cu, .10, .30) + F(.02) * np.exp(-((cu - F(.14)) / F(.035)) ** 2)      # край пластины: у глаз отступает
            lo_ = cu - (F(.305) + F(.012) * np.cos(cy * F(60)))
            inner = -(d + F(.03))
            sh = np.maximum(np.maximum(d - t * F(HS), inner), np.maximum(np.maximum(lo_ * F(HS), (F(.012) - cu) * F(HS)), (edge - cw) * F(HS)))
            e = np.minimum(np.linalg.norm(p - eye[0].astype(F), axis=1), np.linalg.norm(p - eye[1].astype(F), axis=1))
            sh = np.maximum(sh, F(.034 * HS) - e)                                                                       # вырезы для глаз
            rim = np.maximum(np.maximum(np.abs(e - F(.038 * HS)) - F(.006 * HS), d - F(.017 * HS)), inner)
            rim = np.maximum(rim, (F(-.03) - cw) * F(HS))
            return np.minimum(sh, rim)
        S = Shape()
        lo = np.min([self.hd(a, b, c) for a in (-.05, .33) for b in (-.1, .1) for c in (-.06, .14)], 0)
        hi = np.max([self.hd(a, b, c) for a in (-.05, .33) for b in (-.1, .1) for c in (-.06, .14)], 0)
        S.add(Fn(fn, lo, hi))
        c = self.hd(.075, 0, .074)
        S.add(Ell(c, (.010 * HS, .026 * HS, .026 * HS), self.w), .003)
        S.add(RCone(c, c + self.w * .030 * HS, .013 * HS, .005 * HS), .004)
        return S

    def groups(self):
        self.body_s, self.trunk_s = self.body(), self.trunk()
        return {'horse': self.body_s, 'hoof': self.hooves(), 'mane': self.mane(), 'tail': self.tail(), 'chanfron': self.chanfron(),
                'cloth': self.cloth(), 'drape': self.drape(), 'strap': self.strap(), 'saddle': self.saddle()}


def tri(x):
    """Зубцы: 0 в целых точках, 1 посередине между ними."""
    return F(1) - F(2) * np.abs(x - np.floor(x) - F(.5))


def smooth_(x, a, b):
    t = np.clip((x - F(a)) / F(b - a), 0, 1)
    return t * t * (F(3) - F(2) * t)


def frame(yaw, s, origin=(0, 0), top=.19):
    """Оси коня в осях статуи: строки R — вперёд, влево, вверх; начало — на верху постамента."""
    a = np.radians(yaw)
    R = np.array([[np.sin(a), np.cos(a), 0], [-np.cos(a), np.sin(a), 0], [0, 0, 1.]])
    return np.array([origin[0], origin[1], top]), R, s


if __name__ == '__main__':
    import sys, time
    from pathlib import Path
    out = Path(__file__).resolve().parents[2] / '.work/t'
    out.mkdir(parents=True, exist_ok=True)
    H = Horse()
    G = H.groups()
    lo, hi = np.min([g.lo for g in G.values()], 0), np.max([g.hi for g in G.values()], 0)
    print('границы коня:', np.round(lo, 3), np.round(hi, 3), 'длина', round(hi[0] - lo[0], 3))
    h = .008 if '--fine' not in sys.argv else .004
    t = time.time()
    lo, hi = lo - .05, hi + .05
    fl = [field(g, lo, hi, h) for g in G.values()]
    print('поле', fl[0].shape, round(time.time() - t, 1), 'с')
    I = np.nonzero(np.min(fl, 0) < 0); XY = np.stack(I[:2], 1) * h + lo[:2]
    cc = XY.mean(0)
    for _ in range(200):
        r = np.linalg.norm(XY - cc, axis=1); k = r.argmax(); cc += (XY[k] - cc) * .02
    print('круг: центр', np.round(cc, 3), 'радиус', round(float(r.max()), 3), '→ масштаб при радиусе .465:', round(.465 / float(r.max()), 3), 'верх', round(float(I[2].max() * h + lo[2]), 3))
    c = (lo + hi) / 2; c = (c[0], 0, c[2])
    cols = [(.62, .64, .68), (.35, .36, .4), (.6, .52, .4), (.6, .52, .4), (.45, .5, .6), (.6, .45, .45), (.6, .45, .45), (.62, .5, .3), (.45, .36, .3)]
    span = float(hi[2] - lo[2]) * 1.02
    sz = (int(760 * (hi[0] - lo[0]) / (hi[2] - lo[2])), 760)
    # оси коня: X вперёд, Y влево → look считает «перёд» по +Y; поэтому вид сбоку — это az = 0 для поля в осях коня, повернём оси
    fl2 = [np.ascontiguousarray(f.transpose(1, 0, 2)[::-1]) for f in fl]                                  # (−Y, X, Z): фигура смотрит в +«y»
    lo2 = np.array([-hi[1], lo[0], lo[2]])
    look(fl2, lo2, h, out / 'horse-a.png', views=((90, 5), (-90, 5)), size=sz, center=(0, c[0], c[2]), span=span, colors=cols)
    look(fl2, lo2, h, out / 'horse-b.png', views=((0, 5), (180, 5), (40, 25), (-140, 30), (200, 55)), size=(int(sz[0] * .8), sz[1]), center=(0, c[0], c[2]), span=span, colors=cols)
    print('показ', round(time.time() - t, 1), 'с')
