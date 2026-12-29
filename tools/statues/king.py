"""Король: старый, прямой, тяжёлый. Меч остриём вниз, обе ладони на навершии; борода цельной массой, мантия с меховым воротником,
корона с дугами и крестом. Тело из основы человека, ткань симуляцией, резьба в картах — тот же путь, что у королевы.
  python tools/statues/king.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: body dress sleeves hair cloak beard fur crown sword high solid low gbuf bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache.
--draft — грубая ткань для примерки, --show — картинки шага в .work/t, --only — пересчитать только названные шаги."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *
from common import _hash

NAME = 'king'
HEIGHT = 1.93                      # высота готовой статуи
DESIGN = 1.74                      # в этих размерах фигура собирается; в конце она увеличивается до HEIGHT, постамент остаётся прежним
ABOVE = .145                       # сколько над макушкой занимают корона и крест
TRIS = 22000                       # треугольников в лёгкой модели
NMAP, DMAP = 1536, 960             # стороны карт: нормали; тень, бронза и рёбра
SHARDS = 26
SHADOW = 2600
MISS = (.08, .03)                  # наибольшая доля промахов запекания: у одной части и по всей карте
SWORD_Y = .200                     # где стоит меч: перед фигурой, в размерах сборки
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set() if '--look' in sys.argv else set(ARGS)      # --look: только показать готовое
FINE = '--draft' not in sys.argv          # --draft: грубая ткань для примерки, втрое быстрее


# ---------- тело ----------
def body():
    h = Human(MPFB)
    h.target('macrodetails/caucasian-male-old')
    h.target('macrodetails/universal-male-old-maxmuscle-averageweight', .55)
    h.target('macrodetails/universal-male-old-averagemuscle-averageweight', .45)
    h.target('macrodetails/proportions/male-old-maxmuscle-averageweight-idealproportions', .5)
    h.target('torso/measure-shoulder-dist-incr', .5)
    h.target('head/head-age-incr', .5)
    h.target('head/head-square', .35)
    h.target('eyebrows/eyebrows-trans-down', .55)
    h.target('eyebrows/eyebrows-trans-forward', .5)
    h.target('nose/nose-hump-incr', .45)
    h.target('nose/nose-scale-vert-incr', .25)
    h.target('nose/nose-volume-incr', .3)
    h.target('mouth/mouth-angles-down', .5)
    for s in 'lr':
        side = 'left' if s == 'l' else 'right'
        h.target(f'cheek/{s}-cheek-bones-incr', .9)
        h.target(f'cheek/{s}-cheek-volume-decr', .4)
        h.target(f'eyes/{s}-eye-bag-incr', .8)
        h.target(f'eyes/{s}-eye-eyefold-down', .5)
        h.target(f'expression/units/caucasian/eye-{side}-closure', .26)
        h.target(f'expression/units/caucasian/eyebrows-{side}-down', .5)
        h.target(f'hands/{s}-hand-fingers-distance-decr', 1.0)
    J = h.joints()
    R, S = {}, {'head': 1.08, 'wrist.L': 1.14, 'wrist.R': 1.14, 'foot.L': .45, 'foot.R': .45}      # ступни спрятаны под подолом
    R['upperleg01.L'] = rot([0, 1, 0], -3.0)
    R['upperleg01.R'] = rot([0, 1, 0], 3.0)
    # руки: ладони вниз, на навершии меча перед собой, правая поверх левой
    foot = h.v[h.part('body')[1]][:, 2].min()
    ys = SWORD_Y / ((DESIGN - ABOVE - TOP) / 17.18) + .25             # место меча в единицах основы (точный масштаб считает statue_body)
    for side, sx in (('L', -1), ('R', 1)):
        top = side == 'R'
        Ra, n0, d0 = solve_arm(h, J, side,
                               wrist=np.array([sx * .60, ys - .10 + .04 * top, 2.62 + .27 * top]),
                               palm=[sx * .10, -.22, -1], fingers=[-sx * .93, .10 + .10 * top, -.30],
                               elbow=np.array([sx * 5.0, -1.0, 4.0]))
        R.update(Ra)
        s = '.' + side
        Wm = h.frames(R, None, J)['wrist' + s][:3, :3]
        log('  ладонь смотрит', np.round(Wm @ n0, 2), 'пальцы', np.round(Wm @ d0, 2), 'локоть', np.round(h.moved('lowerarm01' + s, J['lowerarm01' + s][0]), 2), 'запястье', np.round(h.moved('wrist' + s, J['wrist' + s][0]), 2))
        ax = unit(np.cross(n0, d0))        # ось сгиба пальцев
        d3 = unit(J['finger3-1' + s][1] - J['finger3-1' + s][0])

        def close(f, part=1.0):
            """Поворот вокруг нормали ладони, который кладёт палец рядом со средним."""
            df = unit(J[f'finger{f}-1' + s][1] - J[f'finger{f}-1' + s][0])
            a, b = df - n0 * (df @ n0), d3 - n0 * (d3 @ n0)
            return rot(n0, np.degrees(np.arctan2(n0 @ np.cross(a, b), a @ b)) * part)
        for f in '2345':
            for i, a in enumerate((24, 24, 16) if not top else (16, 22, 14)):
                R[f'finger{f}-{i + 1}{s}'] = rot(ax, a * (1 + .1 * (int(f) - 2))) @ (close(f) if i == 0 and f != '3' else np.eye(3))
        d1 = unit(J['finger1-3' + s][1] - J['finger1-1' + s][0]); d2 = unit(J['finger2-1' + s][1] - J['finger2-1' + s][0])
        R['finger1-1' + s] = rot(unit(np.cross(d1, d2)), np.degrees(np.arccos(np.clip(d1 @ d2, -1, 1))) * .62)      # большой палец прижат
        R['finger1-2' + s] = rot(ax, 6)
    B = statue_body(h, h.pose(R, S), J, DESIGN, above=ABOVE, narrow=-.04)
    # приметы лица по профилю: кончик носа, рот, подбородок — от них строятся борода и усы
    V = B['V']; hd = (B['w_head'] > .5) & ~B['eye']
    pr = V[hd & (np.abs(V[:, 0]) < 1e-3) & (V[:, 1] > float(B['j_head'][1]))]
    ze = float(B['j_eye.L'][2])
    zs = np.arange(ze - .13, ze, .001)
    y = np.array([pr[np.abs(pr[:, 2] - z) < .005][:, 1].max() if (np.abs(pr[:, 2] - z) < .005).any() else -1 for z in zs])
    i_nose = int(y.argmax())
    lo = y[:i_nose]; n = np.arange(len(lo))
    i_sub = int(np.argmin(np.where(n > i_nose - 26, lo, 9)))                            # щель рта
    i_chin = int(np.argmax(np.where((zs[:i_nose] < zs[i_nose] - .045) & (zs[:i_nose] > zs[i_nose] - .075), lo, -9)))    # подбородок — самый выступающий ниже рта
    B['f_nose'] = np.array([0, y[i_nose], zs[i_nose]]); B['f_mouth'] = np.array([0, y[i_sub], zs[i_sub]])
    B['f_chin'] = np.array([0, y[i_chin], zs[i_chin]])
    hv = V[hd]
    B['f_ear'] = hv[hv[:, 0].argmax()]
    log('лицо: нос', np.round(B['f_nose'], 3), 'рот', np.round(B['f_mouth'], 3), 'подбородок', np.round(B['f_chin'], 3), 'ухо', np.round(B['f_ear'], 3))
    log('макушка', np.round(B['j_headtop'], 3), 'глаза', np.round(B['j_eye.L'], 3), 'шея', np.round(B['j_neck01'], 3), 'плечо', np.round(B['j_upperarm01.L'], 3),
        'запястья', np.round(B['j_wrist.L'], 3), np.round(B['j_wrist.R'], 3), 'костяшки', np.round(B['j_finger3-1.L'], 3), np.round(B['j_finger3-1.R'], 3))
    return B


def bodygrid():
    """Тело плотнее (одно деление)."""
    B = need('body')
    w = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']
    V, F, w = subdivide(B['V'], [list(x) for x in B['F']], 1, (w,))
    return {'V': V, 'F': np.array(F, np.int32), 'arm': w}


def dress():
    """Длинный камзол до пола: лиф по торсу, ниже бёдер ткань висит почти прямо. Перед мечом полотно прижато — клинок стоит перед ним, не в нём."""
    D = gown(need('body'), need('bodygrid'), FINE, seed=5, hem=.205, flutes=7, depth=.040, length=1.03)
    V = D['V']
    w = 1 - smooth(np.abs(V[:, 0]), .030, .075)
    V[:, 1] -= w * np.maximum(V[:, 1] - (SWORD_Y - .017), 0)
    return D


def g1():
    """Поле расстояний: тело и камзол."""
    BG, D = need('bodygrid'), need('dress')
    dv, dt, _ = thicken(D['V'], D['F'], .008, levels=0)
    return {'d': solid_grid([(BG['V'], tris_of(BG['F'])), (dv, dt)])}


def sleeves():
    """Рукава: широкие, но без длинной петли — руки вытянуты к мечу."""
    return bell_sleeves(need('body'), need('dress'), need('g1')['d'], FINE, r0=.045, drop=.028, flare=.006, end=.30, creases=(.16, .026, .05))


def clothed():
    """Замкнутые сетки, на которые ложатся волосы и борода: тело, камзол, рукава."""
    BG, D, Sl = need('bodygrid'), need('dress'), need('sleeves')
    P = [(BG['V'], tris_of(BG['F']))]
    for C in (D, Sl):
        v, t, _ = thicken(C['V'], C['F'], .008, levels=0)
        P.append((v, t))
    return P


def hair():
    """Волосы: одна оболочка по голове, длинные, уходят за плечи под мантию."""
    B = need('body')
    top = float(B['j_headtop'][2])
    V, T = hair_shell(clothed(), top=top, eye=float(B['j_eye.L'][2]), ear=B['f_ear'], neck=float(B['j_neck01'][2]), yc=HAIR_Y, open_w=.056, mass=.031, lock=.030, tip=.03,
                      band=(top - .068, top - .020, .0065), h=.0015 if FINE else .0022)
    log('волосы: треугольников', len(T))
    return {'V': V, 'F': T}


def g3():
    """Поле расстояний: тело, камзол, рукава и волосы — на всё это ляжет мантия."""
    Hr = need('hair')
    return {'d': solid_grid(clothed() + [(Hr['V'], Hr['F'])])}


def cloak():
    """Мантия: тяжёлая, сзади 6 пологих складок."""
    return cape(need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('g3')['d'], FINE, seed=31, flutes=6, depth=.0125, wrap=(128, 46, 12), rmax=.272)


FUR_W, FUR_T = .100, .0165         # меховой воротник: ширина полосы по мантии и толщина валика


def fur():
    """Меховой воротник: толстый валик поверх мантии по плечам, от застёжки до застёжки. Неровности меха — буграми, мелкий ворс картой."""
    from scipy.spatial import cKDTree
    from scipy.ndimage import zoom
    Ck = need('cloak')
    cols = int(Ck['cols']); G = Ck['V'].reshape(-1, cols, 3)
    dl = float(np.linalg.norm(G[1] - G[0], axis=1).mean())
    nr = int(FUR_W / dl) + 1
    c0, c1 = int(cols * .035), cols - int(cols * .035)              # у самых застёжек меха нет: они лежат на ткани
    band = G[:nr, c0:c1]
    k = 4
    P = np.stack([zoom(band[..., i], (k, k), order=1) for i in range(3)], -1)
    Lr = np.linspace(0, 1, P.shape[0])[:, None] * np.ones(P.shape[1])[None]
    q = np.ones(P.shape[0])[:, None] * np.linspace(-1, 1, P.shape[1])[None]
    t = FUR_T * (.62 + .38 * np.sin(np.pi * np.clip(Lr, 0, 1)) ** .6) * (.75 + .25 * smooth(1 - np.abs(q), 0, .12))      # к краям полосы валик тоньше
    P = P.reshape(-1, 3); t = t.reshape(-1)
    t = t * (.86 + .28 * fbm(P, 34, 2, 5))                          # бугры меха
    tree = cKDTree(P)

    def fn(p):
        d, i = tree.query(p, workers=3, distance_upper_bound=.06)
        i = np.minimum(i, len(P) - 1)
        return np.where(np.isfinite(d), d - t[i], .05)
    V, F = sdf_mesh(fn, P.min(0) - .03, P.max(0) + .03, .0016 if FINE else .0026)
    log('мех: треугольников', len(F))
    return {'V': V, 'F': F}


def beard_flow(P, B):
    """Координата поперёк прядей бороды: пряди идут от щёк и губ вниз и сходятся к концу бороды. Возвращает u (−1…1 поперёк) и s (0 у подбородка, 1 у конца)."""
    C = B['f_chin']
    s = (C[2] + .012 - P[..., 2]) / BEARD_L
    a = BEARD_W * np.where(s > 0, (1 - .30 * np.clip(s, 0, 1) ** 1.5), 1 + .25 * np.clip(-s * BEARD_L / .06, 0, 1))
    u = P[..., 0] / a
    return u + .07 * np.sin(s * 7.5 + 1.2 * np.tanh(P[..., 0] / .015)), s


BEARD_L, BEARD_W = .150, .060      # длина бороды от подбородка и её полуширина у челюсти
LOCKS = np.array([-1.25, -.78, -.30, .22, .70, 1.25])      # границы крупных прядей поперёк бороды


def lock_wave(u):
    """Крупные пряди: круглые валики разной ширины с ложбинами между ними, 0…1."""
    i = np.clip(np.searchsorted(LOCKS, u) - 1, 0, len(LOCKS) - 2)
    t = (u - LOCKS[i]) / (LOCKS[i + 1] - LOCKS[i]) * 2 - 1
    return np.sqrt(np.clip(1 - t * t, 0, 1))


def beard():
    """Борода и усы одной каменной массой: по щекам и подбородку лежит на лице, ниже — цельный клин до груди с пятью крупными прядями.
    Конец тупой, общий: отдельных концов у прядей нет."""
    from scipy.ndimage import gaussian_filter
    B = need('body')
    C, Mo, No, E = B['f_chin'], B['f_mouth'], B['f_nose'], B['f_ear']
    ex, ey, ez = abs(float(E[0])), float(E[1]), float(E[2])
    h = .0014 if FINE else .0022
    g = Grid(lo=(-.11, -.03, C[2] - BEARD_L - .03), hi=(.11, C[1] + .075, No[2] + .012), h=h)
    parts = clothed()
    V = np.concatenate([p[0] for p in parts]); n = np.cumsum([0] + [len(p[0]) for p in parts])
    T = np.concatenate([p[1] + n[i] for i, p in enumerate(parts)])
    d = g.sdf(g.filled(g.solid(V, T)), blur=1.2)
    X, Y, Z = [(g.lo[i] + (np.arange(g.n[i]) + .5) * h).astype(np.float32).reshape([-1 if j == i else 1 for j in range(3)]) for i in range(3)]
    ax = np.abs(X)
    zc, zm = float(C[2]), float(Mo[2])
    # граница бороды на лице: под нижней губой, от углов рта поднимается по щеке к виску
    zline = zm - .014 + .020 * smooth(ax, .010, .030) + .068 * smooth(ax, .030, .070) ** 1.15
    on = smooth(zline - Z, 0, .010) * smooth(Y, ey + .004, ey + .016)
    th = (.007 + .010 * smooth(zline - Z, 0, .05)) * on
    f1 = np.where(on > 0, d - th, .02)
    f1 = np.maximum(f1, -(d + .006))
    # клин ниже подбородка
    s = (zc + .012 - Z) / BEARD_L
    sc = np.clip(s, 0, 1)
    a = BEARD_W * (1 - .30 * sc ** 1.5) * np.sqrt(np.clip(1 - sc ** 5, 0, 1))
    P = np.stack(np.broadcast_arrays(X, Y, Z), -1)
    u, _ = beard_flow(P, B)
    del P
    lw = lock_wave(u)
    # перёд клина: от подбородка чуть вперёд и вниз, к концу ложится на грудь
    chest = float(C[1]) - .004
    yf = float(C[1]) + .016 + .012 * np.sin(np.pi * sc ** .8) - (float(C[1]) + .016 - chest) * sc ** 2.2
    yf = yf - .034 * (1 - np.sqrt(np.clip(1 - (ax / np.maximum(a, 1e-4)) ** 2, 0, 1)))      # с боков клин скруглён назад
    yf = yf + .0050 * (lw - .6) * smooth(s, -.1, .12)                                    # крупные пряди
    tipz = zc + .012 - BEARD_L * (1 - .05 * (1 - lw))                                   # нижний край чуть волнится по прядям, но общий
    f2 = np.maximum(np.maximum(ax - a, Y - yf), np.maximum(Z - (zc + .014), tipz - Z))
    f2 = np.maximum(f2, -(Y - (ey - .01)))
    # усы: два валика от середины под носом в стороны и вниз, концы уходят в бороду
    def seg(p, q, r0, r1):
        pq = q - p
        t = np.clip(((X - p[0]) * pq[0] + (Y - p[1]) * pq[1] + (Z - p[2]) * pq[2]) / (pq @ pq), 0, 1)
        return np.sqrt((X - p[0] - t * pq[0]) ** 2 + (Y - p[1] - t * pq[1]) ** 2 + (Z - p[2] - t * pq[2]) ** 2) - (r0 + (r1 - r0) * t)
    def onface(x, z, lift):
        ys = np.arange(float(No[1]) + .01, 0, -.0007)
        dd = g.at(d, np.stack([np.full(len(ys), x), ys, np.full(len(ys), z)], 1))
        return np.array([x, ys[np.argmax(dd < lift)], z])
    f3 = None
    for sg in (-1, 1):
        pts = [onface(sg * x, zm + dz, lift) for x, dz, lift in ((.004, .0125, .004), (.021, .009, .004), (.036, -.006, .0035), (.045, -.030, .002))]
        for (p, q), (r0, r1) in zip(zip(pts[:-1], pts[1:]), ((.0085, .0085), (.0085, .0075), (.0075, .0060))):
            e = seg(p, q, r0, r1)
            f3 = e if f3 is None else np.minimum(f3, e)
    f = np.minimum(np.minimum(f1, f2), f3)
    k = .006                                                         # части сливаются плавно
    for o in (f1, f2, f3):
        f = f - .25 * np.clip(k - np.abs(f - o), 0, k) ** 2 / k * (o < f + k)
    V, T = g.mesh(gaussian_filter(f.astype(np.float32), 1.2))
    log('борода: треугольников', len(T))
    return {'V': V, 'F': T}


def crown():
    """Корона короля: широкий обод с камнями, четыре высоких зубца-листа и четыре малых, свод с четырьмя дугами, держава и крест."""
    B, BG = need('body'), need('bodygrid')
    top = float(B['j_headtop'][2])
    z0, hb = top - .064, .042
    hv = BG['V'][(BG['V'][:, 2] > z0) & (BG['V'][:, 2] < z0 + hb) & (np.abs(BG['V'][:, 0]) < .12) & (BG['V'][:, 2] > top - .08)]
    ax = np.abs(hv[:, 0]).max() + .0085
    cy = (hv[:, 1].max() + hv[:, 1].min()) / 2
    ay = (hv[:, 1].max() - hv[:, 1].min()) / 2 + .0085
    Rm = (ax + ay) / 2
    log('корона: полуоси', round(float(ax), 4), round(float(ay), 4), 'середина', round(float(cy), 4))
    N = 4
    zd = top + .040                                                 # верх свода
    zo = zd + .012                                                  # середина державы
    ro = .0175
    zx0, zx1 = zo + ro - .004, top + ABOVE                          # крест
    xc = (zx0 + zx1) / 2 + .006                                     # перекладина чуть выше середины

    def fn(p):
        x, y, z = p[:, 0] / ax, (p[:, 1] - cy) / ay, p[:, 2]
        rho = np.hypot(x, y) * Rm
        th = np.arctan2(x, y)                                   # 0 — спереди
        zz = z - z0
        R = Rm + .16 * zz
        e = rho - R
        sec = 2 * np.pi / N
        s = ((th + sec / 2) % sec - sec / 2) * Rm               # дуга от середины высокого зубца
        s2 = (th % sec - sec / 2) * Rm                          # от середины малого
        yy = zz - hb
        # высокий зубец: лист на ножке с двумя боковыми лепестками
        d = np.maximum(np.abs(s) - (.013 - yy * .12), np.maximum(-yy, yy - .030))                 # ножка
        d = np.minimum(d, np.hypot(s / .0165, (yy - .040) / .0215) * .0165 - .0165 + np.maximum(yy - .040, 0) * .0)      # средний лепесток
        d = np.minimum(d, np.hypot(np.abs(s) - .0185, yy - .022) - .0105)                         # боковые
        # малый зубец с жемчужиной
        d = np.minimum(d, np.maximum(np.abs(s2) - (.014 - yy * .42), np.maximum(-yy, yy - .028)))
        d = np.minimum(d, np.hypot(s2, yy - .030) - .0082)
        # обод
        d = np.minimum(d, np.abs(zz - hb / 2) - hb / 2 - .0005)
        inb = zz < hb
        half = .0048 + np.minimum(np.maximum(-d, 0), .004) * .75
        rim = np.maximum(smooth(-np.abs(zz - .0055), -.0052, -.0030), smooth(-np.abs(zz - hb + .0055), -.0052, -.0030)) * inb
        rope = .0036 + .0012 * np.sin((th * Rm + zz * 1.2) / .0052)
        gs = ((th + sec / 4) % (sec / 2) - sec / 4) * Rm
        round_ = (np.floor((th + sec / 4) / (sec / 2)) % 2) == 0
        gem = np.where(round_, np.hypot(gs, zz - hb / 2) - .0092, np.maximum(np.abs(gs) - .0085, np.abs(zz - hb / 2) - .0075))
        boss = np.clip(-gem / .008, 0, 1) ** .6 * .0052 * inb
        out = half + np.where(inb, np.maximum(rim * rope, boss) - .0012, 0)
        d3 = np.maximum(np.maximum(e - out, -e - half), d)
        # свод: купол под дугами, сплошной
        Rd = Rm + .16 * hb - .010
        hd = (zd - z0 - hb + .004)
        q = np.clip(rho / Rd, 0, 1.2)
        dome = (z - (z0 + hb - .004)) - hd * np.sqrt(np.clip(1 - q ** 2.4, 0, 1))
        dome = np.maximum(dome, rho - Rd)
        dome = np.maximum(dome, (z0 + hb * .5) - z)
        # дуги: четыре ребра по своду от высоких зубцов к державе
        rib = np.maximum(dome - .0075, np.abs(s * rho / Rm) - .0080) + .0 * rho
        rib = np.maximum(rib, (z0 + hb) - z)
        d3 = np.minimum(d3, np.minimum(dome * .8, rib * .8))
        # держава и крест
        c = np.array([0, cy, zo])
        orb = np.linalg.norm(p - c, axis=1) - ro
        orb = np.minimum(orb, np.maximum(np.abs(z - zo) - .0035, np.hypot(p[:, 0], p[:, 1] - cy) - ro - .0025))      # поясок
        X, Yc = np.abs(p[:, 0]), np.abs(p[:, 1] - cy)
        v = np.maximum(X - (.0085 + .0075 * np.clip(np.abs(z - xc) / .034, 0, 1) ** 1.6), np.maximum(zx0 - z, z - zx1))      # стойка, концы расширены
        hbar = np.maximum(np.abs(z - xc) - (.0085 + .0070 * np.clip(X / .030, 0, 1) ** 1.6), X - .032)
        cross = np.maximum(np.minimum(v, hbar), Yc - .0085)
        return np.minimum(d3, np.minimum(orb, cross))
    V, F = sdf_mesh(fn, (-ax - .03, cy - ay - .03, z0 - .006), (ax + .03, cy + ay + .03, top + ABOVE + .004), .0012 if FINE else .002)
    log('корона: треугольников', len(F))
    return {'V': V, 'F': F}


def sword_at():
    """Где меч: верх навершия — под ладонью нижней (левой) руки."""
    B = need('body')
    palm = (B['j_wrist.L'] + B['j_finger3-1.L']) / 2
    return float(palm[2]) - .014


SW = dict(rp=.030, grip=.078, guard=.112, wide=.027)       # меч: радиус навершия, длина рукояти, полудлина гарды, полуширина клинка у гарды


def sword():
    """Меч остриём вниз: навершие-диск, рукоять, прямая гарда с расширенными концами, клинок с долом. Толще настоящего: это камень."""
    zp = sword_at()
    y0 = SWORD_Y
    rp, Lg = SW['rp'], SW['grip']
    zc = zp - rp                                                    # середина навершия
    zg = zc - rp + .006 - Lg - .011                                 # середина гарды
    zt = TOP - .004                                                 # остриё в постаменте
    zpt = TOP + .095                                                # отсюда клинок сходится к острию

    def fn(p):
        x, y, z = np.abs(p[:, 0]), np.abs(p[:, 1] - y0), p[:, 2]
        # навершие: диск с фаской и выпуклой серединой
        rho = np.hypot(x, z - zc)
        pom = np.maximum(rho - rp, y - (.0125 - .006 * smooth(rho, rp * .62, rp)))
        pom = np.minimum(pom, np.sqrt(rho ** 2 + (y - .006) ** 2) - .0125)
        # рукоять: овальная, к середине толще
        t = np.clip((z - (zg + .011)) / Lg, 0, 1)
        rg = .0118 + .0022 * np.sin(np.pi * t)
        grip = np.maximum(np.hypot(x, y * 1.12) - rg, np.maximum(zg - z, z - zc))
        # гарда: брус, концы шире и чуть вниз
        k = np.clip(x / SW['guard'], 0, 1)
        gz = zg - .010 * k ** 2
        guard = np.maximum(np.maximum(x - SW['guard'], np.abs(z - gz) - (.0095 + .0065 * k ** 2.5)), y - (.0115 + .003 * k ** 2.5))
        guard = np.minimum(guard, np.maximum(np.maximum(x - .018, np.abs(z - zg) - .015), y - .0135))       # перекрестье
        # клинок: шестигранник с долом
        w = np.where(z > zpt, SW['wide'] - (SW['wide'] - .0205) * (zg - z) / (zg - zpt), .0205 * np.clip((z - zt) / (zpt - zt), 0, 1) ** .85)
        thick = .0034 + .0054 * np.clip((1 - x / np.maximum(w, 1e-5)) / .55, 0, 1)
        thick = thick - .0036 * bump(x, .0085) * smooth(z, TOP + .26, TOP + .32) * smooth(zg - .02 - z, 0, .03)      # дол
        blade = np.maximum(np.maximum(x - w, y - thick), np.maximum(z - zg, zt - z))
        return np.minimum(np.minimum(pom, grip), np.minimum(guard, blade))
    V, F = sdf_mesh(fn, (-SW['guard'] - .01, y0 - .03, zt - .004), (SW['guard'] + .01, y0 + .03, zp + .004), .0011 if FINE else .0018)
    log('меч: треугольников', len(F), 'верх навершия', round(zp, 4), 'гарда', round(zg, 4))
    return {'V': V, 'F': F, 'zg': np.array(zg), 'zc': np.array(zc)}


HAIR_Y = .018                      # середина головы спереди назад: от неё считаются пробор и борозды волос
PID = {'skin': 0, 'dress': 1, 'sleeve': 2, 'cloak': 3, 'hair': 4, 'crown': 5, 'brooch': 6, 'collar': 7, 'cuff': 8, 'ped': 9, 'inner': 10, 'under': 11,
       'beard': 12, 'fur': 13, 'blade': 14, 'hilt': 15}


def brooch(c, n):
    """Круглая застёжка: валик по краю, выпуклая середина, восемь бусин между ними."""
    e1 = unit(np.cross(n, [0, 0, 1.])); e2 = np.cross(n, e1)
    M = np.stack([e1, e2, n])

    def fn(p):
        q = (p - c) @ M.T
        rho, a = np.hypot(q[:, 0], q[:, 1]), q[:, 2]
        d = np.maximum(rho - .0265, np.abs(a - .001) - .005)                                    # основание
        d = np.minimum(d, np.hypot(rho - .022, a - .005) - .005)                                 # валик
        d = np.minimum(d, np.sqrt(rho ** 2 + (a + .0035) ** 2) - .0138)                          # середина
        th = np.arctan2(q[:, 1], q[:, 0]); k = np.round(th / (np.pi / 4)) * (np.pi / 4)
        d = np.minimum(d, np.sqrt((q[:, 0] - .0155 * np.cos(k)) ** 2 + (q[:, 1] - .0155 * np.sin(k)) ** 2 + (a - .0056) ** 2) - .0033)
        return d
    return sdf_mesh(fn, c - .035, c + .035, .0009)


def high():
    """Тяжёлая модель: все части с нормалями, номером части и развёрткой для узора. Корона и меч — отдельные тела."""
    B, D, Sl, Ck, Hr, C = need('body'), need('dress'), need('sleeves'), need('cloak'), need('hair'), need('crown')
    Bd, Fu, Sw = need('beard'), need('fur'), need('sword')
    g = Grid(); d3 = need('g3')['d']
    M = Heavy()

    # тело: кожа видна на лице, шее и кистях; на руках — узкий нижний рукав с широкой манжетой
    arm = {s: B['w_arm' + s] + B['w_hand' + s] for s in 'LR'}
    V, F, aL, aR = subdivide(B['V'], [list(f) for f in B['F']], 2, (arm['L'], arm['R']))
    T = tris_of(F); N0 = vert_normals(V, T)
    pid = np.zeros(len(V), np.int8); par = np.zeros((len(V), 2))
    for s, w in (('L', aL), ('R', aR)):
        E, W = B['j_lowerarm01.' + s], B['j_wrist.' + s]
        ax = unit(W - E); L = np.linalg.norm(W - E)
        t = (V - E) @ ax / L
        rad = (V - E) - np.outer((V - E) @ ax, ax); rho = np.linalg.norm(rad, axis=1)
        m = (w > .5) & (t < .985)
        cuff = m & (t > .60)
        rim = np.maximum(smooth(.60 + .035 - t, 0, .012), smooth(t - (.985 - .035), 0, .012))
        V[m & ~cuff] += N0[m & ~cuff] * .004
        V[cuff] += unit(rad[cuff]) * (.0090 + .0038 * rim[cuff])[:, None]
        pid[m] = PID['under']; pid[cuff] = PID['cuff']
        e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1)
        par[cuff] = np.stack([np.arctan2(rad[cuff] @ e2, rad[cuff] @ e1) * .038, t[cuff] * L], 1)
    M.add(V, T, pid[T].max(1), par)

    # ткань: наружная сторона несёт узор, изнанка и торцы гладкие
    M.cloth(D, .010, PID['dress'], (D['u'], D['v']), PID['inner'])
    M.cloth(Sl, .011, PID['sleeve'], (Sl['u'], Sl['v']), PID['inner'])
    M.cloth(Ck, .015, PID['cloak'], cape_edge(Ck), PID['inner'], rmax=.275)
    cols = int(Ck['cols']); G0 = Ck['V0'].reshape(-1, cols, 3)
    M.add(Hr['V'], Hr['F'], PID['hair'])
    M.add(Bd['V'], Bd['F'], PID['beard'])
    M.add(Fu['V'], Fu['F'], PID['fur'])
    M.add(C['V'], C['F'], PID['crown'])
    sv, st = Sw['V'], Sw['F']
    M.add(sv, st, np.where(sv[st].mean(1)[:, 2] > float(Sw['zg']) - .03, PID['hilt'], PID['blade']), np.stack([sv[:, 0], sv[:, 2]], 1))
    # застёжки на углах мантии и цепь между ними
    cs = [G0[0, 0], G0[0, -1]]
    ns = [g.grad(d3, c[None], .006)[0] for c in cs]
    ns = [unit(n + [0, .6, 0]) for n in ns]
    cs = [c + [np.sign(c[0]) * -.012, 0, -.008] for c in cs]
    cs = [g.push_out(d3, c[None], .001)[0] for c in cs]
    for c, n in zip(cs, ns):
        bv, bt = brooch(c, n)
        M.add(bv, bt, PID['brooch'])
    cv, ct, cuv = chest_ribbon(g, need('g1')['d'], cs[0], cs[1], sag=.046, w=.013, hh=.006)
    M.add(cv, ct, PID['collar'], cuv)
    return M.done(HEIGHT, PID['ped'], rmax=.31)


def chips():
    """Выщербины постамента: середина и размер."""
    return [(np.array([.372 * np.cos(np.radians(a)), .372 * np.sin(np.radians(a)), TOP - z]), r) for a, r, z in ((150, .030, .012), (285, .034, .012), (40, .022, .062))]


def solid():
    """Сплошной камень с выщербинами на кромке постамента."""
    return stone_solid(need('high'), chips())


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Лицу, кистям с рукоятью, короне и кресту — больше треугольников и места на карте."""
    B, S, k = need('body'), need('solid')['d'], float(need('high')['k'])
    g = Grid()
    Vf, T = g.mesh(S)
    V = fig(Vf, 1 / k)                                              # приметы тела заданы в размерах сборки
    top = float(B['j_headtop'][2])
    hands = (B['j_finger3-1.L'] + B['j_finger3-1.R']) / 2
    face = np.exp(-(np.linalg.norm((V - [0, .09, top - .115]) / [.078, .06, .09], axis=1)) ** 2 * .9)
    hand = np.exp(-(np.linalg.norm((V - hands + [0, 0, .03]) / [.12, .06, .10], axis=1)) ** 2)
    crown_ = smooth(V[:, 2], top - .07, top - .04)
    cross = smooth(V[:, 2], top + .05, top + .065)
    zn = float(B['j_neck01'][2])
    shoulder = smooth(np.abs(V[:, 0]), .07, .11) * smooth(V[:, 2], zn - .20, zn - .14) * (1 - smooth(V[:, 2], zn + .01, zn + .04))      # контур плеч — это силуэт
    blade = (np.abs(V[:, 0]) < .04) * smooth(V[:, 1], SWORD_Y - .02, SWORD_Y - .012) * (V[:, 2] > TOP + .004)
    keep = np.clip(.10 - .08 * (V[:, 2] < TOP - .004) + .45 * face + .7 * hand + .40 * crown_ + .3 * cross + .5 * shoulder + .35 * blade, 0, .9)
    front = smooth(V[:, 1], -.05, .05)
    dense = 1 + 1.6 * face + 1.0 * hand + .3 * crown_ + .7 * front * smooth(V[:, 2], 1.08, 1.14) * smooth(top - .14 - V[:, 2], 0, .04) - .35 * (V[:, 2] < TOP - .004) - .3 * (1 - front) * (V[:, 2] < 1.25)
    log('поверхность камня: треугольников', len(T))
    v, t, uv = decimate_uv(Vf, T, TRIS, keep, dense, keep_factor=.35)
    return {'V': v, 'T': t, 'UV': uv}


