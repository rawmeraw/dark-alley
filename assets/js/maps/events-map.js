
(function () {
    'use strict';

    var LOCATION_KEY = 'permlive_user_location';
    var LOCATION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 дней — запоминаем до чистки куки
    var DEFAULT_CENTER = [56.2502, 58.0105];
    // Центры городов [lng, lat] — фолбэк, когда в дне нет событий с координатами.
    // Точный центр текущего города миник кладёт в PermLiveMapData.cityCenter.
    var CITY_CENTERS = {
        perm: [56.2778, 58.0095],
        moscow: [37.6173, 55.7558],
        spb: [30.3351, 59.9343],
        novosibirsk: [82.9204, 55.0302],
        ekb: [60.6057, 56.8389],
        kazan: [49.1221, 55.7887],
        nizhniy: [43.9361, 56.2965],
        chelyabinsk: [61.4368, 55.1644],
        ufa: [55.9721, 54.7388],
        krasnodar: [38.9753, 45.0355],
        rostov: [39.7189, 47.2224],
        samara: [50.1002, 53.1959],
        tyumen: [65.5412, 57.1522],
        izhevsk: [53.2115, 56.8527],
        kirov: [49.6668, 58.6035],
        voronezh: [39.1843, 51.6720],
        volgograd: [44.5133, 48.7080],
        omsk: [73.3242, 55.0084],
        krasnoyarsk: [92.8932, 56.0153],
        saratov: [46.0348, 51.5924],
        sochi: [39.7231, 43.5855],
        irkutsk: [104.2807, 52.2864],
        khabarovsk: [135.0719, 48.4802],
        vladivostok: [131.8855, 43.1155],
        kaliningrad: [20.4522, 54.7104],
        novorossiysk: [37.7689, 44.7239],
        arkhangelsk: [40.5157, 64.5399],
        yakutsk: [129.6755, 62.0355],
        murmansk: [33.0827, 68.9585],
        syktyvkar: [50.8358, 61.6687]
    };

    // Цвета типов событий: extreme — Экстрим (чёрный, тяжелее рока),
    // hard — Рок и акустика (оранжевый), academic — Классика и джаз
    // (светлая олива), pop — Поп и электроника (электрик-синий),
    // other — Прочее (серый).
    var GENRE_COLORS = {
        'extreme': '#111111',
        'hard': '#f05a15',
        'academic': '#7cb342',
        'pop': '#06b6d4',
        'cinema': '#1d4076',
        'theater': '#9d174d',
        'standup': '#eab308',
        'culture': '#8b5cf6',
        'other': '#94a3b8'
    };

    // Подписи для легенды карты (порядок = порядок строк).
    var GENRE_LABELS = {
        'extreme': 'Экстрим',
        'hard': 'Рок и акустика',
        'academic': 'Классика и джаз',
        'pop': 'Поп и электроника',
        'cinema': 'Кино',
        'theater': 'Театр',
        'standup': 'Стендап',
        'culture': 'Культура',
        'other': 'Прочее'
    };

var CUSTOMIZATION = (window.PermLiveMaps && window.PermLiveMaps.customization) || [];

    var pressedEl = null;
    var pressedXY = null;

    var FILTER_KEY = 'pl_map_filters_v3';
    var FILTER_TYPES = ['extreme', 'hard', 'academic', 'pop', 'cinema', 'theater', 'standup', 'culture', 'other'];
    var MODE_KEY = 'pl_map_mode_v1';

    var state = {
        map: null,
        mapEl: null,
        balloonEl: null,
        balloonOpenId: null,
        balloonOpenedAt: 0,
        activePinEl: null,
        userMarker: null,
        userCoords: null,
        schemeLayer: null,
        YMapDefaultSchemeLayer: null,
        YMapClusterer: null,
        YMapMarker: null,
        clusterMethod: null,
        clusterer: null,
        toastTimer: null,
        events: (window.PermLiveMapData && window.PermLiveMapData.events) || [],
        filters: { extreme: true, hard: true, academic: true, pop: true, cinema: true, theater: true, standup: true, culture: true, other: true },
        modeFilter: 'all',
        filterBtns: {},
        flowerEl: null,
        flowerOverlayEl: null,
        flowerAnchor: null,
        flowerScreen: null,
        proposeEl: null,
        proposeOverlayEl: null
    };

    function el(tag, className, html) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (html !== undefined) node.innerHTML = html;
        return node;
    }

    // Тип события для цвета/фильтра: extreme важнее всех — чёрный пин,
    // даже если первым тегом идёт другой тип. Иначе — первый тег.
    function primaryTagType(event) {
        // Приоритет типа: extreme > hard > academic > pop > other.
        // Сканируем все теги — extreme перекрывает остальные, «other»
        // не должен перекрывать цветной тип.
        var rank = { extreme: 4, hard: 3, academic: 2, pop: 1, cinema: 1, theater: 1, standup: 1, culture: 1, other: 0 };
        var tags = (event && event.tags) || [];
        var best = '';
        var bestRank = -1;
        for (var i = 0; i < tags.length; i++) {
            var t = String((tags[i] && tags[i].type) || '').toLowerCase();
            var r = rank.hasOwnProperty(t) ? rank[t] : 0;
            if (r > bestRank) { bestRank = r; best = t; }
        }
        return best;
    }

    function genreColor(event) {
        var type = primaryTagType(event) || 'other';
        return GENRE_COLORS[type] || GENRE_COLORS.other;
    }

    function getCookie(name) {
        try {
            var m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.$?*|{}()\[\]\\\/+^])/g, '\\$1') + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : null;
        } catch (e) { return null; }
    }
    function setCookie(name, value, days) {
        try {
            var d = new Date();
            d.setTime(d.getTime() + (days || 365) * 24 * 60 * 60 * 1000);
            document.cookie = name + '=' + encodeURIComponent(value) + '; expires=' + d.toUTCString() + '; path=/; SameSite=Lax';
        } catch (e) {}
    }
    function loadFilterPrefs() {
        var raw = null;
        try { raw = localStorage.getItem(FILTER_KEY); } catch (e) {}
        if (!raw) raw = getCookie(FILTER_KEY);
        if (raw) {
            try {
                var data = JSON.parse(raw);
                for (var fi = 0; fi < FILTER_TYPES.length; fi++) {
                    var fk = FILTER_TYPES[fi];
                    if (typeof data[fk] === 'boolean') state.filters[fk] = data[fk];
                }
                if (typeof data.mode === 'string' && (data.mode === 'all' || data.mode === 'free' || data.mode === 'foryou')) {
                    state.modeFilter = data.mode;
                }
            } catch (e) {}
        }

        try {
            var rawMode = localStorage.getItem(MODE_KEY) || getCookie(MODE_KEY);
            if (rawMode) {
                var m = String(rawMode).replace(/"/g, '');
                if (m === 'all' || m === 'free' || m === 'foryou') state.modeFilter = m;
            }
        } catch (e) {}
    }
    function saveFilterPrefs() {
        try {
            var data = {
                mode: state.modeFilter
            };
            for (var fi = 0; fi < FILTER_TYPES.length; fi++) {
                data[FILTER_TYPES[fi]] = !!state.filters[FILTER_TYPES[fi]];
            };
            var json = JSON.stringify(data);
            try { localStorage.setItem(FILTER_KEY, json); } catch (e) {}
            setCookie(FILTER_KEY, json, 365);
            try { localStorage.setItem(MODE_KEY, state.modeFilter); } catch (e) {}
            setCookie(MODE_KEY, state.modeFilter, 365);
        } catch (e) {}
    }
    function setModeFilter(mode) {
        if (mode !== 'all' && mode !== 'free' && mode !== 'foryou') return;

        var avail = getModeAvailability();
        if (mode === 'free' && !avail.free) { showToast('На этот день нет бесплатных событий'); return; }
        if (mode === 'foryou' && !avail.foryou) {
            if (!ME.is_auth) { showToast('Войдите, чтобы видеть «Для вас»'); return; }
            showToast('На этот день нет рекомендаций для вас — поставьте лайки');
            return;
        }
        state.modeFilter = mode;
        saveFilterPrefs();
        if (state.balloonOpenId) closeBalloon();
        updateClustererFeatures();

        try { window.dispatchEvent(new CustomEvent('pl:map-mode-changed', { detail: mode })); } catch (e) {}
    }
    function primaryType(ev) {
        return primaryTagType(ev);
    }
    function passesTypeFilter(ev) {
        var t = primaryType(ev);
        if (t === 'other' || !t) return true;
        if (GENRE_COLORS.hasOwnProperty(t)) return !!state.filters[t];
        return true;
    }
    function passesModeFilter(ev) {
        if (state.modeFilter === 'free') return Number(ev.price) === 0;
        if (state.modeFilter === 'foryou') return !!(ev.is_foryou || ev.is_liked);
        return true;
    }
    function eventPassesFilters(ev) {
        return passesTypeFilter(ev) && passesModeFilter(ev);
    }

    function getTypeAvailability() {
        var cnt = {};
        for (var ki = 0; ki < FILTER_TYPES.length; ki++) cnt[FILTER_TYPES[ki]] = 0;
        for (var i = 0; i < state.events.length; i++) {
            var t = primaryType(state.events[i]);
            if (cnt.hasOwnProperty(t)) cnt[t]++;
        }
        var distinct = 0;
        for (var k in cnt) if (cnt[k] > 0) distinct++;
        return { counts: cnt, distinct: distinct };
    }
    function getModeAvailability() {
        var free = 0, foryou = 0;
        for (var i = 0; i < state.events.length; i++) {
            var ev = state.events[i];
            if (Number(ev.price) === 0) free++;
            if (ev.is_foryou || ev.is_liked) foryou++;
        }
        return { free: free > 0, foryou: foryou > 0 && !!ME.is_auth, freeCount: free, foryouCount: foryou };
    }
    function filteredEvents() {
        var out = [];
        for (var i = 0; i < state.events.length; i++) {
            if (eventPassesFilters(state.events[i])) out.push(state.events[i]);
        }
        return out;
    }
    function applyFilterChange() {
        if (state.balloonOpenId && state.balloonOpenId !== 'cluster') {
            var ev = findEvent(state.balloonOpenId);
            if (ev && !eventPassesFilters(ev)) closeBalloon();
        }
        if (state.balloonOpenId === 'cluster') closeBalloon();
        updateClustererFeatures();
        saveFilterPrefs();
        syncFilterButtons();
    }
    function syncFilterButtons() {
        for (var k in state.filterBtns) {
            if (!state.filterBtns.hasOwnProperty(k)) continue;
            var btn = state.filterBtns[k];
            var on = !!state.filters[k];
            if (btn) {
                btn.classList.toggle('is-active', on);
                var label = GENRE_LABELS[k] || (k.charAt(0).toUpperCase() + k.slice(1));
                btn.title = label + ': ' + (on ? 'показаны' : 'скрыты');
                btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
        }
    }

    function syncFilterVisibility() {
        var avail = getTypeAvailability();
        var distinct = avail.distinct;
        var cnt = avail.counts;
        var hideAllTypes = distinct <= 1 || state.events.length === 0;

        if (hideAllTypes && state.events.length > 0) {
            var changed = false;
            for (var k in cnt) {
                if (cnt[k] > 0 && !state.filters[k]) {
                    state.filters[k] = true;
                    changed = true;
                }
            }
            if (changed) { saveFilterPrefs(); syncFilterButtons(); }
        }
        for (var key in state.filterBtns) {
            var b = state.filterBtns[key];
            if (!b) continue;
            if (hideAllTypes) {
                b.style.display = 'none';
            } else {
                b.style.display = cnt[key] > 0 ? '' : 'none';
            }
        }

        var modeAvail = getModeAvailability();
        if (state.modeFilter === 'free' && !modeAvail.free) {
            state.modeFilter = 'all';
            saveFilterPrefs();
            try { window.dispatchEvent(new CustomEvent('pl:map-mode-changed', { detail: 'all' })); } catch (e) {}
            updateClustererFeatures();
        } else if (state.modeFilter === 'foryou' && !modeAvail.foryou) {
            state.modeFilter = 'all';
            saveFilterPrefs();
            try { window.dispatchEvent(new CustomEvent('pl:map-mode-changed', { detail: 'all' })); } catch (e) {}
            updateClustererFeatures();
        }

        try {
            window.dispatchEvent(new CustomEvent('pl:map-availability', {
                detail: {
                    typeCounts: cnt,
                    distinct: distinct,
                    hideAllTypes: hideAllTypes,
                    free: modeAvail.free,
                    foryou: modeAvail.foryou,
                    mode: state.modeFilter
                }
            }));
        } catch (e) {}
    }

    loadFilterPrefs();

    var OUTLIER_KM = 10;

    // Радиус «своего» города вокруг точки входа и сила тяготения к ней.
    // События другого города на центр не влияют (точки всё равно видны).
    var HOME_RADIUS_KM = 80;
    var HOME_PULL = 0.35;
    // «Городской» кадр для дефолтного зума: круг этого радиуса вокруг
    // центра города. Дефолтный зум не ближе — один концерт на улице
    // не должен открывать карту на конкретном доме.
    var HOME_VIEW_RADIUS_KM = 20;

    function miniCitySlug() {
        try {
            var d = window.PermLiveMapData || {};
            if (d.citySlug) return String(d.citySlug);
            if (typeof window.citySlugOf === 'function') return window.citySlugOf() || 'perm';
        } catch (e) {}
        return 'perm';
    }

    function cityFallbackCenter() {
        // Центр текущего города мини-приложения (не Пермь для всех).
        try {
            var d = window.PermLiveMapData || {};
            if (d.cityCenter && isFinite(d.cityCenter[0]) && isFinite(d.cityCenter[1])) {
                return [Number(d.cityCenter[0]), Number(d.cityCenter[1])];
            }
            var slug = miniCitySlug();
            if (slug && CITY_CENTERS[slug]) return CITY_CENTERS[slug];
        } catch (e) {}
        return DEFAULT_CENTER;
    }

    function blendCenter(avg, base, pull) {
        return [avg[0] + (base[0] - avg[0]) * pull, avg[1] + (base[1] - avg[1]) * pull];
    }

    // События «своего» города: в HOME_RADIUS_KM от центра выбранного
    // города мини-аппа. Сателлиты и другие города в камеру не попадают
    // (пины видны все).
    function homeEvents(list, base) {
        base = base || cityFallbackCenter();
        var home = [];
        for (var i = 0; i < list.length; i++) {
            var ev = list[i];
            if (ev.coordinates && coordsDistanceM(ev.coordinates, base) <= HOME_RADIUS_KM * 1000) {
                home.push(ev);
            }
        }
        return home;
    }

    function averageCoords() {
        var list = filteredEvents();
        if (!list.length) {

            list = state.events;
            if (!list.length) return cityFallbackCenter();
        }
        var base = cityFallbackCenter();
        var home = homeEvents(list, base);
        if (!home.length) return base;
        var center = weightedCenter(home);
        var close = [];
        for (var i = 0; i < home.length; i++) {
            if (coordsDistanceM(home[i].coordinates, center) <= OUTLIER_KM * 1000) {
                close.push(home[i]);
            }
        }
        var avg = close.length ? weightedCenter(close) : center;
        return blendCenter(avg, base, HOME_PULL);
    }

    function weightedCenter(list) {
        var sumLng = 0, sumLat = 0, w = 0;
        for (var i = 0; i < list.length; i++) {
            var c = list[i].coordinates;
            var weight = list[i].paid ? 5 : 1;
            sumLng += c[0] * weight;
            sumLat += c[1] * weight;
            w += weight;
        }
        return w ? [sumLng / w, sumLat / w] : cityFallbackCenter();
    }

    /* Пул точек для камеры: фильтр текущего дня, иначе вообще все события */
    function eventPool() {
        var list = filteredEvents();
        return list.length ? list : state.events;
    }

    /* Для камеры — только «свои» события у выбранного города:
       сателлиты не должны ни центр тянуть, ни зум раздувать. */
    function cameraPool() {
        var home = homeEvents(eventPool());
        return home.length ? home : [];
    }

    /* Зум «город целиком»: круг ±HOME_VIEW_RADIUS_KM вокруг центра города. */
    function cityViewZoom(center) {
        var dLat = HOME_VIEW_RADIUS_KM / 111.32;
        var cosLat = Math.cos(center[1] * Math.PI / 180) || 1;
        var dLng = HOME_VIEW_RADIUS_KM / (111.32 * cosLat);
        var box = [];
        for (var i = 0; i < 8; i++) {
            var ang = i * Math.PI / 4;
            box.push({ coordinates: [center[0] + Math.cos(ang) * dLng, center[1] + Math.sin(ang) * dLat] });
        }
        return fitZoomFor(box, center);
    }

    /* Дефолтный зум: не дальше «городского» кадра (иначе один концерт
       на улице открывал конкретный дом) и не ближе, чем нужно, чтобы
       вместить все «свои» точки дня. Тяга к оплаченным сохраняется:
       центр и так взвешен по paid (weightedCenter). */
    function defaultZoomFor(list, center) {
        var viewFit = cityViewZoom(center);
        if (!list || !list.length) return Math.max(4, Math.min(19, viewFit));
        return Math.max(4, Math.min(19, Math.min(fitZoomFor(list, center), viewFit)));
    }

    function fitZoomFor(list, center) {
        var pts = [];
        for (var i = 0; i < list.length; i++) {
            var c = list[i].coordinates;
            if (c && isFinite(c[0]) && isFinite(c[1])) pts.push(c);
        }
        if (!pts.length) return 14;
        var el = state.mapEl || document.getElementById('map');
        var viewW = (el && el.clientWidth) || 360;
        var viewH = (el && el.clientHeight) || 640;
        if (viewW < 200) viewW = 360;
        if (viewH < 200) viewH = 640;
        var cosLat = Math.cos(center[1] * Math.PI / 180) || 1;
        var bestZ = 4, bestCount = -1;
        for (var z = 17; z >= 4; z--) {
            var kmPerPx = (360 / (256 * Math.pow(2, z))) * 111.32;
            var halfWkm = (viewW / 2) * kmPerPx * cosLat;
            var halfHkm = (viewH / 2) * kmPerPx;
            var count = 0;
            for (var j = 0; j < pts.length; j++) {
                var dx = (pts[j][0] - center[0]) * 111.32 * cosLat;
                var dy = (pts[j][1] - center[1]) * 111.32;
                if (Math.abs(dx) <= halfWkm && Math.abs(dy) <= halfHkm) count++;
            }
            if (count >= pts.length) return z;
            if (count > bestCount) { bestCount = count; bestZ = z; }
        }
        return bestZ;
    }

    function pinScale(rating) {
        var r = Math.min(5, Math.max(3, Number(rating) || 3));
        var t = (r - 3) / 2;
        return 0.92 + (1.16 - 0.92) * Math.sqrt(t);
    }

    // Состояние события по времени: началось 15+ минут назад — гасим пин,
    // меньше часа до начала — ставим секундомер. start_ms считает backend
    // (эпоха старта в поясе города события), браузер ничего не пересчитывает.
    var SOON_WINDOW_MS = 60 * 60 * 1000;
    var STARTED_DELAY_MS = 15 * 60 * 1000;

    function pinTimeState(event) {
        var start = Number(event && event.start_ms);
        if (!isFinite(start) || !start) return '';
        var diff = start - Date.now();
        if (diff <= -STARTED_DELAY_MS) return 'started';
        if (diff > 0 && diff < SOON_WINDOW_MS) return 'soon';
        return '';
    }

    function applyPinTimeState(pin, ts) {
        if (!pin) return;
        var needSoon = ts === 'soon';
        if (ts === 'started') pin.classList.add('pl-map-pin--started');
        else pin.classList.remove('pl-map-pin--started');
        var badge = pin.querySelector('.pl-map-pin__urgent');
        if (needSoon && !badge) {
            badge = el('span', 'pl-map-pin__urgent');
            badge.setAttribute('title', 'Скоро начало');
            badge.innerHTML = '<i class="fas fa-stopwatch" aria-hidden="true"></i>';
            var title = pin.querySelector('.pl-map-pin__title');
            if (title && title.parentNode === pin) pin.insertBefore(badge, title);
            else pin.appendChild(badge);
        } else if (!needSoon && badge) {
            badge.remove();
        }
    }

    function refreshPinTimeState() {
        if (!state.mapEl) return;
        try {
            var pins = state.mapEl.querySelectorAll('.pl-map-pin[data-id]');
            for (var i = 0; i < pins.length; i++) {
                var ev = findEvent(pins[i].getAttribute('data-id'));
                if (ev) {
                    applyPinTimeState(pins[i], pinTimeState(ev));
                    // Пин перешёл порог «началось» — переписываем и слой z
                    var mk = pins[i]._ymarker;
                    if (mk && pins[i]._lnglat) {
                        mk._zBoost = pinTimeState(ev) === 'started' ? -1000000 : (ev.paid ? 30000 : 0);
                        setMarkerZIndex(mk, pins[i]._lnglat, false);
                    }
                }
            }
        } catch (err) {}
    }

    var pinTicker = null;
    function ensurePinTicker() {
        // Живой таймер: раз в минуту пересматриваем «скоро/началось» у существующих пинов
        if (pinTicker) return;
        pinTicker = setInterval(refreshPinTimeState, 60000);
    }

    function buildPin(event) {
        var time = event.time ? event.time.slice(0, 5) : '';
        var title = event.title || 'Событие';
        var btn = el('button', 'pl-map-pin');
        btn.type = 'button';
        btn.setAttribute('data-id', String(event.id));
        btn.setAttribute('aria-label', (time ? time + ', ' : '') + title);
        btn.style.setProperty('--pin-c', genreColor(event));
        btn.style.setProperty('--pin-scale', pinScale(event.paid ? 5 : event.rating).toFixed(4));
        if (event.paid) btn.classList.add('pl-map-pin--paid');
        btn.innerHTML = (time ? '<span class="pl-map-pin__time">' + escapeHtml(time) + '</span>' : '') +
            '<span class="pl-map-pin__title">' + escapeHtml(title) + '</span>' +
            (event.paid ? '<span class="pl-map-pin__crown" title="Концерт оплачен"><i class="fas fa-crown" aria-hidden="true"></i></span>' : '');
        applyPinTimeState(btn, pinTimeState(event));
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            toggleBalloon(event, btn);
        });
        return btn;
    }

    function hexToHue(hex) {
        var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
        if (!m) return 0;
        var r = parseInt(m[1].slice(0, 2), 16) / 255;
        var g = parseInt(m[1].slice(2, 4), 16) / 255;
        var b = parseInt(m[1].slice(4, 6), 16) / 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b);
        if (max === min) return 0;
        var d = max - min, h;
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        return h * 60;
    }

    function buildClusterPin(count, features, coordinates) {
        var circle = el('button', 'pl-map-cluster');
        circle.type = 'button';
        circle.innerHTML = '<span>' + count + '</span>';
        var counts = {};
        for (var i = 0; i < features.length; i++) {
            var c = genreColor(features[i].properties);
            counts[c] = (counts[c] || 0) + 1;
        }
        // Тонкие светлые разделители между секторами: без них соседние
        // цвета (особенно тёмная олива) сливаются в грязное «облако».
        var keys = Object.keys(counts);
        // Сектора по цветовому кругу: контрастные жанры не липнут
        // друг к другу, смесь на стыках выглядит чище.
        keys.sort(function (a, b) { return hexToHue(a) - hexToHue(b); });
        var GAP = keys.length > 1 ? 1.4 : 0;
        var stops = [];
        var acc = 0;
        keys.forEach(function (color, idx) {
            var from = acc;
            acc += counts[color] / features.length;
            var s = from * 100;
            var e = acc * 100;
            var cut = idx < keys.length - 1 ? Math.max(s, e - GAP) : e;
            stops.push(color + ' ' + s.toFixed(1) + '% ' + cut.toFixed(1) + '%');
            if (cut < e) {
                stops.push('#ffffff ' + cut.toFixed(1) + '% ' + e.toFixed(1) + '%');
            }
        });
        circle.style.background = 'conic-gradient(' + stops.join(', ') + ')';
        circle.__features = features;
        circle.__coords = coordinates;
        return circle;
    }

    function findEvent(id) {
        for (var i = 0; i < state.events.length; i++) {
            if (String(state.events[i].id) === String(id)) return state.events[i];
        }
        return null;
    }

    function buildClusterFeatures() {
        var vis = filteredEvents();
        var features = vis.map(function (ev, i) {
            return {
                type: 'Feature',
                id: ev.id || ('e' + i),
                geometry: { type: 'Point', coordinates: ev.coordinates },
                properties: ev
            };
        });
        return features;
    }

    function createClusterer() {
        var clusterer = new state.YMapClusterer({
            method: state.clusterMethod,
            features: buildClusterFeatures(),
            marker: function (feature) {
                var pin = buildPin(feature.properties);
                // Начавшиеся (15+ мин от старта) — всегда ПОД неначавшими
                // (базовый zIndex от координат ~4.7e5, поэтому -1e6 reliably гасит),
                // оплаченные неначавшие — поверх кластеров (+20000 у кругов, +50000 у эмоций).
                var evProps = feature.properties || {};
                var startedPin = pinTimeState(evProps) === 'started';
                var pinBoost = startedPin ? -1000000 : (evProps.paid ? 30000 : 0);
                pin._zBoost = pinBoost;
                var m = new state.YMapMarker({ coordinates: feature.geometry.coordinates, zIndex: markerZIndex(feature.geometry.coordinates) + pinBoost }, pin);
                m._zBoost = pinBoost;
                pin._ymarker = m;
                pin._lnglat = feature.geometry.coordinates;
                pin.addEventListener('mouseenter', function () { setMarkerZIndex(m, feature.geometry.coordinates, true); });
                pin.addEventListener('mouseleave', function () { setMarkerZIndex(m, feature.geometry.coordinates, false); });
                pin.addEventListener('focus', function () { setMarkerZIndex(m, feature.geometry.coordinates, true); });
                pin.addEventListener('blur', function () { setMarkerZIndex(m, feature.geometry.coordinates, false); });
                return m;
            },
            cluster: function (coordinates, clusterFeatures) {
                var circle = buildClusterPin(clusterFeatures.length, clusterFeatures, coordinates);
                circle.addEventListener('click', function (e) {
                    e.stopPropagation();
                    handleClusterClick(clusterFeatures, coordinates, circle);
                });
                var cm = new state.YMapMarker({ coordinates: coordinates, zIndex: markerZIndex(coordinates) + 20000 }, circle);
                circle._ymarker = cm;
                circle._lnglat = coordinates;
                circle.addEventListener('mouseenter', function () { setMarkerZIndex(cm, coordinates, true); });
                circle.addEventListener('mouseleave', function () { setMarkerZIndex(cm, coordinates, false); });
                return cm;
            }
        });
        return clusterer;
    }

    function updateClustererFeatures() {
        if (!state.map || !state.clusterer || !state.YMapClusterer) return;
        try {
            state.clusterer.update({ features: buildClusterFeatures() });
        } catch (err) {  }
    }

    function renderEvents(recenter) {
        if (!state.map || !state.YMapClusterer) return;
        closeBalloon();
        updateClustererFeatures();
        if (recenter) recenterForDay();
    }

    function recenterForDay() {
        if (!state.map) return;
        var center = averageCoords();
        state.map.setLocation({
            center: center,
            zoom: defaultZoomFor(cameraPool(), center),
            duration: 300,
            easing: 'ease-in-out'
        });
    }

    var CLUSTER_SEP_PX = 220;

    function zoomToCluster(features) {
        if (!state.map || !state.map.projection || !features || features.length < 2) return;
        var projection = state.map.projection;
        var world = [];
        for (var i = 0; i < features.length; i++) {
            world.push(projection.toWorldCoordinates(features[i].geometry.coordinates));
        }
        var minW = Infinity;
        for (var a = 0; a < world.length; a++) {
            for (var b = a + 1; b < world.length; b++) {
                var dx = world[a].x - world[b].x;
                var dy = world[a].y - world[b].y;
                var d = Math.sqrt(dx * dx + dy * dy);
                if (d < minW) minW = d;
            }
        }
        if (minW <= 0) minW = 1e-12;

        var neededZoom = Math.log2(CLUSTER_SEP_PX / (minW * 128));

        var currentZoom = (typeof state.map.zoom === 'number') ? state.map.zoom : 12;
        var targetZoom = Math.min(neededZoom, currentZoom + 2);
        if (targetZoom <= currentZoom + 0.01) return;
        targetZoom = Math.max(4, Math.min(19, targetZoom));
        state.map.setLocation({
            center: clusterCenter(features),
            zoom: targetZoom,
            duration: 400,
            easing: 'ease-in-out'
        });
    }

    function handleClusterClick(features, coordinates, clusterEl) {
        if (!state.map) return;
        if (coLocated(features, 100)) {
            openClusterList(features, clusterEl);
        } else {
            zoomToCluster(features);
        }
    }

    function coLocated(features, maxM) {
        if (!features || features.length < 2) return false;
        for (var i = 0; i < features.length; i++) {
            for (var j = i + 1; j < features.length; j++) {
                if (coordsDistanceM(features[i].geometry.coordinates, features[j].geometry.coordinates) > maxM) {
                    return false;
                }
            }
        }
        return true;
    }

    function coordsDistanceM(a, b) {
        var R = 6371000;
        var rad = Math.PI / 180;
        var dLat = (b[1] - a[1]) * rad;
        var dLng = (b[0] - a[0]) * rad;
        var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
    }

    function clusterItemHtml(ev) {
        var time = ev.time ? '<span class="pl-map-balloon__cluster-time">' +
            escapeHtml(ev.time.slice(0, 5)) + '</span>' : '';
        var price = ev.price > 0 ? '<span class="pl-map-balloon__cluster-price">' +
            ev.price + ' руб.</span>' : '';

        var metaInner = (time ? time : '') +
            ((time && price) ? '<span class="pl-map-balloon__cluster-dot" aria-hidden="true"> · </span>' : '') +
            (price ? price : '');
        var meta = metaInner ? '<span class="pl-map-balloon__cluster-meta">' + metaInner + '</span>' : '';
        return '<p class="pl-map-balloon__cluster-item"><a class="pl-map-balloon__cluster-link" href="' + escapeAttr(ev.url) + '">' +
            escapeHtml(ev.title) + '</a>' + meta + '</p>';
    }

    function groupClusterByPlace(eventsFeats) {
        var groups = [];
        var index = {};
        for (var i = 0; i < eventsFeats.length; i++) {
            var ev = eventsFeats[i].properties || {};
            var place = ev.place ? String(ev.place).trim() : '';
            var address = ev.address ? String(ev.address).trim() : '';
            var key = venueKeyOf(ev);
            if (!index.hasOwnProperty(key)) {
                index[key] = {
                    key: key,
                    place: place || 'Площадка не указана',
                    address: address,
                    avatar: '',
                    url: '',
                    feats: []
                };
                groups.push(index[key]);
            }
            if (!index[key].avatar && ev.place_avatar) index[key].avatar = String(ev.place_avatar);
            if (!index[key].url && ev.place_url) index[key].url = String(ev.place_url);
            index[key].feats.push(eventsFeats[i]);
        }
        var timeOf = function (f) { return (f.properties && f.properties.time) || '99:99'; };
        for (var g = 0; g < groups.length; g++) {
            groups[g].feats.sort(function (a, b) {
                var at = timeOf(a), bt = timeOf(b);
                return at < bt ? -1 : (at > bt ? 1 : 0);
            });
        }
        groups.sort(function (a, b) {
            var at = a.feats.length ? timeOf(a.feats[0]) : '99:99';
            var bt = b.feats.length ? timeOf(b.feats[0]) : '99:99';
            if (at !== bt) return at < bt ? -1 : 1;
            if (a.feats.length !== b.feats.length) return b.feats.length - a.feats.length;
            return a.place < b.place ? -1 : (a.place > b.place ? 1 : 0);
        });
        return groups;
    }

    function venueKeyOf(ev) {
        var place = ev && ev.place ? String(ev.place).trim() : '';
        var address = ev && ev.address ? String(ev.address).trim() : '';
        return place ? (place + '||' + address) : '__novenue__';
    }

    function venueHeadHtml(gr) {
        var letter = gr.place ? String(gr.place).charAt(0).toUpperCase() : '?';
        var inner = '<span class="pl-map-balloon__venue-letter" aria-hidden="true">' +
            escapeHtml(letter) + '</span>';
        if (gr.avatar) {
            inner += '<img class="pl-map-balloon__venue-img" src="' + escapeAttr(gr.avatar) +
                '" alt="" loading="lazy" decoding="async" onerror="this.remove()">';
        }
        var avatar = gr.url
            ? '<a class="pl-map-balloon__venue-avatar" href="' + escapeAttr(gr.url) + '"' +
              ' aria-label="' + escapeAttr(gr.place) + '">' + inner + '</a>'
            : '<span class="pl-map-balloon__venue-avatar" aria-hidden="true">' + inner + '</span>';
        var name = gr.url
            ? '<a class="pl-map-balloon__venue-name" href="' + escapeAttr(gr.url) + '">' +
              escapeHtml(gr.place) + '</a>'
            : '<span class="pl-map-balloon__venue-name">' + escapeHtml(gr.place) + '</span>';
        var addr = gr.address
            ? '<p class="pl-map-balloon__cluster-addr">' + escapeHtml(gr.address) + '</p>'
            : '';
        return '<div class="pl-map-balloon__venue">' + avatar +
            '<div class="pl-map-balloon__venue-main">' + name + addr + '</div></div>';
    }

    function clusterBodyHtml(groups, activeIdx) {
        if (!groups.length) return { html: '', isTabbed: false };
        if (groups.length === 1) {
            var only = groups[0];
            return {
                html: venueHeadHtml(only) + only.feats.map(function (f) {
                    return clusterItemHtml(f.properties);
                }).join(''),
                isTabbed: false
            };
        }
        var tabsHtml = '<div class="pl-map-balloon__tabs" role="tablist">' + groups.map(function (gr, idx) {
            return '<button type="button" role="tab" class="pl-map-balloon__tab' +
                (idx === activeIdx ? ' pl-map-balloon__tab--active' : '') + '" data-tab="' + idx + '"' +
                ' aria-selected="' + (idx === activeIdx ? 'true' : 'false') + '"' +
                ' title="' + escapeAttr(gr.place) + '">' +
                '<span class="pl-map-balloon__tab-name">' + escapeHtml(gr.place) + '</span>' +
                '<span class="pl-map-balloon__tab-count">' + gr.feats.length + '</span></button>';
        }).join('') + '</div>';
        var panelsHtml = '<div class="pl-map-balloon__tabpanels">' + groups.map(function (gr, idx) {
            var list = gr.feats.map(function (f) {
                return clusterItemHtml(f.properties);
            }).join('');
            return '<div class="pl-map-balloon__tabpanel' +
                (idx === activeIdx ? ' pl-map-balloon__tabpanel--active' : '') + '" role="tabpanel" data-panel="' + idx + '">' +
                venueHeadHtml(gr) + list + '</div>';
        }).join('') + '</div>';
        return { html: tabsHtml + panelsHtml, isTabbed: true };
    }

    function bindClusterTabs() {
        var tabs = state.balloonEl.querySelectorAll('.pl-map-balloon__tab');
        var panels = state.balloonEl.querySelectorAll('.pl-map-balloon__tabpanel');
        if (!tabs.length) return;
        var selectTab = function (idx) {
            for (var ti = 0; ti < tabs.length; ti++) {
                var on = ti === idx;
                tabs[ti].classList.toggle('pl-map-balloon__tab--active', on);
                tabs[ti].setAttribute('aria-selected', on ? 'true' : 'false');
            }
            for (var pi = 0; pi < panels.length; pi++) {
                panels[pi].classList.toggle('pl-map-balloon__tabpanel--active', pi === idx);
            }
            try { state.balloonEl.scrollTop = 0; } catch (e) {}
            try {
                if (tabs[idx] && tabs[idx].scrollIntoView) {
                    tabs[idx].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
                }
            } catch (e) {}
        };
        for (var ti = 0; ti < tabs.length; ti++) {
            (function (idx) {
                tabs[idx].addEventListener('click', function (e) {
                    e.stopPropagation();
                    selectTab(idx);
                });
            })(ti);
        }
    }

    function fillClusterBalloon(bodyHtml, isTabbed) {
        state.balloonEl.innerHTML =
            '<button type="button" class="pl-map-balloon__close" aria-label="Закрыть">&times;</button>' +
            bodyHtml;
        state.balloonEl.classList.add('pl-map-balloon--open', 'pl-map-balloon--list');
        state.balloonEl.classList.remove('pl-map-balloon--expanded');
        state.balloonEl.classList.toggle('pl-map-balloon--tabs', isTabbed);
        try { state.balloonEl.scrollTop = 0; } catch (e) {}
        setBalloonActive(null);
        updateBalloonPosition();
        if (isTabbed) bindClusterTabs();
    }

    function openClusterList(features, clusterEl) {
        state.balloonOpenId = 'cluster';
        state.activePinEl = clusterEl;

        var groups = groupClusterByPlace(features);
        var body = clusterBodyHtml(groups, 0);
        fillClusterBalloon(body.html, body.isTabbed);
    }

    // Тап по пину: если рядом (в радиусе) есть события РАЗНЫХ заведений —
    // показываем их вкладками сразу, активной — заведение нажатого пина.
    // Одно заведение / одно событие — как раньше, богатая карточка события.
    var PIN_NEARBY_M = 150;

    function openNearbyList(centerEvent, pinEl) {
        if (!centerEvent || !centerEvent.coordinates) return false;
        var feats = [];
        var vis = filteredEvents();
        for (var i = 0; i < vis.length; i++) {
            var ev = vis[i];
            if (ev.coordinates && coordsDistanceM(centerEvent.coordinates, ev.coordinates) <= PIN_NEARBY_M) {
                feats.push({ geometry: { coordinates: ev.coordinates }, properties: ev });
            }
        }
        var groups = groupClusterByPlace(feats);
        if (groups.length < 2) return false;

        var ckey = venueKeyOf(centerEvent);
        var activeIdx = 0;
        for (var g = 0; g < groups.length; g++) {
            if (groups[g].key === ckey) { activeIdx = g; break; }
        }

        state.balloonOpenId = 'cluster';
        state.activePinEl = pinEl;
        var body = clusterBodyHtml(groups, activeIdx);
        fillClusterBalloon(body.html, body.isTabbed);
        return true;
    }

    function toggleBalloon(event, pinEl) {
        if (state.balloonOpenId === event.id || state.activePinEl === pinEl) {
            closeBalloon();
            return;
        }
        if (openNearbyList(event, pinEl)) return;
        openBalloon(event, pinEl);
    }

    function buildBalloonContent(event) {
        var tags = '';
        if (event.tags && event.tags.length) {
            tags = '<div class="pl-map-balloon__tags">' + event.tags.map(function (t, i) {
                return '<span class="pl-map-balloon__tag" data-type="' +
                    escapeAttr(String(t.type || 'other').toLowerCase()) + '" data-index="' + i + '">' +
                    escapeHtml(t.name) + '</span>';
            }).join('') + '</div>';
        }

        var letter = (event.title && String(event.title).trim())
            ? String(event.title).trim().charAt(0).toUpperCase() : '♪';
        var isLiked = !!event.is_liked;
        var heartClass = isLiked ? 'fas' : 'far';
        var likedCls = isLiked ? ' is_liked' : '';
        var likeBtn = '<button type="button" class="pl-map-balloon__like' + likedCls + '" data-like-id="' + escapeAttr(event.id) + '" aria-label="' + (isLiked ? 'Убрать лайк' : 'Поставить лайк') + '" title="' + (isLiked ? 'Убрать лайк' : 'Поставить лайк') + '"><i class="' + heartClass + ' fa-heart" aria-hidden="true"></i></button>';
        var imgInner = '';
        if (event.image) {
            imgInner = '<img class="pl-map-balloon__img" src="' + escapeAttr(event.image) +
                '" alt="" loading="lazy" decoding="async" onerror="PermLiveMaps.balloonImgError(this)" data-paid="' + (event.paid ? '1' : '0') + '" data-letter="' + escapeAttr(letter) + '">';
        } else if (event.paid) {
            imgInner = '<div class="pl-map-balloon__avatar" title="' + escapeAttr(event.title || '') +
                '">' + escapeHtml(letter) + '</div>';
        } else {
            imgInner = '<div class="pl-map-balloon__avatar" style="background:linear-gradient(135deg,#ececec,#f5f5f5);color:#bbb" title="' + escapeAttr(event.title || '') + '"><i class="fas fa-music" aria-hidden="true"></i></div>';
        }
        var img = '';
        if (imgInner) {
            img = '<div class="pl-map-balloon__avatarwrap">' + imgInner + likeBtn + '</div>';
        }


        var free = (event.price === 0 && !event.price_unknown) ? '<div class="pl-map-balloon__brands"><span class="pl-map-chip pl-map-chip--free">Бесплатно</span></div>' : '';
        var placeText = event.place ? escapeHtml(event.place) : '';
        if (event.address) placeText += ' <span class="pl-map-balloon__address">(' + escapeHtml(event.address) + ')</span>';

        var timeText = '';
        if (event.time) {
            var todayStr = window.PermLiveMapData && window.PermLiveMapData.today;
            if (event.date && todayStr && event.date !== todayStr) {
                var parts = event.date.split('-');
                var monthGen = window.getMonthName ? window.getMonthName(+parts[1] - 1, false) : '';
                timeText = (+parts[2]) + ' ' + monthGen + ' в ' + escapeHtml(event.time);
            } else {
                timeText = 'Начало в ' + escapeHtml(event.time);
            }
        }

        var lat = event.coordinates[1];
        var lng = event.coordinates[0];
        var routeHref = 'https://yandex.ru/maps/?rtext=~' + lat + ',' + lng + '&rtt=auto';
        var aboutBtn = '<a class="pl-map-balloon__route pl-map-balloon__route--secondary" href="' + escapeAttr(event.url) + '">О событии</a>';
        var routeBtn = '<a class="pl-map-balloon__route" href="' + routeHref + '" target="_blank" rel="noopener">Маршрут</a>';

        var head = '<div class="pl-map-balloon__head">' + img + '<div class="pl-map-balloon__head-main"><h3 class="pl-map-balloon__title"><a href="' + escapeAttr(event.url) + '">' + escapeHtml(event.title) + '</a></h3>' + tags + '</div></div>';

        var detailsHtml = buildBalloonDetails(event);
        var hintHtml = detailsHtml
            ? '<button type="button" class="pl-map-balloon__expand-hint" data-balloon-expand>' +
              '<i class="fas fa-chevron-up" aria-hidden="true"></i><span>Подробнее</span></button>'
            : '';

        return '<button type="button" class="pl-map-balloon__close" aria-label="Закрыть">&times;</button>' +
            head +
            (event.place ? '<p class="pl-map-balloon__place">' + placeText + '</p>' : '') +
            (timeText ? '<p class="pl-map-balloon__time">' + timeText + '</p>' : '') +
            (event.views > 0 ? '<p class="pl-map-balloon__views"><i class="fa-regular fa-eye" aria-hidden="true"></i> ' + event.views + '</p>' : '') +
            free +
            detailsHtml +
            '<div class="pl-map-balloon__actions">' + aboutBtn + routeBtn + '</div>' +
            hintHtml;
    }

    // ---------- «Свайп вверх»: описание + кнопка покупки ----------

    var TICKET_LOGO_BASE = './assets/img/';
    var TICKET_BRAND_META = {
        yandex: { cls: 'yandex', logo: 'yandex_afisha.svg', alt: 'Яндекс Афиша' },
        afisha: { cls: 'afisha', logo: 'afisha.svg', alt: 'Афиша' },
        kassir: { cls: 'kassir', logo: 'kassir.svg', alt: 'KASSIR.RU' },
        qtickets: { cls: 'qtickets', logo: 'qtickets.svg', alt: 'Qtickets' },
        tbank: { cls: 'tbank', logo: 'tbank.svg', alt: 'Т-Афиша' },
        ticketland: { cls: 'ticketland', logo: 'ticketland.svg', alt: 'Ticketland' },
        mts: { cls: 'mts', logo: 'mts.webp', alt: 'MTS Live' }
    };

    function plainMapText(s) {
        if (!s) return '';
        var d = document.createElement('div');
        d.innerHTML = String(s);
        var t = (d.textContent || '').replace(/\s+/g, ' ').trim();
        return t.length > 1500 ? t.slice(0, 1500).replace(/\s+\S*$/, '') + '…' : t;
    }

    function normalizeTicketBrand(b) {
        b = String(b || '').toLowerCase();
        return TICKET_BRAND_META[b] ? b : '';
    }

    // Локальный фолбэк определения бренда по URL (зеркало ticket_utils.get_ticket_brand;
    // permlive-шорты без dl= здесь не резолвятся — их бренд приходит с сервера).
    function guessTicketBrand(url) {
        var u = String(url || '').toLowerCase();
        if (!u) return '';
        var target = u;
        try {
            var dm = /[?&]dl=([^&]+)/.exec(u);
            if (dm) target = decodeURIComponent(dm[1]).split('?')[0].split('#')[0];
        } catch (e) {}
        if (u.indexOf('tbank-online.com') !== -1) return 'tbank';
        if (target.indexOf('afisha.ru') !== -1 || target.indexOf('yyczo.com') !== -1) return 'afisha';
        // KASSIR (vxrlm/kassir.ru) — до yandex-эвристики: erid=25H8... с цифры.
        if (u.indexOf('vxrlm.com') !== -1 || u.indexOf('kassir.ru') !== -1) return 'kassir';
        var erid = /erid=([^&\s]+)/.exec(u);
        if (target.indexOf('afisha.yandex.ru') !== -1 || (erid && /^\d/.test(erid[1]))) return 'yandex';
        if (target.indexOf('ticketland.ru') !== -1) return 'ticketland';
        if (u.indexOf('qtickets') !== -1) return 'qtickets';
        if (target.indexOf('live.mts.ru') !== -1 || target.indexOf('mts.ru') !== -1 ||
            u.indexOf('cake.permlive.ru/go') !== -1 || u.indexOf('/go/') !== -1) return 'mts';
        return '';
    }

    function eventTicketBrand(event) {
        var url = event.tickets;
        return normalizeTicketBrand(event.ticket_brand || event.ticket_vendor) || guessTicketBrand(url);
    }

    // Промокоды Яндекс Афиши: по яндекс-ссылкам платят только за заказы
    // с промокодом, поэтому под списком кодов показываем обычную кнопку
    // покупки (она ведёт на страницу концерта через dl= рефералку).
    // Зеркало homepage/blocks/yandex_promocodes.html.
    function buildYandexPromosHtml(event) {
        var promos = event.yandex_promocodes;
        if (!promos || !promos.length) return '';
        // Промокоды — только если основная кнопка балуна ведёт на Яндекс.
        if (eventTicketBrand(event) !== 'yandex') return '';
        var hasMarking = false;
        var items = '';
        for (var i = 0; i < promos.length; i++) {
            var p = promos[i] || {};
            if (p.ad_marking) hasMarking = true;
            var cond = 'при заказе от ' + (p.min_price || 0) + ' руб.' +
                (p.new_only ? ' · только для новых пользователей' : ' · для всех пользователей');
            items += '<div class="yandex-promo-item" onclick="copyMapPromoCode(this.querySelector(\'.yandex-promo-code\'))">' +
                '<div class="yandex-promo-info"><span class="yandex-promo-discount">' +
                escapeHtml(p.discount_text || '') + '</span> ' +
                '<span class="yandex-promo-cond">' + escapeHtml(cond) + '</span></div>' +
                '<div class="yandex-promo-actions">' +
                '<button type="button" class="yandex-promo-code" data-code="' +
                escapeAttr(p.code || '') + '"><span class="yandex-promo-code-text">' +
                escapeHtml(p.code || '') + '</span> <i class="fa-solid fa-copy" aria-hidden="true"></i></button>' +
                '</div>' +
                (p.ad_marking ? '<p class="yandex-promo-ad">' + escapeHtml(p.ad_marking) + '</p>' : '') +
                '</div>';
        }
        var marking = (!hasMarking && event.yandex_promo_ad_marking)
            ? '<p class="yandex-promo-ad">' + escapeHtml(event.yandex_promo_ad_marking) + '</p>'
            : '';
        return '<div class="yandex-promo-box"><h2>Скидки на билеты</h2>' +
            '<p class="yandex-promo-sub">Вводить промокод нужно в мобильном приложении Яндекс Афиша.</p>' + items + marking + '</div>';
    }

    function copyMapPromoCode(btn) {
        var code = btn.getAttribute('data-code') || '';
        var all = state.balloonEl.querySelectorAll('.yandex-promo-code');
        for (var i = 0; i < all.length; i++) {
            if (all[i] !== btn) {
                all[i].classList.remove('copied');
                var ot = all[i].querySelector('.yandex-promo-code-text');
                if (ot) ot.textContent = all[i].getAttribute('data-code') || '';
            }
        }
        var label = btn.querySelector('.yandex-promo-code-text');
        function done() {
            btn.classList.add('copied');
            if (label) label.textContent = 'Скопировано!';
        }
        function fallback() {
            var ta = document.createElement('textarea');
            ta.value = code;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            try { document.execCommand('copy'); } catch (e) {}
            document.body.removeChild(ta);
            done();
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(done, fallback);
        } else {
            fallback();
        }
    }
    // Глобально — promo-apply.js делегирует клик по строке промокода.
    window.copyMapPromoCode = copyMapPromoCode;

    function buildTicketButton(event) {
        var url = event.tickets;
        if (!url) return '';
        var brand = eventTicketBrand(event);
        var meta = TICKET_BRAND_META[brand] || null;
        var label = (event.price === 0 && !event.price_unknown) ? 'Бесплатно'
            : event.price > 0 ? 'от ' + event.price + ' руб.'
            : 'Купить билеты';
        var inner = meta
            ? (meta.emoji
                ? '<span class="kassir-emoji" aria-hidden="true">' + meta.emoji + '</span>'
                : '<img src="' + TICKET_LOGO_BASE + meta.logo + '" alt="' + meta.alt + '" loading="lazy" decoding="async">')
            : '<i class="fas fa-ticket" aria-hidden="true"></i>';
        return '<a class="pl-map-balloon__ticket js-ticket-ping' + (meta ? ' pl-map-balloon__ticket--' + meta.cls : '') +
            '" href="' + escapeAttr(url) + '" target="_blank" rel="noopener" data-concert-id="' +
            escapeAttr(event.id) + '" data-ticket-source="vkapp">' + inner +
            '<span>' + escapeHtml(label) + '</span></a>';
    }

    // Описание приходит готовым HTML с сервера — тот же пайплайн фильтров,
    // что на детальной (vk_urlize → enhanced_urlize → linebreaks):
    // VK-разметка [id|имя] → ссылки, URL → <a>, переносы → <br>/<p>.
    function balloonDescHtml(event) {
        if (event.description_html) return String(event.description_html);
        var t = plainMapText(event.description);
        return t ? escapeHtml(t) : '';
    }

    function buildBalloonDetails(event) {
        var hasLoader = typeof window.PermLiveMapDetailLoader === 'function';
        var descHtml = balloonDescHtml(event);
        var promos = buildYandexPromosHtml(event);
        var ticket = buildTicketButton(event);
        if (!descHtml && !ticket && !promos && !hasLoader) return '';
        var inner = '';
        if (descHtml) inner += '<div class="pl-map-balloon__desc">' + descHtml + '</div>';
        if (promos) inner += promos;
        if (ticket) inner += ticket;
        if (!descHtml && !ticket && !promos) {
            inner = '<p class="pl-map-balloon__desc pl-map-balloon__desc--pending">Загрузка…</p>';
        }
        return '<div class="pl-map-balloon__details">' + inner + '</div>';
    }

    function balloonEvent() {
        if (!state.balloonOpenId || state.balloonOpenId === 'cluster') return null;
        return findEvent(state.balloonOpenId);
    }

    function balloonHasExpandable(event) {
        if (!event) return false;
        if (event.description_html || event.description || event.tickets) return true;
        if (event._detailsLoaded) return false;
        return typeof window.PermLiveMapDetailLoader === 'function';
    }

    function expandBalloon(event) {
        if (!balloonHasExpandable(event)) return;
        state.balloonEl.classList.add('pl-map-balloon--expanded');
        ensureBalloonDetails(event);
    }

    function collapseBalloon() {
        state.balloonEl.classList.remove('pl-map-balloon--expanded');
    }

    // Свайп вверх имеет смысл только для одиночного события с деталями:
    // кластеры/списки концертов — просто скроллятся, без разворачивания.
    function canBalloonSwipeUp() {
        if (state.balloonEl.classList.contains('pl-map-balloon--expanded')) return false;
        var event = balloonEvent();
        return !!(event && balloonHasExpandable(event));
    }

    function onBalloonSwipe(dir) {
        if (dir === 'up') {
            var event = balloonEvent();
            if (event) expandBalloon(event);
            return;
        }
        // Свайп вниз закрывает шторку сразу — и в свёрнутом, и в
        // развёрнутом виде (промежуточного «свернуть» нет).
        return false;
    }

    // Если описания/билетов нет в payload карты — догружаем деталку через
    // хук хоста (VK Mini App: /api/concert/<slug>/) и перерисовываем шторку.
    function ensureBalloonDetails(event) {
        if (!event || event._detailsLoaded || event._detailsLoading) return;
        if (typeof window.PermLiveMapDetailLoader !== 'function') {
            event._detailsLoaded = true;
            return;
        }
        event._detailsLoading = true;
        var done = function (info) {
            event._detailsLoading = false;
            event._detailsLoaded = true;
            if (info) {
                if (!event.description_html && info.description_html) {
                    event.description_html = String(info.description_html);
                }
                if (!event.description && info.description) event.description = plainMapText(info.description);
                if (!event.tickets && info.tickets) event.tickets = info.tickets;
                if (!event.ticket_brand && info.ticket_brand) {
                    event.ticket_brand = normalizeTicketBrand(info.ticket_brand);
                }
                if (info.yandex_promocodes && info.yandex_promocodes.length && !event.yandex_promocodes) {
                    event.yandex_promocodes = info.yandex_promocodes;
                }
                if (info.yandex_promo_ad_marking && !event.yandex_promo_ad_marking) {
                    event.yandex_promo_ad_marking = info.yandex_promo_ad_marking;
                }
            }
            if (state.balloonOpenId !== null && String(state.balloonOpenId) === String(event.id)) {
                refreshBalloonContent(event);
                if (!balloonDescHtml(event) && !event.tickets) collapseBalloon();
            }
        };
        try {
            window.PermLiveMapDetailLoader(event, done);
        } catch (e) {
            done(null);
        }
    }

    function refreshBalloonContent(event) {
        var expanded = state.balloonEl.classList.contains('pl-map-balloon--expanded');
        var scrollTop = 0;
        try { scrollTop = state.balloonEl.scrollTop; } catch (e) {}
        paintBalloon(event);
        state.balloonEl.classList.add('pl-map-balloon--open');
        state.balloonEl.classList.remove('pl-map-balloon--list');
        state.balloonEl.classList.remove('pl-map-balloon--tabs');
        state.balloonEl.classList.toggle('pl-map-balloon--expanded', expanded);
        try { state.balloonEl.scrollTop = scrollTop; } catch (e) {}
    }

    function paintBalloon(event) {
        state.balloonEl.innerHTML = buildBalloonContent(event);
        var likeBtn = state.balloonEl.querySelector('.pl-map-balloon__like[data-like-id]');
        if (likeBtn) {
            likeBtn.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); toggleMapLike(event, likeBtn); });
        }
        var expandBtn = state.balloonEl.querySelector('[data-balloon-expand]');
        if (expandBtn) {
            expandBtn.addEventListener('click', function (e) {
                e.stopPropagation(); e.preventDefault();
                if (state.balloonEl.classList.contains('pl-map-balloon--expanded')) {
                    collapseBalloon();
                } else {
                    expandBalloon(balloonEvent() || event);
                }
            });
        }
        var promoBtns = state.balloonEl.querySelectorAll('.yandex-promo-code');
        for (var i = 0; i < promoBtns.length; i++) {
            promoBtns[i].addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); copyMapPromoCode(this); });
        }
    }

    function openBalloon(event, pinEl) {
        state.balloonOpenId = event.id;
        // Открытие балуна = просмотр концерта (общий счётчик views_total).
        if (window.permTrackView) window.permTrackView(event.id);

        var livePin = (pinEl && pinEl.isConnected) ? pinEl : null;
        if (!livePin) {
            try {
                livePin = state.mapEl.querySelector('.pl-map-pin[data-id="' + String(event.id).replace(/"/g, '') + '"]');
            } catch (err) { livePin = null; }
        }
        state.activePinEl = livePin;

        paintBalloon(event);

        state.balloonEl.classList.add('pl-map-balloon--open');
        state.balloonEl.classList.remove('pl-map-balloon--list');
        state.balloonEl.classList.remove('pl-map-balloon--tabs');
        state.balloonEl.classList.remove('pl-map-balloon--expanded');
        setBalloonActive(event.id);
        updateBalloonPosition();
        state.balloonOpenedAt = Date.now();
    }

    function getCsrfToken() {
        if (window.PermLiveMapData && window.PermLiveMapData.csrf) return window.PermLiveMapData.csrf;
        try {
            var m = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/);
            if (m) return decodeURIComponent(m[1]);
        } catch (e) {}
        var inp = document.querySelector('[name=csrfmiddlewaretoken]');
        if (inp && inp.value) return inp.value;
        return '';
    }

    function toggleMapLike(event, btn) {
        if (!event || !btn) return;
        var csrf = getCsrfToken();
        if (!csrf) { showToast('Войдите в профиль, чтобы ставить лайки'); return; }
        btn.disabled = true;
        fetch('/like/' + encodeURIComponent(event.id) + '/', {
            method: 'POST',
            headers: { 'X-CSRFToken': csrf, 'X-Requested-With': 'XMLHttpRequest' },
            credentials: 'same-origin'
        }).then(function (r) {
            if (r.status === 403 || r.status === 401) { window.location.href = '/accounts/login/'; return null; }
            return r.json();
        }).then(function (data) {
            if (!data || typeof data.liked === 'undefined') return;
            event.is_liked = !!data.liked;
            btn.classList.toggle('is_liked', !!data.liked);
            var icon = btn.querySelector('i');
            if (icon) {
                icon.className = (data.liked ? 'fas' : 'far') + ' fa-heart';
                if (data.liked) {
                    btn.classList.remove('liked-burst'); void btn.offsetWidth; btn.classList.add('liked-burst');
                    setTimeout(function(){ btn.classList.remove('liked-burst'); }, 380);
                }
            }
            btn.setAttribute('aria-label', data.liked ? 'Убрать лайк' : 'Поставить лайк');
            btn.title = data.liked ? 'Убрать лайк' : 'Поставить лайк';

            if (typeof data.rating !== 'undefined') {
                event.rating = data.rating;
                try {
                    var newScale = pinScale(event.paid ? 5 : event.rating).toFixed(4);
                    var live = state.activePinEl && String(state.balloonOpenId) === String(event.id) ? state.activePinEl : null;
                    if (live) live.style.setProperty('--pin-scale', newScale);

                    updateClustererFeatures();

                    setTimeout(function(){
                        var fresh = state.mapEl && state.mapEl.querySelector('.pl-map-pin[data-id="' + String(event.id).replace(/"/g,'') + '"]');
                        if (fresh) { fresh.style.setProperty('--pin-scale', newScale); fresh.classList.add('is-active'); state.activePinEl = fresh; updateBalloonPosition(); }
                    }, 80);
                } catch(e){}
            }
        }).catch(function () { showToast('Не удалось поставить лайк'); })
        .then(function(){ btn.disabled = false; });
    }

    function closeBalloon() {
        if (!state.balloonOpenId) return;
        state.balloonEl.classList.remove('pl-map-balloon--open');
        state.balloonEl.classList.remove('pl-map-balloon--anchored');
        state.balloonEl.classList.remove('pl-map-balloon--list');
        state.balloonEl.classList.remove('pl-map-balloon--tabs');
        state.balloonEl.classList.remove('pl-map-balloon--expanded');
        state.balloonEl.style.left = '';
        state.balloonEl.style.top = '';
        state.balloonEl.style.transform = '';
        setBalloonActive(null);
        state.balloonOpenId = null;
        state.activePinEl = null;
    }

    function setBalloonActive(id) {
        var pins = state.mapEl.querySelectorAll('.pl-map-pin');
        for (var i = 0; i < pins.length; i++) {
            var isAct = pins[i].getAttribute('data-id') === String(id);
            pins[i].classList.toggle('is-active', isAct);
            if (pins[i]._ymarker && pins[i]._lnglat) setMarkerZIndex(pins[i]._ymarker, pins[i]._lnglat, isAct);
        }
    }

    function positionBalloonNear(pinEl) {
        if (!pinEl) return;
        if (window.innerWidth <= 600) {
            state.balloonEl.classList.remove('pl-map-balloon--anchored');
            return;
        }
        var mapRect = state.mapEl.getBoundingClientRect();
        var r = pinEl.getBoundingClientRect();
        var x = r.left + r.width / 2 - mapRect.left;
        var y = r.top - mapRect.top;
        var bw = state.balloonEl.offsetWidth || 300;
        var bh = state.balloonEl.offsetHeight || 220;
        var cw = state.mapEl.clientWidth;
        var xClamped = Math.max(bw / 2 + 8, Math.min(x, cw - bw / 2 - 8));
        state.balloonEl.style.left = Math.round(xClamped) + 'px';
        var _mapRect2 = state.mapEl.getBoundingClientRect();
        var _ch2 = state.mapEl.clientHeight;
        var _visTop = Math.max(0, -_mapRect2.top);
        var _visBottom = Math.min(_ch2, (window.innerHeight || _ch2) - _mapRect2.top);
        var aboveFits = (y - bh - 12) >= _visTop + 8;
        var belowFits = (y + 44 + bh) <= _visBottom - 8;
        state.balloonEl.style.maxHeight = '';
        state.balloonEl.style.overflowY = '';
        state.balloonEl.classList.remove('pl-map-balloon--docked');
        if (aboveFits) {
            state.balloonEl.style.top = Math.round(y - 12) + 'px';
            state.balloonEl.style.transform = 'translate(-50%, -100%)';
            state.balloonEl.classList.remove('pl-map-balloon--below');
        } else if (belowFits) {
            state.balloonEl.style.top = Math.round(y + 44) + 'px';
            state.balloonEl.style.transform = 'translate(-50%, 0)';
            state.balloonEl.classList.add('pl-map-balloon--below');
        } else {
            // Не влезает ни сверху, ни снизу — шторка на всю видимую
            // высоту (как развёрнутая): свёрнутый состав виден целиком.
            var _stripH = Math.max(120, _visBottom - _visTop - 16);
            state.balloonEl.style.maxHeight = _stripH + 'px';
            state.balloonEl.style.overflowY = 'auto';
            state.balloonEl.style.top = Math.round(_visTop + 8) + 'px';
            state.balloonEl.style.transform = 'translate(-50%, 0)';
            state.balloonEl.classList.remove('pl-map-balloon--below');
            state.balloonEl.classList.add('pl-map-balloon--docked');
        }
        state.balloonEl.classList.add('pl-map-balloon--anchored');
    }

    function updateBalloonPosition() {
        if (state.balloonOpenId && state.activePinEl) {
            positionBalloonNear(state.activePinEl);
        }
    }

    function balloonCloseListener(e) {
        if (!state.balloonOpenId) return;
        var t = e.target;
        if (t && t.closest && t.closest('.pl-map-balloon, .pl-map-pin, .pl-map-cluster')) return;
        closeBalloon();
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function escapeAttr(str) {
        return escapeHtml(str);
    }

    var FLOWER_ITEMS = [
        { id: 'propose', label: 'Предложить событие', icon: '＋', cls: 'pl-map-flower__petal--propose' }
    ];
    var ME = (window.PermLiveMapData && window.PermLiveMapData.mapUser) || { is_auth: false, name: '', avatar: '', is_staff: false };

    // onSwipeDir(dir) — необязательный хук: 'up' (свайп вверх) и 'down'
    // (свайп вниз). Для 'down' возврат true «съедает» жест.
    // canSwipeUp() — разрешает перехватывать свайп вверх. Без него
    // вертикальные жесты внутри скроллящейся шторки остаются нативными.
    function attachSwipeClose(el, onClose, onSwipeDir, canSwipeUp) {
        if (!el || el.__plSwipe) return;
        el.__plSwipe = true;

        var startY = null;
        var lastDy = 0;
        var tracking = false;
        var dragging = false;

        function touchStart(e) {
            if (window.innerWidth > 600) return;
            if (!el.classList.contains('pl-map-balloon--open')) return;
            if (e.touches.length !== 1) return;
            if (el.scrollTop > 0) return;
            startY = e.touches[0].clientY;
            lastDy = 0;
            tracking = false;
            dragging = false;
            el.style.transition = 'none';
        }

        function touchMove(e) {
            if (startY === null) return;
            var dy = e.touches[0].clientY - startY;
            lastDy = dy;
            if (Math.abs(dy) <= 4) return;
            // Свайп вверх — наш жест только там, где есть что разворачивать
            // (canSwipeUp). Иначе это нативная прокрутка контента шторки —
            // отпускаем жест и не preventDefault'им, иначе страница
            // «замирает» и описание не пролистать.
            if (dy < 0 && !(typeof canSwipeUp === 'function' && canSwipeUp())) {
                startY = null;
                lastDy = 0;
                tracking = false;
                dragging = false;
                el.style.transition = '';
                el.style.transform = '';
                return;
            }
            tracking = true;
            dragging = true;
            if (e.cancelable) e.preventDefault();
            // Вниз — шторка едет за пальцем; вверх — лёгкое «приподнимание»
            // с сопротивлением (сигнал «потяни, чтобы развернуть»).
            el.style.transform = dy > 0
                ? 'translateY(' + Math.round(dy) + 'px)'
                : 'translateY(' + Math.round(dy * 0.3) + 'px)';
        }

        function touchEnd() {
            if (startY === null) return;
            var dy = lastDy;
            var up = tracking && dy < -56;
            var down = tracking && (dy > 90 || dy > el.offsetHeight * 0.25);
            startY = null;
            lastDy = 0;
            tracking = false;
            dragging = false;
            el.style.transition = '';
            el.style.transform = '';
            if (up && typeof onSwipeDir === 'function') {
                onSwipeDir('up');
                return;
            }
            if (down) {
                if (typeof onSwipeDir === 'function' && onSwipeDir('down')) return;
                onClose();
            }
        }

        el.addEventListener('touchstart', touchStart, { passive: true });
        el.addEventListener('touchmove', touchMove, { passive: false });
        el.addEventListener('touchend', touchEnd, { passive: true });
        el.addEventListener('touchcancel', touchEnd, { passive: true });
    }

    function screenToLngLat(clientX, clientY) {
        if (!state.map) return null;
        var map = state.map;
        var zoom = map.zoom;
        var center = map.center;
        var projection = map.projection;
        if (typeof zoom !== 'number' || !center || !projection || !projection.toWorldCoordinates) return null;
        var rect = state.mapEl.getBoundingClientRect();
        var cw = rect.width > 0 ? rect.width : state.mapEl.clientWidth;
        var ch = rect.height > 0 ? rect.height : state.mapEl.clientHeight;
        if (cw <= 0 || ch <= 0) return null;
        try {
            var centerWorld = projection.toWorldCoordinates(center);
            var worldPerPx = 1 / (128 * Math.pow(2, zoom));
            var ll = projection.fromWorldCoordinates({
                x: centerWorld.x + (clientX - rect.left - cw / 2) * worldPerPx,
                y: centerWorld.y - (clientY - rect.top - ch / 2) * worldPerPx
            });
            return [
                Math.round(ll[0] * 1000000) / 1000000,
                Math.round(ll[1] * 1000000) / 1000000
            ];
        } catch (err) {
            return null;
        }
    }

    function closeSiteOverlays() {
        var closed = false;
        try {
            if (typeof window.__plMapSiteCloseOverlays === 'function') {
                if (window.__plMapSiteCloseOverlays()) closed = true;
            }
        } catch (e) {}
        try {
            var roots = [];
            if (state.mapEl && state.mapEl.querySelector) roots.push(state.mapEl);
            roots.push(document);
            var dd = null, mb = null, cm = null, co = null, db = null;
            for (var ri = 0; ri < roots.length; ri++) {
                var root = roots[ri];
                if (!dd) dd = root.querySelector('.pl-map-mode-dropdown--open');
                if (!mb) mb = root.querySelector('.pl-map-mode-btn--open');
                if (!cm) cm = root.querySelector('.pl-map-calendar-modal--open');
                if (!co) co = root.querySelector('.pl-map-calendar-overlay--show');
                if (!db) db = root.querySelector('.pl-map-date-btn--open');
            }
            if (dd) { dd.classList.remove('pl-map-mode-dropdown--open'); closed = true; }
            if (mb) { mb.classList.remove('pl-map-mode-btn--open'); closed = true; }
            if (cm) {
                cm.classList.remove('pl-map-calendar-modal--open');
                try { cm.setAttribute('aria-hidden', 'true'); } catch (e2) {}
                closed = true;
            }
            if (co) { co.classList.remove('pl-map-calendar-overlay--show'); closed = true; }
            if (db && cm) { db.classList.remove('pl-map-date-btn--open'); }
        } catch (e) {}
        return closed;
    }

    function closeMapPopups() {
        var any = false;
        if (state.balloonOpenId) { closeBalloon(); any = true; }
        if (isLegendOpen()) { closeLegend(); any = true; }
        if (isFlowerOpen()) { hideFlower(); any = true; }
        if (state.proposeEl && state.proposeEl.classList.contains('pl-map-emotion-composer--open')) { hideProposeComposer(); any = true; }
        clearFlowerTap();
        return any;
    }

    function getMapZoom(fallback) {
        try {
            var m = state.map;
            if (!m) return fallback;
            if (typeof m.getZoom === 'function') return m.getZoom();
            if (typeof m.zoom === 'number') return m.zoom;
            if (m.camera && typeof m.camera.zoom === 'number') return m.camera.zoom;
        } catch (e) {}
        return fallback;
    }

    function changeZoomBy(delta) {
        if (!state.map || !state.map.setLocation) return;
        var cur = getMapZoom(14);
        if (typeof cur !== 'number' || isNaN(cur)) cur = 14;
        var nz = Math.max(4, Math.min(19, cur + delta));
        try { state.map.setLocation({ zoom: nz, duration: 200 }); } catch (e) {}
    }

    function isMapUI(e) {
        var t = document.elementFromPoint(e.clientX, e.clientY);
        if (!t || !t.closest) return false;
        if (t.closest('.pl-map-pin, .pl-map-cluster, .pl-map-balloon, ' +
            '.pl-map-propose-composer, .pl-map-propose-overlay, ' +
            '.pl-map-flower, .pl-map-flower-overlay, ' +
            '.pl-map-date-btn, .pl-map-mode-btn, .pl-map-mode-dropdown, .pl-map-legend-modal, .pl-map-legend-overlay, ' +
            '.pl-map-controls, .pl-map-calendar-modal, .pl-map-calendar-overlay')) return true;

        if (t.closest('[class*="controls"], [class*="copyright"], [class*="logo"], a[href*="yandex"]')) return true;

        if (t.closest('#map button, #map a') ) {
            if (!t.closest('.pl-map-pin, .pl-map-cluster')) return true;
        }
        return false;
    }

    /* Селектор интерфейса поверх карты: календарь, кнопки, балуны, композеры.
       Тап по нему не должен уходить пинам/кластерам, даже если те геометрически
       под интерфейсом (elementsFromPoint их находит сквозь модалку). */
    var MAP_UI_SEL = '.pl-map-balloon, ' +
        '.pl-map-flower, .pl-map-flower-overlay, .pl-map-propose-composer, .pl-map-propose-overlay, ' +
        '.pl-map-controls, .pl-map-date-btn, .pl-map-mode-btn, .pl-map-mode-dropdown, ' +
        '.pl-map-calendar-modal, .pl-map-calendar-overlay, .pl-map-legend-modal, .pl-map-legend-overlay';
    function overlayTarget(t) {
        if (!t || !t.closest) return false;
        if (t.closest('.pl-map-pin, .pl-map-cluster')) return false;
        return !!t.closest(MAP_UI_SEL);
    }

    var flowerTap = null;
    function clearFlowerTap() { flowerTap = null; }

    function buildFlower() {
        if (state.flowerOverlayEl) return;
        state.flowerOverlayEl = el('div', 'pl-map-flower-overlay');
        state.flowerOverlayEl.addEventListener('click', function (e) { e.stopPropagation(); hideFlower(); });
        state.mapEl.appendChild(state.flowerOverlayEl);
        state.flowerEl = el('div', 'pl-map-flower');
        state.flowerEl.setAttribute('role', 'menu');
        var center = el('div', 'pl-map-flower__center');
        center.setAttribute('aria-hidden', 'true');
        state.flowerEl.appendChild(center);
        FLOWER_ITEMS.forEach(function (item) {
            var btn = el('button', 'pl-map-flower__petal ' + (item.cls || ''));
            btn.type = 'button';
            btn.setAttribute('role', 'menuitem');
            btn.setAttribute('data-flower-id', item.id);
            btn.setAttribute('aria-label', item.label);
            btn.innerHTML = '<span class="pl-map-flower__petal-icon" aria-hidden="true">' + escapeHtml(item.icon) + '</span>' +
                '<span class="pl-map-flower__petal-label">' + escapeHtml(item.label) + '</span>';
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                var id = this.getAttribute('data-flower-id');
                handleFlowerPick(id);
            });
            state.flowerEl.appendChild(btn);
        });
        state.mapEl.appendChild(state.flowerEl);
    }

    function handleFlowerPick(id) {
        var ll = state.flowerAnchor && state.flowerAnchor.slice();
        var sx = state.flowerScreen ? state.flowerScreen[0] : 0;
        var sy = state.flowerScreen ? state.flowerScreen[1] : 0;
        hideFlower();
        if (id === 'propose') {
            showProposeComposer(ll, sx, sy);
        }
    }

    function showFlower(ll, clientX, clientY) {
        if (!state.mapEl || !ll) return;
        buildFlower();
        state.flowerAnchor = ll.slice();
        state.flowerScreen = [clientX, clientY];

        var rect = state.mapEl.getBoundingClientRect();
        var cx = clientX - rect.left;
        var cy = clientY - rect.top;

        var radius = window.innerWidth <= 600 ? 64 : 78;
        var pad = radius + 48;
        var cw = state.mapEl.clientWidth, ch = state.mapEl.clientHeight;
        cx = Math.max(pad, Math.min(cx, cw - pad));
        cy = Math.max(pad, Math.min(cy, ch - pad));
        state.flowerEl.style.left = Math.round(cx) + 'px';
        state.flowerEl.style.top = Math.round(cy) + 'px';

        var petals = state.flowerEl.querySelectorAll('.pl-map-flower__petal');
        var n = petals.length;
        var step = n ? 360 / n : 0;
        var start = -90;
        for (var i = 0; i < petals.length; i++) {
            var ang = (start + step * i) * Math.PI / 180;
            var fx = Math.cos(ang) * radius;
            var fy = Math.sin(ang) * radius;
            petals[i].style.setProperty('--fx', Math.round(fx) + 'px');
            petals[i].style.setProperty('--fy', Math.round(fy) + 'px');

            petals[i].style.transform = 'translate(calc(-50% + var(--fx)), calc(-50% + var(--fy))) scale(0.6)';
        }
        state.flowerOverlayEl.classList.add('pl-map-flower-overlay--show');
        state.flowerEl.classList.add('pl-map-flower--open');

        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                var petals2 = state.flowerEl.querySelectorAll('.pl-map-flower__petal');
                for (var j = 0; j < petals2.length; j++) {
                    petals2[j].style.transform = 'translate(calc(-50% + var(--fx)), calc(-50% + var(--fy))) scale(1)';
                    petals2[j].style.opacity = '1';
                }
            });
        });

        setTimeout(function () {
            document.addEventListener('keydown', flowerEsc, { once: false });
        }, 0);
    }

    function flowerEsc(e) {
        if (e.key === 'Escape') { hideFlower(); hideProposeComposer(); }
    }

    function hideFlower() {
        if (state.flowerEl) {
            state.flowerEl.classList.remove('pl-map-flower--open');
            var petals = state.flowerEl.querySelectorAll('.pl-map-flower__petal');
            for (var i = 0; i < petals.length; i++) {
                petals[i].style.opacity = '';
                petals[i].style.transform = '';
            }
        }
        if (state.flowerOverlayEl) state.flowerOverlayEl.classList.remove('pl-map-flower-overlay--show');
        state.flowerAnchor = null;
        state.flowerScreen = null;
        document.removeEventListener('keydown', flowerEsc);
    }

    function isFlowerOpen() {
        return !!(state.flowerEl && state.flowerEl.classList.contains('pl-map-flower--open'));
    }

    function buildProposeComposer() {
        if (state.proposeEl) return;
        state.proposeOverlayEl = el('div', 'pl-map-emotion-overlay pl-map-propose-overlay');
        state.proposeOverlayEl.addEventListener('click', function (e) { e.stopPropagation(); hideProposeComposer(); });
        state.mapEl.appendChild(state.proposeOverlayEl);
        state.proposeEl = el('div', 'pl-map-emotion-composer pl-map-propose-composer');
        state.proposeEl.setAttribute('role', 'dialog');
        state.proposeEl.setAttribute('aria-modal', 'true');
        var head = el('div', 'pl-map-emotion-composer__head');
        var title = el('div', 'pl-map-emotion-composer__title', 'Предложить событие');
        var closeBtn = el('button', 'pl-map-control-btn pl-map-emotion-composer__close', '&times;');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', 'Закрыть');
        closeBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); hideProposeComposer(); });
        head.appendChild(title);
        head.appendChild(closeBtn);
        var input = el('input', 'pl-map-emotion-composer__input pl-map-propose-input');
        input.type = 'text';
        input.placeholder = 'Ссылка на событие (VK, Яндекс Афиша и т.д.)';
        input.setAttribute('inputmode', 'url');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('spellcheck', 'false');
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); submitPropose(); }
            if (e.key === 'Escape') hideProposeComposer();
        });
        var submitBtn = el('button', 'pl-map-emotion-composer__submit pl-map-propose-submit', 'Отправить на проверку');
        submitBtn.type = 'button';
        submitBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); submitPropose(); });
        var hint = el('div', 'pl-map-propose-composer__hint', 'Скинь ссылку — проверим и добавим в афишу');
        var alt = el('div', 'pl-map-propose-composer__hint');
        alt.innerHTML = '<a href="/add/" style="color:#e14425;text-decoration:none">Открыть полную форму &rarr;</a>';
        state.proposeEl.appendChild(head);
        state.proposeEl.appendChild(input);
        state.proposeEl.appendChild(submitBtn);
        state.proposeEl.appendChild(hint);
        state.proposeEl.appendChild(alt);
        state.mapEl.appendChild(state.proposeEl);
        attachSwipeClose(state.proposeEl, hideProposeComposer);
    }

    function showProposeComposer(ll, clientX, clientY) {
        buildProposeComposer();

        state.flowerAnchor = ll ? ll.slice() : null;
        var input = state.proposeEl.querySelector('.pl-map-propose-input');
        if (input) { input.value = ''; setTimeout(function () { input.focus(); }, 80); }
        state.proposeEl.classList.add('pl-map-emotion-composer--open');
        state.proposeOverlayEl.classList.add('pl-map-emotion-overlay--show');
        positionProposeComposer(clientX, clientY);
    }

    function positionProposeComposer(clientX, clientY) {
        if (!state.proposeEl || window.innerWidth <= 600) {
            if (state.proposeEl) { state.proposeEl.style.left = ''; state.proposeEl.style.top = ''; }
            return;
        }
        var mapRect = state.mapEl.getBoundingClientRect();
        var cw = state.mapEl.clientWidth, ch = state.mapEl.clientHeight;
        var w = state.proposeEl.offsetWidth || 360, h = state.proposeEl.offsetHeight || 260;
        var cx = clientX ? clientX - mapRect.left : cw / 2;
        var cy = clientY ? clientY - mapRect.top : ch / 2;
        cx = Math.max(w / 2 + 12, Math.min(cx, cw - w / 2 - 12));
        cy = Math.max(h / 2 + 12, Math.min(cy, ch - h / 2 - 12));
        state.proposeEl.style.left = Math.round(cx) + 'px';
        state.proposeEl.style.top = Math.round(cy) + 'px';
    }

    function hideProposeComposer() {
        if (!state.proposeEl) return;
        state.proposeEl.classList.remove('pl-map-emotion-composer--open');
        if (state.proposeOverlayEl) state.proposeOverlayEl.classList.remove('pl-map-emotion-overlay--show');
    }

    function submitPropose() {
        if (!state.proposeEl) return;
        var input = state.proposeEl.querySelector('.pl-map-propose-input');
        var link = input ? input.value.trim() : '';
        if (!link) { showToast('Вставь ссылку на событие'); if (input) input.focus(); return; }
        /* VKMINI: из миника отправляем через VK propose (только привязанные); /add/ с github.io не сработает */
        try {
            if (window.vkBridge) {
                var vkp = window.PermLiveMapVk;
                if (!vkp || !vkp.vk_user_id) {
                    showToast('Войдите на permlive.ru через VK, чтобы предлагать события');
                    return;
                }
                var pbtn = state.proposeEl.querySelector('.pl-map-propose-submit');
                if (pbtn) { pbtn.disabled = true; pbtn.textContent = 'Отправляем…'; }
                fetch('/api/vk/propose/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    body: JSON.stringify({ link: link, vk_user_id: vkp.vk_user_id, vk_name: vkp.vk_name || '', vk_params: vkp.vk_params || undefined })
                }).then(function (r) {
                    return r.text().then(function (t) {
                        var d = null;
                        try { d = JSON.parse(t); } catch (err) {}
                        return { ok: r.ok, d: d };
                    });
                }).then(function (res) {
                    if (res.ok && res.d && (res.d.ok || res.d.error === 'duplicate' || res.d.error === 'in_db')) {
                        hideProposeComposer();
                        showToast(res.d.error ? 'Такое событие уже предложили — скоро проверим' : 'Спасибо! Проверим и добавим событие в афишу');
                    } else {
                        showToast((res.d && (res.d.message || res.d.error)) || 'Не удалось отправить. Проверь ссылку');
                    }
                }).catch(function () {
                    showToast('Сеть недоступна, попробуй ещё раз');
                }).then(function () {
                    if (pbtn) { pbtn.disabled = false; pbtn.textContent = 'Отправить на проверку'; }
                });
                return;
            }
        } catch (e) {}
        var btn = state.proposeEl.querySelector('.pl-map-propose-submit');
        if (btn) { btn.disabled = true; btn.textContent = 'Отправляем…'; }
        var csrf = (window.PermLiveMapData && window.PermLiveMapData.csrf) || '';
        var body = new URLSearchParams();
        body.set('link', link);
        body.set('hp_website', '');
        body.set('csrfmiddlewaretoken', csrf);
        fetch('/add/', {
            method: 'POST',
            headers: {
                'X-Requested-With': 'XMLHttpRequest',
                'X-CSRFToken': csrf,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: body.toString(),
            credentials: 'same-origin'
        }).then(function (r) {
            var url = r.url || '';
            var ok = r.ok;

            if (url.indexOf('result=added') !== -1) {
                hideProposeComposer();
                showToast('Спасибо! Проверим и добавим событие в афишу');
            } else if (url.indexOf('result=duplicate') !== -1) {
                hideProposeComposer();
                showToast('Это событие уже предложили — скоро проверим');
            } else if (url.indexOf('result=in_db') !== -1) {
                hideProposeComposer();
                showToast('Это событие уже в базе, скоро опубликуем');
            } else if (url.indexOf('result=published') !== -1) {
                hideProposeComposer();
                showToast('Это событие уже опубликовано на сайте');
            } else if (url.indexOf('result=error') !== -1) {
                var m = url.match(/[?&]code=([^&]+)/);
                var code = m ? decodeURIComponent(m[1]) : '';
                var msgs = { empty: 'Вставь ссылку на событие', invalid: 'Похоже, это не ссылка. Проверь её', rate: 'Можно не более 3 ссылок в час. Попробуй позже' };
                showToast(msgs[code] || 'Не удалось отправить. Проверь ссылку');
            } else if (!ok) {
                showToast('Ошибка сервера (' + r.status + '), попробуй ещё раз');
            } else {
                hideProposeComposer();
                showToast('Спасибо! Ссылка отправлена');
            }
        }).catch(function () {
            showToast('Сеть недоступна, попробуй ещё раз');
        }).then(function () {
            if (btn) { btn.disabled = false; btn.textContent = 'Отправить на проверку'; }
        });
    }

    function showToast(msg) {
        if (!state.mapEl) return;
        var toast = state.mapEl.querySelector('.pl-map-toast');
        if (!toast) {
            toast = el('div', 'pl-map-toast');
            state.mapEl.appendChild(toast);
        }
        toast.textContent = msg;
        toast.classList.add('pl-map-toast--show');
        clearTimeout(state.toastTimer);
        state.toastTimer = setTimeout(function () {
            toast.classList.remove('pl-map-toast--show');
        }, 4500);
    }

    function saveUserLocation(ll) {
        try {
            localStorage.setItem(LOCATION_KEY, JSON.stringify({ coords: ll, ts: Date.now() }));
        } catch (e) {}
    }

    function loadUserLocation() {
        try {
            var raw = localStorage.getItem(LOCATION_KEY);
            if (!raw) return null;
            var data = JSON.parse(raw);
            if (!data || !data.coords || !data.ts) return null;
            if (Date.now() - data.ts > LOCATION_TTL) return null;
            return data.coords;
        } catch (e) { return null; }
    }

    function addUserMarker(ll) {
        state.userCoords = ll;
        if (state.userMarker) {
            state.userMarker.update({ coordinates: ll });
            return;
        }
        var markerEl = el('div', 'pl-map-user-marker');
        markerEl.innerHTML = '<div class="pl-map-user-dot"></div><div class="pl-map-user-pulse"></div>';
        markerEl.title = 'Вы здесь';
        state.userMarker = new window.PermLiveMaps.YMapMarker({
            coordinates: ll,
            draggable: true,
            onDragEnd: function () {
                var pos = state.userMarker && state.userMarker.coordinates;
                if (pos && pos.length === 2) {
                    state.userCoords = pos;
                    saveUserLocation(pos);
                }
            }
        }, markerEl);
        state.map.addChild(state.userMarker);
    }

    function requestUserLocation(center, silent) {
        function notify(msg) {
            if (!silent) showToast(msg);
        }
        function centerAt(ll) {
            if (center && state.map) {
                state.map.setLocation({ center: ll, zoom: 15, duration: 400, easing: 'ease-in-out' });
            }
        }
        var cached = loadUserLocation();
        if (cached) {
            addUserMarker(cached);
            centerAt(cached);
            return;
        }
        if (!navigator.geolocation) {
            notify('Геолокация не поддерживается этим браузером');
            return;
        }
        if (window.isSecureContext === false) {
            notify('Геолокация работает только по HTTPS (защищённое соединение)');
            return;
        }
        notify('Определяем местоположение…');
        navigator.geolocation.getCurrentPosition(function (pos) {
            var ll = [pos.coords.longitude, pos.coords.latitude];
            addUserMarker(ll);
            saveUserLocation(ll);
            centerAt(ll);
            notify('Вы здесь');
        }, function (err) {
            var msg = 'Не удалось определить местоположение';
            if (err && err.code === 1) {
                msg = 'Доступ к геолокации запрещён — разрешите его в настройках браузера';
            } else if (err && err.code === 2) {
                msg = 'Геолокация недоступна (нет сигнала GPS/сети)';
            } else if (err && err.code === 3) {
                msg = 'Не удалось определить местоположение (таймаут)';
            }
            notify(msg);
        }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 600000 });
    }

    function svhHeight() {
        try {
            var probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100svh;pointer-events:none;z-index:-1';
            document.body.appendChild(probe);
            var h = probe.offsetHeight;
            probe.parentNode.removeChild(probe);
            return h || 0;
        } catch (err) {
            return 0;
        }
    }

    function safeAreaInsetBottom() {
        try {
            var probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;padding-bottom:env(safe-area-inset-bottom,0px)';
            document.body.appendChild(probe);
            var v = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
            probe.parentNode.removeChild(probe);
            return v;
        } catch (err) {
            return 0;
        }
    }

    function setMapHeight() {
        var mapEl = document.getElementById('map');
        if (!mapEl) return;
        if (!document.body.classList.contains('map-tab-open')) {
            document.body.style.removeProperty('height');
            document.body.style.removeProperty('overflow');
            document.body.style.removeProperty('--header-height');
            document.documentElement.style.removeProperty('height');
            return;
        }
        var headerHeight = 64;
        var isFs = document.body.classList.contains('pl-map-fs');
        var headEl = document.querySelector('.map-page-head');
        var headHeight = headEl ? headEl.offsetHeight : 0;
        var topOffset = isFs ? 0 : headerHeight;

        var svh = svhHeight();
        var layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
        var vv = window.visualViewport;
        var bottomReserve = safeAreaInsetBottom();

        var vh;
        if (vv && vv.height) {
            /* visualViewport — реальная видимая высота: пересчитывается
               при показе/скрытии строки URL браузера, поэтому карта
               всегда доходит до низа экрана без белой полосы. */
            vh = (vv.offsetTop || 0) + vv.height;
        } else if (svh > 0) {
            vh = svh;
        } else {
            vh = layoutH;
        }

        var top = topOffset + headHeight;
        var mapHeight = Math.max(vh - top - bottomReserve, 240);
        document.body.style.setProperty('--header-height', headerHeight + 'px');

        if (mapEl.style.height !== mapHeight + 'px' ||
            mapEl.style.top !== top + 'px' ||
            mapEl.style.getPropertyValue('--pl-map-bottom') !== bottomReserve + 'px') {
            mapEl.style.height = mapHeight + 'px';
            mapEl.style.top = top + 'px';

            mapEl.style.setProperty('--pl-map-bottom', bottomReserve + 'px');
        }

        document.documentElement.style.height = '100%';
        if (document.body.style.height !== vh + 'px') document.body.style.height = vh + 'px';
        document.body.style.overflow = 'hidden';
    }

    /* ---------- Легенда карты (только просмотр, фильтры не трогает) ---------- */
    var legendModal = null;
    var legendOverlay = null;

    function isLegendOpen() {
        return !!(legendModal && legendModal.classList.contains('pl-map-legend-modal--open'));
    }

    function legendRow(color, label, count, extraCls) {
        var cnt = (typeof count === 'number' && count > 0)
            ? '<span class="pl-map-legend__count">' + count + '</span>' : '';
        return '<div class="pl-map-legend__row' + (extraCls ? ' ' + extraCls : '') + '">' +
            '<span class="pl-map-legend__dot" style="background:' + escapeAttr(color) + '"></span>' +
            '<span class="pl-map-legend__label">' + escapeHtml(label) + '</span>' + cnt + '</div>';
    }

    function legendFilterRow(color, label, count, key) {
        var on = state.filters[key] !== false;
        var cnt = (typeof count === 'number' && count > 0)
            ? '<span class="pl-map-legend__count">' + count + '</span>' : '';
        return '<button type="button" class="pl-map-legend__row pl-map-legend__row--toggle' +
            (on ? '' : ' is-off') + '" data-key="' + escapeAttr(key) + '"' +
            ' aria-pressed="' + (on ? 'true' : 'false') + '" title="' +
            escapeAttr(label + ': ' + (on ? 'показаны' : 'скрыты') + ' — нажмите, чтобы переключить') + '">' +
            '<span class="pl-map-legend__dot" style="background:' + escapeAttr(color) + '"></span>' +
            '<span class="pl-map-legend__label">' + escapeHtml(label) + '</span>' + cnt +
            '<i class="fas ' + (on ? 'fa-eye' : 'fa-eye-slash') + ' pl-map-legend__eye" aria-hidden="true"></i></button>';
    }

    function paintLegendToggles() {
        if (!legendModal) return;
        var rows = legendModal.querySelectorAll('.pl-map-legend__row--toggle');
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var key = r.getAttribute('data-key');
            var on = state.filters[key] !== false;
            r.classList.toggle('is-off', !on);
            r.setAttribute('aria-pressed', on ? 'true' : 'false');
            var ic = r.querySelector('.pl-map-legend__eye');
            if (ic) {
                ic.className = 'fas ' + (on ? 'fa-eye' : 'fa-eye-slash') + ' pl-map-legend__eye';
            }
        }
    }

    function openLegend() {
        closeBalloon();
        if (!legendModal) {
            legendOverlay = el('div', 'pl-map-legend-overlay');
            legendOverlay.addEventListener('click', function () { closeLegend(); });
            legendModal = el('div', 'pl-map-legend-modal');
            legendModal.setAttribute('role', 'dialog');
            legendModal.setAttribute('aria-label', 'Легенда карты');
            document.body.appendChild(legendOverlay);
            document.body.appendChild(legendModal);
        }
        var avail = getTypeAvailability();
        var rows = '';
        for (var k = 0; k < FILTER_TYPES.length; k++) {
            var key = FILTER_TYPES[k];
            rows += legendFilterRow(GENRE_COLORS[key], GENRE_LABELS[key], avail.counts[key], key);
        }
        legendModal.innerHTML =
            '<button type="button" class="pl-map-legend-modal__close" aria-label="Закрыть легенду">&times;</button>' +
            '<div class="pl-map-legend-modal__title">Легенда — нажми, чтобы скрыть или показать</div>' + rows;
        var closeBtn = legendModal.querySelector('.pl-map-legend-modal__close');
        if (closeBtn) closeBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            closeLegend();
        });
        var toggles = legendModal.querySelectorAll('.pl-map-legend__row--toggle');
        for (var ti = 0; ti < toggles.length; ti++) {
            (function (row) {
                row.addEventListener('click', function (e) {
                    e.stopPropagation();
                    var tkey = row.getAttribute('data-key');
                    state.filters[tkey] = !(state.filters[tkey] !== false);
                    applyFilterChange();
                    paintLegendToggles();
                });
            })(toggles[ti]);
        }
        legendOverlay.classList.add('pl-map-legend-overlay--show');
        legendModal.classList.add('pl-map-legend-modal--open');
        legendModal.setAttribute('aria-hidden', 'false');
    }

    function closeLegend() {
        var closed = false;
        if (legendModal && legendModal.classList.contains('pl-map-legend-modal--open')) {
            legendModal.classList.remove('pl-map-legend-modal--open');
            legendModal.setAttribute('aria-hidden', 'true');
            closed = true;
        }
        if (legendOverlay && legendOverlay.classList.contains('pl-map-legend-overlay--show')) {
            legendOverlay.classList.remove('pl-map-legend-overlay--show');
            closed = true;
        }
        return closed;
    }

    function buildControls() {
        var controls = el('div', 'pl-map-controls');

        var geoBtn = el('button', 'pl-map-control-btn', '<i class="fas fa-location-crosshairs" aria-hidden="true"></i>');
        geoBtn.type = 'button';
        geoBtn.title = 'Моё местоположение';
        geoBtn.setAttribute('aria-label', 'Показать моё местоположение');
        geoBtn.addEventListener('click', function () {
            requestUserLocation(true);
        });
        controls.appendChild(geoBtn);

        var fsBtn = el('button', 'pl-map-control-btn', '<i class="fas fa-expand" aria-hidden="true"></i>');
        fsBtn.type = 'button';
        fsBtn.title = 'Полноэкранный режим';
        fsBtn.setAttribute('aria-label', 'Полноэкранный режим');
        fsBtn.addEventListener('click', function () {
            var isFs = document.body.classList.toggle('pl-map-fs');
            fsBtn.innerHTML = isFs ? '<i class="fas fa-compress" aria-hidden="true"></i>' : '<i class="fas fa-expand" aria-hidden="true"></i>';
            setMapHeight();
        });
        controls.appendChild(fsBtn);

        // Легенда карты: заодно переключатель типов (глазики в строках).
        var legendBtn = el('button', 'pl-map-control-btn pl-map-legend-btn', '<i class="fas fa-circle-question" aria-hidden="true"></i>');
        legendBtn.type = 'button';
        legendBtn.title = 'Легенда карты: цвета и фильтр типов';
        legendBtn.setAttribute('aria-label', 'Открыть легенду карты');
        legendBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (isLegendOpen()) closeLegend();
            else openLegend();
        });
        controls.appendChild(legendBtn);

        var zoomIn = el('button', 'pl-map-control-btn pl-map-zoom-btn pl-map-zoom-btn--in', '<i class="fas fa-plus" aria-hidden="true"></i>');
        zoomIn.type = 'button';
        zoomIn.title = 'Приблизить';
        zoomIn.setAttribute('aria-label', 'Приблизить карту');
        zoomIn.addEventListener('click', function () { changeZoomBy(1); });
        controls.appendChild(zoomIn);

        var zoomOut = el('button', 'pl-map-control-btn pl-map-zoom-btn pl-map-zoom-btn--out', '<i class="fas fa-minus" aria-hidden="true"></i>');
        zoomOut.type = 'button';
        zoomOut.title = 'Отдалить';
        zoomOut.setAttribute('aria-label', 'Отдалить карту');
        zoomOut.addEventListener('click', function () { changeZoomBy(-1); });
        controls.appendChild(zoomOut);
        syncFilterButtons();

        return controls;
    }

    function buildBalloon() {
        var balloon = el('div', 'pl-map-balloon');
        balloon.addEventListener('click', function (e) {
            if (e.target && e.target.classList && e.target.classList.contains('pl-map-balloon__close')) {
                closeBalloon();
            }
        });
        return balloon;
    }

    function clusterBounds(features) {
        var minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
        for (var i = 0; i < features.length; i++) {
            var c = features[i].geometry.coordinates;
            if (c[0] < minLng) minLng = c[0];
            if (c[0] > maxLng) maxLng = c[0];
            if (c[1] < minLat) minLat = c[1];
            if (c[1] > maxLat) maxLat = c[1];
        }
        return [[minLng, minLat], [maxLng, maxLat]];
    }

    function clusterCenter(features) {
        var sum = [0, 0];
        for (var i = 0; i < features.length; i++) {
            var c = features[i].geometry.coordinates;
            sum[0] += c[0];
            sum[1] += c[1];
        }
        return [sum[0] / features.length, sum[1] / features.length];
    }

    function pixelRadiusForZoom(zoom) {
        // Компактнее: кластеры распадаются раньше, точки лежат локальнее.
        if (zoom >= 15) return 55;
        if (zoom >= 14) return 66;
        if (zoom >= 13) return 74;
        if (zoom >= 12) return 86;
        if (zoom >= 11) return 90;
        return 95;
    }

    // Растровый слой фич (markers) обязан лежать ВЫШЕ всех векторных
    // подслоёв схемы (icons и др.) — иначе ymaps3 ругается в консоль.
    // Считаем z-index от реальных значений схемы, а не хардкодом.
    function featuresLayerZIndex() {
        try {
            var layers = state.YMapDefaultSchemeLayer && state.YMapDefaultSchemeLayer.defaultProps && state.YMapDefaultSchemeLayer.defaultProps.layers;
            if (layers) {
                var max = -Infinity;
                Object.keys(layers).forEach(function (k) {
                    var z = layers[k] && layers[k].zIndex;
                    if (isFinite(z) && z > max) max = z;
                });
                if (isFinite(max)) return max + 100;
            }
        } catch (e) {}
        return 5000;
    }

    function markerZIndex(lnglat) {
        var lat = lnglat[1], lng = lnglat[0];
        return Math.round((90 - lat) * 1e4 + (lng + 180) * 10);
    }
    function setMarkerZIndex(marker, lnglat, boost) {
        if (!marker) return;
        try {
            var base = 0;
            try {
                if (marker._zBoost) base = marker._zBoost;
                else if (marker.element && marker.element._zBoost) base = marker.element._zBoost;
            } catch (e2) {}
            var z = markerZIndex(lnglat) + base + (boost ? 100000 : 0);
            if (marker.update) marker.update({ zIndex: z });

            if (marker.element) marker.element.style.zIndex = String(z);
        } catch (e) {}
    }

    function pickElAtPoint(x, y, selector) {
        var els;
        try { els = document.elementsFromPoint(x, y); } catch (e) { els = []; }
        var candidates = [];
        for (var i = 0; i < els.length; i++) {
            if (els[i].matches && els[i].matches(selector)) {
                if (candidates.indexOf(els[i]) === -1) candidates.push(els[i]);
            } else if (els[i].closest) {
                var c = els[i].closest(selector);
                if (c && candidates.indexOf(c) === -1) candidates.push(c);
            }
        }
        if (!candidates.length) {
            try {
                var single = document.elementFromPoint(x, y);
                if (single) {
                    var sc = single.closest ? single.closest(selector) : null;
                    if (sc) candidates = [sc];
                    else if (single.matches && single.matches(selector)) candidates = [single];
                }
            } catch (e) {}
        }
        if (!candidates.length) return null;
        if (candidates.length === 1) return candidates[0];
        var best = candidates[0], bestD = Infinity;
        for (var k = 0; k < candidates.length; k++) {
            var r = candidates[k].getBoundingClientRect();
            var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            var dx = cx - x, dy = cy - y;
            var d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = candidates[k]; }
        }
        return best;
    }

    var PAID_SOLO_ZOOM = 10;
    // Концерты с высоким рейтингом вылезают из кластера чуть раньше
    // обычных (но позже оплаченных).
    var HIGH_RATED_SOLO_ZOOM = 11;
    var HIGH_RATED_MIN = 4.0;

    function clusterByPixelDistance(px) {
        return {
            render: function (ctx) {
                var map = ctx.map;
                var features = ctx.features;
                var soloPaid = [];
                var soloRated = [];
                var soloRatedOn = map.zoom >= HIGH_RATED_SOLO_ZOOM;
                if (map.zoom >= PAID_SOLO_ZOOM || soloRatedOn) {
                    var pool = [];
                    for (var i = 0; i < features.length; i++) {
                        var pr = features[i].properties || {};
                        if (pr.featureType) {
                            pool.push(features[i]);
                            continue;
                        }
                        if (pr.paid && map.zoom >= PAID_SOLO_ZOOM) soloPaid.push(features[i]);
                        else if (soloRatedOn && (Number(pr.rating) || 0) >= HIGH_RATED_MIN) soloRated.push(features[i]);
                        else pool.push(features[i]);
                    }
                    features = pool;
                }
                var projection = map.projection;
                var worldPerPx = 1 / (128 * Math.pow(2, map.zoom));
                var r = (typeof px === 'function' ? px(map.zoom) : px) * worldPerPx;
                var r2 = r * r;
                var cellSize = Math.max(r, 1e-9);

                var pts = [];
                for (var i = 0; i < features.length; i++) {
                    var w = projection.toWorldCoordinates(features[i].geometry.coordinates);
                    pts.push({ feature: features[i], x: w.x, y: w.y, idx: i });
                }

                var parent = pts.map(function (p) { return p.idx; });
                function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
                function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }

                var grid = {};
                for (var k = 0; k < pts.length; k++) {
                    var p = pts[k];
                    var cx = Math.floor(p.x / cellSize);
                    var cy = Math.floor(p.y / cellSize);
                    for (var nx = cx - 1; nx <= cx + 1; nx++) {
                        for (var ny = cy - 1; ny <= cy + 1; ny++) {
                            var list = grid[nx + ':' + ny];
                            if (!list) continue;
                            for (var m = 0; m < list.length; m++) {
                                var o = list[m];
                                var dx = o.x - p.x;
                                var dy = o.y - p.y;
                                if (dx * dx + dy * dy <= r2) union(p.idx, o.idx);
                            }
                        }
                    }
                    (grid[cx + ':' + cy] = grid[cx + ':' + cy] || []).push(p);
                }

                var groups = {};
                for (var g = 0; g < pts.length; g++) {
                    var root = find(pts[g].idx);
                    (groups[root] = groups[root] || []).push(pts[g]);
                }

                var out = [];
                // Оплаченные и топовые по рейтингу вне кластера —
                // отдельными пинами как есть
                for (var sp = 0; sp < soloPaid.length; sp++) {
                    out.push({ lnglat: soloPaid[sp].geometry.coordinates, clusterId: String(soloPaid[sp].id), features: [soloPaid[sp]] });
                }
                for (var sr = 0; sr < soloRated.length; sr++) {
                    out.push({ lnglat: soloRated[sr].geometry.coordinates, clusterId: String(soloRated[sr].id), features: [soloRated[sr]] });
                }
                Object.keys(groups).forEach(function (root) {
                    var group = groups[root];
                    if (group.length === 1) {
                        var single = group[0].feature;
                        out.push({ lnglat: single.geometry.coordinates, clusterId: String(single.id), features: [single] });
                        return;
                    }
                    var sx = 0, sy = 0, ids = [];
                    for (var s = 0; s < group.length; s++) {
                        sx += group[s].x;
                        sy += group[s].y;
                        ids.push(group[s].feature.id);
                    }
                    ids.sort(function (a, b) { return String(a).localeCompare(String(b)); });
                    var feats = group.map(function (pt) { return pt.feature; });
                    out.push({
                        lnglat: projection.fromWorldCoordinates({ x: sx / group.length, y: sy / group.length }),
                        clusterId: 'c' + ids.join('-'),
                        features: feats
                    });
                });
                return out;
            }
        };
    }

    function initMap(ymaps3, YMapMarker, YMapClusterer, clusterByGrid, YMapZoomControl, YMapControls) {
        window.PermLiveMaps.YMapMarker = YMapMarker;
        window.PermLiveMaps.YMap = ymaps3.YMap;

        state.mapEl = document.getElementById('map');
        if (!state.mapEl) return;

        if (state.map) {
            try { state.map.destroy(); } catch (e) {  }
            state.map = null;
        }
        state.flowerEl = null;
        state.flowerOverlayEl = null;
        state.flowerAnchor = null;
        state.flowerScreen = null;
        state.proposeEl = null;
        state.proposeOverlayEl = null;

        var initCenter = averageCoords();
        var map = new ymaps3.YMap(state.mapEl, {
            location: { center: initCenter, zoom: defaultZoomFor(cameraPool(), initCenter) },

            mode: 'raster',
            theme: 'light',
            behaviors: ['drag', 'scrollZoom', 'pinchZoom', 'dblClick']
        });
        state.map = map;
        window.Perm = map;
        try { window.PermLiveMaps._map = map; } catch (e) {}

        state.YMapDefaultSchemeLayer = ymaps3.YMapDefaultSchemeLayer;
        state.YMapClusterer = YMapClusterer;
        state.YMapMarker = YMapMarker;
        // Радиус считаем на градацию зума меньше: кластеры держатся
        // дольше при отдалении, издалека точек заметно меньше.
        state.clusterMethod = clusterByPixelDistance(function (z) {
            return pixelRadiusForZoom(z - 1);
        });
        state.schemeLayer = new ymaps3.YMapDefaultSchemeLayer({
            theme: 'light',
            customization: CUSTOMIZATION
        });
        map.addChild(state.schemeLayer);
        map.addChild(new ymaps3.YMapDefaultFeaturesLayer({ zIndex: featuresLayerZIndex() }));

        state.clusterer = createClusterer();
        map.addChild(state.clusterer);

        /* Зум — свои кнопки +/- в общем вертикальном ряду справа
           (как в мини-приложении); штатный YMapZoomControl не используем,
           чтобы не было дубля. На всякий случай прячем его и через CSS. */

        state.balloonEl = buildBalloon();
        attachSwipeClose(state.balloonEl, closeBalloon, onBalloonSwipe, canBalloonSwipeUp);
        state.mapEl.appendChild(state.balloonEl);
        state.mapEl.appendChild(buildControls());

        syncFilterVisibility();

        if (!window.__plMapDocBound) {
            window.__plMapDocBound = true;
            document.addEventListener('pointerdown', function (e) {
            var top = null;
            try { top = document.elementFromPoint(e.clientX, e.clientY); } catch (err) { top = e.target; }
            if (overlayTarget(top) || overlayTarget(e.target)) {
                pressedEl = null;
                pressedXY = null;
                return;
            }
            var pick = pickElAtPoint(e.clientX, e.clientY, '.pl-map-pin, .pl-map-cluster');
            if (pick) {
                pressedEl = pick;
                pressedXY = [e.clientX, e.clientY];
                e.stopPropagation();
            } else {
                pressedEl = null;
                pressedXY = null;
            }
        }, true);

        document.addEventListener('pointermove', function (e) {
            if (!pressedEl || !pressedXY) return;
            var dx = e.clientX - pressedXY[0];
            var dy = e.clientY - pressedXY[1];
            if (dx * dx + dy * dy > 100) {
                pressedEl = null;
                pressedXY = null;
            }
        }, true);

        document.addEventListener('mousedown', function (e) {
            var top2 = null;
            try { top2 = document.elementFromPoint(e.clientX, e.clientY); } catch (err) { top2 = e.target; }
            if (overlayTarget(top2) || overlayTarget(e.target)) return;
            var pick2 = pickElAtPoint(e.clientX, e.clientY, '.pl-map-pin, .pl-map-cluster');
            if (pick2) {
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
        }

        var mapBound = state.mapEl.__plMapBound;
        state.mapEl.__plMapBound = true;
        if (!mapBound) {

        state.mapEl.addEventListener('pointerdown', function (e) {
            if (e.button !== undefined && e.button !== 0 && e.button !== -1) return;
            if (isMapUI(e)) { clearFlowerTap(); return; }
            flowerTap = [e.clientX, e.clientY, Date.now()];
        }, true);
        state.mapEl.addEventListener('pointermove', function (e) {
            if (!flowerTap) return;
            var dx = e.clientX - flowerTap[0], dy = e.clientY - flowerTap[1];
            if (dx * dx + dy * dy > 144) clearFlowerTap();
        }, true);
        state.mapEl.addEventListener('pointerup', function (e) {

            if (flowerTap && (e.type === 'pointercancel')) clearFlowerTap();
        }, true);
        state.mapEl.addEventListener('pointercancel', clearFlowerTap, true);
        state.mapEl.addEventListener('click', function (e) {
            var target = document.elementFromPoint(e.clientX, e.clientY);

            if (target && target.closest) {
                var closeBtn = target.closest('.pl-map-balloon__close');
                if (closeBtn) {
                    e.preventDefault();
                    e.stopPropagation();

                    closeBalloon();
                    pressedEl = null;
                    pressedXY = null;
                    return;
                }
                /* Клик по интерфейсу поверх карты (календарь, кнопки, балуны):
                   отдаём его владельцевым обработчикам, пины под ним не трогаем. */
                if (overlayTarget(target)) {
                    pressedEl = null;
                    pressedXY = null;
                    return;
                }
            }

            var pressed = pressedEl;
            pressedEl = null;
            pressedXY = null;

            if (pressed && target && target.closest && target.closest('.pl-map-balloon')) {
                pressed = null;
            }

            if (pressed) {
                var pressedPin = pressed.closest('.pl-map-pin');
                if (pressedPin) {
                    e.preventDefault();
                    e.stopPropagation();
                    var pev = findEvent(pressedPin.getAttribute('data-id'));
                    if (pev) toggleBalloon(pev, pressedPin);
                    return;
                }
                var pressedCluster = pressed.closest('.pl-map-cluster');
                if (pressedCluster) {
                    e.preventDefault();
                    e.stopPropagation();
                    handleClusterClick(pressedCluster.__features, pressedCluster.__coords, pressedCluster);
                    return;
                }
            }

            var pinEl = pickElAtPoint(e.clientX, e.clientY, '.pl-map-pin');
            if (pinEl) {
                e.preventDefault();
                e.stopPropagation();
                var event = findEvent(pinEl.getAttribute('data-id'));
                if (event) toggleBalloon(event, pinEl);
                return;
            }
            var clusterEl = pickElAtPoint(e.clientX, e.clientY, '.pl-map-cluster');
            if (clusterEl) {
                e.preventDefault();
                e.stopPropagation();
                handleClusterClick(clusterEl.__features, clusterEl.__coords, clusterEl);
                return;
            }
            if (!target || !target.closest) return;

            if (target.closest && (
                target.closest('.pl-map-balloon, .pl-map-propose-composer, .pl-map-propose-overlay, .pl-map-flower, .pl-map-flower-overlay, .pl-map-controls, .pl-map-date-btn, .pl-map-mode-btn, .pl-map-mode-dropdown, .pl-map-calendar-modal, .pl-map-calendar-overlay, .pl-map-legend-modal, .pl-map-legend-overlay') ||
                target.closest('[class*="controls"], [class*="copyright"], [class*="logo"], a[href*="yandex"]') ||
                (target.closest('#map button, #map a') && !target.closest('.pl-map-pin, .pl-map-cluster'))
            )) return;

            var wasBalloon = !!state.balloonOpenId;
            var wasLegend = isLegendOpen();
            var wasFlower = isFlowerOpen();
            var wasPropose = !!(state.proposeEl && state.proposeEl.classList.contains('pl-map-emotion-composer--open'));
            var wasSiteUI = closeSiteOverlays();
            if (wasFlower) hideFlower();
            if (wasPropose) hideProposeComposer();
            if (wasBalloon) closeBalloon();
            if (wasLegend) closeLegend();
            if (wasBalloon || wasFlower || wasPropose || wasSiteUI || wasLegend) {
                clearFlowerTap();
                return;
            }

            if (!flowerTap) return;
            var tapDx = e.clientX - flowerTap[0], tapDy = e.clientY - flowerTap[1];
            if (tapDx * tapDx + tapDy * tapDy > 144) { clearFlowerTap(); return; }
            clearFlowerTap();

            var ll = screenToLngLat(e.clientX, e.clientY);
            if (ll) {
                e.preventDefault();
                e.stopPropagation();
                showFlower(ll, e.clientX, e.clientY);
            } else {
                balloonCloseListener(e);
            }
        }, true);

        state.mapEl.addEventListener('contextmenu', function (e) {
            if (isMapUI(e)) return;
            e.preventDefault();
            e.stopPropagation();

            var wasBalloon2 = !!state.balloonOpenId;
            var wasFlower2 = isFlowerOpen();
            var wasPropose2 = !!(state.proposeEl && state.proposeEl.classList.contains('pl-map-emotion-composer--open'));
            var wasSiteUI2 = closeSiteOverlays();
            if (wasFlower2) hideFlower();
            if (wasPropose2) hideProposeComposer();
            if (wasBalloon2) closeBalloon();
            if (wasBalloon2 || wasFlower2 || wasPropose2 || wasSiteUI2) return;
            var ll2 = screenToLngLat(e.clientX, e.clientY);
            if (ll2) showFlower(ll2, e.clientX, e.clientY);
        }, true);
        }

        try {
            if (map.camera && map.camera.onUpdate && map.camera.onUpdate.addListener) {
                map.camera.onUpdate.addListener(function () {

                    if (state.balloonOpenId && Date.now() - state.balloonOpenedAt > 600) closeBalloon();
                    if (isLegendOpen()) closeLegend();
                    if (isFlowerOpen()) hideFlower();
                    if (state.proposeEl && state.proposeEl.classList.contains('pl-map-emotion-composer--open')) hideProposeComposer();
                });
            }
        } catch (err) {  }

        // не запрашивать геопозицию автоматом — только по клику на кнопку, запоминаем до чистки куки
        // requestUserLocation(false, true);
        ensurePinTicker();

        window.__PermLiveMapReady = true;
        try {
            state.mapEl.dispatchEvent(new CustomEvent('pl:map-ready', { detail: state.mapEl }));
        } catch (err) {  }

        setTimeout(function () {
            try {
                setMapHeight();
                window.dispatchEvent(new Event('resize'));
            } catch (err) {  }
        }, 350);
    }

    function fail() {
        var mapEl = document.getElementById('map');
        if (mapEl) {
            mapEl.innerHTML = '<div class="map-noscript"><p>Карта не загрузилась. Проверьте соединение и перезагрузите страницу.</p></div>';
        }
    }

    function run() {
        var maps = window.PermLiveMaps;
        if (!maps) {
            fail();
            return;
        }

        var attempts = 0;
        function attempt() {
            attempts++;
            maps.loadCore().then(function (ymaps3) {
                var uiP = maps.importPackage('@yandex/ymaps3-default-ui-theme');
                var clusterP = maps.importPackage('@yandex/ymaps3-clusterer');
                return Promise.all([uiP, clusterP]).then(function (res) {
                    return [ymaps3, res[0], res[1]];
                });
            }).then(function (parts) {
                var ymaps3 = parts[0];
                var uiTheme = parts[1];
                var clusterer = parts[2];
                initMap(
                    ymaps3,
                    ymaps3.YMapMarker,
                    clusterer.YMapClusterer,
                    clusterer.clusterByGrid,
                    uiTheme.YMapZoomControl,
                    ymaps3.YMapControls || uiTheme.YMapControls
                );
            }).catch(function () {
                if (attempts < 3) {
                    setTimeout(attempt, 600 * attempts);
                } else {
                    fail();
                }
            });
        }
        attempt();
    }

    window.__plEventsMapBoundCleanup = function () {
        try { hideFlower(); } catch (e) {}
        try { hideProposeComposer(); } catch (e) {}
        document.body.style.removeProperty('height');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('--header-height');
        document.documentElement.style.removeProperty('height');
        var m = document.getElementById('map');
        if (m) {
            m.style.removeProperty('height');
            m.style.removeProperty('top');
            m.style.removeProperty('--pl-map-bottom');
        }
        document.body.classList.remove('map-fullscreen', 'pl-map-fs');
    };

    document.addEventListener('permlive:nav-start', function () {  });

    function eventsMapInit() {
        document.body.classList.add('map-fullscreen');

        setMapHeight();
        setTimeout(setMapHeight, 50);

        if (!window.__plEventsMapBound) {
            window.__plEventsMapBound = true;
            var resizeTimer = null;
            window.addEventListener('resize', function () {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(setMapHeight, 150);
            });
            window.addEventListener('orientationchange', function () {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(setMapHeight, 200);
            });

            if (window.visualViewport) {
                var vvListener = function () {
                    clearTimeout(resizeTimer);
                    resizeTimer = setTimeout(setMapHeight, 150);
                };
                window.visualViewport.addEventListener('resize', vvListener);
                window.visualViewport.addEventListener('scroll', vvListener);
            }
        }
        run();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', eventsMapInit);
    } else {
        eventsMapInit();
    }

    if (window.PermlivePjax) {
        window.PermlivePjax.onPageLoad(function () {
            setTimeout(eventsMapInit, 100);
        });
    }

    /* VKMINI: миник перечитывает эмоции после резолва пользователя (is_mine) */
    window.PermLiveMaps.setEvents = function (events, opts) {
        state.events = Array.isArray(events) ? events : [];
        renderEvents(!opts || opts.recenter !== false);

        syncFilterVisibility();
    };

    window.PermLiveMaps.setModeFilter = setModeFilter;
    window.PermLiveMaps.getModeFilter = function () { return state.modeFilter; };
    window.PermLiveMaps.getTypeAvailability = getTypeAvailability;
    window.PermLiveMaps.getModeAvailability = getModeAvailability;
    window.PermLiveMaps.syncFilterVisibility = syncFilterVisibility;
    window.PermLiveMaps.closePopups = closeMapPopups;

    window.PermLiveMaps.balloonImgError = function (img) {
        if (!img) return;
        var paid = img.getAttribute('data-paid') === '1';
        var letter = img.getAttribute('data-letter') || '♪';
        var wrap = img.closest ? img.closest('.pl-map-balloon__avatarwrap') : null;
        if (wrap) {
            if (paid) {
                var avatar = document.createElement('div');
                avatar.className = 'pl-map-balloon__avatar';
                avatar.textContent = letter;
                img.parentNode.replaceChild(avatar, img);
            } else {
                img.remove();
                if (!wrap.querySelector('.pl-map-balloon__avatar') && !wrap.querySelector('.pl-map-balloon__img')) {
                    wrap.style.display = 'none';
                }
            }
            return;
        }
        var link = img.closest ? img.closest('.pl-map-balloon__imglink') : null;
        if (!link || !link.parentNode) return;
        paid = link.getAttribute('data-paid') === '1';
        if (paid) {
            var av2 = document.createElement('div');
            av2.className = 'pl-map-balloon__avatar';
            av2.title = link.getAttribute('aria-label') || '';
            av2.textContent = link.getAttribute('data-letter') || '♪';
            link.parentNode.replaceChild(av2, link);
        } else {
            link.remove();
        }
    };
})();
