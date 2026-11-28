# 04. Архитектура фронтенда (`web/`)

Фронтенд DCMS Social — это **одностраничное приложение (SPA)** на чистом **Vanilla JavaScript (ES Modules)** без сборщиков (Webpack/Vite/Babel) и без сторонних фреймворков. Весь каталог `web/` вшивается в Go-бинарник через `//go:embed all:web`.

---

## 1. Точка входа и PWA

- **[`web/index.html`](../web/index.html)**: минимальный каркас (`<div id="app"></div>`), подключает:
  - `/js/theme.js` (синхронно в `<head>`, чтобы применить сохранённую тему до первой отрисовки — без белого мигания FOUC),
  - `/css/app.css` и `/css/mail.css`,
  - `<script type="module" src="/js/app.js"></script>`.
- **[`web/manifest.json`](../web/manifest.json)** и **[`web/sw.js`](../web/sw.js)**: поддержка установки как PWA и базового Service Worker.

---

## 2. Ядро фронтенда (`web/js/core.js`)

Файл [`web/js/core.js`](../web/js/core.js) экспортирует весь инструментарий, который импортируют модули страниц:

```js
import { h, api, ui, router, state, icon, fmt, events, bus, can, pagedList } from '../core.js';
```

### Основные модули `core.js`:
| Экспорт | Назначение |
| :--- | :--- |
| `h(tag, props?, ...children)` | Быстрый конструктор DOM-элементов в стиле Hyperscript: `h('div.card.pad', { onclick }, 'Текст')`. Поддерживает классы/ID прямо в селекторе, вложенные массивы, `null`/`false` (игнорируются), объект `style` и события `on*`. |
| `api` | Обёртка над `fetch`: `api.get(url, params, opts)`, `api.post(url, body, opts)`, `api.put(...)`, `api.del(...)`, `api.upload(url, formData)`. Автоматически парсит JSON, бросает ошибку с `message` от сервера и показывает `ui.toast(..., 'error')` (если не передан `{ silent: true }`). |
| `router` | Клиентский роутер на History API (`pushState`). Методы: `router.add(pattern, handler, opts)`, `router.go(url, replace?)`, `router.render()`, `router.start()`. Поддерживает параметры `:id`, `:uid`, wildcard `/:rest*`, опцию `{ auth: true }`. **Важно**: обработчик маршрута получает `ctx` (`ctx.params`, `ctx.query`, `ctx.page`, `ctx.title(str)`, `ctx.onLeave(fn)`) и **должен вернуть DOM-узел или массив узлов** (`return root;` или `return [head, card];`). |
| `state` | Реактивное глобальное состояние: `state.user` (объект из `/api/me`), `state.config` (публичный конфиг), `state.counters` (счётчики уведомлений/почты/друзей), `state.menu` (пункты меню). |
| `bus` | Внутренняя шина событий (`bus.on(ev, fn)`, `bus.emit(ev, data)`). Используется для `user`, `counters` и проброса всех SSE-событий (`sse:<eventName>`). |
| `events` | **Единый SSE-клиент** (`/api/events`). `events.join(topic, fn)` подписывается на тему (`'pixel'`, `'radio'`, `'arena:5'`, `'chat:1'`) и возвращает функцию отписки (вызывать в `ctx.onLeave(...)`). <br>**Критично**: любое новое имя SSE-события обязательно добавляется в массив `EventSource` в `web/js/core.js` (~строка 889), иначе браузер его не доставит! |
| `ui` | Библиотека UI-компонентов: `ui.pageHead`, `ui.breadcrumbs`, `ui.card`, `ui.section`, `ui.btn`, `ui.badge`, `ui.avatar`, `ui.userLink`, `ui.time`, `ui.empty`, `ui.loading`, `ui.errorBox`, `ui.notFound`, `ui.forbidden`, `ui.needAuth`, `ui.modal`, `ui.confirm`, `ui.toast(msg, kind)`, `ui.ok(msg)`, `ui.captcha()`, `ui.bbEditor(...)`. |
| `fmt` | Форматирование: `fmt.num(n)`, `fmt.size(bytes)`, `fmt.date(ts)`, `fmt.datetime(ts)`, `fmt.ago(ts)` («5 мин. назад», «вчера в 14:03»). *(Обратите внимание: метода `fmt.time` нет — для относительного времени используйте `fmt.ago(ts)` или `ui.time(ts)`!)* |
| `icon(name, size)` | Встроенный набор SVG-иконок (Lucide-стиль, без внешних шрифтов). |
| `can(access)` | Проверка RBAC-права текущего пользователя (`state.user.accesses`). |
| `pagedList(ctx, load, render, opts)` | Универсальный компонент постраничного списка с пагинацией. |

