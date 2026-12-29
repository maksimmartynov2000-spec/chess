"""Лепка из формул: статуя — это поле расстояний (SDF), собранное из простых тел с плавными стыками.

Координаты: x — вправо от фигуры, y — вперёд (куда смотрит), z — вверх, пол — z = 0, клетка доски — 1.
Поле — пара массивов (d, m): d — расстояние до поверхности (меньше нуля — внутри), m — доля «бронзы» (кайма, короны).
"""
import numpy as np

F = np.float32
BIG = F(9)


def V(*a):
    return np.array(a, F)


def ln(q):
    return np.sqrt(np.einsum('ij,ij->i', q, q))


# ---------- тела ----------
def ball(p, c, r):
    return ln(p - V(*c)) - F(r)


def egg(p, c, r, R=None):
    """Эллипсоид; R — матрица поворота."""
    q = p - V(*c)
    if R is not None:
        q = q @ R
    r = V(*r)
    k0, k1 = ln(q / r), ln(q / (r * r))
    return (k0 * (k0 - 1) / np.maximum(k1, 1e-6)).astype(F)


def cone(p, a, b, ra, rb):
    """Круглый «конус» между двумя шарами разных радиусов."""
    a, b = V(*a), V(*b)
    ab = b - a
    t = np.clip((p - a) @ ab / max(float(ab @ ab), 1e-9), 0, 1).astype(F)
    return ln(p - a - t[:, None] * ab) - (F(ra) + (F(rb) - F(ra)) * t)


def chain(p, pts, rs, k=.02):
    d = None
    for i in range(len(pts) - 1):
        e = cone(p, pts[i], pts[i + 1], rs[i], rs[i + 1])
        d = e if d is None else smin(d, e, k)
    return d


def box(p, c, h, r=0., R=None):
    q = p - V(*c)
    if R is not None:
        q = q @ R
    q = np.abs(q) - (V(*h) - F(r))
    return ln(np.maximum(q, 0)) + np.minimum(q.max(1), 0) - F(r)


def tri(p, a, b, c, t):
    """Треугольная пластина толщиной 2t со скруглёнными краями."""
    a, b, c = V(*a), V(*b), V(*c)
    ba, cb, ac = b - a, c - b, a - c
    n = np.cross(ba, ac)
    pa, pb, pc = p - a, p - b, p - c
    ins = np.sign(pa @ np.cross(ba, n)) + np.sign(pb @ np.cross(cb, n)) + np.sign(pc @ np.cross(ac, n)) < 2

    def seg(q, e):
        s = np.clip(q @ e / (e @ e), 0, 1)
        return ((q - s[:, None] * e) ** 2).sum(1)
    e = np.minimum(np.minimum(seg(pa, ba), seg(pb, cb)), seg(pc, ac))
    f = (pa @ n) ** 2 / (n @ n)
    return (np.sqrt(np.where(ins, e, f)) - t).astype(F)


def cyl(p, c, r, h, rd=0.):
    """Стоячий цилиндр радиуса r, полувысоты h."""
    q = p - V(*c)
    a = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2) - F(r - rd)
    b = np.abs(q[:, 2]) - F(h - rd)
    return np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(b, 0) ** 2) + np.minimum(np.maximum(a, b), 0) - F(rd)


def torus(p, c, r, t, R=None, flat=1.):
    q = p - V(*c)
    if R is not None:
        q = q @ R
    a = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2) - F(r)
    return np.sqrt(a * a + (q[:, 2] / F(flat)) ** 2) - F(t)


def lathe(p, prof, c=(0, 0)):
    """Тело вращения: замкнутый многоугольник (r, z)."""
    r = np.sqrt((p[:, 0] - F(c[0])) ** 2 + (p[:, 1] - F(c[1])) ** 2)
    return poly(r, p[:, 2], prof)


