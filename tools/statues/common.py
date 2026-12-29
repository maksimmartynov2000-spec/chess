"""Общее для новых статуй: основа человека, поза, ткань, воксели, запекание карт, обломки, упаковка.
Оси здесь как в Blender: z вверх, фигура смотрит в +y, клетка = 1, начало — центр низа постамента.
Основа человека — данные MakeHuman (CC0), папка src/mpfb/data из mpfb2; читаются только данные, код аддона не используется."""
import gzip, json, struct, sys, time
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'models'
WORK = ROOT / '.work'
CACHE = WORK / 'cache'
TOP = .19  # верх постамента


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def cached(name, fn, force=False):
    """Долгий шаг считается один раз: результат лежит в .work/cache/<имя>.npz (словарь массивов)."""
    f = CACHE / f'{name}.npz'
    if f.exists() and not force:
        return dict(np.load(f, allow_pickle=False))
    t = time.time()
    r = fn()
    CACHE.mkdir(parents=True, exist_ok=True)
    np.savez(f, **r)
    log(name, 'посчитано за', round(time.time() - t), 'с')
    return r


# ---------- мелкая математика ----------
def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rot(axis, deg):
    """Поворот вокруг оси на угол в градусах (правило правой руки)."""
    a = unit(axis); t = np.radians(deg); c, s = np.cos(t), np.sin(t)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + s * K + (1 - c) * K @ K


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def tri_normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return n


def vert_normals(V, F):
    n = tri_normals(V, F)
    N = np.zeros_like(V)
    for i in range(3):
        np.add.at(N, F[:, i], n)
    return unit(N)


def scatter(V, T, density, seed=3):
    """Случайные точки на поверхности: density штук на единицу площади (плюс сами вершины)."""
    rng = np.random.default_rng(seed)
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    n = rng.poisson(area * density)
    i = np.repeat(np.arange(len(T)), n)
    u, v = rng.random(len(i)), rng.random(len(i))
    f = u + v > 1
    u[f], v[f] = 1 - u[f], 1 - v[f]
    return np.concatenate([a[i] + (b[i] - a[i]) * u[:, None] + (c[i] - a[i]) * v[:, None], V[np.unique(T)]])


def tris_of(F):
    """Четырёхугольники и треугольники списком → массив треугольников."""
    out = []
    for f in F:
        for i in range(1, len(f) - 1):
            out.append((f[0], f[i], f[i + 1]))
    return np.array(out, np.int32)


# ---------- основа человека ----------
class Human:
    """Сетка hm08, формы (targets), скелет и веса. Всё переводится в оси статуи: z вверх, лицо в +y."""
    AX = np.array([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], float)

    def __init__(self, data):
        self.data = Path(data)
        v, faces, group = [], {}, None
        for l in open(self.data / '3dobjs/base.obj'):
            if l.startswith('v '):
                v.append(l.split()[1:4])
            elif l.startswith('g '):
                group = l.split()[1]
            elif l.startswith('f '):
                faces.setdefault(group, []).append([int(x.split('/')[0]) - 1 for x in l.split()[1:]])
        self.v = np.array(v, float) @ self.AX.T
        self.faces = faces
        self.cubes = {g: np.unique(np.array(f)) for g, f in faces.items() if g.startswith('joint-')}
        self.rig = json.load(open(self.data / 'rigs/standard/rig.default.json'))
        w = json.load(open(self.data / 'rigs/standard/weights.default.json'))['weights']
        self.bones = list(self.rig)
        self.W = np.zeros((len(self.v), len(self.bones)), np.float32)
        for b, l in w.items():
            if l:
                a = np.array(l)
                self.W[a[:, 0].astype(int), self.bones.index(b)] = a[:, 1]
        s = self.W.sum(1, keepdims=True)
        self.W = np.where(s > 0, self.W / np.maximum(s, 1e-9), 0)

    def target(self, name, k=1.0):
        """Прибавить форму: файл targets/<имя>.target.gz, строки «номер dx dy dz»."""
        a = np.array([l.split() for l in gzip.open(self.data / 'targets' / f'{name}.target.gz', 'rt') if l.strip() and l[0] != '#'], float)
        if len(a):
            self.v[a[:, 0].astype(int)] += k * a[:, 1:4] @ self.AX.T
        return self

    def point(self, spec):
        if spec['strategy'] == 'CUBE':
            return self.v[self.cubes[spec['cube_name']]].mean(0)
        if spec['strategy'] == 'VERTEX':
            return self.v[spec['vertex_index']]
        return self.v[spec['vertex_indices']].mean(0)

    def joints(self):
        """Начало и конец каждой кости по текущей форме."""
        return {b: (self.point(r['head']), self.point(r['tail'])) for b, r in self.rig.items()}

    def frames(self, R, S=None, J=None):
        """R: кость → матрица поворота в общих осях вокруг начала кости; S: кость → растяжение. Матрицы костей после позы."""
        J = J or self.joints(); S = S or {}
        G = {}

        def g(b):
            if b not in G:
                h = J[b][0]
                M = np.eye(4)
                M[:3, :3] = np.asarray(R.get(b, np.eye(3))) * S.get(b, 1.0)
                M[:3, 3] = h - M[:3, :3] @ h
                p = self.rig[b]['parent']
                G[b] = g(p) @ M if p else M
            return G[b]
        for b in self.bones:
            g(b)
        self.G = G
        return G

    def pose(self, R, S=None):
        """Места вершин после позы (линейное смешивание по весам)."""
        G = self.frames(R, S)
        A = np.stack([G[b] for b in self.bones])                       # кости × 4 × 4
        vh = np.concatenate([self.v, np.ones((len(self.v), 1))], 1)
        out = np.einsum('vb,bij,vj->vi', self.W, A, vh)[:, :3]
        none = self.W.sum(1) == 0
        out[none] = self.v[none]
        return out

    def moved(self, b, p):
        """Куда после позы попала точка p, привязанная к кости b."""
        return self.G[b][:3, :3] @ p + self.G[b][:3, 3]

    def part(self, *groups):
        """Грани групп и номера их вершин: (F с новой нумерацией, номера в основе)."""
        f = [x for g in groups for x in self.faces[g]]
        idx = np.unique(np.array([i for x in f for i in x]))
        m = np.full(len(self.v), -1); m[idx] = np.arange(len(idx))
        return [[int(m[i]) for i in x] for x in f], idx


# ---------- Blender: сетки туда и обратно ----------
def bl_reset():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy


def bl_mesh(name, V, F, smooth_shade=True):
    import bpy
    me = bpy.data.meshes.new(name)
    if isinstance(F, np.ndarray):
        me.vertices.add(len(V)); me.vertices.foreach_set('co', np.asarray(V, np.float32).ravel())
        n = F.shape[1]
        me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
        me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, n, dtype=np.int32))
        me.update(calc_edges=True)
    else:
        me.from_pydata(np.asarray(V).tolist(), [], F)
    if smooth_shade:
        me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def bl_read(o, tri=True):
    """Сетка объекта с применёнными модификаторами: вершины и треугольники."""
    import bpy
    dg = bpy.context.evaluated_depsgraph_get()
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V)
    V = V.reshape(-1, 3).astype(np.float64)
    if tri:
        me.calc_loop_triangles()
        F = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', F)
        F = F.reshape(-1, 3)
    else:
        F = [list(p.vertices) for p in me.polygons]
    e.to_mesh_clear()
    return V, F


def bl_active(o):
    import bpy
    for x in bpy.context.scene.objects:
        x.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)


def subdivide(V, F, levels=1, attrs=()):
    """Сглаживающее деление (Catmull–Clark). attrs — массивы по вершинам (до трёх столбцов), делятся так же."""
    bpy = bl_reset()
    res = []
    for A in (V,) + tuple(attrs):
        A = np.asarray(A, float)
        if A.ndim == 1:
            A = A[:, None]
        P = np.zeros((len(V), 3)); P[:, :A.shape[1]] = A
        o = bl_mesh('s', P, F)
        m = o.modifiers.new('s', 'SUBSURF'); m.levels = levels; m.subdivision_type = 'CATMULL_CLARK'
        m.boundary_smooth = 'PRESERVE_CORNERS'
        v, f = bl_read(o, tri=False)
        res.append(v[:, :A.shape[1]])
        bpy.data.objects.remove(o)
    return (res[0], f) + tuple(r if r.shape[1] > 1 else r[:, 0] for r in res[1:])


