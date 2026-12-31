"""Ладья: рыцарь-башня. Низ — круглая крепостная башня с воротами, пояс — карниз с зубцами, верх — великан в латах: глухой шлем с зубчатой короной,
круглые наплечники внахлёст, перед собой щит с солнцем, в правой руке булава головой вниз. Всё твёрдое, поэтому вся форма — формулы (поля расстояний).
  python tools/statues/rook.py [шаг …]
Шаги: parts high solid low gbuf bake pack. Без шагов — всё по порядку; готовое берётся из .work/cache.
--draft — грубая сетка для примерки, --show — снимки шага в .work/t, --only — не пересчитывать то, что от шага зависит, --look — только показать готовое."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import numpy as np
from common import *

NAME = 'rook'
HEIGHT = 1.32                      # высота статуи с постаментом
PR, PTOP = .37, .19                # постамент
TRIS = 14000                       # треугольников в лёгкой модели
SHADOW = 2000                      # и в модели для тени
SHARDS = 24
MISS = (.08, .03)                  # наибольшая доля промахов запекания: у одной части и по всей карте
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
FORCE = set() if '--look' in sys.argv else set(ARGS)
FINE = '--draft' not in sys.argv
NMAP, DMAP = (1536, 960) if FINE else (1024, 640)      # стороны карт: нормали; тень, бронза и рёбра
HB = .002 if FINE else .004        # шаг решётки крупных частей (башня, торс, щит)
HH = .0015 if FINE else .003       # шаг мелких (шлем, руки, булава)
# подвижные части — отдельные замкнутые поверхности: 0 — башня, 1 — правая рука с булавой, 2 — торс, 3 — шлем, 4 — левая рука со щитом
PART = {'tower': 0, 'ped': 0, 'paulR': 1, 'armR': 1, 'mace': 1, 'torso': 2, 'helm': 3, 'paulL': 4, 'armL': 4, 'shield': 4}
# суставы от корня к концам: приподняться, повернуть торс, откинуться, голова вбок и вверх, плечо и локоть с булавой, рука со щитом
BONES = ['rise', 'yaw', 'pitch', 'hy', 'hp', 'a0', 'a1', 'l0']
PID = {'tower': 0, 'plate': 1, 'arm': 2, 'pauldron': 3, 'helm': 4, 'shield': 5, 'mace': 6, 'ped': 7}
TAU = 2 * np.pi

# башня: цоколь, стена сужается кверху, карниз на кронштейнах, парапет, зубцы
Z_PL, Z_W1, Z_PAR, Z_FLOOR, Z_MER = .232, .555, .600, .640, .690
R_PL, R_W0, R_W1, R_PAR, T_PAR = .332, .300, .228, .282, .048
N_MER, W_MER = 10, .100            # зубцов по кругу и ширина зубца
COURSES = 5                        # рядов кладки на стене
GATE_W, GATE_S, GATE_D = .058, .085, .028       # ворота: полуширина, высота до пят арки, глубина ниши
SLITS = (62, -62, 122, -122)       # бойницы: углы от переда, градусы
SLIT_Z, SLIT_H, SLIT_W = .415, .052, .009
# торс: грудь шире карниза башни, плечи, ворот — полуширина и полуглубина по высоте
TZ = [.58, .64, .69, .75, .86, .93, .985, 1.03, 1.075]
TA = [.200, .205, .215, .240, .290, .302, .290, .215, .150]
TB = [.180, .185, .190, .195, .200, .200, .194, .172, .145]
Z_PLATE, LAME = .855, .055         # кромка кирасы; ниже — три полосы внахлёст до карниза
Z_NECK = 1.030                     # низ ворота (горжета)
# шлем: круглый купол, забрало клином, назатыльник; на куполе корона из зубцов
H_C = np.array([0, .025, 1.150])   # середина купола: голова подана вперёд и посажена в ворот
H_R = (.128, .135, .125)           # полуоси купола
CR_IN, CR_OUT, CR_Z0, CR_Z1, CR_N, CR_W = .088, .128, 1.200, 1.238, 6, .078      # корона: кольцо (обод) и зубцы на нём
SLIT = H_C[2] + .010               # высота смотровой щели
# руки: плечо, локоть, запястье, кулак (правая +x — с булавой, левая за щитом)
ARM = {1: [np.array(v) for v in ((.305, -.005, .962), (.372, -.020, .785), (.374, .060, .672), (.378, .085, .612))],
       -1: [np.array(v) for v in ((-.305, -.005, .962), (-.360, .100, .870), (-.205, .186, .998), (-.128, .208, 1.012))]}
FIST = {1: (.064, .064, .066), -1: (.068, .040, .030)}       # правая сжимает рукоять, левая лежит на верхнем крае щита
FX, FL = -.172, (.044, .054, .056, .048)                     # пальцы левой: место первого и длина концов
P_R0, P_H0 = .150, .105            # наплечник: радиус и высота купола
P_S, P_RS = (.025, .075, .120, .160), (.150, .137, .121, .105)      # купол и три полосы вдоль оси руки: где кончаются и с какого радиуса начинаются
# булава: рукоять от кулака вниз, голова с перьями висит у самой стены, не касаясь её: рука с булавой поднимается для удара
M_TOP, M_HEAD = np.array([.378, .085, .695]), np.array([.374, .098, .338])
M_R, M_HL, M_N = .078, .076, 6     # голова: радиус по перьям, полудлина, перьев
# щит: стоит на зубцах карниза перед грудью, верхом откинут к груди
S_C = np.array([-.030, .2515, .860])
S_T = unit(np.array([0, -.138, 1.])); S_N = unit(np.array([0, 1., .138])); S_S = np.array([1., 0, 0])
SH_W, SH_UP, SH_DN, SH_R, SH_T = .165, .120, .171, .38, .030      # полуширина, верх и низ от середины, радиус выгиба, толщина
SH_BOSS, SH_SUN = (.0, -.012, .040), .106      # умбон: место (вбок, вверх) и радиус; длина луча солнца


# ---------- формы ----------
def th_of(x, y):
    """Угол вокруг оси башни: 0 — перед (+y), плюс — к правой руке (+x)."""
    return np.arctan2(x, y)


def cell(t):
    """Место в ячейке: −½…½ от её середины."""
    return (t + .5) % 1 - .5


def cap(p, a, b, ra, rb):
    """Сужающаяся трубка с круглыми концами от a к b."""
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)


def ell(p, c, r):
    r = np.asarray(r, float)
    return (np.linalg.norm((p - c) / r, axis=1) - 1) * r.min()


def wall_r(z):
    return R_W0 + (R_W1 - R_W0) * (z - Z_PL) / (Z_W1 - Z_PL)


def gate_arch(x, z):
    """Проём ворот на развёртке стены: меньше нуля — в проёме."""
    zs = Z_PL + GATE_S
    return np.maximum(np.where(z > zs, np.hypot(x, z - zs), np.abs(x)) - GATE_W, Z_PL - z)


def blocks(th, z, r):
    """Раскладка камней стены: номер камня в ряду, номер ряда, расстояние до шва. Камни разной ширины, ряды со сдвигом."""
    ch = (Z_W1 - Z_PL) / COURSES
    kz = np.floor((z - Z_PL) / ch); fz = (z - Z_PL) / ch - kz - .5
    nb = 9
    u = th / TAU * nb + .37 * kz + rnd(kz, 5) * .4
    u = u + .16 * np.sin(TAU * u / 3 + 1.7 * kz)
    ku = np.floor(u); fu = u - ku - .5
    return ku % nb, kz, np.minimum((.5 - np.abs(fu)) * TAU * r / nb, (.5 - np.abs(fz)) * ch)


def tower(p):
    x, y, z = p.T
    r = np.hypot(x, y); th = th_of(x, y)
    prof = np.interp(z, [PTOP - .03, Z_PL - .008, Z_PL, Z_W1, Z_W1 + .028, Z_PAR, Z_FLOOR], [R_PL, R_PL, R_W0, R_W1, R_W1 + .016, R_PAR, R_PAR])
    ku, kz, dj = blocks(th, z, R_W0)
    prof = prof + .0050 * (rnd(ku, kz, 11) > .90) * smooth(dj, .002, .015) * (z > Z_PL) * (z < Z_W1)       # несколько камней выдвинуты из стены
    d = np.maximum(np.maximum(r - prof, z - Z_FLOOR), PTOP - .03 - z)
    a2 = gate_arch(x, z)
    front = y > 0
    niche = np.maximum(np.maximum(a2, wall_r(z) - GATE_D - r), -y)                       # ниша ворот
    d = np.maximum(d, -niche)
    frame = np.maximum(np.maximum(np.maximum(a2 - .024, -a2), r - wall_r(z) - .011), np.maximum(-y, Z_PL - z))      # наличник арки выступает из стены
    d = np.minimum(d, np.where(front, frame, 1))
    for a in SLITS:                                                                  # бойницы
        t = np.radians(a)
        side = x * np.cos(t) - y * np.sin(t); out = x * np.sin(t) + y * np.cos(t)
        slit = np.maximum(np.maximum(np.abs(side) - SLIT_W, np.abs(z - SLIT_Z) - SLIT_H), np.maximum(wall_r(z) - .024 - r, -out))
        d = np.maximum(d, -slit)
    mer = np.maximum(np.maximum(np.abs(cell(th / TAU * N_MER)) * TAU / N_MER * r - W_MER / 2, np.maximum(r - R_PAR, R_PAR - T_PAR - r)), np.maximum(z - Z_MER, Z_FLOOR - .02 - z))
    return np.minimum(d, mer)


_TA, _TB = None, None


def torso_ab(z):
    global _TA, _TB
    if _TA is None:
        from scipy.interpolate import PchipInterpolator
        _TA, _TB = PchipInterpolator(TZ, TA), PchipInterpolator(TZ, TB)
    zc = np.clip(z, TZ[0], TZ[-1])
    saw = np.where((z < Z_PLATE) & (z > Z_PLATE - 3 * LAME), .010 * ((Z_PLATE - z) / LAME % 1) - .002, 0)       # полосы: верхняя перекрывает нижнюю
    saw = saw + np.where(z >= Z_PLATE, .008 * np.clip(1 - (z - Z_PLATE) / .03, 0, 1), 0)                      # кромка кирасы над верхней полосой
    return _TA(zc) + saw, _TB(zc) + saw


def torso_rho(x, y, z):
    """Торс: 1 — на поверхности. Спереди по середине груди киль, на спине выступают лопатки."""
    a, b = torso_ab(z)
    keel = 1 + .07 * np.exp(-(x / .06) ** 2) * smooth(z, Z_PLATE, Z_PLATE + .05) * (1 - smooth(z, .96, 1.01)) * (y > 0)
    blade = 1 + .07 * np.exp(-(((np.abs(x) - .135) / .075) ** 2 + ((z - .935) / .060) ** 2)) * (y < 0)
    n = 2.6
    return (np.abs(x / a) ** n + np.abs(y / (b * keel * blade)) ** n) ** (1 / n), np.minimum(a, b)


def torso(p):
    x, y, z = p.T
    rho, m = torso_rho(x, y, z)
    d = np.maximum((rho - 1) * m, np.maximum(TZ[0] - z, z - TZ[-1]))
    collar = np.maximum(np.hypot(x, (y - .012) / .96) - (.150 + .010 * (Z_NECK + .045 - z) / .045), np.maximum(z - Z_NECK - .045, Z_NECK - z))      # горжет: воротник раструбом вниз
    return np.minimum(d, collar)


def smax(a, b, k):
    """Пересечение со скруглённым ребром."""
    h = np.clip(.5 - .5 * (b - a) / k, 0, 1)
    return a + (b - a) * (1 - h) + k * h * (1 - h)


def helm(p):
    """Купол, забрало клином (две линзы, сходятся в горизонтальное ребро), назатыльник раструбом, оси забрала у висков; на куполе — корона."""
    q = p - H_C; x, y, z = q.T
    d = ell(p, H_C + [0, 0, .010], H_R)
    va = ell(p, H_C + [0, .032, .045], (.131, .112, .160)); vb = ell(p, H_C + [0, .032, -.080], (.131, .112, .160))
    d = np.minimum(d, smax(smax(va, vb, .006), .019 - y, .008))                        # забрало
    t = np.clip((-.085 - z) / .060, 0, 1)
    d = np.minimum(d, np.maximum(np.hypot(x, y / 1.05) - (.104 + .026 * t), np.maximum(z + .080, -.150 - z)))      # назатыльник
    for sg in (-1, 1):
        d = np.minimum(d, ell(p, H_C + [sg * .121, .020, -.012], (.013, .027, .027)))  # оси забрала
    slit = np.maximum(np.maximum(np.abs(p[:, 2] - SLIT) - .0065, .048 - y), np.abs(x) - .085)       # смотровая щель
    d = np.maximum(d, -np.maximum(slit, -(d + .012)))
    r = np.hypot(x, y); th = th_of(x, y); zz = p[:, 2]
    ring = np.maximum(np.maximum(r - CR_OUT, CR_IN - r), np.maximum(CR_Z0 - zz, zz - CR_Z1))                          # обод короны
    mer = np.maximum(np.maximum(np.abs(cell(th / TAU * CR_N)) * TAU / CR_N * r - CR_W / 2, np.maximum(r - CR_OUT, CR_IN - r)), np.maximum(zz - (HEIGHT - .002), CR_Z1 - .01 - zz))
    return np.minimum(d, np.minimum(ring, mer))


def paul_axis(s):
    return ARM[s][0], unit(np.array([s * .10, 0, -1.]))


def paul_r(t):
    """Наплечник — тело вращения вокруг оси руки: купол и полосы, каждая уходит под верхнюю."""
    t = np.asarray(t, float)
    k = np.clip(np.searchsorted(P_S, t), 0, len(P_S) - 1)
    return np.array(P_RS)[k] - .10 * (t - np.array((0,) + P_S[:-1])[k])


def pauldron(s):
    C, a = paul_axis(s)

    def f(p):
        q = p - C; t = q @ a; rad = np.linalg.norm(q - t[:, None] * a, axis=1)
        return np.where(t < 0, (np.hypot(rad / P_R0, t / P_H0) - 1) * P_H0, np.maximum(rad - paul_r(t), t - P_S[-1]))      # купол приплюснут
    return f


def arm(s):
    C, E, W, F = ARM[s]
    _, a = paul_axis(s)
    u = unit(E - W)

    def f(p):
        d = cap(p, C + a * .10, E, .084, .076)                                         # плечо
        d = np.minimum(d, np.linalg.norm(p - E, axis=1) - .082)                        # налокотник
        d = np.minimum(d, ell(p, E + [s * (.062 if s > 0 else .055), 0, 0], (.016, .066, .066) if s > 0 else (.016, .058, .058)))      # и его крыло
        d = np.minimum(d, cap(p, E, W, .074, .066))                                    # наруч
        q = p - W; t = q @ u; rad = np.linalg.norm(q - t[:, None] * u, axis=1)
        d = np.minimum(d, np.maximum(rad - (.070 + .022 * t / .065), np.maximum(t - .065, -t - .012)))      # крага рукавицы раструбом
        if s > 0:
            return np.minimum(d, ell(p, F, FIST[s]))                                    # кулак
        d = np.minimum(d, ell(p, F, FIST[s]))                                          # тыльная сторона кисти: лежит на верхнем крае щита
        for i in range(4):                                                             # пальцы перекинуты через край и прижаты к щиту спереди
            x = FX + .0295 * i; k = FL[i]
            d = np.minimum(d, cap(p, np.array([x, .222, 1.010]), np.array([x + .001, .257, .994]), .0175, .0165))
            d = np.minimum(d, cap(p, np.array([x + .001, .257, .994]), np.array([x + .003, .259, .994 - k]), .0165, .0145))
        return np.minimum(d, cap(p, np.array([-.088, .206, 1.004]), np.array([-.040, .222, .996]), .0180, .0150))      # большой палец — вдоль края
    return f


def mace(p):
    ax = unit(M_HEAD - M_TOP); L = np.linalg.norm(M_HEAD - M_TOP)
    q = p - M_TOP; t = q @ ax; w = q - t[:, None] * ax; rad = np.linalg.norm(w, axis=1)
    d = np.maximum(rad - .023, np.maximum(-t, t - L))                                 # рукоять
    d = np.minimum(d, np.linalg.norm(q, axis=1) - .030)                                # навершие над кулаком
    tt = t - L                                                                         # от середины головы
    d = np.minimum(d, np.maximum(rad - .033, np.abs(tt + M_HL + .012) - .010))         # кольцо над головой
    core = (np.hypot(rad / .052, tt / (M_HL * .95)) - 1) * .052
    e1 = unit(np.cross(ax, [0, 1, 0])); e2 = np.cross(ax, e1)
    phi = np.arctan2(w @ e1, w @ e2)
    fl = np.maximum(np.abs(cell(phi / TAU * M_N)) * TAU / M_N * rad - .0125, rad - M_R * (1 - np.clip(np.abs(tt) / M_HL, 0, 1) ** 1.7))       # перья
    fl = np.maximum(fl, np.abs(tt) - M_HL)
    return np.minimum(d, np.minimum(core, fl))


def shield_w(v):
    """Полуширина щита по высоте: верх прямой, книзу сужается до плоского основания — на нём щит стоит."""
    return SH_W - .080 * smooth(-.02 - v, 0, .165) ** 1.2


def shield_uvw(p):
    q = p - S_C
    u = q @ S_S; v = q @ S_T
    return u, v, q @ S_N + u * u / (2 * SH_R)


def shield(p):
    u, v, w = shield_uvw(p)
    e = np.minimum(shield_w(v) - np.abs(u), np.minimum(SH_UP - v, v + SH_DN))          # до края, внутрь плюс
    d = np.maximum(np.abs(w) - SH_T / 2, -e)
    rim = np.maximum(np.abs(w - SH_T / 2) - .0065, np.maximum(-e, e - .022))           # кайма
    boss = (np.sqrt(((u - SH_BOSS[0]) / SH_BOSS[2]) ** 2 + ((v - SH_BOSS[1]) / SH_BOSS[2]) ** 2 + ((w - SH_T / 2 + .004) / .030) ** 2) - 1) * .030
    return np.minimum(d, np.minimum(rim, boss))


def box_of(pts, pad):
    pts = np.asarray(pts, float)
    return pts.min(0) - pad, pts.max(0) + pad


def parts():
    """Части тяжёлой модели — поверхности своих формул."""
    out = {}

    def put(k, fn, lo, hi, h):
        V, T = sdf_mesh(fn, lo, hi, h)
        assert len(T) and V.min(0).min() > -1 and (V.min(0) > np.array(lo) + h * .5).all() and (V.max(0) < np.array(hi) - h * .5).all(), k + ': поверхность упёрлась в край решётки'
        out[k + 'V'], out[k + 'T'] = V, T
        log(k, 'треугольников', len(T))
    put('tower', tower, (-.34, -.34, PTOP - .04), (.34, .34, Z_MER + .01), HB)
    put('torso', torso, (-.34, -.27, TZ[0] - .01), (.34, .27, TZ[-1] + .012), HB)
    put('helm', helm, (-.16, H_C[1] - .16, .985), (.16, H_C[1] + .19, HEIGHT + .006), HH)
    for s, n in ((1, 'R'), (-1, 'L')):
        C, a = paul_axis(s)
        put('paul' + n, pauldron(s), *box_of([C - P_R0, C + P_R0, C + a * P_S[-1] - .12, C + a * P_S[-1] + .12], .012), HH)
        put('arm' + n, arm(s), *box_of(ARM[s], .11), HH)
    put('mace', mace, *box_of([M_TOP, M_HEAD], .10), HH)
    put('shield', shield, (S_C[0] - SH_W - .02, .15, .66), (S_C[0] + SH_W + .02, .34, 1.02), HB)
    return out


def high():
    """Тяжёлая модель: все части с нормалями и номером части."""
    Pt = need('parts')
    Hv = Heavy()
    for k, name in (('tower', 'tower'), ('torso', 'plate'), ('helm', 'helm'), ('paulR', 'pauldron'), ('paulL', 'pauldron'), ('armR', 'arm'), ('armL', 'arm'), ('mace', 'mace'), ('shield', 'shield')):
        Hv.add(Pt[k + 'V'], Pt[k + 'T'], PID[name])
    Hv.add(*pedestal(PR, PTOP), PID['ped'])
    mov = np.concatenate([np.full(len(t), PART[k]) for k, t in zip(('tower', 'torso', 'helm', 'paulR', 'paulL', 'armR', 'armL', 'mace', 'shield', 'ped'), Hv.T)])
    V, T = np.concatenate(Hv.V), np.concatenate(Hv.T)
    log('тяжёлая модель: треугольников', len(T), 'высота', round(float(V[:, 2].max()), 4), 'радиус', round(float(np.hypot(V[:, 0], V[:, 1]).max()), 4))
    return {'V': V, 'T': T, 'N': np.concatenate(Hv.N), 'par': np.concatenate(Hv.P), 'pid': np.concatenate(Hv.I), 'mov': mov}


def chips():
    """Выщербины: кромка постамента и по углу у двух зубцов — отбитый угол, а не круглая ямка."""
    c = [(np.array([(PR + .002) * np.cos(np.radians(a)), (PR + .002) * np.sin(np.radians(a)), PTOP - z]), r) for a, r, z in ((150, .030, .012), (300, .024, .012), (35, .018, .135))]
    t = np.radians(-144 + 14)                                        # угол зубца сзади слева
    c.append((np.array([np.sin(t) * (R_PAR + .004), np.cos(t) * (R_PAR + .004), Z_MER + .004]), .026))
    return c


def solid():
    """Сплошной камень: вся фигура, все подвижные части порознь."""
    S = split_solid(need('high'), chips()); g = Grid()
    assert S['d'][:, :, int((HEIGHT + .008 - g.lo[2]) / g.h):].min() > 0, 'над шлемом столбик камня'
    return S


def low():
    """Лёгкая модель: поверхность сплошного камня, упрощённая до бюджета, с развёрткой. Треугольники — зубцам короны и карниза, наплечникам, кромке щита,
    булаве и рукавицам; место на карте — спине и верху (их видит игрок), постаменту — немного."""
    V, T, nb, hid = split_mesh(need('solid'))
    x, y, z = V.T
    r = np.hypot(x, y)
    crown = smooth(z, CR_Z0 - .012, CR_Z0 + .01) * (np.hypot(x, y - H_C[1]) > CR_IN - .012)
    mer = smooth(z, Z_FLOOR - .015, Z_FLOOR + .005) * (1 - smooth(z, Z_MER + .005, Z_MER + .02)) * smooth(r, R_PAR - T_PAR - .01, R_PAR - T_PAR + .005)
    u, v, w = shield_uvw(V)
    e = np.minimum(shield_w(v) - np.abs(u), np.minimum(SH_UP - v, v + SH_DN))
    sh = (np.abs(w) < SH_T) & (e > -.01)
    rim = sh & (e < .03)
    mc = mace(V) < .012
    hands = np.minimum(np.linalg.norm(V - ARM[1][3], axis=1), np.linalg.norm(V - ARM[-1][3], axis=1)) < .085
    pl = np.minimum(pauldron(1)(V), pauldron(-1)(V)) < .008
    helm_ = (z > Z_NECK + .03) & (np.hypot(x, y - H_C[1]) < .17) & ~(crown > .5)
    ped = z < PTOP - .004
    keep = np.clip(.10 - .08 * ped + .6 * crown + .5 * mer + .4 * rim + .5 * mc + .4 * hands + .3 * pl + .25 * helm_, 0, .9)
    back = 1 - smooth(y, -.05, .05)
    up = smooth(z, .60, .75)
    dense = np.where(ped, .40 * np.where(z < .003, .4, 1), 1 + .30 * back + .25 * up + .5 * helm_ + .4 * (crown > .5) + .3 * (sh & (w > 0)))
    keep, dense = keep * (1 - hid), dense * (1 - .65 * hid)
    v_, t_, uv = decimate_uv(V, T, TRIS, keep, dense, keep_factor=.35, overlap=True)
    return {'V': v_, 'T': t_, 'UV': uv, 'mov': split_who(V, nb, v_, t_)}


def gbuf():
    """Места точек карты на тяжёлой модели."""
    return split_places(need('low'), need('high'), need('solid'), NMAP, PID, MISS)


# ---------- резьба ----------
def rnd(i, j, seed=0):
    """Случайное 0…1 по целым номерам."""
    h = (np.asarray(i, np.int64) * 374761393 + np.asarray(j, np.int64) * 668265263 + seed * 1274126177) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffff) / 65535.


def rivets(a, b, r):
    """Заклёпка в ячейке: a, b — расстояния от её середины (в единицах статуи), r — радиус. Высота 0…1."""
    return bump(np.hypot(a, b), r)


def masonry(th, z, r):
    """Кладка стены: высота камня и глубина швов."""
    ku, kz, dj = blocks(th, z, r)
    stone = (rnd(ku, kz, 3) - .5) * .0030 + .0022 * smooth(dj, 0, .018)           # каждый камень чуть выше или ниже соседа, грани завалены
    return np.where(dj < .0085, -.0034 * (1 - smooth(dj, .0010, .0085)) + stone * smooth(dj, .002, .0085), stone), dj


def relief(P, pid):
    """Резьба по частям: высота (в единицах статуи), доля бронзы, спокойствие камня (1 — гладко, полированная пластина; 0 — весь мелкий рельеф)
    и добавочная тень (ниши, щели) по точкам карты."""
    n = len(P)
    h, br, calm, shade = np.zeros(n), np.zeros(n), np.full(n, .85), np.zeros(n)
    x, y, z = P.T
    r = np.hypot(x, y); th = th_of(x, y)
    # башня: цоколь, кладка, кронштейны карниза, парапет и зубцы; ворота с решёткой
    m = pid == PID['tower']
    calm[m] = .25
    a2 = gate_arch(x, z)
    gate = m & (a2 < 0) & (y > 0) & (r < wall_r(z) - GATE_D + .012) & (z < Z_W1)
    frame = m & (a2 >= 0) & (a2 < .026) & (y > 0) & (z > Z_PL) & (z < Z_W1) & (np.abs(th) < .6)
    wall = m & (z > Z_PL) & (z < Z_W1) & ~gate & ~frame
    hm, dj = masonry(th[wall], z[wall], r[wall])
    h[wall] = hm
    pl = m & (z <= Z_PL)                                             # цоколь: один ряд больших камней
    fu = cell(th[pl] / TAU * 7 + .2)
    h[pl] = -.0050 * (1 - smooth((.5 - np.abs(fu)) * TAU * r[pl] / 7, .0015, .008))
    cb = m & (z >= Z_W1) & (z < Z_PAR - .004)                        # кронштейны под парапетом
    fu = cell(th[cb] / TAU * 20)
    h[cb] = .0065 * bump(fu, .30) - .003
    shade[cb] = .55 * (np.abs(fu) > .30)
    top = m & (z >= Z_PAR - .004)                                    # парапет и зубцы: шов под зубцами, шов-отлив у верха зубца
    fm = cell(th[top] / TAU * N_MER)
    h[top] = -.0045 * np.maximum(bump(z[top] - Z_FLOOR, .0045) * (r[top] > R_PAR - .012), bump(z[top] - Z_MER + .014, .0035) * (r[top] > R_PAR - .012))
    h[top] += -.0045 * bump(np.abs(fm) - .5, .012) * (z[top] < Z_FLOOR - .004) * (r[top] > R_PAR - .012)       # стыки парапета под промежутками
    # ворота: решётка из полос с заклёпками в перекрестьях
    gx, gz = x[gate], z[gate] - Z_PL
    bx, bz = cell(gx / .029), cell(gz / .036 + .5)
    bars = np.maximum(bump(bx * .029, .0065), bump(bz * .036, .0065))
    riv = rivets(bx * .029, bz * .036, .0048)
    h[gate] = .0050 * bars + .0025 * riv - .002
    br[gate] = 1.0 * (riv > .25)
    shade[gate] = .70 * (bars < .2)
    calm[gate] = .7
    # наличник: клинья арки
    zs = Z_PL + GATE_S
    fa = np.where(z[frame] > zs, np.arctan2(x[frame], z[frame] - zs) * (GATE_W + .012), np.sign(x[frame]) * (GATE_W * 1.57 + (zs - z[frame])))
    h[frame] = -.0045 * bump(cell(fa / .034) * .034, .0045) * (np.abs(fa) > .012)
    for a in SLITS:                                                  # бойницы внутри тёмные
        t = np.radians(a)
        side = x * np.cos(t) - y * np.sin(t)
        s_ = m & (np.abs(side) < SLIT_W + .002) & (np.abs(z - SLIT_Z) < SLIT_H + .002) & (x * np.sin(t) + y * np.cos(t) > 0) & (r < wall_r(z) - .006)
        shade[s_] = .8; h[s_] = 0
    low = h.copy(); ja, jb = jag(P, .005); hoops(m, th, z + jb, r, a2, h, br, calm, shade)      # кузнец ковал на глаз
    signs = h - low
    # латы торса: кираса со швом, ребром по лопаткам и ремнями; под ней три полосы внахлёст; ворот
    m = pid == PID['plate']
    xm, ym, zm, tm = x[m], y[m], z[m], th[m]
    hp = np.zeros(m.sum()); bp = np.zeros(m.sum())
    lame = (zm < Z_PLATE) & (zm > Z_PLATE - 3 * LAME)
    fl = (Z_PLATE - zm) / LAME % 1                                    # 0 — верх полосы, 1 — её нижняя кромка
    nr = 14
    hp += lame * (.0028 * bump(fl - .86, .10) + .0026 * rivets(cell(tm / TAU * nr + .5 * np.floor((Z_PLATE - zm) / LAME)) * TAU / nr * .24, (fl - .52) * LAME, .0060))
    back = ym < -.02
    body = (zm > Z_PLATE) & (zm < 1.012)
    hp += body * .0030 * bump(zm - (Z_PLATE + .010), .008)            # кант по кромке кирасы
    seam = back & body & (zm > Z_PLATE + .02)
    hp += seam * (.0034 * bump(np.abs(xm) - .013, .009) - .0040 * bump(xm, .0040))       # шов наспинника: два валика и щель
    zr = .930 + .050 * (np.abs(xm) / .25) ** 1.4                      # ребро по лопаткам: от хребта вверх к плечам
    hp += back * body * (np.abs(xm) > .024) * (np.abs(xm) < .27) * (.0050 * bump(zm - zr, .0095) - .0020 * bump(zm - zr + .014, .005))
    for zb, bx_, wd in ((.893, .046, .0175), (.772, -.046, .0165)):   # два широких ремня с пряжками: по наспиннику и по средней полосе
        strap = back & (np.abs(zm - zb) < wd) & (np.abs(xm) < .190)
        hp += strap * (.0048 - hp * 1.0)                              # ремень лежит поверх всего
        hp += back * -.0032 * bump(np.abs(zm - zb) - wd - .0025, .0032) * (np.abs(xm) < .190)
        bq = np.maximum(np.abs(xm - bx_) - .026, np.abs(zm - zb) - wd - .009)        # пряжка: рамка с язычком
        buckle = back & (bq < 0) & (bq > -.0095)
        tongue = back & (np.abs(zm - zb) < .0045) & (np.abs(xm - bx_ - .008) < .022)
        hp += (buckle | tongue) * .0052
        bp = np.maximum(bp, 1.0 * (buckle | tongue))
        hp += strap * -.0034 * bump(cell((xm - bx_) / .030 + .5) * .030, .0042) * (np.sign(bx_) * (xm - bx_) < -.045) * (np.abs(zm - zb) < .006)      # дырочки ремня
        tip = back & (np.abs(zm - zb) < wd) & (np.abs(xm + np.sign(bx_) * .190) < .012)
        bp = np.maximum(bp, .9 * tip)                                 # наконечник ремня
    hp += .0030 * bump(zm - 1.016, .010) * (zm < Z_NECK)              # кант у выреза и ряд заклёпок под ним
    hp += .0026 * rivets(cell(tm / TAU * 18) * TAU / 18 * .24, zm - .992, .0058) * (zm < 1.004) * ((np.abs(xm) > .03) | ~back)
    col = zm > Z_NECK                                                 # ворот: валики по краям, заклёпки
    hp += col * (.0028 * np.maximum(bump(zm - Z_NECK - .007, .007), bump(zm - Z_NECK - .038, .007)) + .0024 * rivets(cell(tm / TAU * 12) * TAU / 12 * .16, zm - Z_NECK - .022, .0055))
    h[m] = hp; br[m] = bp; calm[m] = .88
    low = hp.copy(); dk, fl = backplate(xm + ja[m], zm + jb[m], back, hp, bp); shade[m] = np.maximum(shade[m], dk); h[m] = hp; br[m] = bp
    w, u, v = np.zeros((3, n)); w[m], u[m], v[m] = fl, xm, zm; signs[m] = hp - low; flats = [(w, u, v, signs)]
    # руки: кромки пластин у суставов, заклёпки, веер на крыле налокотника, полосы рукавицы
    m = pid == PID['arm']
    Pm = P[m]; ha = np.zeros(len(Pm)); ba = np.zeros(len(Pm))
    for s in (1, -1):
        C, E, W, F = ARM[s]
        side = (Pm[:, 0] * s) > 0
        for A, B, r0 in ((C, E, .080), (E, W, .070)):
            ab = B - A; L = np.linalg.norm(ab); t = ((Pm - A) @ ab) / L
            rad = np.linalg.norm(Pm - A - np.outer(t / L, ab), axis=1)
            on = side & (t > .0) & (t < L) & (rad < r0 + .012) & (np.linalg.norm(Pm - E, axis=1) > .086)
            ha += on * (.0028 * (bump(t - (L - .092), .007) + bump(t - .092, .007)))       # валики у налокотника
        dE = np.linalg.norm(Pm - E, axis=1)
        wing = side & (np.abs(Pm[:, 0] - E[0]) > .052) & (dE < .095)
        ang = np.arctan2(Pm[:, 1] - E[1], Pm[:, 2] - E[2])
        ha += wing * (.0030 * bump(cell(ang / TAU * 8) / 8 * TAU * np.hypot(Pm[:, 1] - E[1], Pm[:, 2] - E[2]), .009) * (np.hypot(Pm[:, 1] - E[1], Pm[:, 2] - E[2]) > .018))
        stud = side & (np.hypot(Pm[:, 1] - E[1], Pm[:, 2] - E[2]) < .014) & (np.abs(Pm[:, 0] - E[0]) > .066)
        ha += stud * .0040; ba = np.maximum(ba, 1.0 * stud)
        u = unit(E - W); q = Pm - W; t = q @ u
        cuff = side & (t > .045) & (t < .068) & (np.linalg.norm(Pm - F, axis=1) > .068)
        ha += cuff * .0030 * bump(t - .056, .009)
        fist = side & (s > 0) & (np.linalg.norm((Pm - F) / [.067, .067, .069], axis=1) < 1.05)
        g = unit(F - W)
        tf = (Pm - F) @ g
        ha += fist * -.0032 * bump(cell(tf / .026) * .026, .0035)                        # полосы на пальцах
    h[m] = ha; br[m] = ba; calm[m] = .88
    # наплечники: кант и заклёпки по кромке каждой полосы, бронзовая бляха на куполе
    m = pid == PID['pauldron']
    Pm = P[m]; hq = np.zeros(len(Pm)); bq_ = np.zeros(len(Pm))
    for s in (1, -1):
        C, a = paul_axis(s)
        side = (Pm[:, 0] * s) > 0
        q = Pm - C; t = q @ a; wv = q - np.outer(t, a)
        e1 = unit(np.cross(a, [0, 1, 0])); e2 = np.cross(a, e1)
        phi = np.arctan2(wv @ e1, wv @ e2)
        for k, se in enumerate(P_S):
            rr = float(paul_r(np.array([se - .001]))[0])
            trim = bump(t - (se - .010), .0085)
            hq += side * .0030 * trim
            if k == 0:
                bq_ = np.maximum(bq_, side * .9 * (trim > .35))                           # кромка купола в бронзе
            nrv = 12
            hq += side * .0024 * rivets(cell(phi / TAU * nrv + .5 * k) * TAU / nrv * rr, t - (se - .026), .0052)
        d0 = unit(np.array([s * .72, -.10, .68])) * [P_R0, P_R0, P_H0]         # бляха: на куполе сверху-снаружи
        ds = np.linalg.norm(q - d0, axis=1)
        hq += side * (.0050 * bump(ds, .020) + .0020 * bump(ds - .028, .005))
        bq_ = np.maximum(bq_, side * 1.0 * (ds < .019))
    h[m] = hq; br[m] = bq_; calm[m] = .9
    # шлем: щель, дыхательные отверстия на забрале, шов купола, кант назатыльника, оси забрала; корона: обод в бронзе с заклёпками, зубцы
    m = pid == PID['helm']
    xm, ym, zm = x[m] - H_C[0], y[m] - H_C[1], z[m]
    tm = th_of(xm, ym); rm = np.hypot(xm, ym)
    hh = np.zeros(m.sum()); bh = np.zeros(m.sum()); sh_ = np.zeros(m.sum())
    crown = (zm > CR_Z0 - .002) & (rm > CR_IN - .004)
    dome = ~crown
    slit = dome & (np.abs(zm - SLIT) < .0080) & (ym > .046) & (np.abs(xm) < .087)
    sh_ = np.maximum(sh_, .9 * slit)
    vis = dome & (ym > .030) & (zm < H_C[2] + .095) & (zm > H_C[2] - .105)
    edge_z = H_C[2] - .0175                                           # ребро клина
    hh += vis * .0026 * bump(np.abs(zm - SLIT) - .016, .006) * (np.abs(xm) < .095)      # валики вдоль щели
    by, bz_ = cell(xm / .022), cell((zm - (edge_z - .040)) / .020)    # дыхательные отверстия под ребром
    holes = vis & (np.abs(np.abs(xm) - .050) < .036) & (np.abs(zm - (edge_z - .040)) < .030) & (np.hypot(by * .022, bz_ * .020) < .0052)
    hh -= holes * .0045; sh_ = np.maximum(sh_, .8 * holes)
    top = dome & (zm > H_C[2] + .02) & ~vis
    hh += top * (.0030 * bump(np.abs(xm) - .010, .007) - .0030 * bump(xm, .0032))        # шов купола от лба к затылку
    hh += top * .0022 * rivets(np.abs(xm) - .024, cell(ym / .034) * .034, .0045)
    guard = dome & (zm < H_C[2] - .082)                               # назатыльник: кант по низу и заклёпки
    hh += guard * (.0028 * bump(zm - (H_C[2] - .140), .008) + .0024 * rivets(cell(tm / TAU * 14) * TAU / 14 * .125, zm - (H_C[2] - .112), .0052))
    piv = dome & (np.abs(np.abs(xm) - .125) < .016) & (np.hypot(ym - .020, zm - H_C[2] + .012) < .028)
    bh = np.maximum(bh, 1.0 * piv)
    band = crown & (zm < CR_Z1 + .002) & (rm > CR_OUT - .010)           # обод короны
    hh += band * (.0022 * (bump(zm - CR_Z0 - .005, .005) + bump(zm - CR_Z1 + .005, .005)) + .0024 * rivets(cell(tm / TAU * 18) * TAU / 18 * CR_OUT, zm - (CR_Z0 + CR_Z1) / 2, .0050))
    bh = np.maximum(bh, 1.0 * (crown & (zm < CR_Z1 + .002)))
    mer = crown & (zm >= CR_Z1 + .002)
    hh += mer * (rm > CR_OUT - .010) * -.0038 * bump(zm - (HEIGHT - .018), .0036)       # отлив у верха зубца
    h[m] = hh; br[m] = bh; shade[m] = sh_
    calm[m] = np.where(mer, .5, .88)
    # щит: кайма с заклёпками, солнце вокруг умбона — гребни лучей и умбон в бронзе
    m = pid == PID['shield']
    u, v, w = shield_uvw(P[m])
    e = np.minimum(shield_w(v) - np.abs(u), np.minimum(SH_UP - v, v + SH_DN))
    frontf = w > SH_T / 2 - .004
    rimm = frontf & (e < .022)
    per = np.where(np.abs(SH_UP - v) < .022, u, np.where(v + SH_DN < .022, u + .5, v))       # вдоль каймы
    rv = rivets(cell(per / .042) * .042, e - .011, .0052) * rimm
    su, sv = u - SH_BOSS[0], v - SH_BOSS[1]
    sun = sun_sign(su, sv, SH_SUN, width=.24) * frontf * (e > .024)
    bossm = (np.hypot(su, sv) < SH_BOSS[2] + .002) & frontf
    h[m] = np.where(bossm, 0, .0045 * sun) + .0022 * rv
    br[m] = np.maximum(1.0 * bossm, smooth(sun, .30, .55))
    calm[m] = np.where(frontf, .7, .5)
    # булава: обмотка рукояти под кулаком, кольца, перья и навершие в бронзе
    m = pid == PID['mace']
    ax = unit(M_HEAD - M_TOP); L = np.linalg.norm(M_HEAD - M_TOP)
    q = P[m] - M_TOP; t = q @ ax; wv = q - np.outer(t, ax); rad = np.linalg.norm(wv, axis=1)
    e1 = unit(np.cross(ax, [0, 1, 0])); e2 = np.cross(ax, e1)
    phi = np.arctan2(wv @ e1, wv @ e2)
    grip = (t > .03) & (t < .20) & (rad < .022)
    hm_ = grip * .0022 * bump(cell((t + phi / TAU * .020) / .020) * .020, .0075)
    hm_ += (rad < .024) * .0030 * (bump(t - .215, .008) + bump(t - .245, .005))
    head = t > L - M_HL - .024
    bm = np.maximum(.9 * (head & (rad > .046)), 1.0 * (np.linalg.norm(q, axis=1) < .029))
    bm = np.maximum(bm, .9 * (head & (np.abs(t - (L - M_HL - .012)) < .010)))
    h[m] = hm_; br[m] = bm; calm[m] = .8
    calm[pid == PID['ped']] = 0
    gild = br * (pid <= PID['plate'])                              # золото обручей и наспинника
    return h, br, calm, shade, gild, flats


def forged(t, half, s, step, end=None):
    """Окованная полоса: t — поперёк от середины, s — вдоль, step — шаг заклёпок. Два золотых ребра по краям, между ними тёмное железо с золотыми заклёпками.
    Возвращает: где она, высоту, золото и тень."""
    on = np.abs(t) < half
    if end is not None:
        on &= end
    rail = bump(np.abs(t) - half + .0050, .0052) * on; riv = bump(np.hypot(cell(s / step) * step, t), min(.0072, half * .55)) * on
    gold = np.maximum(smooth(rail, .25, .6), smooth(riv, .25, .55))
    return on, .0036 + .0030 * np.maximum(rail, riv), gold, on * (1 - gold)


def hoops(m, th, z, r, a2, h, br, calm, shade):
    """Башня окована: два обруча вокруг стены, сзади между ними три стоячие полосы, по парапету под зубцами золотой пояс. Меняет h, br, calm и shade на месте."""
    b = np.where(th > 0, th - np.pi, th + np.pi)                     # угол от середины спины
    free = m & (z > Z_PL + .004) & (z < Z_W1 - .002) & ~((a2 < .030) & (np.abs(th) < .6))
    L = [(free, z - HOOP[0], .0180, th * R_W0, .0560, None), (free, z - HOOP[1], .0170, th * R_W0, .0560, None)]
    for a in (-34, 0, 34):
        L.insert(0, (free, (b - np.radians(a)) * r, .0170, z - HOOP[0], .0440, (z > HOOP[0]) & (z < HOOP[1])))
    for where, t, half, s, step, end in L:
        w = where if end is None else where & end
        on, hh, gold, dark = forged(t[w], half, s[w], step)
        i = np.flatnonzero(w)
        edge = .0030 * bump(np.abs(t[w]) - half - .002, .0040) * ~on
        h[i] = np.where(on, hh, h[i] - edge); br[i] = np.where(on, gold, br[i]); shade[i] = np.where(on, .85 * dark, shade[i]); calm[i] = np.where(on, .8, calm[i])
    w = np.flatnonzero(m & (r > R_PAR - .012) & (z > Z_PAR) & (z < Z_FLOOR))
    k = bump(z[w] - (Z_PAR + Z_FLOOR) / 2 + .003, .0095); h[w] = np.maximum(h[w], .0040 * k); br[w] = np.maximum(br[w], smooth(k, .25, .6))


HOOP = (.292, .522)                # обручи на стене: высоты середины; бойницы между ними


def tower_sign(x, y, r):
    """Знак ладьи — башенка с тремя зубцами и воротами: расстояние до края. r — половина высоты, середина знака в начале."""
    x, y = np.abs(x) / r, y / r
    d = np.maximum(x - .54, np.maximum(-.98 - y, y - .35))           # ствол
    d = np.minimum(d, np.maximum(x - .76, np.abs(y - .40) - .17))     # площадка
    d = np.minimum(d, np.maximum(x - .76, np.abs(y + .84) - .15))     # цоколь
    d = np.minimum(d, np.maximum(np.minimum(x - .19, np.abs(x - .59) - .17), np.abs(y - .75) - .24))      # зубцы
    return np.maximum(d, -np.maximum(np.where(y > -.52, np.hypot(x, y + .52), x) - .17, -.99 - y)) * r


def backplate(x, z, back, h, b):
    """Наспинник: ремни — тёмная кожа с золотой строчкой, кромки кирасы и ворота в золоте, поверх щиток со знаком башни. Меняет h и b, возвращает тень и место щитка."""
    dark = np.zeros(len(x))
    for zb, wd in ((.893, .0175), (.772, .0165)):
        on = back & (np.abs(z - zb) < wd) & (np.abs(x) < .190); e = bump(np.abs(z - zb) - wd + .0040, .0042) * on
        b[:] = np.maximum(b, smooth(e, .3, .6)); dark = np.maximum(dark, .8 * on)
    for t, w in ((z - (Z_PLATE + .010), .0090), (z - 1.016, .0090), (z - Z_NECK - .007, .0080)):
        k = bump(t, w) * back; h[:] = np.maximum(h, .0040 * k); b[:] = np.maximum(b, smooth(k, .25, .6))
    # щиток с башней — главный знак: во всю высоту наспинника, вытянут вверх, потому что игрок видит спину сверху
    v = z - PLATE_Z; u = np.abs(x); e = np.maximum(np.maximum(u - .118, v - .118), np.where(v < -.02, np.hypot(u + .11, v + .02) - .228, -9))      # край щитка
    c = tower_sign(x, (v - .010) / 1.12, .086); on = back & (e < 0); ring = bump(e + .0095, .0095)
    k = np.maximum(ring, emboss(c, .0080)); g = np.maximum(smooth(ring, .2, .5), smooth(-c, 0, .0014))
    row = np.floor(v / .0235); brick = np.maximum(bump(cell(v / .0235) * .0235, .0026), bump(cell(x / .034 + .5 * (row % 2)) * .034, .0024))      # знак сложен из камней
    k = k - .16 * brick * (c < -.004)
    h[:] = np.where(on, .0045 + .0046 * k, h) - .0022 * bump(e - .003, .005) * back * ~on; b[:] = np.where(on, g, b); dark = np.where(on, 1., dark)
    return dark * (1 - smooth(b, .2, .6)), back * smooth(.004 - e, 0, .006)


PLATE_Z = .888                     # середина щитка на спине


def bake():
    """Карты: нормали с резьбой и следами камня; тень в складках, бронза, рёбра и ямки."""
    G = need('gbuf')
    pid = G['pid']; P = G['P'].astype(np.float64)
    h, br, calm, shade, gild, flats = relief(P, pid)
    no = np.zeros(len(pid), bool)
    Mp = bake_maps(iron(G, flats, 1.), need('solid')['d'], h, br, calm, ped=pid == PID['ped'], skin=no, bright=no, hair=no,
                   worn=[pid == PID['tower'], pid == PID['plate'], pid == PID['shield']], seed=53, signs=flats[0][3])
    mask, hit = G['mask'], G['hit']; d = Mp['d'].astype(np.float32)
    a = np.zeros(mask.shape, np.float32); a[mask] = d[..., 0][mask] * (1 - .6 * shade * hit)      # ниши, щели и отверстия темнее — прямо в карту тени
    d[..., 0] = spread(a, mask)
    return tint({'n': Mp['n'], 'd': np.round(d).astype(np.uint8)}, G, (flats[0][0] * shade - gild) * hit, flats, keep=.25, deep=.28)


def weights(P, k):
    """Веса вершин части k по суставам BONES: башня стоит, торс несёт на себе голову и обе руки; на шаре налокотника переход плавный."""
    C, E, W, _ = ARM[1]; w = np.zeros((len(P), len(BONES)))
    w[:, :3] = k > 0
    w[:, 3:5] = k == 3
    if k == 1:
        w[:, 5] = 1; w[:, 6] = smooth((P - E) @ unit(unit(W - E) + unit(E - C)), -.045, .045)
    w[:, 7] = k == 4
    return w


def eyes():
    """Глаза в смотровой щели: первая точка камня, если смотреть спереди. Радиус — вдоль щели."""
    out = []
    for x in (-.040, .040):
        y = np.arange(.34, .05, -.0005); d = helm(np.stack([np.full(len(y), x), y, np.full(len(y), SLIT)], 1))
        out.append((np.array([x, y[np.argmax(d < 0)], SLIT]), .030))
    return out


def shed():
    """Откуда сыплется пыль: плечи, корона, парапет карниза."""
    q = [ARM[s][0] + [s * dx, dy, .100] for s in (1, -1) for dx, dy in ((0, 0), (.05, .05), (.05, -.06))]
    q += [np.array([np.sin(t) * .108, H_C[1] + np.cos(t) * .108, HEIGHT]) for t in np.arange(6) / 6 * TAU]
    return q + [np.array([np.sin(t) * R_PAR, np.cos(t) * R_PAR, Z_MER]) for t in np.arange(10) / 10 * TAU]


def pack_():
    """Файлы для сайта: models/rook.bin с обломками и моделью для тени и две карты."""
    L, S = need('low'), need('solid'); x, up = (1, 0, 0), (0, 0, 1)
    return write_statue(NAME, L, need('bake'), S['d'], DMAP, SHARDS, shadow=SHADOW, arm={'mov': L['mov'], 'S': [S[field_name(k)] for k in range(5)], 'shards': [7, 5, 5, 3, 4], 'tris': [640, 480, 340, 260, 320],
                        'weights': weights, 'names': BONES, 'joints': [(0, 0, Z_FLOOR), (0, 0, Z_FLOOR), (0, 0, Z_FLOOR + .02), H_C, (0, H_C[1] - .015, Z_NECK + .01), *ARM[1][:2], ARM[-1][0]],
                        'axes': [('move', *up), up, x, up, x, x, x, x], 'tips': [(M_HEAD, M_R)], 'tipw': [1, 1, 1, 0, 0, 1, 1, 0], 'eyes': eyes(), 'shed': shed()})


MAKE = {'parts': parts, 'high': high, 'solid': solid, 'low': low, 'gbuf': gbuf, 'bake': bake, 'pack': pack_, 'maps': lambda: write_maps(NAME, need('bake'), DMAP)}
DEPS = {'high': ['parts'], 'solid': ['high'], 'low': ['solid'], 'gbuf': ['low'], 'bake': ['gbuf'], 'pack': ['bake'], 'maps': ['bake']}
need = steps(NAME + ('' if FINE else '-draft'), MAKE, DEPS, FORCE, '--only' in sys.argv)
COL = np.array([(.50, .50, .52), (.50, .55, .64), (.46, .51, .60), (.55, .58, .66), (.44, .49, .60), (.58, .54, .46), (.6, .5, .36), (.4, .42, .46)])


def show(what):
    t = WORK / 't'; t.mkdir(parents=True, exist_ok=True)
    c = (0, 0, .70)
    if what in ('parts', 'high'):
        Hm = need('high')
        P = [(Hm['V'], Hm['T'][Hm['pid'] == i], tuple(COL[i])) for i in range(len(COL)) if (Hm['pid'] == i).any()]
        render(P, t / 'rook-high.png', views=((0, 5), (40, 12), (180, 5), (180, 55), (0, 55)), size=(620, 800), center=c, span=1.32, samples=16)
    if what == 'low':
        L = need('low')
        render([(L['V'], L['T'])], t / 'rook-low.png', views=((0, 5), (40, 12), (180, 5), (180, 55)), size=(620, 800), center=c, span=1.32, flat=True)
    if what == 'pack':                                              # силуэт лёгкой модели — так фигура читается издали
        L = need('low')
        (WORK / 'accept').mkdir(parents=True, exist_ok=True)
        render([(L['V'], L['T'])], WORK / 'accept/rook-silhouette.png', views=((0, 5), (40, 8), (90, 5), (180, 5), (180, 55)), size=(400, 560), center=(0, 0, .68), span=1.40, black=True, samples=4)


if __name__ == '__main__':
    for a in ARGS or ['pack']:
        need(a)
        if '--show' in sys.argv:
            show(a)
