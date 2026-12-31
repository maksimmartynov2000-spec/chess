"""Слон: старый епископ в митре, с посохом в правой руке и книгой у груди. Тело из основы человека, облачение — общие части, резьба в картах.
  python tools/statues/bishop.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: body bodygrid dress g1 sleeves g3 cloak hard high cut solid low gbuf bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache.
--draft — грубая ткань и решётки для примерки, --show — снимки шага в .work/t, --only — не пересчитывать то, что от шага зависит, --look — только показать."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *

NAME = 'bishop'
HEIGHT = 1.58                      # высота готовой статуи
ABOVE = .180                       # митра над макушкой
TRIS = 14000                       # треугольников в лёгкой модели
SHADOW = 2000                      # и в модели для тени
NMAP, DMAP = 1280, 800             # стороны карт: нормали; тень, бронза и рёбра
SHARDS = 16
MISS = (.09, .03)                  # наибольшая доля промахов запекания: у одной части и по всей карте
RS = .0185                         # радиус древка посоха
R0 = .075                          # радиус завитка
BOOK = (.120, .160, .036)          # книга: ширина, высота, толщина
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set() if '--look' in sys.argv else set(ARGS)
FINE = '--draft' not in sys.argv
HH = .0011 if FINE else .002       # шаг решётки твёрдых деталей (митра, посох, книга)
PID = {'skin': 0, 'dress': 1, 'sleeve': 2, 'cloak': 3, 'mitre': 4, 'crook': 5, 'staff': 6, 'book': 7, 'cuff': 8, 'ped': 9, 'inner': 10, 'under': 11,
       'orph': 12, 'lappet': 13, 'clasp': 14, 'collar': 15}


# ---------- тело ----------
def body():
    """Старик, худощавый, стоит прямо. Правая рука держит посох сбоку перед плечом, левая прижимает к груди книгу."""
    h = Human(MPFB)
    h.target('macrodetails/caucasian-male-old', 1.0)
    h.target('macrodetails/universal-male-old-averagemuscle-minweight', .7)
    h.target('macrodetails/proportions/male-old-averagemuscle-averageweight-idealproportions', .4)
    for s in 'lr':
        h.target(f'cheek/{s}-cheek-bones-incr', .8)
        h.target(f'cheek/{s}-cheek-volume-decr', .6)
        h.target(f'hands/{s}-hand-fingers-distance-decr', 1.0)
        h.target(f'expression/units/caucasian/eyebrows-{"left" if s == "l" else "right"}-down', .35)
        h.target(f'expression/units/caucasian/eye-{"left" if s == "l" else "right"}-closure', .2)
    h.target('head/head-age-incr', .6)
    h.target('nose/nose-hump-incr', .5)
    h.target('nose/nose-scale-vert-incr', .3)
    h.target('chin/chin-prominent-incr', .3)
    h.target('mouth/mouth-angles-down', .4)
    h.target('expression/units/caucasian/mouth-compression', .4)
    J = h.joints()
    R, S = {}, {'head': 1.14, 'wrist.L': 1.2, 'wrist.R': 1.2, 'foot.L': .45, 'foot.R': .45}       # ступни спрятаны под ризой
    R['upperleg01.L'] = rot([0, 1, 0], -4.0); R['upperleg01.R'] = rot([0, 1, 0], 4.0)      # ноги вместе
    R['neck01'] = rot([1, 0, 0], 21.0); R['head'] = rot([1, 0, 0], -4.0)                     # голова прямо, взгляд вперёд: основа старика сутулится
    # правая: локоть у бока, предплечье вперёд и вверх, ладонь внутрь, пальцы вперёд — древко ляжет в кулак отвесно
    Ra, n0R, d0R = solve_arm(h, J, 'R', wrist=np.array([2.75, 1.55, 4.5]), palm=[-1, 0, .05], fingers=[0, 1, .3], elbow=np.array([2.35, -.35, 3.2]))
    R.update(Ra)
    # левая: предплечье к середине груди, ладонь к груди — под ней книга
    Ra, n0L, d0L = solve_arm(h, J, 'L', wrist=np.array([-1.35, 2.2, 4.0]), palm=[.1, -1, .2], fingers=[.72, 0, .7], elbow=np.array([-2.5, .35, 3.0]))
    R.update(Ra)
    for side, n0, d0, curl in (('R', n0R, d0R, (56, 72, 46)), ('L', n0L, d0L, (5, 8, 6))):
        s = '.' + side
        ax = -unit(np.cross(n0, d0))       # ось сгиба пальцев: поворот вокруг неё ведёт пальцы к ладони (проверка ниже)
        d3 = unit(J['finger3-1' + s][1] - J['finger3-1' + s][0])

        def close(f, part=1.0):
            """Поворот вокруг нормали ладони, который кладёт палец рядом со средним."""
            df = unit(J[f'finger{f}-1' + s][1] - J[f'finger{f}-1' + s][0])
            a, b = df - n0 * (df @ n0), d3 - n0 * (d3 @ n0)
            return rot(n0, np.degrees(np.arctan2(n0 @ np.cross(a, b), a @ b)) * part)
        for f in '2345':
            for i, a in enumerate(curl):
                R[f'finger{f}-{i + 1}{s}'] = rot(ax, a * (1 + .05 * (int(f) - 2))) @ (close(f) if i == 0 and f != '3' else np.eye(3))
        d1 = unit(J['finger1-3' + s][1] - J['finger1-1' + s][0]); d2 = unit(J['finger2-1' + s][1] - J['finger2-1' + s][0])
        R['finger1-1' + s] = rot(unit(np.cross(d1, d2)), np.degrees(np.arccos(np.clip(d1 @ d2, -1, 1))) * .5)      # большой палец прижат
        if side == 'R':
            R['finger1-2' + s] = rot(ax, 16); R['finger1-3' + s] = rot(ax, 22)
    V = h.pose(R, S)
    out = dict(statue_body(h, V, J, HEIGHT, above=ABOVE, narrow=0))
    k = float(out['k']); foot = h.v[h.part('body')[1]][:, 2].min()
    to = lambda p: (np.asarray(p, float) - [0, .25, foot]) * k + [0, 0, TOP]
    for side, n0, d0 in (('R', n0R, d0R), ('L', n0L, d0L)):
        s = '.' + side
        G = h.G['wrist' + s][:3, :3]
        out['palm' + side] = unit(G @ n0); out['fing' + side] = unit(G @ d0)
        for b in ('finger2-1', 'finger5-1', 'finger3-2'):
            out[f'j_{b}{s}'] = to(h.moved(b + s, J[b + s][0]))
        bend = unit(h.moved('finger3-3' + s, J['finger3-3' + s][1]) - h.moved('finger3-1' + s, J['finger3-1' + s][0])) @ out['palm' + side]
        log('кисть', side, 'ладонь смотрит', np.round(out['palm' + side], 2), 'пальцы', np.round(out['fing' + side], 2), 'к ладони', round(float(bend), 2))
        assert bend > -.05
    # под ризой тело — ровный столб: ткань не должна обтягивать грудь, живот и лопатки
    Vb = out['V']; zn = float(out['j_neck01'][2]); zr = float(out['j_root'][2])
    arm = out['w_armL'] + out['w_armR'] + out['w_handL'] + out['w_handR']
    fore = out['w_foreL'] + out['w_foreR'] + out['w_handL'] + out['w_handR']
    mid = smooth(abs(float(out['j_upperarm01.R'][0])) - .035 - np.abs(Vb[:, 0]), 0, .02) * (1 - np.clip(fore * 3, 0, 1))      # грудь — по месту: на ней есть и веса плеч
    w = smooth(Vb[:, 2], zr - .10, zr) * (1 - smooth(Vb[:, 2], zn - .06, zn - .02)) * np.maximum(1 - smooth(arm, .45, .8), mid) * (1 - np.clip(out['w_head'] + out['w_neck'], 0, 1))
    Fq = out['F']                                                   # сглаживание по месту, а не по сетке: у мелких деталей груди сетка густая, по ней оно не расходится
    area = np.zeros(len(Vb)); np.add.at(area, Fq.reshape(-1), np.repeat(np.linalg.norm(np.cross(Vb[Fq[:, 2]] - Vb[Fq[:, 0]], Vb[Fq[:, 3]] - Vb[Fq[:, 1]]), axis=1) / 8, 4))
    from scipy.spatial import cKDTree
    src = np.flatnonzero((arm < .5) & (out['w_head'] < .5)); dst = np.flatnonzero(w > .01)
    Vs = Vb.copy()
    for i, nb in zip(dst, cKDTree(Vb[src]).query_ball_point(Vb[dst], .075)):
        nb = src[nb]; g = area[nb] * np.exp(-((Vb[nb] - Vb[i]) ** 2).sum(1) / (2 * .026 ** 2))
        Vs[i] = (g[:, None] * Vb[nb]).sum(0) / g.sum()
    Vb = Vb + (Vs - Vb) * w[:, None]
    zb = zr + .10                                                   # живот чуть полнее: риза ляжет на него, а не провалится к талии
    front = smooth(Vb[:, 1] - np.median(Vb[w > .5, 1]), 0, .03)
    Vb[:, 1] += .024 * np.exp(-((Vb[:, 2] - zb) / .085) ** 2 - (Vb[:, 0] / .085) ** 2) * front * w
    out['V'] = Vb
    return out


def bodygrid():
    """Тело плотнее (одно деление)."""
    B = need('body')
    w = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']
    fore = B['w_foreL'] + B['w_foreR'] + B['w_handL'] + B['w_handR']
    V, F, w, fore, head = subdivide(B['V'], [list(x) for x in B['F']], 1, (w, fore, B['w_head']))
    return {'V': V, 'F': np.array(F, np.int32), 'arm': w, 'fore': fore, 'head': head}


def dress():
    """Риза: узкая, до постамента, спокойные складки разной ширины."""
    BG = need('bodygrid')
    BG = {'V': BG['V'], 'F': BG['F'], 'arm': np.maximum(BG['arm'], BG['head'])}      # голова наклонена вперёд: подбородок ниже ворота, в обхват торса его не брать
    B = dict(need('body'))
    zc = float(B['j_neck01'][2]) - .135                             # прямая, без талии: «юбка» начинается от груди и падает до постамента ровным клином
    B['j_root'] = np.array([0, 0, zc - .02]); B['j_spine03'] = np.array([0, 0, zc + .035])
    return gown(B, BG, FINE, seed=5, neck=.022, hem=.188, flutes=9, depth=.040, length=1.02, round_=.3)


def g1():
    """Поле расстояний: тело и риза."""
    BG, D = need('bodygrid'), need('dress')
    dv, dt, _ = thicken(D['V'], D['F'], .008, levels=0)
    return {'d': solid_grid([(BG['V'], tris_of(BG['F'])), (dv, dt)])}


def sleeves():
    """Рукава ризы: умеренно широкие, раскрыты у запястья."""
    return bell_sleeves(need('body'), need('dress'), need('g1')['d'], FINE, r0=.043, drop=.040, flare=.008, end=.16, creases=(.14, .023, .05))


def g3():
    """Поле расстояний: тело, риза и рукава — на всё это ляжет плащ."""
    BG, D, Sl = need('bodygrid'), need('dress'), need('sleeves')
    P = [(BG['V'], tris_of(BG['F']))]
    for C, t in ((D, .008), (Sl, .008)):
        v, tr, _ = thicken(C['V'], C['F'], t, levels=0)
        P.append((v, tr))
    return {'d': solid_grid(P)}


def cloak():
    """Плащ: лежит на плечах и руках до локтей, сзади до постамента; предплечья выходят из-под края вперёд."""
    BG = need('bodygrid')
    Sl = need('sleeves')['V']                                       # рукава выше локтя — под плащом: без них они выпирают буграми
    return cape(need('body'), {'V': BG['V'][BG['fore'] < .3]}, need('dress'), {'V': Sl[Sl[:, 1] < .035]}, need('g3')['d'], FINE, seed=72, flutes=5, depth=.025,
                wrap=(136, 38, 6), neck=(.030, .060), rmax=.29)


# ---------- твёрдые детали ----------
def mitre_dims(B):
    """Митра: низ обода, середина головы спереди назад, полуоси у обода, высота."""
    hv = B['V'][B['w_head'] > .5]
    top = hv[:, 2].max()
    zb = top - .060
    ring = hv[np.abs(hv[:, 2] - zb - .012) < .016]
    cy = (ring[:, 1].max() + ring[:, 1].min()) / 2
    return zb, cy, np.abs(ring[:, 0]).max() * 1.05 + .011, (ring[:, 1].max() - ring[:, 1].min()) / 2 * 1.05 + .011, HEIGHT - zb


def bar(a, half, soft=.0012):
    return smooth(half - np.abs(a), -soft, soft)


TAU = .015                          # толщина стенки рога митры


def mitre_shape(p, dims):
    """Митра по точкам: высота t (0 — низ обода, 1 — верх), расстояние до наружной стенки, до внутренней (полости между рогами) и полуширина боковой прорези."""
    zb, cy, ax, ay, Hm = dims
    x, y, z = np.abs(p[:, 0]), np.abs(p[:, 1] - cy), p[:, 2]
    t = np.clip((z - zb) / Hm, 0, 1)
    t1 = .36
    s = np.clip((t - t1) / (1 - t1), 0, 1)
    w = np.maximum(ax * (1 + .22 * np.minimum(t, t1) / t1) * (1 - s ** 1.75), 1e-4)       # спереди рог — стрельчатый щит
    b = ay * (1 + .04 * np.minimum(t, t1) / t1) * (1 - .10 * s)
    out = (((x / w) ** 2.3 + (y / b) ** 2.3) ** (1 / 2.3) - 1) * np.maximum(np.minimum(w, b), .012)
    wi, bi = np.maximum(w - TAU, 1e-4), b - TAU
    inn = (((x / wi) ** 2.3 + (y / bi) ** 2.3) ** (1 / 2.3) - 1) * np.maximum(np.minimum(wi, bi), .012)
    inn = np.maximum(inn, (.44 - t) * Hm)                           # дно полости
    inn = np.where(w - TAU < .004, 1., inn)                         # у самого острия рог сплошной
    v = np.sqrt((np.maximum(t - .40, 0) * Hm * .52) ** 2 + .003 ** 2) - .003              # сбоку рога расходятся клином
    v = np.maximum(v, (b - 1.25 * TAU) * smooth(t, .80, .92))       # у острия стенка той же толщины
    return t, out, inn, v


def mitre_marks(p, dims):
    """Накладки митры по точкам: обод (0…1), крест спереди и полоса сзади (0…1), кайма по краю рогов (0…1), и отметка стенок полости."""
    zb, cy, ax, ay, Hm = dims
    x, y, z = p[:, 0], p[:, 1] - cy, p[:, 2]
    t, out, inn, v = mitre_shape(p, dims)
    face = inn > TAU * .45                                          # наружная сторона: изнутри ни креста, ни полосы
    edge = smooth(.014 - (np.abs(y) - v), -.002, .002) * (t > .40)
    band = bar(t - .085, .085, .008)
    zc = zb + Hm * .50
    cross = np.maximum(bar(x, .0095) * bar(z - zc, .050), bar(z - zc - .012, .0095) * bar(x, .036)) * (y > 0) * (t > .19)
    strip = bar(x, .017) * (y < 0) * (t > .17)
    return band, np.maximum(cross, strip) * face, edge, ~face & (t > .43)


def mitre(B):
    """Высокая митра: два рога — передний и задний — тонкими стрельчатыми щитами, между ними полость, с боков клин; обод, крест спереди, полоса сзади и кайма рогов выступают."""
    dims = mitre_dims(B)
    zb, cy, ax, ay, Hm = dims

    def fn(p):
        t, out, inn, v = mitre_shape(p, dims)
        band, mark, edge, _ = mitre_marks(p, dims)
        d = out - .0035 * np.maximum(band, np.maximum(mark, edge * (inn > TAU * .45)))
        d = np.maximum(d, -inn)                                     # полость между рогами
        d = np.maximum(d, np.where(t > .40, v - np.abs(p[:, 1] - cy), -1.))
        return np.maximum(d, np.maximum(zb - p[:, 2], p[:, 2] - zb - Hm))
    return sdf_mesh(fn, (-ax * 1.3, cy - ay * 1.25, zb - .004), (ax * 1.3, cy + ay * 1.25, zb + Hm + .004), HH)


def staff_place(B):
    """Ось посоха (x, y) — в кулаке правой руки; середина завитка и его плоскость."""
    c = B['j_finger3-1.R'] + B['palmR'] * (RS + .010) - B['fingR'] * .004
    e = np.array([1., 0, 0])                                        # завиток наружу, в плоскости, обращённой к игроку
    zc = HEIGHT + .030 - R0 * .85 - .019                             # завиток чуть выше митры
    return c[:2], e, zc


def crook_path(B, n=110):
    (xs, ys), e, zc = staff_place(B)
    C = np.array([xs, ys, zc]) + e * R0
    u = np.linspace(0, 1, n)
    ph = np.pi - u * 2.4 * np.pi
    r = R0 * (1 - .62 * u ** .9)
    return C + r[:, None] * (np.cos(ph)[:, None] * e + np.sin(ph)[:, None] * np.array([0, 0, 1.])), .0195 - .0080 * u


def staff(B):
    """Посох: древко от постамента, узел под завитком, завиток-улитка. Возвращает (древко, навершие)."""
    (xs, ys), e, zc = staff_place(B)
    ring = lambda r, n=14: np.array([(r * np.cos(a), r * np.sin(a)) for a in np.linspace(0, 2 * np.pi, n, endpoint=False)])
    zs = np.linspace(TOP - .004, zc + .004, 60)
    shaft = sweep(np.stack([np.full(60, xs), np.full(60, ys), zs], 1), np.tile(e, (60, 1)), lambda i: ring(RS * (1.25 if zs[i] < TOP + .02 else 1) * 1.04, 8))[:2]      # древко гранёное: грани переживают упрощение ровными
    path, rad = crook_path(B)
    nrm = np.tile(np.array([0, 1., 0]), (len(path), 1))
    cv, ct, _ = sweep(path, nrm, lambda i: ring(rad[i], 12))
    kn = lathe([(a * np.sin(t), -b * np.cos(t)) for a, b in ((.035, .024),) for t in np.linspace(0, np.pi, 11)], 20)       # узел
    tip = lathe([(.0150 * np.sin(t), -.0150 * np.cos(t)) for t in np.linspace(0, np.pi, 9)], 14)
    V = np.concatenate([cv, kn[0] + [xs, ys, zc - .036], tip[0] + path[-1]])
    T = np.concatenate([ct, kn[1] + len(cv), tip[1] + len(cv) + len(kn[0])])
    return shaft, (V, T)


def book_frame(B):
    """Книга под левой ладонью: середина и оси (вправо, вверх, к зрителю)."""
    nf = -unit(B['palmL'] * [1, 1, .35])                            # обложка смотрит от груди, почти отвесна
    r = unit(np.cross(nf, [0, 0, 1.])); u = np.cross(r, nf)
    pc = B['j_wrist.L'] * .35 + B['j_finger3-1.L'] * .65
    c = pc - nf * (.011 + BOOK[2] / 2) + r * .026 + u * .046         # ладонь лежит на нижнем наружном углу обложки
    return c, np.stack([r, u, nf])


SUN = (-.004, .022, .034)           # знак набора на обложке: середина (вправо, вверх от середины книги) и длина луча


def book_marks(q):
    """Накладки книги по её местным осям: уголки и солнце на передней доске, застёжка через обрез. Возвращает высоту 0…1 и долю бронзы."""
    w, hgt, t = BOOK
    a0, a1 = np.abs(q[:, 0]), np.abs(q[:, 1])
    corner = smooth((a0 - w / 2) + (a1 - hgt / 2) + .040, -.0012, .0012)
    s, v = q[:, 0] - SUN[0], q[:, 1] - SUN[1]
    sun = sun_sign(s, v, SUN[2]); boss = smooth(SUN[2] * .35 - np.hypot(s, v), -.001, .001)
    front = q[:, 2] > t / 2 - .008
    strap = bar(q[:, 1], .0095) * (q[:, 0] > w / 2 - .040) * (q[:, 2] > -t / 2 + .004)
    return (np.maximum(np.maximum(corner, np.maximum(sun, boss)) * front, strap),
            np.maximum(np.maximum(corner, np.maximum(smooth(sun, .35, .6), boss)) * front, strap))


def book_pages(q):
    """Обрез страниц: между досками, по трём сторонам."""
    w, hgt, t = BOOK
    return (np.abs(q[:, 2]) < t / 2 - .0075) & ((q[:, 0] > w / 2 - .012) | (np.abs(q[:, 1]) > hgt / 2 - .012)) & (book_marks(q)[1] < .3)


def book(B):
    """Книга: две доски-обложки, между ними блок страниц чуть утоплен, корешок круглый; на передней доске накладки."""
    c, M = book_frame(B)
    w, hgt, t = BOOK

    def box(q, half, r=.003):
        e = np.abs(q) - (np.asarray(half) - r)
        return np.linalg.norm(np.maximum(e, 0), axis=1) + np.minimum(e.max(1), 0) - r

    def fn(p):
        q = (p - c) @ M.T
        d = box(q + [0, 0, 0], (w / 2 - .005, hgt / 2 - .005, t / 2 - .004))                     # страницы
        for s in (-1, 1):
            d = np.minimum(d, box(q - [0, 0, s * (t / 2 - .003)], (w / 2, hgt / 2, .003), .002))  # доски
        d = np.minimum(d, np.maximum(np.hypot(q[:, 0] + w / 2 - .004, q[:, 2]) - t / 2, np.abs(q[:, 1]) - hgt / 2))    # корешок
        d = np.minimum(d, box(q - [w / 2 - .018, 0, .003], (.021, .0095, t / 2 + .0005), .002))        # застёжка: полоса с передней доски через обрез
        return d - .0028 * book_marks(q)[0] * (np.abs(q[:, 2] - t / 2) < .006)
    R = np.hypot(np.hypot(w, hgt), t) / 2 + .01
    return sdf_mesh(fn, c - R, c + R, HH)


def brooch(c, n, k=1.0):
    """Круглая застёжка: валик по краю, выпуклая середина, восемь бусин между ними. k — размер."""
    e1 = unit(np.cross(n, [0, 0, 1.])); e2 = np.cross(n, e1)
    M = np.stack([e1, e2, n])

    def fn(p):
        q = (p - c) @ M.T / k
        rho, a = np.hypot(q[:, 0], q[:, 1]), q[:, 2]
        d = np.maximum(rho - .0245, np.abs(a - .001) - .0045)
        d = np.minimum(d, np.hypot(rho - .0205, a - .0045) - .0047)
        d = np.minimum(d, np.sqrt(rho ** 2 + (a + .0035) ** 2) - .0128)
        th = np.arctan2(q[:, 1], q[:, 0]); kk = np.round(th / (np.pi / 4)) * (np.pi / 4)
        d = np.minimum(d, np.sqrt((q[:, 0] - .0143 * np.cos(kk)) ** 2 + (q[:, 1] - .0143 * np.sin(kk)) ** 2 + (a - .0052) ** 2) - .0031)
        return d * k
    return sdf_mesh(fn, c - .034 * k, c + .034 * k, HH * .9)


def hard():
    """Митра, посох и книга."""
    B = need('body')
    mv, mt = mitre(B)
    (sv, st), (cv, ct) = staff(B)
    bv, bt = book(B)
    return {'mV': mv, 'mT': mt, 'sV': sv, 'sT': st, 'cV': cv, 'cT': ct, 'bV': bv, 'bT': bt}


# ---------- тяжёлая модель ----------
def strips(Ck):
    """Сетка плаща и то, что по ней размечается: точки, нормали, расстояние поперёк от середины спины и вниз от ворота."""
    cols = int(Ck['cols']); G = Ck['V'].reshape(-1, cols, 3)
    N = vert_normals(Ck['V'], tris_of(Ck['F'])).reshape(G.shape)
    if (N[:, :, :2] * G[:, :, :2]).sum() < 0:
        N = -N
    across = np.concatenate([np.zeros((len(G), 1)), np.cumsum(np.linalg.norm(np.diff(G, axis=1), axis=2), 1)], 1)
    across = across - across[:, cols // 2:cols // 2 + 1]
    down = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G[:, cols // 2], axis=0), axis=1))])
    return G, N, across, down


def strip(G, N, across, down, s0, half, rows, lift, n=9):
    """Полоса постоянной ширины по сетке плаща: середина на s0 от середины спины, строки rows. Возвращает полотно (строк × n × 3), поперёк, вдоль."""
    ss = np.linspace(-half, half, n)
    P = np.array([[np.interp(s0 + ss, across[i], G[i, :, k]) for k in range(3)] for i in rows]).transpose(0, 2, 1)
    Nn = unit(np.array([[np.interp(s0 + ss, across[i], N[i, :, k]) for k in range(3)] for i in rows]).transpose(0, 2, 1))
    return P + Nn * lift, np.broadcast_to(ss[None], P.shape[:2]), np.broadcast_to(down[rows][:, None], P.shape[:2])


def front_y(g, field, x, z):
    """Где луч спереди встречает камень на высоте z."""
    ys = np.arange(.30, -.05, -.0015)
    f = g.at(field, np.stack([np.full(len(ys), x), ys, np.full(len(ys), z)], 1))
    return ys[max((f < .002).argmax() - 1, 0)]


def high():
    """Тяжёлая модель: все части с нормалями, номером части и развёрткой для узора."""
    B, D, Sl, Ck, Hd = need('body'), need('dress'), need('sleeves'), need('cloak'), need('hard')
    g = Grid(); d3 = need('g3')['d']; d1 = need('g1')['d']
    M = Heavy()

    # тело: кожа видна на лице, шее и кистях; на руках — узкий нижний рукав с манжетой
    arm = {s: B['w_arm' + s] + B['w_hand' + s] for s in 'LR'}
    V, F, aL, aR = subdivide(B['V'], [list(f) for f in B['F']], 2, (arm['L'], arm['R']))
    T = tris_of(F); N0 = vert_normals(V, T)
    pid = np.zeros(len(V), np.int8); par = np.zeros((len(V), 2))
    for s, w in (('L', aL), ('R', aR)):
        E, W = B['j_lowerarm01.' + s], B['j_wrist.' + s]
        ax = unit(W - E); L = np.linalg.norm(W - E)
        t = (V - E) @ ax / L
        rad = (V - E) - np.outer((V - E) @ ax, ax)
        m = (w > .5) & (t < .985)
        cuff = m & (t > .70)
        rim = np.maximum(smooth(.70 + .035 - t, 0, .012), smooth(t - (.985 - .035), 0, .012))
        V[m & ~cuff] += N0[m & ~cuff] * .004
        V[cuff] += unit(rad[cuff]) * (.0080 + .0035 * rim[cuff])[:, None]
        pid[m] = PID['under']; pid[cuff] = PID['cuff']
        e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1)
        par[cuff] = np.stack([np.arctan2(rad[cuff] @ e2, rad[cuff] @ e1) * .034, t[cuff] * L], 1)
    M.add(V, T, pid[T].max(1), par)

    # ткань: наружная сторона несёт узор, изнанка и торцы гладкие
    M.cloth(D, .010, PID['dress'], (D['u'], D['v']), PID['inner'], rmax=.27)
    M.cloth(Sl, .010, PID['sleeve'], (Sl['u'], Sl['v']), PID['inner'])
    M.cloth(Ck, .014, PID['cloak'], cape_edge(Ck), PID['inner'])   # для каймы — дальность до края и путь вдоль него
    G, N, across, down = strips(Ck)
    zf = np.flatnonzero(G[:, G.shape[1] // 2, 2] > TOP + .035)
    # полоса с резьбой по середине спины, от ворота до низа
    P, su, sv = strip(G, N, across, down, 0, .048, zf[1:], .0045, n=17)
    v, t, u, w, inner = thicken(P.reshape(-1, 3), outward(P.reshape(-1, 3), sheet(P)[1]), .009, (su.reshape(-1), sv.reshape(-1)))
    M.add(v, t, np.where(inner[t].any(1), PID['inner'], PID['orph']), np.stack([u, w], 1))
    # две ленты митры: из-под обода сзади на плечи, по сторонам от полосы
    zb, cy, ax, ay, Hm = mitre_dims(B)
    rows = np.flatnonzero(down < .175)
    for sg in (-1, 1):
        P, su, sv = strip(G, N, across, down, sg * .078, .017, rows, .0045, n=7)
        head = np.array([sg * .042, cy - ay * .93, zb + .012]) + np.linspace(-.017, .017, 7)[:, None] * [1., 0, 0]
        k = np.linspace(0, 1, 9)[:-1, None, None]
        P = np.concatenate([head[None] * (1 - k) + (P[:1] + [0, -.004, 0]) * k + (4 * k * (1 - k)) * [0, -.012, 0], P])
        Ld = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, 3], axis=0), axis=1))])
        for _ in range(3):
            P[1:-1] = .25 * P[:-2] + .5 * P[1:-1] + .25 * P[2:]
        Pf = P.reshape(-1, 3)
        Fq = sheet(P)[1]
        nq = vert_normals(Pf, tris_of(Fq))
        if (nq[:, 1]).sum() > 0:                                    # наружу — это назад
            Fq = Fq[:, ::-1].copy()
        v, t, u, w, inner = thicken(Pf, Fq, .008, (np.broadcast_to(np.linspace(-.017, .017, 7)[None], P.shape[:2]).reshape(-1),
                                                  np.broadcast_to((Ld[-1] - Ld)[:, None], P.shape[:2]).reshape(-1)))
        M.add(v, t, np.where(inner[t].any(1), PID['inner'], PID['lappet']), np.stack([u, w], 1))
    # твёрдое
    M.add(Hd['mV'], Hd['mT'], PID['mitre'])
    M.add(Hd['sV'], Hd['sT'], PID['staff'])
    M.add(Hd['cV'], Hd['cT'], PID['crook'])
    M.add(Hd['bV'], Hd['bT'], PID['book'])
    # застёжка: лента между углами плаща и круглая бляха посередине
    cols = int(Ck['cols']); G0 = Ck['V0'].reshape(-1, cols, 3)
    cs = [g.push_out(d3, (c + [np.sign(c[0]) * -.010, 0, -.010])[None], .001)[0] for c in (G0[0, 0], G0[0, -1])]
    cv, ct, cuv = chest_ribbon(g, d1, cs[0], cs[1], sag=.030, w=.019, hh=.0060)
    M.add(cv, ct, PID['collar'], cuv)
    zm = (cs[0][2] + cs[1][2]) / 2 - .030
    cm = np.array([0, front_y(g, d1, 0, zm) + .004, zm])
    bv, bt = brooch(cm, unit(g.grad(d1, cm[None], .012)[0] + [0, .8, 0]), 1.45)
    M.add(bv, bt, PID['clasp'])
    top = max(v[:, 2].max() for v in M.V)                           # рост держим по митре, завиток посоха чуть выше
    return M.done(TOP + (HEIGHT - TOP) * (top - TOP) / (Hd['mV'][:, 2].max() - TOP), PID['ped'])


def chips():
    """Выщербины постамента: середина и размер."""
    return [(np.array([.372 * np.cos(np.radians(a)), .372 * np.sin(np.radians(a)), TOP - z]), r) for a, r, z in ((150, .030, .012), (262, .026, .014), (20, .020, .060))]


def cut():
    """Тяжёлая модель, разрезанная на тело и правую руку с посохом: в игре рука поднимает посох и бьёт его верхом."""
    H, B = need('high'), need('body'); k = float(H['k'])
    mov = arm_mask(H, B, 'R', PID['sleeve'], (PID['skin'], PID['under'], PID['cuff']), k) | np.isin(H['pid'], (PID['staff'], PID['crook']))
    return split_heavy(H, mov, [(*ball(fig(B['j_upperarm01.R'], k), .046), PID['sleeve'])])


def solid():
    """Сплошной камень с выщербинами на кромке постамента."""
    return split_solid(need('cut'), chips(), close=.006)


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Лицу, кистям, митре и посоху — больше треугольников и места на карте."""
    B, k = need('body'), float(need('high')['k'])
    g = Grid()
    Vf, T, nb, hid = split_mesh(need('solid'))
    V = fig(Vf, 1 / k)                                              # приметы тела заданы в размерах сборки
    hv = B['V'][B['w_head'] > .5]; top = hv[:, 2].max()
    (xs, ys), e, zc = staff_place(B)
    near = lambda c, r: np.exp(-(np.linalg.norm((V - c) / r, axis=1)) ** 2)
    face = near([0, hv[:, 1].max() - .03, top - .105], [.075, .06, .085])
    hand = near(B['j_finger3-1.R'], [.06, .06, .06]) + near(B['j_finger3-1.L'], [.06, .06, .06])
    mit = smooth(V[:, 2], top - .07, top - .04) * (np.hypot(V[:, 0], V[:, 1]) < .14)
    crook = near(np.array([xs, ys, zc]) + e * R0, [.11, .05, .11])
    shaft = (np.hypot(V[:, 0] - xs, V[:, 1] - ys) < .04) * (V[:, 2] > TOP + .01)
    bk = near(book_frame(B)[0], [.09, .06, .10])
    keep = np.clip(.10 - .08 * (V[:, 2] < TOP - .004) + .45 * face + .7 * hand + .4 * mit + .7 * crook + .45 * shaft + .3 * bk, 0, .9)
    dense = 1 + 1.6 * face + 1.0 * hand + .5 * mit + .4 * crook + .4 * bk - .35 * (V[:, 2] < TOP - .004)
    v, t, uv = decimate_uv(Vf, T, TRIS, keep * (1 - hid), dense * (1 - .65 * hid), keep_factor=.35, overlap=True)
    return {'V': v, 'T': t, 'UV': uv, 'mov': split_who(Vf, nb, v, t)}


