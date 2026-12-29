"""Сборка статуй: сетка, развёртка, карты и заранее готовые обломки.
Запуск (Python 3.13):  pip install bpy scikit-image scipy pillow numpy
  python tools/models/build.py                — все фигуры, каждая в своём процессе
  python tools/models/build.py pawn           — одна
На выходе models/<имя>.bin (сетка и обломки), <имя>-n.webp (нормали), <имя>-d.webp (R — тень в складках, G — бронза, B — рёбра)."""
import json, struct, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
import figures, sdf

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'models'
# треугольников в статуе, осколков-зародышей
PLAN = {'pawn': (4600, 11), 'rook': (7500, 18), 'knight': (13000, 20), 'bishop': (8000, 16), 'queen': (9500, 18), 'king': (11000, 18)}
H, SIZE = .0056, 1024
LO, HI = (-.42, -.48, -.012), (.46, .52, 1.96)


def coarse(name):
    return lambda q: figures.field(name, q, False)


def fine(name):
    return lambda q: figures.field(name, q, True)


def split(fn, p, n=60000):
    return np.concatenate([fn(p[i:i + n]) for i in range(0, len(p), n)])


def mesh_of(name, tris):
    import bpy
    from skimage.measure import marching_cubes, label
    vol = sdf.grid_eval(coarse(name), LO, HI, H)
    lab, n = label(vol < 0, return_num=True)  # висящую крошку убираем
    if n > 1:
        big = np.bincount(lab.ravel())[1:].argmax() + 1
        vol[(lab > 0) & (lab != big)] = H
    v, f, _, _ = marching_cubes(vol, 0)
    v = v * H + np.array(LO)
    v[:, 2] = np.maximum(v[:, 2], 0)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = tris / len(f)
    d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=np.radians(62), island_margin=.003, area_weight=.3)
    bpy.ops.uv.pack_islands(margin=.004, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def arrays(me):
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    vi, li = np.empty(nt * 3, np.int32), np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', vi)
    me.loop_triangles.foreach_get('loops', li)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].uv.foreach_get('vector', uv); uv = uv.reshape(-1, 2)
    mt = np.empty(nt, np.int32); me.loop_triangles.foreach_get('material_index', mt)
    return co[vi].reshape(-1, 3, 3), uv[li].reshape(-1, 3, 2), mt


