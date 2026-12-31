"""Конь с рыцарем: конь — формулами (horse.py), всадник — основа человека в латах, резьба в картах.
  python tools/statues/knight.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: rider armor solid low gbuf bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache.
Называть самый ранний изменённый шаг: остальные пересчитаются за ним. Меняли позу, масштаб, поворот или место коня (horse.py, SC, ORG, YAW) — шаг rider:
места всадника хранятся в осях статуи. Вся сборка — около 6 минут.
--draft — грубая сетка для примерки; --show — быстрый показ без Blender (.work/t); --silhouette — силуэт для приёмки (.work/accept)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *
import horse as hz
from horse import Shape, RCone, Ell, Fn, Sym, Placed, smin, smax, field, look

NAME = 'knight'
HEIGHT = 1.66
TRIS = 18000                       # треугольников в лёгкой модели
NMAP, DMAP = 1536, 960
SHARDS = 18
YAW = -30                          # фигура повёрнута на постаменте: конь смотрит вперёд и влево — сзади видны и голова коня (слева), и меч (справа)
SC = .70                           # высота коня в холке (стоящего) в единицах статуи
ORG = (.103, -.170)                # куда встаёт начало осей коня, чтобы вся фигура была в круге
RH = .985                         # рост всадника
HAND_R = (.150, .115, -.060)       # правая кисть от плечевого сустава: вправо, вперёд, вверх (в единицах статуи) — рука с мечом поднята вправо и вверх
HAND_L = (.070, .215, -.215)       # левая: у холки, держит повод; на предплечье щит
SHOULDERS = 1.15                   # всадник шире в плечах
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set() if '--look' in sys.argv else set(ARGS)
FINE = '--draft' not in sys.argv
F32 = np.float32

HORSE = hz.Horse()
O3, RH3, _ = hz.frame(YAW, SC, ORG)
FWD, LEFT, UP = RH3


def hs(q):
    """Точка в осях коня → в осях статуи."""
    return O3 + SC * (np.asarray(q, float) @ RH3)


def hv(v):
    """Направление в осях коня → в осях статуи."""
    return np.asarray(v, float) @ RH3


class Vox:
    """Поле на решётке как тело: значения d в центрах ячеек решётки g."""

    def __init__(self, g, d):
        self.g, self.d = g, d
        self.lo, self.hi = g.lo + 2 * g.h, g.lo + (np.array(d.shape) - 2) * g.h

    def __call__(self, p):
        from scipy.ndimage import map_coordinates
        return map_coordinates(self.d, ((p - self.g.lo.astype(F32)) / F32(self.g.h) - F32(.5)).T, order=1, mode='nearest').astype(F32)


# ---------- всадник ----------
def rot_between(a, b):
    a, b = unit(a), unit(b)
    v = np.cross(a, b); n = np.linalg.norm(v)
    return np.eye(3) if n < 1e-9 else rot(v, np.degrees(np.arctan2(n, a @ b)))


def rider():
    """Тело всадника в позе: сидит прямо, бёдра вперёд и в стороны, правая рука держит меч у плеча, левая — щит и повод."""
    h = Human(MPFB)
    h.target('macrodetails/caucasian-male-young')
    h.target('macrodetails/universal-male-young-maxmuscle-averageweight', .5)
    J = h.joints()
    R, S = {}, {'wrist.L': .45, 'wrist.R': .45, 'head': .86, 'clavicle.L': SHOULDERS, 'clavicle.R': SHOULDERS, 'upperarm01.L': 1 / SHOULDERS, 'upperarm01.R': 1 / SHOULDERS}       # кисти и голова прячутся в рукавицах и шлеме

    def wr(b):
        p = h.rig[b]['parent']
        return (wr(p) if p else np.eye(3)) @ R.get(b, np.eye(3))

    def aim(b, rest, to):
        Rp = wr(h.rig[b]['parent'])
        R[b] = Rp.T @ rot_between(Rp @ rest, to) @ Rp

    R['root'] = rot([1, 0, 0], -5)
    for s, sx in (('L', -1), ('R', 1)):
        d = lambda a, b: unit(J[b + '.' + s][0] - J[a + '.' + s][0])
        aim('upperleg01.' + s, d('upperleg01', 'lowerleg01'), [sx * .50, np.cos(np.radians(24)), -np.sin(np.radians(24))])
        aim('lowerleg01.' + s, d('lowerleg01', 'foot'), [sx * .0, .12, -1])
        aim('foot.' + s, d('foot', 'toe1-1'), [sx * .16, 1, -.22])
    h.frames(R, S, J)
    k0 = RH / (h.v[h.part('body')[1]][:, 2].max() - h.v[h.part('body')[1]][:, 2].min())
    for s, sx, off, pole in (('R', 1, HAND_R, [.5, -.6, -1]), ('L', -1, HAND_L, [-.9, -.3, -1])):
        sh = h.moved('upperarm01.' + s, J['upperarm01.' + s][0])
        e0, w0 = J['lowerarm01.' + s][0], J['wrist.' + s][0]
        l1, l2 = np.linalg.norm(e0 - J['upperarm01.' + s][0]), np.linalg.norm(w0 - e0)
        w = sh + np.array(off) / k0
        v = w - sh; d = min(np.linalg.norm(v), (l1 + l2) * .999); v = unit(v)
        a_ = (l1 * l1 - l2 * l2 + d * d) / (2 * d); hh = np.sqrt(max(l1 * l1 - a_ * a_, 0))
        pv = np.array(pole, float); pv = unit(pv - v * (pv @ v))
        el = sh + v * a_ + pv * hh
        aim('upperarm01.' + s, unit(e0 - J['upperarm01.' + s][0]), el - sh)
        aim('lowerarm01.' + s, unit(w0 - e0), sh + v * d - el)
    V = h.pose(R, S)
    Fq, idx = h.part('body')
    foot, top = h.v[idx][:, 2].min(), h.v[idx][:, 2].max()
    k = RH / (top - foot)
    hip = (h.moved('upperleg01.L', J['upperleg01.L'][0]) + h.moved('upperleg01.R', J['upperleg01.R'][0])) / 2
    seat = hs(HORSE.tw(hz.CAN['seat'])) + [0, 0, .080 * RH + .020]
    M = np.stack([-LEFT, FWD, UP], 1)                              # оси человека (вправо, вперёд, вверх) → оси статуи

    def to(p):
        return seat + (np.asarray(p, float) - hip) * k @ M.T
    out = {'V': to(V[idx]), 'F': np.array(Fq, np.int32), 'k': np.array(k)}
    reg = {'head': ['head', 'jaw'] + [b for b in h.bones if b[:4] in ('leva', 'ocul', 'orbi', 'oris', 'riso', 'spec', 'temp', 'tong', 'eye.')],
           'neck': ['neck01', 'neck02', 'neck03'],
           'torso': ['root', 'spine01', 'spine02', 'spine03', 'spine04', 'spine05', 'pelvis.L', 'pelvis.R', 'breast.L', 'breast.R', 'clavicle.L', 'clavicle.R', 'shoulder01.L', 'shoulder01.R']}
    for s in 'LR':
        reg['hand' + s] = [b for b in h.bones if b.endswith('.' + s) and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist'))]
        reg['fore' + s] = ['lowerarm01.' + s, 'lowerarm02.' + s]
        reg['arm' + s] = ['upperarm01.' + s, 'upperarm02.' + s]
        reg['thigh' + s] = ['upperleg01.' + s, 'upperleg02.' + s]
        reg['shin' + s] = ['lowerleg01.' + s, 'lowerleg02.' + s]
        reg['foot' + s] = [b for b in h.bones if b.endswith('.' + s) and (b.startswith('foot') or b.startswith('toe'))]
    for r, bs in reg.items():
        out['w_' + r] = h.W[idx][:, [h.bones.index(b) for b in bs]].sum(1)
    for b in ('root', 'spine03', 'spine01', 'neck01', 'head') + tuple(x + '.' + s for s in 'LR' for x in ('upperleg01', 'lowerleg01', 'foot', 'toe1-1', 'upperarm01', 'lowerarm01', 'wrist', 'finger3-1')):
        out['j_' + b] = to(h.moved(b, J[b][0]))
    out['j_headtop'] = to(h.moved('head', J['head'][1]))
    return out


REG = ['torso', 'neck', 'head'] + [x + s for s in 'LR' for x in ('arm', 'fore', 'hand', 'thigh', 'shin', 'foot')]


def armor():
    """Латы: поле расстояний до тела на своей решётке, отодвинутое на толщину пластин. Толщина зависит от области тела;
    у суставов, на поясе и на стопе пластины идут внахлёст — ступеньками вдоль кости."""
    from scipy.spatial import cKDTree
    B = need('rider')
    V, T = B['V'], tris_of(B['F'])
    h = .0016 if FINE else .004
    g = Grid(lo=V.min(0) - .06, hi=V.max(0) + .06, h=h)
    occ = g.filled(g.solid(V, T))
    d = g.sdf(occ, V, T, blur=.8)
    I = np.nonzero(np.abs(d) < .05)
    P = (np.stack(I, 1) + .5) * h + g.lo
    W = np.stack([B['w_' + r] for r in REG], 1)
    r_ = subdivide(V, [list(f) for f in B['F']], 1, tuple(W[:, i:i + 3] for i in range(0, W.shape[1], 3)))
    Ws = np.concatenate([w if w.ndim > 1 else w[:, None] for w in r_[2:]], 1)
    _, j = cKDTree(r_[0]).query(P, workers=3)
    Wp = Ws[j].astype(np.float32)
    w = lambda r: Wp[:, REG.index(r)]
    saw = lambda x: x - np.floor(x)
    root, neck = B['j_root'], B['j_neck01']
    ru = unit(neck - root); rf = unit(FWD - ru * (FWD @ ru)); rl = np.cross(ru, rf)
    zc, yf, xl = (P - root) @ ru, (P - root) @ rf, (P - root) @ rl
    zn = (neck - root) @ ru                                          # высота основания шеи над тазом
    zw = zn * .36                                                    # пояс
    tor = w('torso')
    t = .006 * tor + .006 * w('neck') - .02 * w('head')              # под пластинами — тонкий поддоспешник: пластины лежат поверх отдельными твёрдыми деталями (plates)
    for s in 'LR':
        hip, kn, an, toe = B['j_upperleg01.' + s], B['j_lowerleg01.' + s], B['j_foot.' + s], B['j_toe1-1.' + s]
        sh, el, wr = B['j_upperarm01.' + s], B['j_lowerarm01.' + s], B['j_wrist.' + s]
        st = (P - hip) @ unit(kn - hip) / np.linalg.norm(kn - hip)
        ss = (P - kn) @ unit(an - kn) / np.linalg.norm(an - kn)
        sf = (P - an) @ unit(toe - an)
        sa = (P - sh) @ unit(el - sh) / np.linalg.norm(el - sh)
        sv = (P - el) @ unit(wr - el) / np.linalg.norm(wr - el)
        t += w('thigh' + s) * .006
        t += w('shin' + s) * .006
        t += w('foot' + s) * (.010 + .004 * saw(sf / .021))
        t += w('arm' + s) * .005
        t += w('fore' + s) * .005
        t += w('hand' + s) * .010
    A = d - .012
    A[I] = d[I] - t
    return {'d': A.astype(F32), 'lo': g.lo, 'n': g.n, 'h': np.array(h)}


def torso_frame(B):
    """Оси туловища всадника: начало в тазу, вверх по позвоночнику, вперёд, влево; высота основания шеи; ширина и глубина груди."""
    root, neck = B['j_root'], B['j_neck01']
    ru = unit(neck - root); rf = unit(FWD - ru * (FWD @ ru)); rl = np.cross(ru, rf)
    zn = float((neck - root) @ ru)
    q = B['V'][B['w_torso'] > .7] - root; zc = q @ ru
    q = q[(zc > zn * .48) & (zc < zn * .90)]
    hw, y0, y1 = float(np.abs(q @ rl).max()), float((q @ rf).min()), float((q @ rf).max())
    return dict(o=root, u=ru, f=rf, l=rl, zn=zn, hw=hw, y0=y0, y1=y1, ym=(y0 + y1) / 2, zw=zn * .36, zt=zn * .95)


def cuirass(B):
    """Кираса — две твёрдые пластины поверх тела: нагрудник с ребром посередине и наспинник чуть уже (по бокам нагрудник лежит внахлёст).
    Бочонком: у пояса уже, на груди полнее; сверху срез по ключицам, проймы вырезаны, по поясу отогнутый край."""
    T = torso_frame(B)
    o, u, f, l = (T[k].astype(F32) for k in 'oufl')
    zw, zt, hw, ym = T['zw'], T['zt'], T['hw'], T['ym']
    bF, bB = T['y1'] - ym + .018, ym - T['y0'] + .014
    sh = [B['j_upperarm01.' + s_].astype(F32) for s_ in 'LR']

    def fn(p):
        q = p - o
        zc, yy, xl = q @ u, q @ f - F32(ym), q @ l
        s_ = np.clip((zc - F32(zw)) / F32(zt - zw), 0, 1)
        prof = np.where(s_ < .55, F32(.86) + F32(.14) * (1 - (1 - s_ / F32(.55)) ** 2), 1 - F32(.06) * ((s_ - F32(.55)) / F32(.45)) ** 2)
        prof = prof + F32(.045) * np.exp(-((zc - F32(zw)) / F32(.009)) ** 2)                               # отогнутый край по поясу
        front = yy > 0
        a = (F32(hw + .016) - np.where(front, 0, F32(.006))) * prof
        b = np.where(front, F32(bF), F32(bB)) * prof
        keel = F32(.014) * np.clip(1 - np.abs(xl) / F32(.055), 0, 1) ** F32(1.3) * front                # ребро посередине груди
        ye = yy - keel
        k0 = np.sqrt((xl / a) ** 2 + (ye / b) ** 2); k1 = np.sqrt((xl / (a * a)) ** 2 + (ye / (b * b)) ** 2)
        d = k0 * (k0 - 1) / np.maximum(k1, 1e-6)
        top = F32(zt) - F32(.30) * np.abs(xl)
        d = np.maximum(d, np.maximum(F32(zw) - zc, zc - top))
        for c in sh:
            d = np.maximum(d, F32(.050) - np.linalg.norm(p - c, axis=1))                                    # проймы
        return d * F32(.85)
    c = T['o'] + T['u'] * (zw + zt) / 2

    def lame(i):                                                                                         # юбка: пять твёрдых полос внахлёст до самого седла, книзу шире
        z1, z0 = zw - .029 * i + .007, zw - .029 * (i + 1)

        def fn2(p):
            q = p - o
            zc, yy, xl = q @ u, q @ f - F32(ym), q @ l
            k = F32(.875 + .04 * i) + F32(.035) * np.clip((F32(z1) - zc) / F32(z1 - z0), 0, 1)
            a, b = F32(hw + .016) * k, np.where(yy > 0, F32(bF), F32(bB)) * k
            k0 = np.sqrt((xl / a) ** 2 + (yy / b) ** 2); k1 = np.sqrt((xl / (a * a)) ** 2 + (yy / (b * b)) ** 2)
            return np.maximum(k0 * (k0 - 1) / np.maximum(k1, 1e-6), np.maximum(F32(z0) - zc, zc - F32(z1))) * F32(.85)
        return Fn(fn2, c - .32, c + .22)
    return Fn(fn, c - .2, c + .2), [lame(i) for i in range(5)], T


def plates(B):
    """Латы — твёрдые детали поверх тела, каждая своей формой, стыки ступеньками: кираса (нагрудник и наспинник), латный ворот, наплечники в три пластины
    внахлёст, наручи с налокотником, рукавицы с раструбом, набедренники, наколенник с крылом, поножи, острый носок сабатона. Список (имя, тело, сглаживание)."""
    L = []
    add = lambda name, prim, k=0.: L.append((name, prim, k))
    cu, fauld, T = cuirass(B)
    add('cuirass', cu)
    for fl in fauld:
        add('fauld', fl)
    neck, ru = B['j_neck01'], T['u']
    add('gorget', RCone(neck + ru * .030, neck + ru * .006, .050, .055))                              # латный ворот: два кольца, не шире головы
    add('gorget', RCone(neck + ru * .008, neck - ru * .016, .060, .066))
    for s, out in (('L', LEFT), ('R', -LEFT)):
        sh, el, wr = B['j_upperarm01.' + s], B['j_lowerarm01.' + s], B['j_wrist.' + s]
        hip, kn, an, toe = B['j_upperleg01.' + s], B['j_lowerleg01.' + s], B['j_foot.' + s], B['j_toe1-1.' + s]
        ua, fa = unit(el - sh), unit(wr - el)
        add('pauldron0' + s, Ell(sh + UP * .014 + out * .004, (.022, .050, .054), UP, out))          # плоская верхняя пластина
        for i, R_ in enumerate((.057, .050, .043)):                                                   # три пластины внахлёст вниз по плечу
            add(f'pauldron{i + 1}' + s, Ell(sh + ua * (.014 + .027 * i), (.026, R_, R_), ua))
        add('arm' + s, RCone(sh + ua * .080, el - ua * .020, .041, .037))                            # наруч плеча
        add('couter' + s, Ell(el, (.044, .042, .042), ua + fa))                                       # налокотник с крылом
        add('couter' + s, Ell(el + out * .030, (.031, .008, .033), ua + fa, out))
        add('fore' + s, RCone(el + fa * .034, wr - fa * .070, .036, .029))                           # наруч предплечья
        add('cuff' + s, RCone(wr - fa * .078, wr - fa * .004, .042, .030))                           # раструб рукавицы
        add('fist' + s, Ell(wr + fa * .030, (.037, .030, .033), fa), .004)
        th, sn = unit(kn - hip), unit(an - kn)
        kf = unit(th - sn)
        tn = unit(UP - th * (UP @ th))
        add('tasset' + s, Ell(hip + th * .080 + tn * .050 + out * .012, (.078, .050, .014), th, out))   # набедренник: пластина от юбки на бедро
        add('cuisse' + s, RCone(hip + th * .105, kn - th * .050, .073, .051))                        # набедренная пластина
        add('poleyn' + s, RCone(kn - th * .052, kn - th * .026, .061, .061))                         # наколенник: полоса сверху, чашка, крыло, полоса снизу
        add('poleyn' + s, Ell(kn + kf * .012, (.050, .048, .051), kf, out))
        add('poleyn' + s, Ell(kn + out * .044 + kf * .004, (.036, .008, .038), kf, out))
        add('poleyn' + s, RCone(kn + sn * .026, kn + sn * .050, .061, .061))
        add('greave' + s, RCone(kn + sn * .046, kn + sn * .105, .051, .056))                         # поножи: по икре шире, к щиколотке сходятся
        add('greave' + s, RCone(kn + sn * .105, an - sn * .012, .056, .036))
        ft = unit(toe - an)
        add('toe' + s, RCone(toe - ft * .01, toe + ft * .055 - UP * .004, .021, .006), .006)         # острый носок сабатона
    return L, T


class Groove:
    """Борозда на теле: там, где mask(p) < 0, поверхность утоплена на depth."""

    def __init__(self, shape, mask, depth):
        self.s, self.m, self.dp = shape, mask, depth
        self.lo, self.hi = shape.lo, shape.hi

    def __call__(self, p):
        d = self.s(p)
        return np.maximum(d, np.minimum(-self.m(p), d + F32(self.dp)))


def helmet_prim(B):
    """Шлем: круглый купол с гребнем, забрало клином со смотровой прорезью, подбородник сходится к вороту, заклёпки-оси у висков."""
    hc = (B['j_head'] + B['j_headtop']) / 2 + FWD * .010 + UP * .004
    S = Shape()
    S.add(Ell(hc + UP * .010, (.078, .067, .077), UP, LEFT))
    S.add(Ell(hc + UP * .017, (.094, .0085, .090), UP, LEFT), .004)                               # гребень
    f, u, l = FWD.astype(F32), UP.astype(F32), LEFT.astype(F32)
    z0 = -.014

    def visor(p):                                                                                 # клин: ребро посередине и ребро по высоте глаз, грани плоские
        q = p - hc.astype(F32)
        x, y, z = np.abs(q @ l), q @ f, q @ u - F32(z0)
        d = (y + F32(1.25) * x + F32(.50) * np.abs(z) - F32(.114)) / F32(1.677)
        return np.maximum(np.maximum(d, F32(.012) - y), np.maximum(np.abs(z) - F32(.050), np.linalg.norm(q, axis=1) - F32(.112)))
    S.add(Fn(visor, hc - .13, hc + .13))
    S.add(RCone(hc - UP * .040, hc - UP * .074, .062, .054))                                      # подбородник: книзу уже
    for sg in (-1, 1):
        S.add(Ell(hc + LEFT * (sg * .066) + FWD * .012 - UP * .010, (.016, .007, .016), UP, LEFT), .001)

    def slit(p):
        q = p - hc.astype(F32)
        return np.maximum(np.maximum(np.abs(q @ u - F32(z0 + .020)) - F32(.0036), F32(.034) - q @ f), np.abs(q @ l) - F32(.050))
    return Groove(S, slit, .010), hc


def armor_grid():
    A = need('armor')
    g = Grid(lo=A['lo'], hi=A['lo'] + A['n'] * float(A['h']), h=float(A['h']))
    g.n = A['n']
    return g, A


# ---------- постамент формулой ----------
def ped_prim(R=.37, top=TOP):
    k = top / .19
    pr = np.array([(0, 0), (R, 0), (R, .050), (R - .012, .058), (R - .034, .064), (R - .046, .078), (R - .046, .090), (R - .030, .096),
                   (R - .020, .108), (R - .020, .122), (R - .030, .134), (R - .046, .140), (R - .046, .150), (R - .034, .154), (R - .034, .182), (R - .040, .19), (0, .19)]) * [1, k]
    A, B = pr, np.roll(pr, -1, 0)

    def fn(p):
        q = np.stack([np.hypot(p[:, 0], p[:, 1]), p[:, 2]], 1).astype(np.float64)
        d = np.full(len(q), 1e9); ins = np.zeros(len(q), bool)
        for a, b in zip(A, B):
            e = b - a; w = q - a
            t = np.clip((w @ e) / max(e @ e, 1e-12), 0, 1)
            d = np.minimum(d, np.linalg.norm(w - t[:, None] * e, axis=1))
            c = (a[1] > q[:, 1]) != (b[1] > q[:, 1])
            with np.errstate(divide='ignore', invalid='ignore'):
                x = a[0] + (q[:, 1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
            ins ^= c & (q[:, 0] < x)
        return np.where(ins, -d, d)
    return Fn(fn, (-R, -R, 0), (R, R, top))


# ---------- вся фигура: части-формулы в осях статуи ----------
def sword_prim(B):
    """Меч в поднятой правой руке: клинок вверх, немного вперёд и наружу — с просветом от шлема и плюмажа. Толще настоящего; его остриё — верх фигуры."""
    w, e = B['j_wrist.R'], B['j_lowerarm01.R']
    hand = w + unit(w - e) * .030
    a = unit(UP * .96 + FWD * .22 - LEFT * .14)
    b = unit(np.cross(a, FWD - LEFT * .6)); c = np.cross(a, b)
    g0 = hand + a * .042
    L = (HEIGHT - .004 - g0[2]) / a[2]
    S = Shape()

    def blade(p):
        q = p - g0.astype(F32)
        qa, qb, qc = q @ a.astype(F32), np.abs(q @ b.astype(F32)), np.abs(q @ c.astype(F32))
        wd = .037 * np.clip((L - qa) / .09, 0, 1) ** .7 + .001; th = .0145
        d = (qb * th + qc * wd - wd * th) / np.hypot(wd, th)
        d = np.maximum(d, qb - wd * .8)                                                          # кромка срезана: тоньше двух шагов сетки она выходит пилой
        return np.maximum(d, np.maximum(-qa, qa - L))
    tip = g0 + a * L
    S.add(Fn(blade, np.minimum(g0, tip) - .035, np.maximum(g0, tip) + .035))
    S.add(RCone(g0 - b * .066, g0 + b * .066, .0135, .0135), .006)
    S.add(RCone(hand - a * .052, g0, .0135, .0135))
    S.add(Ell(hand - a * .066, (.022, .022, .022)), .004)
    return S, dict(g0=g0, a=a, b=b, c=c, L=L)


def shield_prim(B):
    """Щит на левом предплечье: треугольный, выгнутый, закрывает бок всадника."""
    e, w = B['j_lowerarm01.L'], B['j_wrist.L']
    n = unit(LEFT + FWD * .22 + UP * .10)
    v = unit(UP - n * (UP @ n)); u = np.cross(v, n)
    c = (e + w) / 2 + n * .050 - v * .035 + u * .0
    W, top, bot = .118, .135, .205
    Rr = (W * W + bot * bot) / (2 * W)

    def fn(p):
        q = p - c.astype(F32)
        x, y, z = np.abs(q @ u.astype(F32)), q @ v.astype(F32), q @ n.astype(F32)
        d2 = np.where(y > 0, np.maximum(x - W, y - top), np.hypot(x + (Rr - W), y) - Rr)
        zz = z + 1.5 * x * x
        return np.maximum(d2, np.abs(zz) - .0085)
    lo = c - .25; hi = c + .25
    return Fn(fn, lo, hi), dict(c=c, u=u, v=v, n=n, W=W, top=top, bot=bot)


def stirrups(B):
    """Стремена: дужка вокруг носка сабатона с площадкой под подошвой и путлище вверх, под крыло седла."""
    S = Shape()
    for s, sg in (('L', 1), ('R', -1)):
        an, toe = B['j_foot.' + s], B['j_toe1-1.' + s]
        ft = unit(toe - an)
        dn = -unit(UP - ft * (UP @ ft)); sd = np.cross(ft, dn)
        c = toe + dn * .027 - ft * .004
        top = toe - dn * .060 - ft * .010
        S.add(RCone(c - sd * .038, c + sd * .038, .0095, .0095))
        for e in (-1, 1):
            S.add(RCone(c + sd * (e * .038), top + sd * (e * .014), .0085, .0085), .004)
        S.add(RCone(top, hs(HORSE.tw((-.02, sg * .168, .90))), .011, .011), .004)
    return S


def rock_prim():
    """Колотая скала под брюхом: гранёные глыбы столбом от постамента до корпуса."""
    rng = np.random.default_rng(12)
    S = Shape()
    belly = hs(HORSE.tw((.02, 0, .53)))
    base = hs((.30, 0, 0))
    lumps = []
    for t, r in ((0, .15), (.2, .135), (.42, .115), (.64, .10), (.84, .085), (1.02, .075)):
        c = base + (belly - base) * t + rng.normal(size=3) * .018 * [1, 1, .3]
        lumps.append((c, r))
    for c, r in ((hs((.16, .10, .0)), .085), (hs((.45, -.07, 0)), .09), (hs((.42, .10, .0)), .07), (hs((.30, -.02, .22)), .10)):
        lumps.append((c, r))
    for c, r in lumps:
        N = unit(rng.normal(size=(13, 3)) * [1, 1, .8])
        rr = r * rng.uniform(.62, 1.0, 13)

        def fn(p, c=c, N=N, rr=rr):
            q = p - c.astype(F32)
            return np.max(q @ N.T.astype(F32) - rr.astype(F32), 1)
        S.add(Fn(fn, c - r * 1.5, c + r * 1.5), .012)
    return S


def plume_prim(top):
    S = Shape()
    pts = [top - UP * .01, top + UP * .03 - FWD * .012, top + UP * .038 - FWD * .075, top - UP * .01 - FWD * .135, top - UP * .09 - FWD * .16, top - UP * .19 - FWD * .145]
    rr = [.02, .03, .04, .042, .035, .016]
    for i in range(len(pts) - 1):
        S.add(RCone(pts[i], pts[i + 1], rr[i], rr[i + 1]), .03)
    return S, (np.array(pts), np.array(rr))


FR = {}                            # опорные точки и оси частей — для резьбы


def groups():
    G = {}
    for name, sh in HORSE.groups().items():
        G[name] = Placed(sh, O3, RH3, SC)
    G['rock'] = rock_prim()
    B = need('rider')
    G['saddle'] = Shape().add(G['saddle'])
    for p, k, sg in stirrups(B).ops:
        G['saddle'].ops.append((p, k, sg))
    g, A = armor_grid()
    under = Vox(g, A['d'])
    S = Shape().add(under)
    PL, T = plates(B)
    for name, prim, k in PL:
        S.add(prim, k)
    G['armor'] = S
    FR.update(under=under, plates=PL, torso=T)
    G['helmet'], hc = helmet_prim(B)
    G['plume'], pl = plume_prim(hc + UP * .092 - FWD * .02)
    G['sword'], sw = sword_prim(B)
    G['shield'], sh = shield_prim(B)
    FR.update(hc=hc, plume=pl, sword=sw, shield=sh)
    G['ped'] = ped_prim()
    return G


ARM_R = ('pauldron1R', 'pauldron2R', 'pauldron3R', 'armR', 'couterR', 'foreR', 'cuffR', 'fistR')       # что идёт за правой рукой; верхняя пластина наплечника остаётся на плече


def halves(G):
    """Те же части, разделённые на тело и правую руку с мечом: в игре рука поднимается и рубит. Номера частей общие, чего нет — None.
    Поддоспешник режется трубкой вдоль руки: внутри неё он идёт за рукой, снаружи остаётся на теле."""
    B = need('rider')
    sh, el, wr = (B[f'j_{b}.R'].astype(F32) for b in ('upperarm01', 'lowerarm01', 'wrist'))
    under = FR['under']

    def tube_(p):
        d = np.full(len(p), 9., F32)
        for a, b in ((sh, el), (el, wr)):
            e = b - a; t = np.clip(((p - a) @ e) / (e @ e), 0, 1)
            d = np.minimum(d, np.linalg.norm(p - a - t[:, None] * e, axis=1))
        return d - F32(.056)
    out = {}
    for k in ('body', 'arm'):
        S = Shape().add(Fn(lambda p, sg=F32(1 if k == 'arm' else -1): np.maximum(under(p), sg * tube_(p)), under.lo, under.hi))
        for name, prim, r in FR['plates']:
            if (name in ARM_R) == (k == 'arm'):
                S.add(prim, r)
        out[k] = {n: S if n == 'armor' else p if (n == 'sword') == (k == 'arm') else None for n, p in G.items()}
    return out


def near(prim, lo, hi):
    """То же тело, но только из частей, которые достают до ящика lo…hi: так формулы считаются быстро."""
    if isinstance(prim, Placed):
        c = (np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) - prim.o) @ prim.R.T / prim.s
        inner = near(prim.shape, c.min(0), c.max(0))
        return None if inner is None else Placed(inner, prim.o, prim.R, prim.s)
    if isinstance(prim, Shape):
        S = Shape()
        for p, k, sg in prim.ops:
            pad = 2.4 * k + .025
            if (p.lo - pad <= hi).all() and (p.hi + pad >= lo).all():
                S.ops.append((p, k, sg))
        return S if any(o[2] > 0 for o in S.ops) else None
    return prim if (prim.lo - .03 <= hi).all() and (prim.hi + .03 >= lo).all() else None


def union(G, P, block=.07):
    """Расстояние до всей фигуры и номер ближайшей части для точек P. Точки разбираются по ящикам, в каждом считаются только ближние тела."""
    P = np.asarray(P, F32)
    d = np.full(len(P), 4., F32); pid = np.zeros(len(P), np.int8)
    key = np.floor(P / block).astype(np.int64)
    kk = (key[:, 0] + 64) * 65536 + (key[:, 1] + 64) * 256 + key[:, 2] + 64
    o = np.argsort(kk, kind='stable'); ks = kk[o]
    cut = np.concatenate([[0], np.nonzero(np.diff(ks))[0] + 1, [len(ks)]])
    cache = union.cache
    for a, b in zip(cut[:-1], cut[1:]):
        idx = o[a:b]
        if ks[a] not in cache:
            lo = key[idx[0]] * block
            cache[ks[a]] = [(i, q) for i, q in ((i, near(prim, lo - .004, lo + block + .004)) for i, prim in enumerate(G.values()) if prim is not None) if q is not None]
        for i, q in cache[ks[a]]:
            v = q(P[idx])
            m = v < d[idx]
            d[idx[m]] = v[m]; pid[idx[m]] = i
    return d, pid


union.cache = {}


def grad(G, P, e=.0009):
    P = np.asarray(P, F32)
    N = np.stack([union(G, P + np.eye(3, dtype=F32)[i] * F32(e))[0] - union(G, P - np.eye(3, dtype=F32)[i] * F32(e))[0] for i in range(3)], 1)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)


def solid_draft():
    """Грубое поле всей фигуры — для примерки."""
    G = groups()
    h = .006
    lo, hi = np.array([-.52, -.52, 0.]), np.array([.52, .52, 1.76])
    fl = {k: field(v, lo, hi, h) for k, v in G.items()}
    return fl, lo, h


COL = {'horse': (.62, .64, .68), 'hoof': (.35, .36, .4), 'mane': (.6, .52, .4), 'tail': (.6, .52, .4), 'armor': (.5, .56, .66), 'helmet': (.45, .5, .6), 'ped': (.4, .42, .46),
       'cloth': (.55, .45, .5), 'drape': (.55, .45, .5), 'strap': (.6, .5, .3), 'saddle': (.5, .4, .3), 'rock': (.45, .45, .45), 'shield': (.55, .5, .4), 'sword': (.7, .7, .72), 'plume': (.6, .45, .4), 'chanfron': (.5, .55, .62)}


def show_draft(name='fig'):
    fl, lo, h = solid_draft()
    al = np.min(list(fl.values()), 0)
    I = np.nonzero(al[:, :, int(TOP / h) + 2:] < 0); XY = np.stack([I[0] * h + lo[0], I[1] * h + lo[1]], 1)
    r = np.hypot(XY[:, 0], XY[:, 1])
    zt = (np.nonzero((al < 0).any((0, 1)))[0].max()) * h + lo[2]
    k = r.argmax()
    cc = XY.mean(0)
    for i in range(3000):                                          # наименьший круг: шаг к самой дальней точке, всё короче
        rr = np.linalg.norm(XY - cc, axis=1); cc += (XY[rr.argmax()] - cc) / (i + 2)
    log('радиус фигуры', round(float(r.max()), 3), 'в точке', np.round(XY[k], 3), 'высота', round(float(zt), 3), '| наименьший круг: центр', np.round(cc, 3), 'радиус', round(float(rr.max()), 3), '→ ORG', np.round(np.array(ORG) - cc, 3))
    cols = [COL.get(k, (.6, .6, .6)) for k in fl]
    F_ = list(fl.values())
    (WORK / 't').mkdir(parents=True, exist_ok=True)
    look(F_, lo, h, WORK / f't/{name}-a.png', views=((0, 8), (180, 8), (180 - YAW - 90, 8)), size=(430, 720), center=(0, 0, .88), span=1.80, colors=cols)
    look(F_, lo, h, WORK / f't/{name}-b.png', views=((180 - YAW + 90, 8), (150, 35), (30, 30)), size=(430, 720), center=(0, 0, .88), span=1.80, colors=cols)
    if '--rider' in sys.argv:                                       # всадник крупно: спереди, со спины, с двух боков
        G = groups()
        lo2, hi2, h2 = np.array([-.36, -.36, .84]), np.array([.42, .50, 1.70]), .003
        ks = [k for k in ('armor', 'helmet', 'plume', 'sword', 'shield', 'saddle', 'horse', 'cloth', 'mane') if k in G]
        look([field(G[k], lo2, hi2, h2) for k in ks], lo2, h2, WORK / f't/{name}-r.png', views=((YAW, 8), (YAW + 180, 14), (YAW + 115, 12), (YAW - 80, 10)),
             size=(520, 640), center=(.06, .06, 1.27), span=.92, colors=[COL.get(k, (.6, .6, .6)) for k in ks])


# ---------- сплошной камень и лёгкая модель ----------
def chips():
    return [(np.array([.372 * np.cos(np.radians(a)), .372 * np.sin(np.radians(a)), TOP - z]), r) for a, r, z in ((140, .034, .012), (290, .026, .012), (30, .020, .062))]


def solid():
    """Сплошной камень: все части вместе, пустоты и узкие щели залиты. Поле расстояний и номер ближайшей части."""
    g = Grid()
    G = groups()
    lo = g.lo + g.h / 2; hi = lo + (g.n - 1) * g.h
    F = {}
    for part, Gp in halves(G).items():                              # тело и рука порознь; вся фигура — их объединение
        d = None
        for name, prim in Gp.items():
            if prim is not None:
                f = field(prim, lo, hi, g.h)[:g.n[0], :g.n[1], :g.n[2]]
                d = f if d is None else np.minimum(d, f)
        F[part] = d
        log('  поле', part)
    F['d'] = np.minimum(F['body'], F['arm'])
    out = {}
    for part, d in F.items():
        occ = g.filled(d < 0, close=.006)
        for k, (c, r) in enumerate(chips() if part != 'arm' else ()):
            occ = g.chip(occ, c, r, seed=50 + k)
        e = g.sdf(occ)
        far = np.abs(e - d) > .004
        out[part] = np.where(far, e, d).astype(F32)
    I = np.nonzero(occ[:, :, int((TOP + .01 - g.lo[2]) / g.h):])
    r = np.hypot((I[0] + .5) * g.h + g.lo[0], (I[1] + .5) * g.h + g.lo[1])
    zt = (np.nonzero(occ.any((0, 1)))[0].max() + 1) * g.h + g.lo[2]
    log('сплошной камень: радиус', round(float(r.max()), 4), 'высота', round(float(zt), 4))
    return out


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Треугольники — силуэту: голове и шее коня, ногам, шлему, мечу."""
    B = need('rider')
    G = groups()
    V, T, nb, hid = split_mesh(need('solid'))
    J = HORSE.J
    pts = [(hs(HORSE.hd(.2, 0, -.03)), .17, .8)] + [(hs((J[a + s] + J[b + s]) / 2), .11, .55) for s in 'RL' for a, b in (('knee', 'fcor'), ('hock', 'hcor'), ('elbow', 'knee'))]
    pts += [((B['j_head'] + B['j_headtop']) / 2, .10, .7), (B['j_wrist.R'], .07, .5), (B['j_wrist.L'], .07, .3)]
    keep = np.full(len(V), .08)
    for c, r, w in pts:
        keep = np.maximum(keep, w * np.exp(-(np.linalg.norm(V - c, axis=1) / r) ** 2))
    _, pid = union(G, V)
    names = list(G)
    for n_, w in (('sword', .75), ('hoof', .5), ('shield', .3), ('plume', .3), ('mane', .25)):
        keep = np.maximum(keep, w * (pid == names.index(n_)))
    # вблизи: наколенники и край набедренника без граней, зубцы попоны и воротника ровные; за это платят скала и постамент
    P_ = plates(B)[0]
    plate = np.full(len(V), 9., F32)
    for n_, prim, k_ in P_:
        if n_[:-1] in ('poleyn', 'tasset', 'couter'):
            near_ = np.linalg.norm(V - (np.asarray(prim.lo) + prim.hi) / 2, axis=1) < .16
            plate[near_] = np.minimum(plate[near_], prim(V[near_].astype(F32)))
    keep = np.maximum(keep, .60 * (np.abs(plate) < .006))
    on = np.nonzero(pid == names.index('cloth'))[0]
    c = HORSE.can(((V[on] - O3) @ RH3.T / SC).astype(F32)).astype(np.float64)
    sc, th, rho = (x.astype(np.float64) for x in HORSE.collar_co(c.astype(F32)))
    e_ = np.minimum(np.abs((c[:, 2] - HORSE.hem(c.astype(F32))) * .62), np.where(sc < .05, np.abs((.225 + .075 * (1 - 2 * np.abs(th * 11 / (2 * np.pi) - np.floor(th * 11 / (2 * np.pi)) - .5)) - rho) * .66), 9))
    keep[on] = np.maximum(keep[on], .45 * (e_ < .012))
    keep = np.where((pid == names.index('rock')) | (V[:, 2] < TOP - .004), keep * .35, keep)
    dense = 1 + 1.2 * np.exp(-(np.linalg.norm(V - pts[0][0], axis=1) / .17) ** 2) + .8 * np.exp(-(np.linalg.norm(V - pts[-3][0], axis=1) / .12) ** 2) - .4 * (V[:, 2] < TOP - .004) - .3 * (pid == names.index('rock'))
    v, t, uv = decimate_uv(V, T, TRIS, np.clip(keep, 0, .9) * (1 - hid), dense * (1 - .65 * hid), keep_factor=.35, overlap=True)
    return {'V': v, 'T': t, 'UV': uv, 'mov': split_who(V, nb, v, t)}