def gbuf():
    """Места точек карты на тяжёлой модели."""
    return bake_places(need('low'), need('high'), need('solid')['d'], NMAP, PID, MISS)


def relief(P, pid, par, D, B, Sw):
    """Резьба по частям: высота (в единицах статуи), доля бронзы и спокойствие камня (1 — гладко, как кожа; 0 — весь мелкий рельеф) по точкам карты.
    P — в размерах сборки."""
    n = len(P)
    h, br, soft = np.zeros(n), np.zeros(n), np.zeros(n)
    u, v = par[:, 0].astype(float), par[:, 1].astype(float)
    RAIL, PAT = .0026, .0018

    def band(m, t, s, half, fill):
        """Кайма: два валика по краям и узор между ними. t — поперёк от середины, s — вдоль."""
        rails = np.maximum(bump(t[m] - half, .0036), bump(t[m] + half, .0036))
        inside = np.abs(t[m]) < half - .002
        hh = np.maximum(rails * RAIL, np.where(inside, fill(s[m], t[m]), 0) * PAT)
        h[m] = np.maximum(h[m], hh); br[m] = np.maximum(br[m], np.clip(hh / PAT, 0, 1))

    # камзол: на груди узор щитком; пояс; от пояса до подола две каймы по сторонам меча; кайма по подолу
    m = pid == PID['dress']
    zt = float(D['z_top'])
    vmax = float(D['v'].max())
    au = np.abs(u)
    vb = zt - BELT_Z                                                 # ось пояса
    v0, v1 = .095, vb - .035                                         # щиток: от ворота до пояса
    hw = .062 * np.where(v < v1 - .07, 1, np.sqrt(np.clip(1 - ((v - (v1 - .07)) / .07) ** 2, 0, 1)))      # полуширина щитка: низ круглый
    sh = m & (v > v0) & (v < v1)
    tt = au - hw
    hh = np.maximum(bump(tt, .0038) * RAIL * (hw > .004), bump(v - v0 - .004, .0038) * RAIL * (au < .062))[sh]
    h[sh] = np.maximum(h[sh], hh); br[sh] = np.maximum(br[sh], hh / RAIL)
    ins = sh & (tt < -.005) & (v > v0 + .010)
    fill = lozenges(u[ins], v[ins], .027, .0026)
    h[ins] = np.maximum(h[ins], fill * PAT); br[ins] = np.maximum(br[ins], fill * .8)
    belt = m & (np.abs(v - vb) < .034)
    band(belt, v - vb, u, .015, lambda s_, t: roundels(s_, t, .030, .0078))
    skirt = m & (v >= vb + .020)
    uc = .050 + .022 * smooth(v, vb, vmax) ** .8                     # каймы по сторонам меча, книзу чуть расходятся
    for sg in (-1, 1):
        band(skirt & (np.abs(u - sg * uc) < .03), u - sg * uc, v, .0155, lambda s_, t: braid(s_, t, .036, .0076, .0034))
    hem = m & (v > vmax - .078) & (v < vmax - .012)
    band(hem, v - (vmax - .045), u, .018, lambda s_, t: lozenges(s_, t, .028, .0027))
    # рукава: кайма по раскрытию
    m = pid == PID['sleeve']
    band(m & (v < .05), v - .024, u, .0165, lambda s_, t: lozenges(s_, t, .026, .0026))
    # мантия: широкая кайма по кромкам и подолу
    m = pid == PID['cloak']
    band(m & (u < .064), u - .031, v, .021, lambda s_, t: roundels(s_, t, .044, .0122))
    # волосы: борозды вдоль прядей
    m = pid == PID['hair']
    uu = hair_flow(P[m], HAIR_Y - .03) + .0012 * np.sin(P[m][:, 2] * 55 + P[m][:, 0] * 31)
    h[m] = .0013 * np.cos(2 * np.pi * uu / .0076) + .0011 * np.cos(2 * np.pi * uu / .020 + 1.3)
    # борода: те же борозды вдоль её прядей
    m = pid == PID['beard']
    ub, sb = beard_flow(P[m], B)
    ub = ub * BEARD_W + .0010 * np.sin(P[m][:, 2] * 60 + P[m][:, 0] * 37)
    h[m] = .0013 * np.cos(2 * np.pi * ub / .0080) + .0011 * np.cos(2 * np.pi * ub / .021 + .7)
    # мех: ряды крупных клочьев внахлёст
    m = pid == PID['fur']
    h[m] = fur_tufts(P[m]) * .0034
    # манжеты и цепь
    m = pid == PID['cuff']
    h[m] = lozenges(u[m], v[m], .022, .0026) * .0013; br[m] = .75
    m = pid == PID['collar']
    h[m] = np.maximum(bump(np.abs(u[m]) - .0098, .003) * .0012, roundels(v[m], u[m], .021, .0058) * .0015); br[m] = .8
    # меч: гарда и навершие бронзовые, рукоять обмотана
    m = pid == PID['hilt']
    zc, zg = float(Sw['zc']), float(Sw['zg'])
    grip = m & (v > zg + .016) & (v < zc - SW['rp'] * .8)
    h[grip] = .0012 * np.cos(2 * np.pi * (v[grip] + u[grip] * .35) / .0075)
    br[m & ~grip] = .7
    br[pid == PID['crown']] = 1; br[pid == PID['brooch']] = .85
    soft[:] = .45
    soft[(pid == PID['dress']) & (v < vb - .03)] = .85               # грудь гладкая: мелкая волна на ней читается как чеканка
    soft[pid == PID['hair']] = .7; soft[pid == PID['beard']] = .7; soft[pid == PID['skin']] = 1; soft[pid == PID['ped']] = 0
    soft[pid == PID['blade']] = .9; soft[pid == PID['hilt']] = .8; soft[pid == PID['fur']] = .6
    return h, br, soft