def bake(name, T, U):
    """Для каждой точки карты находим место на статуе и снимаем с формулы нормаль, тень и рёбра."""
    N = SIZE
    pos = np.zeros((N, N, 3), np.float32)
    has = np.zeros((N, N), bool)
    for t, u in zip(T, U):
        q = u * N - .5
        lo = np.maximum(np.floor(q.min(0) - .5).astype(int), 0)
        hi = np.minimum(np.ceil(q.max(0) + .5).astype(int), N - 1)
        X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        a, b, c = q
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        w0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den
        w1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den
        w2 = 1 - w0 - w1
        e = 1.0 * max(1e-3, min(.5, 1 / max(np.abs(den) ** .5, 1)))
        i = (w0 >= -e) & (w1 >= -e) & (w2 >= -e)
        p = w0[..., None] * t[0] + w1[..., None] * t[1] + w2[..., None] * t[2]
        i &= ~has[Y, X] | ((w0 >= 0) & (w1 >= 0) & (w2 >= 0))
        pos[Y[i], X[i]] = p[i]
        has[Y[i], X[i]] = True
    p = pos[has]
    fc, ff = coarse(name), fine(name)
    df = lambda q: ff(q)[0]
    dc = lambda q: fc(q)[0]
    # садимся на точную поверхность
    for _ in range(2):
        n = split(lambda q: sdf.grad(fc, q, .003), p)
        d = np.clip(split(dc, p), -.02, .02)
        p = p - n * d[:, None]
    n = split(lambda q: sdf.grad(ff, q, .0014), p)
    m = split(lambda q: ff(q)[1], p)
    # тень в складках
    rng = np.random.default_rng(1)
    dirs = rng.normal(size=(10, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]
    ao = np.zeros(len(p), np.float32)
    nc = split(lambda q: sdf.grad(fc, q, .006), p)
    for r, w in ((.018, .3), (.06, .4), (.16, .3)):
        s = np.zeros(len(p), np.float32)
        for k in dirs:
            v = nc + k.astype(np.float32) * .85
            v /= sdf.ln(v)[:, None]
            s += np.clip(split(dc, p + v * r) / (r * np.maximum((v * nc).sum(1), .15)), 0, 1)
        ao += w * s / len(dirs)
    lift = split(df, p)          # резьба: выступы — минус, канавки — плюс
    cav = np.clip(lift / .006, -1, 1)
    e = .009
    cur = sum(split(df, p + e * np.eye(3, dtype=np.float32)[i] * s) for i in range(3) for s in (1, -1)) - 6 * lift
    cur = np.clip(.5 + cur / e * .30, 0, 1)
    ao = np.clip(ao * (1 - .45 * np.clip(cav, 0, 1)), 0, 1) ** 1.15
    A = np.zeros((N, N, 3), np.float32); A[..., 1] = 1
    D = np.zeros((N, N, 3), np.float32); D[..., 0] = 1
    A[has] = np.stack([n[:, 0], n[:, 2], -n[:, 1]], 1)  # оси three.js: y вверх
    D[has] = np.stack([ao, m, cur], 1)
    # заливка за края островов
    from scipy.ndimage import distance_transform_edt
    idx = distance_transform_edt(~has, return_distances=False, return_indices=True)
    A, D = A[idx[0], idx[1]], D[idx[0], idx[1]]
    from PIL import Image
    im = lambda x: Image.fromarray(np.round(np.clip(x, 0, 1) * 255).astype(np.uint8)[::-1])
    im(A * .5 + .5).save(OUT / f'{name}-n.webp', quality=88, method=6)
    im(D).save(OUT / f'{name}-d.webp', quality=80, method=6)
    print(name, 'карта заполнена на', round(has.mean() * 100), '%')


def shatter(name, o, count):
    """Колем статую по ячейкам Вороного: наружная сторона сохраняет развёртку, сколы закрываются."""
    import bpy, bmesh
    rng = np.random.default_rng(5)
    fc = coarse(name)
    c = rng.random((60000, 3)) * (np.array(HI) - LO) + LO
    c = c[split(lambda q: fc(q)[0], c.astype(np.float32)) < -.012]
    top = c[c[:, 2] > figures.TOP]; bot = c[c[:, 2] <= figures.TOP]
    def far(pts, n):
        s = [pts[rng.integers(len(pts))]]
        for _ in range(n - 1):
            d = np.min([np.linalg.norm(pts - q, axis=1) for q in s], 0) * (.45 + .55 * rng.random(len(pts)))
            s.append(pts[d.argmax()])
        return s
    seeds = np.array(far(top, count - 4) + far(bot, 4))
    src = bmesh.new(); src.from_mesh(o.data)
    out = []
    for i, s in enumerate(seeds):
        b = src.copy()
        order = np.argsort(np.linalg.norm(seeds - s, axis=1))[1:]
        for j in order:
            if not b.faces:
                break
            mid, n = (seeds[j] + s) / 2, seeds[j] - s
            n = n + rng.normal(size=3) * 0
            r = bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=mid, plane_no=n, clear_outer=True, dist=1e-6)
            cut = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
            if cut:
                nn = n / np.linalg.norm(n)
                f = bmesh.ops.triangle_fill(b, edges=cut, use_beauty=True, normal=tuple(nn))
                for g in f['geom']:
                    if isinstance(g, bmesh.types.BMFace):
                        g.material_index = 1
                        if np.dot(g.normal, nn) < 0:
                            g.normal_flip()
        if not b.faces:
            continue
        bmesh.ops.triangulate(b, faces=b.faces[:])
        # несвязанные куски — отдельные обломки
        b.faces.ensure_lookup_table()
        seen, uvl = set(), b.loops.layers.uv.active
        for f0 in b.faces:
            if f0.index in seen:
                continue
            st, comp = [f0], []
            seen.add(f0.index)
            while st:
                f = st.pop(); comp.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g.index not in seen:
                            seen.add(g.index); st.append(g)
            T = np.array([[l.vert.co[:] for l in f.loops] for f in comp], np.float32)
            U = np.array([[l[uvl].uv[:] for l in f.loops] for f in comp], np.float32)
            M = np.array([f.material_index for f in comp])
            vol = np.einsum('ij,ij->', T[:, 0], np.cross(T[:, 1], T[:, 2])) / 6
            if abs(vol) > 1.2e-5:
                out.append((T, U, M, abs(float(vol))))
        b.free()
    out.sort(key=lambda t: -t[3])
    return out[:34]


