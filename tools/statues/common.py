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


def steps(name, make, deps, force=(), only=False):
    """Сборка по шагам. make — «шаг → функция», deps — «шаг → от каких шагов зависит». Возвращает need(шаг): результат из памяти, из .work/cache
    или посчитанный. Шаги из force и всё, что от них зависит, считаются заново (only — только сами названные)."""
    memo = {}

    def forced(s):
        return s in force or (not only and any(forced(d) for d in deps.get(s, [])))

    def need(s):
        if s not in memo:
            memo[s] = cached(f'{name}-{s}', make[s], forced(s))
        return memo[s]
    return need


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


def solve_arm(h, J, side, wrist, palm, fingers, elbow):
    """Подбор углов руки: запястье в точку wrist, ладонь смотрит в palm, пальцы — в fingers, локоть тянется к elbow."""
    from scipy.optimize import least_squares
    from scipy.spatial.transform import Rotation as Rt
    s = '.' + side
    sh, el, wr = J['upperarm01' + s][0], J['lowerarm01' + s][0], J['wrist' + s][0]
    k2, k3, k5 = J['finger2-1' + s][0], J['finger3-1' + s][0], J['finger5-1' + s][0]
    fore = unit(wr - el)
    flex = unit(np.cross(unit(el - sh), fore))
    d0 = unit(k3 - wr); n0 = unit(np.cross(d0, k5 - k2))
    if n0[2] > 0:
        n0 = -n0                       # в исходной позе ладони смотрят вниз

    def R_of(x):
        return {'upperarm01' + s: Rt.from_rotvec(x[0:3]).as_matrix(),
                'lowerarm01' + s: rot(flex, np.degrees(x[3])) @ rot(fore, np.degrees(x[4]) / 2),
                'lowerarm02' + s: rot(fore, np.degrees(x[4]) / 2),
                'wrist' + s: Rt.from_rotvec(x[5:8]).as_matrix()}

    def err(x):
        G = h.frames(R_of(x), None, J)
        W = G['wrist' + s]
        w = W[:3, :3] @ wr + W[:3, 3]
        e = G['lowerarm01' + s][:3, :3] @ el + G['lowerarm01' + s][:3, 3]
        return np.concatenate([(w - wrist) * 3, (W[:3, :3] @ n0 - unit(palm)) * 1.2, (W[:3, :3] @ d0 - unit(fingers)) * 1.2, (e - elbow) * .5, x[5:8] * .6, [x[4] * .15]])
    best = None
    for seed in ([0, 0, 0, .8, 0, 0, 0, 0], [.3, 0, .3 if side == 'L' else -.3, 1.2, .5, 0, 0, 0], [.3, 0, .3 if side == 'L' else -.3, 1.2, -.5, 0, 0, 0]):
        r = least_squares(err, seed)
        if best is None or r.cost < best.cost:
            best = r
    log('рука', side, 'невязка', round(float(best.cost), 4), np.round(best.x, 2))
    return R_of(best.x), n0, d0


