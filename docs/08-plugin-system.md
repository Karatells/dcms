# 08. Система внешних JS-плагинов (без перекомпиляции)

В DCMS Social встроена **система внешних плагинов** (`internal/mods/plugins`) на базе чистого Go-интерпретатора JavaScript (**Goja**) и браузерных **ES-модулей**.

Она позволяет устанавливать, обновлять, настраивать, включать и выключать сторонние модули **без перекомпиляции движка и без перезапуска сервера** — прямо из админ-панели `/admin/plugins` (загрузкой `.zip`-архива или копированием папки в `$DATA_DIR/plugins/<id>/`).

---

## 1. Структура плагина

Плагин — это папка (или `.zip`-архив) со строгим идентификатором `id` (`^[a-z0-9][a-z0-9_-]{1,39}$`):

```text
my-plugin/
├── plugin.json    # (ОБЯЗАТЕЛЬНО) Манифест: метаданные, права, меню, страницы админки, настройки
├── backend.js     # (Опционально) Серверная логика — выполняется в Go-песочнице Goja
├── frontend.js    # (Опционально) Клиентские страницы SPA и админ-страницы (ES-модуль)
├── style.css      # (Опционально) Стили плагина (на токенах web/css/app.css)
└── assets/        # (Опционально) Любые статические файлы (картинки, иконки и т.п.)
```

> **Безопасность статики**: сервер раздаёт файлы плагина по адресу `/plugins/<id>/<file>`, но **строго запрещает** скачивание `backend.js`, `plugin.json` и скрытых файлов (начинающихся с `.`).

---

## 2. Манифест `plugin.json`

Полный формат файла `plugin.json`:

```json
{
  "id": "hello-board",
  "name": "Доска объявлений",
  "version": "1.0.0",
  "author": "Ваше имя",
  "description": "Краткое описание возможностей плагина",
  "permissions": ["store", "users", "sse", "notify", "cron"],
  "sse_events": ["plg_board_new"],
  "menu": [
    {
      "title": "Доска объявлений",
      "href": "/p/hello-board",
      "icon": "flag",
      "section": "media"
    }
  ],
  "admin_pages": [
    {
      "title": "Доска объявлений",
      "href": "/admin/p/hello-board",
      "icon": "flag",
      "desc": "Модерация объявлений и статистика"
    }
  ],
  "settings": [
    { "key": "board_title", "label": "Заголовок раздела", "type": "text", "default": "Доска объявлений" },
    { "key": "reward_balls", "label": "Награда (баллы)", "type": "number", "default": 5, "help": "0 — отключить награду" },
    { "key": "allow_posting", "label": "Разрешить публикацию", "type": "bool", "default": true },
    { "key": "theme_mode", "label": "Режим", "type": "select", "options": ["compact", "full"], "default": "full" },
    { "key": "welcome_text", "label": "Приветствие", "type": "textarea", "default": "" }
  ]
}
```

### Описание полей `plugin.json`

| Поле | Тип | Описание |
| :--- | :--- | :--- |
| `id` | `string` | Уникальный slug плагина (совпадает с именем папки). Только `a-z`, `0-9`, `-`, `_` (2–40 символов). |
| `name` / `version` / `author` / `description` | `string` | Отображаются в `/admin/plugins`. |
| `permissions` | `string[]` | Запрашиваемые разрешения для `backend.js`:<br>• `store` — доступ к `dcms.store` (хранилище в MariaDB);<br>• `users` — доступ к `dcms.users.addBalls` / `addMoney`;<br>• `sse` — отправка реалтайм-событий `dcms.sse.*`;<br>• `notify` — отправка уведомлений `dcms.notify`;<br>• `cron` — запуск фоновых задач `dcms.cron`. |
| `sse_events` | `string[]` | Имена SSE-событий плагина (автоматически регистрируются в `EventSource` браузера). Рекомендуется префикс `plg_<id>_*`. |
| `menu` | `object[]` | Пункты бокового меню сайта: `title`, `href`, `icon` (имя иконки из `core.js`), `section` (`"media"`, `"games"` или `"more"`). |
| `admin_pages` | `object[]` | Собственные страницы плагина в панели администратора `/admin` (появляются в группе **«Плагины»** и на карточке плагина в `/admin/plugins`). |
| `settings` | `object[]` | Декларативные настройки, по которым админка автоматически строит форму редактирования в `/admin/plugins`. Поддерживаемые типы `type`: `text`, `number`, `bool`, `textarea`, `select` (с `options`). |

---

## 3. Серверная часть (`backend.js`) и API `dcms`

`backend.js` выполняется в изолированной песочнице **Goja** (ES5/ES6+ JavaScript) с защитой от зависаний (таймаут **3 секунды** на инициализацию и на каждый HTTP/cron вызов).

Все маршруты, зарегистрированные через `dcms.route(...)`, автоматически монтируются под префиксом **`/api/p/<id>/...`**.

### Справочник глобального объекта `dcms`

