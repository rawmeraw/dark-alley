# Тёмная Аллея — VK Mini App

Мини-приложение ВКонтакте для рок-клуба «Тёмная Аллея» (Пермь, ул. Данщина, 4).
Витрина одного зала: афиша, карта, контакты и панель организатора.

> **Данные**: всё работает на API permlive.ru — `https://permlive.ru/api/v1/venue/dark_alley/`.
> Концерты — обычные записи `Concert` с `place=«Рок-клуб "Темная Аллея"»`,
> поэтому они же видны на основном сайте. Приложение — отдельный репозиторий
> (`/dark-alley/`), деплоится на GitHub Pages.

## Что внутри

- **Афиша** — слайдер «Ближайшие концерты» и слайдер «Прошедшие концерты»;
  карточка события открывается шторкой (описание, цена, «Купить билет»).
- **Карта** — Яндекс.Карты v3 (ключ в `index.html`, `PermLiveMapSettings.apiKey`),
  пин площадки + карточка с адресом, кнопками «Маршрут» и «Позвонить»,
  список ближайших событий.
- **О клубе** — аватар из VK, адрес, телефон, ссылка на сообщество, описание,
  счётчики афиши.
- **Управление** — вход по логину/паролю (API-токен permlive). Доступ есть
  у пользователя, которому в админке Django в профиле назначено
  «Площадка мини-аппа» = это заведение (`UserProfile.managed_place`),
  либо у staff/superuser. Панель: список всех концертов площадки
  (включая черновики), создание/редактирование/удаление, редактирование
  карточки площадки (описание, адрес, телефон, ссылки, координаты).

## API

| Метод | Путь | Доступ |
|---|---|---|
| GET | `/api/v1/venue/dark_alley/` | публично |
| GET | `/api/v1/venue/dark_alley/events/?scope=upcoming\|past` | публично |
| GET/POST | `/api/v1/venue/dark_alley/manage/events/` | менеджер |
| PATCH/DELETE | `/api/v1/venue/dark_alley/manage/events/<id>/` | менеджер |
| GET/PATCH | `/api/v1/venue/dark_alley/manage/place/` | менеджер |

Правки менеджера ограничены своей площадкой: чужие концерты отдают 404,
без привязки — 403. Удаление концерта с блокирующими связями откатывается
в снятие с публикации.

## Структура

```
index.html          # SPA, 4 вкладки
404.html            # fallback для GH Pages
assets/css/style.css    # тема сайта (копия)
assets/css/maps.css     # стили карт (копия)
assets/css/venue.css    # стили приложения площадки
assets/js/app.js        # вся логика
assets/js/maps/map-core.js   # загрузчик Yandex Maps v3
assets/js/maps/venue-map.js  # карта площадки
assets/img/alley-avatar.jpg  # аватарка клуба из VK
```

## Деплой

Эта папка — источник правды; репозиторий `dark-alley` на GitHub получает
её содержимое В КОРЕНЬ (index.html → `https://<user>.github.io/dark-alley/`).

```bash
rsync -a --delete dark-alley/vkminiapp_dark_alley/ <клон репо dark-alley>/
cd <клон репо dark-alley> && git add -A && git commit && git push
```

1. GitHub Pages: Settings → Pages → Deploy from branch `main`, `/ (root)`.
2. В VK (dev.vk.com) создать Mini App, «Адрес» = URL Pages.
3. Менеджеру площадки: в Django-админке → Профили пользователей →
   «Площадка мини-аппа» → «Рок-клуб "Темная Аллея"».

## Локальная отладка

```bash
python3 -m http.server 8899
# открыть http://localhost:8899/?api=http://127.0.0.1:8765/api/v1
# (?api= переопределяет бэкенд; CORS для localhost:8899 разрешён в dev)
```