def gbuf():
    """Для каждой точки карты — место на точной поверхности (по формулам), её нормаль и часть. Точка лёгкой модели сдвигается к формуле
    не дальше чем на REACH; не дошла (залитая щель, выщербина) — промах: нормаль сплошного камня, простой камень."""
    L, F = need('low'), need('solid')
    G = groups()
    tri, bar = raster(L['UV'], NMAP)
    mask = tri >= 0
    P0 = np.einsum('nk,nkj->nj', bar[mask], L['V'][L['T'][tri[mask]]])
    on = L['mov'][tri[mask]]                                        # точки руки ищутся на руке, точки тела — на теле
    out = [places(Gp, F[k], P0[on == (k == 'arm')], k) for k, Gp in halves(G).items()]
    res = {}
    for q in out[0]:
        res[q] = np.zeros((len(P0),) + out[0][q].shape[1:], out[0][q].dtype)
        res[q][~on], res[q][on] = out[0][q], out[1][q]
    return {'mask': mask, **res}


def places(G, S, P0, what):
    """Места точек P0 на точной поверхности частей G; S — поле сплошного камня из этих частей."""
    g = Grid(); union.cache = {}
    Ng = g.grad(S, P0, .004)
    P = P0.astype(F32).copy()
    REACH = .007
    for _ in range(4):
        d, _ = union(G, P)
        n = grad(G, P, .0012)
        P = P - n * d[:, None]
        mv = P - P0; ln = np.linalg.norm(mv, axis=1)
        far = ln > REACH
        P[far] = (P0[far] + mv[far] * (REACH / ln[far])[:, None]).astype(F32)
    d, pid = union(G, P)
    N = grad(G, P, .0009)
    hit = (np.abs(d) < .0012) & ((N * Ng).sum(1) > .1)
    N = np.where(hit[:, None], N, Ng)
    P = np.where(hit[:, None], P, P0)
    names = list(G)
    log('запекание по частям:', what, '— точек карты, промахов, доля')
    union.cache = {}
    for i in list(np.unique(pid)) + [None]:
        m = pid == i if i is not None else np.ones(len(pid), bool)
        log(f'  {names[i] if i is not None else "всего":8s} {int(m.sum()):8d} {int((~hit[m]).sum()):7d} {float((~hit[m]).mean()):.4f}')
    return {'P': P.astype(F32), 'N': N.astype(F32), 'pid': pid, 'hit': hit}