# ---------- быстрый показ: Cycles на процессоре ----------
def render(parts, path, views=((0, 8),), size=(700, 1400), center=(0, 0, .82), span=1.75, samples=24, flat=False, color=(.42, .46, .52), black=False):
    """parts: список (V, F[, цвет]). views: (поворот вокруг z в градусах, наклон камеры). Картинки кладутся рядом в одну."""
    bpy = bl_reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3
    sc.render.threads_mode = 'FIXED'; sc.render.threads = 3

    def mat(c, rough=.6):
        m = bpy.data.materials.new('m'); m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        if black:
            m.node_tree.nodes.remove(b)
            e = m.node_tree.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (0, 0, 0, 1)
            m.node_tree.links.new(e.outputs[0], m.node_tree.nodes['Material Output'].inputs[0])
        else:
            b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough
        return m
    root = bpy.data.objects.new('root', None); sc.collection.objects.link(root)
    for p in parts:
        V, F = p[0], p[1]
        o = bl_mesh('p', V, np.asarray(F), not flat)
        o.data.materials.append(mat(p[2] if len(p) > 2 else color))
        o.parent = root
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1) if black else (.05, .06, .08, 1)
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = span
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    import mathutils

    def light(loc, col, e, sz):
        l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.color = col; l.size = sz
        o = bpy.data.objects.new('l', l); sc.collection.objects.link(o); o.location = loc
        o.rotation_euler = (mathutils.Vector(center) - o.location).to_track_quat('-Z', 'Y').to_euler()
        o.parent = co
        o.matrix_parent_inverse = mathutils.Matrix()
        return o
    k = 1
    # свет привязан к камере: сверху слева основной, справа тёплый, сзади контровой
    L = [((-2.2, 1.5, 4.5), (.85, .92, 1), 420 * k, 1.6), ((2.6, .4, 3.5), (1, .7, .45), 160 * k, 2.5), ((.5, 2.5, -3.5), (.7, .8, 1), 250 * k, 2)]
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    from PIL import Image
    ims = []
    for i, (az, el) in enumerate(views):
        root.rotation_euler = (0, 0, np.radians(180 - az))
        e = np.radians(el)
        co.location = (center[0], center[1] - 6 * np.cos(e), center[2] + 6 * np.sin(e)); co.rotation_euler = (np.pi / 2 - e, 0, 0)
        if not black and i == 0:
            for loc, col, en, sz in L:
                l = bpy.data.lights.new('l', 'AREA'); l.energy = en; l.color = col; l.size = sz
                o = bpy.data.objects.new('l', l); sc.collection.objects.link(o)
                o.location = (center[0] + loc[0], center[1] - loc[2], center[2] + loc[1])
                o.rotation_euler = (mathutils.Vector(center) - o.location).to_track_quat('-Z', 'Y').to_euler()
        f = str(path) + f'.{i}.png'
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True)
        ims.append(Image.open(f).convert('RGB'))
    W = sum(i.width for i in ims)
    out = Image.new('RGB', (W, ims[0].height)); x = 0
    for i in ims:
        out.paste(i, (x, 0)); x += i.width
    out.save(path)
    for i in range(len(views)):
        Path(str(path) + f'.{i}.png').unlink()


# ---------- воксели: где камень, расстояние до поверхности ----------
class Grid:
    """Ровная решётка над статуей. Центры ячеек: lo + (i + ½)·h."""

    def __init__(self, lo=(-.5, -.5, -.012), hi=(.5, .5, 1.80), h=.003):
        self.lo, self.h = np.array(lo, float), float(h)
        self.n = np.ceil((np.array(hi) - self.lo) / h).astype(int)

    def solid(self, V, T):
        """Камень там, куда луч снизу вошёл в сетку больше раз, чем вышел. Части могут пересекаться, каждая должна быть замкнута и вывернута наружу."""
        h, n = self.h, self.n
        P = (np.asarray(V, float) - self.lo) / h - .5 + np.array([1.37e-5, 2.91e-5, 0])     # сдвиг, чтобы лучи не попадали точно в рёбра
        A, B, C = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
        area = (B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (B[:, 1] - A[:, 1]) * (C[:, 0] - A[:, 0])
        ok = np.abs(area) > 1e-12
        A, B, C, area = A[ok], B[ok], C[ok], area[ok]
        lo = np.maximum(np.ceil(np.minimum(np.minimum(A, B), C)[:, :2]), 0).astype(int)
        hi = np.minimum(np.floor(np.maximum(np.maximum(A, B), C)[:, :2]), n[:2] - 1).astype(int)
        cnt = hi - lo + 1
        acc = np.zeros(n + [0, 0, 1], np.int16)

        def hit(sel, X, Y):
            a, b, c, ar = A[sel], B[sel], C[sel], area[sel]
            w0 = ((b[:, 0] - X) * (c[:, 1] - Y) - (b[:, 1] - Y) * (c[:, 0] - X)) / ar
            w1 = ((c[:, 0] - X) * (a[:, 1] - Y) - (c[:, 1] - Y) * (a[:, 0] - X)) / ar
            w2 = 1 - w0 - w1
            m = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            z = w0 * a[:, 2] + w1 * b[:, 2] + w2 * c[:, 2]
            k = np.clip(np.ceil(z[m]).astype(int), 0, n[2])
            np.add.at(acc, (X[m], Y[m], k), np.where(ar[m] > 0, -1, 1).astype(np.int16))   # нормаль вверх — луч выходит
        small = (cnt.max(1) <= 6) & (cnt.min(1) > 0)
        idx = np.nonzero(small)[0]
        for di in range(6):
            for dj in range(6):
                s = idx[(cnt[idx, 0] > di) & (cnt[idx, 1] > dj)]
                if len(s):
                    hit(s, lo[s, 0] + di, lo[s, 1] + dj)
        for t in np.nonzero(~small & (cnt.min(1) > 0))[0]:
            X, Y = np.meshgrid(np.arange(lo[t, 0], hi[t, 0] + 1), np.arange(lo[t, 1], hi[t, 1] + 1), indexing='ij')
            hit(np.full(X.size, t), X.ravel(), Y.ravel())
        return np.cumsum(acc, 2, dtype=np.int16)[:, :, :-1] > 0

    def sdf(self, occ, V=None, T=None, blur=.6):
        """Расстояние со знаком (внутри минус), в единицах статуи. Если дана сетка — возле поверхности расстояние точное, без ступенек."""
        from scipy.ndimage import distance_transform_edt, gaussian_filter
        d = distance_transform_edt(~occ).astype(np.float32) - distance_transform_edt(occ).astype(np.float32)
        d = (d - np.sign(d) * .5) * self.h
        if V is not None:
            from scipy.spatial import cKDTree
            P = scatter(V, T, 12 / self.h ** 2)
            P = P[np.abs(self.at(d, P)) < 1.3 * self.h]          # только наружная поверхность: стенки внутри камня не считаются
            idx = np.nonzero(np.abs(d) < 3.2 * self.h)
            c = (np.stack(idx, 1) + .5) * self.h + self.lo
            r = cKDTree(P).query(c, workers=3)[0].astype(np.float32)
            d[idx] = np.where(r < 4 * self.h, np.sign(d[idx]) * r, d[idx])
        return gaussian_filter(d, blur) if blur else d

    def filled(self, occ, close=0):
        """Сплошной камень: всё, куда снаружи не добраться, заливается. close — щели уже 2·close (в единицах статуи) тоже считаются закрытыми."""
        from scipy.ndimage import label, distance_transform_edt
        air = ~occ
        if close:
            air = distance_transform_edt(air) * self.h > close                 # воздух, отступивший от камня
        lab, _ = label(air)
        out = lab == lab[0, 0, -1]
        if close:
            out = distance_transform_edt(~out) * self.h <= close               # вернуть отступ
            out &= ~occ
        return ~out

    def at(self, field, p, order=1):
        from scipy.ndimage import map_coordinates
        q = ((np.asarray(p, float) - self.lo) / self.h - .5).T
        return map_coordinates(field, q, order=order, mode='nearest')

    def grad(self, field, p, e=None):
        e = e or self.h
        g = np.stack([self.at(field, p + np.eye(3)[i] * e) - self.at(field, p - np.eye(3)[i] * e) for i in range(3)], -1)
        return unit(g)

    def push_out(self, field, p, margin, rounds=6):
        """Вытолкнуть точки из камня: после этого до поверхности не меньше margin."""
        p = np.array(p, float)
        for _ in range(rounds):
            d = self.at(field, p)
            m = d < margin
            if not m.any():
                break
            p[m] += self.grad(field, p[m]) * (margin - d[m])[:, None] * .9
        return p

    def chip(self, occ, center, radius, seed=0):
        """Выщербина: вынуть из камня неровный кусок вокруг точки center."""
        lo = np.maximum(((np.asarray(center) - radius * 1.5 - self.lo) / self.h).astype(int), 0)
        hi = np.minimum(((np.asarray(center) + radius * 1.5 - self.lo) / self.h).astype(int) + 1, self.n)
        I = np.stack(np.meshgrid(*[np.arange(a, b) for a, b in zip(lo, hi)], indexing='ij'), -1).reshape(-1, 3)
        p = self.lo + (I + .5) * self.h
        d = np.linalg.norm((p - center) * [1, 1, 1.25], axis=1) - radius * (.55 + .9 * fbm(p, 1 / radius * 1.3, 3, seed))
        I = I[d < 0]
        occ[I[:, 0], I[:, 1], I[:, 2]] = False
        return occ

    def mesh(self, field, level=0.0):
        """Поверхность уровня (марширующие кубы)."""
        from skimage.measure import marching_cubes
        v, f, _, _ = marching_cubes(field, level)
        return (v + .5) * self.h + self.lo, f.astype(np.int32)                 # обход — наружу, когда внутри минус


# ---------- ткань ----------
def tube(rings):
    """Кольца точек (кольца × точек в кольце × 3) → вершины и четырёхугольники замкнутой по кругу трубы."""
    m, n = rings.shape[:2]
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing='ij')
    a = i * n + j; b = i * n + (j + 1) % n
    F = np.stack([a, b, b + n, a + n], -1).reshape(-1, 4)
    return rings.reshape(-1, 3), F.astype(np.int32)