def poly(x, y, prof):
    v = np.array(prof, F)
    d = np.full(len(x), F(1e9))
    s = np.ones(len(x), F)
    n = len(v)
    j = n - 1
    for i in range(n):
        ex, ey = v[j] - v[i]
        wx, wy = x - v[i, 0], y - v[i, 1]
        t = np.clip((wx * ex + wy * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1)
        d = np.minimum(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
        c1, c2, c3 = y >= v[i, 1], y < v[j, 1], ex * wy > ey * wx
        flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        s = np.where(flip, -s, s)
        j = i
    return (s * np.sqrt(d)).astype(F)


def spline(z, zs, vs):
    """Плавная кривая через точки (монотонные кубики)."""
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(zs, vs)(np.clip(z, zs[0], zs[-1])).astype(F)


def sweep(p, zs, rx, ry=None, cx=None, cy=None, fold=None, k=.8, rd=.01):
    """Тело с овальными сечениями вдоль z: rx, ry, cx, cy — значения на высотах zs. fold(угол, z) — добавка к радиусу."""
    z = p[:, 2]
    a = spline(z, zs, rx)
    b = spline(z, zs, ry) if ry is not None else a
    x = p[:, 0] - (spline(z, zs, cx) if cx is not None else 0)
    y = p[:, 1] - (spline(z, zs, cy) if cy is not None else 0)
    q = np.sqrt((x / a) ** 2 + (y / b) ** 2)
    m = np.minimum(a, b)
    if fold is not None:
        r = np.sqrt(x * x + y * y)
        d = r - (r / np.maximum(q, 1e-4)) - fold(np.arctan2(x, y), z)
        d = np.where(q < .3, (q - 1) * m, d)
    else:
        d = (q - 1) * m
    d = d * F(k)
    h = np.maximum(zs[0] - z, z - zs[-1]) + F(rd)
    d = d + F(rd)
    return (np.sqrt(np.maximum(d, 0) ** 2 + np.maximum(h, 0) ** 2) + np.minimum(np.maximum(d, h), 0) - F(rd)).astype(F)


# ---------- сборка ----------
def smin(a, b, k):
    h = np.maximum(F(k) - np.abs(a - b), 0) / F(k)
    return np.minimum(a, b) - h * h * F(k) * F(.25)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Body:
    """Накопитель: add — прирастить, cut — вырезать, skin — рельеф на готовом."""

    def __init__(s, p):
        s.p, s.d, s.m = p, np.full(len(p), BIG), np.zeros(len(p), F)

    def add(s, d, k=0., m=0.):
        near = d < s.d
        if k > 0:
            w = np.clip(.5 + .5 * (s.d - d) / F(k), 0, 1)
            s.m = s.m * (1 - w) + m * w
            s.d = smin(s.d, d, k)
        else:
            s.m = np.where(near, F(1) * m, s.m)
            s.d = np.minimum(s.d, d)
        return s

    def cut(s, d, k=0.):
        s.d = smax(s.d, -d, k) if k > 0 else np.maximum(s.d, -d)
        return s

    def skin(s, h, m=None):
        """h > 0 — наружу. m — где бронза (маска 0..1)."""
        near = np.abs(s.d) < .06
        s.d = s.d - np.where(near, h, 0)
        if m is not None:
            s.m = np.where(near, np.maximum(s.m, m), s.m)
        return s

    def join(s, o, k=0.):
        w = np.clip(.5 + .5 * (s.d - o.d) / F(k), 0, 1) if k > 0 else (o.d < s.d)
        s.m = np.where(w > 0, s.m * (1 - w) + o.m * w, s.m)
        s.d = smin(s.d, o.d, k) if k > 0 else np.minimum(s.d, o.d)
        return s


def flip(p, side=1):
    """Зеркало по x: лепим одну сторону, получаем обе."""
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0]) * side
    return q


def ring(p, n, c=(0, 0), ph=0.):
    """Повтор по кругу: возвращает точки в секторе, где y — наружу."""
    x, y = p[:, 0] - F(c[0]), p[:, 1] - F(c[1])
    r, a = np.sqrt(x * x + y * y), np.arctan2(x, y) - F(ph)
    s = F(2 * np.pi / n)
    a = a - s * np.round(a / s)
    return np.stack([r * np.sin(a), r * np.cos(a), p[:, 2]], 1).astype(F)


def rot(ax=0, ay=0, az=0):
    """Поворот в градусах вокруг x, затем y, затем z. Столбцы — оси тела."""
    ax, ay, az = np.radians([ax, ay, az])
    X = np.array([[1, 0, 0], [0, np.cos(ax), -np.sin(ax)], [0, np.sin(ax), np.cos(ax)]])
    Y = np.array([[np.cos(ay), 0, np.sin(ay)], [0, 1, 0], [-np.sin(ay), 0, np.cos(ay)]])
    Z = np.array([[np.cos(az), -np.sin(az), 0], [np.sin(az), np.cos(az), 0], [0, 0, 1]])
    return (Z @ Y @ X).astype(F)


