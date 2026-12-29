"""Камень доски, пола и стен: картинки считаются по формулам.
Запуск: python tools/models/stone.py → img/board-c.webp, board-n.webp, floor-c.webp, wall-c.webp"""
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


def floor():
    n = 1024
    c, ix, iy, edge = slabs(n, 2, 0, True)
    lt = (ix + iy) % 2 == 0
    big, mid, fine = fbm(n, 2, 10, 1.2), fbm(n, 10, 60, 1), fbm(n, 60, 450, .6)
    cr = crack(n, [(rng.integers(n), rng.integers(n), rng.random() * 6.3) for _ in range(4)], 420, wrap=True)
    edge = edge + mid * 1.2
    v = np.where(lt, .36, .15) * (1 + .12 * big + .09 * mid + .1 * fine)
    v *= .25 + .75 * np.clip(edge / 6, 0, 1)
    v *= 1 - .7 * np.exp(-(cr / 1.6) ** 2)
    save(v[..., None] * np.array([.86, .97, 1.16]), 'floor-c.webp', 78)


def wall():
    n = 1024
    rows = 8
    y, x = np.mgrid[0:n, 0:n]
    rh = n // rows
    r = y // rh
    e, t = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for k in range(rows):  # блоки разной длины, бесшовно по кругу
        cut = np.sort((np.arange(4) + rng.random(4) * .45 + (k % 2) * .5) / 4 % 1) * n
        s = slice(k * rh, (k + 1) * rh)
        d = np.min([np.abs((x[s] - q + n / 2) % n - n / 2) for q in cut], 0)
        fy = y[s] % rh
        e[s] = np.minimum(d, np.minimum(fy, rh - 1 - fy))
        t[s] = rng.normal(size=5)[np.searchsorted(cut, x[s]) % 4]
    big, mid, fine = fbm(n, 2, 10, 1.2), fbm(n, 10, 70, 1), fbm(n, 70, 450, .6)
    e = e + mid * 1.6
    h = np.clip(e / 10, 0, 1) ** .6 * 4 + mid * .5 + fine * .22 + t * .3
    lit = normal(gaussian_filter(h, 1), .5) @ np.array([.25, .75, .62])
    v = .34 * (1 + .1 * t + .1 * big + .06 * fine) * (.3 + .7 * np.clip(e / 7, 0, 1)) * np.clip(lit / .62, .2, 2)
    save(v[..., None] * np.array([.86, .97, 1.15]), 'wall-c.webp', 74)


OUT.mkdir(exist_ok=True)
board(); floor(); wall()