def outward(V, F):
    """Развернуть грани наружу (по знаку объёма; для трубы и другой почти замкнутой фигуры тоже годится)."""
    T = tris_of(F) if not isinstance(F, np.ndarray) or F.shape[1] != 3 else F
    vol = np.einsum('ij,ij->', V[T[:, 0]], np.cross(V[T[:, 1]], V[T[:, 2]]))
    return F if vol > 0 else F[:, ::-1].copy()


def bezier_corner(A, B, C, r, n=9):
    """Ломаная A–B–C со скруглённым углом: точки и накопленная длина."""
    a, c = B + unit(A - B) * r, B + unit(C - B) * r
    t = np.linspace(0, 1, n)[:, None]
    arc = (1 - t) ** 2 * a + 2 * t * (1 - t) * B + t ** 2 * c
    P = np.concatenate([[A], arc, [C]])
    return P, np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])


def along(P, S, s):
    """Точка и касательная на ломаной (P — точки, S — длины) в местах s (можно за концами — продолжается прямо)."""
    i = np.clip(np.searchsorted(S, s) - 1, 0, len(S) - 2)
    t = unit(P[i + 1] - P[i])
    # касательная меняется плавно: между серединами отрезков
    mid = (S[:-1] + S[1:]) / 2
    T = unit(P[1:] - P[:-1])
    tan = unit(np.stack([np.interp(s, mid, T[:, k]) for k in range(3)], -1))
    return P[i] + t * (s - S[i])[:, None], tan


def sweep(path, nrm, section):
    """Протянуть сечение вдоль пути. path — точки, nrm — «верх» в каждой точке, section(i) → точки сечения (вбок, вверх) замкнутым контуром.
    Возвращает V, треугольники (замкнуто, с торцами), развёртку (вбок, вдоль)."""
    path = np.asarray(path, float)
    t = unit(np.gradient(path, axis=0))
    b = unit(np.cross(t, nrm)); n = np.cross(b, t)
    S = np.cumsum(np.concatenate([[0], np.linalg.norm(np.diff(path, axis=0), axis=1)]))
    rings, uv = [], []
    for i in range(len(path)):
        q = np.asarray(section(i), float)
        rings.append(path[i] + b[i] * q[:, :1] + n[i] * q[:, 1:2])
        uv.append(np.stack([q[:, 0], np.full(len(q), S[i])], 1))
    rings = np.array(rings); m, k = rings.shape[:2]
    V, F = tube(rings)
    T = tris_of(F)
    caps = [[0, j + 1, j] for j in range(1, k - 1)] + [[(m - 1) * k, (m - 1) * k + j, (m - 1) * k + j + 1] for j in range(1, k - 1)]
    T = np.concatenate([T, np.array(caps, np.int32)])
    return V, outward(V, T), np.concatenate(uv)


def sheet(grid):
    """Полотно (строк × столбцов × 3) → вершины и четырёхугольники."""
    m, n = grid.shape[:2]
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n - 1), indexing='ij')
    a = i * n + j
    F = np.stack([a, a + 1, a + n + 1, a + n], -1).reshape(-1, 4)
    return grid.reshape(-1, 3), F.astype(np.int32)


def cloth_sim(V, F, pin, colliders, frames=60, rest=None, self_col=True, keep=(), **kw):
    """Симуляция ткани Blender. V, F — полотно (четырёхугольники), pin — вес закрепления по вершинам,
    colliders — список (V, F) неподвижных тел, rest — форма покоя (длины нитей берутся из неё).
    kw: mass, tension, shear, bending, damping, dist (зазор до тела), quality, gravity, friction. Возвращает места вершин в конце (и в кадрах keep)."""
    bpy = bl_reset()
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, frames
    sc.gravity = (0, 0, -9.81 * kw.get('gravity', 1))
    for cv, cf in colliders:
        c = bl_mesh('col', cv, np.asarray(cf))
        c.modifiers.new('c', 'COLLISION')
        c.collision.thickness_outer = kw.get('thick', .004); c.collision.thickness_inner = .01
        c.collision.cloth_friction = kw.get('friction', 15); c.collision.damping = .5
    o = bl_mesh('cloth', V, F)
    g = o.vertex_groups.new(name='pin')
    for i in np.nonzero(pin > 0)[0]:
        g.add([int(i)], float(pin[i]), 'REPLACE')
    if rest is not None:
        o.shape_key_add(name='Basis')
        k = o.shape_key_add(name='rest')
        k.data.foreach_set('co', np.asarray(rest, np.float32).ravel())
    m = o.modifiers.new('cloth', 'CLOTH')
    s = m.settings
    s.quality = kw.get('quality', 8)
    s.mass = kw.get('mass', .3)
    s.tension_stiffness = s.compression_stiffness = kw.get('tension', 20)
    s.shear_stiffness = kw.get('shear', 6)
    s.bending_stiffness = kw.get('bending', 1.0)
    s.tension_damping = s.compression_damping = s.shear_damping = kw.get('damping', 12)
    s.bending_damping = .5
    s.air_damping = kw.get('air', 2.5)
    s.vertex_group_mass = 'pin'; s.pin_stiffness = 1
    if rest is not None:
        s.rest_shape_key = o.data.shape_keys.key_blocks['rest']
    c = m.collision_settings
    c.use_collision = True; c.collision_quality = kw.get('cq', 4); c.distance_min = kw.get('dist', .005)
    c.use_self_collision = self_col; c.self_distance_min = kw.get('self_dist', .004); c.self_friction = 8
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    out = {}
    t = time.time(); last = np.asarray(V, float)
    for f in range(1, frames + 1):
        sc.frame_set(f)
        if f in keep or f == frames or f % 5 == 0:
            now = bl_read(o)[0]
            if f in keep or f == frames:
                out[f] = now
            if f % 5 == 0:
                mv = np.linalg.norm(now - last, axis=1)                # насколько ткань ещё движется
                log('  кадр', f, round(time.time() - t), 'с, сдвиг за 5 кадров: средний', round(float(mv.mean()), 4), 'наибольший', round(float(mv.max()), 4))
                last = now
    out[frames] = despike(out[frames], F, np.asarray(V, float) if rest is None else np.asarray(rest, float), pin)
    return out if keep else out[frames]