def strands(P, chains, width=.011, twist=.6):
    """Борозды вдоль прядей: для каждой точки — ближайшая ось пряди и угол вокруг неё. Возвращает высоту −1…1 (гребень пряди — 1)."""
    A, Bv, Rm, cid, ts = [], [], [], [], []
    for i, (pts, rad) in enumerate(chains):
        n = len(pts) - 1
        A.append(pts[:-1]); Bv.append(pts[1:]); Rm.append(np.full(n, float(np.mean(rad)))); cid.append(np.full(n, i)); ts.append(np.arange(n) / max(n, 1))
    A, Bv, Rm, cid, ts = np.concatenate(A), np.concatenate(Bv), np.concatenate(Rm), np.concatenate(cid), np.concatenate(ts)
    out = np.zeros(len(P))
    for o in range(0, len(P), 40000):
        q = P[o:o + 40000]
        ba = Bv - A
        t = np.clip(np.einsum('nsj,sj->ns', q[:, None] - A[None], ba) / (ba * ba).sum(1), 0, 1)
        v = q[:, None] - (A[None] + t[..., None] * ba[None])
        dist = np.linalg.norm(v, axis=2) - Rm[None]
        k = dist.argmin(1); I = np.arange(len(q))
        ax = unit(ba[k]); vv = v[I, k]
        ref = np.cross(ax, [.31, .52, .8]); ref /= np.maximum(np.linalg.norm(ref, axis=1, keepdims=True), 1e-9)
        r2 = np.cross(ax, ref)
        phi = np.arctan2((vv * r2).sum(1), (vv * ref).sum(1))
        n_ = np.maximum(np.round(2 * np.pi * Rm[k] / width), 4)
        out[o:o + 40000] = np.cos(n_ * phi + twist * 6 * (ts[k] + t[I, k] / 12) + cid[k] * 1.7)
    return out


