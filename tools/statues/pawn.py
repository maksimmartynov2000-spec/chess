"""Пешка: пехотинец XIII–XIV века на посту. Шлем с полями, кольчужный капюшон с оплечьем, стёганка, щит на левой руке, правая ладонь на мече остриём вниз.
  python tools/statues/pawn.py --mpfb ПУТЬ/mpfb2/src/mpfb/data [шаг …]
Шаги: body gambeson soft frames hard belt high cut solid low gbuf bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache.
--draft — грубые оболочки для примерки, --show — снимки шага в .work/t, --only — не пересчитывать то, что от шага зависит, --look — только показать готовое."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *

NAME = 'pawn'
HEIGHT = 1.04                      # высота, на которой заданы все размеры ниже
GROW = 1.11                        # готовый воин крупнее во столько раз, постамент прежний: с места игрока он мелкий (рост с постаментом 1,14)
PR, PTOP = .31, .14                # постамент: радиус и верх (у пешки он меньше, чем у старших фигур)
ABOVE = .044                       # тулья шлема над макушкой
TRIS = 8000                        # треугольников в лёгкой модели
SHADOW = 1500                      # и в модели для тени
NMAP, DMAP = 1024, 640             # стороны карт: нормали; тень, бронза и рёбра
SHARDS = 14
MISS = (.08, .03)                  # наибольшая доля промахов запекания: у одной части и по всей карте
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
MPFB = sys.argv[sys.argv.index('--mpfb') + 1] if '--mpfb' in sys.argv else None
if MPFB in ARGS:
    ARGS.remove(MPFB)
FORCE = set() if '--look' in sys.argv else set(ARGS)
FINE = '--draft' not in sys.argv
HS = .002 if FINE else .003        # шаг решётки мягких оболочек (капюшон, рукава, чулки, сапоги)
HH = .0012 if FINE else .002       # шаг твёрдых деталей (шлем, щит, меч)
PID = {'skin': 0, 'hose': 1, 'gamb': 2, 'sleeve': 3, 'belt': 4, 'coif': 5, 'helm': 6, 'shield': 7, 'sword': 8, 'knee': 9, 'boot': 10, 'ped': 11}
NQ = 22                            # стёганых полос по кругу


# ---------- тело ----------
def body():
    """Мужчина, коренастый: голова и кисти крупнее, ноги короче. Левая рука согнута под щит, правая опущена: ладонь ляжет на навершие меча."""
    h = Human(MPFB)
    h.target('macrodetails/caucasian-male-young', .7)
    h.target('macrodetails/caucasian-male-old', .3)
    h.target('macrodetails/universal-male-young-maxmuscle-averageweight', .55)
    h.target('macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions', .4)
    for s in 'lr':
        h.target(f'cheek/{s}-cheek-bones-incr', .6)
        h.target(f'hands/{s}-hand-fingers-distance-decr', 1.0)
        h.target(f'expression/units/caucasian/eyebrows-{"left" if s == "l" else "right"}-down', .55)
    h.target('chin/chin-width-incr', .7)
    h.target('chin/chin-prominent-incr', .4)
    h.target('head/head-square', .5)
    h.target('nose/nose-hump-incr', .4)
    h.target('nose/nose-scale-vert-incr', .3)
    h.target('nose/nose-scale-horiz-incr', .5)
    h.target('nose/nose-scale-depth-incr', .5)
    h.target('eyebrows/eyebrows-trans-forward', .7)
    h.target('eyebrows/eyebrows-trans-down', .4)
    h.target('chin/chin-bones-incr', .5)
    h.target('mouth/mouth-scale-horiz-incr', .4)
    h.target('head/head-age-incr', .3)
    h.target('mouth/mouth-angles-down', .5)
    h.target('expression/units/caucasian/mouth-compression', .5)
    h.target('neck/neck-scale-vert-incr', .25)
    J = h.joints()
    S = {'head': 1.25, 'wrist.L': 1.18, 'wrist.R': 1.18, 'upperleg01.L': .91, 'upperleg01.R': .91, 'foot.L': 1.12, 'foot.R': 1.12}
    R = {}
    # ноги на ширине плеч, носки чуть врозь; ступни ровно на земле
    for side, sx in (('L', -1), ('R', 1)):
        R['upperleg01.' + side] = rot([0, 0, 1], -sx * 8) @ rot([0, 1, 0], sx * 1.5)
        R['foot.' + side] = rot([0, 1, 0], -sx * 1.5)
    # правая рука: ладонь сверху на навершии меча, локоть слегка согнут и отведён
    Ra, n0R, d0R = solve_arm(h, J, 'R', wrist=np.array([3.0, 1.25, 1.05]), palm=[-.10, .05, -1], fingers=[-.25, .85, -.42], elbow=np.array([3.2, -.75, 3.45]))
    R.update(Ra)
    # левая: предплечье вперёд и к середине, на нём щит
    Ra, n0L, d0L = solve_arm(h, J, 'L', wrist=np.array([-1.35, 2.05, 3.45]), palm=[.6, -.75, .2], fingers=[.75, .6, .3], elbow=np.array([-3.4, -.35, 3.3]))
    R.update(Ra)
    for side, n0, d0, curl in (('R', n0R, d0R, (36, 46, 30)), ('L', n0L, d0L, (72, 86, 60))):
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
                R[f'finger{f}-{i + 1}{s}'] = rot(ax, a * (1 + .06 * (int(f) - 2))) @ (close(f) if i == 0 and f != '3' else np.eye(3))
        d1 = unit(J['finger1-3' + s][1] - J['finger1-1' + s][0]); d2 = unit(J['finger2-1' + s][1] - J['finger2-1' + s][0])
        R['finger1-1' + s] = rot(unit(np.cross(d1, d2)), np.degrees(np.arccos(np.clip(d1 @ d2, -1, 1))) * .5)      # большой палец прижат
        R['finger1-2' + s] = rot(ax, 14)
        R['finger1-3' + s] = rot(ax, 18)
    V = h.pose(R, S)
    for side, n0 in (('R', n0R), ('L', n0L)):                         # проверка: пальцы согнуты к ладони, а не от неё
        s = '.' + side
        pw = unit(h.G['wrist' + s][:3, :3] @ n0)
        bend = unit(h.moved('finger3-3' + s, J['finger3-3' + s][1]) - h.moved('finger3-1' + s, J['finger3-1' + s][0])) @ pw
        log('кисть', side, 'ладонь смотрит', np.round(pw, 2), 'пальцы к ладони', round(float(bend), 2))
        assert bend > 0
    F, idx = h.part('body', 'helper-l-eye', 'helper-r-eye')
    Fb, idb = h.part('body')
    foot = V[idb][:, 2].min()
    top = V[idb][:, 2].max()
    k = (HEIGHT - ABOVE - PTOP) / (top - foot)
    yc = (h.moved('foot.L', J['foot.L'][0])[1] + h.moved('foot.R', J['foot.R'][0])[1]) / 2 + .030 / k       # ступни — по середине постамента
    zn = (h.moved('neck01', J['neck01'][0])[2] - foot) * k + PTOP

    def to(p):
        """В размеры статуи. Ниже шеи фигура шире и толще: плечи и грудь у каменного пехотинца тяжёлые."""
        q = (np.asarray(p, float) - [0, yc, foot]) * k + [0, 0, PTOP]
        w = smooth(zn + .020 - q[..., 2], 0, .05)
        q[..., 0] *= 1 + .14 * w
        q[..., 1] = (q[..., 1] + .03) * (1 + .09 * w) - .03
        return q
    out = {'V': to(V[idx]), 'k': np.array(k), 'F': np.array(F, np.int32)}
    reg = {'head': ['head', 'jaw'] + [b for b in h.bones if b[:4] in ('leva', 'ocul', 'orbi', 'oris', 'riso', 'spec', 'temp', 'tong', 'eye.')],
           'neck': ['neck01', 'neck02', 'neck03'],
           'handL': [b for b in h.bones if b.endswith('.L') and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist'))],
           'handR': [b for b in h.bones if b.endswith('.R') and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist'))],
           'armL': ['upperarm01.L', 'upperarm02.L', 'lowerarm01.L', 'lowerarm02.L'], 'armR': ['upperarm01.R', 'upperarm02.R', 'lowerarm01.R', 'lowerarm02.R'],
           'legs': [b for b in h.bones if 'leg' in b or 'foot' in b or 'toe' in b]}
    for r, bs in reg.items():
        out['w_' + r] = h.W[idx][:, [h.bones.index(b) for b in bs]].sum(1)
    for b in ('upperarm01.L', 'lowerarm01.L', 'wrist.L', 'upperarm01.R', 'lowerarm01.R', 'wrist.R', 'head', 'neck01', 'neck03', 'spine01', 'spine03', 'spine05', 'root',
              'finger3-1.L', 'finger3-1.R', 'finger2-1.R', 'finger5-1.R', 'finger3-3.R', 'eye.L', 'eye.R', 'upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R', 'jaw'):
        out['j_' + b] = to(h.moved(b, J[b][0]))
    out['j_headtop'] = to(h.moved('head', J['head'][1]))
    hd = out['V'][out['w_head'] > .9]
    chin = hd[hd[:, 1] > np.percentile(hd[:, 1], 60)][:, 2].min()
    log('рост в головах (фигура со шлемом к голове от подбородка до макушки):', round(float((HEIGHT - PTOP) / (out['V'][:, 2].max() - chin)), 2))
    out['palmR'] = h.G['wrist.R'][:3, :3] @ n0R / np.linalg.norm(h.G['wrist.R'][:3, :3] @ n0R)
    out['fingR'] = h.G['wrist.R'][:3, :3] @ d0R / np.linalg.norm(h.G['wrist.R'][:3, :3] @ d0R)
    return out


def bodygrid():
    """Тело плотнее (одно деление)."""
    B = need('body')
    arm = B['w_armL'] + B['w_armR'] + B['w_handL'] + B['w_handR']
    V, F, w = subdivide(B['V'], [list(x) for x in B['F']], 1, (arm,))
    return {'V': V, 'F': np.array(F, np.int32), 'arm': w}


def marks():
    """Приметы фигуры: высоты и точки, по которым ставится одежда."""
    B = need('body')
    z = lambda b: float(B['j_' + b][2])
    m = {'neck': z('neck01'), 'shoulder': (z('upperarm01.L') + z('upperarm01.R')) / 2, 'crotch': z('root') - .012, 'knee': (z('lowerleg01.L') + z('lowerleg01.R')) / 2,
         'ankle': (z('foot.L') + z('foot.R')) / 2, 'eye': (z('eye.L') + z('eye.R')) / 2, 'top': float(B['j_headtop'][2])}
    m['waist'] = m['crotch'] + (m['shoulder'] - m['crotch']) * .30         # ремень низко, на бёдрах
    m['hem'] = m['knee'] + (m['crotch'] - m['knee']) * .46                 # подол стёганки — середина бедра
    m['boot'] = m['knee'] - .050                                           # голенище под самый наколенник
    hv = B['V'][B['w_head'] > .5]
    m['hx'] = float(np.abs(hv[:, 0]).max()); m['hy0'] = float(hv[:, 1].min()); m['hy1'] = float(hv[:, 1].max())
    m['hyc'] = float(B['j_head'][1])
    m['hs'] = m['hx'] / .0497                                              # размер головы в долях той, по которой подобраны лицо в капюшоне и шлем
    return m


def gambeson():
    """Стёганка: плотная оболочка торса от шеи до середины бедра, ремень её перетягивает, подол расходится. Замкнутая труба с донышками."""
    B, BG, M = need('body'), need('bodygrid'), marks()
    from scipy.ndimage import gaussian_filter
    V = BG['V']; torso = V[BG['arm'] < .3]
    z_top, z_hem, z_w = M['neck'] + .020, M['hem'], M['waist']
    n, dz = NQ * 12, .004
    zs = np.arange(z_top, z_hem - 1e-6, -dz)
    th = np.linspace(0, 2 * np.pi, n, endpoint=False) + np.pi / 2          # начало — спереди (+y)
    sl = lambda z: torso[np.abs(torso[:, 2] - z) < .010]
    cy = np.array([sl(z)[:, 1].mean() for z in zs]); cy = gaussian_filter(cy, 6, mode='nearest')
    r = np.stack([hull_radius(sl(z)[:, :2], np.array([0, c]), th) for z, c in zip(zs, cy)])
    r = np.maximum(r, gaussian_filter(r, (2.5, 3), mode=('nearest', 'wrap')))
    r = gaussian_filter(r, (1.5, 2), mode=('nearest', 'wrap'))
    pad = .013 + .004 * smooth(z_w - zs, 0, .05) + .016 * smooth(z_w - .03 - zs, 0, z_w - .03 - z_hem) ** 1.2      # ниже ремня толще и расходится
    pad = pad - .0050 * np.exp(-((zs - z_w) / .016) ** 2)                 # ремень перетягивает
    pad = pad + .003 * np.exp(-((zs - z_hem) / .006) ** 2)                # подол — валик
    r = r + pad[:, None]
    below = zs < M['crotch'] + .02                                        # ниже паха — не уже, чем над ним: юбка не облипает ноги
    r = np.where(below[:, None], np.maximum(r, r[np.argmax(below) - 1][None] * .98), r)
    r = gaussian_filter(r, (1.2, 1.5), mode=('nearest', 'wrap'))
    rings = np.stack([r * np.cos(th)[None], cy[:, None] + r * np.sin(th)[None], np.broadcast_to(zs[:, None], r.shape)], -1)
    Vc, Fc = tube(rings)
    m = len(zs)
    c0, c1 = len(Vc), len(Vc) + 1
    Vc = np.concatenate([Vc, [[0, cy[0], zs[0] + .004], [0, cy[-1], zs[-1] + .006]]])          # донышки: верх под капюшоном, низ чуть вдавлен
    T = np.concatenate([tris_of(Fc)[:, ::-1], [[c0, j, (j + 1) % n] for j in range(n)], [[c1, (m - 1) * n + (j + 1) % n, (m - 1) * n + j] for j in range(n)]]).astype(np.int32)
    vol = np.einsum('ij,ij->', Vc[T[:, 0]], np.cross(Vc[T[:, 1]], Vc[T[:, 2]])) / 6
    assert vol > .006, vol                                           # стенки и донышки смотрят наружу
    u = np.concatenate([np.broadcast_to(np.arange(n)[None] / n * NQ, r.shape).reshape(-1), [0, 0]])       # номер стёганой полосы, дробный
    v = np.concatenate([np.broadcast_to(zs[:, None], r.shape).reshape(-1), [zs[0], zs[-1]]])
    iw = np.argmin(np.abs(zs - z_w))
    return {'V': Vc, 'T': T, 'u': u, 'v': v, 'ring_w': rings[iw]}


def merge(parts):
    V = np.concatenate([p[0] for p in parts]); n = np.cumsum([0] + [len(p[0]) for p in parts])
    return V, np.concatenate([np.asarray(p[1]) + n[i] for i, p in enumerate(parts)])


def shell(parts, lo, hi, th, h, blur=1.2, open_r=0, open_z=None, close=0, cut=None):
    """Мягкая оболочка поверх частей: поверхность, отстоящая от них на th(X, Y, Z) (где th ≤ 0 — оболочки нет). open_r — убрать выступы тоньше 2·open_r выше open_z (уши),
    close — залить щели уже 2·close (между пальцами ног), cut — части, внутри которых оболочки нет."""
    from scipy.ndimage import distance_transform_edt as edt, gaussian_filter
    g = Grid(lo=lo, hi=hi, h=h)
    V, T = merge(parts)
    occ = g.solid(V, T)
    X, Y, Z = [(g.lo[i] + (np.arange(g.n[i]) + .5) * h).astype(np.float32).reshape([-1 if j == i else 1 for j in range(3)]) for i in range(3)]
    occ &= Z < V[:, 2].max()                                        # у рта и ноздрей сетка основы не замкнута: луч снизу ошибается и даёт столбик до верха решётки
    occ = g.filled(occ, close=close)
    if open_r:
        r = open_r / h
        opened = edt(~(edt(occ) > r)) <= r
        occ = np.where(Z > open_z, opened & occ, occ)
    d = g.sdf(occ, blur=1.5)
    t = th(X, Y, Z).astype(np.float32)
    if cut is not None:
        t = np.where(g.solid(*merge(cut)), 0, t)
    f = np.maximum(d - t, .002 - t)
    f[0] = f[-1] = 1; f[:, 0] = f[:, -1] = 1; f[:, :, 0] = f[:, :, -1] = 1       # у края решётки поверхность замыкается
    return g.mesh(gaussian_filter(f.astype(np.float32), blur))


def near_path(X, Y, Z, pts, r):
    """Отметка точек не дальше r от ломаной pts."""
    out = np.zeros(np.broadcast_shapes(X.shape, Y.shape, Z.shape), bool)
    for p0, p1 in zip(pts[:-1], pts[1:]):
        d = p1 - p0; L_ = np.linalg.norm(d); d = d / L_
        a = np.clip((X - p0[0]) * d[0] + (Y - p0[1]) * d[1] + (Z - p0[2]) * d[2], 0, L_)
        out |= (X - p0[0] - a * d[0]) ** 2 + (Y - p0[1] - a * d[1]) ** 2 + (Z - p0[2] - a * d[2]) ** 2 < r ** 2
    return out


def mantle_hem(X, Y, M):
    """Высота края оплечья над точкой (X, Y): на плечах выше, спереди и сзади мысом; по кругу — крупные зубцы."""
    a = np.arctan2(X, Y - M['hyc'])
    dag = np.abs(((a / (2 * np.pi) * 14) % 1) - .5) * 2             # 0 на острие зубца, 1 между зубцами
    return M['shoulder'] - .074 + .022 * smooth(np.abs(X), .02, .15) - .012 * np.exp(-(X / .055) ** 2) + .022 * dag


def soft():
    """Мягкое поверх тела: рукава стёганки, стёганые чулки, сапоги с отворотом, кольчужный капюшон с оплечьем."""
    B, BG, Gm, M = need('body'), need('bodygrid'), need('gambeson'), marks()
    bp = (BG['V'], tris_of(BG['F']))
    gp = (Gm['V'], Gm['T'])
    out = {}
    # рукава: руки толще на 0,011 до запястья, у запястья манжета; внутри стёганки их нет
    WL, WR, EL, ER = B['j_wrist.L'], B['j_wrist.R'], B['j_lowerarm01.L'], B['j_lowerarm01.R']

    def th(X, Y, Z):
        t = np.full(np.broadcast_shapes(X.shape, Y.shape, Z.shape), .011, np.float32)
        for W, E in ((WL, EL), (WR, ER)):
            ax = unit(W - E)
            s = (X - W[0]) * ax[0] + (Y - W[1]) * ax[1] + (Z - W[2]) * ax[2]          # вдоль предплечья от запястья
            rr = np.sqrt(np.maximum((X - W[0]) ** 2 + (Y - W[1]) ** 2 + (Z - W[2]) ** 2 - s ** 2, 0))
            near = (rr < .08) & (s > -.014)
            t = np.where(near, np.where(s > -.004, 0, t + .003), t)                 # за запястьем рукава нет; перед ним — манжета
            t = np.where((np.sqrt((X - W[0]) ** 2 + (Y - W[1]) ** 2 + (Z - W[2]) ** 2) < .095) & (s > -.004), 0, t)
        arm = near_path(X, Y, Z, [B['j_upperarm01.L'], EL, WL], .075) | near_path(X, Y, Z, [B['j_upperarm01.R'], ER, WR], .075)
        return t * arm * (Z < M['neck'] + .03)
    v, t = shell([bp], (-.36, -.22, M['waist'] - .08), (.36, .32, M['neck'] + .06), th, HS, cut=[gp])
    out['sleeveV'], out['sleeveT'] = v, t
    # чулки: стёганые, от сапога до подола (под стёганкой их не видно)
    zb = M['boot']

    def th(X, Y, Z):
        return .0085 * (Z > zb - .02) * (Z < M['hem'] + .03) * np.ones(np.broadcast_shapes(X.shape, Y.shape, Z.shape), np.float32)
    v, t = shell([bp], (-.24, -.22, zb - .04), (.24, .22, M['hem'] + .05), th, HS)
    out['hoseV'], out['hoseT'] = v, t
    # сапоги: под колено, наверху широкий отворот; пальцы слиты
    def th(X, Y, Z):
        return (.0070 + .0060 * smooth(Z, zb - .034, zb - .028)) * (Z < zb)
    v, t = shell([bp], (-.28, -.24, PTOP - .012), (.28, .32, zb + .03), th, HS, close=.004)
    v[:, 2] = np.maximum(v[:, 2], PTOP - .004)
    out['bootV'], out['bootT'] = v, t
    # капюшон: голова без лица, шея, оплечье шире плеч; книзу толще — край читается ступенькой
    hs = M['hs']
    zc = M['eye'] - .029 * hs                                        # середина открытого лица: от бровей до низа подбородка
    zm = M['shoulder'] - .090                                        # ниже оплечья решётка не нужна

    def th(X, Y, Z):
        t = .0075 + .0125 * smooth(M['neck'] - .025 - Z, 0, .05)
        t = t * (Z > mantle_hem(X, Y, M))
        e = np.sqrt((X / (.0300 * hs)) ** 2 + ((Z - zc) / (.061 * hs)) ** 2)        # 1 — край открытого лица
        front = Y > M['hyc'] + .015 * hs
        t = np.where(front, t * (.5 + .5 * smooth(e, 1.0, 1.5)), t)      # к лицу кольчуга тоньше: край не валиком, иначе под подбородком «бородка»
        return np.where(front & (e < 1), 0, t)
    v, t = shell([bp, gp, (out['sleeveV'], out['sleeveT'])], (-.26, -.20, zm - .05), (.26, .22, M['top'] + .03), th, HS, open_r=.006 * hs, open_z=M['neck'] + .03)
    out['coifV'], out['coifT'] = v, t
    return out


def frames():
    """Места и оси щита и меча."""
    B, M = need('body'), marks()
    # меч: ладонь плотно лежит на навершии, остриё стоит на постаменте чуть впереди и снаружи от правой ступни
    W, k2, k5 = B['j_wrist.R'], B['j_finger2-1.R'], B['j_finger5-1.R']
    palm = unit(B['palmR'])
    top = W * .42 + (k2 + k5) / 2 * .58 + palm * .0105               # верх навершия — в самой ладони
    tip = np.array([top[0] + .026, top[1] + .062, PTOP + .002])
    b = unit(tip - top)                                              # вдоль клинка, к острию
    ex = unit(np.array([1, 0, 0]) - b * b[0])                        # вдоль гарды: клинок плоскостью к зрителю
    en = np.cross(b, ex)
    # щит: на левом предплечье, лицом вперёд и влево, верх у плеча, остриё у колена
    E, Wl = B['j_lowerarm01.L'], B['j_wrist.L']
    f = unit((Wl - E) * [1, 1, 0])                                   # предплечье в плане
    n = unit(np.cross(f, [0, 0, 1]))                                 # наружу от руки
    if n[0] > 0:
        n = -n
    n = unit(n + [0, 0, .17])                                        # верх откинут к плечу: игрок смотрит сверху, солнце должно читаться и оттуда
    t = unit(np.array([0, 0, 1]) - n * n[2])
    s = np.cross(t, n)
    c = (E * .25 + Wl * .75) + n * .058 + t * (-.045)
    return {'s_top': top, 's_b': b, 's_x': ex, 's_n': en, 's_len': np.array(np.linalg.norm(tip - top)), 'h_c': c, 'h_s': s, 'h_t': t, 'h_n': n}


SH_W, SH_UP, SH_DN, SH_R, SH_T = .125, .140, .215, .30, .022         # щит: полуширина, верх и низ от середины, радиус выгиба, толщина
SH_BOSS = (.0, .022, .034)                                           # умбон: место (вбок, вверх) и радиус
SH_SUN = .097                                                        # длина луча солнца от середины умбона
POM, GRIP, GUARD = .019, .050, .060                                  # меч: радиус навершия, длина рукояти, полуразмах гарды
NICKS = ((.30, 1, .0050), (.52, -1, .0042), (.71, 1, .0036))         # зазубрины клинка: место вдоль (0 — гарда, 1 — остриё), сторона, размер


def shield_w(t):
    """Полуширина щита на высоте t: прямые бока, ниже середины сходится к острию дугами."""
    return SH_W * np.where(t > -.02, 1, np.sqrt(np.clip(1 - ((t + .02) / (SH_DN - .02)) ** 2, 0, 1)) ** .9)


def sword_zg():
    return 2 * POM * .8 + GRIP                                       # гарда от верха навершия


def helm_dims(M):
    """Шлем: низ тульи, середина, полуоси основания, радиус края полей в долях основания, уклон полей."""
    hs = M['hs']
    return {'zb': M['eye'] + .040 * hs, 'cy': (M['hy0'] + M['hy1']) / 2 - .004, 'ax': M['hx'] + .014, 'ay': (M['hy1'] - M['hy0']) / 2 + .013, 'RB': 1.46, 'slope': .62}


def hard():
    """Твёрдое: шлем с полями, щит, меч, наколенники."""
    B, M, Fr = need('body'), marks(), need('frames')
    out = {}
    # шлем: высокая тулья с гребнем, обруч у основания, поля узкие и крутые, по краю валик
    D = helm_dims(M)
    zb, cy, ax, ay, RB, slope = D['zb'], D['cy'], D['ax'], D['ay'], D['RB'], D['slope']
    ztop = HEIGHT - .006

    def helm(p):
        x, y, z = p[:, 0], p[:, 1] - cy, p[:, 2]
        rho = np.hypot(x / ax, y / ay)                               # 1 — основание тульи
        Rm = (ax + ay) / 2
        hz = ztop - zb
        dz = np.maximum(z - zb, 0) / hz
        dome = ((rho ** 2.0 + dz ** 1.75) ** .55 - 1) * min(Rm, hz)   # тулья чуть стрельчатая
        dome = np.maximum(dome, zb - .012 - z)
        ridge = np.maximum(np.maximum(np.abs(x) - .0050 - .004 * np.clip((dome + .006) / -.006, -1, 0) * 0, dome - .0060), zb + .010 - z)       # гребень от лба до затылка
        zs = zb - .003 - (rho - 1) * Rm * slope                      # поля: скат вниз
        brim = np.maximum(np.abs(z - zs) - .0055, np.maximum((rho - RB) * Rm, (.92 - rho) * Rm))
        roll = np.hypot((rho - RB) * Rm, z - (zb - .003 - (RB - 1) * Rm * slope)) - .0078
        band = np.maximum(np.abs(z - zb - .006) - .0080, (rho - 1.0) * Rm - .0040)          # обруч у основания тульи
        band = np.maximum(band, (.9 - rho) * Rm)
        return np.minimum(np.minimum(dome, ridge), np.minimum(np.minimum(brim, roll), band))
    R_ = max(ax, ay) * RB + .02
    out['helmV'], out['helmT'] = sdf_mesh(helm, (-R_, cy - R_, zb - .08), (R_, cy + R_, HEIGHT + .004), HH)
    out['helmV'][:, 2] = np.minimum(out['helmV'][:, 2], HEIGHT)
    # щит: выгнут, по краю кайма, посередине умбон
    c, s_, t_, n_ = Fr['h_c'], Fr['h_s'], Fr['h_t'], Fr['h_n']

    def shield(p):
        q = p - c
        s, t, n = q @ s_, q @ t_, q @ n_
        n = n + s ** 2 / (2 * SH_R)                                  # выгнут вокруг вертикали
        w = shield_w(t)
        out2 = np.maximum(np.abs(s) - w, np.maximum(t - SH_UP, -SH_DN - t))
        rim = .0040 * smooth(.017 + out2, 0, .004)                   # кайма
        boss = np.sqrt((s - SH_BOSS[0]) ** 2 + (t - SH_BOSS[1]) ** 2 + (n * 1.8 - .002) ** 2) - SH_BOSS[2]
        face = np.maximum(np.maximum(n - SH_T / 2 - rim, -n - SH_T / 2), out2)
        return np.minimum(face, np.maximum(boss, -n))
    r = max(SH_UP, SH_DN, SH_W) + .03
    out['shieldV'], out['shieldT'] = sdf_mesh(shield, c - r, c + r, HH)
    # меч: широкий клинок с долом и тремя зазубринами, гарда, рукоять, навершие под ладонью
    top, b, ex, en, L = Fr['s_top'], Fr['s_b'], Fr['s_x'], Fr['s_n'], float(Fr['s_len'])
    zg = sword_zg()

    def sword(p):
        q = p - top
        a, x, n = q @ b, q @ ex, q @ en
        pom = np.sqrt(x ** 2 + (n / .85) ** 2 + ((a - POM * .8) / .8) ** 2) - POM
        grip = np.maximum(np.hypot(x / 1.15, n) - .0105, np.maximum(POM - a, a - zg))
        guard = np.maximum(np.maximum(np.abs(x) - GUARD, np.abs(n) - .0100 + .003 * smooth(np.abs(x), .02, GUARD)), np.abs(a - zg - .007 - .010 * (np.abs(x) / GUARD) ** 2) - .0085)
        s = (a - zg) / (L - zg)                                      # 0 у гарды, 1 на острие
        w = np.where(s < .82, .0265 - .0050 * s / .82, .0215 * np.clip(1 - s, 0, 1) / .18)
        thick = .0105 * (1 - .25 * np.clip(s, 0, 1))
        blade = np.maximum(np.abs(x) - w, np.abs(n) - thick * (1 - .55 * (np.abs(x) / np.maximum(w, 1e-5)) ** 1.5))
        blade = np.maximum(blade, np.maximum(zg - a, a - L - .004))
        for s0, sg, r0 in NICKS:
            a0 = zg + s0 * (L - zg); w0 = .0265 - .0050 * s0 / .82
            blade = np.maximum(blade, r0 - np.sqrt((x - sg * (w0 + r0 * .35)) ** 2 + ((a - a0) * .8) ** 2))
        return np.minimum(np.minimum(pom, grip), np.minimum(guard, blade))
    P2 = np.array([top - b * .01, top + b * (L + .01)])
    out['swordV'], out['swordT'] = sdf_mesh(sword, P2.min(0) - .075, P2.max(0) + .075, HH)
    # наколенники: выпуклая пластина с ребром посередине, по краю отбортовка; ремень вокруг ноги
    Vs, Ts = [], []
    for side, sx in (('L', -1), ('R', 1)):
        K = B['j_lowerleg01.' + side] + np.array([0, .004, .004])
        fwd = unit(np.array([sx * .14, 1, 0]))
        sidev = np.array([fwd[1], -fwd[0], 0]) * sx

        def knee(p, K=K, fwd=fwd, sidev=sidev):
            q = p - K
            f, s, z = q @ fwd, q @ sidev, q[:, 2]
            e = np.sqrt(((f + .010) / .063) ** 2 + (s / .043) ** 2 + (z / .046) ** 2)
            plate = np.maximum((e - 1) * .043, .020 - f)             # передняя часть широкого яйца: пологая пластина
            keel = np.maximum(np.maximum(np.abs(s) - .0045, (e - 1.07) * .043), .024 - f)
            strap = np.maximum(np.abs(z) - .0080, np.hypot(f + .006, s) - .0490)
            return np.minimum(np.minimum(plate, keel), strap)
        v, t = sdf_mesh(knee, K - .08, K + .08, HH)
        Ts.append(t + sum(len(x) for x in Vs)); Vs.append(v)
    out['kneeV'], out['kneeT'] = np.concatenate(Vs), np.concatenate(Ts)
    return out


def buckle_at(ring):
    """Место пряжки на кольце ремня: спереди, чуть правее середины. Возвращает номер точки кольца."""
    return int(np.argmax(ring[:, 1] - 2.5 * np.abs(ring[:, 0] - .024)))


def belt():
    """Ремень: полоса поверх стёганки, спереди пряжка, свободный конец свисает."""
    Gm = need('gambeson')
    ring = Gm['ring_w']                                              # кольцо стёганки на высоте ремня
    c = ring.mean(0)
    out_ = unit((ring - c) * [1, 1, 0])
    hw, tk = .0140, .0080
    sec = [(-hw, -.004), (-hw, tk - .0015), (-hw + .0015, tk), (hw - .0015, tk), (hw, tk - .0015), (hw, -.004)]
    rings = np.stack([ring + out_ * b_ + np.array([0, 0, 1.]) * a for a, b_ in sec], 1)                    # вдоль круга × по сечению
    V, F = tube(np.transpose(rings, (1, 0, 2)))
    T = outward(V, tris_of(F))
    i0 = buckle_at(ring)
    p0, o0 = ring[i0], out_[i0]
    e1 = np.cross([0, 0, 1.], o0)

    def buckle(p):
        q = p - p0 - o0 * tk
        s, z, a = q @ e1, q[:, 2], q @ o0
        frame = np.maximum(np.abs(np.maximum(np.abs(s) - .012, np.abs(z) - .017)) - .0048, np.abs(a - .002) - .0048)
        tail = np.maximum(np.maximum(np.abs(s + .022) - .0095, np.abs(z + .045) - .042), np.abs(a + .002 - .012 * smooth(-z, .0, .08)) - .0038)
        return np.minimum(frame, tail)
    bv, bt = sdf_mesh(buckle, p0 - .12, p0 + .08, HH)
    V, T = merge([(V, T), (bv, bt)])
    return {'V': V, 'T': T, 'buckle': p0 + o0 * tk}


def high():
    """Тяжёлая модель: все части с нормалями и номером части; у стёганки — номер полосы и высота для простёжки."""
    B, Gm, So, Hd, Bt = need('body'), need('gambeson'), need('soft'), need('hard'), need('belt')
    Hv = Heavy()
    V, F = subdivide(B['V'], [list(f) for f in B['F']], 2)
    Hv.add(V, tris_of(F), PID['skin'])
    Hv.add(Gm['V'], Gm['T'], PID['gamb'], np.stack([Gm['u'], Gm['v']], 1))
    Hv.add(Bt['V'], Bt['T'], PID['belt'])
    for k in ('coif', 'sleeve', 'hose', 'boot'):
        Hv.add(So[k + 'V'], So[k + 'T'], PID[k])
    for k in ('helm', 'shield', 'sword', 'knee'):
        Hv.add(Hd[k + 'V'], Hd[k + 'T'], PID[k])
    Hv.add(*pedestal(PR, PTOP), PID['ped'])
    V, T = np.concatenate(Hv.V), np.concatenate(Hv.T)
    log('тяжёлая модель: треугольников', len(T), 'высота', round(float(V[:, 2].max()), 4), 'радиус', round(float(np.hypot(V[:, 0], V[:, 1]).max()), 4))
    return {'V': V, 'T': T, 'N': np.concatenate(Hv.N), 'par': np.concatenate(Hv.P), 'pid': np.concatenate(Hv.I)}


def chips():
    """Выщербины постамента: середина и размер."""
    return [(np.array([(PR + .002) * np.cos(np.radians(a)), (PR + .002) * np.sin(np.radians(a)), PTOP - z]), r) for a, r, z in ((150, .026, .010), (290, .021, .010), (40, .016, .048))]


# суставы от корня к концам: повернуть и наклонить корпус выше пояса, голова вбок и вверх, плечо и локоть с мечом, плечо и локоть со щитом: плечо поднимает, локоть выпрямляет щит
BONES = ['yaw', 'pitch', 'hy', 'hp', 'a0', 'a1', 'l0', 'l1']


def cut():
    """Тяжёлая модель, разрезанная на тело, правую руку с мечом (1) и левую со щитом (2). Рукава у плеча пустые — туда шары, чтобы под поднятой рукой не было дыры."""
    from scipy.spatial import cKDTree
    H, B = need('high'), need('body')
    c = H['V'][H['T']].mean(1); pid = H['pid']; near = cKDTree(B['V']).query(c, workers=3)[1]
    prt = np.zeros(len(pid), int); extra = []
    v, t = ball(np.zeros(3), .050, HH)
    for k, s, sg, thing in ((1, 'R', 1, 'sword'), (2, 'L', -1, 'shield')):
        prt[(pid == PID[thing]) | ((pid == PID['sleeve']) & (c[:, 0] * sg > 0)) | ((pid == PID['skin']) & ((B['w_arm' + s] + B['w_hand' + s])[near] > .5))] = k
        extra.append((v + B['j_upperarm01.' + s], t, PID['sleeve'], k))
    return split_parts(H, prt, extra)


def solid():
    """Сплошной камень: вся фигура, тело и обе руки порознь; пустоты и узкие щели залиты."""
    S = split_solid(need('cut'), chips())
    g = Grid()
    assert S['d'][:, :, int((HEIGHT + .008 - g.lo[2]) / g.h):].min() > 0, 'над шлемом столбик камня: сетка основы у рта не замкнута (см. shell)'
    return S


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Треугольники — силуэту: шлем, плечи, щит, клинок, кисть;
    место на карте — лицу и переду; постаменту — немного, его низу и задней стороне — ещё меньше."""
    Fr, M, B = need('frames'), marks(), need('body')
    V, T, nb, hid = split_mesh(need('solid'))
    z = V[:, 2]
    face = np.exp(-(np.linalg.norm((V - [0, M['hy1'] - .02, M['eye'] - .02]) / [.055, .05, .065], axis=1)) ** 2)
    hand = np.exp(-(np.linalg.norm((V - Fr['s_top']) / [.06, .06, .06], axis=1)) ** 2)
    helm = smooth(z, M['eye'] - .01, M['eye'] + .02)
    a = (V - Fr['s_top']) @ Fr['s_b']
    blade = (np.linalg.norm(V - Fr['s_top'] - np.outer(a, Fr['s_b']), axis=1) < .07) & (a > -.02) & (z > PTOP + .004)
    q = V - Fr['h_c']
    sh = (np.abs(q @ Fr['h_n'] + (q @ Fr['h_s']) ** 2 / (2 * SH_R)) < SH_T) & (np.abs(q @ Fr['h_s']) < SH_W + .01)
    rim = sh & (np.minimum(np.minimum(shield_w(q @ Fr['h_t']) - np.abs(q @ Fr['h_s']), SH_UP - q @ Fr['h_t']), q @ Fr['h_t'] + SH_DN) < .02)
    shoulder = smooth(np.abs(V[:, 0]), .08, .13) * smooth(z, M['shoulder'] - .09, M['shoulder'] - .05) * (1 - smooth(z, M['shoulder'] + .02, M['shoulder'] + .04))
    knee = sum(np.exp(-(np.linalg.norm((V - B['j_lowerleg01.' + s] - [0, .035, .004]) / [.050, .045, .055], axis=1)) ** 4) for s in 'LR')      # наколенники: вблизи граней не видно
    ped = z < PTOP - .004
    keep = np.clip(.10 - .08 * ped + .55 * knee + .5 * face + .7 * hand + .5 * helm + .45 * blade + .45 * rim + .4 * shoulder, 0, .9)
    front = smooth(V[:, 1], -.05, .05)
    dense = np.where(ped, .42 * (.55 + .45 * front) * np.where(z < .003, .4, 1), 1 + 1.6 * face + .7 * hand + .25 * helm + .25 * (1 - front) + .3 * (sh & ~ped) + .5 * knee)      # спина — главный вид: ей места на карте больше, чем переду
    v, t, uv = decimate_uv(V, T, TRIS, keep * (1 - hid), dense * (1 - .65 * hid), keep_factor=.35, overlap=True)
    return {'V': v, 'T': t, 'UV': uv, 'mov': split_who(V, nb, v, t)}