def weld(T, U):
    """Общие вершины: (место, развёртка) → номер."""
    a = np.concatenate([T.reshape(-1, 3), U.reshape(-1, 2)], 1)
    k = np.round(a * np.array([31000, 31000, 31000, 65535, 65535])).astype(np.int64)
    _, first, inv = np.unique(k, axis=0, return_index=True, return_inverse=True)
    return a[first], inv.reshape(-1)


def pack(name, body, parts):
    """Файл: длина заголовка, JSON, затем по кускам — места uint16×3, развёртка uint16×2, номера uint16."""
    blob, head = bytearray(), {'parts': []}
    S = 2.1

    def put(T, U, M, center):
        T = np.stack([T[..., 0], T[..., 2], -T[..., 1]], -1) - center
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
        c = (T.reshape(-1, 3).min(0) + T.reshape(-1, 3).max(0)) / 2
        c = np.array([c[0], c[2], -c[1]])
        e = T.reshape(-1, 3).max(0) - T.reshape(-1, 3).min(0)
        h = put(T, U, M, c)
        h['vol'] = round(vol, 6); h['r'] = round(float(np.linalg.norm(e) / 2), 4); h['h'] = round(float(np.sort(e)[0] / 2), 4)
        head['parts'].append(h)
    t = T_ = body[0].reshape(-1, 3)
    head['scale'] = S; head['height'] = round(float(t[:, 2].max()), 4); head['radius'] = round(float(np.hypot(t[:, 0], t[:, 1]).max()), 4)
    j = json.dumps(head, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    (OUT / f'{name}.bin').write_bytes(struct.pack('<I', len(j)) + j + bytes(blob))


def build(name):
    t = time.time()
    tris, seeds = PLAN[name]
    o = mesh_of(name, tris)
    T, U, M = arrays(o.data)
    print(name, 'сетка', len(T), 'треугольников', round(time.time() - t), 'с', flush=True)
    parts = shatter(name, o, seeds)
    print(name, 'обломков', len(parts), 'треугольников', sum(len(p[0]) for p in parts), round(time.time() - t), 'с', flush=True)
    pack(name, (T, U, M), parts)
    if '--mesh' not in sys.argv:
        bake(name, T, U)
    print(name, 'готово', round(time.time() - t), 'с', flush=True)


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    names = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(names) == 1:
        build(names[0])
    else:
        order = names or ['knight', 'king', 'queen', 'bishop', 'rook', 'pawn']
        run, fail = [], 0
        while order or run:
            while order and len(run) < 4:
                run.append(subprocess.Popen([sys.executable, __file__, order.pop(0)] + [a for a in sys.argv[1:] if a.startswith('--')]))
            time.sleep(.5)
            for r in [r for r in run if r.poll() is not None]:
                run.remove(r); fail |= r.returncode
        sys.exit(fail)
