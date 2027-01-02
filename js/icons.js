// Знаки фигур: свои силуэты, поле 24×24. Одни и те же на медальонах сверху и в окнах.
export const ICON = {
  pawn: 'M12 3.2a3.9 3.9 0 0 1 2.5 6.9h1.6v1.9h-2c.2 2.6 1 4.6 2.9 6.3v.9H7v-.9c1.9-1.7 2.7-3.7 2.9-6.3h-2v-1.9h1.6A3.9 3.9 0 0 1 12 3.2zM6 20h12v1.8H6z',
  knight: 'M8.1 2.3l1.9 2.1c4.9.2 8.2 3.6 8.4 9.2.1 2.3-.5 3.9-.9 5.6H7.3c.1-3 1.7-4.6 3.3-6.1.6-.6.9-1.2.9-2-1.1.9-2.6 1.3-4.1 1.5l-1.5 1.5-2.1-1.7c.1-2.4 1.6-3.3 2.3-5.1.3-.9.9-1.7 1.7-2.3zM9.3 7a.9.9 0 1 0 .01 0zM6 20h12.5v1.8H6z',
  bishop: 'M12 1.7c.8 0 1.3.6 1.3 1.3 0 .4-.2.7-.4.9 2.5 1.7 4.1 4.2 4.1 6.6 0 1.5-.7 2.8-1.8 3.7h.6v1.8h-1.3c.3 1.1.9 2 1.8 2.7v.5H7.7v-.5c.9-.7 1.5-1.6 1.8-2.7H8.2v-1.8h.6A4.7 4.7 0 0 1 7 10.5c0-2.4 1.6-4.9 4.1-6.6a1.3 1.3 0 0 1 .9-2.2zM13.6 6.3l-2.3 4.6 1.2.6 2.3-4.5zM6 20h12v1.8H6z',
  rook: 'M5.8 3h2.7v2h2.1V3h2.8v2h2.1V3h2.7v5.2l-1.9 1.6.7 7.2c.1.9.6 1.5 1.2 2.2H5.8c.6-.7 1.1-1.3 1.2-2.2l.7-7.2-1.9-1.6zM10.9 12.2v4h2.2v-4a1.1 1.1 0 0 0-2.2 0zM5 20h14v1.8H5z',
  queen: 'M12 2.2a1.5 1.5 0 0 1 .9 2.7l2 4.7 2.9-3.7a1.5 1.5 0 1 1 1.5.7L17.7 15c-.9.9-1.2 2.6-.9 4.2H7.2c.3-1.6 0-3.3-.9-4.2L4.7 6.6a1.5 1.5 0 1 1 1.5-.7l2.9 3.7 2-4.7a1.5 1.5 0 0 1 .9-2.7zM7.7 14.3h8.6v1.3H7.7zM6 20h12v1.8H6z',
  king: 'M11.1 1.5h1.8v1.7h1.7V5h-1.7v1.5c3.8-1.3 7.6.4 7.6 4 0 2.4-1.6 4.1-3 5.2-.4 1-.5 2.3-.3 3.5H6.8c.2-1.2.1-2.5-.3-3.5-1.4-1.1-3-2.8-3-5.2 0-3.6 3.8-5.3 7.6-4V5H9.4V3.2h1.7zM11.1 8.7C8.7 7.6 5.6 8.3 5.6 10.7c0 1.5 1 2.6 2.1 3.5h3.4zM12.9 8.7v5.5h3.4c1.1-.9 2.1-2 2.1-3.5 0-2.4-3.1-3.1-5.5-2zM6 20h12v1.8H6z',
};
export const svg = (k, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${ICON[k]}"/></svg>`;
export function drawIcon(x, k, cx, cy, size, fill, light) {
  const p = new Path2D(ICON[k]), s = size / 24;
  x.save(); x.translate(cx - size / 2, cy - size / 2 + (light ? s * .5 : 0)); x.scale(s, s);
  if (light) { x.save(); x.translate(0, .55); x.fillStyle = light; x.fill(p, 'evenodd'); x.restore(); }
  x.fillStyle = fill; x.fill(p, 'evenodd'); x.restore();
}

// Знаки ходов: рисунок свой, поле 24×24 вокруг нуля, линии толщиной 3.4. Один и тот же на доске, в просмотре и в списке ходов. Слова и смысл — MARKS в js/marks.js
const BANG = 'M0 -7V1.2', HOOK = 'M-3.5 -4.1A3.7 3.7 0 1 1 1.700 -.6C.5 .2 0 .7 0 2', SPOT = 'M0 6.600V6.610'; // палочка, крючок, точка
const two = (a, b, x = -4.1, y = 4.1, k = .86) => [[a, x, k], [b, y, k]], one = (a) => [[a, 0, 1.08]];
export const SIGN = {
  brill: { bg: '#12a594', fg: '#fff', p: two(BANG, BANG) }, strong: { bg: '#2f74d0', fg: '#fff', p: one(BANG) }, best: { bg: '#4f9a34', fg: '#fff', star: true },
  slip: { bg: '#f2c230', fg: '#33230a', p: two(HOOK, BANG, -3.5, 5) }, error: { bg: '#ee8122', fg: '#fff', p: one(HOOK) }, blunder: { bg: '#d4302b', fg: '#fff', p: two(HOOK, HOOK, -4.5, 4.9, .8) }
};
const STAR = 'M0 -8.2L2.3 -2.9L8 -2.4L3.7 1.400L5 7L0 4L-5 7L-3.7 1.400L-8 -2.4L-2.3 -2.9Z';
export const sign = (id, label = '') => { const s = SIGN[id]; if (!s) return ''; return `<svg class="sign" viewBox="-12 -12 24 24" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><circle r="11.500" fill="${s.bg}"/>${s.star ? `<path d="${STAR}" fill="${s.fg}"/>` : `<g fill="none" stroke="${s.fg}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">${s.p.map(([d, x, k]) => `<path transform="translate(${x}) scale(${k})" d="${d}${SPOT}"/>`).join('')}</g>`}</svg>`; };
export function drawSign(x, id, n) { // на доску: круг с тёмным ободком, чтобы читался и на светлой клетке
  const s = SIGN[id], k = n / 27; x.save(); x.translate(n / 2, n / 2); x.scale(k, k); x.fillStyle = 'rgba(8,13,30,.92)'; x.beginPath(); x.arc(0, 0, 13.2, 0, 7); x.fill(); x.fillStyle = s.bg; x.beginPath(); x.arc(0, 0, 11.6, 0, 7); x.fill();
  if (s.star) { x.fillStyle = s.fg; x.fill(new Path2D(STAR)); } else { x.strokeStyle = s.fg; x.lineWidth = 3.4; x.lineCap = x.lineJoin = 'round'; for (const [d, dx, z] of s.p) { x.save(); x.translate(dx, 0); x.scale(z, z); x.stroke(new Path2D(d + SPOT)); x.restore(); } } x.restore();
}