def gbuf():
    """Места точек карты на тяжёлой модели."""
    return split_places(need('low'), need('cut'), need('solid'), NMAP, PID, MISS)


def arm_coord(P, B):
    """Длина вдоль руки (плечо → локоть → запястье) для каждой точки: по ближайшему из отрезков обеих рук."""
    best, out = np.full(len(P), np.inf), np.zeros(len(P))
    for s in 'LR':
        a, b, c = B['j_upperarm01.' + s], B['j_lowerarm01.' + s], B['j_wrist.' + s]
        l1 = np.linalg.norm(b - a)
        for p0, p1, s0 in ((a, b, 0), (b, c, l1)):
            d = p1 - p0; L_ = np.linalg.norm(d); d = d / L_
            t = np.clip((P - p0) @ d, -.03, L_ + .03)
            r = np.linalg.norm(P - p0 - np.outer(t, d), axis=1)
            m = r < best
            best[m] = r[m]; out[m] = s0 + t[m]
    return out


def leg_angle(P, B):
    """Угол вокруг своей ноги (ось — от бедра к колену) для каждой точки, в оборотах."""
    out = np.zeros(len(P))
    for s, m in (('L', P[:, 0] < 0), ('R', P[:, 0] >= 0)):
        a, b = B['j_upperleg01.' + s], B['j_lowerleg01.' + s]
        ax = unit(b - a); e1 = unit(np.cross(ax, [0, 1, 0])); e2 = np.cross(ax, e1)
        q = P[m] - a
        out[m] = np.arctan2(q @ e2, q @ e1) / (2 * np.pi)
    return out


