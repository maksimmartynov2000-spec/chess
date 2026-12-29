"""Королева: тело из основы человека, ткань симуляцией, резьба в картах.
  python tools/statues/queen.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: body dress sleeves cloak hair hard high low bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *

NAME = 'queen'
HEIGHT = 1.60
TRIS = 14000                       # треугольников в лёгкой модели
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set(ARGS)
FINE = '--draft' not in sys.argv          # --draft: грубая ткань для примерки, втрое быстрее


# ---------- тело ----------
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


def body():
    h = Human(MPFB)
    h.target('macrodetails/caucasian-female-young')
    h.target('macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions', .5)
    for s in 'lr':
        h.target(f'cheek/{s}-cheek-bones-incr', .7)
        h.target(f'expression/units/caucasian/eye-{"left" if s == "l" else "right"}-closure', .22)
    for s in 'lr':
        h.target(f'hands/{s}-hand-fingers-distance-decr', 1.0)
    h.target('nose/nose-greek-incr', .5)
    h.target('chin/chin-prominent-incr', .3)
    J = h.joints()
    R, S = {}, {'head': 1.10, 'wrist.L': 1.12, 'wrist.R': 1.12, 'foot.L': .45, 'foot.R': .45}      # ступни спрятаны под подолом
    # ноги вместе, правое колено чуть вперёд
    R['upperleg01.L'] = rot([0, 1, 0], -4.0)
    R['upperleg01.R'] = rot([0, 1, 0], 4.0) @ rot([1, 0, 0], -7)
    R['lowerleg01.R'] = rot([1, 0, 0], 11)
    # руки: ладони у пояса, правая поверх левой
    for side, sx in (('L', -1), ('R', 1)):
        top = side == 'R'
        Ra, n0, d0 = solve_arm(h, J, side,
                               wrist=np.array([sx * .78, 1.56 + .30 * top, 1.66 + .22 * top]),
                               palm=[sx * .12, -1, -.25], fingers=[-sx * .86, .05 - .1 * top, -.5],
                               elbow=np.array([sx * 2.5, -.15, 2.6]))
        R.update(Ra)
        s = '.' + side
        ax = unit(np.cross(n0, d0))        # ось сгиба пальцев
        for f in '2345':
            for i, a in enumerate((16, 18, 12)):
                R[f'finger{f}-{i + 1}{s}'] = rot(ax, a * (1 + .12 * (int(f) - 2)))
        R['finger1-1' + s] = rot(d0, -sx * 0) @ rot(n0, sx * 14)
        R['finger1-2' + s] = rot(ax, 8)
    V = h.pose(R, S)
    F, idx = h.part('body', 'helper-l-eye', 'helper-r-eye')
    Fb, idb = h.part('body')
    foot = h.v[idb][:, 2].min()
    top = V[idb][:, 2].max()
    k = (HEIGHT - .078 - TOP) / (top - foot)          # корона поднимется над макушкой на 0,078
    to = lambda p: (np.asarray(p) - [0, .25, foot]) * k + [0, 0, TOP]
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



def bodygrid():
    """Тело плотнее (одно деление)."""
    B = need('body')
    w = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']
    V, F, w = subdivide(B['V'], [list(x) for x in B['F']], 1, (w,))
    return {'V': V, 'F': np.array(F, np.int32), 'arm': w}


def hull_radius(P, c, th):
    """Выпуклая оболочка точек на плоскости: расстояние от центра c до оболочки по направлениям th."""
    from scipy.spatial import ConvexHull
    H = ConvexHull(P)
    n, d = H.equations[:, :2], -H.equations[:, 2] - H.equations[:, :2] @ c      # n·(x − c) ≤ d
    u = np.stack([np.cos(th), np.sin(th)], 1)
    k = u @ n.T
    return np.min(np.where(k > 1e-9, d / np.maximum(k, 1e-9), np.inf), 1)


def dress():
    """Платье: лиф — оболочка торса (натянутая ткань), ниже пояса — собранная юбка, её укладывает симуляция."""
    B, BG = need('body'), need('bodygrid')
    rng = np.random.default_rng(11)
    V = BG['V']; torso = V[BG['arm'] < .3]
    z_top, z_waist, z_hip = float(B['j_neck01'][2]) + .012, float(B['j_spine03'][2]), float(B['j_root'][2]) + .02
    n, dz = (176, .0062) if FINE else (120, .009)
    zs = np.arange(z_top, z_hip, -dz)
    th = np.linspace(0, 2 * np.pi, n, endpoint=False) + np.pi / 2          # начало — спереди (+y)
    cy = np.interp(zs, [z_hip, z_waist, z_top], [torso[np.abs(torso[:, 2] - z_hip) < .02][:, 1].mean(), torso[np.abs(torso[:, 2] - z_waist) < .02][:, 1].mean(), torso[np.abs(torso[:, 2] - z_top) < .02][:, 1].mean()])
    r = np.stack([hull_radius(torso[np.abs(torso[:, 2] - z) < .011][:, :2], np.array([0, c]), th) for z, c in zip(zs, cy)])
    from scipy.ndimage import gaussian_filter
    r = np.maximum(r, gaussian_filter(r, (1.5, 1.5), mode=('nearest', 'wrap'))) + .007
    # юбка-клин: у бёдер гладкая, книзу ткани по кругу всё больше — она сама соберётся в длинные складки. Низ длиннее, чем до пола, и лежит на постаменте
    ds, L, Rhem = dz, (z_hip - TOP) * 1.04, .33
    m = int(L / ds)
    nl = 11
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
        rk.append(rr + .05 * t ** 1.4 * flute * front); zk.append(z)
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

def solid_grid(parts):
    """Поле расстояний до сплошной фигуры из частей (V, треугольники)."""
    g = Grid()
    V = np.concatenate([p[0] for p in parts]); n = np.cumsum([0] + [len(p[0]) for p in parts])
    T = np.concatenate([p[1] + n[i] for i, p in enumerate(parts)])
    return g.sdf(g.filled(g.solid(V, T)), V, T)


def g1():
    """Поле расстояний: тело и платье."""
    BG, D = need('bodygrid'), need('dress')
    dv, dt, _ = thicken(D['V'], D['F'], .008, levels=0)
    return {'d': solid_grid([(BG['V'], tris_of(BG['F'])), (dv, dt)])}


def sleeves():
    """Широкие рукава: труба вдоль руки, к запястью — длинная плоская петля; укладывает симуляция."""
    B, D, d = need('body'), need('dress'), need('g1')['d']
    n, ds = (88, .0065) if FINE else (48, .011)
    g = Grid()
    Vs, Fs, us, vs, pins = [], [], [], [], []
    for side in 'LR':
        S, E, W = B['j_upperarm01.' + side], B['j_lowerarm01.' + side], B['j_wrist.' + side]
        P, L = bezier_corner(S, E, W, .06)
        Le = np.linalg.norm(E - S); end = L[-1] - np.linalg.norm(W - E) * .33
        s = np.arange(Le * .04, end, ds)
        c, t = along(P, L, s)
        hang = unit(np.array([0, 0, -1.]) - t * -t[:, 2:3])       # вниз, поперёк руки
        sidev = np.cross(t, hang)
        k = smooth(s, Le * .8, end)                               # 0 на плече, 1 у раскрытия
        r0 = .050 + .004 * smooth(s, Le * .4, Le)                 # выше локтя рукав по руке
        a = r0 + .118 * k ** 1.25                                 # полуось вниз
        b = r0 + .004 * k                                         # полуось вбок
        ph = np.linspace(0, 2 * np.pi, n, endpoint=False)
        rings = (c + hang * (a - r0)[:, None])[:, None] + hang[:, None] * (a[:, None] * np.cos(ph)[None])[..., None] + sidev[:, None] * (b[:, None] * np.sin(ph)[None])[..., None]
        rings = rings + t[:, None] * (.35 * k[:, None] * a[:, None] * (1 + np.cos(ph)[None]))[..., None]     # низ петли тянется к кисти
        # петля не должна входить в тело: вдоль луча от руки останавливаемся перед камнем
        dirs = rings - c[:, None]; rho = np.linalg.norm(dirs, axis=2); dirs /= rho[..., None]
        ts = np.arange(.012, .34, .002)
        f = g.at(d, (c[:, None, None] + dirs[:, :, None] * ts[None, None, :, None]).reshape(-1, 3)).reshape(len(s), n, -1)
        out_ = f >= .0125
        first = out_.argmax(2)                                          # вышли из руки
        after = out_ & (np.arange(len(ts))[None, None] >= first[..., None])
        hit = (~out_ & (np.arange(len(ts))[None, None] > first[..., None])).argmax(2)
        hit = np.where(hit == 0, len(ts), hit)                          # первое препятствие за рукой
        lim = ts[np.clip(hit - 1, 0, len(ts) - 1)]
        ok = out_.any(2) & (lim > ts[first] + .004)
        mid = ts[f[:, :, :12].argmax(2)]                                # зажато между рукой и телом — в середину щели
        rho2 = np.where(ok, np.minimum(rho, lim), mid)
        for _ in range(4):                                              # сгладить, но не глубже найденного
            sm = .5 * rho2 + .125 * (np.roll(rho2, 1, 1) + np.roll(rho2, -1, 1)) + .125 * (np.concatenate([rho2[:1], rho2[:-1]]) + np.concatenate([rho2[1:], rho2[-1:]]))
            rho2 = np.where(ok, np.minimum(sm, lim), mid)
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
    out = cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F']))], frames=45, bending=4, tension=40, mass=.5, dist=.005, self_col=False, quality=10, air=3)
    return {'V': out, 'F': F, 'u': np.concatenate(us), 'v': np.concatenate(vs), 'V0': V, 'side': np.concatenate([np.full(len(x), i) for i, x in enumerate(Vs)])}


def g2():
    """Поле расстояний: тело, платье и рукава."""
    BG, D, Sl = need('bodygrid'), need('dress'), need('sleeves')
    P = [(BG['V'], tris_of(BG['F']))]
    for C in (D, Sl):
        v, t, _ = thicken(C['V'], C['F'], .008, levels=0)
        P.append((v, t))
    return {'d': solid_grid(P)}


def cloak():
    """Плащ: полотно от ворота через плечи до пола, спереди раскрыт; закреплён по вороту, остальное укладывает симуляция."""
    B, BG, D, Sl, d = need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('g2')['d']
    rng = np.random.default_rng(23)
    g = Grid()
    pts = np.concatenate([BG['V'], D['V'], Sl['V']])
    c0 = np.array([0, -.012])
    zs = np.arange(1.33, TOP + .02, -.006)
    ph = np.radians(np.arange(-180, 181, 3.0))                      # 0 — сзади, ±90 — бока, 180 — спереди
    dirs = np.arctan2(-np.cos(ph), np.sin(ph))                      # угол в плоскости xy
    H = np.zeros((len(zs), len(ph)))
    for i, z in enumerate(zs):
        P = pts[np.abs(pts[:, 2] - z) < .012][:, :2]
        if len(P) > 8:
            H[i] = hull_radius(P, c0, dirs)
    H[zs > float(B['j_neck01'][2]) + .03] = 0
    H = np.maximum.accumulate(H, 0) + .013                          # ниже плеч плащ висит свободно, не затекая под выступы
    from scipy.interpolate import RegularGridInterpolator
    Rf = RegularGridInterpolator((-zs, ph), H, bounds_error=False, fill_value=None)
    cols, dl = (200, .0062) if FINE else (96, .0125)
    q = np.linspace(-1, 1, cols)
    z_neck = float(B['j_neck01'][2])
    P0, P1 = np.radians(126), np.radians(101)
    nl = 9
    w = rng.uniform(.6, 1.5, nl); edges = np.concatenate([[0], np.cumsum(w)]) / w.sum() * 2
    amp = rng.uniform(.5, 1.2, nl)
    i = np.clip(np.searchsorted(edges, q + 1) - 1, 0, nl - 1)
    flute = amp[i] * -np.cos(2 * np.pi * (q + 1 - edges[i]) / (edges[i + 1] - edges[i]))
    z = z_neck + .022 - .052 * smooth(np.abs(q), .62, 1.0)          # ворот: сзади у шеи, спереди опускается к застёжкам
    rows, L = [], 0.0
    floor = TOP + .02
    while True:
        Phi = P0 + (P1 - P0) * smooth(L, .02, .24)
        f = q * Phi
        depth = smooth(z_neck - .07 - z, 0, .5)
        r = Rf(np.stack([-z, f], 1)) + .030 * depth * flute + .05 * depth
        r2 = Rf(np.stack([-(z - .004), f], 1)) + .030 * depth * flute + .05 * depth
        on = z <= floor + 1e-6
        r = np.where(on & (len(rows) > 0), rows[-1][3] + dl if rows else r, r)
        rows.append((r * np.sin(f), c0[1] - r * np.cos(f), z.copy(), r))
        if z[cols // 2] <= floor + 1e-6 and L > .5:
            break
        slope = (r2 - r) / .004
        z = np.maximum(z - dl / np.hypot(1, slope), floor)
        L += dl
    G = np.stack([np.stack(r_[:3], -1) for r_ in rows])
    for _ in range(2):                                              # столбцы у плеч сходятся — чуть разровнять
        G[1:-1, 1:-1] = .5 * G[1:-1, 1:-1] + .125 * (G[:-2, 1:-1] + G[2:, 1:-1] + G[1:-1, :-2] + G[1:-1, 2:])
    V, F = sheet(G)
    nrm = vert_normals(V, tris_of(F))
    if (nrm[:, :2] * (V[:, :2] - c0)).sum() < 0:
        F = F[:, ::-1].copy()
    V = g.push_out(d, V, .008)
    V[:, 2] = np.maximum(V[:, 2], TOP + .014)
    pin = np.zeros(len(V)); pin[:cols] = 1; pin[cols:2 * cols] = .5
    u = np.broadcast_to((q * 1.0)[None], G.shape[:2]).reshape(-1)
    v = np.broadcast_to((np.arange(len(rows)) * dl)[:, None], G.shape[:2]).reshape(-1)
    log('плащ: вершин', len(V), 'рядов', len(rows))
    T = tris_of(B['F'])
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    disc = np.concatenate([[[0, 0, TOP]], np.stack([.7 * np.cos(a), .7 * np.sin(a), np.full(48, TOP)], 1)])
    dF = np.array([[0, 1 + i, 1 + (i + 1) % 48] for i in range(48)])
    out = cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F'])), (Sl['V'], tris_of(Sl['F'])), (disc, dF)], frames=60, bending=5, tension=40, mass=.6, dist=.006, self_dist=dl * .3, quality=8, air=3)
    return {'V': out, 'F': F, 'u': u, 'v': v, 'V0': V, 'cols': np.array(cols)}


def g3():
    """Поле расстояний: тело и вся одежда."""
    BG, D, Sl, Ck = need('bodygrid'), need('dress'), need('sleeves'), need('cloak')
    P = [(BG['V'], tris_of(BG['F']))]
    for C, t in ((D, .008), (Sl, .008), (Ck, .012)):
        v, tr, _ = thicken(C['V'], C['F'], t, levels=0)
        P.append((v, tr))
    return {'d': solid_grid(P)}


def hair():
    """Волосы: пряди стекают по голове и спине, как под собственным весом; передние уходят за плечи."""
    B, d = need('body'), need('g3')['d']
    g = Grid()
    rng = np.random.default_rng(31)
    top = float(B['j_headtop'][2]); chin = top - .185
    hc = np.array([0, .022, top - .085])
    Vs, Ts, UV, lock = [], [], [], 0
    step = .005
    for layer, (n, off, w0) in enumerate(((14, .0065, .0175), (12, .0115, .0150))):
        for sx in (-1, 1):
            for i in range(n):
                az = np.radians(14 + (174 - 14) * (i + .5 * layer + rng.uniform(-.2, .2)) / (n - .5))          # 0 — середина лба, 180 — затылок
                p = hc + np.array([sx * np.sin(az) * .07, np.cos(az) * .085, .052 - .012 * np.cos(az)])
                p = g.push_out(d, p[None], off)[0]
                length = rng.uniform(.34, .47) * (1 - .25 * layer) * (.85 + .15 * np.sin(az))
                lam, ph0, amp = rng.uniform(.066, .074), 1.3 * layer + sx * az * 1.5 + rng.uniform(-.5, .5), rng.uniform(.004, .007)
                path, nrm = [p.copy()], []
                for k_ in range(int(length / step)):
                    s_ = k_ * step
                    dd = g.at(d, p[None])[0]; nn = g.grad(d, p[None], .004)[0]
                    front = np.cos(az) > .2
                    side = 1.7 * np.exp(-s_ / .05) * (np.cos(az) * .5 + .5)                                  # от пробора в стороны
                    back = (.38 if p[2] > chin + .045 else 1.25) * (1 if p[1] > -.06 else .25)                 # ниже подбородка — за плечи
                    v = np.array([sx * side, -back, -1.0])
                    if dd < off + .004:
                        v = v - nn * min(v @ nn, 0)                                                          # вдоль поверхности
                    b_ = unit(np.cross(v, nn))
                    v = unit(v) + b_ * (amp / lam * 6.28 * np.cos(6.28 * s_ / lam + ph0)) * smooth(s_, .03, .1)   # волна
                    p = p + unit(v) * step
                    dd = g.at(d, p[None])[0]
                    if dd < off:
                        p = p + g.grad(d, p[None], .004)[0] * (off - dd)
                    path.append(p.copy()); nrm.append(nn)
                nrm.append(nrm[-1])
                path, nrm = np.array(path), np.array(nrm)
                for _ in range(3):
                    path[1:-1] = .25 * path[:-2] + .5 * path[1:-1] + .25 * path[2:]
                    nrm[1:-1] = unit(.25 * nrm[:-2] + .5 * nrm[1:-1] + .25 * nrm[2:])
                m = len(path); S = np.arange(m) / (m - 1)
                tap = np.minimum(smooth(S, 0, .06) * .7 + .3, 1 - smooth(S, .72, 1.0) * .82) * (1 + .15 * np.sin(S * 9 + ph0))
                al = np.linspace(0, np.pi, 9)

                def sec(j, w0=w0, tap=tap, al=al):
                    w, h = w0 * tap[j], .0105 * (tap[j] * .6 + .4)
                    return np.concatenate([np.stack([w * np.cos(al), h * np.sin(al) ** .8 - .005], 1), [[0, -.008]]])
                V, T, uv = sweep(path, nrm, sec)
                Ts.append(T + sum(len(x) for x in Vs)); Vs.append(V); UV.append(uv + [lock * .37, 0]); lock += 1
    return {'V': np.concatenate(Vs), 'F': np.concatenate(Ts), 'u': np.concatenate(UV)[:, 0], 'v': np.concatenate(UV)[:, 1]}


def crown():
    """Корона: широкий обод с камнями и витыми кромками, пять лилий и пять зубцов с жемчужиной между ними."""
    top = float(need('body')['j_headtop'][2])
    z0, hb, Rm, cy = top - .060, .032, .0815, .020
    ax, ay = .077, .086
    N = 5

    def fn(p):
        x, y, z = p[:, 0] / ax, (p[:, 1] - cy) / ay, p[:, 2]
        rho = np.hypot(x, y) * Rm
        th = np.arctan2(x, y)                                   # 0 — спереди
        R = Rm + .20 * (z - z0) + .02 * np.maximum(z - z0 - hb, 0) ** 1.0
        e = rho - R
        sec = 2 * np.pi / N
        s = ((th + sec / 2) % sec - sec / 2) * Rm               # дуга от середины лилии
        s2 = (th % sec - sec / 2) * Rm                          # дуга от середины малого зубца
        yy = z - z0 - hb
        # лилия
        d = np.maximum(np.abs(s) - .0055, np.maximum(-yy, yy - .034))                          # ножка
        d = np.minimum(d, (np.hypot(np.abs(s) / .0135, np.abs(yy - .062) / .040) ** 1.0 * 1 + (np.abs(s) / .0135) * (np.abs(yy - .062) / .040) * 1.1 - 1) * .011)   # средний лепесток — остриё вверх и вниз
        cx, cz, r1 = .0185, .040, .0155
        a = np.arctan2(yy - cz, np.abs(s) - cx)                 # боковые лепестки — завитки наружу
        on = (a > -1.0) & (a < 2.9)
        w = .0036 + .0030 * np.clip((a + 1.0) / 3.9, 0, 1)
        curl = np.where(on, np.abs(np.hypot(np.abs(s) - cx, yy - cz) - r1) - w, 1)
        tip = np.hypot(np.abs(s) - (cx + r1 * np.cos(-1.0)), yy - (cz + r1 * np.sin(-1.0))) - .0058
        d = np.minimum(d, np.minimum(curl, tip))
        d = np.minimum(d, np.maximum(np.abs(s) - .0165, np.abs(yy - .031) - .0048))             # перевязь
        d = np.minimum(d, np.maximum(np.abs(s) - (.016 - yy * .35), np.maximum(-yy, yy - .02)))  # подошва
        # малый зубец
        d = np.minimum(d, np.maximum(np.abs(s2) - (.012 - yy * .19), np.maximum(-yy, yy - .05)))
        # обод
        d = np.minimum(d, np.abs(z - z0 - hb / 2) - hb / 2 - .0005)
        inb = (z - z0 < hb)
        half = .0040 + np.minimum(np.maximum(-d, 0), .0035) * .75                               # к середине толще: по краям фаска
        zz = z - z0
        rim = np.maximum(smooth(-np.abs(zz - .0045), -.0042, -.0026), smooth(-np.abs(zz - hb + .0045), -.0042, -.0026)) * inb
        rope = .0028 + .0010 * np.sin((th * Rm + zz * 1.2) / .0042)
        gs = ((th + sec / 8) % (sec / 4) - sec / 8) * Rm
        round_ = (np.floor((th + sec / 8) / (sec / 4)) % 2) == 0
        gem = np.where(round_, np.hypot(gs, zz - hb / 2), np.abs(gs) + np.abs(zz - hb / 2) * .8) - .0068
        boss = np.clip(-gem / .0068, 0, 1) ** .6 * .0042 * inb
        out = half + np.where(inb, np.maximum(rim * rope, boss) - .0012, 0)
        d3 = np.maximum(np.maximum(e - out, -e - half), d)
        # жемчужины на малых зубцах
        pa = (np.floor(th / sec) + .5) * sec
        Rp = Rm + .20 * (hb + .056) + .02 * .056
        c = np.stack([np.sin(pa) * Rp * ax / Rm, cy + np.cos(pa) * Rp * ay / Rm, np.full(len(p), z0 + hb + .056)], 1)
        return np.minimum(d3, np.linalg.norm(p - c, axis=1) - .0092)
    V, F = sdf_mesh(fn, (-.135, cy - .145, z0 - .006), (.135, cy + .145, z0 + hb + .112), .0011)
    return {'V': V, 'F': F}


PID = {'skin': 0, 'dress': 1, 'sleeve': 2, 'cloak': 3, 'hair': 4, 'crown': 5, 'brooch': 6, 'collar': 7, 'cuff': 8, 'ped': 9, 'inner': 10}


def brooch(c, n):
    """Круглая застёжка: валик по краю, выпуклая середина, восемь бусин между ними."""
    e1 = unit(np.cross(n, [0, 0, 1.])); e2 = np.cross(n, e1)
    M = np.stack([e1, e2, n])

    def fn(p):
        q = (p - c) @ M.T
        rho, a = np.hypot(q[:, 0], q[:, 1]), q[:, 2]
        d = np.maximum(rho - .0245, np.abs(a - .001) - .0045)                                   # основание
        d = np.minimum(d, np.hypot(rho - .0205, a - .0045) - .0047)                              # валик
        d = np.minimum(d, np.sqrt(rho ** 2 + (a + .0035) ** 2) - .0128)                          # середина
        th = np.arctan2(q[:, 1], q[:, 0]); k = np.round(th / (np.pi / 4)) * (np.pi / 4)
        d = np.minimum(d, np.sqrt((q[:, 0] - .0143 * np.cos(k)) ** 2 + (q[:, 1] - .0143 * np.sin(k)) ** 2 + (a - .0052) ** 2) - .0031)
        return d
    return sdf_mesh(fn, c - .032, c + .032, .0009)


def high():
    """Тяжёлая модель: все части с нормалями, номером части и развёрткой для узора."""
    B, D, Sl, Ck, Hr, C = need('body'), need('dress'), need('sleeves'), need('cloak'), need('hair'), need('crown')
    g = Grid(); d3 = need('g3')['d']
    Vs, Ts, Ns, Ps, Is = [], [], [], [], []

    def add(V, T, pid, par=None):
        V = np.asarray(V, float); T = np.asarray(T, np.int32)
        Ts.append(T + sum(len(x) for x in Vs)); Vs.append(V); Ns.append(vert_normals(V, T))
        Ps.append(np.zeros((len(V), 2)) if par is None else np.asarray(par, float))
        Is.append(np.full(len(T), pid, np.int8) if np.isscalar(pid) else np.asarray(pid, np.int8))

    # тело: кожа видна на лице, шее и кистях; на руках — узкий нижний рукав с манжетой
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
        cuff = m & (t > .66)
        rim = np.maximum(smooth(.66 + .035 - t, 0, .012), smooth(t - (.985 - .035), 0, .012))
        V[m & ~cuff] += N0[m & ~cuff] * .004
        V[cuff] += unit(rad[cuff]) * (.0085 + .0035 * rim[cuff])[:, None]
        pid[m] = PID['dress']; pid[cuff] = PID['cuff']
        e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1)
        par[cuff] = np.stack([np.arctan2(rad[cuff] @ e2, rad[cuff] @ e1) * .034, t[cuff] * L], 1)
    add(V, T, pid[T[:, 0]], par)
    body_v, body_t = V, T

    # ткань: наружная сторона несёт узор, внутренняя гладкая
    def cloth(Cx, thick, pid, par):
        v, t, u, w, inner = thicken(Cx['V'], Cx['F'], thick, par)
        r = np.hypot(v[:, 0], v[:, 1]); k = np.where(r > .318, (.318 + (r - .318) * .25) / np.maximum(r, 1e-9), 1)     # подол не шире постамента
        v[:, :2] *= k[:, None]
        add(v, t, np.where(inner[t].all(1), PID['inner'], pid), np.stack([u, w], 1))
    cloth(D, .010, PID['dress'], (D['u'], D['v']))
    cloth(Sl, .011, PID['sleeve'], (Sl['u'], Sl['v']))
    # плащ: для каймы нужна дальность до края (передние кромки и низ)
    cols = int(Ck['cols']); G0 = Ck['V0'].reshape(-1, cols, 3); rows = len(G0)
    seg = np.linalg.norm(np.diff(G0, axis=1), axis=2)
    left = np.concatenate([np.zeros((rows, 1)), np.cumsum(seg, 1)], 1); right = left[:, -1:] - left
    down = np.concatenate([np.zeros((1, cols)), np.cumsum(np.linalg.norm(np.diff(G0, axis=0), axis=2), 0)], 0)
    hem = down[-1:] - down
    edge = np.minimum(np.minimum(left, right), hem)
    alongc = np.where(hem < np.minimum(left, right), left, down)
    cloth(Ck, .014, PID['cloak'], (edge.reshape(-1), alongc.reshape(-1)))
    add(Hr['V'], Hr['F'], PID['hair'], np.stack([Hr['u'], Hr['v']], 1))
    add(C['V'], C['F'], PID['crown'])
    pv, pt = pedestal()
    add(pv, pt, PID['ped'])
    # застёжки на углах плаща и лента-ворот между ними
    cs = [G0[0, 0], G0[0, -1]]
    ns = [g.grad(d3, c[None], .006)[0] for c in cs]
    ns = [unit(n + [0, .6, 0]) for n in ns]
    cs = [c + [np.sign(c[0]) * -.012, 0, -.008] for c in cs]
    cs = [g.push_out(d3, c[None], .001)[0] for c in cs]
    for c, n in zip(cs, ns):
        bv, bt = brooch(c, n)
        add(bv, bt, PID['brooch'])
    tt = np.linspace(.04, .96, 40)[:, None]
    path = cs[0] * (1 - tt) + cs[1] * tt + np.array([0, 0, -.030]) * 4 * tt * (1 - tt)
    for _ in range(3):
        path = g.push_out(d3, path, .0015, rounds=12)
        dd = g.at(d3, path); path -= g.grad(d3, path, .005) * np.maximum(dd - .0015, 0)[:, None]
        path[1:-1] = .25 * path[:-2] + .5 * path[1:-1] + .25 * path[2:]
    nrm = g.grad(d3, path, .006)
    w, hh = .0105, .0055
    sec = lambda i: np.array([(-w, -.006), (-w, hh - .0012), (-w + .0012, hh), (w - .0012, hh), (w, hh - .0012), (w, -.006)])
    cv, ct, cuv = sweep(path, nrm, sec)
    add(cv, ct, PID['collar'], cuv)
    V, T = np.concatenate(Vs), np.concatenate(Ts)
    log('тяжёлая модель: треугольников', len(T))
    return {'V': V, 'T': T, 'N': np.concatenate(Ns), 'par': np.concatenate(Ps), 'pid': np.concatenate(Is), 'brooch': np.array(cs)}


def solid():
    """Сплошной камень: все части вместе, пустоты и узкие щели залиты. Поле расстояний до него."""
    H = need('high')
    g = Grid()
    occ = g.filled(g.solid(H['V'], H['T']), close=.006)
    return {'d': g.sdf(occ, H['V'], H['T'])}


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Лицу, кистям и короне — больше треугольников и места на карте."""
    B, S = need('body'), need('solid')['d']
    g = Grid()
    V, T = g.mesh(S)
    top = float(B['j_headtop'][2])
    hands = (B['j_finger3-1.L'] + B['j_finger3-1.R']) / 2
    face = np.exp(-(np.linalg.norm((V - [0, .09, top - .10]) / [.075, .06, .085], axis=1)) ** 2 * .9)
    hand = np.exp(-(np.linalg.norm((V - hands) / [.11, .06, .075], axis=1)) ** 2)
    crown_ = smooth(V[:, 2], top - .07, top - .04)
    keep = np.clip(.15 + .75 * np.maximum(face, hand) + .65 * crown_ + .25 * smooth(V[:, 2], top - .22, top - .1), 0, 1)
    frontish = smooth(V[:, 1], -.05, .05)
    dense = 1 + 1.6 * face + 1.0 * hand + .35 * crown_ + .35 * frontish * smooth(V[:, 2], .9, 1.1) - .3 * (V[:, 2] < TOP - .004) - .25 * (1 - frontish)
    log('поверхность камня: треугольников', len(T))
    v, t, uv = decimate_uv(V, T, TRIS, keep, dense)
    return {'V': v, 'T': t, 'UV': uv}


