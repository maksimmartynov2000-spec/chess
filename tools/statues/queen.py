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
    B = statue_body(h, h.pose(R, S), J, DESIGN)
    # грудь под плотным лифом — мягкая общая форма: без выступающих точек, ложбина заполнена
    V = B['V'].copy(); zn = float(B['j_neck01'][2])
    arm = sum(B[f'w_{a}{s}'] for a in ('arm', 'fore', 'hand') for s in 'LR')
    w = smooth(V[:, 1], 0, .03) * smooth(V[:, 2], zn - .26, zn - .20) * (1 - smooth(V[:, 2], zn - .07, zn - .03)) * (1 - np.clip(arm * 2, 0, 1))
    E = np.concatenate([B['F'][:, [i, (i + 1) % 4]] for i in range(4)])
    cnt = np.zeros(len(V)); np.add.at(cnt, E[:, 0], 1); np.add.at(cnt, E[:, 1], 1)

    def relax(V, n):
        V = V.copy()
        for _ in range(n):
            A = np.zeros_like(V); np.add.at(A, E[:, 0], V[E[:, 1]]); np.add.at(A, E[:, 1], V[E[:, 0]])
            V += (A / np.maximum(cnt, 1)[:, None] - V) * (.5 * w)[:, None]
        return V
    V1 = relax(V, 25)
    V1 = V1 + (relax(V1, 150) - V1) * .4
    zb = np.linspace(zn - .26, zn - .03, 24); m = w > .05
    top = np.array([V1[m & (np.abs(V1[:, 2] - z) < .012), 1].max() for z in zb])
    fill = (1 - smooth(np.abs(V1[:, 0]), .045, .085)) * w * .9     # ложбина почти заполнена
    V1[:, 1] += np.maximum(np.interp(V1[:, 2], zb, top) - V1[:, 1], 0) * fill
    B = dict(B); B['V'] = relax(V1, 14)
    return B


def bodygrid():
    """Тело плотнее (одно деление)."""
    B = need('body')
    w = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']
    V, F, w = subdivide(B['V'], [list(x) for x in B['F']], 1, (w,))
    return {'V': V, 'F': np.array(F, np.int32), 'arm': w}


def dress():
    """Платье королевы."""
    return gown(need('body'), need('bodygrid'), FINE, round_=.24)


def g1():
    """Поле расстояний: тело и платье."""
    BG, D = need('bodygrid'), need('dress')
    dv, dt, _ = thicken(D['V'], D['F'], .008, levels=0)
    return {'d': solid_grid([(BG['V'], tris_of(BG['F'])), (dv, dt)])}


def sleeves():
    """Рукава королевы."""
    return bell_sleeves(need('body'), need('dress'), need('g1')['d'], FINE, sim=SLEEVE_SIM)