def mail(P, c, zn):
    """Кольчуга: на оплечье (ниже zn) ряды колец кругами вокруг точки c (середина головы), на капюшоне — по высоте; в соседних рядах кольца сдвинуты
    на полшага. Высота 0…1."""
    q = P - c
    w = smooth(P[:, 2], zn - .006, zn + .006)
    row = (np.linalg.norm(q, axis=1) * (1 - w) + (P[:, 2] - zn + .11) * w) / .0165
    k = np.floor(row)
    u = np.arctan2(q[:, 0], q[:, 1]) * np.maximum(np.hypot(q[:, 0], q[:, 1]), .03) / .0175 + .5 * (k % 2)
    fu, fv = u - np.floor(u) - .5, row - k - .5
    ring = bump(np.hypot(fu, fv * 1.15) - .30, .18)                 # колечко
    return np.maximum(ring, .35 * bump(fv, .5))


def quilt(f):
    """Стёганый валик: f — место поперёк полосы, −½…½. Высота 0…1, у шва круто вниз."""
    return np.sqrt(np.clip(1 - (2 * f) ** 2, 0, 1)) ** .7


def relief(P, pid, par, B, M, Fr, Bt):
    """Резьба по частям: высота (в единицах статуи), доля бронзы, спокойствие камня (1 — гладко, как кожа; 0 — весь мелкий рельеф) и тень под краем оплечья по точкам карты.
    Бронза — только на обруче и гребне шлема, ремне с пряжкой, умбоне и лучах щита, гарде и навершии меча."""
    n = len(P)
    h, br, calm, shade = np.zeros(n), np.zeros(n), np.full(n, .8), np.zeros(n)
    u, v = par[:, 0].astype(float), par[:, 1].astype(float)
    # стёганка: вертикальные валики, по шву стежки; по подолу кант
    m = pid == PID['gamb']
    fu = u[m] - np.floor(u[m]) - .5
    st = .5 + .5 * np.cos(2 * np.pi * v[m] / .012)                   # стежки вдоль шва
    hh = .0040 * quilt(fu) - .0009 * (np.abs(fu) > .42) * st
    hem = smooth(v[m], M['hem'] + .004, M['hem'] + .016)             # у подола валики сходят в кант
    h[m] = hh * hem + .0024 * (1 - hem)
    for part in ('gamb', 'sleeve'):                                 # под зубчатым краем оплечья — глубокая тень: спина делится на шлем, кольчугу и стёганку
        mm = pid == PID[part]
        dz = mantle_hem(P[mm][:, 0], P[mm][:, 1], M) - P[mm][:, 2]
        shade[mm] = smooth(dz, -.004, .004) * (1 - smooth(dz, .004, .022))
    # рукава: поперечные валики
    m = pid == PID['sleeve']
    fs = arm_coord(P[m], B) / .024; fs = fs - np.floor(fs) - .5
    h[m] = .0034 * quilt(fs)
    h -= .0012 * shade
    # чулки: продольные валики вокруг ноги
    m = pid == PID['hose']
    fa = leg_angle(P[m], B) * 10; fa = fa - np.floor(fa) - .5
    h[m] = .0030 * quilt(fa)
    # сапоги: шов отворота и подошва
    m = pid == PID['boot']
    z = P[m][:, 2]
    h[m] = -.0014 * bump(z - (M['boot'] - .031), .0025) - .0012 * bump(z - (PTOP + .010), .002)
    # кольчуга
    m = pid == PID['coif']
    h[m] = .0028 * mail(P[m], np.array([0, M['hyc'], M['eye']]), M['neck'] - .012)
    calm[m] = .95
    # шлем: обруч с заклёпками и гребень в бронзе, заклёпки по краю полей
    m = pid == PID['helm']
    D = helm_dims(M)
    q = P[m] - [0, D['cy'], 0]
    Rm = (D['ax'] + D['ay']) / 2
    rho = np.hypot(q[:, 0] / D['ax'], q[:, 1] / D['ay']); a = np.arctan2(q[:, 0], q[:, 1])
    zz = q[:, 2] - D['zb'] - .006
    band = (np.abs(zz) < .0085) & (rho > .97) & (rho < 1.12)
    ka = 2 * np.pi / 12
    riv = bump(np.hypot(((a / ka + .5) % 1 - .5) * ka * Rm, zz), .0048) * band
    kb = 2 * np.pi / 16
    riv2 = bump(np.hypot(((a / kb) % 1 - .5) * kb * Rm * D['RB'], (rho - D['RB'] + .12) * Rm), .0036) * (q[:, 2] > D['zb'] - .003 - (rho - 1) * Rm * D['slope'])
    h[m] = .0020 * riv + .0014 * riv2 + .0008 * np.maximum(bump(zz - .0068, .0018), bump(zz + .0068, .0018)) * band
    crest = (np.abs(q[:, 0]) < .0062) & (q[:, 2] > D['zb'] + .016) & (rho < .99)
    # сверху пешка — это прежде всего шлем: кромка полей окована, вторая полоса идёт через темя от уха до уха
    lip = smooth(rho, D['RB'] - .135, D['RB'] - .115); arch = bump(q[:, 1], .0115) * (q[:, 2] > D['zb'] + .014) * (rho < .97)
    h[m] += .0024 * lip + .0024 * arch
    br[m] = np.maximum(np.maximum(1.0 * band, .85 * crest), np.maximum(lip, .9 * smooth(arch, .25, .6))); gild = np.zeros(n); gild[m] = br[m]
    # щит: кайма с заклёпками, солнце вокруг умбона — гребни лучей и умбон в бронзе
    m = pid == PID['shield']
    q = P[m] - Fr['h_c']
    s, t, nn = q @ Fr['h_s'], q @ Fr['h_t'], q @ Fr['h_n']
    w = shield_w(t)
    e = np.minimum(np.minimum(w - np.abs(s), SH_UP - t), (t + SH_DN) * .8)
    frontf = nn + s ** 2 / (2 * SH_R) > .004
    rimm = (e < .017) & frontf
    per = np.where(np.abs(s) > w - .017, t, s)
    rv = bump(np.hypot((per / .036 - np.round(per / .036)) * .036, e - .0085), .0042)
    sun = sun_sign(s - SH_BOSS[0], t - SH_BOSS[1], SH_SUN) * frontf * (e > .018)
    bossm = (np.hypot(s - SH_BOSS[0], t - SH_BOSS[1]) < SH_BOSS[2] + .002) & frontf
    h[m] = np.where(bossm, 0, .0032 * sun) + .0016 * rv * rimm
    br[m] = np.maximum(1.0 * bossm, smooth(sun, .35, .6))
    # меч: дол по клинку, гарда и навершие в бронзе
    m = pid == PID['sword']
    q = P[m] - Fr['s_top']
    a, x = q @ Fr['s_b'], q @ Fr['s_x']
    zg, L = sword_zg(), float(Fr['s_len'])
    h[m] = -.0020 * bump(x, .0085) * smooth(a, zg + .025, zg + .04) * (1 - smooth(a, zg + (L - zg) * .66, zg + (L - zg) * .74))
    grip = (a > 2 * POM * .8 + .002) & (a < zg - .002)
    h[m] += .0012 * (.5 + .5 * np.cos(2 * np.pi * a / .0075)) * grip   # обмотка рукояти
    br[m] = 1.0 * ((a < zg + .020) & ~grip)
    # ремень: края валиком, пряжка в бронзе
    m = pid == PID['belt']
    z = P[m][:, 2] - M['waist']
    h[m] = .0010 * np.maximum(bump(z - .010, .003), bump(z + .010, .003))
    plaq = bump(np.hypot(((np.arctan2(P[m][:, 0], P[m][:, 1]) / (2 * np.pi / 18)) % 1 - .5) * .035, z), .0075)       # бляхи по ремню
    h[m] += .0014 * plaq
    br[m] = np.maximum(.75 * (np.abs(z) < .0125), 1.0 * (np.linalg.norm((P[m] - Bt['buckle']) * [1, 1, .8], axis=1) < .024) * (np.abs(z) < .024))
    gold, flats = straps(P, pid, M, h, br, calm, shade); gild = np.maximum(gild, gold)
    calm[pid == PID['skin']] = 1; calm[pid == PID['ped']] = 0
    return h, br, calm, shade, gild, flats