# ---------- рельеф ----------
def band(x, a, b, s=.004):
    """1 внутри отрезка [a, b], мягкие края."""
    return (np.clip((x - a) / s + .5, 0, 1) * np.clip((b - x) / s + .5, 0, 1)).astype(F)


def step(x, s=.004):
    return np.clip(x / s + .5, 0, 1).astype(F)


def folds(a, z, n=11, seed=0., sharp=.6):
    """Складки ткани: неровные рёбра вдоль z, от −1 до 1."""
    w = np.sin(a * n + seed + .7 * np.sin(a * 3 + seed * 2) + .5 * np.sin(z * 7 + a * 2 + seed))
    w2 = np.sin(a * (n * 2 - 3) + seed * 3 + z * 3)
    s = np.sign(w) * np.abs(w) ** F(sharp)
    return (s * .8 + w2 * .2).astype(F)


_rng = np.random.default_rng(7)
_N = _rng.random((32, 32, 32)).astype(F) * 2 - 1


def noise(p, f):
    q = p * F(f) + F(100)
    i = np.floor(q).astype(np.int32)
    u = q - i
    u = u * u * (3 - 2 * u)
    i &= 31
    j = (i + 1) & 31
    x0, y0, z0, x1, y1, z1 = i[:, 0], i[:, 1], i[:, 2], j[:, 0], j[:, 1], j[:, 2]
    a = _N[x0, y0, z0] * (1 - u[:, 0]) + _N[x1, y0, z0] * u[:, 0]
    b = _N[x0, y1, z0] * (1 - u[:, 0]) + _N[x1, y1, z0] * u[:, 0]
    c = _N[x0, y0, z1] * (1 - u[:, 0]) + _N[x1, y0, z1] * u[:, 0]
    e = _N[x0, y1, z1] * (1 - u[:, 0]) + _N[x1, y1, z1] * u[:, 0]
    a, c = a * (1 - u[:, 1]) + b * u[:, 1], c * (1 - u[:, 1]) + e * u[:, 1]
    return a * (1 - u[:, 2]) + c * u[:, 2]


def vine(u, v):
    """Вьющийся побег в полосе: u — вдоль (период 1), v — поперёк от −1 до 1. Возвращает высоту 0..1."""
    t = 2 * np.pi * u
    stem = np.abs(v - .45 * np.sin(t)) / np.sqrt(1 + (.45 * np.pi) ** 2 * np.cos(t) ** 2 * .3)
    s = np.clip(1.3 - stem * 6, 0, 1)
    f = u * 2 - .5
    c = f - np.round(f)
    sg = np.where(np.round(f) % 2 == 0, -1, 1)
    leaf = np.sqrt((c * 2.2) ** 2 + ((v - sg * .35) * 1.7) ** 2)
    s2 = np.clip(1.4 - leaf * 3.2, 0, 1)
    return np.maximum(s, s2).astype(F)


# ---------- сетка ----------
def grid_eval(fn, lo, hi, h, pool=None):
    """Значения d на решётке с шагом h; вдали от поверхности — грубо."""
    B = 10
    n = [int(np.ceil((hi[i] - lo[i]) / h / B)) for i in range(3)]
    ax = [np.arange(n[i]) for i in range(3)]
    I = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    c = (I * B + B / 2) * h + np.array(lo)
    d = np.concatenate([fn(c[i:i + 40000].astype(F))[0] for i in range(0, len(c), 40000)])
    vol = np.empty([n[i] * B for i in range(3)], F)
    vol[:] = d.reshape(n).repeat(B, 0).repeat(B, 1).repeat(B, 2)
    act = I[np.abs(d) < B * h * .87 * 1.9 + .02]
    o = np.stack(np.meshgrid(*[np.arange(B)] * 3, indexing='ij'), -1).reshape(-1, 3)
    parts = np.array_split(act, max(1, len(act) // 60))
    jobs = [((a[:, None] * B + o[None]).reshape(-1, 3)) for a in parts]
    f = lambda idx: fn((idx * h + np.array(lo)).astype(F))[0]
    res = pool(f, jobs) if pool else [f(j) for j in jobs]
    for j, r in zip(jobs, res):
        vol[j[:, 0], j[:, 1], j[:, 2]] = r
    return vol


def grad(fn, p, e=.0015):
    g = np.zeros_like(p)
    for s in ((1, -1, -1), (-1, -1, 1), (-1, 1, -1), (1, 1, 1)):
        s = V(*s)
        g += s * fn(p + s * F(e))[0][:, None]
    return g / np.maximum(ln(g), 1e-9)[:, None]