def gbuf():
    """Места точек карты на тяжёлой модели."""
    return split_places(need('low'), need('cut'), need('solid'), NMAP, PID, MISS)


def relief(P, pid, par, D, B):
    """Резьба по частям: высота (в единицах статуи), доля бронзы и спокойствие камня (1 — гладко, 0 — весь мелкий рельеф) по точкам карты. P — в размерах сборки."""
    n = len(P)
    h, br, soft = np.zeros(n), np.zeros(n), np.zeros(n)
    u, v = par[:, 0].astype(float), par[:, 1].astype(float)
    RAIL, PAT = .0024, .0016

    def band(m, t, s, half, fill, gold=1.0):
        """Кайма: два валика по краям и узор между ними. t — поперёк от середины, s — вдоль."""
        rails = np.maximum(bump(t[m] - half, .0034), bump(t[m] + half, .0034))
        inside = np.abs(t[m]) < half - .002
        hh = np.maximum(rails * RAIL, np.where(inside, fill(s[m], t[m]), 0) * PAT)
        h[m] = np.maximum(h[m], hh); br[m] = np.maximum(br[m], np.clip(hh / PAT, 0, 1) * gold)

    # риза: кайма по подолу
    m = pid == PID['dress']
    vmax = float(D['v'].max())
    band(m & (v > vmax - .085) & (v < vmax - .012), v - (vmax - .048), u, .022, lambda s_, t: lozenges(s_, t, .030, .0030), .8)
    # рукава: кайма по раскрытию
    m = pid == PID['sleeve']
    band(m & (v < .05), v - .024, u, .0165, lambda s_, t: lozenges(s_, t, .026, .0026), .8)
    # плащ: широкая кайма по кромкам и подолу
    m = pid == PID['cloak']
    band(m & (u < .074), u - .036, v, .028, lambda s_, t: roundels(s_, t, .056, .0170))
    # полоса на спине: кресты в ромбах
    m = pid == PID['orph']
    band(m, u, v, .040, lambda s_, t: np.maximum(lozenges(t, s_, .080, .0042), roundels(s_ + .040, t, .080, .0140)))
    dark = np.zeros(n); dark[m] = 1 - 2 * smooth(h[m], .0004, .0010)    # резьба в золоте, поле между ней тёмное: издали полоса чёткая, а не сплошная
    back(Back(need('cloak'), P, pid == PID['cloak'])).lay(h, br, dark)
    # ленты митры: валики, ромбы, внизу бахрома
    m = pid == PID['lappet']
    band(m & (v > .02), u, v, .0125, lambda s_, t: lozenges(t, s_, .024, .0024), .8)
    fr = m & (v <= .02)
    h[fr] = .0012 * np.cos(2 * np.pi * u[fr] / .0058); br[fr] = .5
    # манжеты, лента застёжки
    m = pid == PID['cuff']
    h[m] = lozenges(u[m], v[m], .020, .0024) * .0012; br[m] = .75
    m = pid == PID['collar']
    h[m] = np.maximum(bump(np.abs(u[m]) - .0145, .003) * .0012, roundels(v[m], u[m], .026, .0070) * .0014); br[m] = .8
    # митра: бронза на ободе, кресте и полосе; по ободу ряд кругов
    m = pid == PID['mitre']
    dims = mitre_dims(B)
    bnd, mark, edge, _ = mitre_marks(P[m], dims)
    th = np.arctan2(P[m][:, 0], P[m][:, 1] - dims[1]) * dims[2]
    h[m] = bnd * roundels(th, P[m][:, 2] - dims[0] - .019, .038, .0105) * .0014
    br[m] = np.maximum(np.maximum(bnd, mark) * .88, edge * 1.0)
    # книга: накладки
    m = pid == PID['book']
    c, Mb = book_frame(B)
    q = (P[m] - c) @ Mb.T
    br[m] = book_marks(q)[1] * .9
    h[m] = np.where(book_pages(q), .0005 * np.cos(2 * np.pi * q[:, 2] / .0042), 0)          # листы
    br[pid == PID['crook']] = 1; br[pid == PID['clasp']] = .88
    soft[:] = .45
    soft[np.isin(pid, [PID['mitre'], PID['book'], PID['staff'], PID['crook']])] = .7
    soft[pid == PID['skin']] = 1; soft[pid == PID['ped']] = 0
    return h, br, soft, dark