def straps(P, pid, M, h, br, calm, dark):
    """Перевязь от правого плеча к левому бедру и ремень ей навстречу: петли вокруг груди, на спине сходятся под круглой бляхой. Край оплечья — кантом.
    Дополняет высоту, бронзу, спокойствие и тень на месте, возвращает новое золото и место под бляхой."""
    was, low = br.copy(), h.copy()
    m = np.flatnonzero(np.isin(pid, [PID['gamb'], PID['coif']]) & (P[:, 2] < M['neck'] + .012) & (P[:, 2] > M['waist'] - .004))
    x, y, z = P[m].T; ja, jb = jag(P[m], .006); x = x + ja; z = z + jb      # рука резчика: края ремней не по линейке
    # край оплечья — кант в бронзе
    e = z - mantle_hem(x, y, M); c = pid[m] == PID['coif']
    k = bump(e - .0055, .0065) * c; h[m] = np.where(k > 0, .0030 * k, h[m]); br[m] = np.maximum(br[m], .95 * smooth(k, .2, .5))
    A, zc = np.array([.080, .100]), M['shoulder'] - .050            # плечо относительно середины, где ремни сходятся
    n = np.hypot(*A)
    back = y < M['hyc'] - .03
    for sg, half, gold in ((-1, .0135, 0), (1, .0195, 1)):           # перевязь — поверх ремня
        t = (sg * x * A[1] - (z - zc) * A[0]) / n; s = (sg * x * A[0] + (z - zc) * A[1]) / n      # поперёк и вдоль, вверх к плечу
        on = np.abs(t) < half; flat = smooth(half - np.abs(t), 0, .002)
        rail = bump(np.abs(t) - half + .0052, .0054)
        stud = bump(np.hypot((s / .034 - np.round(s / .034)) * .034, t), .0058) * on
        hh = .0042 * flat + .0022 * (rail * gold + stud)
        h[m] = np.where(on, hh, h[m]) - .0016 * bump(np.abs(t) - half - .002, .003) * ~on
        br[m] = np.where(on, np.maximum(gold * smooth(rail, .3, .6), smooth(stud, .3, .6)), br[m])
        dark[m] = np.where(on, np.maximum(1 - br[m], 0), dark[m]); calm[m] = np.where(on, .9, calm[m])
        if gold:                                                    # пряжка на лопатке
            u, v = np.abs(t), np.abs(s - .078); q = np.maximum(u - .0265, v - .0200)
            frame = back & (q < 0) & (q > -.0070); tongue = back & (u < .0032) & (v < .0165)
            on = frame | tongue
            h[m] = np.where(on, .0085, h[m]); br[m] = np.where(on, 1., br[m]); dark[m] = np.where(on, 0, dark[m])
    rho = np.hypot(x, z - zc)                                       # бляха: кольцо, поле, середина
    on = back & (rho < .0400); ring = bump(rho - .0320, .0078); mid = bump(rho, .0165)
    h[m] = np.where(on, .0060 + .0040 * np.maximum(ring, mid), h[m]); br[m] = np.where(on, np.maximum(smooth(ring, .2, .5), smooth(mid, .2, .5)), br[m])
    dark[m] = np.where(on, 1 - br[m], dark[m])
    w = np.zeros((3, len(P))); w[0, m], w[1, m], w[2, m] = back * smooth(.046 - rho, 0, .006), x, z      # под бляхой край оплечья сглажен
    return br * (br > was), [(*w, h - low)]


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G, B, M = need('gbuf'), need('body'), marks()
    pid = G['pid']; P = G['P'].astype(np.float64)
    h, br, calm, shade, gild, flats = relief(P, pid, G['par'], B, M, need('frames'), need('belt'))
    skin = pid == PID['skin']
    Mp = bake_maps(iron(G, flats, .9), need('solid')['d'], h, br, calm, lone=need('solid')['body'], ped=pid == PID['ped'], skin=skin, bright=np.zeros(len(pid), bool), hair=pid == PID['coif'],
                     worn=[pid == PID['gamb'], pid == PID['shield']], face=skin & (P[:, 2] > M['neck'] + .02), seed=17, signs=flats[0][3])
    mask, hit = G['mask'], G['hit']; d = Mp['d'].astype(np.float32)

    def put(ch, fn):
        a = np.zeros(mask.shape, np.float32); a[mask] = fn(d[..., ch][mask])
        d[..., ch] = spread(a, mask)
    put(0, lambda r: r * (1 - .5 * shade * hit))                    # тень под краем оплечья — прямо в карту тени
    near = (pid == PID['coif']) & (P[:, 1] > M['hyc'] - .01) & (P[:, 2] > M['neck'] - .01)
    put(2, lambda e: np.where(near & (e > 127.5), 127.5 + (e - 127.5) * .2, e))       # кольчуга вокруг лица: стёртые рёбра колец не белеют, иначе это борода
    return tint({'n': Mp['n'], 'd': np.round(d).astype(np.uint8)}, G, (flats[0][0] * shade - gild) * hit, flats, keep=.25, deep=.24)


