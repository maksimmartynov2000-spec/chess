"""Камень доски, пола и стен, росписи зала: картинки считаются по формулам.
Запуск: python tools/models/stone.py [board] [stone] [paint] → img/board-c.webp, board-n.webp, floor-c.webp (камень зала), wall-c.webp (стекло и ткань)"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt

OUT = Path(__file__).resolve().parents[2] / 'img'
rng = np.random.default_rng(11)


def fbm(n, lo, hi, p=1.):
    """Бесшовный шум: частоты от lo до hi, спад p."""
    f = np.fft.fftfreq(n) * n
    r = np.hypot(*np.meshgrid(f, f))
    a = np.where((r >= lo) & (r <= hi), 1 / np.maximum(r, 1) ** p, 0)
    x = np.fft.ifft2(a * np.exp(2j * np.pi * rng.random((n, n)))).real
    return (x / x.std()).astype(np.float32)


def crack(n, starts, length, wander=.35, wrap=False):
    """Трещины: ломаные линии с ветками, возвращает расстояние до ближайшей."""
    m = np.zeros((n, n), bool)
    todo = [(x, y, a, length) for x, y, a in starts]
    while todo:
        x, y, a, l = todo.pop()
        for i in range(int(l)):
            a += rng.normal() * wander * .28
            if rng.random() < .03:
                a += rng.normal() * wander * 2
            x += np.cos(a); y += np.sin(a)
            if wrap:
                m[int(y) % n, int(x) % n] = True
            elif 0 <= x < n and 0 <= y < n:
                m[int(y), int(x)] = True
            else:
                break
            if rng.random() < .006 and l > 40:
                todo.append((x, y, a + rng.choice([-1, 1]) * (.6 + rng.random() * .6), (l - i) * .5))
    return distance_transform_edt(~m) if m.any() else np.full((n, n), 99.)


def normal(h, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    v = np.stack([-gx, gy, np.ones_like(h)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def save(a, name, q):
    Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)).save(OUT / name, quality=q, method=6)


def slabs(n, k, bev, wrap):
    """Клетки k×k: расстояние до шва, номер клетки, случайное число клетки."""
    c = n // k
    y, x = np.mgrid[0:n, 0:n]
    fx, fy = x % c, y % c
    edge = np.minimum(np.minimum(fx, c - 1 - fx), np.minimum(fy, c - 1 - fy)).astype(np.float32)
    ix, iy = x // c, y // c
    return c, ix, iy, edge


def board():
    n = 2048
    c, ix, iy, edge = slabs(n, 8, 0, False)
    lightc = (ix + iy) % 2 == 0
    veins = fbm(n, 2, 60, 1.5); veins = np.exp(-np.abs(veins + .25 * fbm(n, 30, 200, 1)) * 9)
    big, mid, fine = fbm(n, 2, 14, 1.2), fbm(n, 14, 90, 1), fbm(n, 90, 900, .6)
    per = rng.normal(size=(8, 8))[iy, ix]
    edge = edge + mid * 1.2 + np.minimum(big, 0) * 1.0
    st = [(rng.integers(n), rng.integers(n), rng.random() * 6.3) for _ in range(9)]
    cr = crack(n, st, 330)
    chips = gaussian_filter((fbm(n, 20, 120, .8) > 2.1).astype(np.float32), 1.6) * (edge < 26)
    h = np.clip(edge / 9, 0, 1) ** .6 * 3.2 + fine * .10 + mid * .16
    w = 1.2 + .8 * (big > 0)
    h -= np.exp(-(cr / w) ** 2) * 2.6 + chips * 1.8
    groove = np.clip(edge / 7, 0, 1)
    lt = np.array([.60, .575, .53]) * (1 + .05 * per + .045 * big + .05 * mid + .055 * fine)[..., None] - veins[..., None] * np.array([.10, .10, .09])
    dk = np.array([.105, .128, .178]) * (1 + .09 * per + .10 * big + .10 * mid + .12 * fine)[..., None] + veins[..., None] * np.array([.05, .06, .075])
    col = np.where(lightc[..., None], lt, dk)
    col *= (.22 + .78 * groove ** .8)[..., None]
    col *= (1 - .72 * np.exp(-(cr / (w + .4)) ** 2))[..., None]
    col *= (1 - .3 * np.clip(chips * 3, 0, 1))[..., None]
    rim = np.clip(1 - np.abs(edge - 9) / 4, 0, 1)
    col *= (1 + .16 * rim)[..., None]
    save(np.clip(col, 0, 1), 'board-c.webp', 82)
    nn = normal(gaussian_filter(h, .8), .55)
    save(nn[::1] * .5 + .5, 'board-n.webp', 82)


def ashlar(n, rows, cuts=4, bev=10.):
    """Тёсаные блоки рядами: швы, фаска, свет сбоку. Среднее около .5, бесшовно."""
    y, x = np.mgrid[0:n, 0:n]
    rh = n // rows
    e, t = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for k in range(rows):  # блоки разной длины, бесшовно по кругу
        cut = np.sort((np.arange(cuts) + rng.random(cuts) * .45 + (k % 2) * .5) / cuts % 1) * n
        s = slice(k * rh, (k + 1) * rh)
        d = np.min([np.abs((x[s] - q + n / 2) % n - n / 2) for q in cut], 0)
        fy = y[s] % rh
        e[s] = np.minimum(d, np.minimum(fy, rh - 1 - fy))
        t[s] = rng.normal(size=cuts + 1)[np.searchsorted(cut, x[s]) % cuts]
    big, mid, fine = fbm(n, 2, 10, 1.2), fbm(n, 10, 70, 1), fbm(n, 70, 450, .6)
    e = e + mid * 1.6
    h = np.clip(e / bev, 0, 1) ** .6 * 4 + mid * .5 + fine * .22 + t * .3
    lit = normal(gaussian_filter(h, 1), .5) @ np.array([.25, .75, .62])
    return .5 * (1 + .09 * t + .09 * big + .06 * fine) * (.34 + .66 * np.clip(e / 7, 0, 1)) * np.clip(lit / .62, .3, 1.8)


def plain(n):
    """Гладко тёсаный камень для колонн и тяг, он же мелкая деталь пола: зерно, оспины, следы зубила."""
    big, mid, fine = fbm(n, 2, 9, 1.2), fbm(n, 9, 80, 1), fbm(n, 80, 500, .5)
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f, f)
    tool = np.fft.ifft2(np.exp(-((fx - fy) / 7) ** 2 - ((fx + fy - 140) / 60) ** 2) * np.exp(2j * np.pi * rng.random((n, n)))).real
    tool = tool / tool.std()
    pits = gaussian_filter((fbm(n, 60, 300, .4) > 2.3).astype(np.float32), 1.1)
    cr = crack(n, [(rng.integers(n), rng.integers(n), rng.random() * 6.3) for _ in range(3)], 300, wrap=True)
    v = .5 * (1 + .10 * big + .08 * mid + .07 * fine + .035 * tool)
    v *= 1 - .45 * np.clip(pits * 3, 0, 1)
    return v * (1 - .5 * np.exp(-(cr / 1.3) ** 2))


def flags(n):
    """Плиты пола: ряды разной ширины, плиты разной длины, спокойный тон. Не шахматные."""
    y, x = np.mgrid[0:n, 0:n]
    rows = np.array([0, .235, .5, .72, 1.]) * n
    e, t = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for k in range(4):
        a, b = int(rows[k]), int(rows[k + 1])
        m = 2 + (k % 2)
        cut = np.sort((np.arange(m) + .15 + rng.random(m) * .5 + k * .37) / m % 1) * n
        s = slice(a, b)
        d = np.min([np.abs((x[s] - q + n / 2) % n - n / 2) for q in cut], 0)
        e[s] = np.minimum(d, np.minimum(y[s] - a, b - 1 - y[s]))
        t[s] = rng.normal(size=m + 1)[np.searchsorted(cut, x[s]) % m]
    big, mid, fine = fbm(n, 2, 8, 1.3), fbm(n, 8, 60, 1), fbm(n, 60, 450, .6)
    e = e + mid * 1.1 + np.minimum(big, 0) * .8
    chips = gaussian_filter((fbm(n, 14, 90, .8) > 2.0).astype(np.float32), 2.) * (e < 16)
    cr = crack(n, [(rng.integers(n), rng.integers(n), rng.random() * 6.3) for _ in range(3)], 380, wrap=True)
    h = np.clip(e / 6, 0, 1) ** .7 * 2.2 + mid * .22 + fine * .08 - chips * 1.5
    lit = normal(gaussian_filter(h, .9), .55) @ np.array([.2, .5, .84])
    v = .5 * (1 + .075 * t + .07 * big + .045 * mid + .035 * fine)
    v *= (.36 + .64 * np.clip(e / 4.5, 0, 1)) * np.clip(lit / .84, .5, 1.35)
    v *= 1 - .22 * np.clip(chips * 3, 0, 1)
    return v * (1 - .55 * np.exp(-(cr / 1.4) ** 2))


def stone():
    """floor-c.webp — три серые карты в каналах: R — кладка стен, G — гладкий камень и мелкая деталь, B — плиты пола.
    Цвет и свет даёт зал (js/hall.js), здесь только рисунок камня; среднее .5 в линейном свете."""
    n = 1024
    lin = np.stack([ashlar(n, 8), plain(n), flags(n)], -1)
    save(np.clip(lin, 0, 1) ** (1 / 2.2), 'floor-c.webp', 80)


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def paint():
    """wall-c.webp — росписи зала одним листом 512×512: сверху стекло в свинцовой сетке (повторяется по ширине),
    снизу два полотнища (длина по ширине листа). Узоры свои: ромбы, четырёхлистники, звёзды."""
    n = 512
    out = np.zeros((n, n, 3), np.float32)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    # --- стекло: ромбы 64×64, 8 по ширине, 4 по высоте
    a, b = (x + y) / 64, (x - y) / 64
    lead = np.minimum(np.abs(a - np.round(a)), np.abs(b - np.round(b))) * 64 / np.sqrt(2)
    ia, ib = np.floor(a).astype(int) % 8, np.floor(b).astype(int) % 8
    tone = rng.random((8, 8))[ia, ib]
    hue = rng.random((8, 8))[ia, ib]
    g = .62 + .38 * tone + .08 * np.resize(fbm(n, 4, 60, 1), (n, n))
    col = np.stack([g * (.62 + .10 * hue), g * (.80 + .04 * hue), g * 1.0], -1)
    warm = (hue > .93)[..., None]
    col = np.where(warm, col * np.array([1.25, 1.0, .62]), col)
    col *= (.25 + .75 * sstep(1.2, 2.6, lead))[..., None]
    out[:256] = col[:256]
    # --- полотнища: u — вдоль длины (0 — верх), v — поперёк
    def banner(field, gold, kind):
        h = 128
        v, u = np.mgrid[0:h, 0:n].astype(np.float32)
        u, v = u / h, v / h - .5          # в ширинах полотнища
        weave = 1 + .05 * np.sin(v * h * 2.2)[..., None] * 0 + .06 * fbm(n, 30, 250, .7)[:h, :, None] + .05 * fbm(n, 2, 12, 1.2)[:h, :, None]
        m = np.zeros((h, n), np.float32)
        edge = .5 - np.abs(v)
        m = np.maximum(m, sstep(.012, .0, np.abs(edge - .075)) + sstep(.006, .0, np.abs(edge - .11)))   # кайма
        if kind == 0:   # ромбы и четырёхлистники
            p, q = (u + v) / .62, (u - v) / .62
            lat = np.minimum(np.abs(p - np.round(p)), np.abs(q - np.round(q))) * .62
            m = np.maximum(m, sstep(.016, .004, lat) * (edge > .12))
            cu, cv = (np.round(p) + np.round(q)) * .31, (np.round(p) - np.round(q)) * .31
            for su, sv in [(0, 0)]:
                du, dv = u - np.round((u - .31) / .62) * .62 - .31, v - np.round(v / .62) * .62
                r, th = np.hypot(du, dv), np.arctan2(dv, du)
                rose = .15 + .05 * np.cos(4 * th)
                m = np.maximum(m, (sstep(.02, .006, np.abs(r - rose)) + sstep(.055, .04, r)) * (edge > .12))
        else:           # звёзды в кругах и шевроны
            du, dv = u - np.round((u - .5) / 1.0) * 1.0 - .5, v
            r, th = np.hypot(du, dv), np.arctan2(dv, du)
            star = .19 * (.62 + .38 * np.abs(np.cos(4 * th)) ** .7)
            m = np.maximum(m, sstep(.012, .0, np.abs(r - .30)) + sstep(.012, .0, np.abs(r - .255)) + sstep(.012, -.004, r - star))
            w = np.abs(((u + np.abs(v) * .9) % 1.0) - .0)
            ch = np.minimum(w, 1 - w)
            m = np.maximum(m, sstep(.022, .008, ch) * (edge > .12) * (r > .33))
        m = np.clip(m, 0, 1)[..., None]
        c = np.array(field) * (1 - m) + np.array(gold) * m * (.8 + .4 * fbm(n, 20, 120, .8)[:h, :, None].clip(-1, 1) * .5 + .2)
        return c * weave
    out[256 + 0:256 + 128] = banner([.20, .035, .05], [.50, .36, .13], 0)
    out[256 + 128:512] = banner([.045, .075, .17], [.46, .40, .26], 1)
    save(np.clip(out, 0, 1) ** (1 / 2.2), 'wall-c.webp', 86)


OUT.mkdir(exist_ok=True)
if __name__ == '__main__':
    import sys
    for f in sys.argv[1:] or ['board', 'stone', 'paint']:
        {'board': board, 'stone': stone, 'paint': paint}[f]()
