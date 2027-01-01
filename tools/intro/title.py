# Название для заставки «рыцарь и пешка»: каменные буквы, расколотые на куски. Буквы свои, шрифтов здесь нет.
# Запуск: python tools/intro/title.py (нужны numpy, scipy, shapely) → models/title.bin
# Формат: длина заголовка (uint32), JSON, дальше на каждую вершину места int16×3, вид uint8 (0 — лицо, 1 — золотая фаска, 2 — бок, 3 — скол),
# кусок uint8 (номер внутри буквы), потом номера вершин uint16. Буква стоит на строке y = 0, высота заглавной — 1.
import json, os, struct
import numpy as np
from scipy.spatial import Voronoi
from shapely.geometry import Polygon, box, LineString
from shapely.affinity import scale, translate
from shapely.ops import unary_union
import shapely

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
ST, TH, SF, EX = .215, .105, .062, .075   # толстый и тонкий штрих, толщина и вылет засечки
BEV, DEEP, RISE = .034, .17, .045          # фаска, толщина куска, насколько лицо выше края
TEXT = 'MAGIC CHESS'

def stem(x, w=ST, y0=0, y1=1, foot=(1, 1), top=(1, 1)):
    g = [box(x, y0, x + w, y1)]
    def serif(y, up, l, r):
        a, b = x - EX * l, x + w + EX * r; k = SF * up; q = .055
        g.append(Polygon([(a, y), (b, y), (b, y + k * .8), (x + w, y + k + q * up) if r else (b, y + k), (x, y + k + q * up) if l else (a, y + k), (a, y + k * .8)]).buffer(0))
    if any(foot): serif(y0, 1, *foot)
    if any(top): serif(y1, -1, *top)
    return unary_union(g)

def slant(x0, x1, w, y0=0, y1=1):  # наклонный штрих: ширина w по горизонтали
    return Polygon([(x0, y0), (x0 + w, y0), (x1 + w, y1), (x1, y1)])

def ring(cx, cy, rx, ry, wx, wy, n=26):
    t = np.linspace(0, 2 * np.pi, n, endpoint=False) + np.pi / n
    e = lambda a, b: Polygon(np.c_[cx + a * np.cos(t), cy + b * np.sin(t)])
    return e(rx, ry).difference(e(rx - wx, ry - wy))

def bowl(x, y0, y1, r, wx=ST, wy=TH * .8):  # полукруг справа от стойки
    h = (y1 - y0) / 2; k = r - h * .9
    a = ring(x + max(k, 0), (y0 + y1) / 2, min(r, h * .9 + min(k, 0) * 0) if k > 0 else r, h, wx, wy, 28)
    half = a.intersection(box(x + max(k, 0), y0, x + r + 1, y1)); bars = [box(x - .02, y0, x + max(k, 0) + .002, y0 + wy), box(x - .02, y1 - wy, x + max(k, 0) + .002, y1)]
    return unary_union([half] + bars)

def arm(x0, x1, y, up, long=.17):  # полка с клювом на конце
    h = TH * .85
    return unary_union([box(x0, min(y, y + h * up), x1, max(y, y + h * up)), Polygon([(x1 - .10, y + h * up * .9), (x1, y), (x1 + .012, y + long * up), (x1 - .03, y + long * up)]).buffer(0)])

def beak(x, y0, y1, d=.05):  # клюв на конце дуги: стоячая засечка, d < 0 — смотрит влево
    return Polygon([(x - d, y0 + .02), (x, y0), (x, y1), (x - d * .5, y1 - .05), (x - d * 1.9, (y0 + y1) / 2 + .03)]).buffer(0)