def helmet_holes(x, y, z):
    """Дыхательные отверстия на нижних гранях забрала: место в осях шлема (влево, вперёд, вверх от его середины) → 0…1."""
    k = .0125
    dots = bump(np.hypot((x / k - np.round(x / k)) * k, ((z + .036) / k - np.round((z + .036) / k)) * k), .0040)
    return dots * (y > .03) * (z < -.024) * (z > -.050) * (np.abs(x) > .006) * (np.abs(x) < .046)


def armor_parts(P):
    """Для точек лат: какая деталь здесь снаружи (0 — поддоспешник, i + 1 — пластина i из FR['plates']) и расстояние до следующей по близости детали:
    у края соседней пластины оно мало — там стык."""
    Pf = P.astype(F32)
    D = np.stack([FR['under'](Pf)] + [prim(Pf) for _, prim, _ in FR['plates']], 1)
    o = np.argsort(D, 1)[:, :2]
    return o[:, 0], D[np.arange(len(P)), o[:, 1]]


def relief(P, pid, names):
    """Резьба по частям: высота, доля бронзы и спокойствие камня по точкам карты."""
    n = len(P)
    h, br, soft, dark = np.zeros(n), np.zeros(n), np.full(n, .5), np.zeros(n)
    is_ = lambda *a: np.isin(pid, [names.index(x) for x in a if x in names])
    H = HORSE
    B_ = need('rider')
    to_h = lambda p: ((p - O3) @ RH3.T / SC).astype(F32)             # точки статуи → в оси коня (поза)
    soft[is_('ped', 'rock')] = 0
    soft[is_('horse', 'hoof')] = .88
    soft[is_('armor', 'helmet', 'shield', 'sword', 'chanfron')] = .85
    soft[is_('cloth', 'drape', 'saddle', 'strap')] = .8
    # попона: по зубчатому краю широкая кайма (два золотых валика, между ними на тёмном поле круг в каждом зубце), воротник с каймой, на крупе подкова в ободе,
    # между ними косая стёжка с гвоздиками. Круп — первое, что видно с места игрока
    m = is_('cloth')
    c = H.can(to_h(P[m])).astype(np.float64)
    sc, th, rho = (x.astype(np.float64) for x in H.collar_co(c.astype(F32)))
    Rr = .225 + .075 * (1 - 2 * np.abs(th * 11 / (2 * np.pi) - np.floor(th * 11 / (2 * np.pi)) - .5))
    col = (rho < Rr + .004) & (sc < .034)
    e = np.where(col, (Rr - rho) * .66, (c[:, 2] - H.hem(c.astype(F32))) * .62)        # расстояние от края ткани
    new = ~col & (c[:, 0] < .15)                                     # спереди, под воротником и у нагрудного ремня, — прежняя узкая кайма
    band = bump(e - .026, .024) * ~new
    rail = np.maximum(bump(e - .007, .0080), bump(e - .078, .0080)) * new
    ground = (smooth(e, .010, .014) * (1 - smooth(e, .071, .075))) * new
    ring = roundels(c[:, 0] + .28, e - .042, H.TEETH, .0205) * ground
    hh = .0016 * band + .0010 * np.maximum(bump(e - .004, .0035), bump(e - .049, .0035)) * ~new + .0032 * rail + .0030 * ring - .0016 * ground
    bb = np.maximum(np.maximum(1.0 * smooth(band, .15, .4), smooth(rail, .25, .6)), smooth(ring, .25, .55))
    dk = ground.copy(); bb = np.maximum(bb, .62 * ground)            # в поле каймы старая бронза: издали кайма — одна тёплая полоса
    ang_ = np.arctan2(np.abs(c[:, 1]), c[:, 2] - .78)
    ja, jb = jag(P[m], .007); su, sv = c[:, 0] + .345 + ja, -(ang_ - np.radians(52)) * .175 + jb
    hx, hy = .692 * sv - .851 * su, .388 * su + .860 * sv           # оси знака — как бок крупа ложится на экран с места игрока: там подкова стоит прямо и не перекошена
    Rs, Ro, rs = .128, .150, np.hypot(hx, hy)
    net = ~col & (e > .088) & (rs > Ro + .012)                       # стёжка: в осях стоящего коня клетка .13
    la, lb = c[:, 0] / .13, ang_ * .24 / .13
    for t in ((la + lb), (la - lb)):
        hh -= .0020 * bump((t - np.round(t)) * .13 * .7071, .0060) * net
    ka, kb = np.round(la + lb), np.round(la - lb)
    stud = bump(np.hypot(la - (ka + kb) / 2, lb - (ka - kb) / 2) * .13, .0125) * net
    hh = np.where(stud > 0, np.maximum(hh, .0030 * stud), hh); bb = np.maximum(bb, smooth(stud, .2, .5))
    disc = smooth(Ro - rs, 0, .004) * ~col * (c[:, 0] < -.20); hoop = bump(rs - Ro - .004, .0075) * ~col * (c[:, 0] < -.20) * (e > .080)      # обод каменный: золотой издали сливался с подковой в «С»
    disc = disc * smooth(e, .080, .086); hh += .0026 * hoop - .0014 * disc; dk = np.maximum(dk, disc)
    shoe = np.where(~col & (c[:, 0] < -.20) & (e > .080), horseshoe_sign(hx, hy, Rs), 9.)
    hh += .0046 * emboss(shoe, .0070); bb = np.maximum(bb, smooth(-shoe, 0, .0014))
    flats = []
    for sg in (-1, 1):                                              # полотно под подковой гладкое; бока крупа — порознь
        w_, u_, v_ = np.zeros((3, n)); w_[m], u_[m], v_[m] = np.where(~col & (c[:, 1] * sg > 0) & (c[:, 0] < -.20), .9 * smooth(Ro + .010 - rs, 0, .010), 0), su, sv; flats.append((w_, u_, v_))
    s_ = np.zeros(n); s_[m] = hh; flats[0] = (*flats[0], s_)
    h[m], br[m], dark[m] = hh, bb, dk * (1 - smooth(bb, .2, .6)) - bb
    m = is_('drape')
    q = to_h(P[m]).astype(np.float64)
    X, Xy, w, k, u = (np.asarray(x, np.float64) for x in H.drape_co(q.astype(F32)))
    e = (q[:, 2] - (H.DRAPE['bot'] + .03 * (1 - 2 * np.abs(u * 2.5 + .5 - np.floor(u * 2.5 + .5) - .5)))) * .7
    band = bump(e - .026, .024)
    h[m] = .0016 * band + .0010 * np.maximum(bump(e - .004, .0035), bump(e - .049, .0035))
    br[m] = 1.0 * smooth(band, .15, .4)
    # ремни: бронзовые бляхи, пряжка
    m = is_('strap')
    q = to_h(P[m]); c = H.can(q)
    v, a = (x.astype(np.float64) for x in H.strap_co(c))
    pa, py, pt, pe = (x.astype(np.float64) for x in H.plaque_co(q))
    on = (pe < .003) & (pa > -.03)                                   # бляха спереди: плоская, с ободком, умбоном и двумя заклёпками
    chest = c[:, 0] > -.1
    stud = bump(np.hypot(((a / (2 * np.pi / 22)) % 1 - .5) * .045, v), .013) * chest * ~on
    back = bump(np.hypot((c[:, 0] / .05 % 1 - .5) * .05, c[:, 1]), .012) * ~chest
    h[m] = .0014 * (stud + back) + .0010 * np.maximum(bump(v - .019, .004), bump(v + .019, .004)) * chest + (.0016 * bump(pe + .010, .005) + .0022 * bump(np.hypot(py, pt), .018) + .0014 * bump(np.hypot(np.abs(py) - .055, pt), .008)) * on
    br[m] = np.maximum(np.maximum(.6 * chest, .9 * np.maximum(stud, back)), 1.0 * on)
    cr = ~chest & ~on; edge = bump(np.abs(c[:, 1]) - .0165, .0062) * cr      # подхвостный ремень: тёмная кожа, края и бляхи золотые
    h[m] += .0024 * edge + .0012 * back * cr; br[m] = np.maximum(br[m], np.maximum(smooth(edge, .3, .6), smooth(back, .2, .5) * cr)); dark[m] = cr * (1 - 2 * br[m])
    # налобник: ребро, розетка в бронзе; уздечка по морде
    m = is_('chanfron', 'horse')
    q = (to_h(P[m]).astype(np.float64) - H.J['poll']) / hz.HS
    cu, cy, cw = q @ H.u, q[:, 1], q @ H.w
    ch = pid[m] == names.index('chanfron')
    ros = np.sqrt((cu - .075) ** 2 + cy ** 2)
    head = (cu > -.05) & (cu < .42) & (np.abs(cy) < .12) & (cw > -.16) & (cw < .12)
    nose = bump(cu - .285, .013) * (cw < .05)
    cheek = bump(cw + .050 - .25 * (cu - .14), .011) * (cu > .03) * (cu < .285) * (np.abs(cy) > .02)
    bridle = np.maximum(nose, cheek) * head * ~ch
    ring = bump(np.hypot(cu - .285, cw + .014), .014) * (np.abs(cy) > .03) * head * ~ch
    h[m] = np.where(ch, .0012 * bump(ros - .034, .006) * (cw > .03) + .0010 * bump(np.abs(cy) - .058, .005) * (cu > .17), .0016 * bridle + .0012 * ring)
    br[m] = np.where(ch, np.where((ros < .040) & (cw > .03), 1.0, .8), np.maximum(.8 * (bridle > .4), 1.0 * (ring > .4)))      # налобник в бронзе весь: сверху это главный знак коня
    # грива, хвост, султан: борозды вдоль прядей
    for name, chains, wd in (('mane', [(hs(p), r * SC) for p, r in H.mane_locks()], .012), ('tail', [(hs(p), r * SC) for p, r in H.tail_locks()], .012), ('plume', [FR['plume']], .010)):
        m = is_(name)
        if m.any():
            g_ = strands(P[m], chains, wd)
            h[m] = .0013 * g_ - .0006 * (g_ < -.6)
    # щит: кайма с заклёпками, солнце вокруг умбона
    m = is_('shield'); D = FR['shield']
    q = P[m] - D['c']
    s_, t_, nn = q @ D['u'], q @ D['v'], q @ D['n']
    Rr = (D['W'] ** 2 + D['bot'] ** 2) / (2 * D['W'])
    e = np.where(t_ > 0, np.minimum(D['W'] - np.abs(s_), D['top'] - t_), Rr - np.hypot(np.abs(s_) + (Rr - D['W']), t_))
    frontf = nn + 1.5 * s_ ** 2 > .002
    rimm = (e < .017) & frontf
    per = np.where(np.abs(s_) > D['W'] - .017, t_, s_)
    rv = bump(np.hypot((per / .034 - np.round(per / .034)) * .034, e - .0085), .0042)
    bo = np.array([0, -.022]); Rs = .086
    sun = sun_sign(s_ - bo[0], t_ - bo[1], Rs) * frontf * (e > .018)
    rb = np.hypot(s_ - bo[0], t_ - bo[1])
    bossm = (rb < Rs * .35) & frontf
    h[m] = np.where(bossm, .0040 * bump(rb, Rs * .35), .0032 * sun) + .0016 * rv * rimm + .0008 * bump(e - .017, .003) * frontf
    br[m] = np.maximum(np.maximum(1.0 * bossm, smooth(sun, .3, .55)), .9 * rimm)
    # меч: дол по клинку, гарда и навершие в бронзе
    m = is_('sword'); D = FR['sword']
    q = P[m] - D['g0']
    a, x = q @ D['a'], q @ D['b']
    h[m] = -.0022 * bump(x, .009) * smooth(a, .02, .04) * (1 - smooth(a, D['L'] * .62, D['L'] * .72))
    br[m] = 1.0 * (a < .012)
    # шлем: гребень в бронзе, дыхательные отверстия на забрале, заклёпки
    m = is_('helmet')
    q = P[m] - FR['hc']
    x, y, z = q @ LEFT, q @ FWD, q @ UP
    comb = (np.abs(x) < .0135) & (z > 0) & ((z > .048) | (y < 0))
    holes = helmet_holes(x, y, z)
    riv = bump(np.hypot(np.abs(x) - .066, np.hypot(y - .012, z + .010)), .014)
    h[m] = -.0022 * holes + .0010 * bump(np.abs(x) - .011, .003) * (z > .048) + .0010 * bump(z + .042, .004) * (y < .03)
    br[m] = np.maximum(1.0 * comb, 1.0 * (riv > .5))
    # латы: солнце на нагруднике, шов, ремни и пряжки на наспиннике, валики по краям кирасы, бронзовые кромки наплечников
    m = is_('armor'); T = FR['torso']
    idx, d2 = armor_parts(P[m])
    nm = np.array(['under'] + [n_ for n_, _, _ in FR['plates']])[idx]
    q = P[m] - T['o']
    zc, yy, xl = q @ T['u'], q @ T['f'] - T['ym'], q @ T['l']
    cu = nm == 'cuirass'; front = cu & (yy > 0); bk = cu & (yy <= 0)
    zs_, Rs = T['zn'] * .66, .054; dk = np.zeros(len(q))
    sun = sun_sign(xl, zc - zs_, Rs, width=.28) * front
    boss = bump(np.hypot(xl, zc - zs_), Rs * .35) * front
    hh = .0030 * sun + .0030 * boss
    bb = np.maximum(smooth(sun, .15, .4), 1.0 * (boss > .2))
    top = T['zt'] - .30 * np.abs(xl)
    hh += .0012 * cu * (bump(zc - T['zw'] - .016, .004) + bump(top - zc - .008, .004))
    trim = bk * np.maximum(bump(zc - T['zw'] - .010, .0085), bump(top - zc - .008, .0075))      # наспинник окован по краям, нижние кромки полос юбки — тоже
    lame = np.zeros(len(q)); k_ = (T['zw'] - zc) / .029
    f = nm == 'fauld'; lame[f] = bump((np.ceil(k_[f]) - k_[f]) * .029 - .0045, .0052) * (k_[f] > .2)
    trim = np.maximum(trim, lame); hh += .0020 * trim
    for s_ in 'LR':
        hh += .0012 * cu * bump(np.linalg.norm(P[m] - B_['j_upperarm01.' + s_], axis=1) - .058, .004)
    hh -= .0020 * bk * bump(xl, .0045)                              # шов посередине спины
    for zb in (T['zn'] * .50, T['zn'] * .76):                       # два ремня через спину, на каждом пряжка
        hh += .0024 * bk * bump(zc - zb, .013); dk = np.maximum(dk, bk * (np.abs(zc - zb) < .0125))
        bq = np.maximum(np.abs(xl - .036), np.abs(zc - zb))
        hh += .0018 * bk * bump(bq - .012, .004)
        bb = np.maximum(bb, 1.0 * bk * (bq < .019) * ((bq > .010) | (np.abs(zc - zb) < .0035)))
        for sx in (-.062, -.036, -.010, .066):
            r_ = bump(np.hypot(xl - sx, zc - zb), .0062) * bk; hh += .0016 * r_; bb = np.maximum(bb, smooth(r_, .2, .5))
    bb = np.maximum(bb, smooth(trim, .25, .6))
    for i, (n_, prim, _) in enumerate(FR['plates']):                 # кромки пластин наплечников
        if n_.startswith('pauldron'):
            mm = idx == i + 1
            qq = (P[m][mm] - prim.c) @ prim.M.T
            rho = np.hypot(qq[:, 1] / prim.r[1], qq[:, 2] / prim.r[2])
            bb[mm] = np.maximum(bb[mm], .95 * smooth(rho, .70, .80))
            hh[mm] += .0010 * bump(rho - .80, .05)
    h[m], br[m], dark[m] = hh, bb, dk * (1 - smooth(bb, .2, .6)) - bb * bk
    # стремена — бронза
    m = is_('saddle')
    dst = np.minimum(np.linalg.norm(P[m] - B_['j_toe1-1.L'], axis=1), np.linalg.norm(P[m] - B_['j_toe1-1.R'], axis=1))
    br[m] = .9 * (dst < .10)
    # задняя лука: по краю оковка, посередине ромб
    q = H.can(to_h(P[m])).astype(np.float64) - [-.215, 0, 1.040]; ax = unit(np.array([1, 0, -.28])); up = np.array([.28, 0, 1]) / np.hypot(1, .28)
    a, t, w = q @ ax, q @ up, q[:, 1]; rho = np.hypot(w / .140, t / .100); on = (a < .012) & (a > -.06) & (t > -.075)
    rim = bump(rho - .93, .085) * on; sun = emboss(np.abs(w) * .55 + np.abs(t - .012) * .83 - .030, .009) * on
    h[m] += .0026 * rim + .0030 * sun; br[m] = np.maximum(br[m], np.maximum(smooth(rim, .25, .6), smooth(sun, .1, .4))); dark[m] = -br[m] * on
    return h, br, soft, dark, flats