def back(K):
    """Спина плаща: от полосы к плечам поднимаются две каймы — вместе с ней крест вилкой, по полотну расширенные кресты, по подолу кайма с кругами."""
    inner = K.side > .068                                           # боковые кромки спереди не трогаем
    ax, half = .062, .034
    K.clear = inner & (K.hem < .086)
    s = K.across(); x = np.abs(s); z = K.z
    # кресты по сторонам от полосы
    for n, q0 in ((0, .44), (1, .44), (2, .44)):
        for sg in (-1, 1):
            y = z - (TOP + .014 + ax + half + .100 + n * .165); xx = K.across(sg * q0); f = (np.abs(y) < .07) & (np.abs(xx) < .06)
            c = np.full(len(x), 9.); c[f] = cross_sign(xx[f], y[f] / 1.15, .043)
            K.put(emboss(c, .0060), smooth(-c, 0, .0012), .0046)
            K.dark = np.maximum(K.dark, .40 * smooth(.008 - c, 0, .008) * (c < 1))
    # вилка: каймы от полосы к плечам
    t = (z - (.800 + 1.15 * x)) / np.hypot(1, 1.15); w = (x > .046) & inner
    K.border(t, x + z, .024, lambda s_, t_: lozenges(s_, t_, .052, .0050), w, .0052)
    # подол
    K.border(K.hem - ax, s, half, lambda s_, t_: roundels(s_, t_, .088, .0205), inner, .0052)
    return K


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G, k = need('gbuf'), float(need('high')['k'])
    pid = G['pid']; B = need('body')
    P = fig(G['P'].astype(np.float64), 1 / k)
    h, br, calm, dark = relief(P, pid, G['par'], need('dress'), B)
    M = bake_maps(G, need('solid')['d'], h, br, calm, lone=need('solid')['body'], ped=pid == PID['ped'], skin=pid == PID['skin'], bright=pid == PID['crook'], hair=np.zeros(len(pid), bool),
                  worn=[pid == PID['dress'], pid == PID['cloak']], face=(pid == PID['skin']) & (P[:, 2] > B['j_neck01'][2] + .03), seed=43)
    c, Mb = book_frame(B)                                           # страницы светлее обложки: канал рёбер поднят, как на стёртой кромке
    pages = np.zeros(len(pid), bool); pages[pid == PID['book']] = book_pages((P[pid == PID['book']] - c) @ Mb.T)
    d = M['d'].copy(); px = d[G['mask']]
    px[pages & G['hit'], 2] = np.maximum(px[pages & G['hit'], 2], 215)
    cover = (pid == PID['book']) & ~pages & G['hit'] & (br < .2)    # а кожа обложки темнее руки, которая на ней лежит
    px[cover, 0] = np.round(px[cover, 0] * .68)
    m = pid == PID['mitre']                                         # клин между рогами темнее: раздвоенный верх читается сверху
    wall = np.zeros(len(pid), bool); wall[m] = mitre_marks(P[m], mitre_dims(B))[3]
    px[wall, 0] = np.round(px[wall, 0] * .62)
    rim = np.isin(pid, [PID['inner'], PID['sleeve']])               # изнанка и кромки рукавов без светлой стёртой каймы: в тёмном камне она белой ниткой
    px[rim, 2] = np.minimum(px[rim, 2], 150)
    d[G['mask']] = px; d = spread(d, G['mask'])
    return tint({'n': M['n'], 'd': d}, G['mask'], dark * G['hit'])