def hair():
    """Волосы: одна оболочка по голове с пробором, две широкие пряди вдоль шеи к застёжкам, остальное уходит под накидку."""
    B, BG, D, Sl = need('body'), need('bodygrid'), need('dress'), need('sleeves')
    top = float(B['j_headtop'][2])
    hv = B['V'][B['w_head'] > .5]
    P = [(BG['V'], tris_of(BG['F']))]
    for C in (D, Sl):
        v, t, _ = thicken(C['V'], C['F'], .008, levels=0)
        P.append((v, t))
    V, T = hair_shell(P, top=top, eye=float(B['j_eye.L'][2]), ear=hv[hv[:, 0].argmax()], neck=float(B['j_neck01'][2]), yc=HAIR_Y, throat=-.015,
                      band=(top - .066, top - .024, .0065), fill=.011)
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
    """Накидка королевы."""
    return cape(need('body'), need('bodygrid'), need('dress'), need('sleeves'), need('g3')['d'], FINE, sim=CLOAK_SIM)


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
        rad = (V - E) - np.outer((V - E) @ ax, ax); rho = np.linalg.norm(rad, axis=1)
        m = (w > .5) & (t < .985)
        cuff = m & (t > .66)
        rim = np.maximum(smooth(.66 + .035 - t, 0, .012), smooth(t - (.985 - .035), 0, .012))
        V[m & ~cuff] += N0[m & ~cuff] * .004
        V[cuff] += unit(rad[cuff]) * (.0085 + .0035 * rim[cuff])[:, None]
        pid[m] = PID['under']; pid[cuff] = PID['cuff']
        e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1)
        par[cuff] = np.stack([np.arctan2(rad[cuff] @ e2, rad[cuff] @ e1) * .034, t[cuff] * L], 1)
    M.add(V, T, pid[T].max(1), par)

    # ткань: наружная сторона несёт узор, изнанка и торцы гладкие
    M.cloth(D, .010, PID['dress'], (D['u'], D['v']), PID['inner'])
    M.cloth(Sl, .011, PID['sleeve'], (Sl['u'], Sl['v']), PID['inner'])
    M.cloth(Ck, .014, PID['cloak'], cape_edge(Ck), PID['inner'])   # для каймы — дальность до края и путь вдоль него
    cols = int(Ck['cols']); G0 = Ck['V0'].reshape(-1, cols, 3)
    M.add(Hr['V'], Hr['F'], PID['hair'])
    M.add(C['V'], C['F'], PID['crown'])
    # застёжки на углах плаща и лента-ворот между ними
    cs = [G0[0, 0], G0[0, -1]]
    # под углом накидки между лифом и рукавом остаётся глубокая узкая яма — спереди она видна чёрной ступенькой; заглушка в её глубине
    ball = lathe([(.0155 * np.sin(t), -.0155 * np.cos(t)) for t in np.linspace(0, np.pi, 9)], 16)
    for c in cs:
        M.add(ball[0] + c + [np.sign(c[0]) * .006, -.027, -.034], ball[1], PID['inner'])
    ns = [g.grad(d3, c[None], .006)[0] for c in cs]
    ns = [unit(n + [0, .6, 0]) for n in ns]
    cs = [c + [np.sign(c[0]) * -.012, 0, -.008] for c in cs]
    cs = [g.push_out(d3, c[None], .001)[0] for c in cs]
    for c, n in zip(cs, ns):
        bv, bt = brooch(c, n)
        M.add(bv, bt, PID['brooch'])
    cv, ct, cuv = chest_ribbon(g, need('g1')['d'], cs[0], cs[1])    # лента лежит на платье; концы прядей уходят под неё
    M.add(cv, ct, PID['collar'], cuv)
    return M.done(HEIGHT, PID['ped'])


def chips():
    """Выщербины постамента: середина и размер."""
    return [(np.array([.372 * np.cos(np.radians(a)), .372 * np.sin(np.radians(a)), TOP - z]), r) for a, r, z in ((205, .034, .012), (318, .026, .012), (95, .020, .062))]


def cut():
    """Тяжёлая модель, разрезанная на тело и правую руку: в игре королева бьёт наотмашь."""
    H, B = need('high'), need('body'); k = float(H['k'])
    return split_heavy(H, arm_mask(H, B, 'R', PID['sleeve'], (PID['skin'], PID['under'], PID['cuff']), k), [(*ball(fig(B['j_upperarm01.R'], k), .046), PID['sleeve'])])


