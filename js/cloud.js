// Облако: у каждой полки (js/progress.js) своя связь (js/cloud-common.js — общий файл приложений владельца, здесь его не менять) и одно окно на всех.
// Окно: вход по личному коду, чьи партии открыты, имя полки, «Выйти и убрать с устройства». Код целиком на экране не показываем.
// app: { busy(), fresh(id), ask(id, партия), open(id) — открыть полку, changed() — поменялось состояние }
/* global cloudMake, cloudCode, cloudSig, CLOUD_TXT, CLOUD_IN */
const $ = (s) => document.querySelector(s), esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
CLOUD_TXT.size = 'Партии не помещаются в облако. Они остались на этом устройстве.'; // сохранения в файл в шахматах нет
CLOUD_IN.old = 'Этот браузер слишком старый для облака. Партии остаются на устройстве.';
CLOUD_IN.full = 'Браузер не даёт сохранять данные на этом устройстве.';

export class Cloud {
  constructor(shelves, app) { this.T = shelves; this.app = app; this.c = new Map(); this.view = ''; this.apart = false; this.busy = false; this.draw(); this.bind(); }
  link(id) { // связь полки: живёт до конца, чтобы ответ, пришедший после переключения, лёг на свою полку
    let c = this.c.get(id); if (!c) { c = cloudMake(this.T.own(id, this.app)); c.changed = () => this.changed(id); this.c.set(id, c); } return c;
  }
  get now() { return this.link(this.T.on); }
  start() { // запуск игры: открытая полка сверяется с облаком, у остальных уходит то, что не успело уйти
    const l = this.T.list.filter((x) => this.T.coded(x.id)); if (!l.length) return Promise.resolve();
    for (const x of l) this.run(x.id); return this.T.coded(this.T.on) ? this.now.sync({}) : Promise.resolve();
  }
  run(id) { const c = this.link(id); if (!c.started) { c.started = true; c.start(); } }
  touch() { if (!this.T.coded(this.T.on)) return; this.now.touch(); this.now.save(); }
  changed(id) { if (id === this.T.on) { this.row(); this.app.changed(); } if ($('#dlgCloud').open && !this.busy) this.draw(); }

  // ---------- вход, переключение, выход ----------
  sig(id) { const c = this.T.get(id, 'cloud', null); return (c && c.was) || ''; }
  async login(text) { // '' — готово, иначе ключ в CLOUD_IN
    const T = this.T, code = cloudCode(text); if (!code) return 'form';
    const s = cloudSig(code), was = T.list.find((x) => this.sig(x.id) === s); // этот код здесь уже есть — открываем его полку, второй не заводим
    const id = was ? was.id : !this.sig(T.on) && !(this.apart && !T.empty(T.on)) ? T.on : T.add(), r = await this.link(id).login(code);
    if (r) { if (!was && id !== T.on) this.forget(id); return r; }
    this.run(id); if (id !== T.on) this.app.open(id); return '';
  }
  open(id) { if (id === this.T.on) return; const old = this.T.on; if (this.T.coded(old)) this.link(old).sync({}); this.app.open(id); if (this.T.coded(id)) { this.run(id); this.link(id).sync({ read: 1 }); } this.view = ''; this.draw(); this.row(); }
  forget(id) { this.link(id).out(); this.c.delete(id); this.T.drop(id); }
  leave() { const T = this.T, id = T.on, next = T.list.find((x) => x.id !== id && T.coded(x.id)); this.app.open(next ? next.id : '', () => this.forget(id)); if (next) { this.run(next.id); this.link(next.id).sync({ read: 1 }); } this.view = ''; this.draw(); this.row(); }