def statue_body(h, V, J, height, above=.052, narrow=.07):
    """Тело после позы — в размеры статуи: ступни на верх постамента, макушка на height − above (столько займёт убор над ней),
    ниже шеи фигура уже на долю narrow. V — h.pose(…), J — h.joints(). В словаре: V, F (четырёхугольники), k — масштаб,
    w_<область> — веса областей (head, neck, handL/R, foreL/R, armL/R, legs), eye — глазные яблоки, j_<кость> — суставы после позы."""
    F, idx = h.part('body', 'helper-l-eye', 'helper-r-eye')
    Fb, idb = h.part('body')
    foot = h.v[idb][:, 2].min()
    top = V[idb][:, 2].max()
    k = (height - above - TOP) / (top - foot)
    zn = (h.moved('neck01', J['neck01'][0])[2] - foot) * k + TOP

    def to(p):
        """В размеры статуи; ниже шеи фигура немного уже — плечи у каменной королевы узкие."""
        q = (np.asarray(p, float) - [0, .25, foot]) * k + [0, 0, TOP]
        q[..., 0] *= 1 - narrow * smooth(zn + .02 - q[..., 2], 0, .08)
        return q
    out = {'V': to(V[idx]), 'k': np.array(k)}
    # грани: четырёхугольники
    out['F'] = np.array(F, np.int32)
    # веса нужных областей — по ним потом выбираются предплечья, кисти, голова
    reg = {'head': ['head', 'jaw'] + [b for b in h.bones if b[:4] in ('leva', 'ocul', 'orbi', 'oris', 'riso', 'spec', 'temp', 'tong', 'eye.')],
           'neck': ['neck01', 'neck02', 'neck03'],
           'handL': [b for b in h.bones if b.endswith('.L') and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist'))],
           'handR': [b for b in h.bones if b.endswith('.R') and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist'))],
           'foreL': ['lowerarm01.L', 'lowerarm02.L'], 'foreR': ['lowerarm01.R', 'lowerarm02.R'],
           'armL': ['upperarm01.L', 'upperarm02.L', 'lowerarm01.L', 'lowerarm02.L'], 'armR': ['upperarm01.R', 'upperarm02.R', 'lowerarm01.R', 'lowerarm02.R'],
           'legs': [b for b in h.bones if 'leg' in b or 'foot' in b or 'toe' in b]}
    for r, bs in reg.items():
        out['w_' + r] = h.W[idx][:, [h.bones.index(b) for b in bs]].sum(1)
    eye = np.zeros(len(h.v), bool); eye[np.unique(np.array(h.faces['helper-l-eye'] + h.faces['helper-r-eye']))] = True
    out['eye'] = eye[idx]
    # суставы после позы
    for b in ('upperarm01.L', 'lowerarm01.L', 'wrist.L', 'upperarm01.R', 'lowerarm01.R', 'wrist.R', 'head', 'neck01', 'neck03', 'spine01', 'spine03', 'root', 'finger3-1.L', 'finger3-1.R', 'finger3-3.L', 'finger3-3.R', 'eye.L', 'eye.R'):
        out['j_' + b] = to(h.moved(b, J[b][0]))
    out['j_headtop'] = to(h.moved('head', J['head'][1]))
    return out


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


def hull_radius(P, c, th):
    """Выпуклая оболочка точек на плоскости: расстояние от центра c до оболочки по направлениям th."""
    from scipy.spatial import ConvexHull
    H = ConvexHull(P)
    n, d = H.equations[:, :2], -H.equations[:, 2] - H.equations[:, :2] @ c      # n·(x − c) ≤ d
    u = np.stack([np.cos(th), np.sin(th)], 1)
    k = u @ n.T
    return np.min(np.where(k > 1e-9, d / np.maximum(k, 1e-9), np.inf), 1)


def solid_grid(parts):
    """Поле расстояний до сплошной фигуры из частей (V, треугольники)."""
    g = Grid()
    V = np.concatenate([p[0] for p in parts]); n = np.cumsum([0] + [len(p[0]) for p in parts])
    T = np.concatenate([p[1] + n[i] for i, p in enumerate(parts)])
    return g.sdf(g.filled(g.solid(V, T)), V, T)


def fig(p, k):
    """Из размеров, в которых фигура собрана, в размеры готовой статуи: увеличение в k раз от верха постамента. Обратно — fig(p, 1 / k)."""
    return (np.asarray(p, float) - [0, 0, TOP]) * k + [0, 0, TOP]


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


# ---------- одежда ----------
def gown(B, BG, fine=True, seed=11, neck=.012, hem=.268, flutes=9, depth=.055, length=1.035, round_=0):
    """Платье или ряса: лиф — оболочка торса (натянутая ткань), ниже бёдер — собранная юбка, её укладывает симуляция.
    B — statue_body, BG — оно же плотнее (V, F, arm). neck — на сколько ворот выше основания шеи, hem — радиус подола,
    flutes и depth — число и глубина складок юбки, length — длина юбки в долях расстояния до пола (больше 1 — лежит на постаменте).
    round_ — скругление лифа выше талии по кругу, радианы: натянутая ткань сама даёт прямые грани с уголками между выступами тела, у плотного лифа их быть не должно.
    В словаре: V, F, развёртка для узора u (по кругу от середины переда) и v (вниз от ворота), V0 — до симуляции, z_top, z_waist, z_hip."""
    rng = np.random.default_rng(seed)
    V = BG['V']; torso = V[BG['arm'] < .3]
    z_top, z_waist, z_hip = float(B['j_neck01'][2]) + neck, float(B['j_spine03'][2]), float(B['j_root'][2]) + .02
    n, dz = (176, .0062) if fine else (120, .009)
    zs = np.arange(z_top, z_hip, -dz)
    th = np.linspace(0, 2 * np.pi, n, endpoint=False) + np.pi / 2          # начало — спереди (+y)
    cy = np.interp(zs, [z_hip, z_waist, z_top], [torso[np.abs(torso[:, 2] - z_hip) < .02][:, 1].mean(), torso[np.abs(torso[:, 2] - z_waist) < .02][:, 1].mean(), torso[np.abs(torso[:, 2] - z_top) < .02][:, 1].mean()])
    r = np.stack([hull_radius(torso[np.abs(torso[:, 2] - z) < .011][:, :2], np.array([0, c]), th) for z, c in zip(zs, cy)])
    from scipy.ndimage import gaussian_filter
    r = np.maximum(r, gaussian_filter(r, (1.5, 1.5), mode=('nearest', 'wrap'))) + .007
    if round_:
        g = lambda a: gaussian_filter(a, (.034 / dz, round_ / (2 * np.pi) * n), mode=('nearest', 'wrap'))
        q = g(r)
        for _ in range(20):                             # среднее срезает выступы — добавляем, пока тело не укрыто, но уже без уголков
            q = q + g(np.maximum(r - q, 0))
        q = q + .003
        k = (smooth(zs, z_waist - .02, z_waist + .05) * (1 - smooth(zs, z_top - .07, z_top - .03)))[:, None]
        log('лиф: тело выступает над скруглённой тканью не больше чем на', round(float(((r - q) * k).max()), 4))
        r = r + (q - r) * k
    # юбка-клин: у бёдер гладкая, книзу ткани по кругу всё больше — она сама соберётся в длинные складки. Низ длиннее, чем до пола, и лежит на постаменте
    ds, L, Rhem = dz, (z_hip - TOP) * length, hem
    m = int(L / ds)
    nl = flutes
    w = rng.uniform(.6, 1.5, nl); edges = np.concatenate([[0], np.cumsum(w)]) / w.sum() * 2 * np.pi
    amp = rng.uniform(.6, 1.2, nl); ph = (th - np.pi / 2 + .25) % (2 * np.pi)
    i = np.clip(np.searchsorted(edges, ph) - 1, 0, nl - 1)
    flute = amp[i] * -np.cos(2 * np.pi * (ph - edges[i]) / (edges[i + 1] - edges[i]))
    front = 1 - .6 * np.exp(-((np.angle(np.exp(1j * (th - np.pi / 2)))) / .3) ** 2)       # спереди полотно ровнее
    r0 = r[-1]; slope = (Rhem - r0.mean()) / (z_hip - TOP)
    rk, zk = [], []
    rr, z = r0.copy(), z_hip
    for j in range(1, m + 1):
        t = j / m
        if z > TOP + .018 + ds:
            c = 1 / np.hypot(1, slope); z -= ds * c; rr = rr + ds * slope * c
        else:
            rr = rr + ds                                   # остаток длины лежит на полу
        rk.append(rr + depth * t ** 1.3 * flute * front); zk.append(z)
    rk, zk = np.array(rk), np.array(zk)
    R = np.concatenate([r, rk]); Z = np.concatenate([zs, zk]); CY = np.concatenate([cy, np.full(len(zk), cy[-1])])
    rings = np.stack([R * np.cos(th)[None], CY[:, None] + R * np.sin(th)[None], np.broadcast_to(Z[:, None], R.shape)], -1)
    Vc, Fc = tube(rings)
    Fc = outward(Vc, Fc)
    zz = Vc[:, 2]
    pin = 1 - smooth(z_waist - zz, -.01, .05)
    # развёртка для узора: u — по кругу от середины переда (в единицах длины на уровне бёдер), v — вниз от ворота
    u = np.broadcast_to((np.angle(np.exp(1j * (th - np.pi / 2))) * r[-1].mean())[None], R.shape).reshape(-1)
    v = np.broadcast_to(np.concatenate([z_top - zs, z_top - z_hip + ds * np.arange(1, m + 1)])[:, None], R.shape).reshape(-1)
    # тело-препятствие: без рук, плюс пол постамента
    T = tris_of(B['F']); arm = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']; keep = (arm[T] < .5).all(1)
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    disc = np.concatenate([[[0, 0, TOP]], np.stack([.6 * np.cos(a), .6 * np.sin(a), np.full(48, TOP)], 1)])
    dF = np.array([[0, 1 + i, 1 + (i + 1) % 48] for i in range(48)])
    log('платье: вершин', len(Vc))
    out = cloth_sim(Vc, Fc, pin, [(B['V'], T[keep]), (disc, dF)], frames=60, bending=4, tension=40, mass=.5, dist=.006, self_dist=ds * .3, quality=8, air=3)
    return {'V': out, 'F': Fc, 'u': u, 'v': v, 'V0': Vc, 'z_waist': np.array(z_waist), 'z_hip': np.array(z_hip), 'z_top': np.array(z_top)}


def bell_sleeves(B, D, d, fine=True, r0=.047, drop=.112, flare=.026, end=.33, creases=(.20, .023, .05), sim=False):
    """Широкие рукава: труба вдоль руки, к запястью — длинная плоская петля. B — statue_body, D — платье, d — поле расстояний до тела с платьем.
    r0 — радиус у плеча, drop — на сколько петля свисает вниз, flare — на сколько раскрыта вбок, end — где рукав кончается (доля предплечья от запястья),
    creases — заломы на сгибе локтя: глубина (доля радиуса), шаг, длина участка. sim — уложить симуляцией: между рукой и телом она даёт выбросы,
    а к заданной форме добавляет мало, поэтому по умолчанию выключена. В словаре: V, F, развёртка u (по кругу) и v (от раскрытия), V0, side."""
    n, ds = (88, .0065) if fine else (48, .011)
    g = Grid()
    Vs, Fs, us, vs, pins = [], [], [], [], []
    for side in 'LR':
        S, E, W = B['j_upperarm01.' + side], B['j_lowerarm01.' + side], B['j_wrist.' + side]
        P, L = bezier_corner(S, E, W, .06)
        Le = np.linalg.norm(E - S); end = L[-1] - np.linalg.norm(W - E) * end
        s = np.arange(-Le * .02, end, ds)
        c, t = along(P, L, s)
        hang = unit(np.array([0, 0, -1.]) - t * -t[:, 2:3])       # вниз, поперёк руки
        sidev = np.cross(t, hang)
        k = smooth(s, Le * .8, end)                               # 0 на плече, 1 у раскрытия
        r0_ = r0 + .004 * smooth(s, Le * .4, Le) + .006 * (1 - smooth(s, 0, Le * .2))      # у плеча шире: рукав растёт из лифа
        a = r0_ + drop * np.sin(k * np.pi / 2) ** 1.5 * (1 - .16 * smooth(k, .84, 1) ** 2)      # полуось вниз; к раскрытию низ выравнивается и чуть подбирается — петля круглая, без острия
        b = r0_ + flare * k                                         # полуось вбок: раструб раскрыт
        ph = np.linspace(0, 2 * np.pi, n, endpoint=False)
        cs = np.sign(np.cos(ph)) * np.abs(np.cos(ph)) ** .8             # низ и верх петли тупее, чем у эллипса
        rings = (c + hang * (a - r0_)[:, None])[:, None] + hang[:, None] * (a[:, None] * cs[None])[..., None] + sidev[:, None] * (b[:, None] * np.sin(ph)[None])[..., None]
        rings = rings + t[:, None] * (.35 * k[:, None] * a[:, None] * (1 + np.cos(ph)[None]))[..., None]     # низ петли тянется к кисти
        # петля не должна входить в тело: вдоль луча от руки останавливаемся перед камнем
        dirs = rings - c[:, None]; rho = np.linalg.norm(dirs, axis=2); dirs /= rho[..., None]
        bend = unit(np.gradient(t, axis=0) + 1e-9)                    # к середине сгиба: там ткань собирается складками
        fold = np.sin(2 * np.pi * (s - Le) / creases[1]) * np.exp(-((s - Le) / creases[2]) ** 2)       # три-четыре залома на сгибе локтя
        rho = rho * (1 + creases[0] * fold[:, None] * (.3 + .7 * np.clip((dirs * bend[:, None]).sum(2), 0, 1)))
        ts = np.arange(.012, .34, .002)
        f = g.at(d, (c[:, None, None] + dirs[:, :, None] * ts[None, None, :, None]).reshape(-1, 3)).reshape(len(s), n, -1)
        gap = .0125 + .022 * (k[:, None] * np.clip((dirs * hang[:, None]).sum(2), 0, 1))[..., None]       # свисающий край дальше от юбки: щель уже 2·close в stone_solid заливается камнем
        out_ = f >= gap
        first = out_.argmax(2)                                          # вышли из руки
        after = out_ & (np.arange(len(ts))[None, None] >= first[..., None])
        hit = (~out_ & (np.arange(len(ts))[None, None] > first[..., None])).argmax(2)
        hit = np.where(hit == 0, len(ts), hit)                          # первое препятствие за рукой
        lim = ts[np.clip(hit - 1, 0, len(ts) - 1)]
        ok = out_.any(2) & (lim > ts[first] + .004)
        from scipy.ndimage import gaussian_filter
        wrap = dict(mode=('nearest', 'wrap'))
        mid = gaussian_filter(ts[f[:, :, :12].argmax(2)], 2.0, **wrap)   # зажато между рукой и телом — в середину щели; сглажено, иначе стенка рвётся лоскутами
        soft = gaussian_filter(ok.astype(float), 1.5, **wrap)
        rho2 = np.where(ok, np.minimum(rho, lim), mid)
        for _ in range(6):                                              # сгладить, но не глубже найденного
            sm = .5 * rho2 + .125 * (np.roll(rho2, 1, 1) + np.roll(rho2, -1, 1)) + .125 * (np.concatenate([rho2[:1], rho2[:-1]]) + np.concatenate([rho2[1:], rho2[-1:]]))
            rho2 = np.where(ok, np.minimum(soft * sm + (1 - soft) * mid, lim), mid)
        rings = c[:, None] + dirs * rho2[..., None]
        V, F = tube(rings)
        F = outward(V, F)
        stuck = (~ok).reshape(-1)
        pin = 1 - np.broadcast_to(smooth(s, Le * .38, Le * .5)[:, None], rings.shape[:2]).reshape(-1)       # до середины плеча рукав пришит
        pin = np.maximum(pin, stuck)                                    # зажатое между рукой и телом не двигается
        us.append(np.broadcast_to((ph * .09)[None], rings.shape[:2]).reshape(-1)); vs.append(np.broadcast_to((end - s)[:, None], rings.shape[:2]).reshape(-1))
        Fs.append(F + sum(len(x) for x in Vs)); Vs.append(V); pins.append(pin)
    V, F, pin = np.concatenate(Vs), np.concatenate(Fs), np.concatenate(pins)
    log('рукава: вершин', len(V))
    T = tris_of(B['F'])
    out = V if not sim else cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F']))], frames=45, bending=4, tension=40, mass=.5, dist=.005, self_col=False, quality=10, air=3)
    return {'V': out, 'F': F, 'u': np.concatenate(us), 'v': np.concatenate(vs), 'V0': V, 'side': np.concatenate([np.full(len(x), i) for i, x in enumerate(Vs)])}


def cape(B, BG, D, Sl, d, fine=True, seed=23, flutes=6, depth=.0115, wrap=(126, 50, 14), neck=(.022, .052), rmax=.30, sim=False):
    """Накидка: от двух застёжек край идёт наискось по плечу к локтю и уходит за руку; дальше полотно висит только сзади, крупными складками.
    B, BG — тело, D — платье, Sl — рукава (или None), d — поле расстояний до всего, на что она ляжет (тело, одежда, волосы).
    flutes и depth — число и глубина складок (глубокие в зале дают чёрные полосы), wrap — угол охвата в градусах: у ворота, сколько уходит к локтю,
    сколько ещё к подолу; neck — ворот над основанием шеи сзади и на сколько он опускается к застёжкам; rmax — наибольший радиус.
    sim — уложить симуляцией: на мелкой сетке она собирает полотно в частую гармошку с щелями, поэтому по умолчанию выключена.
    В словаре: V, F, V0 (до симуляции), cols — число столбцов сетки; углы верхнего ряда — места застёжек."""
    rng = np.random.default_rng(seed)
    g = Grid()
    z_neck = float(B['j_neck01'][2])
    pts = np.concatenate([BG['V'], D['V']] + ([Sl['V']] if Sl is not None else []))
    c0 = np.array([0, -.012])
    zs = np.arange(z_neck + .04, TOP + .02, -.006)
    ph = np.radians(np.arange(-180, 181, 3.0))                      # 0 — сзади, ±90 — бока, 180 — спереди
    dirs = np.arctan2(-np.cos(ph), np.sin(ph))                      # угол в плоскости xy
    H = np.zeros((len(zs), len(ph)))
    for i, z in enumerate(zs):
        P = pts[np.abs(pts[:, 2] - z) < .012][:, :2]
        if len(P) > 8:
            H[i] = hull_radius(P, c0, dirs)
    H = np.maximum.accumulate(H, 0)                                 # ниже плеч накидка висит свободно, не затекая под выступы
    from scipy.ndimage import gaussian_filter1d
    for j in range(H.shape[1]):                                     # и без изломов: от лопаток до подола — натянутая нить поверх всех выступов
        hull = []
        for i in range(len(zs)):
            while len(hull) > 1 and (H[hull[-1], j] - H[hull[-2], j]) * (i - hull[-2]) <= (H[i, j] - H[hull[-2], j]) * (hull[-1] - hull[-2]):
                hull.pop()
            hull.append(i)
        H[:, j] = np.interp(np.arange(len(zs)), hull, H[hull, j])
    H = gaussian_filter1d(H, 5, axis=0, mode='nearest') + .014
    from scipy.interpolate import RegularGridInterpolator
    Rf = RegularGridInterpolator((-zs, ph), H, bounds_error=False, fill_value=None)
    cols, dl = (112, .0062) if fine else (60, .0115)
    q = np.linspace(-1, 1, cols)
    nl = flutes
    w = rng.uniform(.85, 1.2, nl); edges = np.concatenate([[0], np.cumsum(w)]) / w.sum() * 2
    amp = rng.uniform(.75, .95, nl) * w / w.mean()                  # узкая складка мельче: стенки у всех одинаково пологие
    i = np.clip(np.searchsorted(edges, q + 1) - 1, 0, nl - 1)
    flute = amp[i] * -np.cos(2 * np.pi * (q + 1 - edges[i]) / (edges[i + 1] - edges[i]))
    start = gaussian_filter1d((z_neck - .10 - rng.uniform(0, .34, nl))[i], cols / nl * .2)      # каждая складка начинается на своей высоте
    z = z_neck + neck[0] - neck[1] * smooth(np.abs(q), .62, 1.0)          # ворот: сзади у шеи, спереди опускается к застёжкам
    rows, L = [], 0.0
    floor = TOP + .018
    extra = 0
    while True:
        Phi = np.radians(wrap[0] - wrap[1] * smooth(L, .02, .21) - wrap[2] * smooth(L, .21, .65))        # край уходит за руку
        f = q * Phi
        deep = smooth(start - z, 0, .32)
        sway = np.interp(q + .05 * np.sin(z * 9 + 1.3) * deep, q, flute)                 # складки слегка гуляют по высоте
        add = depth * deep * sway + .020 * smooth(z_neck - .13 - z, 0, .3) + .012 * smooth(TOP + .14 - z, 0, .12)       # складки неглубокие: в зале глубокие дают чёрные полосы
        r = np.minimum(Rf(np.stack([-z, f], 1)) + add, rmax)
        r2 = np.minimum(Rf(np.stack([-(z - .004), f], 1)) + add, rmax)
        on = z <= floor + 1e-6
        if rows:
            r = np.where(on, np.maximum(rows[-1][3] + dl * .6, r), r)                       # дошедшее до пола ложится наружу
        rows.append((r * np.sin(f), c0[1] - r * np.cos(f), z.copy(), r))
        if on.all():
            extra += 1
            if extra > 2:
                break
        slope = (r2 - r) / .004
        z = np.maximum(z - dl / np.hypot(1, slope), floor)
        L += dl
    G = np.stack([np.stack(r_[:3], -1) for r_ in rows])
    for _ in range(2):
        G[1:-1, 1:-1] = .5 * G[1:-1, 1:-1] + .125 * (G[:-2, 1:-1] + G[2:, 1:-1] + G[1:-1, :-2] + G[1:-1, 2:])
    V, F = sheet(G)
    nrm = vert_normals(V, tris_of(F))
    if (nrm[:, :2] * (V[:, :2] - c0)).sum() < 0:
        F = F[:, ::-1].copy()
    V = g.push_out(d, V, .0125, rounds=12)
    for _ in range(4):                                              # где полотно вытолкнуто волосами или рукавом — разгладить бугры
        Gs = V.reshape(G.shape).copy()
        Gs[1:-1, 1:-1] = .4 * Gs[1:-1, 1:-1] + .15 * (Gs[:-2, 1:-1] + Gs[2:, 1:-1] + Gs[1:-1, :-2] + Gs[1:-1, 2:])
        V = g.push_out(d, Gs.reshape(-1, 3), .011, rounds=6)
    V[:, 2] = np.maximum(V[:, 2], TOP + .014)
    Lr = np.broadcast_to((np.arange(len(rows)) * dl)[:, None], G.shape[:2])
    qq = np.broadcast_to(np.abs(q)[None], G.shape[:2])
    pin = np.maximum(1.0 * (Lr < dl * 1.5), .5 * (1 - smooth(Lr, .03, .09)))              # ворот пришит, на плечах держится
    pin = np.maximum(pin, 1.0 * (qq > .96) * (Lr < .06)).reshape(-1)                       # у застёжек
    log('накидка: вершин', len(V), 'рядов', len(rows))
    T = tris_of(B['F'])
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    disc = np.concatenate([[[0, 0, TOP]], np.stack([.7 * np.cos(a), .7 * np.sin(a), np.full(48, TOP)], 1)])
    dF = np.array([[0, 1 + i, 1 + (i + 1) % 48] for i in range(48)])
    out = V if not sim else cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F']))] + ([(Sl['V'], tris_of(Sl['F']))] if Sl is not None else []) + [(disc, dF)],
                                            frames=50, bending=6, tension=40, mass=.6, dist=.006, self_dist=dl * .3, quality=8, air=3)
    return {'V': out, 'F': F, 'V0': V, 'cols': np.array(cols)}


# ---------- тяжёлая модель ----------
class Heavy:
    """Тяжёлая модель по частям. У каждой точки — нормаль и развёртка узора, у каждого треугольника — номер части."""

    def __init__(self):
        self.V, self.T, self.N, self.P, self.I = [], [], [], [], []

    def add(self, V, T, pid, par=None):
        """Часть: замкнутая сетка, номер части (один или по треугольникам), развёртка узора по вершинам."""
        V = np.asarray(V, float); T = np.asarray(T, np.int32)
        self.T.append(T + sum(len(x) for x in self.V)); self.V.append(V); self.N.append(vert_normals(V, T))
        self.P.append(np.zeros((len(V), 2)) if par is None else np.asarray(par, float))
        self.I.append(np.full(len(T), pid, np.int8) if np.isscalar(pid) else np.asarray(pid, np.int8))

    def cloth(self, C, thick, pid, par, inner, rmax=.30):
        """Ткань (словарь с V и F) толщиной thick: наружная сторона несёт узор par, изнанка и торцы — часть inner. Подол не шире rmax."""
        V0 = np.array(C['V'], float)
        # низ, лежащий на постаменте, разровнять: после симуляции там мелкие заломы
        Tq = tris_of(C['F']); low_ = smooth(TOP + .05 - V0[:, 2], 0, .03)
        for _ in range(6):
            A = np.zeros_like(V0); cnt = np.zeros(len(V0))
            for i, j in ((0, 1), (1, 2), (2, 0)):
                np.add.at(A, Tq[:, i], V0[Tq[:, j]]); np.add.at(A, Tq[:, j], V0[Tq[:, i]]); np.add.at(cnt, Tq[:, i], 1); np.add.at(cnt, Tq[:, j], 1)
            V0 += (A / np.maximum(cnt, 1)[:, None] - V0) * (.6 * low_)[:, None]
        V0[:, 2] = np.maximum(V0[:, 2], TOP + .006)
        v, t, u, w, inside = thicken(V0, C['F'], thick, par)
        r = np.hypot(v[:, 0], v[:, 1])
        v[:, :2] *= np.where(r > rmax, (rmax + (r - rmax) * .25) / np.maximum(r, 1e-9), 1)[:, None]
        self.add(v, t, np.where(inside[t].any(1), inner, pid), np.stack([u, w], 1))

    def done(self, height, ped, rmax=.30):
        """Фигура собрана в своих размерах — увеличить её до высоты height от верха постамента (подол при этом не шире rmax) и поставить на постамент ped.
        В словаре: V, T, N, par, pid и k — во сколько раз фигура увеличена (обратно — fig(p, 1 / k))."""
        V = np.concatenate(self.V)
        k = (height - TOP) / (V[:, 2].max() - TOP)
        V = fig(V, k)
        r = np.hypot(V[:, 0], V[:, 1]); low_ = smooth(TOP + .30 - V[:, 2], 0, .12)
        V[:, :2] *= (1 - low_ * (1 - np.where(r > rmax, (rmax + (r - rmax) * .25) / np.maximum(r, 1e-9), 1)))[:, None]
        self.add(*pedestal(), ped)
        V, T = np.concatenate([V, self.V[-1]]), np.concatenate(self.T)
        log('тяжёлая модель: треугольников', len(T), 'увеличение', round(float(k), 4))
        return {'V': V, 'T': T, 'N': np.concatenate(self.N), 'par': np.concatenate(self.P), 'pid': np.concatenate(self.I), 'k': np.array(k)}


def cape_edge(C):
    """Развёртка накидки для каймы: дальность до края (передние кромки и низ) и путь вдоль него. C — результат cape."""
    cols = int(C['cols']); G0 = C['V0'].reshape(-1, cols, 3); rows = len(G0)
    seg = np.linalg.norm(np.diff(G0, axis=1), axis=2)
    left = np.concatenate([np.zeros((rows, 1)), np.cumsum(seg, 1)], 1); right = left[:, -1:] - left
    down = np.concatenate([np.zeros((1, cols)), np.cumsum(np.linalg.norm(np.diff(G0, axis=0), axis=2), 0)], 0)
    hem = down[-1:] - down
    edge = np.minimum(np.minimum(left, right), hem)
    return edge.reshape(-1), np.where(hem < np.minimum(left, right), left, down).reshape(-1)


def chest_ribbon(g, field, a, b, sag=.042, w=.015, hh=.0055):
    """Лента на груди между точками a и b (застёжки): провисает на sag, лежит на поверхности поля field (ищется спереди), полуширина w, высота hh.
    Возвращает V, T и развёртку (поперёк, вдоль)."""
    tt = np.linspace(.03, .97, 56)[:, None]
    path = a * (1 - tt) + b * tt + np.array([0, 0, -sag]) * 4 * tt * (1 - tt)
    ys = np.arange(.25, -.05, -.0015)
    f = g.at(field, np.stack([np.repeat(path[:, 0], len(ys)), np.tile(ys, len(path)), np.repeat(path[:, 2], len(ys))], 1)).reshape(len(path), -1)
    path[:, 1] = ys[np.maximum((f < .002).argmax(1) - 1, 0)]         # спереди до первой встречи с камнем
    for _ in range(6):
        path[1:-1] = .25 * path[:-2] + .5 * path[1:-1] + .25 * path[2:]
    nrm = g.grad(field, path, .012)
    for _ in range(6):
        nrm[1:-1] = unit(.25 * nrm[:-2] + .5 * nrm[1:-1] + .25 * nrm[2:])
    sec = lambda i: np.array([(-w, -.006), (-w, hh - .0012), (-w + .0012, hh), (w - .0012, hh), (w, hh - .0012), (w, -.006)])
    return sweep(path, nrm, sec)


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
def hair_flow(P, yb, r=.065, sway=.010):
    """Координата поперёк прядей (в единицах статуи): от пробора волосы идут в стороны и вниз, от точки yb на темени — веером назад.
    Борозды и волны — линии, где она постоянна."""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    u = np.where(y > yb, y - yb, -np.arctan2(yb - y, np.abs(x) + 1e-9) * r)
    return u + sway * np.sin(z * 16 + 1.1 * np.tanh(x / .02))


def hair_shell(parts, top, eye, ear, neck, yc=.018, open_w=.052, peak=.035, skull=.009, mass=.028, over_ear=0, tip=.045, lock=.036, edge=.008, throat=-.006,
               band=None, lam=.052, wave=(.003, .0055), h=.0015, fill=0):
    """Волосы одной цельной оболочкой, как в камне: лежат на голове, от ушей вниз становятся толще и закрывают шею сзади и с боков,
    ниже основания шеи сходят на нет (там их закрывает накидка). Лицо, шея и грудь спереди открыты; по краям лица — две широкие пряди до ключиц.
    parts — замкнутые сетки (V, T), на которые ложатся волосы: тело и одежда. top — макушка, eye — высота глаз, ear — точка уха,
    neck — высота основания шеи, yc — середина головы. open_w — полуширина открытого лица на уровне глаз, peak — на сколько ниже макушки
    вершина пробора надо лбом, skull и mass — толщина на черепе и у шеи, tip — на сколько ниже основания шеи кончаются передние пряди,
    lock — их ширина у шеи, throat — насколько вырез у шеи у́же open_w (меньше полуширины шеи — пряди лежат на ней без щели), edge — ширина кромки, на которой оболочка сходит на нет (край волос лежит на коже, без стенки и щели),
    band = (низ, верх, толщина) — под обручем короны оболочка не толще заданного. lam — шаг мягких волн, wave — их размах на черепе и у шеи.
    fill — щели у́же двух fill между кромкой волос и лицом залиты камнем: вблизи там не должно быть чёрной прорези.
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
    zb, zp = eye - .005, top - peak
    tt = (Z - zb) / (zp - zb)
    W = np.where(tt > 0, open_w * (1 - np.clip(tt, 0, 1) ** 1.6) - 2.0 * np.maximum(Z - zp, 0),
                 np.interp(Z, [neck - .08, neck - .03, neck + .03, eye], [open_w + .004, open_w - .004, open_w + throat, open_w]))
    m = np.maximum(ax - W, (ey + .02) - Y)                          # лицо, шея и грудь спереди открыты
    m = np.minimum(m, np.interp(Z, [neck - .05, neck, neck + .035, neck + .07], [open_w + lock, open_w - .006 + lock, max(ex, open_w + lock), ex + .03]) - ax)   # на плечи не расползаются
    th = th * smooth(m, 0, edge)
    amp = np.minimum(wave[0] + (wave[1] - wave[0]) * sn, th * .35) * smooth(Z, neck - .005, neck + .04)      # волны не выше самой оболочки; под накидкой их нет — она ляжет ровно
    if band:
        inb = smooth(Z, band[0] - .008, band[0]) * (1 - smooth(Z, band[1], band[1] + .008))
        th = th - inb * np.maximum(th - band[2], 0); amp = amp * (1 - .7 * inb)
    yb = yc - .03
    P = np.stack(np.broadcast_arrays(X, Y, Z), -1)
    u = hair_flow(P, yb)
    del P
    f = d - th - amp * np.cos(2 * np.pi * (u + np.pi / 2 * .065) / lam)
    f = np.maximum(f, -m)
    f = np.maximum(f, -(d + .005))                                  # в толщу головы не уходят
    f = np.maximum(f, .002 - th)                                    # где оболочка сошла на нет, её нет вовсе
    f = f + .003 * np.exp(-(X / .006) ** 2) * smooth(Z, zp - .015, zp) * smooth(Y, yb, yb + .02)      # пробор
    if fill:
        r, H = fill / h, f < 0
        U = H | occ
        extra = (edt(edt(~U) <= r) > r) & ~U & (edt(~H) <= r + 1) & (Z > neck + .02) & (Y > ey - .02)      # только у кромки: глаза, губы и шея прежние
        low_ = edt(~(extra | H)) <= 2.5                                # и чуть вглубь щеки, чтобы заливка не висела плёнкой
        E = extra | (low_ & occ & (edt(~extra) <= 3))
        f = np.minimum(f, g.sdf(E, blur=1.0))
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


def sun_sign(u, v, R, boss=.35, rays=8, width=.20, wave=.085):
    """Знак набора — солнце: лучи от умбона, прямые и волнистые через один. u, v — место на щите от середины знака (v — вверх), R — длина луча от середины,
    boss — радиус умбона в долях R (под ним знака нет), width — полуширина луча у основания в долях R, wave — размах волны.
    Возвращает высоту 0…1: гребень луча — 1, к краям полого вниз. Бронза — там, где высота больше половины."""
    u, v = np.asarray(u, float), np.asarray(v, float)
    rho = np.hypot(u, v); a = np.arctan2(u, v)                       # 0 — вверх
    sec = 2 * np.pi / rays
    k = np.round(a / sec); da = a - k * sec
    t = np.clip((rho / R - boss) / (1 - boss), 0, 1)                 # 0 у умбона, 1 на конце луча
    side = rho * np.sin(da) / R
    side = side - np.where(k % 2 != 0, wave * np.sin(2 * np.pi * 1.15 * t) * (.35 + .65 * t), 0)      # волнистый луч — пламя
    w = width * (1 - t) ** .8 + .035
    hgt = np.clip(1 - np.abs(side) / w, 0, 1) ** .7
    return hgt * (rho > boss * R * .96) * (rho < R) * smooth(1 - t, 0, .08)


# ---------- спина: крупные знаки и каймы ----------
# Свою фигуру игрок видит сзади и сверху, ростом около сантиметра: на экране в клетке 120 точек. Поэтому здесь всё крупное: золото шире 0,008,
# под ним утопленное тёмное поле — на светлом камне золото без него не видно. Знаки заданы расстоянием до края d (внутри минус).
GROUND = .30                       # насколько темнее поле под золотом


def seg2(x, y, a, b, r0, r1=None):
    """Отрезок a—b с круглыми концами: расстояние до края; r0, r1 — полуширина у концов."""
    r1 = r0 if r1 is None else r1
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = np.clip(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(x - a[0] - t * dx, y - a[1] - t * dy) - (r0 + (r1 - r0) * t)


def path2(x, y, pts):
    """Гладкий мазок по точкам (x, y, полуширина)."""
    from scipy.interpolate import CubicSpline
    pts = np.asarray(pts, float); q = CubicSpline(np.arange(len(pts)), pts)(np.linspace(0, len(pts) - 1, (len(pts) - 1) * 6 + 1))
    d = np.full(np.shape(x), 9.)
    for a, b in zip(q[:-1], q[1:]):
        d = np.minimum(d, seg2(x, y, a[:2], b[:2], a[2], b[2]))
    return d


def emboss(d, w):
    """Выпуклый знак по расстоянию до края d: край скруглён на ширину w. Возвращает высоту 0…1."""
    t = np.clip(-d / w, 0, 1)
    return np.sqrt(np.clip(1 - (1 - t) ** 2, 0, 1))


def horseshoe_sign(x, y, r):
    """Знак рыцаря — подкова концами вверх: книзу шире, на концах шипы наружу, шесть дырок под гвозди. По шипам и прямым ветвям её узнают издали, дуга без них — буква «С».
    r — половина высоты, середина знака в начале."""
    x, y = np.abs(x) / r, y / r
    d = path2(x, y, [(-.10, -.745, .225), (.10, -.745, .225), (.47, -.56, .220), (.66, -.17, .200), (.62, .27, .175), (.46, .66, .150)])
    d = np.minimum(d, seg2(x, y, (.42, .76), (.60, .76), .115))
    for a, b in ((.24, -.735), (.60, -.40), (.655, .03)):
        d = np.maximum(d, .052 - np.hypot(x - a, y - b))
    return d * r


def crown_sign(x, y, r):
    """Знак короля — корона о трёх зубцах с шариками. r — половина ширины, середина знака в начале."""
    x, y = np.abs(x) / r, y / r
    d = np.maximum(np.abs(y + .58) - .17, x - .80)                   # обод
    d = np.minimum(d, seg2(x, y, (0, -.35), (0, .52), .30, .08))      # средний зубец
    d = np.minimum(d, seg2(x, y, (.55, -.35), (.86, .34), .26, .07))  # боковые
    d = np.minimum(d, np.maximum(np.abs(y + .30) - .16, x - .74))
    d = np.minimum(d, np.hypot(x, y - .72) - .17)
    return np.minimum(d, np.hypot(x - .92, y - .50) - .15) * r


def rose_sign(u, v, R):
    """Знак королевы — роза: пять лепестков сердечком, между ними чашелистики, внутри малый венчик вразбежку и сердцевина. R — радиус. Высота 0…1; между частями — канавки."""
    x, y = u / R, v / R; rho, a, sec = np.hypot(x, y), np.arctan2(x, y), 2 * np.pi / 5

    def ray(turn):                                                   # место в своём лепестке: поперёк, вдоль и до соседнего
        da = (a / sec + turn - np.round(a / sec + turn)) * sec
        return rho * np.sin(da), rho * np.cos(da), rho * np.sin(sec / 2 - np.abs(da))
    p, q, _ = ray(.5); out = .6 * emboss(seg2(p, q, (0, .5), (0, .96), .12, .012), .06)
    p, q, s = ray(0); d = np.maximum(np.maximum(np.hypot(p / 1.14, q - .60) - .37, .11 - np.hypot(p, q - 1.04)), .030 - s)
    out = np.where(d < 0, emboss(d, .11) * (.95 - .40 * smooth(-d, .10, .28)), out * (d > .035))
    p, q, s = ray(.5); d = np.maximum(np.hypot(p / 1.12, q - .315) - .175, .024 - s)
    out = np.where(d < 0, emboss(d, .07) * (1 - .35 * smooth(-d, .06, .14)), out * (d > .035))
    d = rho - .135
    return np.where(d < 0, emboss(d, .09), out * (d > .030))


class Back:
    """Спина плаща по точкам карты. C — плащ из cape, P — точки в размерах сборки, on — какие из них на плаще.
    Место меряется по ровному цилиндру, а не по складкам: со спины знаки стоят прямо и не сплющены на стенках складок.
    q — поперёк (−1…1 между боковыми кромками, 0 — середина спины, плюс — вправо для того, кто смотрит на спину), z — высота, hem — высота над низом,
    side — путь до ближней боковой кромки, v — z с поправкой на складки, для крупных знаков, x — вправо по прямой: большой круглый знак по нему и со спины круглый. Знаки кладут put, sink, stripe, border; clear — где прежнюю резьбу убрать."""

    def __init__(self, C, P, on, c0=(0, -.012)):
        self.on = on; Q = P[on]; cols = int(C['cols']); G = np.asarray(C['V'], float).reshape(-1, cols, 3)
        polar = lambda X: (np.arctan2(X[..., 0] - c0[0], -(X[..., 1] - c0[1])), np.hypot(X[..., 0] - c0[0], X[..., 1] - c0[1]))
        a, r = polar(G); zs = np.linspace(G[..., 2].min(), G[:, cols // 2, 2].max(), 120)
        by = lambda f: np.interp(zs, G[::-1, cols // 2, 2], f[::-1])
        edge = np.interp(zs, G[::-1, 0, 2], np.abs(a[::-1, 0]))
        mean = by(r[:, cols // 5:-(cols // 5)].mean(1))
        self.phi, rq = polar(Q); a, b = jag(Q); self.phi = self.phi + a / np.maximum(rq, .05); self.x = Q[:, 0] + a; self.z = Q[:, 2] + b; self.hem = self.z - TOP - .014
        # v — высота для крупных знаков: гребень складки ближе к зрителю и сверху кажется ниже, впадина — выше; поправка небольшая: с большой знак ровнее с места игрока, но вблизи идёт волной
        x_, z_ = self.x / .2, (self.z - 1) / .4; A = np.stack([np.ones(len(Q)), x_, z_, x_ * x_, z_ * z_, x_ * z_, z_ ** 3, x_ * x_ * z_, x_ ** 4], 1)
        k = (np.abs(self.x) < .20) & (Q[:, 1] < c0[1]) & (self.hem > .06); out = -Q[:, 1]
        self.v = self.z - .3 * np.clip(out - A @ np.linalg.lstsq(A[k], out[k], rcond=None)[0], -.03, .03) * (Q[:, 1] < c0[1])
        self.lim = np.interp(self.z, zs, edge); self.rm = np.interp(self.z, zs, mean)
        self.q = self.phi / self.lim; self.side = (self.lim - np.abs(self.phi)) * rq
        self.h, self.gold, self.dark, self.flat = np.zeros((4, len(Q))); self.clear = np.zeros(len(Q), bool)

    def across(self, q0=0):
        """Путь поперёк от линии q0 (она идёт вниз вместе с тканью)."""
        return (self.phi - q0 * self.lim) * self.rm

    def put(self, hgt, gold, high=.0042, where=True):
        """Положить знак: hgt — высота 0…1, gold — доля золота."""
        self.h = np.where(where & (hgt > 0), np.maximum(self.h, hgt * (high + .003) - .003), self.h); self.gold = np.where(where, np.maximum(self.gold, gold), self.gold)

    def sink(self, field, deep=.0022):
        """Утопить и затемнить поле (0…1) под знаком; кромка поля — ступенька."""
        self.h = self.h - deep * field; self.dark = np.maximum(self.dark, field)

    def sign(self, d, high=.0050, round_=.0055, fold=.65):
        """Золотой знак по расстоянию до края d: вокруг него тень, складка под ним разглажена на fold."""
        self.put(emboss(d, round_), smooth(-d, 0, .0012), high)
        self.dark = np.maximum(self.dark, .45 * smooth(.010 - d, 0, .010)); self.flat = np.maximum(self.flat, fold * smooth(.010 - d, 0, .010))

    def stripe(self, t, w, high=.0040, where=True):
        """Золотой валик: t — расстояние от его оси, w — полуширина."""
        self.put(bump(t, w), smooth(bump(t, w), .25, .6), high, where)

    def border(self, t, s, half, fill, where=True, rail=.0052, rest=.62):
        """Кайма: два золотых валика по краям, между ними утопленное поле с узором fill(s, t) → высота 0…1. rest — сколько старой бронзы в поле: вблизи узор читается
        рельефом и грязью в ямках, а издали кайма — одна тёплая полоса; с тёмным полем мелкий узор на складках рябит."""
        ins = where & (np.abs(t) < half)
        k = ins * smooth(half - np.abs(t), 0, .003); self.sink(k); self.gold = np.maximum(self.gold, rest * k)
        f = np.zeros(len(t)); f[ins] = fill(s[ins], t[ins])
        self.put(f, smooth(f, .25, .55), .0046, ins)
        for k in (-1, 1):
            self.stripe(t - k * half, rail, .0046, where & (np.abs(t) < half + rail))

    def lay(self, h, br, tone):
        """Перенести на карту фигуры: высоту, золото и tone для tint (1 — тёмное поле, −1 — золото)."""
        h[self.on] = np.where(self.clear, 0, h[self.on]) + self.h
        br[self.on] = np.maximum(np.where(self.clear, 0, br[self.on]), self.gold)
        tone[self.on] = self.dark * (1 - smooth(self.gold, .2, .6)) - self.gold
        w, u, v, s = np.zeros((4, len(h))); w[self.on], u[self.on], v[self.on] = self.flat, self.x, self.z; s[self.on] = self.h * (np.maximum(self.gold, self.dark) > 0)
        return [(w, u, v, s)]


def jag(P, amp=.0085):
    """Рука резчика: место, по которому кладут знак, чуть гуляет — края и каймы выходят неровными. P — точки, amp — размах. Возвращает сдвиг поперёк и вверх."""
    return [(fbm(P, 42, 3, s, .6) - .5) * amp for s in (71, 72)]


IRON = .60                         # насколько складки разглажены под крупным знаком: 1 — ровный лист, 0 — складка режет знак пополам


def iron(G, flats, k=IRON):
    """Приглушить складки под крупным знаком: он вырезан по ткани, складка идёт сквозь него, но не режет его пополам. flats — список (вес 0…1, место поперёк, место вдоль, высота знаков для bake_maps):
    нормали там тянутся к ровной поверхности. Сама форма прежняя."""
    N = G['N'].astype(np.float64).copy(); k_ = k
    for w, u, v, *_ in flats:
        m = np.flatnonzero((w > 0) & G['hit']); u, v, w = u[m], v[m], w[m]; k = w > .4
        A = np.stack([np.ones(len(m)), u, v, u * u, v * v, u * v], 1)
        M = unit(A @ np.linalg.lstsq(A[k], N[m][k], rcond=None)[0]); w = k_ * w[:, None]; N[m] = unit(N[m] * (1 - w) + M * w)
    return {**{k: G[k] for k in G}, 'N': N}


def tint(M, G, tone, flats=(), k=GROUND, keep=.65, deep=.08):
    """Поправить карту тени, бронзы и рёбер под крупный узор, чтобы он был резьбой, а не наклейкой. tone по точкам: 1 — тёмное поле под золотом, −1 — само золото.
    На выступах золото стёрто до камня — пятнами, в углублениях и по краям темнее и грязнее, тень складок проходит сквозь него. В тёмном поле есть капля
    бронзы, невидимая вблизи (порог в js/stone.js — 0,16, заметно с 0,25): издали, где карта уменьшена, поле и мелкие детали сливаются в одно тёплое пятно и не рябят."""
    # keep — сколько тени остаётся под крупным знаком: у складок ткани много, у кованой бляхи поверх лат мало; deep — насколько поле под ним темнее обычного
    mask = G['mask']; d = M['d'].astype(np.float32); P = d[mask]; dark, gold = np.clip(tone, 0, 1), np.clip(-tone, 0, 1)

    def soft(a, s):
        A = np.zeros(mask.shape, np.float32); A[mask] = a
        return blur_map(A, mask, s)[mask]
    m = np.flatnonzero((dark > 0) | (gold > 0)); Q = G['P'][m].astype(np.float64); r, b, e = P[m].T / 255; dk, gd = dark[m], gold[m]
    foot, rim = soft(gold, 1.6)[m] * (1 - gd), smooth(1 - soft(gold, 2.0)[m], .12, .55) * gd      # подножие знака и скат его края
    wide = smooth(soft(gold, 6.0)[m], .35, .75)                      # узкий валик стёрт меньше: издали от него и так остаётся ниточка
    big, small = fbm(Q, 15, 2, 91), fbm(Q, 70, 3, 92, .65)           # где тёрлось чаще и рваный край пятна
    crest, pit = smooth(e, .55, .82), smooth(.50 - e, .02, .22)
    worn = gd * smooth(.62 * crest + 1.3 * (big - .5) + 1.7 * (small - .5) - .3 * pit, .44, .88) * (.45 + .55 * wide)
    soot = np.clip(.8 * pit + .5 * rim + .35 * smooth(big + .5 * (small - .5), .46, .26), 0, 1)
    shine = gd * np.maximum(crest, .75 * smooth(soft(gold, 3.0)[m], .75, .98) * smooth(big + .35 * (small - .5), .22, .62)) * (1 - smooth(worn, .02, .25)) * (1 - soot) * (.4 + .6 * wide)      # где не стёрто и чисто — полировка: издали это тёплый блик
    lift = np.zeros(len(m))
    for w, *_ in flats:
        lift = np.maximum(lift, w[m])
    e = e + (np.clip(e, .39, .59) - e) * lift * (1 - keep) * (gd < .5)
    r = 1 - (1 - r) * (1 - (1 - keep) * lift)                        # складка под знаком видна, но не чёрная
    r = np.where(gd > 0, (r + (1 - (1 - r) * .55 - r) * gd) * (1 - .45 * soot * gd), r * (1 - (k + deep * lift) * dk)) * (1 - .75 * foot) * (1 - .10 * worn)
    b = np.maximum(b, gd * (.60 + .40 * b / .8) * .84 * smooth(b * 255, 18, 60))
    b = np.where(gd > .5, b * (1 - .70 * worn) + (.97 - b) * shine, np.maximum(b, .22 * smooth(dk, .45, .8)))
    e = np.where(gd > 0, e + (np.minimum(e, .62 + .06 * crest) - e) * gd, e - np.maximum(e - .46, 0) * np.minimum(foot * 2.5, 1))
    P[m] = np.stack([r, b, e], 1) * 255
    d[mask] = P
    return {'n': M['n'], 'd': np.round(spread(d, mask)).astype(np.uint8)}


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


def decimate(V, T, tris):
    """Упростить сетку до tris треугольников. Возвращает V, T."""
    bpy = bl_reset()
    o = bl_mesh('m', V, np.asarray(T))
    bl_active(o)
    d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = tris / len(T); d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    v, t = bl_read(o)
    return v, np.asarray(t, np.int32)


def decimate_uv(V, T, tris, keep=None, dense=None, margin=.002, keep_factor=.35, overlap=False):
    """Упростить сетку до tris треугольников и развернуть лоскутами. keep — вес вершин 0…0,9: где больше, там треугольники берегутся;
    dense — во сколько раз плотнее карта в этом месте. overlap — проверить, не лёг ли лоскут сам на себя (обшлаг широкого рукава, край плаща):
    накрытые треугольники вырезаются в свои лоскуты, иначе одно место карты достаётся двум местам фигуры и на одном из них чужой рисунок.
    Возвращает V, T и развёртку по углам треугольников (M × 3 × 2)."""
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
    def covered(U):
        """Треугольники, чьё место на карте занято другим местом фигуры: в их точках карты хозяин — чужой треугольник, далёкий в пространстве."""
        size = 1024
        tri, bar = raster(U, size)
        me_ = np.arange(len(tv)); out = np.zeros(len(tv), bool)
        for w in ((1 / 3, 1 / 3, 1 / 3), (.6, .2, .2), (.2, .6, .2), (.2, .2, .6)):
            w = np.array(w)
            ij = np.clip(np.round((U * w[None, :, None]).sum(1) * size - .5).astype(int), 0, size - 1)
            t = tri[ij[:, 1], ij[:, 0]]; b = bar[ij[:, 1], ij[:, 0]]
            tt = np.where(t >= 0, t, 0)
            far = np.linalg.norm(np.einsum('nk,nkj->nj', b, co[tv[tt]]) - (co[tv] * w[None, :, None]).sum(1), axis=1)
            out |= (t >= 0) & (t != me_) & (b.min(1) > .02) & (far > .008)
        return out
    U = unwrap(chart)
    for _ in range(3):                                              # сплющенные места вырезать в свои лоскуты и развернуть снова
        bad = squashed(U, chart)
        if overlap:
            cov = covered(U)
            if cov.any():
                log('  развёртка: лоскут лёг сам на себя,', int(cov.sum()), 'треугольников — режу отдельно')
            bad = bad | cov
        if not bad.any():
            break
        log('  развёртка: сплющено', int(bad.sum()), 'треугольников — режу отдельно')
        lab = np.where(bad, chart.max() + 1, chart)
        ok = lab[PA] == lab[PB]
        chart = connected_components(coo_matrix((np.ones(ok.sum()), (PA[ok], PB[ok])), shape=(len(tv), len(tv))), directed=False)[1]
        U = unwrap(chart)
    if overlap:
        log('  развёртка: накрытых треугольников осталось', int(covered(U).sum()))
    bad = squashed(U, chart) | (covered(U) if overlap else False)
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


def bake_places(L, H, S, size, names, limit=(.06, .025)):
    """Для каждой точки карты — место на тяжёлой модели: нормаль, часть и развёртка узора. L — лёгкая модель (V, T, UV), H — тяжёлая, S — поле сплошного камня,
    size — сторона карты, names — словарь «название части → номер». Где места не нашлось (залитая щель, выщербина) — промах: нормаль лёгкой модели
    и простой камень. Доли промахов по частям печатаются; выше limit (у одной части, по всей карте) сборка останавливается."""
    g = Grid()
    tri, bar = raster(L['UV'], size)
    mask = tri >= 0
    P = np.einsum('nk,nkj->nj', bar[mask], L['V'][L['T'][tri[mask]]])
    Ng = g.grad(S, P, .004)                                         # нормаль лёгкой модели — по сплошному камню, без граней
    vis = g.at(S, H['V'][H['T']].mean(1)) > -.003                   # спрятанное в толще камня не нужно
    Th = H['T'][vis]; ph = H['pid'][vis]
    log('точек карты', len(P), 'видимых треугольников', len(Th))
    loc, idx, w, hit, _ = ray_bake(H['V'], Th, P, Ng)
    Nh = unit(np.einsum('nk,nkj->nj', w, H['N'][Th[idx]]))
    turn = smooth((Nh * Ng).sum(1), 0, .35)[:, None]                # стенка щели, повёрнутая прочь от лёгкой модели, даёт чёрную заплату — к её нормали
    log('  нормаль повёрнута прочь от лёгкой модели:', int((hit & (turn[:, 0] < .5)).sum()), 'точек')
    N = np.where(hit[:, None], unit(Nh * turn + Ng * (1 - turn)), Ng)
    par = np.einsum('nk,nkj->nj', w, H['par'][Th[idx]])
    pid = ph[idx]                                                   # промах относится к части, которая к нему ближе всех
    # Промах — точка, для которой на тяжёлой модели нет поверхности, обращённой туда же, ни по лучу, ни рядом. Так выглядят залитые щели
    # (между пальцами, под подолом, рукав у тела) и выщербины: там и должен быть простой камень. Чужой слой лучом снаружи взять нельзя.
    name = {v: k for k, v in names.items()}
    log('запекание по частям: точек карты, промахов, доля')
    for i in list(np.unique(pid)) + [None]:
        m = pid == i if i is not None else np.ones(len(pid), bool)
        f = float((~hit[m]).mean())
        log(f'  {name[i] if i is not None else "всего":8s} {int(m.sum()):8d} {int((~hit[m]).sum()):7d} {f:.4f}')
        assert f <= limit[i is None], f'запекание: у части {name.get(i, "всего")} промахов больше допустимого: {f:.4f}'
    return {'mask': mask, 'P': loc.astype(np.float32), 'N': N.astype(np.float32), 'par': par.astype(np.float32), 'pid': pid, 'hit': hit}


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


def stone_solid(H, chips=(), close=.006):
    """Сплошной камень: все части тяжёлой модели вместе, пустоты и щели уже 2·close залиты, из кромки вынуты выщербины chips — (середина, размер).
    Возвращает поле расстояний до него."""
    g = Grid()
    occ = g.filled(g.solid(H['V'], H['T']), close=close)
    for k, (c, r) in enumerate(chips):
        occ = g.chip(occ, c, r, seed=40 + k)
    d = g.sdf(occ)
    exact = g.sdf(occ, H['V'], H['T'])
    far = np.abs(d - exact) > .004                                  # у выщербин и залитых щелей поверхность уже не та, что у тяжёлой модели
    return {'d': np.where(far, d, exact)}


def stone_marks(P, N, cur, part, seed, cracks=3, chips=3):
    """Следы времени на одной части (part — отметка её точек): тонкие трещины и сколы на кромках. P, N — места и нормали, cur — выпуклость.
    Возвращает добавку к высоте резьбы (минус — вглубь). Вмятин и волны не даёт."""
    rng = np.random.default_rng(seed)
    h = np.zeros(len(P))
    idx = np.flatnonzero(part)
    if not len(idx):
        return h
    Q, out = P[idx], np.zeros(len(idx))
    for k in range(cracks):                                         # трещина — след неровной плоскости, уходящей вглубь камня
        i = rng.integers(len(Q)); c, n = Q[i], unit(N[idx[i]])
        a = unit(np.cross(n, unit(rng.normal(size=3) + [0, 0, 1.2 * rng.choice([-1, 1])])))      # чаще наискось сверху вниз
        m = np.cross(n, a); L = rng.uniform(.09, .17)
        d = Q - c
        s = d @ m + (fbm(Q, 9, 2, seed + 3 * k) - .5) * .05 + (fbm(Q, 45, 2, seed + 3 * k + 1) - .5) * .007
        t = (d @ np.cross(m, n)) / L
        w = .0012 * np.clip(1 - t * t, 0, 1) ** .7 * (np.abs(d @ n) < .05)       # к концам сходит на нет; сквозь фигуру на другую сторону не идёт
        out -= .0017 * np.clip(1 - np.abs(s) / np.maximum(w, 1e-9), 0, 1) * (w > 0)
    edge = np.flatnonzero(cur[idx] > 1.0)                           # сколы — только на кромках: плоский срез поперёк ребра
    got = []
    for _ in range(60 * chips):
        if len(got) == chips or not len(edge):
            break
        i = edge[rng.integers(len(edge))]
        if all(np.linalg.norm(Q[i] - Q[j]) > .10 for j in got):
            got.append(i)
    for k, i in enumerate(got):
        c, n = Q[i], unit(unit(N[idx[i]]) + rng.normal(size=3) * .25)
        r = rng.uniform(.009, .014); deep = rng.uniform(.0016, .0028)
        d = Q - c
        u = unit(np.cross(n, unit(rng.normal(size=3)))); a = d @ u                                 # скол вытянут и с рваным краем: круглый похож на дырку
        far = np.sqrt(np.maximum((d * d).sum(1) - a * a, 0) + (a / rng.uniform(1.6, 2.4)) ** 2) * (.55 + .95 * fbm(Q, 75, 3, seed + 90 + k))
        cut = (d @ n + deep * (.5 + 1.0 * fbm(Q, 70, 2, seed + 50 + k))) * smooth(r - far, 0, r * .6)
        out -= np.clip(cut, 0, .0036)
    h[idx] = out
    return h


def bake_maps(G, S, h, br, calm, ped, skin, bright, hair, worn=(), face=None, seed=7, blend=.006, lone=None, signs=None):
    """Карты по точкам bake_places: нормали с резьбой и следами камня (оси игры); тень в складках, бронза, рёбра и ямки.
    h — высота резьбы (в единицах статуи), br — доля бронзы, calm — спокойствие камня (1 — гладко, как кожа; 0 — весь мелкий рельеф).
    Отметки точек: ped — постамент (резец, сколы на рёбрах), skin — кожа (светлее, без стёртых рёбер и следов времени), bright — сплошная светлая бронза,
    hair — без пор и трещин; worn — список отметок частей (платье, рукава, накидка…), на каждую ложатся 2–3 тонкие трещины и 2–3 скола на кромках;
    lone — поле тела без руки с оружием: постамент темнеет только от него, иначе под поднятым посохом остаётся чёрное пятно.
    signs — высота крупных знаков и кайм, уже вошедшая в h: широкая тень вокруг них не считается — она размывается по карте и рвётся на границах лоскутов
    острыми гранями; подножие знака темнит tint.
    face — лицо: полки, глядящие вверх (нижняя губа, веки), приглушены, иначе свет сверху рисует на них белую черту.
    Возвращает n (нормали) и d, обе uint8, строка 0 — низ карты. В d: R — тень; G — бронза от 0,16 и выше (светлая — от 0,86), на коже ровно 0,10
    (по этой метке js/stone.js вдвое ослабляет зерно), на остальном камне 0; B — рёбра выше 0,5 и ямки ниже."""
    g = Grid()
    mask, hit = G['mask'], G['hit']
    P, N = G['P'].astype(np.float64), G['N'].astype(np.float64)
    h, br = np.where(hit, h, 0), np.where(hit, br, 0)               # промах: простой камень без узора
    if face is not None:
        N = N.copy(); up = N[face, 2]
        N[face, 2] = np.where(up > .12, .12 + (up - .12) * .3, up); N[face] = unit(N[face])
    # край волос лежит на коже: в стыке ни чёрной тени, ни светлой кромки
    from scipy.spatial import cKDTree
    seam = np.zeros(len(P))
    if hair.any() and skin.any():
        seam[hair] = smooth(blend - cKDTree(P[skin]).query(P[hair], distance_upper_bound=blend + .001)[0], 0, blend / 2)       # blend — ширина этой полосы
        seam[skin] = smooth(blend - cKDTree(P[hair]).query(P[skin], distance_upper_bound=blend + .001)[0], 0, blend / 2)
    lump, chis, pore, crack = stone_relief(P, seed=seed)
    cur = curvature(g, S, P)
    rough = 1 - calm
    chip = -smooth(cur, .55, 1.1) * smooth(fbm(P, 38, 2, 11), .56, .7) * .004 * ped           # сколы на рёбрах — только у постамента
    for k, part in enumerate(worn):
        h = h + stone_marks(P, N, cur, part & hit & ~skin, seed + 100 + 31 * k)
    h = h + lump * rough * (1 + .8 * ped) + chis * np.where(ped, 1.6, .3 * rough) + (pore * (.4 + .9 * ped) + crack * (.55 + .45 * ped)) * rough * ~hair + chip

    def full(a):
        A = np.zeros(mask.shape + a.shape[1:], np.float32); A[mask] = a
        return A
    hm = full(h)
    if seam.any():                                                  # и ступенька края сглажена: её стенка не ловит ни свет, ни тень
        w = blur_map(full(seam), mask, 2.0)[mask][:, None]
        N = unit(N * (1 - w) + np.stack([blur_map(full(N[:, i]), mask, 4.0)[mask] for i in range(3)], 1) * w)
    Nc = carve(full(P), full(N), hm, mask)
    ao = ambient(g, S, P, N)
    if lone is not None:
        ao[ped] = ambient(g, lone, P[ped], N[ped])
    fine = (hm - blur_map(hm, mask, 2.5))[mask]                    # мелкий рельеф: выступ — плюс
    hw = hm if signs is None else full(h - np.where(hit, signs, 0))
    wide = (hw - blur_map(hw, mask, 9.0))[mask]
    cav = np.clip(1 - .55 * smooth(-wide, .0002, .0018), 0, 1)
    ao = np.clip(ao, 0, 1) ** 1.1 * cav
    ao = np.where(skin, 1 - (1 - ao) * .55, ao)                     # лицо и кисти светлее: тень под короной и волосами их не глушит
    ao = np.where(bright, 1 - (1 - ao) * .6, ao)
    ao = 1 - (1 - ao) * (1 - .7 * seam)
    ao = np.where(ao < .5, .36 + ao * .28, ao)                       # глухая щель (подмышка, под воротом) — тёмная, но не чёрная дыра: её края идут по клеткам поля
    if ped.any():
        zt = P[ped][:, 2].max()
        ao = ao * (1 - .28 * ped * smooth(P[:, 2], zt - .010, zt - .003))    # верхняя площадка постамента темнее: сверху это самое большое пятно, фигура должна от неё отделяться
    edge = np.clip(.5 + .30 * np.clip(cur, -1.6, 1.6) + fine / .0022 * .5, 0, 1)
    edge = np.where(skin, .5, edge)                                 # на коже ни стёртых рёбер, ни ямок: веки и пальцы не белеют
    edge = np.where(hair, .5 + (edge - .5) * np.where(edge > .5, .4, 1) * (1 - seam), edge)      # на волосах стёртые рёбра слабее: пряди не белеют
    wear = .55 + .45 * smooth(fbm(P, 22, 3, 13), .3, .7)            # бронза стёрта пятнами, держится на выступах
    bronze = np.clip(br * wear * (.55 + .45 * smooth(edge, .4, .7)), 0, .8) * smooth(ao, .15, .5)
    bronze = np.where(bright, 1, bronze)                            # светлая бронза сплошь (корона): по ней фигуру узнают издали
    # край бронзы мягкий там, где он обрезан границей частей или промахом (иначе при увеличении карты идёт лесенкой); гребни узора — в полную силу
    pm = np.full(mask.shape, -1, np.int16); pm[mask] = np.where(hit, G['pid'], -2)
    bnd = np.zeros(mask.shape, bool)
    for ax in (0, 1):
        for s in (1, -1):
            bnd |= mask & np.roll(mask, s, ax) & (pm != np.roll(pm, s, ax))
    wb = np.clip(blur_map(bnd.astype(np.float32), mask, 2.5)[mask] * 5, 0, 1)
    bronze = bronze + (blur_map(full(np.where(skin, 0, bronze)), mask, 2.0)[mask] - bronze) * wb
    bronze = np.where(skin, .10, bronze)                            # метка кожи
    A = full(Nc[mask][:, [0, 2, 1]] * [1, 1, -1]) * .5 + .5         # оси игры: y вверх
    A = spread(A, mask)
    Dm = spread(full(np.stack([ao, bronze, edge], 1)), mask)
    return {'n': np.round(A * 255).astype(np.uint8), 'd': np.round(np.clip(Dm, 0, 1) * 255).astype(np.uint8)}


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
    seeds = np.array(far(up, count - 4) + far(down, 4) if len(down) else far(up, count))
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


# ---------- рука, которая бьёт ----------
def side(H, m):
    """Часть тяжёлой модели: треугольники m."""
    return {**H, 'T': H['T'][m], 'pid': H['pid'][m]}


def arm_mask(H, B, sides, sleeve, skin, k=1):
    """Треугольники рук sides ('R' или 'LR') тяжёлой модели H: рукав — цельными кусками сетки по стороне, тело (части skin) — по весам основы B. k — увеличение H."""
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    V, T, pid = H['V'], H['T'], H['pid']; n = len(V)
    c = connected_components(coo_matrix((np.ones(T.size, np.int8), (T.ravel(), np.roll(T, 1, 1).ravel())), shape=(n, n)), directed=False)[1][T[:, 0]]
    m = pid == sleeve; mid = V[T].mean(1)
    x = np.bincount(c[m], mid[m, 0], c.max() + 1) / np.maximum(np.bincount(c[m], minlength=c.max() + 1), 1)      # кусок рукава: справа плюс, слева минус, остальное — ноль
    out = np.zeros(len(T), bool)
    for s, sg in (('L', -1), ('R', 1)):
        if s in sides:
            out |= x[c] * sg > 0
    s = np.isin(pid, skin); w = sum(B['w_arm' + q] + B['w_hand' + q] for q in sides)
    out[s] |= w[cKDTree(B['V']).query(fig(mid[s], 1 / k), workers=3)[1]] > .5
    return out


def near_arm(P, C, E, top):
    """Веса ткани над рукой (плечо C, локоть E): чем ближе к руке, тем больше идёт за ней, но не больше top; к шее и к спине сходит на нет."""
    d = E - C; t = np.clip((P - C) @ d / (d @ d), -.1, 1.2)
    r = np.linalg.norm(P - C - t[:, None] * d, axis=1)
    w = top * (1 - smooth(r, .07, .16)) * smooth(P[:, 0], C[0] - .06, C[0] + .01)
    return np.stack([w, 0 * w, 0 * w], 1)


ROBE = ['yaw', 'pitch', 'hy', 'hp', 'a0', 'a1', 'a2']       # суставы фигуры в длинной одежде: торс вбок и назад, голова вбок и вверх, рука


def robe_weights(P, k, arm, waist, neck, chin, fore=.5):
    """Веса ожившей фигуры в длинной одежде по суставам ROBE: P — точки, k — часть (0 — тело, 1 — рука), arm — веса руки. Торс поворачивается не в одном месте, а по всей юбке
    (waist — от и до по высоте), иначе плащ ломается на талии, голова — над воротом (neck); граница головы наклонная, fore — насколько: подбородок идёт за головой целиком, затылок — от шеи. Ниже chin голова ничего за собой не тянет: у слона там книга."""
    w = np.zeros((len(P), 4)); w[:, :2] = 1 if k else smooth(P[:, 2], *waist)[:, None]
    if not k:
        w[:, 2:] = (smooth(P[:, 2] + fore * P[:, 1], *neck) * smooth(P[:, 2], *chin))[:, None]
    return np.concatenate([w, arm], 1)


def robe_arm(B, k, L, S, arm_weights, waist, neck, nape, eye, brow, joints, tips, shards, tris, axes=None, more=(), chin=None):
    """То, чего ждёт write_statue от ожившей фигуры в длинной одежде. Высоты и точки — в размерах сборки, k — увеличение: waist, neck — см. robe_weights, nape — сустав шеи,
    eye — (сдвиг от середины глаза вперёд, радиус), brow — (высота, радиус) венца, с которого сыплется пыль, more — ещё точки пыли; joints и tips уже в размерах статуи."""
    at = lambda q: fig(np.asarray(q, float), k); zs = lambda q: tuple(float(at([0, 0, z])[2]) for z in q); x, up = (1, 0, 0), (0, 0, 1); wa, ne, ch = zs(waist), zs(neck), zs(chin or (neck[0] - .09, neck[0] - .05))
    dust = [at(B['j_upperarm01.' + s] + [0, 0, .06]) for s in 'LR'] * 2 + [at([np.sin(t) * brow[1], np.cos(t) * brow[1] + B['j_headtop'][1], brow[0]]) for t in np.arange(8) / 8 * 2 * np.pi]
    mid = at([0, B['j_root'][1] * .5, waist[1] - .12])
    return {'mov': L['mov'], 'S': [S['body'], S['arm']], 'shards': shards, 'tris': tris, 'weights': lambda P, i: robe_weights(P, i, arm_weights(P, bool(i)), wa, ne, ch), 'names': ROBE,
            'joints': [mid, mid, at(nape), at(nape), *joints], 'axes': [up, x, up, x, *(axes or [x] * 3)], 'tips': tips, 'tipw': [1, 1, 0, 0, 1, 1, 1],
            'eyes': [(at(B['j_eye.' + s] + [0, eye[0], -.001]), eye[1] * k) for s in 'LR'], 'shed': dust + [at(q) for q in more]}


def ball(c, r, h=.002):
    """Шар: заглушка у сустава, чтобы под поднятой рукой не было дыры."""
    v, t = sdf_mesh(lambda p: np.linalg.norm(p, axis=1) - r, (-r - .01,) * 3, (r + .01,) * 3, h)
    return v + c, t


def split_heavy(H, mov, extra=()):
    """Отрезать подвижную часть: mov — отметка треугольников. Где разрез прошёл по сетке (рука от туловища), обе стороны закрываются крышкой, иначе
    объём не посчитать. extra — добавки к подвижной части: (V, T, номер части), например шар плеча."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    V, T, N, par, pid, mov = H['V'], H['T'], H['N'], H['par'], H['pid'], np.asarray(mov, bool).copy()
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]).astype(np.int64); em = np.tile(mov, 3); n = len(V)
    key = E[:, 0] * n + E[:, 1]; back = E[:, 1] * n + E[:, 0]
    cut = E[em & np.isin(back, key[~em])]                           # рёбра подвижной стороны, у которых соседний треугольник — тело
    if len(cut):
        u, i = np.unique(cut, return_inverse=True); i = i.reshape(-1, 2)
        lab = connected_components(coo_matrix((np.ones(len(i)), (i[:, 0], i[:, 1])), shape=(len(u), len(u))), directed=False)[1]
        k = lab.max() + 1; c = np.stack([np.bincount(lab, V[u][:, a], k) / np.bincount(lab, minlength=k) for a in range(3)], 1)
        l = lab[i[:, 0]] + n
        caps = np.stack([cut[:, 1], cut[:, 0], l], 1)
        V = np.concatenate([V, c]); N = np.concatenate([N, np.tile([0, 0, 1.], (k, 1))]); par = np.concatenate([par, np.zeros((k, par.shape[1]))])
        T = np.concatenate([T, caps, caps[:, ::-1]]).astype(np.int32); pid = np.concatenate([pid, np.tile(np.tile(pid, 3)[em & np.isin(back, key[~em])], 2)])
        mov = np.concatenate([mov, np.ones(len(caps), bool), np.zeros(len(caps), bool)])
        log('разрез: краёв', k, 'рёбер', len(cut))
    for v, t, p in extra:
        T = np.concatenate([T, np.asarray(t) + len(V)]).astype(np.int32); V = np.concatenate([V, v]); N = np.concatenate([N, vert_normals(v, np.asarray(t))])
        par = np.concatenate([par, np.zeros((len(v), par.shape[1]))]); pid = np.concatenate([pid, np.full(len(t), p, pid.dtype)]); mov = np.concatenate([mov, np.ones(len(t), bool)])
    return {**H, 'V': V, 'T': T, 'N': N, 'par': par, 'pid': pid, 'mov': mov}