def arm_weights(P, mov):
    """Рука с рукавом идёт за плечом, предплечье — ещё и за локтем, посох с кистью — ещё и за кистью. Плащ над рукой отчасти идёт за ней: иначе рукав прошёл бы сквозь него."""
    B, k = need('body'), float(need('high')['k'])
    C, E, W = (fig(B[f'j_{b}.R'], k) for b in ('upperarm01', 'lowerarm01', 'wrist'))
    if not mov:
        return near_arm(P, C, E, .22)
    f = unit(W - E); (xs, ys), _, _ = staff_place(B); s = fig([xs, ys, 1], k)
    st = (np.hypot(P[:, 0] - s[0], P[:, 1] - s[1]) < RS * 1.6) | (P[:, 2] > C[2] + .10)      # древко и завиток
    return np.stack([np.ones(len(P)), np.maximum(smooth((P - E) @ unit(f + unit(E - C)), -.03, .03), st), np.maximum(smooth((P - W) @ f, -.012, .012) * (P[:, 2] > W[2] - .06), st)], 1)


def pack_():
    """Файлы для сайта: models/bishop.bin с обломками и тенью, две карты."""
    L, S, B, k = need('low'), need('solid'), need('body'), float(need('high')['k'])
    (xs, ys), e, zc = staff_place(B); c = np.array([xs, ys, zc])
    tips = [(c + e * R0, .065), (c - [0, 0, .06], .035), (c - [0, 0, .16], .030), (c - [0, 0, .26], .030)]
    return write_statue(NAME, L, need('bake'), S['d'], DMAP, SHARDS, shadow=SHADOW, arm=robe_arm(
        B, k, L, S, arm_weights, waist=(.42, .90), neck=(1.215, 1.275), chin=(1.195, 1.225), nape=(0, -.012, 1.25), eye=(.015, .010), brow=(1.42, .075),
        joints=[fig(B[f'j_{b}.R'], k) for b in ('upperarm01', 'lowerarm01')] + [fig([xs, ys, B['j_finger3-1.R'][2]], k)],
        axes=[(1, 0, 0), (1, 0, 0), (.95, .3, 0)], tips=[(fig(q, k), r) for q, r in tips], shards=[SHARDS - 5, 5], tris=[SHADOW - 480, 480], more=[book_frame(B)[0]]))      # посох наклоняется чуть к середине: низ уходит наружу, мимо плаща


