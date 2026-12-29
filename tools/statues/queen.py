"""Королева: тело из основы человека, ткань симуляцией, резьба в картах.
  python tools/statues/queen.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: body dress sleeves cloak hair hard high low bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *

NAME = 'queen'
HEIGHT = 1.71                      # высота готовой статуи
DESIGN = 1.60                      # в этих размерах фигура собирается; в конце она увеличивается до HEIGHT, постамент остаётся прежним
TRIS = 22000                       # треугольников в лёгкой модели
NMAP, DMAP = 1536, 960             # стороны карт: нормали; тень, бронза и рёбра
SHARDS = 20
MISS = (.06, .025)                 # наибольшая доля промахов запекания: у одной части и по всей карте (замер: 0,043 и 0,018 — это залитые щели)
SLEEVE_SIM = False                 # рукава укладывать симуляцией (нет — оставить заданную форму)
CLOAK_SIM = False                  # накидку укладывать симуляцией (нет — оставить заданные складки)
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set() if '--look' in sys.argv else set(ARGS)      # --look: только показать готовое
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
                               wrist=np.array([sx * .80, 1.52 + .26 * top, 1.26 + .20 * top]),
                               palm=[sx * .12, -1, -.22], fingers=[-sx * .9, .04 - .08 * top, -.38],
                               elbow=np.array([sx * 2.15, -.25, 2.5]))
        R.update(Ra)
        s = '.' + side
        ax = unit(np.cross(n0, d0))        # ось сгиба пальцев
        d3 = unit(J['finger3-1' + s][1] - J['finger3-1' + s][0])

        def close(f, part=1.0):
            """Поворот вокруг нормали ладони, который кладёт палец рядом со средним."""
            df = unit(J[f'finger{f}-1' + s][1] - J[f'finger{f}-1' + s][0])
            a, b = df - n0 * (df @ n0), d3 - n0 * (d3 @ n0)
            return rot(n0, np.degrees(np.arctan2(n0 @ np.cross(a, b), a @ b)) * part)
        for f in '2345':
            for i, a in enumerate((20, 20, 14)):
                R[f'finger{f}-{i + 1}{s}'] = rot(ax, a * (1 + .1 * (int(f) - 2))) @ (close(f) if i == 0 and f != '3' else np.eye(3))
        d1 = unit(J['finger1-3' + s][1] - J['finger1-1' + s][0]); d2 = unit(J['finger2-1' + s][1] - J['finger2-1' + s][0])
        R['finger1-1' + s] = rot(unit(np.cross(d1, d2)), np.degrees(np.arccos(np.clip(d1 @ d2, -1, 1))) * .62)      # большой палец прижат
        R['finger1-2' + s] = rot(ax, 6)
    V = h.pose(R, S)
    F, idx = h.part('body', 'helper-l-eye', 'helper-r-eye')
    Fb, idb = h.part('body')
    foot = h.v[idb][:, 2].min()
    top = V[idb][:, 2].max()
    k = (DESIGN - .052 - TOP) / (top - foot)          # корона поднимется над макушкой на 0,052
    zn = (h.moved('neck01', J['neck01'][0])[2] - foot) * k + TOP

    def to(p):
        """В размеры статуи; ниже шеи фигура немного уже — плечи у каменной королевы узкие."""
        q = (np.asarray(p, float) - [0, .25, foot]) * k + [0, 0, TOP]
        q[..., 0] *= 1 - .07 * smooth(zn + .02 - q[..., 2], 0, .08)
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
    ds, L, Rhem = dz, (z_hip - TOP) * 1.035, .268
    m = int(L / ds)
    nl = 9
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
        rk.append(rr + .055 * t ** 1.3 * flute * front); zk.append(z)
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
        s = np.arange(-Le * .02, end, ds)
        c, t = along(P, L, s)
        hang = unit(np.array([0, 0, -1.]) - t * -t[:, 2:3])       # вниз, поперёк руки
        sidev = np.cross(t, hang)
        k = smooth(s, Le * .8, end)                               # 0 на плече, 1 у раскрытия
        r0 = .047 + .004 * smooth(s, Le * .4, Le) + .006 * (1 - smooth(s, 0, Le * .2))      # у плеча шире: рукав растёт из лифа
        a = r0 + .112 * np.sin(k * np.pi / 2) ** 1.5 * (1 - .16 * smooth(k, .84, 1) ** 2)      # полуось вниз; к раскрытию низ выравнивается и чуть подбирается — петля круглая, без острия
        b = r0 + .026 * k                                         # полуось вбок: раструб раскрыт
        ph = np.linspace(0, 2 * np.pi, n, endpoint=False)
        cs = np.sign(np.cos(ph)) * np.abs(np.cos(ph)) ** .8             # низ и верх петли тупее, чем у эллипса
        rings = (c + hang * (a - r0)[:, None])[:, None] + hang[:, None] * (a[:, None] * cs[None])[..., None] + sidev[:, None] * (b[:, None] * np.sin(ph)[None])[..., None]
        rings = rings + t[:, None] * (.35 * k[:, None] * a[:, None] * (1 + np.cos(ph)[None]))[..., None]     # низ петли тянется к кисти
        # петля не должна входить в тело: вдоль луча от руки останавливаемся перед камнем
        dirs = rings - c[:, None]; rho = np.linalg.norm(dirs, axis=2); dirs /= rho[..., None]
        bend = unit(np.gradient(t, axis=0) + 1e-9)                    # к середине сгиба: там ткань собирается складками
        fold = np.sin(2 * np.pi * (s - Le) / .023) * np.exp(-((s - Le) / .05) ** 2)       # три-четыре залома на сгибе локтя
        rho = rho * (1 + .20 * fold[:, None] * (.3 + .7 * np.clip((dirs * bend[:, None]).sum(2), 0, 1)))
        ts = np.arange(.012, .34, .002)
        f = g.at(d, (c[:, None, None] + dirs[:, :, None] * ts[None, None, :, None]).reshape(-1, 3)).reshape(len(s), n, -1)
        out_ = f >= .0125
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
    # Симуляция между рукой и телом даёт выбросы (ткани там тесно), а к заданной форме добавляет мало — по умолчанию без неё
    out = V if not SLEEVE_SIM else cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F']))], frames=45, bending=4, tension=40, mass=.5, dist=.005, self_col=False, quality=10, air=3)
    return {'V': out, 'F': F, 'u': np.concatenate(us), 'v': np.concatenate(vs), 'V0': V, 'side': np.concatenate([np.full(len(x), i) for i, x in enumerate(Vs)])}


def hair():
    """Волосы: одна оболочка по голове с пробором, две широкие пряди вдоль шеи к застёжкам, остальное уходит под накидку."""
    B, BG, D, Sl = need('body'), need('bodygrid'), need('dress'), need('sleeves')
    top = float(B['j_headtop'][2])
    hv = B['V'][B['w_head'] > .5]
    P = [(BG['V'], tris_of(BG['F']))]
    for C in (D, Sl):
        v, t, _ = thicken(C['V'], C['F'], .008, levels=0)
        P.append((v, t))
    V, T = hair_shell(P, top=top, eye=float(B['j_eye.L'][2]), ear=hv[hv[:, 0].argmax()], neck=float(B['j_neck01'][2]), yc=HAIR_Y,
                      band=(top - .066, top - .024, .0065))
    log('волосы: треугольников', len(T))
    return {'V': V, 'F': T}


def g3():
    """Поле расстояний: тело, платье, рукава и волосы — на всё это ляжет накидка."""
    BG, D, Sl, Hr = need('bodygrid'), need('dress'), need('sleeves'), need('hair')
    P = [(BG['V'], tris_of(BG['F'])), (Hr['V'], Hr['F'])]
    for C, t in ((D, .008), (Sl, .008)):
        v, tr, _ = thicken(C['V'], C['F'], t, levels=0)
        P.append((v, tr))
    return {'d': solid_grid(P)}


def cloak():
    """Накидка: от двух застёжек край идёт наискось по плечу к локтю и уходит за руку; дальше полотно висит только сзади, крупными складками."""
    B, BG, D, Sl, d = need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('g3')['d']
    rng = np.random.default_rng(23)
    g = Grid()
    z_neck = float(B['j_neck01'][2])
    pts = np.concatenate([BG['V'], D['V'], Sl['V']])
    c0 = np.array([0, -.012])
    zs = np.arange(z_neck + .04, TOP + .02, -.006)
    ph = np.radians(np.arange(-180, 181, 3.0))                      # 0 — сзади, ±90 — бока, 180 — спереди
    dirs = np.arctan2(-np.cos(ph), np.sin(ph))                      # угол в плоскости xy
    H = np.zeros((len(zs), len(ph)))
    for i, z in enumerate(zs):
        P = pts[np.abs(pts[:, 2] - z) < .012][:, :2]
        if len(P) > 8:
            H[i] = hull_radius(P, c0, dirs)
    H = np.maximum.accumulate(H, 0) + .014                          # ниже плеч накидка висит свободно, не затекая под выступы
    from scipy.interpolate import RegularGridInterpolator
    Rf = RegularGridInterpolator((-zs, ph), H, bounds_error=False, fill_value=None)
    cols, dl = (112, .0062) if FINE else (60, .0115)
    q = np.linspace(-1, 1, cols)
    nl = 6
    w = rng.uniform(.7, 1.4, nl); edges = np.concatenate([[0], np.cumsum(w)]) / w.sum() * 2
    amp = rng.uniform(.6, 1.15, nl)
    i = np.clip(np.searchsorted(edges, q + 1) - 1, 0, nl - 1)
    flute = amp[i] * -np.cos(2 * np.pi * (q + 1 - edges[i]) / (edges[i + 1] - edges[i]))
    from scipy.ndimage import gaussian_filter1d
    start = gaussian_filter1d((z_neck - .10 - rng.uniform(0, .34, nl))[i], cols / nl * .2)      # каждая складка начинается на своей высоте
    z = z_neck + .022 - .052 * smooth(np.abs(q), .62, 1.0)          # ворот: сзади у шеи, спереди опускается к застёжкам
    rows, L = [], 0.0
    floor = TOP + .018
    extra = 0
    while True:
        Phi = np.radians(126 - 50 * smooth(L, .02, .21) - 14 * smooth(L, .21, .65))        # край уходит за руку
        f = q * Phi
        depth = smooth(start - z, 0, .32)
        sway = np.interp(q + .05 * np.sin(z * 9 + 1.3) * depth, q, flute)                 # складки слегка гуляют по высоте
        add = .0115 * depth * sway + .020 * smooth(z_neck - .13 - z, 0, .3) + .012 * smooth(TOP + .14 - z, 0, .12)       # складки неглубокие: в зале глубокие дают чёрные полосы
        r = np.minimum(Rf(np.stack([-z, f], 1)) + add, .30)
        r2 = np.minimum(Rf(np.stack([-(z - .004), f], 1)) + add, .30)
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
    # Симуляция здесь портит: на мелкой сетке полотно собирается в частую гармошку с щелями. Крупные складки заданы формой — её и оставляем
    out = V if not CLOAK_SIM else cloth_sim(V, F, pin, [(B['V'], T), (D['V'], tris_of(D['F'])), (Sl['V'], tris_of(Sl['F'])), (disc, dF)],
                                            frames=50, bending=6, tension=40, mass=.6, dist=.006, self_dist=dl * .3, quality=8, air=3)
    return {'V': out, 'F': F, 'V0': V, 'cols': np.array(cols)}


def crown():
    """Корона: широкий обод с камнями и витыми кромками, пять лилий и пять зубцов с жемчужиной между ними."""
    top = float(need('body')['j_headtop'][2])
    z0, hb, Rm, cy = top - .060, .032, .0815, .020
    ax, ay = .077, .086
    N = 5

    def fn(p):
        x, y, z = p[:, 0] / ax, (p[:, 1] - cy) / ay, p[:, 2]
        z = np.where(z > z0 + hb, z0 + hb + (z - z0 - hb) / .75, z)        # зубцы ниже, обод прежний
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
        Rp = Rm + .20 * (hb + .05) + .02 * .05
        c = np.stack([np.sin(pa) * Rp * ax / Rm, cy + np.cos(pa) * Rp * ay / Rm, np.full(len(p), z0 + hb + .0375 + .0062)], 1)      # сидят на остриях
        return np.minimum(d3, np.linalg.norm(p - c, axis=1) - .0092)
    V, F = sdf_mesh(fn, (-.135, cy - .145, z0 - .006), (.135, cy + .145, z0 + hb + .112), .0011)
    return {'V': V, 'F': F}


HAIR_Y = .018                      # середина головы спереди назад: от неё считаются пробор и борозды волос
PID = {'skin': 0, 'dress': 1, 'sleeve': 2, 'cloak': 3, 'hair': 4, 'crown': 5, 'brooch': 6, 'collar': 7, 'cuff': 8, 'ped': 9, 'inner': 10, 'under': 11}


def fig(p, k):
    """Из размеров, в которых фигура собрана, в размеры готовой статуи: увеличение в k раз от верха постамента. Обратно — fig(p, 1 / k)."""
    return (np.asarray(p, float) - [0, 0, TOP]) * k + [0, 0, TOP]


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
    top = float(B['j_headtop'][2])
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
        pid[m] = PID['under']; pid[cuff] = PID['cuff']
        e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1)
        par[cuff] = np.stack([np.arctan2(rad[cuff] @ e2, rad[cuff] @ e1) * .034, t[cuff] * L], 1)
    add(V, T, pid[T].max(1), par)

    # ткань: наружная сторона несёт узор, внутренняя гладкая
    def cloth(Cx, thick, pid, par):
        V0 = np.array(Cx['V'], float)
        # низ, лежащий на постаменте, разровнять: после симуляции там мелкие заломы
        Tq = tris_of(Cx['F']); low_ = smooth(TOP + .05 - V0[:, 2], 0, .03)
        for _ in range(6):
            A = np.zeros_like(V0); cnt = np.zeros(len(V0))
            for i, j in ((0, 1), (1, 2), (2, 0)):
                np.add.at(A, Tq[:, i], V0[Tq[:, j]]); np.add.at(A, Tq[:, j], V0[Tq[:, i]]); np.add.at(cnt, Tq[:, i], 1); np.add.at(cnt, Tq[:, j], 1)
            V0 += (A / np.maximum(cnt, 1)[:, None] - V0) * (.6 * low_)[:, None]
        V0[:, 2] = np.maximum(V0[:, 2], TOP + .006)
        v, t, u, w, inner = thicken(V0, Cx['F'], thick, par)
        r = np.hypot(v[:, 0], v[:, 1]); k = np.where(r > .30, (.30 + (r - .30) * .25) / np.maximum(r, 1e-9), 1)     # подол не шире постамента
        v[:, :2] *= k[:, None]
        add(v, t, np.where(inner[t].any(1), PID['inner'], pid), np.stack([u, w], 1))      # изнанка и торцы — без узора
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
    add(Hr['V'], Hr['F'], PID['hair'])
    add(C['V'], C['F'], PID['crown'])
    # застёжки на углах плаща и лента-ворот между ними
    cs = [G0[0, 0], G0[0, -1]]
    ns = [g.grad(d3, c[None], .006)[0] for c in cs]
    ns = [unit(n + [0, .6, 0]) for n in ns]
    cs = [c + [np.sign(c[0]) * -.012, 0, -.008] for c in cs]
    cs = [g.push_out(d3, c[None], .001)[0] for c in cs]
    for c, n in zip(cs, ns):
        bv, bt = brooch(c, n)
        add(bv, bt, PID['brooch'])
    tt = np.linspace(.03, .97, 56)[:, None]
    path = cs[0] * (1 - tt) + cs[1] * tt + np.array([0, 0, -.042]) * 4 * tt * (1 - tt)
    ys = np.arange(.25, -.05, -.0015)
    d1 = need('g1')['d']                                            # лента лежит на платье; концы прядей уходят под неё
    f = g.at(d1, np.stack([np.repeat(path[:, 0], len(ys)), np.tile(ys, len(path)), np.repeat(path[:, 2], len(ys))], 1)).reshape(len(path), -1)
    path[:, 1] = ys[np.maximum((f < .002).argmax(1) - 1, 0)]         # спереди до первой встречи с камнем
    for _ in range(6):
        path[1:-1] = .25 * path[:-2] + .5 * path[1:-1] + .25 * path[2:]
    nrm = g.grad(d1, path, .012)
    for _ in range(6):
        nrm[1:-1] = unit(.25 * nrm[:-2] + .5 * nrm[1:-1] + .25 * nrm[2:])
    w, hh = .0150, .0055
    sec = lambda i: np.array([(-w, -.006), (-w, hh - .0012), (-w + .0012, hh), (w - .0012, hh), (w, hh - .0012), (w, -.006)])
    cv, ct, cuv = sweep(path, nrm, sec)
    add(cv, ct, PID['collar'], cuv)
    # фигура собрана в размерах DESIGN — увеличить до HEIGHT от верха постамента; подол при этом не шире постамента
    V = np.concatenate(Vs)
    k = (HEIGHT - TOP) / (V[:, 2].max() - TOP)
    V = fig(V, k)
    r = np.hypot(V[:, 0], V[:, 1]); low_ = smooth(TOP + .30 - V[:, 2], 0, .12)
    V[:, :2] *= (1 - low_ * (1 - np.where(r > .30, (.30 + (r - .30) * .25) / np.maximum(r, 1e-9), 1)))[:, None]
    pv, pt = pedestal()
    add(pv, pt, PID['ped'])
    V, T = np.concatenate([V, Vs[-1]]), np.concatenate(Ts)
    log('тяжёлая модель: треугольников', len(T), 'увеличение', round(float(k), 4))
    return {'V': V, 'T': T, 'N': np.concatenate(Ns), 'par': np.concatenate(Ps), 'pid': np.concatenate(Is), 'k': np.array(k)}


def chips():
    """Выщербины постамента: середина и размер."""
    return [(np.array([.372 * np.cos(np.radians(a)), .372 * np.sin(np.radians(a)), TOP - z]), r) for a, r, z in ((205, .034, .012), (318, .026, .012), (95, .020, .062))]


def solid():
    """Сплошной камень: все части вместе, пустоты и узкие щели залиты. Поле расстояний до него."""
    H = need('high')
    g = Grid()
    occ = g.filled(g.solid(H['V'], H['T']), close=.006)
    for k, (c, r) in enumerate(chips()):                            # выщербины на кромке постамента
        occ = g.chip(occ, c, r, seed=40 + k)
    d = g.sdf(occ)
    exact = g.sdf(occ, H['V'], H['T'])
    far = np.abs(d - exact) > .004                                  # у выщербин и залитых щелей поверхность уже не та, что у тяжёлой модели
    return {'d': np.where(far, d, exact)}


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Лицу, кистям и короне — больше треугольников и места на карте."""
    B, S, k = need('body'), need('solid')['d'], float(need('high')['k'])
    g = Grid()
    Vf, T = g.mesh(S)
    V = fig(Vf, 1 / k)                                              # приметы тела заданы в размерах сборки
    top = float(B['j_headtop'][2])
    hands = (B['j_finger3-1.L'] + B['j_finger3-1.R']) / 2
    face = np.exp(-(np.linalg.norm((V - [0, .09, top - .10]) / [.075, .06, .085], axis=1)) ** 2 * .9)
    hand = np.exp(-(np.linalg.norm((V - hands) / [.11, .06, .075], axis=1)) ** 2)
    crown_ = smooth(V[:, 2], top - .07, top - .04)
    keep = np.clip(.10 + .45 * face + .8 * hand + .45 * crown_, 0, .9)
    front = smooth(V[:, 1], -.05, .05)
    dense = 1 + 1.6 * face + 1.0 * hand + .3 * crown_ + .9 * front * smooth(V[:, 2], .93, 1.0) * smooth(1.32 - V[:, 2], 0, .04) - .35 * (V[:, 2] < TOP - .004) - .3 * (1 - front) * (V[:, 2] < 1.2)
    log('поверхность камня: треугольников', len(T))
    v, t, uv = decimate_uv(Vf, T, TRIS, keep, dense, keep_factor=.35)
    return {'V': v, 'T': t, 'UV': uv}