def split_parts(H, prt, extra=()):
    """То же для нескольких подвижных частей: prt — номер части у треугольника (0 — тело), каждая часть граничит только с телом. extra — [(V, T, pid, номер части)]."""
    for k in range(1, int(prt.max()) + 1):
        n = len(H['T']); R = split_heavy(H, prt == k, [e[:3] for e in extra if e[3] == k])
        prt = np.concatenate([prt, np.zeros(len(R['T']) - n, prt.dtype)]); prt[R['mov']] = k; H = R      # крышка со стороны тела остаётся телу
    return {**H, 'mov': prt}


def field_name(k):
    """Имя поля части в solid: 0 — body, 1 — arm (рука с оружием), дальше — p2, p3…"""
    return ('body', 'arm')[k] if k < 2 else f'p{k}'


def split_solid(H, chips=(), close=.0045):
    """Сплошной камень: d — вся фигура (по нему тени в складках), body и arm — тело и рука с оружием порознь, каждая замкнута; остальные подвижные части — p2, p3…"""
    prt = np.asarray(H['mov']).astype(int)
    return {'d': stone_solid(H, chips, close)['d'], **{field_name(k): stone_solid(side(H, prt == k), chips if k == 0 else (), close)['d'] for k in range(prt.max() + 1)}}


