// Служебный файл (service worker): приложение открывается с устройства сразу, даже без сети,
// а новая версия скачивается в фоне и включается, когда приложение свернули или открыли заново.
// - У каждой версии своя копия файлов. Метку версии сюда и в index.html ставит tools/stamp.py, она одна и та же.
// - Новая копия принимается только целиком и только если страница в ней — той же версии: сразу после выкладки серверы
//   несколько минут отдают то новые файлы, то прежние. Не сошлось — работает прежняя копия, попробуем в следующий раз.
// - Копию на устройстве стёрли (целиком или частично) — при открытии с интернетом она докачивается сама (repair).
// - Когда новая версия включена, страница узнаёт об этом по событию controllerchange (блок «обновление в фоне» в index.html).
const BUILD = '2027-01-02·4495cfc2';
// Все файлы сайта, кроме самого sw.js. './' — это index.html. Добавили картинку — впишите: 'img/cat.png'.
const FILES = [
  './',
  'lib/three.js',
  'lib/chess.js',
  'js/app.js', 'js/progress.js', 'js/cloud.js', 'js/cloud-common.js', 'js/two.js', 'js/pair.js',
  'js/film.js', 'js/stage.js', 'js/prep.js', 'js/pace.js', 'js/heft.js', 'js/rubble.js', 'js/viewer.js', 'js/judge.js', 'js/review.js', 'js/marks.js', 'js/signs.js', 'js/intro.js',
  'js/hall.js',
  'js/stone.js',
  'js/bots.js',
  'js/sound.js', 'js/foley.js', 'js/music.js',
  'js/icons.js', 'js/mind.js', 'js/people.js', 'js/talk.js', 'js/faces.js',
  'engine/stockfish-19-lite-single.js',
  'engine/stockfish-19-lite-single.wasm',
  'models/title.bin',
  'models/pawn.bin',
  'models/pawn-n.webp',
  'models/pawn-d.webp',
  'models/knight.bin',
  'models/knight-n.webp',
  'models/knight-d.webp',
  'models/bishop.bin',
  'models/bishop-n.webp',
  'models/bishop-d.webp',
  'models/rook.bin',
  'models/rook-n.webp',
  'models/rook-d.webp',
  'models/queen.bin',
  'models/queen-n.webp',
  'models/queen-d.webp',
  'models/king.bin',
  'models/king-n.webp',
  'models/king-d.webp',
  'img/board-c.webp',
  'img/board-n.webp',
  'img/floor-c.webp',
  'img/wall-c.webp',
  'img/grain.webp',
  'img/icon.png', 'img/intro-smash.webp', 'img/intro-kings.webp', 'img/intro-kings-lit.webp', 'img/intro-knight.webp',
  'licenses/stockfish-GPL-3.0.txt',
  'licenses/three-MIT.txt',
  'licenses/chess.js-BSD-2.txt',
];

// Адрес github.io общий для всех приложений, поэтому имя копии берём из адреса приложения. Вручную не прописывать.
const BASE = new URL(self.registration.scope).pathname; // например, /drobi/
const MINE = 'app:' + BASE + ':';
const CACHE = MINE + BUILD;
const HOME = new URL('./', self.registration.scope).href;
const URLS = new Set(FILES.map((f) => new URL(f, HOME).href));

async function load(cache, url) {
  // метка в адресе — чтобы не получить прежний файл из кэша браузера или GitHub Pages
  const r = await fetch(new Request(url + '?v=' + encodeURIComponent(BUILD), { cache: 'reload' }));
  if (r.status !== 200) throw new Error(url + ': ' + r.status);
  if (url === HOME) {
    const text = await r.clone().text();
    if (!text.includes('<meta name="app-build" content="' + BUILD + '">')) throw new Error('страница другой версии');
  }
  await cache.put(url, r);
}
async function install() {
  try {
    const cache = await caches.open(CACHE);
    await Promise.all([...URLS].map((u) => load(cache, u)));
  } catch (e) {
    await caches.delete(CACHE);
    throw e;
  }
  await self.skipWaiting();
}
// Каких-то файлов своей версии на устройстве нет — докачиваем. Сначала страница: если на сайте уже другая версия,
// load остановится на сверке меток и ничего не запишет. Нет связи — тоже ничего страшного: попробуем при следующем открытии.
let repairing = null;
async function repair() {
  const cache = await caches.open(CACHE);
  const have = await Promise.all([...URLS].map((u) => cache.match(u)));
  const lost = [...URLS].filter((u, i) => !have[i]);
  if (!lost.length) return;
  await load(cache, HOME);
  await Promise.all(lost.filter((u) => u !== HOME).map((u) => load(cache, u)));
}
self.addEventListener('install', (e) => e.waitUntil(install()));
self.addEventListener('activate', (e) => {
  // удаляем только свои прежние копии; чужие не трогаем
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(MINE) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// страница спрашивает, какая версия лежит на устройстве
self.addEventListener('message', (e) => { if (e.data === 'build' && e.ports[0]) e.ports[0].postMessage(BUILD); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Range — звук и видео: Safari ждёт от них ответ по частям, поэтому такие запросы идут в сеть
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.searchParams.has('upd')) return; // так проверяли обновление прежние версии шаблона — им нужен ответ сайта
  let url = u.origin + u.pathname;
  if (url === HOME + 'index.html') url = HOME;
  if (!URLS.has(url)) return; // не наш файл — из сети
  const answer = caches.open(CACHE).then((c) => c.match(url)).catch(() => null).then((r) => r || fetch(req));
  e.respondWith(answer);
  // приложение открыли: сначала отдаём страницу, потом проверяем, цела ли копия, — открытие не ждёт
  if (req.mode === 'navigate' && url === HOME) {
    e.waitUntil(answer.catch(() => {}).then(() => (repairing = repairing || repair().catch(() => {}).then(() => { repairing = null; }))));
  }
});