def gbuf():
    """Для каждой точки карты — место на тяжёлой модели: нормаль, часть и развёртка узора. Где места не нашлось (залитая щель, выщербина) —
    промах: нормаль лёгкой модели и простой камень. Доли по частям печатаются; выше MISS сборка останавливается."""
    L, H, S = need('low'), need('high'), need('solid')['d']
    g = Grid()
    tri, bar = raster(L['UV'], NMAP)
    mask = tri >= 0
    P = np.einsum('nk,nkj->nj', bar[mask], L['V'][L['T'][tri[mask]]])
    Ng = g.grad(S, P, .004)                                         # нормаль лёгкой модели — по сплошному камню, без граней
    vis = g.at(S, H['V'][H['T']].mean(1)) > -.003                   # спрятанное в толще камня не нужно
    Th = H['T'][vis]; ph = H['pid'][vis]
    log('точек карты', len(P), 'видимых треугольников', len(Th))
    loc, idx, w, hit, _ = ray_bake(H['V'], Th, P, Ng)
    N = np.where(hit[:, None], unit(np.einsum('nk,nkj->nj', w, H['N'][Th[idx]])), Ng)
    par = np.einsum('nk,nkj->nj', w, H['par'][Th[idx]])
    pid = ph[idx]                                                   # промах относится к части, которая к нему ближе всех
    # Промах — точка, для которой на тяжёлой модели нет поверхности, обращённой туда же, ни по лучу, ни рядом. Так выглядят залитые щели
    # (между пальцами, под подолом, рукав у тела) и выщербины: там и должен быть простой камень. Чужой слой лучом снаружи взять нельзя.
    name = {v: k for k, v in PID.items()}
    log('запекание по частям: точек карты, промахов, доля')
    for i in list(np.unique(pid)) + [None]:
        m = pid == i if i is not None else np.ones(len(pid), bool)
        f = float((~hit[m]).mean())
        log(f'  {name[i] if i is not None else "всего":8s} {int(m.sum()):8d} {int((~hit[m]).sum()):7d} {f:.4f}')
        assert f <= MISS[i is None], f'запекание: у части {name.get(i, "всего")} промахов больше допустимого: {f:.4f}'
    return {'mask': mask, 'P': loc.astype(np.float32), 'N': N.astype(np.float32), 'par': par.astype(np.float32), 'pid': pid, 'hit': hit}