MAKE = {'body': body, 'bodygrid': bodygrid, 'dress': dress, 'g1': g1, 'sleeves': sleeves, 'g3': g3, 'cloak': cloak, 'hard': hard, 'high': high, 'cut': cut, 'solid': solid, 'low': low,
        'gbuf': gbuf, 'bake': bake, 'pack': pack_, 'maps': lambda: write_maps(NAME, need('bake'), DMAP)}
DEPS = {'bodygrid': ['body'], 'dress': ['bodygrid'], 'g1': ['dress'], 'sleeves': ['g1'], 'g3': ['sleeves'], 'cloak': ['g3'], 'hard': ['body'], 'high': ['cloak', 'hard'],
        'cut': ['high'], 'solid': ['cut'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake'], 'maps': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)


def show(what):
    skin = (.6, .55, .5)
    if what in ('body', 'hard'):
        B, Hd = need('body'), need('hard')
        P = [(B['V'], B['F'], skin), (Hd['mV'], Hd['mT']), (Hd['sV'], Hd['sT'], (.5, .42, .32)), (Hd['cV'], Hd['cT'], (.6, .5, .3)), (Hd['bV'], Hd['bT'], (.45, .5, .6))]
        render(P, WORK / 't/b-body.png', views=((0, 5), (50, 8), (180, 5), (-90, 5)), size=(600, 1200), center=(0, 0, .87), span=1.6)
        render(P, WORK / 't/b-hands.png', views=((0, 0), (40, 20), (-40, 20), (0, 60)), size=(700, 700), center=(.05, .1, 1.12), span=.5)
        render(P, WORK / 't/b-head.png', views=((0, 5), (40, 10), (180, 30), (90, 5)), size=(600, 700), center=(.08, 0, 1.40), span=.5)
    if what == 'cloak':
        BG, D, Sl, Ck, Hd = need('bodygrid'), need('dress'), need('sleeves'), need('cloak'), need('hard')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Ck['V'], Ck['F'], (.5, .45, .55)), (Hd['mV'], Hd['mT']),
             (Hd['sV'], Hd['sT'], (.5, .42, .32)), (Hd['cV'], Hd['cT'], (.6, .5, .3)), (Hd['bV'], Hd['bT'], (.45, .5, .6))]
        render(P, WORK / 't/b-cloak.png', views=((0, 5), (50, 8), (180, 5), (-90, 5), (180, 55)), size=(600, 1200), center=(0, 0, .87), span=1.6)
    if what == 'high':
        H = need('high')
        col = np.array([(.62, .6, .58), (.45, .5, .58), (.42, .47, .56), (.5, .46, .55), (.55, .55, .6), (.7, .55, .3), (.5, .42, .32), (.45, .5, .6), (.55, .5, .35), (.4, .42, .46),
                        (.3, .3, .34), (.45, .5, .58), (.65, .5, .3), (.6, .5, .35), (.65, .5, .3), (.6, .5, .3)])
        P = [(H['V'], H['T'][H['pid'] == i], tuple(col[i])) for i in range(16) if (H['pid'] == i).any()]
        render(P, WORK / 't/b-high.png', views=((0, 5), (45, 8), (180, 5), (180, 55), (0, 55)), size=(700, 1400), center=(0, 0, .82), span=1.7, samples=32)
        render(P, WORK / 't/b-high-top.png', views=((0, 0), (40, 10), (180, 20)), size=(900, 900), center=(.05, 0, 1.30), span=.7, samples=32)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], WORK / 't/b-low.png', views=((0, 5), (45, 8), (180, 5), (180, 55)), size=(700, 1400), center=(0, 0, .82), span=1.7, flat=True)
    if what == 'pack':                                              # силуэт лёгкой модели — так фигура читается издали
        L = need('low')
        render([(L['V'], L['T'])], WORK / 'accept/b-silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5)), size=(500, 1000), center=(0, 0, .82), span=1.72, black=True, samples=4)


if __name__ == '__main__':
    assert MPFB or 'body' not in FORCE, 'нужен путь к данным основы: --mpfb ПУТЬ/mpfb2/src/mpfb/data'
    for a in ARGS or ['pack']:
        need(a)
        if '--show' in sys.argv:
            show(a)