def pen(pts, n=18):  # штрих пером: точки середины и толщина в каждой, между ними плавно
    from scipy.interpolate import CubicSpline
    a = np.array(pts, float); k = np.r_[0, np.cumsum(np.hypot(*np.diff(a[:, :2], axis=0).T))]; f = CubicSpline(k, a); u = np.linspace(0, k[-1], n * (len(a) - 1) // 3 + 1)
    m, d = f(u), f(u, 1)[:, :2]; d /= np.hypot(*d.T)[:, None]; q = np.c_[-d[:, 1], d[:, 0]] * m[:, 2:3] / 2
    return unary_union([Polygon([m[i, :2] + q[i], m[i + 1, :2] + q[i + 1], m[i + 1, :2] - q[i + 1], m[i, :2] - q[i]]).buffer(.0008) for i in range(len(u) - 1)])

def letter(c):
    U = unary_union
    if c in 'CG':  # дуга одна, у G вместо нижнего хвоста стойка с полкой
        arc = [(.805, .775, .06), (.725, .905, .08), (.48, .982, .085), (.215, .855, .165), (.112, .5, .224), (.215, .145, .165), (.48, .018, .085)]
        if c == 'C': return U([pen(arc + [(.70, .075, .08), (.835, .235, .05)]), beak(.845, .665, 1.01)])
        return U([pen(arc + [(.66, .055, .11), (.76, .13, .14)]), beak(.845, .665, 1.01), stem(.655, y0=.05, y1=.46, foot=(0, 0))])
    if c == 'I': return stem(.075)
    if c == 'S': return U([pen([(.565, .775, .06), (.50, .905, .075), (.345, .975, .085), (.155, .885, .135), (.135, .70, .185), (.325, .525, .225), (.525, .335, .19), (.51, .125, .14), (.315, .022, .085), (.13, .09, .075), (.06, .225, .06)]), beak(.605, .665, 1.01), scale(beak(.605, .665, 1.01), -1, -1, origin=(.3125, .5))])
    if c == 'В': return U([stem(.075, foot=(1, 0), top=(1, 0)), bowl(.26, .0, .555, .40), bowl(.26, .555 - TH * .8, 1, .345)])
    if c == 'О': return ring(.46, .5, .46, .525, ST * 1.04, TH * .85, 40)
    if c == 'Б': return U([stem(.075, foot=(1, 0), top=(1, 0)), bowl(.26, 0, .60, .40), arm(.26, .60, 1, -1, .23)])
    if c in 'ЕE': return U([stem(.075, foot=(1, 0), top=(1, 0)), arm(.26, .60, 1, -1, .23), arm(.26, .64, 0, 1, .25), box(.26, .485, .50, .485 + TH * .8), box(.47, .40, .505, .655)])
    if c in 'НH': return U([stem(.075), stem(.60), box(.27, .47, .62, .47 + TH * .9)])
    if c == 'Ы': return U([stem(.075, foot=(1, 0)), bowl(.26, 0, .585, .37), stem(.77)])
    if c == 'Ш': return U([stem(.075, foot=(1, 0)), stem(.475, foot=(0, 0)), stem(.875, foot=(0, 1)), box(.1, 0, 1.0, TH * .9)])
    if c == 'Т': return U([stem(.31, top=(0, 0)), arm(.40, .815, 1, -1, .25), scale(arm(.40, .815, 1, -1, .25), -1, 1, origin=(.4175, 0))])
    if c in 'МM':
        return U([stem(.09, TH, top=(1, 0)), stem(.80, ST, top=(0, 1)), slant(.40, .06, ST * .92, .02, 1), slant(.40 + .06, .80, TH * .95, .02, 1), box(.82, .9, 1.0, 1)])
    if c in 'АЛХA':
        foot = lambda x, w: Polygon([(x - EX, 0), (x + w + EX, 0), (x + w + EX, SF * .8), (x + w * .9, SF + .04), (x + w * .1, SF + .04), (x - EX, SF * .8)])
        if c == 'Х':
            head = lambda x, w: scale(foot(x, w), 1, -1, origin=(0, .5))
            return U([slant(.60, .075, ST * 1.05), slant(.09, .62, TH), foot(.60, ST * 1.05), foot(.09, TH), head(.075, ST * 1.05), head(.62, TH)])
        w = ST * 1.05; g = [slant(.62, .33, w), slant(.085, .40, TH), foot(.62, w), foot(.085, TH), Polygon([(.33, 1), (.30, 1.03), (.5, 1.03), (.555, 1)])]
        if c in 'АA': g.append(box(.2, .29, .72, .29 + TH * .8).intersection(Polygon([(.085, 0), (.62 + w, 0), (.33 + w, 1), (.40, 1)])))
        return U(g)
    raise KeyError(c)

def shards(poly, rnd, size=.30):
    x0, y0, x1, y1 = poly.bounds; pts = []
    for y in np.arange(y0 - size, y1 + size * 1.5, size * .8):
        for x in np.arange(x0 - size, x1 + size * 1.5, size): pts.append((x + (rnd.random() - .5) * size * .85, y + (rnd.random() - .5) * size * .7))
    far = [(-9, -9), (9, -9), (-9, 9), (9, 9)]; v = Voronoi(np.array(pts + far)); out = []
    for i in range(len(pts)):
        r = v.regions[v.point_region[i]]
        if not r or -1 in r: continue
        q = poly.intersection(Polygon(v.vertices[r]))
        for g in getattr(q, 'geoms', [q]):
            if g.geom_type == 'Polygon' and g.area > 1e-5: out.append(g)
    big = [g for g in out if g.area > .006]          # мелочь приклеить к соседу с самой длинной общей границей
    for g in out:
        if g.area > .006: continue
        k = max(range(len(big)), key=lambda j: big[j].buffer(1e-6).intersection(g.boundary).length); u = big[k].union(g).buffer(1e-7).simplify(1e-5)
        if u.geom_type == 'Polygon': big[k] = u
        else: big.append(g)
    return big

def build(c, rnd):
    P = letter(c).buffer(.0005).buffer(-.0005).simplify(.0015)
    inner = P.buffer(-BEV, join_style='mitre', mitre_limit=2.5); edge = P.boundary
    V, Q, I = [], [], []; key = {}
    def vert(x, y, z, kind, s):
        k = (round(x, 5), round(y, 5), round(z, 5), kind, s)
        if k not in key: key[k] = len(V); V.append((x, y, z)); Q.append((kind, s))
        return key[k]
    def face(g, s, kind):
        for t in shapely.constrained_delaunay_triangles(g).geoms:
            co = list(shapely.geometry.polygon.orient(t).exterior.coords)[:3]
            zs = [min(1, edge.distance(shapely.Point(p)) / BEV) * RISE if kind else RISE for p in co]
            I.extend(vert(p[0], p[1], z, kind, s) for p, z in zip(co, zs))
    cells = shards(P, rnd)
    for s, g in enumerate(cells):
        a, b = g.intersection(inner), g.difference(inner)
        for q in getattr(a, 'geoms', [a]):
            if q.geom_type == 'Polygon' and q.area > 1e-7: face(q, s, 0)
        for q in getattr(b, 'geoms', [b]):
            if q.geom_type == 'Polygon' and q.area > 1e-7: face(q, s, 1)
        g = shapely.geometry.polygon.orient(g)
        for loop in [g.exterior, *g.interiors]:
            co = list(loop.coords)
            for p, q in zip(co, co[1:]):
                if np.hypot(p[0] - q[0], p[1] - q[1]) < 1e-4: continue
                side = edge.distance(shapely.Point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) < 1e-3; kind = 2 if side else 3
                m = [p, q] if side else [p] + [u for u in cutpts(p, q, inner)] + [q]
                for u, w in zip(m, m[1:]):
                    zu, zw = (min(1, edge.distance(shapely.Point(e)) / BEV) * RISE for e in (u, w))
                    A = vert(u[0], u[1], zu, kind, s); B = vert(w[0], w[1], zw, kind, s); C = vert(w[0], w[1], -DEEP, kind, s); D = vert(u[0], u[1], -DEEP, kind, s)
                    I.extend([A, D, C, A, C, B])
        # тыл куска: виден, пока он летит
        for t in shapely.constrained_delaunay_triangles(g).geoms:
            co = list(shapely.geometry.polygon.orient(t).exterior.coords)[:3]; I.extend(vert(p[0], p[1], -DEEP, 3, s) for p in co[::-1])
    mid = [[round(g.centroid.x, 4), round(g.centroid.y, 4)] for g in cells]
    return dict(w=round(P.bounds[2], 4), mid=mid), np.array(V), np.array(Q, np.uint8), np.array(I, np.uint16), P, cells

def cutpts(p, q, inner):  # где ребро скола пересекает край фаски
    x = LineString([p, q]).intersection(inner.boundary); pts = [g for g in getattr(x, 'geoms', [x]) if g.geom_type == 'Point']
    return [(g.x, g.y) for g in sorted(pts, key=lambda g: np.hypot(g.x - p[0], g.y - p[1]))]

if __name__ == '__main__':
    rnd = np.random.default_rng(7); head = {'scale': 1.2, 'letters': {}}; blob = b''; tri = 0
    for c in dict.fromkeys(TEXT.replace(' ', '')):
        h, V, Q, I, *_ = build(c, rnd); assert len(V) < 65536
        h.update(at=len(blob), v=len(V), i=len(I)); head['letters'][c] = h; tri += len(I) // 3 * TEXT.count(c)
        blob += np.round(V / 1.2 * 32767).astype('<i2').tobytes() + Q.tobytes() + I.astype('<u2').tobytes()
        print(c, 'кусков', len(h['mid']), 'вершин', len(V), 'треугольников', len(I) // 3)
    j = json.dumps(head, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    out = os.path.join(ROOT, 'models', 'title.bin'); open(out, 'wb').write(struct.pack('<I', len(j)) + j + blob)
    print('всего треугольников в названии', tri, 'файл', os.path.getsize(out))