BELT_Z = .345                      # пояс: на сколько ниже ворота камзола


def fur_tufts(P):
    """Мех: клочья внахлёст, как черепица, каждый клок — выпуклый язык остриём вниз. 0…1."""
    th = np.arctan2(P[:, 0], -P[:, 1] + .0)                           # по кругу вокруг шеи
    r = np.hypot(P[:, 0], P[:, 1])
    s = th * .16
    z = P[:, 2] - .35 * r
    out = np.zeros(len(P))
    for k, (ds, dz) in enumerate(((0, 0), (.5, .5))):
        a = s / .024 + ds + .13 * np.sin(z * 90 + k); b = z / .030 + dz
        ia, ib = np.floor(a), np.floor(b)
        fa, fb = a - ia - .5, b - ib
        jit = (_hash(ia.astype(np.int64), ib.astype(np.int64), np.zeros(len(P), np.int64) + k, 7) - .5) * .3
        w = .5 * (.25 + .75 * fb)                                    # язык: вверху широкий, книзу острый… развёрнут: остриё вниз
        tuft = np.clip(1 - (np.abs(fa + jit * .4) / np.maximum(w, 1e-3)) ** 2, 0, 1) * (.35 + .65 * (1 - fb))
        out = np.maximum(out, tuft)
    return out


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G, k = need('gbuf'), float(need('high')['k'])
    pid = G['pid']; B = need('body')
    P = fig(G['P'].astype(np.float64), 1 / k)
    h, br, calm = relief(P, pid, G['par'], need('dress'), B, need('sword'))
    skirt = P[:, 2] < B['j_wrist.L'][2] - .12                       # следы времени на камзоле — ниже пояса, грудь чистая
    hairy = (pid == PID['hair']) | (pid == PID['beard'])
    return bake_maps(G, need('solid')['d'], h, br, calm, ped=pid == PID['ped'], skin=pid == PID['skin'], bright=pid == PID['crown'], hair=hairy,
                     worn=[(pid == PID['dress']) & skirt, pid == PID['sleeve'], pid == PID['cloak']], face=(pid == PID['skin']) & (P[:, 2] > B['j_neck01'][2] + .03))