def grow(P):
    """Воина — крупнее от площадки постамента, сам постамент не трогаем; подошвы переходят плавно."""
    k = 1 + (GROW - 1) * smooth(P[:, 2], PTOP, PTOP + .03)
    return np.stack([P[:, 0] * k, P[:, 1] * k, PTOP + (P[:, 2] - PTOP) * k], 1)


def weights(P, k):
    """Веса вершин части k по суставам BONES. Корпус поворачивается над ремнём, голова — над оплечьем; ниже локтя рука идёт ещё и за локтем.
    Оплечье кольчуги на плече наполовину идёт за рукой, как наплечник: иначе рука прошла бы сквозь него."""
    B, M = need('body'), marks(); w = np.zeros((len(P), len(BONES))); z = P[:, 2]
    w[:, :2] = 1 if k else smooth(z, M['waist'] + .012, M['waist'] + .080)[:, None]
    if not k:
        w[:, 2:4] = smooth(z, M['neck'] - .025, M['neck'] + .011)[:, None]
    for n, s, sg in ((1, 'R', 1), (2, 'L', -1)):
        C, E, W = (B[f'j_{b}.{s}'] for b in ('upperarm01', 'lowerarm01', 'wrist')); i = 2 + 2 * n
        if k == n:
            w[:, i] = 1; w[:, i + 1] = smooth((P - E) @ unit(unit(W - E) + unit(E - C)), -.028, .028)
            if k == 2:                                                   # щит каменный: весь идёт за предплечьем и у локтя не гнётся
                F = need('frames'); q = P - F['h_c']; a = q @ F['h_s']; back = -(q @ F['h_n'] + a ** 2 / (2 * SH_R)) - SH_T / 2
                w[:, i + 1] = np.maximum(w[:, i + 1], (1 - smooth(back, .0, .006)) * (back > -SH_T - .012) * (np.abs(a) < SH_W + .008) * (np.abs(q @ F['h_t'] - (SH_UP - SH_DN) / 2) < (SH_UP + SH_DN) / 2 + .008))
        elif not k:
            x = P[:, 0] * sg; c = C[0] * sg
            w[:, i] = .7 * smooth(x, c - .055, c + .010) * smooth(z - mantle_hem(P[:, 0], P[:, 1], M), -.012, .004) * (1 - smooth(z, C[2] + .035, C[2] + .055))       # поля шлема стоят
    return w


