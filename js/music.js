// Мелодия «Пустой зал»: своя, щипковые струны и далёкие голоса. Ре минор, четыре четверти, такт — BAR секунд. По умолчанию выключена.
export const BAR = 4.2;
const N = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, midi = (s) => 12 * (+s.at(-1) + 1) + N[s[0]] + (s[1] === 'b' ? -1 : s[1] === '#' ? 1 : 0); // 'Bb3' → 58
// Аккомпанемент: восьмые по аккорду. Мелодия: 'нота@доля', доли с 1; звёздочка — стеклянный отзвук октавой выше. Голоса тянутся весь такт
const SONG = [
  ['D2 A2 E3 F3 A3 F3 E3 A2', 'A4@3 E5@4', 'D3 A3'],
  ['D2 A2 E3 F3 A3 F3 E3 A2', 'F5@1 E5@3.5 D5@4', 'D3 A3'],
  ['Bb1 F2 D3 E3 A3 E3 D3 F2', 'E5@1* A4@4', 'D3 F3'],
  ['Bb1 F2 D3 E3 A3 E3 D3 F2', 'D5@1.5 C5@3', 'D3 F3'],
  ['G2 D3 E3 Bb3 D3 Bb3 E3 D3', 'Bb4@1 D5@2.5 E5@4', 'D3 Bb3'],
  ['Eb2 Bb2 D3 G3 Bb3 G3 D3 Bb2', 'G5@1* F5@3 D5@4', 'Eb3 G3'],
  ['A2 E3 G3 Bb3 D3 Bb3 G3 E3', 'D5@1 Bb4@3', 'E3 A3'],
  ['A2 E3 G3 C#4 - - - -', 'C#5@1.5 E5@3', 'E3 A3'],
  ['D2 A2 E3 F3 A3 F3 E3 A2', 'A4@2.5 E5@3.5', 'D3 A3'],
  ['D2 A2 E3 F3 A3 F3 E3 A2', 'F5@1 G5@2.5 A5@3.5', 'D3 A3'],
  ['F2 C3 D3 Ab3 C4 Ab3 D3 C3', 'Ab5@1* F5@3 D5@4', 'D3 Ab3'],
  ['Eb2 Bb2 D3 G3 Bb3 G3 D3 Bb2', 'G5@1 D5@2.5 Bb4@4', 'Eb3 G3'],
  ['Bb1 F2 D3 E3 A3 E3 D3 F2', 'A4@1 E5@3*', 'D3 F3'],
  ['G2 D3 E3 Bb3 D3 Bb3 E3 D3', 'D5@1 Bb4@3 A4@4', 'D3 Bb3'],
  ['A2 E3 G3 D4 - C#4 - -', 'G4@1.5 E4@3', 'E3 A3'],
  ['D2 A2 E3 A3 - - - -', 'D5@1* A4@2.5 E5@4*', 'D3 A3'],
  ['D2 - - - A2 - - -', '', 'D3 A3'],
];
const HARP = [['pluckL', 45], ['pluckM', 57], ['pluckH', 69]];
const pluck = (m) => { const [n, b] = HARP.reduce((a, c) => (Math.abs(c[1] - m) < Math.abs(a[1] - m) ? c : a)); return [n, 2 ** ((m - b) / 12)]; };

// Все ноты круга по порядку: { t — секунда, name — образец из js/foley.js, rate, vol, sec — сколько держать (только голоса), pan }
export const NOTES = SONG.flatMap(([low, top, pad], i) => {
  const t0 = i * BAR, l = [], soft = (j) => 1 + .16 * Math.sin(i * 7.3 + j * 4.1), late = (j) => .012 + .012 * Math.sin(i * 3.7 + j * 9.7); // живая рука: чуть неровно
  low.split(' ').forEach((n, j) => { if (n !== '-') { const [name, rate] = pluck(midi(n)); l.push({ t: t0 + j * BAR / 8 + late(j), name, rate, vol: (j ? .30 : .52) * soft(j), pan: -.25 + j * .05 }); } });
  if (top) top.split(' ').forEach((s, j) => { const [n, b] = s.replace('*', '').split('@'), t = t0 + (+b - 1) * BAR / 4 + late(j + 9), [name, rate] = pluck(midi(n)); l.push({ t, name, rate, vol: .66 * soft(j + 5), pan: .22 }); if (s.endsWith('*')) l.push({ t: t + .03, name: 'glass', rate: 2 ** ((midi(n) - 62) / 12), vol: .13, pan: .5 }); });
  pad.split(' ').forEach((n, j) => l.push({ t: t0, name: 'breath', rate: 2 ** ((midi(n) - 50) / 12), vol: .15 - j * .05, sec: BAR, pan: j ? .4 : -.4 }));
  return l;
}).sort((a, b) => a.t - b.t);
export const LONG = SONG.length * BAR;