def despike(V, F, rest, pin=None, limit=1.7, rounds=12):
    """Убрать выбросы симуляции: вершина, у которой нить растянулась больше чем в limit раз, встаёт в середину соседей."""
    V = np.array(V, float); F = np.asarray(F)
    E = np.unique(np.sort(np.concatenate([F[:, [i, (i + 1) % F.shape[1]]] for i in range(F.shape[1])]), 1), axis=0)
    L0 = np.linalg.norm(rest[E[:, 0]] - rest[E[:, 1]], axis=1)
    free = np.ones(len(V), bool) if pin is None else np.asarray(pin) < .99
    total = 0
    for _ in range(rounds):
        bad = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1) > limit * L0
        m = np.zeros(len(V), bool); m[E[bad].ravel()] = True; m &= free
        if not m.any():
            break
        total = max(total, int(m.sum()))
        A = np.zeros_like(V); n = np.zeros(len(V))
        np.add.at(A, E[:, 0], V[E[:, 1]]); np.add.at(A, E[:, 1], V[E[:, 0]]); np.add.at(n, E[:, 0], 1); np.add.at(n, E[:, 1], 1)
        V[m] = (A[m] / n[m, None])
    if total:
        log('  выбросов убрано', total)
    return V


def thicken(V, F, t, attrs=(), levels=1):
    """Заморозить ткань: сгладить делением и дать толщину t внутрь (против нормали), края закрыть.
    Возвращает V, треугольники, признаки по вершинам и отметку внутренней стороны."""
    r = subdivide(V, F, levels, attrs) if levels else (np.asarray(V, float), F) + tuple(attrs)
    V = r[0]; T = tris_of(r[1])
    N = vert_normals(V, T)
    for _ in range(2):                                             # нормали чуть сгладить: в острых складках изнанка не выворачивается
        A = np.zeros_like(N)
        for i, j in ((0, 1), (1, 2), (2, 0)):
            np.add.at(A, T[:, i], N[T[:, j]]); np.add.at(A, T[:, j], N[T[:, i]])
        N = unit(N + .5 * unit(A))
    n = len(V)
    V2 = np.concatenate([V, V - N * t])
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    key = np.sort(E, 1); key = key[:, 0].astype(np.int64) * n + key[:, 1]
    u, cnt = np.unique(key, return_counts=True)
    rim = E[np.isin(key, u[cnt == 1])]                             # краевые рёбра в порядке обхода своей грани
    a, b = rim[:, 0], rim[:, 1]
    T2 = np.concatenate([T, T[:, ::-1] + n, np.stack([b, a, a + n], 1), np.stack([b, a + n, b + n], 1)])
    inner = np.arange(2 * n) >= n
    return (V2, T2.astype(np.int32)) + tuple(np.concatenate([x, x]) for x in r[2:]) + (inner,)


# ---------- твёрдые детали формулой ----------
def sdf_mesh(fn, lo, hi, h, chunk=400000):
    """Поверхность fn(p) = 0 (внутри минус) на решётке с шагом h: вершины и треугольники."""
    from skimage.measure import marching_cubes
    lo, hi = np.array(lo, float), np.array(hi, float)
    n = np.ceil((hi - lo) / h).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * h for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    d = np.concatenate([fn(P[i:i + chunk]) for i in range(0, len(P), chunk)]).reshape(n)
    v, f, _, _ = marching_cubes(d.astype(np.float32), 0)
    return v * h + lo, f.astype(np.int32)


def lathe(profile, seg=128):
    """Тело вращения по ломаной (r, z) снизу вверх; концы на оси. Грани острые."""
    pr = np.asarray(profile, float)
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    V = np.stack([pr[:, None, 0] * np.cos(a)[None], pr[:, None, 0] * np.sin(a)[None], np.broadcast_to(pr[:, None, 1], (len(pr), seg))], -1)
    V, F = tube(V)
    return V, outward(V, tris_of(F))


def pedestal(R=.37, top=TOP):
    """Круглый ступенчатый постамент: плита, выкружка, вал, верхняя плита."""
    k = top / .19
    pr = [(0, 0), (R, 0), (R, .050), (R - .012, .058), (R - .034, .064), (R - .046, .078), (R - .046, .090), (R - .030, .096),
          (R - .020, .108), (R - .020, .122), (R - .030, .134), (R - .046, .140), (R - .046, .150), (R - .034, .154), (R - .034, .182), (R - .040, .19), (0, .19)]
    return lathe([(r, z * k) for r, z in pr])


# ---------- волосы ----------
def hair_masses(grid, field, center, masses, off=.004, step=.005, seed=31):
    """Волосы крупными массами, как в камне. Каждая начинается на проборе (дуга над center спереди назад) и стекает по полю field.
    masses — словари: az — место на проборе в градусах (0 — лоб, 180 — затылок), side ±1, length, width (полуширина), thick,
    back — тяга назад, spread — тяга в сторону от пробора, to — точка, куда приходит конец (или None), low — высота, ниже которой масса не идёт, wave — размах волны.
    Возвращает V, T и развёртку: поперёк пряди (плюс 0,37 на номер пряди) и вдоль."""
    rng = np.random.default_rng(seed)
    Vs, Ts, UV = [], [], []
    for lock, m in enumerate(masses):
        az, sx = np.radians(m['az']), m['side']
        p = center + np.array([sx * .008, .12 * np.cos(az), .12 * np.sin(az)])
        while grid.at(field, p[None])[0] > off and np.linalg.norm(p - center) > .02:      # опуститься на голову
            p = p - unit(p - center) * .002
        lam, ph0, amp = m.get('lam', .11), rng.uniform(0, 6.28), m.get('wave', .004)
        to = m.get('to')
        path, nrm = [p.copy()], []
        for k in range(int(m['length'] / step)):
            s_ = k * step
            dd = grid.at(field, p[None])[0]; nn = grid.grad(field, p[None], .005)[0]
            near = dd < off + .008
            v = np.array([sx * m.get('spread', 2.2) * np.exp(-s_ / .045), -m.get('back', .5) * smooth(s_, .03, .1) * near, -1.0])      # назад тянет, только пока лежит на голове или плечах
            if to is not None:
                k_ = smooth(s_, .10, .22)
                v = unit(v) * (1 - k_) + unit(np.asarray(to) - p) * k_
            if dd < off + .004:
                v = v - nn * min(v @ nn, 0)                                                  # вдоль поверхности
            v = unit(v) - nn * np.clip((dd - off - .014) / .02, 0, 1)                        # далеко отошла — вернуть: свободно висит, но не улетает
            b_ = unit(np.cross(v, nn))
            v = unit(v) + b_ * (amp / lam * 6.28 * np.cos(6.28 * s_ / lam + ph0)) * smooth(s_, .04, .12)
            p = p + unit(v) * step
            dd = grid.at(field, p[None])[0]
            if dd < off:
                p = p + grid.grad(field, p[None], .005)[0] * (off - dd)
            path.append(p.copy()); nrm.append(nn)
            if (to is not None and np.linalg.norm(p - to) < step * 1.5) or p[2] < m.get('low', -1):
                break
        nrm.append(nrm[-1])
        path, nrm = np.array(path), np.array(nrm)
        for _ in range(4):
            path[1:-1] = .25 * path[:-2] + .5 * path[1:-1] + .25 * path[2:]
            nrm[1:-1] = unit(.25 * nrm[:-2] + .5 * nrm[1:-1] + .25 * nrm[2:])
        n = len(path); S = np.arange(n) / (n - 1)
        tap = np.minimum(smooth(S, 0, .05) * .5 + .5, 1 - smooth(S, .8, 1.0) * .7)
        al = np.linspace(0, np.pi, 11)

        def sec(j, m=m, tap=tap, al=al):
            w, h = m['width'] * tap[j], m['thick'] * (tap[j] * .5 + .5)
            return np.concatenate([np.stack([w * np.cos(al), h * np.sin(al) ** .7 - .004], 1), [[0, -.009]]])
        V, T, uv = sweep(path, nrm, sec)
        Ts.append(T + sum(len(x) for x in Vs)); Vs.append(V); UV.append(uv + [lock * .37, 0])
    return np.concatenate(Vs), np.concatenate(Ts), np.concatenate(UV)


def hair_flow(P, yb, r=.065, sway=.010):
    """Координата поперёк прядей (в единицах статуи): от пробора волосы идут в стороны и вниз, от точки yb на темени — веером назад.
    Борозды и волны — линии, где она постоянна."""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    u = np.where(y > yb, y - yb, -np.arctan2(yb - y, np.abs(x) + 1e-9) * r)
    return u + sway * np.sin(z * 16 + 1.1 * np.tanh(x / .02))