def pack_():
    """Файлы для сайта: models/pawn.bin с обломками и моделью для тени и две карты."""
    L, S, B, Fr, M = need('low'), need('solid'), need('body'), need('frames'), marks(); D = helm_dims(M)
    at = lambda s: Fr['s_top'] + Fr['s_b'] * float(Fr['s_len']) * s
    x, up = (1, 0, 0), (0, 0, 1); R = (D['ax'] + D['ay']) / 2 * D['RB']
    dust = [np.array([np.sin(t) * R, D['cy'] + np.cos(t) * R, D['zb'] - .02]) for t in np.arange(8) / 8 * 2 * np.pi]
    dust += [B['j_upperarm01.' + s] + [0, 0, .055] for s in 'LR'] + [Fr['h_c'] + Fr['h_t'] * SH_UP + Fr['h_s'] * q for q in (-.08, 0, .08)]
    return write_statue(NAME, L, need('bake'), S['d'], DMAP, SHARDS, shadow=SHADOW, warp=grow, arm={'mov': L['mov'], 'S': [S[field_name(k)] for k in range(3)], 'shards': [9, 3, 3], 'tris': [880, 330, 300],
                        'weights': weights, 'names': BONES, 'joints': [(0, -.01, M['waist'] + .03), (0, -.01, M['waist'] + .03), (0, M['hyc'], M['neck']), (0, M['hyc'], M['neck']),
                                                                       B['j_upperarm01.R'], B['j_lowerarm01.R'], B['j_upperarm01.L'], B['j_lowerarm01.L']],
                        'axes': [up, x, up, x, x, x, x, x], 'tips': [(at(s), .030) for s in (.78, .92, .62, .46, .30)], 'tipw': [1, 1, 0, 0, 1, 1, 0, 0],
                        'eyes': [(B['j_eye.' + s] + [0, .012, -.001], .0088) for s in 'LR'], 'shed': dust})