---

## 3. Оболочка приложения (`web/js/app.js`) и звонки (`web/js/calls.js`)

### [`web/js/app.js`](../web/js/app.js)
1. **Каркас UI (`build()`)**:
   - Верхняя панель (`.topbar`): логотип, кнопка бургер-меню на мобильных, поиск, кнопка «Создать», переключатель темы (с волновой анимацией View Transitions API), счётчики обсуждений/почты/уведомлений, дропдаун профиля.
   - Левый сайдбар (`.side`, `drawSide()`): 5 логических групп — «Главное», «Разделы и медиа», «Игры и бонусы», «Администрирование» (для модераторов/админов), сворачиваемый блок «Ещё разделы».
   - Основная область `<main id="view">`, куда роутер монтирует текущую страницу.
   - Мобильный нижний таббар (`.tabbar`, `drawTabbar()`) на экранах `<= 700px`.
2. **Поддержка нативных клиентов**:
   - Определяет `window.dcmsNative` (Android WebView / Electron), добавляет классы `body.native-client`, `body.native-android` / `body.native-desktop`.
   - Проверяет автообновления через `GET /api/apps/check` и показывает баннер обновления.
3. **Загрузка модулей страниц**:
   - Параллельно импортирует все файлы из [`web/js/pages/manifest.js`](../web/js/pages/manifest.js) с cache-busting `?v=${Date.now()}`.
   - После загрузки всех страниц добавляет fallback-маршрут 404 (`router.add('/:rest*', ...)`).

### [`web/js/calls.js`](../web/js/calls.js)
- Глобальный модуль WebRTC-звонков, слушающий `bus.on('sse:call_signal', ...)`.
- Управляет входящим/исходящим модалкой звонка, `RTCPeerConnection`, переключением микрофона/камеры, рингтоном и завершением вызова.

---

## 4. Все 24 модуля страниц (`web/js/pages/`)

Список подключённых страниц задаётся в [`web/js/pages/manifest.js`](../web/js/pages/manifest.js):