def hair_shell(parts, top, eye, ear, neck, yc=.018, open_w=.052, peak=.035, skull=.009, mass=.028, over_ear=0, tip=.045,
               band=None, lam=.052, wave=(.003, .0055), h=.0015):
    """Волосы одной цельной оболочкой, как в камне: лежат на голове, от ушей вниз становятся толще и закрывают шею сзади и с боков,
    ниже основания шеи сходят на нет (там их закрывает накидка). Лицо, шея и грудь спереди открыты; по краям лица — две широкие пряди до ключиц.
    parts — замкнутые сетки (V, T), на которые ложатся волосы: тело и одежда. top — макушка, eye — высота глаз, ear — точка уха,
    neck — высота основания шеи, yc — середина головы. open_w — полуширина открытого лица на уровне глаз, peak — на сколько ниже макушки
    вершина пробора надо лбом, skull и mass — толщина на черепе и у шеи, tip — на сколько ниже основания шеи кончаются передние пряди,
    band = (низ, верх, толщина) — под обручем короны оболочка не толще заданного. lam — шаг мягких волн, wave — их размах на черепе и у шеи.
    Мелких борозд здесь нет: их даёт карта нормалей по hair_flow. Возвращает V, T."""
    from scipy.ndimage import distance_transform_edt as edt, gaussian_filter
    ex, ey, ez = abs(float(ear[0])), float(ear[1]), float(ear[2])
    g = Grid(lo=(-ex - .10, yc - .17, neck - .16), hi=(ex + .10, yc + .15, top + .03), h=h)
    V = np.concatenate([p[0] for p in parts]); n = np.cumsum([0] + [len(p[0]) for p in parts])
    T = np.concatenate([p[1] + n[i] for i, p in enumerate(parts)])
    occ = g.filled(g.solid(V, T))
    X, Y, Z = [(g.lo[i] + (np.arange(g.n[i]) + .5) * h).astype(np.float32).reshape([-1 if j == i else 1 for j in range(3)]) for i in range(3)]
    r = .007 / h                                                    # уши убрать: голова без тонких выступов
    opened = edt(~(edt(occ) > r)) <= r
    occ = np.where(Z > ez - .075, opened & occ, occ)
    d = g.sdf(occ, blur=1.6)
    ax = np.abs(X)
    sn = smooth(ez + .03 - Z, 0, .10)                               # 0 на черепе, 1 у шеи: от висков вниз оболочка толще и висит ровно, без «наушников»
    th = skull + (mass - skull) * sn
    th = th + over_ear * np.exp(-((ax - ex + .012) ** 2 + (Y - ey) ** 2 + (Z - ez) ** 2) / .03 ** 2) * (1 - sn)
    th = th * (1 - smooth(neck + .017 - Z, 0, .10))                 # под накидкой сходит на нет
    front = smooth(Y - (ey + .02), -.004, .004)
    th = th * (1 - front * (1 - smooth(Z - (neck - tip), 0, .05)))  # передние пряди сходят на нет у ключиц
    amp = np.minimum(wave[0] + (wave[1] - wave[0]) * sn, th * .35) * smooth(Z, neck - .005, neck + .04)      # волны не выше самой оболочки; под накидкой их нет — она ляжет ровно
    if band:
        inb = smooth(Z, band[0] - .008, band[0]) * (1 - smooth(Z, band[1], band[1] + .008))
        th = th - inb * np.maximum(th - band[2], 0); amp = amp * (1 - .7 * inb)
    yb = yc - .03
    P = np.stack(np.broadcast_arrays(X, Y, Z), -1)
    u = hair_flow(P, yb)
    del P
    f = d - th - amp * np.cos(2 * np.pi * (u + np.pi / 2 * .065) / lam)
    zb, zp = eye - .005, top - peak
    tt = (Z - zb) / (zp - zb)
    W = np.where(tt > 0, open_w * (1 - np.clip(tt, 0, 1) ** 1.6) - 2.0 * np.maximum(Z - zp, 0),
                 np.interp(Z, [neck - .08, neck - .03, neck + .03, eye], [open_w + .004, open_w - .004, open_w - .006, open_w]))
    m = np.maximum(ax - W, (ey + .02) - Y)                          # лицо, шея и грудь спереди открыты
    m = np.minimum(m, np.interp(Z, [neck - .05, neck, neck + .035, neck + .07], [ex - .004, ex - .012, ex, ex + .03]) - ax)       # на плечи не расползаются
    f = np.maximum(f, -m)
    f = np.maximum(f, -(d + .005))                                  # в толщу головы не уходят
    f = np.maximum(f, .002 - th)                                    # где оболочка сошла на нет, её нет вовсе
    f = f + .003 * np.exp(-(X / .006) ** 2) * smooth(Z, zp - .015, zp) * smooth(Y, yb, yb + .02)      # пробор
    return g.mesh(gaussian_filter(f.astype(np.float32), 1.3))


# ---------- шум для камня ----------
def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff) / float(0x1000000)


def vnoise(p, f, seed=0):
    """Плавный шум 0…1 в точках p с частотой f (ячеек на единицу длины)."""
    q = np.asarray(p, np.float64) * f
    i = np.floor(q).astype(np.int64); t = q - i; t = t * t * (3 - 2 * t)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2])
                out = out + w * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm(p, f, octaves=4, seed=0, gain=.5):
    a, s, out = 1.0, 0.0, 0
    for o in range(octaves):
        out = out + a * vnoise(p, f * 2 ** o, seed + o * 17); s += a; a *= gain
    return out / s


def worley(p, f, seed=0):
    """Расстояния до ближайшего и второго зерна (в долях ячейки): по разности видны границы ячеек — трещины."""
    from scipy.spatial import cKDTree
    rng = np.random.default_rng(seed)
    lo, hi = p.min(0) - 1 / f, p.max(0) + 1 / f
    n = max(8, int(np.prod((hi - lo) * f)))
    d, _ = cKDTree(rng.random((n, 3)) * (hi - lo) + lo).query(p, k=2, workers=3)
    return d[:, 0] * f, d[:, 1] * f


def stone_relief(P, seed=0):
    """Мелкий рельеф камня по точкам, по слоям: бугры, следы резца, поры, трещины. Высота в единицах статуи, минус — вглубь."""
    rng = np.random.default_rng(seed)
    lump = (fbm(P, 12, 3, seed) - .5) * .0016
    chis = 0
    mix = smooth(vnoise(P, 4, seed + 9), .35, .65)
    for k, w in ((0, mix), (1, 1 - mix)):                           # два направления резца, сменяют друг друга пятнами
        A = unit(rng.normal(size=3) + [0, 0, 1.2]); B = unit(np.cross(A, rng.normal(size=3))); C = np.cross(A, B)
        q = np.stack([P @ A * 24, P @ B * 150, P @ C * 150], 1)
        chis = chis + w * (vnoise(q, 1, seed + 1 + k) - .5) * .0010
    f1, _ = worley(P, 95, seed + 2)
    pore = -smooth(.30 - f1, 0, .2) * smooth(vnoise(P, 9, seed + 3), .45, .7) * .0016
    w = P + (np.stack([fbm(P, 9, 2, seed + 4), fbm(P, 9, 2, seed + 5), fbm(P, 9, 2, seed + 6)], 1) - .5) * .05
    f1, f2 = worley(w, 5.5, seed + 7)
    crack = -smooth(.035 - (f2 - f1), 0, .035) * smooth(fbm(P, 2.5, 2, seed + 8), .52, .62) * .0026
    return lump, chis, pore, crack


# ---------- узоры для резьбы: высота 0…1 ----------
def bump(x, w):
    """Валик с круглым верхом: 1 на оси, 0 дальше w."""
    return np.sqrt(np.clip(1 - (np.asarray(x) / w) ** 2, 0, 1))


def braid(s, t, period, amp, w):
    """Плетёнка из двух прядей вдоль s (t — поперёк): в перекрестьях пряди по очереди уходят вниз."""
    a = amp * np.sin(2 * np.pi * s / period); c = np.cos(2 * np.pi * s / period)
    return np.maximum(bump(t - a, w) * (.72 + .28 * c), bump(t + a, w) * (.72 - .28 * c))