def shade_of(P, pid, names):
    """Большие тени между частями, чтобы с места игрока фигура читалась крупными плоскостями: под всадником (седло, бёдра, бока коня),
    на самом всаднике у коня, на шее над воротом попоны и на ногах под её краем. Доля затенения 0…1 по точкам карты."""
    G = groups()
    is_ = lambda *a: np.isin(pid, [names.index(x) for x in a if x in names])
    s = np.zeros(len(P))
    Pf = P.astype(F32)

    def ev(names_, m):
        I = np.nonzero(m)[0]; out = np.full(len(I), 9., F32)
        for o in range(0, len(I), 150000):
            q = Pf[I[o:o + 150000]]
            out[o:o + 150000] = np.minimum.reduce([G[k](q) for k in names_])
        return out
    m = is_('horse', 'cloth', 'drape', 'saddle', 'strap', 'mane', 'chanfron')
    s[m] = .55 * (1 - smooth(ev(['armor'], m), .004, .075))
    m = is_('armor', 'shield')
    s[m] = .42 * (1 - smooth(ev(['horse', 'cloth', 'saddle'], m), .004, .05))
    m = is_('horse')
    c = HORSE.can(((P[m] - O3) @ RH3.T / SC).astype(F32))
    sc, th, rho = (x.astype(np.float64) for x in HORSE.collar_co(c))
    e = HORSE.hem(c).astype(np.float64) - c[:, 2]
    s3 = .45 * (1 - smooth(sc, .03, .14)) * (sc > 0) * (rho < .45)
    s4 = .45 * (1 - smooth(e, 0, .09)) * (e > -.01) * (sc < .02) * (c[:, 0] > -.52)
    s[m] = np.maximum(s[m], np.maximum(s3, s4))
    # латы: тень в стыках пластин и на поддоспешнике между ними, шов на спине; шлем: прорезь и дыхательные отверстия
    m = is_('armor'); T = FR['torso']
    idx, d2 = armor_parts(P[m])
    q = P[m] - T['o']
    seam = (idx > 0) & (q @ T['f'] - T['ym'] <= 0) & (np.array(['under'] + [n_ for n_, _, _ in FR['plates']])[idx] == 'cuirass')
    s[m] = np.maximum(s[m], np.clip(.58 * (1 - smooth(d2, .001, .017)) + .30 * (idx == 0) + .35 * seam * bump(q @ T['l'], .005), 0, .66))
    m = is_('helmet')
    q = P[m] - FR['hc']
    x, y, z = q @ LEFT, q @ FWD, q @ UP
    slit = (np.abs(z - .006) < .0045) & (y > .034) & (np.abs(x) < .05)
    s[m] = np.maximum(s[m], np.maximum(.6 * helmet_holes(x, y, z), .6 * slit))
    return s


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G_, S = need('gbuf'), need('solid')['d']
    names = list(groups())
    pid = G_['pid']
    is_ = lambda *a: np.isin(pid, [names.index(x) for x in a if x in names])
    h, br, calm, dark, flats = relief(G_['P'].astype(np.float64), pid, names)
    no = np.zeros(len(pid), bool)
    Mp = bake_maps(iron(G_, flats), S, h, br, calm, ped=is_('ped', 'rock'), skin=no, bright=no, hair=is_('mane', 'tail', 'plume'),
                   worn=[is_('horse'), is_('armor', 'helmet'), is_('shield'), is_('cloth', 'drape', 'saddle')], seed=9, signs=flats[0][3])
    mask, hit = G_['mask'], G_['hit']; d = Mp['d'].astype(np.float32)
    sh = shade_of(G_['P'].astype(np.float64), pid, names)

    def put(ch, fn):
        a = np.zeros(mask.shape, np.float32); a[mask] = fn(d[..., ch][mask])
        d[..., ch] = spread(a, mask)
    put(0, lambda r: r * (1 - sh))                                  # большие тени между частями — прямо в карту тени
    calmer = ~is_('ped', 'rock')
    put(2, lambda e: np.where(calmer & (e > 127.5), 127.5 + (e - 127.5) * .55, e))      # стёртые рёбра слабее: сверху фигура не дробится на светлые пятна
    return tint({'n': Mp['n'], 'd': np.round(d).astype(np.uint8)}, G_, dark * hit, flats, deep=.28)