| Файл | Основные маршруты | Назначение |
| :--- | :--- | :--- |
| `account.js` | `/login`, `/reg`, `/pass`, `/accounts`, `/user/settings*`, `/user/log`, `/ban` | Вход, регистрация с капчей, мультиаккаунт и переключение (`/accounts`), настройки профиля, 2FA (TOTP + Android App), сессии. |
| `profile.js` | `/id:id`, `/user/stena/:id`, `/user/status/:id`, `/user/frends*`, `/user/myguest`, `/user/users*` | Страница профиля (с карточкой питомца и VIP-оформлением), стена, статусы, друзья, гости, анкета. |
| `feeds.js` | `/mail`, `/mail/:id`, `/user/notification`, `/user/tape`, `/user/discussions` | 1-на-1 мессенджер со стикерами, реакциями, вложениями и звонками; уведомления, события, обсуждения. |
| `chats.js` | `/chats`, `/chats/:id` | Многопользовательские групповые чаты (мессенджер). |
| `socialplus.js` | `/feed` | Умная лента контента со всего сайта. |
| `gamify.js` | `/quests`, `/games`, `/shop` | Ежедневные квесты, мини-игры и дуэли, магазин рамок аватаров. |
| `pet.js` | `/pet`, `/pet/:uid` | Интерактивный Тамагочи (SVG-питомцы, VIP-виды, уход, мини-игра, магазин одежды). |
| `arena.js` | `/arena`, `/arena/:id` | Мультиплеерная Онлайн-Арена (Canvas 60fps с интерполяцией, Арена Захвата и Бомбер-Арена, тач-джойстик). |
| `pixel.js` | `/pixel` | Пиксель-Баттл `128×128` (зум/пан, pinch-to-zoom, 24 цвета, пипетка, автор пикселя, экспорт PNG, рейтинг). |
| `radio.js` | `/radio` | Онлайн-Радио (HTML5-плеер, ссылка и `.m3u` для VLC/AIMP, очередь заказов за баллы, пропуск, чат эфира). |
| `easter.js` | `/418` + глобальные слушатели | 7 скрытых пасхалок (клики по логотипу, поиск `42`, Код Конами / Матрица, диско-режим, консоль DevTools, чайник `/418`, ретро-терминал `iddqd`). |
| `music.js` | `/music` | Аудиотека, загрузка треков, плейлисты и глобальный непрерывный SPA мини-плеер (`window.dcmsPlayer`). |
| `extras.js` | `/user/money*`, `/vip`, `/user/gift*`, `/user/bookmark`, `/love` | DCMS Банк с виртуальной картой DCMS PAY, магазин услуг, история операций, VIP-подписка, подарки, закладки, знакомства. |
| `forum.js` | `/forum*`, `/admin/forum` | Полный интерфейс форума: разделы, темы, посты, опросы, файлы, поиск, модерация. |
| `chatnews.js` | `/`, `/chat*`, `/guest`, `/news*`, `/adm-chat` | Главная страница, публичные чат-комнаты, гостевая книга, новости, админ-чат. |
| `foto.js` | `/foto*`, `/avatar`, `/admin/foto` | Фотоальбомы, просмотр фото, оценки «5+», загрузка аватара. |
| `files.js` | `/obmen*`, `/files*` | Файлообменник и личные папки файлов. |
| `content.js` | `/notes*`, `/rules`, `/smiles` | Дневники/блоги, правила сайта, каталог смайлов. |
| `shorts.js` | `/shorts*`, `/admin/shorts` | Лента вертикальных клипов (TikTok/Reels-стиль), загрузка и прогресс обработки. |
| `clip_studio.js` | *(встраивается из `shorts.js`/`stories.js`)* | Студия съёмки и монтажа 60-сек. видео-историй (стикеры с pinch-to-zoom, текст, нативный захват камеры Android). |
| `groups.js` | `/groups*`, `/admin/communities` | Сообщества: каталог, стена, форум, чат, файлы, опросы, статистика, Inbox, настройка ботов и вебхуков. |
| `developers.js` | `/developers*`, `/oauth/authorize` | Портал разработчиков: OAuth 2.0 приложения, токены, документация API v1. |
| `apps.js` | `/apps` | Страница скачивания Android APK и Desktop-клиентов (Linux/Windows). |
| `create.js` | `/create` | Единый центр создания публикаций (статус, фото, клип, история, дневник, тема, трек). |
| `support.js` | `/support`, `/support/:id`, `/admin/support`, `/admin/support/:id` | Тикеты техподдержки, переписка, передача между отделами (L1 → L2 → L3) и внутренние заметки. |
| `admin.js` | `/admin`, `/admin/users`, `/admin/broadcast`, `/admin/plugins`, `/admin/groups`, `/admin/backup` и др. | Адаптивная панель администратора с категориями и живым поиском, рассылка уведомлений, менеджер JS-плагинов, управление пользователями и имперсонация. |
| `admin_tools.js` | `/admin/promos`, `/admin/maintenance`, `/admin/collisions`, `/admin/security`, `/admin/storage`, `/admin/monitor` | Промокоды, режим техработ и глобальный баннер, детектор клонов, антиспам и сессии, диск и очистка, живой монитор сервера. |