def crumbs(V, T, least=1500):
    """Убрать крошки — оторванные кусочки мельче least треугольников решётки: они остаются вдоль разреза и только тратят треугольники и карту."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n = len(V); c = connected_components(coo_matrix((np.ones(T.size, np.int8), (T.ravel(), np.roll(T, 1, 1).ravel())), shape=(n, n)), directed=False)[1]
    k = np.bincount(c[T[:, 0]]); T = T[k[c[T[:, 0]]] >= least]
    used, i = np.unique(T, return_inverse=True)
    log('кусков поверхности', int((k >= least).sum()), 'убрано крошек', int((k < least).sum()))
    return V[used], i.reshape(-1, 3).astype(np.int32)


def split_mesh(S):
    """Поверхности всех частей одной сеткой: V, T, с какой вершины начинается каждая часть после тела и насколько вершина спрятана в камне другой части
    (её видно, только пока фигура движется)."""
    g = Grid(); Vs, Ts, start, k, n = [], [], [], 0, 0
    while field_name(k) in S:
        v, t = crumbs(*g.mesh(S[field_name(k)]))
        if k:
            start.append(n)
        Vs.append(v); Ts.append(t + n); n += len(v); k += 1
    V, T = np.concatenate(Vs), np.concatenate(Ts)
    log('поверхность камня: треугольников', len(T), 'из них по частям', [len(t) for t in Ts])
    return V, T, start, smooth(-g.at(S['d'], V), .006, .014)


def split_who(V, start, v, t):
    """Какой части принадлежат треугольники упрощённой модели (v, t): решает большинство вершин связного куска."""
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    c = connected_components(coo_matrix((np.ones(t.size), (t.ravel(), np.roll(t, 1, 1).ravel())), shape=(len(v), len(v))), directed=False)[1]
    a = np.searchsorted(start, cKDTree(V).query(v, workers=3)[1], side='right'); n = len(start) + 1
    prt = np.bincount(c * n + a, minlength=(c.max() + 1) * n).reshape(-1, n).argmax(1)[c][t[:, 0]]
    log('по частям: треугольников', np.bincount(prt, minlength=n).tolist(), 'кусков', len(np.unique(c)))
    return prt if n > 2 else prt > 0


def split_places(L, H, S, size, names, limit):
    """bake_places для каждой части порознь: луч к руке не должен попасть в плечо под ней."""
    out = {}; lp, hp = np.asarray(L['mov']).astype(int), np.asarray(H['mov']).astype(int)
    for k in range(lp.max() + 1):
        m = lp == k
        G = bake_places({'V': L['V'], 'T': L['T'][m], 'UV': L['UV'][m]}, side(H, hp == k), S[field_name(k)], size, names, limit)
        for q in ('P', 'N', 'par', 'pid', 'hit'):
            a = np.zeros(G['mask'].shape + G[q].shape[1:], G[q].dtype); a[G['mask']] = G[q]
            out[q] = np.where(G['mask'].reshape(G['mask'].shape + (1,) * (a.ndim - 2)), a, out[q]) if q in out else a
        out['mask'] = out['mask'] | G['mask'] if 'mask' in out else G['mask']
    return {'mask': out['mask'], **{q: out[q][out['mask']] for q in ('P', 'N', 'par', 'pid', 'hit')}}


def pack(name, body, parts, maps, shadow=None, bend=None):
    """Файл models/<имя>.bin: длина заголовка (uint32), JSON, затем по кускам — места uint16×3, развёртка uint16×2, номера uint16.
    body и parts: (треугольники M×3×3 в осях статуи, развёртка M×3×2, отметка скола M). maps — имена карт и вид материала, читает js/stone.js.
    shadow — (V, T): грубая сетка для прохода теней, в файле кусок без развёртки: места uint16×3 и номера uint16; в заголовке — поле shadow.
    bend — подвижная рука: {'W': веса углов M×3×n, 'S': веса вершин тени ×n, 'joints': суставы (n), 'axes': их оси, 'tips': [(точка оружия, радиус), …]}; в файле —
    uint8×n на вершину тела, потом тени: первый вес — вместе с плечом, второй — ещё и с локтем, третий — с кистью. Всё — в осях игры.
    Фигура, которая оживает: names — имена суставов от корня к концам (у сустава с осью ('move', x, y, z) не поворот, а сдвиг), tipw — веса точек оружия,
    у обломков пятым — их веса, eyes — [(середина глаза, радиус)], shed — точки, откуда сыплется пыль."""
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
        if bend is not None and 'bend' not in head:                            # тело идёт первым
            w = np.zeros((len(a), bend['W'].shape[2])); w[i] = bend['W'][o].reshape(len(i), -1)
            head['bend'] = w
        return p
    T, U, M = body
    head['body'] = put(T, U, M, np.array([0, .95, 0]))
    weights = head.pop('bend', None)
    for T, U, M, vol, *w in parts:
        P = T.reshape(-1, 3)
        c = (P.min(0) + P.max(0)) / 2
        e = P.max(0) - P.min(0)
        h = put(T, U, M, np.array([c[0], c[2], -c[1]]))
        h['vol'] = round(vol, 6); h['r'] = round(float(np.linalg.norm(e) / 2), 4); h['h'] = round(float(np.sort(e)[0] / 2), 4)
        if w:
            h['w'] = [round(float(x), 2) for x in w[0]]
        head['parts'].append(h)
    if shadow is not None:
        c = np.array([0, .95, 0])
        P = np.stack([shadow[0][:, 0], shadow[0][:, 2], -shadow[0][:, 1]], -1) - c
        assert len(P) < 65536 and np.abs(P).max() < S / 2
        head['shadow'] = {'c': [round(float(x), 5) for x in c], 'v': len(P), 'i': int(shadow[1].size), 'at': len(blob)}
        blob.extend(np.round((P / S + .5) * 65535).astype(np.uint16).tobytes()); blob.extend(np.asarray(shadow[1]).astype(np.uint16).tobytes())
        while len(blob) % 4:
            blob.append(0)
    if bend is not None:
        game = lambda q: [round(float(q[0]), 4), round(float(q[2]), 4), round(float(-q[1]), 4)]
        head['bend'] = {'at': len(blob), 'n': weights.shape[1], 'joints': [game(q) for q in bend['joints']], 'axes': [game(unit(np.asarray(q[-3:], float))) for q in bend['axes']],
                        'tips': [game(q) + [r] for q, r in bend['tips']]}
        if 'names' in bend:
            head['bend'].update(names=bend['names'], move=[int(q[0] == 'move') for q in bend['axes']], tipw=bend['tipw'], eyes=[game(q) + [r] for q, r in bend['eyes']], shed=[game(q) for q in bend['shed']])
            if bend.get('nose') is not None:
                head['bend']['nose'] = [game(q) for q in bend['nose']]
        blob.extend(np.round(np.concatenate([weights, bend['S']]) * 255).astype(np.uint8).tobytes())
        while len(blob) % 4:
            blob.append(0)
    P = body[0].reshape(-1, 3)
    head['scale'] = S; head['height'] = round(float(P[:, 2].max()), 4); head['radius'] = round(float(np.hypot(P[:, 0], P[:, 1]).max()), 4)
    head.update(maps)
    j = json.dumps(head, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    (OUT / f'{name}.bin').write_bytes(struct.pack('<I', len(j)) + j + bytes(blob))
    return head


def trim(V, T):
    """Только те вершины, на которые есть треугольники."""
    used, i = np.unique(T, return_inverse=True)
    return V[used], i.reshape(-1, 3)


def write_maps(name, M, dmap):
    """Две карты фигуры: <имя>-n.webp (нормали) и <имя>-d.webp (тень, бронза, рёбра; сторона dmap). Менялась только резьба или бронза — хватит шагов bake и maps
    с ключом --only: файл .bin (форма, веса, обломки) остаётся прежним."""
    from PIL import Image
    Image.fromarray(M['n'][::-1]).save(OUT / f'{name}-n.webp', quality=92, method=6)
    Image.fromarray(M['d'][::-1]).resize((dmap, dmap), Image.LANCZOS).save(OUT / f'{name}-d.webp', quality=86, method=6)
    log(name, 'карты:', *(f'{(OUT / f"{name}-{k}.webp").stat().st_size / 1024:.0f} КБ' for k in 'nd'))
    return {'ok': np.array(1)}


def write_statue(name, L, M, S, dmap, shards, look=2, shadow=2600, warp=None, arm=None):
    """Файлы для сайта: models/<имя>.bin с обломками и две карты — <имя>-n.webp (нормали) и <имя>-d.webp (тень, бронза, рёбра; сторона dmap).
    L — лёгкая модель, M — карты bake_maps, S — поле сплошного камня, shards — число обломков, look — вид камня в js/stone.js,
    shadow — число треугольников сетки для теней: лёгкая модель, упрощённая ещё и вдавленная внутрь на 0,008, чтобы не давать пятен на самой фигуре;
    warp(P) — последняя поправка размера: сдвигает готовые вершины модели, обломков и тени;
    arm — рука с оружием отдельной замкнутой поверхностью: {'mov': треугольники руки, 'S': (поле тела, поле руки), 'shards': обломков у руки,
    'tris': треугольников тени у руки, 'weights': f(P, рука ли это) → веса ×n (у тела они тоже бывают: ткань на плече идёт за рукой), 'joints', 'axes' (по умолчанию
    вбок), 'tips'}. Тело и рука колются порознь: пересекаясь, они не дали бы закрыть сколы."""
    write_maps(name, M, dmap)
    V, T, UV = L['V'], L['T'], L['UV']
    bend = None
    if arm:
        mv = np.asarray(arm['mov']).astype(int); live = 'names' in arm      # live — фигура оживает: частей больше двух, shards и tris — списки по частям
        n = arm['shards'] if live else [shards - arm['shards'], arm['shards']]; tr = arm['tris'] if live else [shadow - arm['tris'], arm['tris']]
        wt = arm['weights'] if live else lambda P, k: arm['weights'](P, bool(k))
        parts, low_ = [], []
        for k in range(len(n)):
            m = mv == k; q = shatter(V, T[m], UV[m], Grid(), arm['S'][k], n[k]) if n[k] else []
            parts += [(*x, wt(x[0].reshape(-1, 3).astype(float), k).mean(0)) for x in q] if live else q
            low_.append(trim(*decimate(V, T[m], tr[k])))
        parts.sort(key=lambda t: -t[3])
        o = np.cumsum([0] + [len(q[0]) for q in low_])
        sv, st = np.concatenate([q[0] for q in low_]), np.concatenate([q[1] + i for q, i in zip(low_, o)])
        W = np.zeros((len(T), 3, wt(V[:1], 0).shape[1]))
        for k in range(len(n)):
            W[mv == k] = wt(V, k)[T[mv == k]]
        SW = np.concatenate([wt(q[0], k) for k, q in enumerate(low_)])
        fix = warp or (lambda P: P)
        bend = {'W': W, 'S': SW, 'joints': fix(np.array(arm['joints'], float)), 'axes': arm.get('axes') or [(1, 0, 0)] * W.shape[2],
                'tips': list(zip(fix(np.array([q for q, _ in arm['tips']], float)), [r for _, r in arm['tips']]))}
        if live:
            bend.update(names=arm['names'], tipw=arm['tipw'], shed=fix(np.array(arm['shed'], float)), eyes=list(zip(fix(np.array([q for q, _ in arm['eyes']], float)), [r for _, r in arm['eyes']])), nose=fix(np.array(arm['nose'], float)) if arm.get('nose') else None)
    else:
        parts = shatter(V, T, UV, Grid(), S, shards)
        sv, st = trim(*decimate(V, T, shadow))
    sv = sv - vert_normals(sv, st) * .008
    if warp:
        V, sv = warp(V), warp(sv)
        parts = [(warp(p[0].reshape(-1, 3)).reshape(-1, 3, 3), *p[1:]) for p in parts]
    head = pack(name, (V[T], UV, np.zeros(len(T), int)), parts, {'look': look}, (sv, st), bend)
    nt = sum(len(p[0]) for p in parts)
    log('тело', len(T), 'треугольников; обломков', len(parts), 'в них', nt, f'(×{nt / len(T):.2f})', 'тень', len(st), 'высота', head['height'], 'радиус', head['radius'])
    return {'ok': np.array(1)}