def arm_weights(P, mov):
    """Рука идёт за плечом, за налокотником — ещё и за локтем, меч с кулаком — ещё и за кистью: так клинок ложится вперёд, а не остаётся торчком. Тело стоит."""
    B = need('rider')
    C, E, W = (B[f'j_{b}.R'] for b in ('upperarm01', 'lowerarm01', 'wrist'))
    f = unit(W - E)
    return np.stack([np.ones(len(P)), smooth((P - E) @ unit(f + unit(E - C)), -.026, .026), smooth((P - W) @ f, -.006, .010) * (np.linalg.norm(P - C, axis=1) > .09)], 1) * mov


# суставы: всадник поворачивается в седле, откидывается, шлем вбок и вверх, рука с мечом; последний — голова и шея коня вверх
BONES = ['yaw', 'pitch', 'hy', 'hp', 'a0', 'a1', 'a2', 'n0']
NECK0, NECK1 = np.array([.58, 0, 1.0]), np.array([.80, 0, 1.53])       # основание шеи и затылок, в осях коня


def weights(P, k):
    """Веса ожившей фигуры. Что чьё, решают сами части: торс всадника — над седлом, левая кисть лежит на холке и стоит, щит жёсткий (один вес на весь),
    шлем с плюмажем — за головой; голова коня целиком, шея — всё сильнее от основания к затылку."""
    G = GR['g']; names = list(G)
    P = np.asarray(P, float); w = np.zeros((len(P), len(BONES))); w[:, 4:7] = arm_weights(P, bool(k))
    if k:
        w[:, :2] = 1; return w
    pid = union(G, P)[1]; is_ = lambda *n: np.isin(pid, [names.index(x) for x in n])
    w[is_('armor'), :2] = smooth(P[is_('armor'), 2], .995, 1.085)[:, None]; on = shield_prim(need('rider'))[0](P.astype(F32)) < .012; w[on | is_('shield'), :2] = .35; w[is_('helmet', 'plume'), :2] = 1
    w[is_('helmet', 'plume'), 2:4] = 1
    horse = is_('horse', 'mane', 'chanfron', 'cloth', 'strap'); was = horse.copy(); c = ((P[horse] - O3) @ RH3.T / SC); up = unit(NECK1 - NECK0)
    H = Shape(exact=True); HORSE.head(H); d = H(c.astype(F32))
    horse &= ~on; c = c[~on[was]]; d = d[~on[was]]
    w[horse, 7] = np.maximum(smooth((c - NECK0) @ up, .10, .42), (1 - smooth(d, .006, .050)) * smooth(c[:, 2], .98, 1.06))
    return w