def lozenges(s, t, period, w):
    """Сетка ромбов с точкой в середине каждого."""
    a, b = (s + t) / period, (s - t) / period
    line = np.maximum(bump((a - np.round(a)) * period * .7071, w), bump((b - np.round(b)) * period * .7071, w))
    ca, cb = np.floor(a) + .5, np.floor(b) + .5
    dot = bump(np.hypot(s - (ca + cb) / 2 * period, t - (ca - cb) / 2 * period), period * .17)
    return np.maximum(line, dot * .9)


def roundels(s, t, period, r):
    """Ряд колец с выпуклой серединой, между ними малые точки."""
    k = np.round(s / period); rho = np.hypot(s - k * period, t)
    k2 = np.floor(s / period) + .5
    return np.maximum(np.maximum(bump(rho - r, r * .26), bump(rho, r * .46) * .9), bump(np.hypot(s - k2 * period, t), r * .3) * .8)


def scroll(s, t, period, amp, w):
    """Вьющийся стебель с завитком под каждой дугой."""
    stem = bump(t - amp * np.sin(2 * np.pi * s / period), w)
    k = np.floor(s / (period / 2)); sc = (k + .5) * period / 2; sg = np.where(k % 2 == 0, 1, -1)
    rho = np.hypot(s - sc, t - sg * amp * .12)
    return np.maximum(stem, np.maximum(bump(rho - amp * .46, w * .85) * .85, bump(rho, w * 1.25)))


def blur_map(A, mask, sigma):
    """Размыть карту, не затягивая пустоту."""
    from scipy.ndimage import gaussian_filter
    w = gaussian_filter(mask.astype(np.float32), sigma); a = gaussian_filter(np.where(mask, A, 0).astype(np.float32), sigma)
    return np.where(mask, a / np.maximum(w, 1e-6), 0)


def ambient(grid, field, P, N, seed=1, radii=((.014, .3), (.04, .35), (.11, .35))):
    """Тень в складках: насколько свободно над точкой, по полю расстояний сплошного камня. 1 — открыто."""
    from scipy.ndimage import gaussian_filter
    dirs = unit(np.random.default_rng(seed).normal(size=(16, 3)))
    field = gaussian_filter(field, 1.5)                             # вдали от поверхности поле ступенчатое (по ячейкам) — без сглаживания тень ложится сеткой
    ao = 0
    for r, w in radii:
        s = 0
        for k in dirs:
            v = unit(N + k * .85)
            s = s + np.clip(grid.at(field, P + v * r) / (r * np.maximum((v * N).sum(1), .15)), 0, 1)
        ao = ao + w * s / len(dirs)
    return ao


def curvature(grid, field, P, e=.008):
    """Выпуклость по полю расстояний: плюс — ребро, минус — ложбина."""
    c = grid.at(field, P)
    return (sum(grid.at(field, P + e * np.eye(3)[i] * s) for i in range(3) for s in (1, -1)) - 6 * c) / e


