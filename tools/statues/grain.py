"""Зерно камня: одна повторяющаяся карта на все статуи, img/grain.webp. Запуск: python tools/statues/grain.py
R, G — наклон мелкого рельефа, B — тон: тёмные поры, светлые и тёмные крупинки. Ложится поверх запечённых карт в js/stone.js (stone2)."""
from pathlib import Path
import numpy as np
from PIL import Image

N, OUT = 512, Path(__file__).resolve().parents[2] / 'img/grain.webp'
rng = np.random.default_rng(12)
fx, fy = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N)
F = np.hypot(fx, fy)


def band(lo, hi):                                   # шум в полосе частот; края сходятся сами: ряд Фурье
    k = np.exp(-(np.log2(np.maximum(F, 1e-6) / np.sqrt(lo * hi)) / (np.log2(hi / lo) / 2)) ** 2)
    k[0, 0] = 0
    a = np.fft.ifft2(np.fft.fft2(rng.normal(size=(N, N))) * k).real
    return a / a.std()


def spots(count, r0, r1, power=2.2):                # пятна разного размера, чаще мелкие; 0..1
    a = np.zeros((N, N))
    for _ in range(count):
        r = r0 + (r1 - r0) * rng.random() ** power
        x, y, ang, sq = rng.random() * N, rng.random() * N, rng.random() * np.pi, .55 + .45 * rng.random()
        m = int(r * 2 + 3)
        X, Y = np.meshgrid(np.arange(int(x) - m, int(x) + m + 1), np.arange(int(y) - m, int(y) + m + 1))
        u, v = (X - x) * np.cos(ang) + (Y - y) * np.sin(ang), (-(X - x) * np.sin(ang) + (Y - y) * np.cos(ang)) / sq
        s = np.clip(1 - (u * u + v * v) / (r * r), 0, 1) ** .7
        np.maximum.at(a, (Y % N, X % N), s * (.5 + .5 * rng.random()))
    return a


pores = spots(1900, .8, 3.4, 2.6)
light, dark = spots(2600, .8, 2.6), spots(1500, .8, 2.4)
h = .22 * band(14, 40) + .16 * band(50, 150) - 1.5 * pores + .25 * light
gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2
tone = .13 * band(4, 14) + .12 * band(50, 170) + .5 * light - .45 * dark - .5 * pores
tone -= tone.mean()
q = lambda a, s: np.clip(.5 + a * s, 0, 1)
im = np.stack([q(-gx, .42), q(-gy, .42), q(tone, .55)], -1)
Image.fromarray((im * 255 + .5).astype(np.uint8)).save(OUT, quality=88, method=6)
print(OUT, OUT.stat().st_size // 1024, 'КБ; наклон', round(float(np.hypot(gx, gy).mean()), 3), 'тон', round(float(tone.std()), 3))