  // ---------- окно ----------
  mask(id) { const c = this.T.get(id, 'cloud', null); return c && c.code ? '••••-' + c.code.slice(-4) : ''; }
  name(x) { return x.name || (this.T.coded(x.id) ? 'Код ' + this.mask(x.id) : 'Без кода'); }
  state() { return this.now.on() ? this.now.state : null; }
  row() { // строка в настройках
    const s = this.state(), x = this.T.list.find((q) => q.id === this.T.on), t = !s ? 'нет' : s[1] === 'ok' ? 'сохранено' : s[1] === 'bad' ? 'нужно внимание' : ['net', 'offline'].includes(s[0]) ? 'нет связи' : 'сохраняю';
    $('#cloudVal').innerHTML = (x.name ? `<em>${esc(x.name)}</em> · ` : '') + t; $('#cloudVal').classList.toggle('bad', !!s && s[1] === 'bad');
  }
  shelves() { const T = this.T; return T.list.filter((x) => x.id === T.on || T.coded(x.id) || !T.empty(x.id)); }
  draw() {
    const T = this.T, el = $('#cloudBox'), s = this.state(), l = this.shelves(), many = l.length > 1, form = this.view === 'form' || (!s && !many), x = T.list.find((q) => q.id === T.on);
    if (el.querySelector('input') && el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && this.drawn === (form ? 'form' : 'name')) { this.line(); return; } // человек печатает — поле не трогаем
    this.drawn = form ? 'form' : 'name';
    if (form) {
      const mine = !this.sig(T.on) && !T.empty(T.on);
      el.innerHTML = `<p>С личным кодом партии, счёт и настройки сохраняются и видны на всех ваших устройствах. Код выдаёт автор игры, вводится он один раз. Без кода всё работает так же, только партии хранятся на этом устройстве.</p>
        ${mine ? `<h3>Партии, которые уже есть здесь</h3><div class="seg" id="cloudApart"><button type="button" data-v="join" aria-pressed="${!this.apart}">Добавить к коду</button><button type="button" data-v="apart" aria-pressed="${this.apart}">Оставить отдельно</button></div>` : ''}
        <h3><label for="cloudCode">Личный код</label></h3><form id="cloudForm"><input id="cloudCode" type="text" placeholder="ABCD-2345" maxlength="14" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go"><button type="submit" class="btn">Войти</button></form>
        <p class="hint" id="cloudMsg" role="status"></p>${s || many ? '<button type="button" class="btn sec" data-c="back">Назад</button>' : ''}`;
      return;
    }
    const rows = many ? `<h3>Чьи партии открыты</h3><div class="shelves">${l.map((q) => `<button type="button" class="shelf" data-shelf="${q.id}" aria-pressed="${q.id === T.on}"><b>${esc(this.name(q))}</b>${q.name && T.coded(q.id) ? `<span>${this.mask(q.id)}</span>` : ''}</button>`).join('')}</div>` : '';
    if (this.view === 'out') {
      const ok = !s || s[1] === 'ok';
      el.innerHTML = s ? `<p>${ok ? 'Партии останутся в облаке. Здесь их не будет, пока вы снова не введёте этот код.' : '<b class="bad">Последние партии ещё не сохранены в облаке.</b> Если убрать их сейчас, они пропадут.'}</p>
        ${ok ? '' : '<button type="button" class="btn" data-c="again">Сначала сохранить</button>'}<button type="button" class="btn ${ok ? '' : 'sec bad'}" data-c="leave">${ok ? 'Убрать с устройства' : 'Всё равно убрать'}</button><button type="button" class="btn sec" data-c="back">Отмена</button>`
        : '<p><b class="bad">Эти партии есть только здесь.</b> Если убрать их, они пропадут.</p><button type="button" class="btn sec bad" data-c="leave">Всё равно убрать</button><button type="button" class="btn sec" data-c="back">Отмена</button>';
      return;
    }
    el.innerHTML = `<p id="cloudLine" role="status"></p>${s && s[1] === 'bad' ? '<button type="button" class="btn sec" data-c="again">Повторить</button>' : ''}${rows}
      ${many ? `<h3><label for="cloudName">Имя</label></h3><input id="cloudName" type="text" maxlength="24" placeholder="Например, Папа" autocomplete="off" enterkeyhint="done" value="${esc(x.name)}"><p class="hint">Видно только на этом устройстве, в облако не уходит.</p>` : ''}
      <button type="button" class="btn sec" data-c="form">${s ? 'Добавить другой код' : 'Ввести личный код'}</button><button type="button" class="btn sec" data-c="out">Выйти и убрать с устройства</button>`;
    this.line();
  }
  line() { const e = $('#cloudLine'), s = this.state(); if (!e) return; const cut = s && s[0] === 'ok' && this.now.cut; e.textContent = !s ? 'Эти партии хранятся только на этом устройстве.' : CLOUD_TXT[s[0]] + (s[0] === 'ok' && this.shelves().length < 2 ? ` · код\u00a0${this.mask(this.T.on).replace('-', '\u2011')}` : '') + (cut ? `. У старых партий сохранён только итог: ${cut}` : ''); e.className = s ? s[1] : ''; }
  bind() {
    const el = $('#cloudBox'), say = (t, bad) => { const m = $('#cloudMsg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || this.busy) return; const a = b.dataset.c;
      if (b.dataset.shelf !== undefined) { this.open(b.dataset.shelf); return; }
      if (b.closest('#cloudApart')) { this.apart = b.dataset.v === 'apart'; el.querySelectorAll('#cloudApart button').forEach((q) => q.setAttribute('aria-pressed', String(q === b))); return; }
      if (a === 'again') { this.now.again(); this.draw(); } else if (a === 'leave') this.leave(); else if (a) { this.view = a === 'back' ? '' : a; this.draw(); if (a === 'form') $('#cloudCode').focus(); }
    });
    // имя: окно целиком не перерисовываем — кнопка, которой коснулись, должна дожить до нажатия
    el.addEventListener('change', (e) => { if (e.target.id === 'cloudName') { const x = this.T.list.find((q) => q.id === this.T.on), b = el.querySelector(`[data-shelf="${x.id}"] b`); this.T.rename(x.id, e.target.value); this.row(); if (b) b.textContent = this.name(x); } });
    el.addEventListener('keydown', (e) => { if (e.target.id === 'cloudName' && e.key === 'Enter') e.target.blur(); });
    el.addEventListener('input', (e) => { if (e.target.id === 'cloudCode') say(''); });
    el.addEventListener('submit', async (e) => {
      e.preventDefault(); if (this.busy) return; const i = $('#cloudCode'), b = el.querySelector('#cloudForm button');
      this.busy = true; b.disabled = i.readOnly = true; say('Проверяю…'); let r; try { r = await this.login(i.value); } catch (x) { console.error(x); r = 'busy'; } this.busy = false; b.disabled = i.readOnly = false;
      if (r) { say(CLOUD_IN[r] || CLOUD_IN.busy, true); return; }
      i.blur(); this.view = ''; this.apart = false; this.draw(); this.row();
    });
  }
  window() { this.view = ''; this.apart = false; this.drawn = ''; this.draw(); if (this.now.on() && this.now.state[1] === 'wait') this.now.save(); }
}
