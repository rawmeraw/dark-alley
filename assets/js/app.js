/* Мини-приложение «Рок-клуб Тёмная Аллея» (VK Mini App).
   Данные — api/v1/venue/dark_alley/ на permlive.ru.
   Вкладки: Афиша (слайдеры ближайших/прошедших), Карта, О клубе,
   Управление (CRUD концертов для менеджера площадки). */

const bridge = window.vkBridge;
try { bridge && bridge.send('VKWebAppInit'); } catch (e) {}
try { bridge && bridge.send('VKWebAppSetViewSettings', { status_bar_style: 'light', action_bar_color: '#ffffff' }); } catch (e) {}

// ?api=http://host:port/api/v1 — переопределение для локальной отладки.
const API = new URLSearchParams(location.search).get('api') || 'https://permlive.ru/api/v1';
const PLACE_SLUG = 'dark_alley';
const VENUE_NAME = 'Тёмная Аллея';
const TOKEN_KEY = 'dark_alley_token';
// Как на сайте и в vkminiapp_new: слайдер — не больше 10 карточек,
// остальные предстоящие уходят в таймлайн «Вся афиша».
const SLIDER_LIMIT = 10;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const state = {
  venue: null,
  upcoming: [],
  past: [],
  token: localStorage.getItem(TOKEN_KEY) || '',
  isManager: false,
};

/* ---------- helpers ---------- */

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const WD = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];

function parseISO(s) {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return y ? new Date(y, m - 1, d) : null;
}
function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtDate(iso) {
  const d = parseISO(iso); if (!d) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function fmtDateTime(iso, time) {
  const d = parseISO(iso); if (!d) return '';
  const t = time ? ` ${String(time).slice(0, 5)}` : '';
  return `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${t}`;
}
function fmtPrice(c) {
  if (c.price === 0) return 'бесплатно';
  if (c.price) return `${c.price} ₽`;
  return '';
}
function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('pl-toast--show');
  setTimeout(() => el.classList.remove('pl-toast--show'), 2200);
}

async function api(path, opts = {}) {
  const headers = { 'Accept': 'application/json' };
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (state.token) headers['Authorization'] = 'Token ' + state.token;
  const resp = await fetch(API + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await resp.json(); } catch (e) { /* пустой ответ */ }
  return { ok: resp.ok, status: resp.status, data };
}

/* ---------- табы ---------- */