GR = {}


def pack_():
    """Файлы для сайта: models/knight.bin с обломками и моделью для тени и две карты."""
    L, S, B = need('low'), need('solid'), need('rider')
    _, D = sword_prim(B); GR['g'] = groups(); hc = FR['hc']; W = B['j_spine03'] * [1, 1, 0] + [0, 0, 1.02]; N = hs(NECK0 + (NECK1 - NECK0) * .25)
    eyes = [(hc + UP * .006 + LEFT * x + FWD * .070, .017) for x in (.022, -.022)] + [(e + unit(e - hs(HORSE.hd(.14, 0, .008))) * .026, .016) for e in (hs(HORSE.hd(.14, sg * .062, .008)) for sg in (-1, 1))]  # в прорези шлема; у коня — посередине бронзовой чашки, которая закрывает глаз
    dust = [B['j_upperarm01.' + q] + UP * .06 for q in 'LR'] * 2 + [hc + UP * .09, hc + UP * .06 - FWD * .06] + [hs(NECK0 + (NECK1 - NECK0) * t - np.array([.10, 0, 0])) for t in (.5, .75, 1)] + [hs(HORSE.hd(.02, 0, .03))]
    return write_statue(NAME, L, need('bake'), S['d'], DMAP, SHARDS, arm={'mov': L['mov'], 'S': [S['body'], S['arm']], 'shards': [SHARDS - 4, 4], 'tris': [2180, 420], 'weights': weights, 'names': BONES,
                        'joints': [W, W, B['j_neck01'], B['j_neck01']] + [B[f'j_{b}.R'] for b in ('upperarm01', 'lowerarm01', 'wrist')] + [N], 'axes': [UP, -LEFT, UP, -LEFT] + [-LEFT] * 4,
                        'tips': [(D['g0'] + D['a'] * D['L'] * s, .030) for s in (.75, .92, .58, .42, .26)], 'tipw': [1, 1, 0, 0, 1, 1, 1, 0], 'eyes': eyes, 'shed': dust, 'nose': [hs(HORSE.hd(.385, sg * .043, .02)) for sg in (-1, 1)]})  # nose — ноздри коня: при пробуждении из них идёт пыль


MAKE = {'rider': rider, 'armor': armor, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_, 'maps': lambda: write_maps(NAME, need('bake'), DMAP)}
DEPS = {'armor': ['rider'], 'solid': ['armor'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake'], 'maps': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)


if __name__ == '__main__':
    assert MPFB or 'rider' not in FORCE, 'нужен путь к данным основы: --mpfb ПУТЬ/mpfb2/src/mpfb/data'
    for a in ARGS:
        if a in MAKE:
            need(a)
    if '--show' in sys.argv:
        show_draft()
    if '--silhouette' in sys.argv:                                  # силуэт лёгкой модели для приёмки: спереди, вполоборота, сбоку, сзади, сзади-сверху
        L = need('low')
        (WORK / 'accept').mkdir(parents=True, exist_ok=True)
        render([(L['V'], L['T'])], WORK / 'accept/silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5), (180, 40)), size=(400, 560), center=(0, 0, .86), span=1.80, black=True, samples=4)