MAKE = {'body': body, 'bodygrid': bodygrid, 'gambeson': gambeson, 'soft': soft, 'frames': frames, 'hard': hard, 'belt': belt, 'high': high, 'cut': cut, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_, 'maps': lambda: write_maps(NAME, need('bake'), DMAP)}
DEPS = {'bodygrid': ['body'], 'gambeson': ['bodygrid'], 'soft': ['gambeson'], 'frames': ['body'], 'hard': ['frames'], 'belt': ['gambeson'], 'high': ['soft', 'hard', 'belt'], 'cut': ['high'], 'solid': ['cut'], 'low': ['solid'],
        'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake'], 'maps': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)
COL = np.array([(.62, .58, .54), (.45, .47, .52), (.50, .52, .58), (.47, .50, .57), (.5, .4, .3), (.40, .43, .5), (.5, .53, .6), (.52, .5, .46), (.6, .6, .65), (.5, .5, .55), (.36, .33, .3), (.4, .42, .46)])


def show(what):
    t = WORK / 't'; t.mkdir(parents=True, exist_ok=True)
    c = (0, 0, .59)
    if what == 'body':
        B = need('body'); V, F = B['V'], B['F']
        render([(V, F)], t / 'body.png', views=((0, 5), (90, 5), (180, 5), (0, 60)), size=(500, 700), center=c, span=1.0)
    if what in ('gambeson', 'soft', 'hard', 'belt', 'high'):
        Hm = need('high')
        P = [(Hm['V'], Hm['T'][Hm['pid'] == i], tuple(COL[i])) for i in range(len(COL)) if (Hm['pid'] == i).any()]
        render(P, t / 'high.png', views=((0, 5), (40, 8), (90, 5), (180, 5), (-90, 5)), size=(560, 800), center=c, span=1.0, samples=24)
        render(P, t / 'high-top.png', views=((0, 40), (180, 40), (0, 5), (35, 5)), size=(560, 560), center=(0, 0, .90), span=.44, samples=24)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], t / 'low.png', views=((0, 5), (40, 8), (180, 5), (180, 40)), size=(560, 800), center=c, span=1.0, flat=True)
    if what == 'pack':                                              # силуэт лёгкой модели — так фигура читается издали
        L = need('low')
        (WORK / 'accept').mkdir(parents=True, exist_ok=True)
        render([(L['V'], L['T'])], WORK / 'accept/silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5), (180, 40)), size=(400, 560), center=(0, 0, .54), span=1.12, black=True, samples=4)


if __name__ == '__main__':
    assert MPFB or 'body' not in FORCE, 'нужен путь к данным основы: --mpfb ПУТЬ/mpfb2/src/mpfb/data'
    for a in ARGS or ['pack']:
        need(a)
        if '--show' in sys.argv:
            show(a)