def pack_():
    """Файлы для сайта: models/king.bin с обломками и две карты."""
    return write_statue(NAME, need('low'), need('bake'), need('solid')['d'], DMAP, SHARDS, shadow=SHADOW)


MAKE = {'body': body, 'bodygrid': bodygrid, 'dress': dress, 'g1': g1, 'sleeves': sleeves, 'hair': hair, 'g3': g3, 'cloak': cloak, 'fur': fur, 'beard': beard, 'crown': crown, 'sword': sword,
        'high': high, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_}
DEPS = {'bodygrid': ['body'], 'dress': ['bodygrid'], 'g1': ['dress'], 'sleeves': ['g1'], 'hair': ['sleeves'], 'g3': ['hair'], 'cloak': ['g3'], 'fur': ['cloak'], 'beard': ['sleeves'],
        'crown': ['bodygrid'], 'sword': ['body'], 'high': ['cloak', 'fur', 'beard', 'crown', 'sword'], 'solid': ['high'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)

COL = np.array([(.62, .6, .58), (.45, .5, .58), (.42, .47, .56), (.5, .46, .55), (.5, .42, .32), (.6, .5, .3), (.6, .5, .3), (.6, .5, .3), (.55, .5, .35), (.4, .42, .46), (.3, .3, .34), (.45, .5, .58),
                (.55, .47, .36), (.62, .58, .5), (.5, .52, .56), (.6, .5, .3)])


def show(what):
    skin = (.6, .55, .5)
    if what == 'body':
        B = need('body'); V, F = B['V'], B['F']
        render([(V, F)], WORK / 't/body.png', views=((0, 5), (90, 5), (180, 5)), size=(600, 1200), center=(0, 0, .95), span=1.75)
        render([(V, F)], WORK / 't/hands.png', views=((0, 0), (0, 60), (60, 10)), size=(700, 700), center=tuple((B['j_wrist.L'] + B['j_wrist.R']) / 2), span=.5)
        render([(V, F)], WORK / 't/face.png', views=((0, 0), (40, 5), (90, 0)), size=(700, 700), center=(0, .03, float(B['j_headtop'][2]) - .11), span=.36)
    if what == 'cloak':
        BG, D, Sl, Hr, Ck = need('bodygrid'), need('dress'), need('sleeves'), need('hair'), need('cloak')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Hr['V'], Hr['F'], (.5, .4, .3)), (Ck['V'], Ck['F'], (.5, .45, .55))]
        render(P, WORK / 't/cloak.png', views=((0, 5), (60, 5), (180, 5), (-90, 5)), size=(600, 1200), center=(0, 0, .95), span=1.75)
    if what == 'head':                                              # голова со всем, что на ней, до тяжёлой модели
        B, BG, Hr, Bd, C = need('body'), need('bodygrid'), need('hair'), need('beard'), need('crown')
        P = [(BG['V'], BG['F'], skin), (Hr['V'], Hr['F'], (.5, .4, .3)), (Bd['V'], Bd['F'], (.55, .47, .36)), (C['V'], C['F'], (.6, .5, .3))]
        hd = (0, .03, float(B['j_headtop'][2]) - .10)
        render(P, WORK / 't/head.png', views=((0, 3), (40, 8), (90, 3), (180, 8)), size=(700, 900), center=hd, span=.58)
    if what == 'high':
        H = need('high'); k = float(H['k']); B = need('body')
        P = [(H['V'], H['T'][H['pid'] == i], tuple(COL[i])) for i in range(len(COL)) if (H['pid'] == i).any()]
        render(P, WORK / 't/high.png', views=((0, 5), (40, 8), (180, 8), (90, 5)), size=(800, 1600), center=(0, 0, .98), span=2.05, samples=24)
        zt = float(fig(B['j_headtop'], k)[2])
        render(P, WORK / 't/high-top.png', views=((0, 3), (35, 8), (180, 25)), size=(900, 1000), center=(0, .02, zt - .12), span=.72, samples=24)
        zh = float(fig(B['j_wrist.L'], k)[2])
        render(P, WORK / 't/high-hands.png', views=((0, 0), (0, 50), (60, 10)), size=(700, 700), center=(0, .18, zh - .03), span=.5, samples=24)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], WORK / 't/low.png', views=((0, 5), (40, 8), (180, 8)), size=(800, 1600), center=(0, 0, .98), span=2.05, flat=True)
        render([(L['V'], L['T'])], WORK / 't/low-top.png', views=((0, 0), (35, 5), (180, 20)), size=(900, 900), center=(0, 0, 1.62), span=.7, flat=True)
    if what == 'pack':                                              # силуэт лёгкой модели — так фигура читается издали
        L = need('low')
        render([(L['V'], L['T'])], WORK / 'accept/silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5)), size=(500, 1000), center=(0, 0, .98), span=2.05, black=True, samples=4)


if __name__ == '__main__':
    assert MPFB or 'body' not in FORCE, 'нужен путь к данным основы: --mpfb ПУТЬ/mpfb2/src/mpfb/data'
    for a in ARGS or ['pack']:
        need(a)
        if '--show' in sys.argv:
            show(a)