def relief(P, pid, par, D, B):
    """Резьба по частям: высота (в единицах статуи), доля бронзы и спокойствие камня (1 — гладко, как кожа; 0 — весь мелкий рельеф) по точкам карты.
    P — в размерах сборки."""
    n = len(P)
    h, br, soft = np.zeros(n), np.zeros(n), np.zeros(n)
    u, v = par[:, 0].astype(float), par[:, 1].astype(float)
    RAIL, PAT = .0024, .0016

    def band(m, t, s, half, fill):
        """Кайма: два валика по краям и узор между ними. t — поперёк от середины, s — вдоль."""
        rails = np.maximum(bump(t[m] - half, .0034), bump(t[m] + half, .0034))
        inside = np.abs(t[m]) < half - .002
        hh = np.maximum(rails * RAIL, np.where(inside, fill(s[m], t[m]), 0) * PAT)
        h[m] = np.maximum(h[m], hh); br[m] = np.maximum(br[m], np.clip(hh / PAT, 0, 1))

    # платье: на лифе узор щитком и швы; пояс низкий, на бёдрах, мысом вниз; от мыса до подола две каймы
    m = pid == PID['dress']
    zt = float(D['z_top'])
    vmax = float(D['v'].max())
    au = np.abs(u)
    vb = (zt - .925) + .075 * np.clip(1 - au / .13, 0, 1) ** 1.3      # ось пояса: по бокам на бёдрах, спереди мыс
    vp = zt - .925 + .075                                            # остриё мыса
    hw = .058 * np.where(v < .13, 1, np.sqrt(np.clip(1 - ((v - .13) / .115) ** 2, 0, 1)))      # полуширина щитка
    vt = .103 - .018 * (au / .058) ** 2                              # верх щитка идёт под лентой-воротом, выше неё узора нет
    sh = m & (v > vt) & (v < .25)
    tt = au - hw
    hh = np.maximum(bump(tt, .0036) * RAIL * (hw > .004), bump(v - vt - .004, .0036) * RAIL * (au < .058))[sh]
    h[sh] = np.maximum(h[sh], hh); br[sh] = np.maximum(br[sh], hh / RAIL)
    ins = sh & (tt < -.0045) & (v > vt + .009)
    fill = np.maximum(scroll(v[ins], u[ins], .046, .013, .003) * (au[ins] < .02), lozenges(u[ins], v[ins], .023, .0023) * (au[ins] > .024) * .85)
    h[ins] = np.maximum(h[ins], fill * PAT); br[ins] = np.maximum(br[ins], fill * .8)
    seam = m & (v > .06) & (v < vb - .02)                            # швы лифа: от проймы к поясу
    us = .074 + .02 * smooth(v, .06, .16) - .012 * smooth(v, .2, .32)
    h[seam] -= bump(au[seam] - us[seam], .003) * .0012
    belt = m & (np.abs(v - vb) < .03)
    band(belt, v - vb, u, .0125, lambda s_, t: roundels(s_, t, .026, .0066))
    skirt = m & (v >= vb + .012)
    uc = .016 + .058 * smooth(v, vp, vmax) ** .8                     # каймы от мыса расходятся к подолу
    for sg in (-1, 1):
        band(skirt & (np.abs(u - sg * uc) < .03), u - sg * uc, v, .0155, lambda s_, t: braid(s_, t, .034, .0074, .0033))
    hem = m & (v > vmax - .075) & (v < vmax - .012)
    band(hem, v - (vmax - .043), u, .017, lambda s_, t: lozenges(s_, t, .026, .0026))
    # рукава: кайма по раскрытию
    m = pid == PID['sleeve']
    band(m & (v < .05), v - .024, u, .0165, lambda s_, t: lozenges(s_, t, .026, .0026))
    # плащ: широкая кайма по кромкам и подолу
    m = pid == PID['cloak']
    band(m & (u < .058), u - .028, v, .019, lambda s_, t: roundels(s_, t, .040, .0112))
    # волосы: мелкие бороздки вдоль прядей
    m = pid == PID['hair']
    uu = hair_flow(P[m], HAIR_Y - .03) + .0012 * np.sin(P[m][:, 2] * 55 + P[m][:, 0] * 31)
    h[m] = .0013 * np.cos(2 * np.pi * uu / .0072) + .0010 * np.cos(2 * np.pi * uu / .019 + 1.3)       # тонкие борозды и редкие глубокие
    # манжеты и ворот: сетка и ряд точек
    m = pid == PID['cuff']
    h[m] = lozenges(u[m], v[m], .020, .0024) * .0012; br[m] = .75
    m = pid == PID['collar']
    h[m] = np.maximum(bump(np.abs(u[m]) - .0115, .003) * .0012, roundels(v[m], u[m], .021, .0056) * .0014); br[m] = .8
    br[pid == PID['crown']] = 1; br[pid == PID['brooch']] = .85
    soft[:] = .45
    soft[(pid == PID['dress']) & (v < vb - .03)] = .85               # лиф гладкий: мелкая волна на нём читается как чеканка
    soft[pid == PID['hair']] = .7; soft[pid == PID['skin']] = 1; soft[pid == PID['ped']] = 0
    return h, br, soft


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G, D, B, S, k = need('gbuf'), need('dress'), need('body'), need('solid')['d'], float(need('high')['k'])
    g = Grid()
    mask, pid, hit = G['mask'], G['pid'], G['hit']
    P, N = G['P'].astype(np.float64), G['N'].astype(np.float64)
    h, br, calm = relief(fig(P, 1 / k), pid, G['par'], D, B)
    h[~hit] = 0; br[~hit] = 0                                       # промах: простой камень без узора
    lump, chis, pore, crack = stone_relief(P, seed=7)
    cur = curvature(g, S, P)
    ped = pid == PID['ped']; skin = pid == PID['skin']; rough = 1 - calm
    chip = -smooth(cur, .55, 1.1) * smooth(fbm(P, 38, 2, 11), .56, .7) * .004 * ped           # сколы на рёбрах — только у постамента
    h = h + lump * rough * (1 + .8 * ped) + chis * np.where(ped, 1.6, .3 * rough) + (pore * (.4 + .9 * ped) + crack * (.55 + .45 * ped)) * rough * (pid != PID['hair']) + chip

    def full(a):
        A = np.zeros(mask.shape + a.shape[1:], np.float32); A[mask] = a
        return A
    hm = full(h)
    Nc = carve(full(P), full(N), hm, mask)
    ao = ambient(g, S, P, N)
    fine = (hm - blur_map(hm, mask, 2.5))[mask]                    # мелкий рельеф: выступ — плюс
    wide = (hm - blur_map(hm, mask, 9.0))[mask]
    cav = np.clip(1 - .55 * smooth(-wide, .0002, .0018), 0, 1)
    ao = np.clip(ao, 0, 1) ** 1.1 * cav
    ao = np.where(skin, 1 - (1 - ao) * .55, ao)                     # лицо и кисти светлее: тень под короной и волосами их не глушит
    crown = pid == PID['crown']
    ao = np.where(crown, 1 - (1 - ao) * .6, ao)
    edge = np.clip(.5 + .30 * np.clip(cur, -1.6, 1.6) + fine / .0022 * .5, 0, 1)
    edge = np.where(skin, .5, edge)                                 # на коже ни стёртых рёбер, ни ямок: веки и пальцы не белеют
    wear = .55 + .45 * smooth(fbm(P, 22, 3, 13), .3, .7)            # бронза стёрта пятнами, держится на выступах
    bronze = np.clip(br * wear * (.55 + .45 * smooth(edge, .4, .7)), 0, .8) * smooth(ao, .15, .5)
    bronze = np.where(crown, 1, bronze)                             # корона: вся в светлой бронзе, по ней узнают ферзя
    A = full(Nc[mask][:, [0, 2, 1]] * [1, 1, -1]) * .5 + .5         # оси игры: y вверх
    A = spread(A, mask)
    Dm = spread(full(np.stack([ao, bronze, edge], 1)), mask)
    return {'n': np.round(A * 255).astype(np.uint8), 'd': np.round(np.clip(Dm, 0, 1) * 255).astype(np.uint8)}