MAKE = {'body': body, 'bodygrid': bodygrid, 'dress': dress, 'g1': g1, 'sleeves': sleeves, 'g2': g2, 'cloak': cloak, 'g3': g3, 'hair': hair, 'crown': crown, 'high': high, 'solid': solid, 'low': low}
DEPS = {'bodygrid': ['body'], 'dress': ['bodygrid'], 'g1': ['dress'], 'sleeves': ['g1'], 'g2': ['sleeves'], 'cloak': ['g2'], 'g3': ['cloak'], 'hair': ['g3'], 'crown': ['body'], 'high': ['hair', 'crown'], 'solid': ['high'], 'low': ['solid']}
_memo = {}


def forced(name):
    return name in FORCE or ('--only' not in sys.argv and any(forced(d) for d in DEPS.get(name, [])))


def need(name):
    """Результат шага: из памяти, из .work/cache или посчитать. Названный в командной строке шаг и всё, что от него зависит, считается заново."""
    if name not in _memo:
        _memo[name] = cached(f'{NAME}-{name}' + ('' if FINE else '-draft'), MAKE[name], forced(name))
    return _memo[name]


def show(what):
    skin = (.6, .55, .5)
    if what == 'body':
        B = need('body'); V, F = B['V'], B['F']
        render([(V, F)], WORK / 't/body.png', views=((0, 5), (90, 5), (180, 5)), size=(600, 1200))
        render([(V, F)], WORK / 't/hands.png', views=((0, 0), (0, 60), (60, 10)), size=(700, 700), center=tuple((B['j_wrist.L'] + B['j_wrist.R']) / 2), span=.5)
    if what == 'dress':
        BG, D = need('bodygrid'), need('dress')
        render([(BG['V'], BG['F'], skin), (D['V'], D['F'])], WORK / 't/dress.png', views=((0, 5), (60, 5), (180, 5)), size=(600, 1200))
    if what == 'sleeves':
        BG, D, Sl = need('bodygrid'), need('dress'), need('sleeves')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6))]
        render(P, WORK / 't/sleeves.png', views=((0, 5), (60, 5), (180, 5), (-90, 5)), size=(600, 1200))
        render([P[0], P[1], (Sl['V0'], Sl['F'], (.45, .5, .6))], WORK / 't/sleeves0.png', views=((0, 5), (60, 5)), size=(600, 1200))
    if what == 'cloak':
        BG, D, Sl, Ck = need('bodygrid'), need('dress'), need('sleeves'), need('cloak')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Ck['V'], Ck['F'], (.5, .45, .55))]
        render(P, WORK / 't/cloak.png', views=((0, 5), (60, 5), (180, 5), (-90, 5)), size=(600, 1200))
        render(P[:3] + [(Ck['V0'], Ck['F'], (.5, .45, .55))], WORK / 't/cloak0.png', views=((0, 5), (60, 5), (180, 5)), size=(600, 1200))
    if what == 'hair':
        B, BG, D, Sl, Ck, Hr, C = need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('cloak'), need('hair'), need('crown')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Ck['V'], Ck['F'], (.5, .45, .55)), (Hr['V'], Hr['F'], (.5, .4, .3)), (C['V'], C['F'], (.6, .5, .3))]
        hd = (0, 0, float(B['j_headtop'][2]) - .13)
        render(P, WORK / 't/hair.png', views=((0, 5), (50, 10), (110, 5), (180, 5)), size=(700, 800), center=hd, span=.62)
    if what == 'high':
        H = need('high')
        col = np.array([(.62, .6, .58), (.45, .5, .58), (.42, .47, .56), (.5, .46, .55), (.5, .42, .32), (.6, .5, .3), (.6, .5, .3), (.6, .5, .3), (.55, .5, .35), (.4, .42, .46), (.3, .3, .34)])
        P = [(H['V'], H['T'][H['pid'] == i], tuple(col[i])) for i in range(11) if (H['pid'] == i).any()]
        render(P, WORK / 't/high.png', views=((0, 5), (40, 8), (180, 5)), size=(800, 1600), samples=32)
        render(P, WORK / 't/high-top.png', views=((0, 0), (35, 5)), size=(900, 900), center=(0, 0, 1.3), span=.62, samples=32)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], WORK / 't/low.png', views=((0, 5), (40, 8), (180, 5)), size=(800, 1600), flat=True)
        render([(L['V'], L['T'])], WORK / 't/low-top.png', views=((0, 0), (35, 5)), size=(900, 900), center=(0, 0, 1.3), span=.62, flat=True)
    if what == 'crown':
        B, BG, C = need('body'), need('bodygrid'), need('crown')
        hd = (0, .03, float(B['j_headtop'][2]) - .02)
        render([(BG['V'], BG['F'], skin), (C['V'], C['F'])], WORK / 't/crown.png', views=((0, 5), (35, 15), (90, 5), (0, 60)), size=(700, 700), center=hd, span=.42)
        pv, pf = pedestal()
        render([(pv, pf)], WORK / 't/ped.png', views=((0, 12),), size=(700, 400), center=(0, 0, .1), span=.9, flat=True)


if __name__ == '__main__':
    assert MPFB or 'body' not in FORCE, 'нужен путь к данным основы: --mpfb ПУТЬ/mpfb2/src/mpfb/data'
    for a in ARGS or ['pack']:
        need(a)
        if '--show' in sys.argv:
            show(a)