# ---------- лёгкая модель: упростить и развернуть ----------
def charts_of(V, T, rounds=8, small=24, band=.45):
    """Разбить сетку на лоскуты для развёртки: по сглаженным нормалям к 14 направлениям и по поясам высотой band, мелкие лоскуты приклеиваются к соседям.
    Возвращает номер лоскута для каждого треугольника."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    m = len(T)
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1)
    key = E[:, 0].astype(np.int64) * len(V) + E[:, 1]
    o = np.argsort(key, kind='stable'); ks = key[o]; f = (o % m)
    same = ks[1:] == ks[:-1]
    A, B = f[:-1][same], f[1:][same]                                # пары соседних треугольников
    cr = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    N = cr.copy()
    for _ in range(rounds):
        S = np.zeros_like(N); np.add.at(S, A, N[B]); np.add.at(S, B, N[A])
        N = unit(N) * np.linalg.norm(cr, axis=1)[:, None] + .8 * S / 3
    N = unit(N); nf = unit(cr)
    D = np.concatenate([np.eye(3), -np.eye(3), unit(np.array([[i, j, k] for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)], float))])
    lab = (N @ D.T).argmax(1)
    bad = (nf * D[lab]).sum(1) < .12                                # отвернувшийся от стороны лоскута — к своей
    lab[bad] = (nf[bad] @ D.T).argmax(1)
    lab = lab + 14 * np.floor(V[T].mean(1)[:, 2] / band).astype(int)
    nl = lab.max() + 1
    for _ in range(6):
        ok = lab[A] == lab[B]
        nc, comp = connected_components(coo_matrix((np.ones(ok.sum()), (A[ok], B[ok])), shape=(m, m)), directed=False)
        size = np.bincount(comp, minlength=nc)
        tiny = size[comp] < small
        if not tiny.any():
            break
        # мелкий лоскут берёт сторону соседа, с которым у него самая длинная граница
        x = (comp[A] != comp[B])
        pa, pb = np.concatenate([A[x], B[x]]), np.concatenate([B[x], A[x]])
        sel = tiny[pa] & (size[comp[pb]] > size[comp[pa]])
        pa, pb = pa[sel], pb[sel]
        if not len(pa):
            break
        votes = coo_matrix((np.ones(len(pa)), (comp[pa], lab[pb])), shape=(nc, nl)).tocsr()
        has = np.asarray(votes.sum(1)).ravel() > 0
        new = np.asarray(votes.argmax(1)).ravel()
        ch = has[comp] & tiny
        lab[ch] = new[comp[ch]]
    ok = lab[A] == lab[B]
    return connected_components(coo_matrix((np.ones(ok.sum()), (A[ok], B[ok])), shape=(m, m)), directed=False)[1]


def decimate_uv(V, T, tris, keep=None, dense=None, margin=.002, keep_factor=.35):
    """Упростить сетку до tris треугольников и развернуть лоскутами. keep — вес вершин 0…0,9: где больше, там треугольники берегутся;
    dense — во сколько раз плотнее карта в этом месте. Возвращает V, T и развёртку по углам треугольников (M × 3 × 2)."""
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    bpy = bl_reset()
    o = bl_mesh('low', V, np.asarray(T))
    bl_active(o)
    d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = tris / len(T); d.use_collapse_triangulate = True
    if keep is not None:
        g = o.vertex_groups.new(name='keep')
        kq = np.round(np.clip(keep, 0, .9), 2)                     # вес 1 запретил бы упрощение вовсе
        for w in np.unique(kq):
            g.add(np.nonzero(kq == w)[0].tolist(), float(w), 'REPLACE')
        d.vertex_group = 'keep'; d.invert_vertex_group = True; d.vertex_group_factor = keep_factor
    bpy.ops.object.modifier_apply(modifier='d')
    me = o.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3).astype(np.float64)
    tv = np.empty(len(me.polygons) * 3, np.int32); me.polygons.foreach_get('vertices', tv); tv = tv.reshape(-1, 3)
    chart = charts_of(co, tv)
    ev = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ev); ev = np.sort(ev.reshape(-1, 2), 1)
    E = np.sort(np.concatenate([tv[:, [0, 1]], tv[:, [1, 2]], tv[:, [2, 0]]]), 1)
    key = E[:, 0].astype(np.int64) * len(co) + E[:, 1]
    o_ = np.argsort(key, kind='stable'); ks = key[o_]; fo = o_ % len(tv)
    same = ks[1:] == ks[:-1]
    PA, PB = fo[:-1][same], fo[1:][same]                            # пары соседних треугольников
    a3 = np.linalg.norm(np.cross(co[tv[:, 1]] - co[tv[:, 0]], co[tv[:, 2]] - co[tv[:, 0]]), axis=1) / 2

    def area2(U):
        return np.abs((U[:, 1, 0] - U[:, 0, 0]) * (U[:, 2, 1] - U[:, 0, 1]) - (U[:, 2, 0] - U[:, 0, 0]) * (U[:, 1, 1] - U[:, 0, 1])) / 2

    def unwrap(chart):
        """Швы — рёбра между разными лоскутами; развернуть всё заново."""
        ch = np.tile(chart, 3)[o_]
        diff = same & (ch[1:] != ch[:-1])
        me.edges.foreach_set('use_seam', np.isin(ev[:, 0].astype(np.int64) * len(co) + ev[:, 1], ks[1:][diff]))
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=margin)
        bpy.ops.object.mode_set(mode='OBJECT')
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].uv.foreach_get('vector', uv)
        return uv.reshape(-1, 3, 2).astype(np.float64)              # грани — треугольники, углы идут подряд

    def squashed(U, chart):
        """Треугольники, которым на карте досталось впятеро меньше места, чем лоскуту в среднем: на них рисунок был бы плоским пятном."""
        a2 = area2(U); nc = chart.max() + 1
        mean = np.bincount(chart, a2, nc) / np.maximum(np.bincount(chart, a3, nc), 1e-30)
        return (a2 < .2 * mean[chart] * a3) & (a3 > 1e-12)
    U = unwrap(chart)
    for _ in range(3):                                              # сплющенные места вырезать в свои лоскуты и развернуть снова
        bad = squashed(U, chart)
        if not bad.any():
            break
        log('  развёртка: сплющено', int(bad.sum()), 'треугольников — режу отдельно')
        lab = np.where(bad, chart.max() + 1, chart)
        ok = lab[PA] == lab[PB]
        chart = connected_components(coo_matrix((np.ones(ok.sum()), (PA[ok], PB[ok])), shape=(len(tv), len(tv))), directed=False)[1]
        U = unwrap(chart)
    bad = squashed(U, chart)
    if bad.any():                                                   # что осталось — каждый треугольник своим лоскутом, без искажений
        t = np.nonzero(bad)[0]
        A, B, C = co[tv[t, 0]], co[tv[t, 1]], co[tv[t, 2]]
        ab = np.linalg.norm(B - A, axis=1); e = (B - A) / np.maximum(ab, 1e-12)[:, None]
        x = ((C - A) * e).sum(1); y = np.linalg.norm((C - A) - e * x[:, None], axis=1)
        good = ~bad & (a3 > 1e-12)
        k = np.sqrt(np.median(area2(U)[good] / a3[good]))
        U[t] = np.stack([np.zeros((len(t), 2)), np.stack([ab, np.zeros(len(t))], 1), np.stack([x, y], 1)], 1) * k
        U[t] += np.stack([np.arange(len(t)) * .013, np.full(len(t), 3.7)], 1)[:, None]          # врозь: общих точек на карте у них быть не должно
        chart = chart.copy(); chart[t] = chart.max() + 1 + np.arange(len(t))
        log('  развёртка: отдельными треугольниками', len(t))
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    # масштаб каждого лоскута: площадь на карте пропорциональна площади в пространстве, умноженной на плотность
    w = np.ones(len(co)) if dense is None else np.asarray(dense)[cKDTree(V).query(co, workers=3)[1]]
    a2 = area2(U)
    wf = w[tv].mean(1)
    nc = chart.max() + 1
    k = np.sqrt(np.bincount(chart, a3 * wf, nc) / np.maximum(np.bincount(chart, a2, nc), 1e-12))
    c = np.stack([np.bincount(chart, U[:, :, i].mean(1), nc) / np.bincount(chart, minlength=nc) for i in (0, 1)], 1)
    U = c[chart][:, None] + (U - c[chart][:, None]) * k[chart][:, None, None]
    me.uv_layers[0].uv.foreach_set('vector', U.reshape(-1).astype(np.float32))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, scale=True, margin_method='FRACTION', shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].uv.foreach_get('vector', uv)
    U = np.clip(uv.reshape(-1, 3, 2), 0, 1)
    a2 = area2(U)
    dens = a2 / np.maximum(a3 * wf, 1e-30)
    thin = float(a3[dens < .2 * np.median(dens)].sum() / a3.sum())
    log('развёртка: лоскутов', nc, 'занято карты', round(float(a2.sum()), 3), 'доля поверхности без места на карте', round(thin, 5))
    assert thin < .004, 'развёртка: часть поверхности осталась без места на карте'
    return co, tv, U


# ---------- запекание ----------
def raster(UV, size):
    """Развёртка (M × 3 × 2) → для каждой точки карты номер треугольника (−1 — пусто) и веса его углов. Строка 0 — низ карты."""
    tri = np.full((size, size), -1, np.int32)
    bar = np.zeros((size, size, 3), np.float32)
    inner = np.zeros((size, size), bool)
    Q = UV * size - .5
    for t in range(len(Q)):
        a, b, c = Q[t]
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        lo = np.maximum(np.floor(Q[t].min(0) - 1).astype(int), 0); hi = np.minimum(np.ceil(Q[t].max(0) + 1).astype(int), size - 1)
        X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        w0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den
        w1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den
        w2 = 1 - w0 - w1
        e = .75 / max(np.sqrt(abs(den)), .75)                    # запас в полточки за край
        ins = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        m = ((w0 >= -e) & (w1 >= -e) & (w2 >= -e) & ~inner[Y, X]) | ins
        tri[Y[m], X[m]] = t
        bar[Y[m], X[m]] = np.stack([w0[m], w1[m], w2[m]], -1)
        inner[Y[ins], X[ins]] = True
    return tri, bar


def nearest_on(Vh, Th, P):
    """Ближайшая точка тяжёлой сетки для каждой точки P: место, номер треугольника, веса углов."""
    import bpy                                                      # вместе с ним приходит mathutils
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(Vh.tolist(), Th.tolist())
    loc = np.empty((len(P), 3)); idx = np.empty(len(P), np.int64)
    fn = bvh.find_nearest
    for i, p in enumerate(P.tolist()):
        r = fn(p)
        loc[i] = r[0]; idx[i] = r[2]
    a, b, c = Vh[Th[idx, 0]], Vh[Th[idx, 1]], Vh[Th[idx, 2]]
    v0, v1, v2 = b - a, c - a, loc - a
    d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
    d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
    den = np.maximum(d00 * d11 - d01 * d01, 1e-30)
    v = (d11 * d20 - d01 * d21) / den; w = (d00 * d21 - d01 * d20) / den
    return loc, idx, np.clip(np.stack([1 - v - w, v, w], 1), 0, 1)


def _bary(Vh, Th, idx, loc):
    a, b, c = Vh[Th[idx, 0]], Vh[Th[idx, 1]], Vh[Th[idx, 2]]
    v0, v1, v2 = b - a, c - a, loc - a
    d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
    d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
    den = np.maximum(d00 * d11 - d01 * d01, 1e-30)
    v = (d11 * d20 - d01 * d21) / den; w = (d00 * d21 - d01 * d20) / den
    return np.clip(np.stack([1 - v - w, v, w], 1), 0, 1)


def ray_bake(Vh, Th, P, N, out=.004, depth=.006, near=.003):
    """Для каждой точки лёгкой модели P с нормалью N — место на тяжёлой: луч идёт снаружи (с отступа out) внутрь, не глубже depth,
    и берёт первую поверхность, обращённую наружу, — то есть верхний слой, а не тот, что лежит под ним. Луч ничего не нашёл — ближайшая
    точка не дальше near, если она обращена туда же. Иначе hit = False, место остаётся от лёгкой модели, а gap — расстояние до ближайшей
    поверхности: больше near — тяжёлой модели здесь нет (залитая щель, выщербина), меньше — она есть, но не подошла (настоящий промах).
    Возвращает место, номер треугольника (при промахе — ближайшего), веса углов, hit и gap."""
    import bpy                                                      # вместе с ним приходит mathutils
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(Vh.tolist(), Th.tolist())
    nt = unit(tri_normals(Vh, Th)).tolist()
    loc = np.array(P, float); idx = np.zeros(len(P), np.int64); hit = np.zeros(len(P), bool); gap = np.zeros(len(P))
    ray, close = bvh.ray_cast, bvh.find_nearest
    for i, (p, n) in enumerate(zip(P.tolist(), N.tolist())):
        o = (p[0] + n[0] * out, p[1] + n[1] * out, p[2] + n[2] * out); d = (-n[0], -n[1], -n[2]); left = out + depth
        for _ in range(3):
            r = ray(o, d, left)
            if r[0] is None:
                break
            m = nt[r[2]]
            if m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > .1:
                loc[i] = r[0]; idx[i] = r[2]; hit[i] = True
                break
            t = r[3] + 2e-4; left -= t                              # изнанка: дальше сквозь неё
            o = (o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)
        if not hit[i]:
            r = close(p)
            m = nt[r[2]]; idx[i] = r[2]
            if r[3] <= near and m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > .2:
                loc[i] = r[0]; hit[i] = True
            else:
                gap[i] = r[3]
    return loc, idx, _bary(Vh, Th, idx, loc), hit, gap


def carve(P, N, h, mask, strength=1.0):
    """Нормали с резьбой: P, N — места и нормали по точкам карты, h — высота рельефа в единицах статуи.
    Уклон считается по соседним точкам карты; через край острова — односторонне."""
    S = P.shape[0]
    out = N.copy()
    def diff(A, axis):
        f = np.roll(A, -1, axis) - A; b = A - np.roll(A, 1, axis)
        okf = mask & np.roll(mask, -1, axis); okb = mask & np.roll(mask, 1, axis)
        return f, b, okf, okb
    Pu = diff(P, 1); Pv = diff(P, 0); hu = diff(h, 1); hv = diff(h, 0)
    def pick(Dp, Dh):
        f, b, okf, okb = Dp; hf, hb = Dh[0], Dh[1]
        lim = 6 * np.median(np.linalg.norm(f[okf], axis=1))             # через шов острова соседи далеко
        okf = okf & (np.linalg.norm(f, axis=-1) < lim); okb = okb & (np.linalg.norm(b, axis=-1) < lim)
        both = okf & okb
        dp = np.where(both[..., None], (f + b) / 2, np.where(okf[..., None], f, np.where(okb[..., None], b, 0)))
        dh = np.where(both, (hf + hb) / 2, np.where(okf, hf, np.where(okb, hb, 0)))
        return dp, dh, okf | okb
    a, ha, oka = pick(Pu, hu); b, hb_, okb = pick(Pv, hv)
    ok = oka & okb & mask
    aa, ab, bb = (a * a).sum(-1), (a * b).sum(-1), (b * b).sum(-1)
    den = aa * bb - ab * ab
    ok &= den > 1e-24
    den = np.where(ok, den, 1)
    c1 = (bb * ha - ab * hb_) / den; c2 = (aa * hb_ - ab * ha) / den
    g = c1[..., None] * a + c2[..., None] * b
    g = g - N * (g * N).sum(-1, keepdims=True)
    out[ok] = unit(N[ok] - strength * g[ok])
    return out


def spread(A, mask):
    """Залить пустые места карты ближайшими значениями — чтобы на швах не было каймы."""
    from scipy.ndimage import distance_transform_edt
    i = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return A[i[0], i[1]]


def save_map(A, path, **kw):
    """Карта 0…1 (строка 0 — низ) → файл картинки."""
    from PIL import Image
    Image.fromarray(np.round(np.clip(A, 0, 1) * 255).astype(np.uint8)[::-1]).save(path, **kw)


# ---------- обломки и упаковка ----------
def shatter(V, T, UV, grid, field, count, seed=5, top=TOP):
    """Расколоть статую по ячейкам Вороного: наружная сторона сохраняет развёртку, сколы закрываются.
    Возвращает куски (треугольники, развёртка, отметка скола, объём), крупные первыми."""
    import bpy, bmesh
    rng = np.random.default_rng(seed)
    lo, hi = V.min(0), V.max(0)
    c = rng.random((80000, 3)) * (hi - lo) + lo
    c = c[grid.at(field, c) < -.012]
    up, down = c[c[:, 2] > top], c[c[:, 2] <= top]

    def far(pts, n):
        s = [pts[rng.integers(len(pts))]]
        for _ in range(n - 1):
            d = np.min([np.linalg.norm(pts - q, axis=1) for q in s], 0) * (.45 + .55 * rng.random(len(pts)))
            s.append(pts[d.argmax()])
        return s
    seeds = np.array(far(up, count - 4) + far(down, 4))
    bl_reset()
    me = bpy.data.meshes.new('s')
    me.from_pydata(V.tolist(), [], T.tolist())
    uvl = me.uv_layers.new(name='uv')
    uvl.uv.foreach_set('vector', np.asarray(UV, np.float32).ravel())
    src = bmesh.new(); src.from_mesh(me)
    out = []
    for i, s in enumerate(seeds):
        b = src.copy()
        for j in np.argsort(np.linalg.norm(seeds - s, axis=1))[1:]:
            if not b.faces:
                break
            mid, n = (seeds[j] + s) / 2, seeds[j] - s
            r = bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=mid, plane_no=n, clear_outer=True, dist=1e-6)
            cut = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
            if cut:
                nn = n / np.linalg.norm(n)
                f = bmesh.ops.triangle_fill(b, edges=cut, use_beauty=True, normal=tuple(nn))
                for q in f['geom']:
                    if isinstance(q, bmesh.types.BMFace):
                        q.material_index = 1
                        if np.dot(q.normal, nn) < 0:
                            q.normal_flip()
        if not b.faces:
            continue
        bmesh.ops.triangulate(b, faces=b.faces[:])
        b.faces.ensure_lookup_table()
        seen, layer = set(), b.loops.layers.uv.active
        for f0 in b.faces:                                         # несвязанные куски — отдельные обломки
            if f0.index in seen:
                continue
            st, comp = [f0], []
            seen.add(f0.index)
            while st:
                f = st.pop(); comp.append(f)
                for e in f.edges:
                    for q in e.link_faces:
                        if q.index not in seen:
                            seen.add(q.index); st.append(q)
            Tr = np.array([[l.vert.co[:] for l in f.loops] for f in comp], np.float32)
            U = np.array([[l[layer].uv[:] for l in f.loops] for f in comp], np.float32)
            M = np.array([f.material_index for f in comp])
            vol = np.einsum('ij,ij->', Tr[:, 0], np.cross(Tr[:, 1], Tr[:, 2])) / 6
            if abs(vol) > 1.2e-5:
                out.append((Tr, U, M, abs(float(vol))))
        b.free()
    out.sort(key=lambda t: -t[3])
    return out


def weld(T, U):
    """Общие вершины: (место, развёртка) → номер."""
    a = np.concatenate([T.reshape(-1, 3), U.reshape(-1, 2)], 1)
    k = np.round(a * np.array([31000, 31000, 31000, 65535, 65535])).astype(np.int64)
    _, first, inv = np.unique(k, axis=0, return_index=True, return_inverse=True)
    return a[first], inv.reshape(-1)


def pack(name, body, parts, maps):
    """Файл models/<имя>.bin: длина заголовка (uint32), JSON, затем по кускам — места uint16×3, развёртка uint16×2, номера uint16.
    body и parts: (треугольники M×3×3 в осях статуи, развёртка M×3×2, отметка скола M). maps — имена карт и вид материала, читает js/stone.js."""
    blob, head = bytearray(), {'parts': []}
    S = 2.1

    def put(T, U, M, center):
        T = np.stack([T[..., 0], T[..., 2], -T[..., 1]], -1) - center       # оси игры: y вверх
        o = np.argsort(M, kind='stable')
        T, U, M = T[o], U[o], M[o]
        a, i = weld(T, np.clip(U, 0, 1))
        assert len(a) < 65536
        assert np.abs(a[:, :3]).max() < S / 2, 'не помещается в диапазон'
        q = np.round((a[:, :3] / S + .5) * 65535).astype(np.uint16)
        w = np.round(a[:, 3:] * 65535).astype(np.uint16)
        p = {'c': [round(float(x), 5) for x in center], 'v': len(a), 'i': len(i), 'outer': int((M == 0).sum() * 3), 'at': len(blob)}
        blob.extend(q.tobytes()); blob.extend(w.tobytes()); blob.extend(i.astype(np.uint16).tobytes())
        while len(blob) % 4:
            blob.append(0)
        return p
    T, U, M = body
    head['body'] = put(T, U, M, np.array([0, .95, 0]))
    for T, U, M, vol in parts:
        P = T.reshape(-1, 3)
        c = (P.min(0) + P.max(0)) / 2
        e = P.max(0) - P.min(0)
        h = put(T, U, M, np.array([c[0], c[2], -c[1]]))
        h['vol'] = round(vol, 6); h['r'] = round(float(np.linalg.norm(e) / 2), 4); h['h'] = round(float(np.sort(e)[0] / 2), 4)
        head['parts'].append(h)
    P = body[0].reshape(-1, 3)
    head['scale'] = S; head['height'] = round(float(P[:, 2].max()), 4); head['radius'] = round(float(np.hypot(P[:, 0], P[:, 1]).max()), 4)
    head.update(maps)
    j = json.dumps(head, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    (OUT / f'{name}.bin').write_bytes(struct.pack('<I', len(j)) + j + bytes(blob))
    return head
