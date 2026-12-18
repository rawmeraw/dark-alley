/* Карта площадки для мини-приложения «Тёмная Аллея».
   Яндекс.Карты v3 через общий загрузчик map-core.js (PermLiveMaps).
   Меток несколько нет — все концерты в одном клубе, поэтому один пин
   заведения; список ближайших событий рисуется под картой в app.js. */
(function () {
    'use strict';

    var map = null;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    function pinEl(venue) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pl-map-pin venue-pin';
        btn.style.setProperty('--pin-c', '#e14425');
        btn.style.setProperty('--pin-scale', '1');
        btn.setAttribute('aria-label', venue.name || 'Площадка');
        btn.innerHTML = '<span class="pl-map-pin__title">' + esc(venue.name || 'Тёмная Аллея') + '</span>';
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var card = document.getElementById('venue-map-card');
            if (card) card.style.display = card.style.display === 'none' ? '' : 'none';
        });
        return btn;
    }

    function routeUrl(lat, lng) {
        return 'https://yandex.ru/maps/?rtext=~' + lat + ',' + lng + '&rtt=auto';
    }

    // Растровый слой фич (markers) обязан лежать ВЫШЕ всех векторных
    // подслоёв схемы (icons и др.) — иначе ymaps3 прячет маркеры.
    // Портировано из static/js/maps/venue-map.js сайта.
    function featuresLayerZIndex(ymaps3) {
        try {
            var layers = ymaps3.YMapDefaultSchemeLayer && ymaps3.YMapDefaultSchemeLayer.defaultProps && ymaps3.YMapDefaultSchemeLayer.defaultProps.layers;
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

    /* venue: {name, lat, lng, address, phone}; nextEvents не нужны карте. */
    window.VenueMap = {
        init: function (venue) {
            var el = document.getElementById('venue-map');
            if (!el || !venue || venue.lat == null || venue.lng == null) return;
            var maps = window.PermLiveMaps;
            if (!maps) return;

            maps.loadCore().then(function (ymaps3) {
                if (map) { try { map.destroy(); } catch (e) {} map = null; }
                var YMapMarker = ymaps3.YMapMarker;

                map = new ymaps3.YMap(el, {
                    location: { center: [venue.lng, venue.lat], zoom: 16 },
                    mode: 'raster',
                    theme: 'light',
                    behaviors: ['drag', 'scrollZoom', 'pinchZoom', 'dblClick']
                });
                map.addChild(new ymaps3.YMapDefaultSchemeLayer({
                    theme: 'light',
                    customization: maps.customization || []
                }));
                map.addChild(new ymaps3.YMapDefaultFeaturesLayer({ zIndex: featuresLayerZIndex(ymaps3) }));

                var marker = new YMapMarker(
                    { coordinates: [venue.lng, venue.lat], zIndex: 10 },
                    pinEl(venue)
                );
                map.addChild(marker);

                // Карточка под картой: адрес + кнопки «Маршрут»/«Позвонить».
                var card = document.getElementById('venue-map-card');
                if (card) {
                    var html = '<p class="venue-map-card__title">' + esc(venue.name) + '</p>';
                    if (venue.address) {
                        html += '<p class="venue-map-card__addr"><i class="fas fa-location-dot"></i> ' + esc(venue.address) + '</p>';
                    }
                    html += '<div class="venue-about__actions">'
                        + '<a class="pl-btn pl-btn--light" target="_blank" rel="noopener" href="'
                        + esc(routeUrl(venue.lat, venue.lng)) + '"><i class="fas fa-diamond-turn-right"></i> Маршрут</a>';
                    if (venue.phone) {
                        html += '<a class="pl-btn pl-btn--light" href="tel:' + esc(venue.phone.replace(/[^\d+]/g, '')) + '"><i class="fas fa-phone"></i> ' + esc(venue.phone) + '</a>';
                    }
                    html += '</div>';
                    card.innerHTML = html;
                    card.style.display = '';
                }
            }).catch(function () {
                // Карты недоступны (нет сети/блокировщик) — карточка с адресом остаётся.
            });
        }
    };
})();