def solid():
    """Сплошной камень с выщербинами на кромке постамента."""
    return split_solid(need('cut'), chips(), close=.006)


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Лицу, кистям и короне — больше треугольников и места на карте."""
    B, k = need('body'), float(need('high')['k'])
    g = Grid()
    Vf, T, nb, hid = split_mesh(need('solid'))
    V = fig(Vf, 1 / k)                                              # приметы тела заданы в размерах сборки
    top = float(B['j_headtop'][2])
    hands = (B['j_finger3-1.L'] + B['j_finger3-1.R']) / 2
    face = np.exp(-(np.linalg.norm((V - [0, .09, top - .10]) / [.075, .06, .085], axis=1)) ** 2 * .9)
    hand = np.exp(-(np.linalg.norm((V - hands) / [.11, .06, .075], axis=1)) ** 2)
    crown_ = smooth(V[:, 2], top - .07, top - .04)
    lips = np.exp(-(np.linalg.norm((V - [0, .115, float(B['j_eye.L'][2]) - .052]) / [.032, .030, .015], axis=1)) ** 4)      # рот: вблизи линия губ ровная
    zn = float(B['j_neck01'][2])
    shoulder = smooth(np.abs(V[:, 0]), .07, .11) * smooth(V[:, 2], zn - .20, zn - .14) * (1 - smooth(V[:, 2], zn + .01, zn + .04))      # контур плеч накидки — это силуэт
    keep = np.clip(.10 - .08 * (V[:, 2] < TOP - .004) + .45 * face + .35 * lips + .8 * hand + .45 * crown_ + .6 * shoulder, 0, .9)
    front = smooth(V[:, 1], -.05, .05)
    dense = 1 + 1.6 * face + 2.2 * lips + 1.0 * hand + .3 * crown_ + .9 * front * smooth(V[:, 2], .93, 1.0) * smooth(1.32 - V[:, 2], 0, .04) - .35 * (V[:, 2] < TOP - .004) - .3 * (1 - front) * (V[:, 2] < 1.2)
    v, t, uv = decimate_uv(Vf, T, TRIS, keep * (1 - hid), dense * (1 - .65 * hid), keep_factor=.35, overlap=True)
    return {'V': v, 'T': t, 'UV': uv, 'mov': split_who(Vf, nb, v, t)}


def gbuf():
    """Места точек карты на тяжёлой модели."""
    return split_places(need('low'), need('cut'), need('solid'), NMAP, PID, MISS)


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
    dark = np.zeros(n)
    back(Back(need('cloak'), P, m)).lay(h, br, dark)
    # волосы: мелкие бороздки вдоль прядей
    m = pid == PID['hair']
    uu = hair_flow(P[m], HAIR_Y - .03) + .0012 * np.sin(P[m][:, 2] * 55 + P[m][:, 0] * 31)
    h[m] = .0013 * np.cos(2 * np.pi * uu / .0072) + .0010 * np.cos(2 * np.pi * uu / .019 + 1.3)       # тонкие борозды и редкие глубокие
    from scipy.spatial import cKDTree
    head = (pid == PID['skin']) & (P[:, 2] > B['j_neck01'][2] + .05)
    h[m] *= smooth(cKDTree(P[head]).query(P[m], distance_upper_bound=.02)[0], .003, .014)      # у самого лица борозд нет: на кромке они читаются чёрными штрихами
    # манжеты и ворот: сетка и ряд точек
    m = pid == PID['cuff']
    h[m] = lozenges(u[m], v[m], .020, .0024) * .0012; br[m] = .75
    m = pid == PID['collar']
    h[m] = np.maximum(bump(np.abs(u[m]) - .0115, .003) * .0012, roundels(v[m], u[m], .021, .0056) * .0014); br[m] = .8
    br[pid == PID['crown']] = 1; br[pid == PID['brooch']] = .85
    soft[:] = .45
    soft[(pid == PID['dress']) & (v < vb - .03)] = .85               # лиф гладкий: мелкая волна на нём читается как чеканка
    soft[pid == PID['hair']] = .7; soft[pid == PID['skin']] = 1; soft[pid == PID['ped']] = 0
    return h, br, soft, dark


ROSE_Z, ROSE_R = 1.085, .090       # роза на спине: высота середины и радиус


def back(K):
    """Спина плаща: роза между лопаток, от неё вниз два зеркальных стебля с листьями и малые цветы между ними, по подолу лилии над каймой с побегом."""
    inner = K.side > .051                                           # боковые кромки спереди не трогаем
    ax, half = .054, .029
    K.clear = inner & (K.hem < .070)
    s = K.across(); x = np.abs(s); z = K.z
    # стебли: волна в стороны от середины, на каждом изгибе лист
    z1, z0, per = ROSE_Z - ROSE_R - .012, TOP + .265, .200
    X = lambda q: .056 + .026 * np.cos(2 * np.pi * (z1 - q) / per + np.pi)      # у розы и через каждый шаг стебли сходятся
    zs = np.linspace(z1, z0, 40)
    near = (x < .150) & (z > z0 - .06) & (z < z1 + .03)
    d = np.full(len(x), 9.); xn, zn = x[near], z[near]; dn = np.full(near.sum(), 9.)
    for a, b in zip(zs[:-1], zs[1:]):
        dn = np.minimum(dn, seg2(xn, zn, (X(a), a), (X(b), b), .0068))
    n = int(round((z1 - z0) / per * 2))
    for i in range(n + 1):
        q = z1 - i * per / 2; c = X(q)
        out = i % 2 == 1                                            # на изгибе наружу — лист наружу, внутрь — внутрь
        if out:
            for sg in (1, -1):
                dn = np.minimum(dn, path2(xn, zn, [(c, q, .004), (c + .020, q + sg * .016, .0135), (c + .040, q + sg * .020, .0115), (c + .060, q + sg * .012, .002)]))
    d[near] = dn
    K.dark = np.maximum(K.dark, .40 * smooth(.008 - d, 0, .008))
    K.put(emboss(d, .0050), smooth(-d, 0, .0012), .0044)
    for i in range(1, n + 1, 2):                                    # малый цветок там, где стебли разошлись
        q = z1 - i * per / 2; r = .036; f = np.hypot(s, z - q) < r
        g = np.zeros(len(x)); g[f] = rose_sign(s[f], z[f] - q, r, 6)
        K.dark = np.maximum(K.dark, .40 * smooth(r + .006 - np.hypot(s, z - q), 0, .006))
        K.put(g, smooth(g, .25, .55), .0052)
    # лилии вразбежку над каймой
    for q0 in (-.54, -.18, .18, .54):
        y = z - (TOP + .014 + ax + half + .066); xx = K.across(q0); f = (np.abs(y) < .07) & (np.abs(xx) < .055)
        c = np.full(len(x), 9.); c[f] = lily_sign(xx[f], y[f] / 1.12, .048)
        K.put(emboss(c, .0050), smooth(-c, 0, .0012), .0046)
        K.dark = np.maximum(K.dark, .40 * smooth(.008 - c, 0, .008) * (c < 1))
    K.border(K.hem - ax, s, half, lambda s_, t: scroll(s_, t, .120, .0150, .0068), inner, .0048)
    # оплечье: кайма через лопатки от одной боковой кромки до другой
    yo = z - (1.212 + .060 * np.minimum(np.abs(K.q), 1) ** 2)
    K.border(yo, s, .0155, lambda s_, t: roundels(s_, t, .046, .0085), inner, .0048)
    # роза
    y = z - ROSE_Z; rho = np.hypot(K.x, y)
    g = np.zeros(len(x)); f = rho < ROSE_R; g[f] = rose_sign(K.x[f], y[f], ROSE_R)
    K.dark = np.maximum(K.dark * (rho > ROSE_R), smooth(ROSE_R + .008 - rho, 0, .008) * .85)
    K.put(g, smooth(g, .25, .55), .0068)
    return K


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G, k = need('gbuf'), float(need('high')['k'])
    pid = G['pid']; B = need('body')
    P = fig(G['P'].astype(np.float64), 1 / k)
    h, br, calm, dark = relief(P, pid, G['par'], need('dress'), B)
    skirt = P[:, 2] < B['j_wrist.L'][2] - .06                       # следы времени на платье — ниже пояса, лиф чистый
    M = bake_maps(G, need('solid')['d'], h, br, calm, ped=pid == PID['ped'], skin=pid == PID['skin'], bright=pid == PID['crown'], hair=pid == PID['hair'],
                     worn=[(pid == PID['dress']) & skirt, pid == PID['sleeve'], pid == PID['cloak']], face=(pid == PID['skin']) & (P[:, 2] > B['j_neck01'][2] + .03), blend=.013)
    return tint(M, G['mask'], dark * G['hit'])


def arm_weights(P, mov):
    """Плечо у королевы поворачивается дважды: вокруг вертикали (взмах в сторону) и вокруг оси вбок (подъём); третий сустав — локоть. Накидка над рукой отчасти идёт за ней."""
    B, k = need('body'), float(need('high')['k'])
    C, E, W = (fig(B[f'j_{b}.R'], k) for b in ('upperarm01', 'lowerarm01', 'wrist'))
    if not mov:
        w = near_arm(P, C, E, .5)[:, 0]
        return np.stack([.6 * w, w, 0 * w], 1)
    return np.stack([np.ones(len(P)), np.ones(len(P)), smooth((P - E) @ unit(unit(W - E) + unit(E - C)), -.04, .04)], 1)


def pack_():
    """Файлы для сайта: models/queen.bin с обломками и две карты."""
    L, S, B, k = need('low'), need('solid'), need('body'), float(need('high')['k'])
    C, E, W, K_ = (fig(B[f'j_{b}.R'], k) for b in ('upperarm01', 'lowerarm01', 'wrist', 'finger3-1'))
    return write_statue(NAME, L, need('bake'), S['d'], DMAP, SHARDS, arm=robe_arm(
        B, k, L, S, arm_weights, waist=(.42, .93), neck=(1.335, 1.40), nape=(0, .0, 1.375), eye=(.0155, .0105), brow=(1.55, .075), joints=[C, C, E], axes=[(0, 0, 1), (1, 0, 0), (0, 0, 1)],
        tips=[(K_ + unit(K_ - W) * .04, .050), (W, .045)], shards=[SHARDS - 4, 4], tris=[2180, 420], more=[B['j_lowerarm01.L'], B['j_lowerarm01.R']]))


MAKE = {'body': body, 'bodygrid': bodygrid, 'dress': dress, 'g1': g1, 'sleeves': sleeves, 'cloak': cloak, 'g3': g3, 'hair': hair, 'crown': crown, 'high': high, 'cut': cut, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_, 'maps': lambda: write_maps(NAME, need('bake'), DMAP)}
DEPS = {'bodygrid': ['body'], 'dress': ['bodygrid'], 'g1': ['dress'], 'sleeves': ['g1'], 'hair': ['sleeves'], 'g3': ['hair'], 'cloak': ['g3'], 'crown': ['body'], 'high': ['cloak', 'crown'], 'cut': ['high'], 'solid': ['cut'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake'], 'maps': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)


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