def pack_():
    """Файлы для сайта: models/queen.bin с обломками и две карты."""
    from PIL import Image
    L, M, S = need('low'), need('bake'), need('solid')['d']
    g = Grid()
    Image.fromarray(M['n'][::-1]).save(OUT / f'{NAME}-n.webp', quality=92, method=6)
    Image.fromarray(M['d'][::-1]).resize((DMAP, DMAP), Image.LANCZOS).save(OUT / f'{NAME}-d.webp', quality=86, method=6)
    V, T, UV = L['V'], L['T'], L['UV']
    parts = shatter(V, T, UV, g, S, SHARDS)
    head = pack(NAME, (V[T], UV, np.zeros(len(T), int)), parts, {'look': 2})
    nt = sum(len(p[0]) for p in parts)
    log('тело', len(T), 'треугольников; обломков', len(parts), 'в них', nt, f'(×{nt / len(T):.2f})', 'высота', head['height'], 'радиус', head['radius'])
    return {'ok': np.array(1)}


MAKE = {'body': body, 'bodygrid': bodygrid, 'dress': dress, 'g1': g1, 'sleeves': sleeves, 'cloak': cloak, 'g3': g3, 'hair': hair, 'crown': crown, 'high': high, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_}
DEPS = {'bodygrid': ['body'], 'dress': ['bodygrid'], 'g1': ['dress'], 'sleeves': ['g1'], 'hair': ['sleeves'], 'g3': ['hair'], 'cloak': ['g3'], 'crown': ['body'], 'high': ['cloak', 'crown'], 'solid': ['high'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake']}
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
    if what == 'hair':
        B, BG, D, Sl, Hr = need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('hair')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Hr['V'], Hr['F'], (.5, .4, .3))]
        hd = (0, 0, float(B['j_headtop'][2]) - .13)
        render(P, WORK / 't/hair.png', views=((0, 5), (50, 10), (110, 5), (180, 5)), size=(700, 800), center=hd, span=.62)
    if what == 'cloak':
        BG, D, Sl, Hr, Ck = need('bodygrid'), need('dress'), need('sleeves'), need('hair'), need('cloak')
        P = [(BG['V'], BG['F'], skin), (D['V'], D['F']), (Sl['V'], Sl['F'], (.45, .5, .6)), (Hr['V'], Hr['F'], (.5, .4, .3)), (Ck['V'], Ck['F'], (.5, .45, .55))]
        render(P, WORK / 't/cloak.png', views=((0, 5), (60, 5), (180, 5), (-90, 5)), size=(600, 1200))
        render(P[:4] + [(Ck['V0'], Ck['F'], (.5, .45, .55))], WORK / 't/cloak0.png', views=((0, 5), (60, 5), (180, 5)), size=(600, 1200))
    if what == 'high':
        H = need('high')
        col = np.array([(.62, .6, .58), (.45, .5, .58), (.42, .47, .56), (.5, .46, .55), (.5, .42, .32), (.6, .5, .3), (.6, .5, .3), (.6, .5, .3), (.55, .5, .35), (.4, .42, .46), (.3, .3, .34), (.45, .5, .58), (.5, .42, .32)])
        P = [(H['V'], H['T'][H['pid'] == i], tuple(col[i])) for i in range(13) if (H['pid'] == i).any()]
        render(P, WORK / 't/high.png', views=((0, 5), (40, 8), (180, 5)), size=(800, 1600), center=(0, 0, .87), span=1.86, samples=32)
        render(P, WORK / 't/high-top.png', views=((0, 0), (35, 5), (180, 5)), size=(900, 900), center=(0, 0, 1.40), span=.66, samples=32)
        render(P, WORK / 't/high-hands.png', views=((0, 0), (0, 50), (60, 10)), size=(700, 700), center=(0, .1, 1.03), span=.44, samples=32)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], WORK / 't/low.png', views=((0, 5), (40, 8), (180, 5)), size=(800, 1600), flat=True)
        render([(L['V'], L['T'])], WORK / 't/low-top.png', views=((0, 0), (35, 5)), size=(900, 900), center=(0, 0, 1.3), span=.62, flat=True)
    if what == 'pack':                                              # силуэт лёгкой модели — так фигура читается издали
        L = need('low')
        render([(L['V'], L['T'])], WORK / 'accept/silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5)), size=(500, 1000), center=(0, 0, .87), span=1.86, black=True, samples=4)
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