#### 3.1. Маршруты (`dcms.route`)
```js
// Станет доступен по адресу GET /api/p/<id>/items/42?q=test
dcms.route("GET", "/items/:id", function(ctx) {
  // ctx.method  — "GET" | "POST" | "PUT" | "DELETE"
  // ctx.path    — "/items/42"
  // ctx.params  — { id: "42" }
  // ctx.query   — { q: "test" }
  // ctx.body    — распарсенный JSON тела запроса
  // ctx.user    — { id, nick, level, balls, money, is_vip, isAdmin } или null
  // ctx.isAdmin — true для администраторов (level >= 3 или adm_set_sys)

  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  return { ok: true, id: ctx.params.id };
});
```
- Возврат любого объекта/массива → HTTP `200 OK` JSON.
- Возврат `dcms.error(code, message)` → HTTP `code` с `{ "error": message }`.

#### 3.2. Настройки из админки (`dcms.config`)
```js
var title = dcms.config.get("board_title"); // читает сохранённое значение или default из plugin.json
var all   = dcms.config.all();              // весь объект настроек
dcms.config.set("board_title", "Новое имя"); // сохраняет в БД (таблица plugins)
```

#### 3.3. Изолированное хранилище в MariaDB (`dcms.store`, право `store`)
Данные хранятся в таблице `plugin_data` и полностью изолированы по `id` плагина:
```js
dcms.store.set("posts", "key_1", { uid: 1, text: "Привет!" }); // сохранить JSON
var val  = dcms.store.get("posts", "key_1");                   // прочитать JSON или null
var rows = dcms.store.list("posts");                           // [{ key, value, updated }, ...] (сначала новые)
dcms.store.del("posts", "key_1");                              // удалить запись
```

#### 3.4. Пользователи и экономика (`dcms.users`, право `users`)
```js
var ref = dcms.users.ref(uid);     // публичная карточка UserRef (доступна всегда)
dcms.users.addBalls(uid, 10);      // начислить (+10) или списать (-10) баллы
dcms.users.addMoney(uid, -5);      // списать монеты (вернёт false, если не хватает)
```

#### 3.5. Реалтайм, уведомления, кроны и логи
```js
dcms.sse.publish("all", "plg_board_new", { text: "Новое!" }); // право "sse"
dcms.sse.toUser(uid, "plg_my_event", { ok: true });           // право "sse"
dcms.notify(fromUID, toUID, "plugin_event", objID);           // право "notify"
dcms.cron(60, function() { dcms.log("Тик раз в 60 сек"); });  // право "cron" (мин. 10 сек; сам остановится при выключении!)
dcms.log("Сообщение для окна логов в /admin/plugins");         // также работает console.log(...)
var ts = dcms.now();                                          // текущее Unix-время в секундах
```

---

## 4. Клиентская часть (`frontend.js`) и страницы в админке

`frontend.js` — это обычный браузерный ES-модуль, который автоматически импортируется при старте приложения (`web/js/app.js`). Он может импортировать весь инструментарий движка из **`/js/core.js`**:

```js
import { h, api, ui, router, state, icon, fmt, events, bus } from '/js/core.js';

// Пользовательская страница плагина
router.add('/p/my-plugin', async ctx => {
  ctx.title('Мой плагин');
  const data = await api.get('/api/p/my-plugin/items');
  return [
    ui.pageHead('Мой плагин'),
    h('div.card.pad', 'Записей: ' + data.items.length),
  ];
});

// Собственная страница плагина в админке (путь должен совпадать с admin_pages[].href в plugin.json)
router.add('/admin/p/my-plugin', async ctx => {
  ctx.title('Админка: Мой плагин');
  return [
    ui.breadcrumbs([
      { href: '/admin', title: 'Панель управления' },
      { href: '/admin/plugins', title: 'Плагины' },
      { title: 'Мой плагин' },
    ]),
    ui.pageHead('Управление плагином'),
    h('div.card.pad', 'Здесь можно делать модерацию, графики, экспорт и т.д.'),
  ];
}, { auth: true, access: 'adm_panel_show' });
```

> **Оформление**: придерживайтесь дизайн-системы из [05. Дизайн-система](./05-design-system.md) (`.page-head`, `.card.pad`, `.card-title`, `.input`, `.btn`, переменные `--bg-card`, `--text`, `--accent`).

---

## 5. Быстрый старт: встроенный демо-плагин `hello-board`

В панели управления **`/admin/plugins`** есть кнопка **«Установить демо-плагин»**: она в один клик разворачивает в `$DATA_DIR/plugins/hello-board/` готовый рабочий плагин «Доска объявлений» со всеми возможностями:
- собственным API (`/api/p/hello-board/posts`),
- хранением в MariaDB (`dcms.store`),
- наградой в баллах (`dcms.users.addBalls`),
- реалтаймом (`dcms.sse.publish`),
- 4 настраиваемыми параметрами в `/admin/plugins`,
- пользовательской страницей `/p/hello-board` и админ-страницей `/admin/p/hello-board`.

Его исходники можно использовать как готовый шаблон для создания собственных плагинов!