function showTab(name) {
  $$('.view').forEach(v => v.classList.remove('view--active'));
  const view = $('#view-' + name);
  if (view) view.classList.add('view--active');
  $$('.pl-tabbar__btn').forEach(b => {
    const active = b.dataset.tab === name;
    b.classList.toggle('pl-tabbar__btn--active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  window.scrollTo(0, 0);
  if (name === 'map') initVenueMap();
  if (name === 'admin') renderAdmin();
}

$$('.pl-tabbar__btn').forEach(b =>
  b.addEventListener('click', () => showTab(b.dataset.tab)));

/* ---------- слайдеры ---------- */

function bindSliderArrows(root) {
  const row = root.querySelector('.horizontal-slider-row');
  const left = root.querySelector('.horizontal-slider-arrow.left');
  const right = root.querySelector('.horizontal-slider-arrow.right');
  if (!row) return;
  const sync = () => {
    const max = row.scrollWidth - row.clientWidth;
    if (left) left.classList.toggle('hidden', row.scrollLeft <= 4);
    if (right) right.classList.toggle('hidden', row.scrollLeft >= max - 4);
  };
  if (left) left.addEventListener('click', () => row.scrollBy({ left: -row.clientWidth * 0.8, behavior: 'smooth' }));
  if (right) right.addEventListener('click', () => row.scrollBy({ left: row.clientWidth * 0.8, behavior: 'smooth' }));
  row.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync);
  requestAnimationFrame(sync);
}

function eventCardHTML(c) {
  const img = c.image
    ? `<img class="card-img" src="${esc(c.image)}" alt="${esc(c.title)}" loading="lazy" decoding="async">`
    : `<div class="card-img-placeholder"></div>`;
  const meta = [fmtDateTime(c.date, c.time), fmtPrice(c)].filter(Boolean).join(' · ');
  const cancelled = c.is_cancelled ? '<span class="venue-flag venue-flag--off">Отменён</span>' : '';
  const soldOut = c.is_sold_out ? '<span class="venue-flag">Распродано</span>' : '';
  const buy = (c.tickets && !c.is_cancelled && !c.is_sold_out)
    ? `<a class="card-buy-chip" href="${esc(c.tickets)}" target="_blank" rel="noopener" onclick="event.stopPropagation()"><i class="fa-solid fa-ticket"></i> ${c.price === 0 ? 'Бесплатно' : 'Купить билет'}</a>`
    : '';
  return `<article class="concert-card venue-card" data-id="${c.id}" role="button" tabindex="0"
      style="--card-bg-color:${esc(c.bg_color || '#f0ece6')}">
    <div class="card-img-wrapper">${img}${cancelled}${soldOut}${buy}</div>
    <div class="card-info">
      <h3 class="card-title">${esc(c.title)}</h3>
      <div class="card-meta">${esc(meta)}</div>
      <div class="card-footer"><div class="card-tags"></div></div>
    </div>
  </article>`;
}

function renderSlider(rowId, events) {
  const row = $('#' + rowId);
  if (!row) return;
  row.innerHTML = events.map(eventCardHTML).join('');
  bindSliderArrows(row.closest('.horizontal-slider'));
  row.querySelectorAll('.venue-card').forEach(card => {
    const open = () => openEventSheet(Number(card.dataset.id));
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
  });
}

function allEvents() { return [...state.upcoming, ...state.past]; }

function openEventSheet(id) {
  const c = allEvents().find(e => e.id === id);
  if (!c) return;
  const overlay = $('#event-sheet-overlay');
  const sheet = $('#event-sheet');
  const content = $('#sheet-content');
  const meta = [fmtDateTime(c.date, c.time), c.place?.name, fmtPrice(c)].filter(Boolean).join(' · ');
  content.innerHTML = `
    ${c.image ? `<img class="venue-sheet-img" src="${esc(c.image)}" alt="${esc(c.title)}">` : '<div class="venue-sheet-img--empty"><i class="fas fa-music"></i></div>'}
    <h3 class="venue-sheet-title">${esc(c.title)}</h3>
    <div class="venue-sheet-meta">${esc(meta)}</div>
    ${c.is_cancelled ? '<div class="venue-form-error">Концерт отменён</div>' : ''}
    ${c.is_sold_out ? '<div class="venue-form-error">Билеты распроданы</div>' : ''}
    ${c.price ? `<div class="venue-sheet-price">${esc(fmtPrice(c))}</div>` : ''}
    ${c.description ? `<div class="venue-sheet-desc">${esc(c.description)}</div>` : ''}
    <div class="venue-sheet-actions">
      ${c.tickets && !c.is_cancelled ? `<a class="pl-btn" href="${esc(c.tickets)}" target="_blank" rel="noopener"><i class="fas fa-ticket"></i> Купить билет</a>` : ''}
      ${c.url ? `<a class="pl-btn pl-btn--light" href="${esc(c.url)}" target="_blank" rel="noopener"><i class="fas fa-arrow-up-right-from-square"></i> На permlive.ru</a>` : ''}
    </div>`;
  overlay.classList.add('sheet-overlay--show');
  sheet.classList.add('sheet--open');
}

function closeSheet() {
  $('#event-sheet-overlay')?.classList.remove('sheet-overlay--show');
  $('#event-sheet')?.classList.remove('sheet--open');
}
$('#event-sheet-overlay')?.addEventListener('click', closeSheet);
$('#event-sheet .sheet__close')?.addEventListener('click', closeSheet);

/* ---------- афиша ---------- */

async function loadAfisha() {
  const [up, past] = await Promise.all([
    api(`/venue/${PLACE_SLUG}/events/?scope=upcoming&limit=50`),
    api(`/venue/${PLACE_SLUG}/events/?scope=past&limit=30`),
  ]);
  state.upcoming = up.ok ? (up.data.results || []) : [];
  state.past = past.ok ? (past.data.results || []) : [];

  renderSlider('upcoming-row', state.upcoming.slice(0, SLIDER_LIMIT));
  renderSlider('past-row', state.past.slice(0, SLIDER_LIMIT));
  renderTimeline(state.upcoming.slice(SLIDER_LIMIT));
  const hasAny = state.upcoming.length || state.past.length;
  $('#afisha-empty').style.display = hasAny ? 'none' : '';
  $('#afisha-upcoming').style.display = state.upcoming.length ? '' : 'none';
  $('#afisha-past').style.display = state.past.length ? '' : 'none';

  renderMapNext();
}

/* Таймлайн предстоящих сверх слайдера — разметка строк как на сайте
   (.schedule-day/.schedule-event), клик открывает шторку события. */
function renderTimeline(events) {
  const wrap = $('#afisha-timeline');
  const box = $('#concert-container');
  if (!wrap || !box) return;
  if (!events.length) { wrap.style.display = 'none'; box.innerHTML = ''; return; }
  wrap.style.display = '';

  const todayISO = toISO(new Date());
  const tmr = parseISO(todayISO); tmr.setDate(tmr.getDate() + 1);
  const tmrISO = toISO(tmr);

  const groups = {};
  events.forEach(c => { (groups[c.date] = groups[c.date] || []).push(c); });

  box.innerHTML = Object.keys(groups).sort().map(date => {
    const isToday = date === todayISO, isTomorrow = date === tmrISO;
    const d = parseISO(date);
    const label = isToday ? 'Сегодня'
      : isTomorrow ? 'Завтра'
      : `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    const rows = groups[date]
      .slice()
      .sort((a, b) => String(a.time || '99:99').localeCompare(String(b.time || '99:99')))
      .map(c => {
        const meta = [c.place?.name, c.tags?.[0]?.name, fmtPrice(c)].filter(Boolean).join(' › ');
        return `<div class="schedule-event" data-id="${c.id}">
          <span class="schedule-time">${esc((c.time || '').slice(0, 5))}</span>
          <span class="schedule-title">${esc(c.title)}${c.is_cancelled ? ' <span class="venue-flag venue-flag--off">отменён</span>' : ''}</span>
          <span class="schedule-details">${esc(meta)}</span>
        </div>`;
      }).join('');
    return `<div class="schedule-day" data-date="${esc(date)}">
      <div class="schedule-day-title"><i class="fa-solid fa-calendar"></i> ${esc(label)}</div>
      <div class="schedule-day-events">${rows}</div>
    </div>`;
  }).join('');

  box.querySelectorAll('.schedule-event').forEach(row =>
    row.addEventListener('click', () => openEventSheet(Number(row.dataset.id))));
}

function renderMapNext() {
  const wrap = $('#map-next');
  const list = $('#map-next-list');
  if (!wrap || !list) return;
  const next = state.upcoming.slice(0, 5);
  if (!next.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  list.innerHTML = next.map(c => {
    const d = parseISO(c.date);
    const dd = d ? `<b>${d.getDate()}</b>${MONTHS[d.getMonth()].slice(0, 3)}` : '';
    return `<div class="venue-map-next__row" data-id="${c.id}" role="button" tabindex="0">
      <div class="venue-map-next__date">${dd}</div>
      <div style="flex:1;min-width:0">
        <div class="venue-map-next__title">${esc(c.title)}</div>
        <div class="venue-map-next__meta">${esc([c.time ? String(c.time).slice(0,5) : '', fmtPrice(c)].filter(Boolean).join(' · '))}</div>
      </div>
      <i class="fas fa-chevron-right" style="color:#ccc"></i>
    </div>`;
  }).join('');
  list.querySelectorAll('.venue-map-next__row').forEach(row => {
    const open = () => openEventSheet(Number(row.dataset.id));
    row.addEventListener('click', open);
    row.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
  });
}

/* ---------- площадка / карта / «о клубе» ---------- */

function vkLink(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(club|public|event)\d+$/i.test(s)) return 'https://vk.com/' + s;
  return '';
}

function renderAbout() {
  const v = state.venue;
  const box = $('#venue-about');
  if (!box) return;
  if (!v) { box.innerHTML = '<div class="venue-empty"><i class="fas fa-circle-info"></i><p>Не удалось загрузить информацию.</p></div>'; return; }
  const avatar = v.avatar
    ? `<img class="venue-about__avatar" src="${esc(v.avatar)}" alt="${esc(v.name)}">`
    : `<div class="venue-about__avatar venue-about__avatar--empty"><i class="fas fa-music"></i></div>`;
  const vk = vkLink(v.link);
  box.innerHTML = `
    <div class="venue-about__head">${avatar}
      <div>
        <h1 class="venue-about__name">${esc(v.name)}</h1>
        <div class="venue-about__addr">${esc(v.address || 'Пермь')}</div>
      </div>
    </div>
    <div class="venue-about__stats">
      <div class="venue-about__stat"><b>${v.counts?.upcoming ?? 0}</b><span>предстоит</span></div>
      <div class="venue-about__stat"><b>${v.counts?.past ?? 0}</b><span>прошло</span></div>
    </div>
    <div class="venue-about__actions">
      ${v.phone ? `<a class="pl-btn pl-btn--light" href="tel:${esc(v.phone.replace(/[^\d+]/g, ''))}"><i class="fas fa-phone"></i> ${esc(v.phone)}</a>` : ''}
      ${v.lat != null ? `<a class="pl-btn pl-btn--light" href="https://yandex.ru/maps/?rtext=~${v.lat},${v.lng}&rtt=auto" target="_blank" rel="noopener"><i class="fas fa-diamond-turn-right"></i> Маршрут</a>` : ''}
      ${vk ? `<a class="pl-btn pl-btn--light" href="${esc(vk)}" target="_blank" rel="noopener"><i class="fab fa-vk"></i> ВКонтакте</a>` : ''}
    </div>
    ${v.description ? `<div class="venue-about__desc">${esc(v.description)}</div>` : ''}`;
}

let mapInited = false;
function initVenueMap() {
  if (mapInited || !state.venue || state.venue.lat == null) return;
  mapInited = true;
  if (window.VenueMap) window.VenueMap.init(state.venue);
}

async function loadVenue() {
  const resp = await api(`/venue/${PLACE_SLUG}/`);
  if (resp.ok && resp.data) {
    state.venue = resp.data;
    const clean = s => String(s || '').replace(/[«»"]/g, '').trim();
    // В шапке — короткое имя без «Рок-клуб», в title — полное.
    $('#header-venue-title').textContent = clean(resp.data.name)
      .replace(/^рок-клуб\s*/i, '') || VENUE_NAME;
    document.title = `${clean(resp.data.name) || VENUE_NAME} — афиша — VK Mini App`;
  }
  renderAbout();
}

/* ---------- админка ---------- */

function adminToken() { return state.token; }

async function checkManager() {
  if (!state.token) { state.isManager = false; return false; }
  const resp = await api(`/venue/${PLACE_SLUG}/manage/events/`);
  state.isManager = resp.ok;
  return state.isManager;
}

function showAdminState() {
  const login = $('#admin-login'), panel = $('#admin-panel'), denied = $('#admin-denied');
  if (!state.token) {
    login.style.display = ''; panel.style.display = 'none'; denied.style.display = 'none';
    return;
  }
  if (state.isManager) {
    login.style.display = 'none'; panel.style.display = ''; denied.style.display = 'none';
  } else {
    login.style.display = 'none'; panel.style.display = 'none'; denied.style.display = '';
  }
}

async function renderAdmin() {
  await checkManager();
  showAdminState();
  if (state.isManager) loadAdminEvents();
}

function fmtAdminMeta(c) {
  return [fmtDate(c.date), c.time ? String(c.time).slice(0, 5) : '', fmtPrice(c)]
    .filter(Boolean).join(' · ');
}

async function loadAdminEvents() {
  const box = $('#admin-events');
  const resp = await api(`/venue/${PLACE_SLUG}/manage/events/`);
  if (!resp.ok) { box.innerHTML = '<div class="venue-empty"><p>Не удалось загрузить список.</p></div>'; return; }
  const events = resp.data.results || [];
  formEvents = events;
  if (!events.length) {
    box.innerHTML = '<div class="venue-empty"><i class="fas fa-calendar-plus"></i><p>Концертов пока нет — добавьте первый.</p></div>';
    return;
  }
  box.innerHTML = events.map(c => `
    <div class="venue-admin-event" data-id="${c.id}">
      ${c.image ? `<img class="venue-admin-event__thumb" src="${esc(c.image)}" alt="">` : '<div class="venue-admin-event__thumb"><i class="fas fa-music"></i></div>'}
      <div class="venue-admin-event__info">
        <p class="venue-admin-event__title">${esc(c.title)}</p>
        <div class="venue-admin-event__meta">${esc(fmtAdminMeta(c))}</div>
        <div class="venue-admin-event__flags">
          ${c.is_published ? '' : '<span class="venue-flag venue-flag--off">Черновик</span>'}
          ${c.is_cancelled ? '<span class="venue-flag venue-flag--off">Отменён</span>' : ''}
          ${c.is_sold_out ? '<span class="venue-flag">Распродано</span>' : ''}
        </div>
      </div>
      <div class="venue-admin-event__btns">
        <button type="button" class="venue-icon-btn" data-edit="${c.id}" aria-label="Редактировать"><i class="fas fa-pen"></i></button>
        <button type="button" class="venue-icon-btn venue-icon-btn--danger" data-del="${c.id}" aria-label="Удалить"><i class="fas fa-trash"></i></button>
      </div>
    </div>`).join('');
  box.querySelectorAll('[data-edit]').forEach(b =>
    b.addEventListener('click', () => openEventForm(Number(b.dataset.edit))));
  box.querySelectorAll('[data-del]').forEach(b =>
    b.addEventListener('click', () => deleteEvent(Number(b.dataset.del))));
}

/* --- удаление --- */

async function deleteEvent(id) {
  if (!confirm('Удалить концерт? Действие необратимо.')) return;
  const resp = await api(`/venue/${PLACE_SLUG}/manage/events/${id}/`, { method: 'DELETE' });
  if (resp.ok) {
    toast(resp.data?.unpublished ? 'Скрыт с публикации' : 'Концерт удалён');
    await Promise.all([loadAdminEvents(), loadAfisha(), loadVenue()]);
  } else {
    toast('Ошибка удаления');
  }
}

/* --- форма концерта --- */

let formEvents = [];

function openEventForm(id) {
  const c = id ? formEvents.find(e => e.id === id) : null;
  const overlay = $('#event-form-overlay'), sheet = $('#event-form-sheet');
  $('#event-form-content').innerHTML = `
    <h3 class="venue-sheet-title">${c ? 'Редактировать концерт' : 'Новый концерт'}</h3>
    <form id="event-form" class="venue-form">
      <label>Название<input type="text" name="title" required maxlength="100" value="${esc(c?.title || '')}"></label>
      <div class="venue-form-row">
        <label>Дата<input type="date" name="date" required value="${esc(c?.date || '')}"></label>
        <label>Время<input type="time" name="time" value="${esc((c?.time || '').slice(0, 5))}"></label>
      </div>
      <div class="venue-form-row">
        <label>Цена, ₽<input type="number" name="price" min="0" max="65535" value="${c?.price ?? ''}"></label>
        <label>Цена до, ₽<input type="number" name="price_max" min="0" max="65535" value="${c?.price_max ?? ''}"></label>
      </div>
      <label>Описание<textarea name="description">${esc(c?.description || '')}</textarea></label>
      <label>Картинка (URL)<input type="text" name="image" value="${esc(c?.image_raw || '')}" placeholder="https://…"></label>
      <label>Ссылка на билеты<input type="text" name="tickets" value="${esc(c?.tickets_raw || '')}" placeholder="https://…"></label>
      <label>Ссылка-источник<input type="text" name="link" value="${esc(c?.link || '')}" placeholder="https://…"></label>
      <label class="venue-form-check"><input type="checkbox" name="is_published" ${!c || c.is_published ? 'checked' : ''}> Опубликовано</label>
      <label class="venue-form-check"><input type="checkbox" name="is_cancelled" ${c?.is_cancelled ? 'checked' : ''}> Отменён</label>
      <label class="venue-form-check"><input type="checkbox" name="is_sold_out" ${c?.is_sold_out ? 'checked' : ''}> Билеты распроданы</label>
      <p class="venue-form-error" id="event-form-error" style="display:none"></p>
      <button type="submit" class="pl-btn">${c ? 'Сохранить' : 'Создать'}</button>
    </form>`;
  overlay.classList.add('sheet-overlay--show');
  sheet.classList.add('sheet--open');
  $('#event-form').addEventListener('submit', ev => submitEventForm(ev, c?.id || null));
}

async function submitEventForm(ev, id) {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const body = {
    title: f.get('title'),
    date: f.get('date'),
    time: f.get('time'),
    price: f.get('price') === '' ? null : Number(f.get('price')),
    price_max: f.get('price_max') === '' ? null : Number(f.get('price_max')),
    description: f.get('description'),
    image: f.get('image'),
    tickets: f.get('tickets'),
    link: f.get('link'),
    is_published: f.get('is_published') === 'on',
    is_cancelled: f.get('is_cancelled') === 'on',
    is_sold_out: f.get('is_sold_out') === 'on',
  };
  const resp = await api(
    `/venue/${PLACE_SLUG}/manage/events/${id ? id + '/' : ''}`,
    { method: id ? 'PATCH' : 'POST', body });
  const errEl = $('#event-form-error');
  if (!resp.ok) {
    const fields = resp.data?.fields || {};
    errEl.textContent = Object.values(fields).join(' ') || 'Ошибка сохранения';
    errEl.style.display = '';
    return;
  }
  closeFormSheets();
  toast(id ? 'Сохранено' : 'Концерт создан');
  await Promise.all([loadAdminEvents(), loadAfisha(), loadVenue()]);
}

/* --- форма площадки --- */

function openPlaceForm() {
  const v = state.venue || {};
  const overlay = $('#place-form-overlay'), sheet = $('#place-form-sheet');
  $('#place-form-content').innerHTML = `
    <h3 class="venue-sheet-title">Информация о площадке</h3>
    <form id="place-form" class="venue-form">
      <label>Название<input type="text" name="name_display" value="${esc(v.name || '')}" disabled></label>
      <label>Адрес<input type="text" name="address" value="${esc(v.address || '')}"></label>
      <label>Телефон<input type="text" name="phone" value="${esc(v.phone || '')}"></label>
      <label>Ссылка (VK/сайт)<input type="text" name="link" value="${esc(v.link || '')}"></label>
      <label>Аватар (URL)<input type="text" name="avatar" value="${esc(v.avatar || '')}"></label>
      <label>Координаты<input type="text" name="coordinates" value="${esc(v.lat != null ? v.lat + ', ' + v.lng : '')}" placeholder="58.011485, 56.181168"></label>
      <label>Описание<textarea name="description">${esc(v.description || '')}</textarea></label>
      <p class="venue-form-error" id="place-form-error" style="display:none"></p>
      <button type="submit" class="pl-btn">Сохранить</button>
    </form>`;
  overlay.classList.add('sheet-overlay--show');
  sheet.classList.add('sheet--open');
  $('#place-form').addEventListener('submit', submitPlaceForm);
}

async function submitPlaceForm(ev) {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const body = {
    address: f.get('address'),
    phone: f.get('phone'),
    link: f.get('link'),
    avatar: f.get('avatar'),
    coordinates: f.get('coordinates'),
    description: f.get('description'),
  };
  const resp = await api(`/venue/${PLACE_SLUG}/manage/place/`, { method: 'PATCH', body });
  const errEl = $('#place-form-error');
  if (!resp.ok) {
    const fields = resp.data?.fields || {};
    errEl.textContent = Object.values(fields).join(' ') || 'Ошибка сохранения';
    errEl.style.display = '';
    return;
  }
  if (resp.data) state.venue = resp.data;
  closeFormSheets();
  mapInited = false;
  toast('Сохранено');
  renderAbout();
}

function closeFormSheets() {
  ['#event-form-overlay', '#place-form-overlay'].forEach(s => $(s)?.classList.remove('sheet-overlay--show'));
  ['#event-form-sheet', '#place-form-sheet'].forEach(s => $(s)?.classList.remove('sheet--open'));
}
$$('[data-close-form]').forEach(b => b.addEventListener('click', closeFormSheets));
$('#event-form-overlay')?.addEventListener('click', closeFormSheets);
$('#place-form-overlay')?.addEventListener('click', closeFormSheets);

$('#btn-add-event')?.addEventListener('click', async () => {
  const resp = await api(`/venue/${PLACE_SLUG}/manage/events/`);
  formEvents = resp.ok ? (resp.data.results || []) : [];
  openEventForm(null);
});
$('#btn-edit-place')?.addEventListener('click', openPlaceForm);

async function adminLogout() {
  if (state.token) {
    try { await api('/auth/logout', { method: 'POST' }); } catch (e) {}
  }
  state.token = '';
  localStorage.removeItem(TOKEN_KEY);
  state.isManager = false;
  renderAdmin();
}
$('#btn-admin-logout')?.addEventListener('click', adminLogout);
$('#btn-admin-logout2')?.addEventListener('click', adminLogout);

$('#admin-login-form')?.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const errEl = $('#admin-login-error');
  const resp = await fetch(API + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ username: f.get('username'), password: f.get('password') }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.token) {
    errEl.textContent = 'Неверный логин или пароль';
    errEl.style.display = '';
    return;
  }
  state.token = data.token;
  localStorage.setItem(TOKEN_KEY, state.token);
  errEl.style.display = 'none';
  await renderAdmin();
});

/* ---------- init ---------- */

(async function init() {
  await Promise.all([loadVenue(), loadAfisha()]);
  // Если токен есть — проверим права заранее, чтобы вкладка открывалась сразу.
  if (state.token) checkManager();
})();
