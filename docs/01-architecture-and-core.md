# 01. Архитектура, ядро (`internal/core`) и слой хранения (`internal/store`)

Этот документ описывает жизненный цикл приложения, внутреннее устройство ядра `internal/core` и работу хранилища `internal/store`.

---

## 1. Точка входа (`main.go`)

Файл [main.go](../main.go) максимально лаконичен и выполняет 6 шагов:

1. **Парсинг флагов и переменных окружения**:
   | Флаг | Переменная окружения | По умолчанию | Назначение |
   | :--- | :--- | :--- | :--- |
   | `-addr` | `DCMS_ADDR` | `:8080` | Адрес прослушивания HTTP |
   | `-data` | `DCMS_DATA` | `data` | Каталог файлов (загрузки, музыка, холст, релизы клиентов) |
   | `-dsn` | `DCMS_DSN` (или `DCMS_DB_*`) | `dcms:dcms@tcp(127.0.0.1:3306)/dcms?charset=utf8mb4` | Строка подключения MySQL/MariaDB |
   | `-web` | `DCMS_WEB` | *(вшитый `embed.FS`)* | Внешний каталог `web/` для разработки без пересборки |
   | — | `DCMS_TRUST_PROXY` | `0` | При `1` включает `trust_proxy=1` (чтение IP из `X-Forwarded-For` за nginx) |
   | — | `DCMS_DEV` | `0` | При `1` включает dev-утилиты ядра |

2. **Подготовка `web fs.FS`**: либо `os.DirFS(*webDir)`, либо встроенная ФС `fs.Sub(webFS, "web")`.
3. **Создание ядра `core.New(*data, *dsn, web)`**:
   - Открывает пул подключений `store.Open(dsn)`.
   - Создаёт 31 центральную таблицу (`newTables(db)`).
   - Инициализирует `Config`, `Hub` (SSE) и `Text` (BB-парсер).
4. **Регистрация всех 25 модулей** в фиксированном порядке:
   ```go
   account, profile, feeds, chats, extras, forum, chatnews, foto, files,
   content, shorts, stories, groups, socialplus, gamify, music, oauth,
   apps, calls, pet, arena, pixel, radio, easter, search, admin
   ```
   > **Важно**: каждый модуль регистрирует свои таблицы `store.NewTable(...)` внутри `Register(a)` **до** вызова `a.Start()`.
5. **Запуск `a.Start()`**:
   - `a.DB.Load()` — проверяет подключение к MySQL/MariaDB и прогоняет автомиграции (`CREATE TABLE IF NOT EXISTS`, добавление недостающих колонок и индексов).
   - `a.Cfg.load()` — загружает настройки из таблицы `kv` поверх `core.Defaults`.
   - `a.seed()` — заполняет начальные данные (группы прав, права доступа `all_accesses`, пункты меню, настройки, смайлы и т.д. при первом запуске).
   - `a.registerCoreRoutes()` — вешает базовые API (`/api/me`, `/api/config`, `/api/menu`, `/api/counters`, `/api/events`) и отдачу SPA (`index.html`).
   - `a.startCrons()` — запускает все периодические задачи в фоновых горутинах.
6. **Graceful Shutdown**: ловит `SIGINT`/`SIGTERM`, вызывает `a.Shutdown(...)` и запускает `a.Run(*addr)`.

---

## 2. Ядро приложения (`internal/core/`)

### 2.1. `App` и `Ctx` ([`app.go`](../internal/core/app.go))

`core.App` — центральный контейнер зависимостей, передаваемый в `Register(a *core.App)` каждого модуля:
- `a.DB` (`*store.DB`) — доступ к СУБД и регистрации таблиц.
- `a.T` (`*core.T`) — ссылки на 31 центральную таблицу (`Users`, `Sessions`, `KV`, `Groups`, `Bans`, `Friends`, `Notifications`, `Tape`, `Discussions`, `Likes`, `Bookmarks` и т.д.).
- `a.Mux` (`*http.ServeMux`) — стандартный маршрутизатор Go 1.22+ с поддержкой `METHOD /path/{param}`.
- `a.Cfg` (`*core.Config`) — динамические настройки (таблица `kv` + `Defaults`).
- `a.Hub` (`*core.Hub`) — брокер SSE-событий.
- `a.Text` (`*core.Text`) — рендерер BB-кодов, смайлов, антимата и ссылок.
- `a.DataDir` — путь к каталогу загрузок (`a.UploadDir("foto", ...)`).

Регистрация маршрутов:
```go
a.GET("/api/example/{id}", handler, core.Auth)
a.POST("/api/example", handler, core.Auth)
a.PUT("/api/example/{id}", handler, core.Auth)
a.DELETE("/api/example/{id}", handler, core.Auth)
a.Route("GET /api/raw/stream", handler) // сырой маршрут (потоки, бинарные ответы)
```

Контекст запроса `core.Ctx` предоставляет удобные методы:
- **Пользователь и права**: `c.User()`, `c.UID()`, `c.Need()` (401 если гость), `c.Can("access_key")`, `c.NeedAccess("...")` (403), `c.NeedLevel(n)` (403).
- **Параметры**: `c.Path("id")`, `c.PathInt("id")`, `c.Q("name")`, `c.QInt("name")`, `c.Page()` (пагинация `Page`, `Per`, `Offset`).
- **Чтение тела**: `c.Bind(&struct)` (JSON-декодирование), `c.FormFile(...)`.
- **Ответы**: `c.JSON(v)`, `c.OK()` (`{"ok":true}`), `c.Err(code, msg)`, `core.ErrBad(...)`, `core.ErrAuth()`, `core.ErrForbidden(...)`, `core.ErrNotFound(...)`.

### 2.2. Авторизация, сессии, права и баны ([`auth.go`](../internal/core/auth.go), [`users.go`](../internal/core/users.go))

- **Сессии**: хранятся в таблице `session` (cookie `dcms_sess` или заголовок `Authorization: Bearer <token>` для OAuth / мобильных клиентов).
- **Middleware**:
  - `core.Auth` — требует авторизованного пользователя (иначе `401`).
  - `core.Guest` — только для неавторизованных.
  - `banGate` — выполняется на каждом запросе:
    1. Проверяет IP-бан по таблице `ban_ip`.
    2. Если включена настройка `guest_select=1` (сайт закрыт для гостей), пропускает только белый список публичных маршрутов (`/api/me`, `/api/config`, `/api/login`, `/api/register`, `/api/captcha`, `/api/apps`, `/api/pass/`, `/api/ban/`, `/api/dev/`, `/api/menu`, `/api/events`, `/api/counters`, `/api/radio/stream.mp3`, `/api/radio/playlist.m3u`, `/api/radio/state`).
    3. Блокирует мутирующие запросы (`POST`/`PUT`/`DELETE`) при наличии активного бана в разделе `"all"`.
- **RBAC (права доступа)**:
  - Группы пользователей (`user_group`) имеют числовой `Level` (0 — пользователь, 1–2 — модераторы, 3+ — администраторы, 4 — создатель).
  - Тонкие права (`all_accesses` ↔ `user_group_access`) кешируются в `a.accessCache` и проверяются через `a.Can(uid, "key")` / `c.Can("key")`.
- **Карточки пользователей**:
  - `a.Ref(uid)` возвращает кешируемую `model.UserRef` (ID, ник, пол, онлайн, аватар, группа, медаль, верификация, VIP-бейдж/стиль ника, рамка аватара).
  - `a.MyInfo(u)` возвращает расширенную приватную карточку для `/api/me`.
  - `a.DeleteUser(uid)` удаляет пользователя и вызывает все колбэки модулей, зарегистрированные через `a.OnUserDelete(...)`.

### 2.3. Конфигурация ([`config.go`](../internal/core/config.go))

`a.Cfg` объединяет карту значений по умолчанию `core.Defaults` и переопределения из таблицы `kv`:
- `a.Cfg.Str(k)`, `a.Cfg.Int(k)`, `a.Cfg.Bool(k)` — потокобезопасное чтение.
- `a.Cfg.Set(k, v)` — обновление в памяти и запись в таблицу `kv`.
- `a.Cfg.Public()` — подмножество настроек, безопасное для отдачи браузеру (`/api/config`).

### 2.4. Реалтайм SSE Hub ([`hub.go`](../internal/core/hub.go))

Движок использует Server-Sent Events (`GET /api/events?topics=...`) вместо WebSocket — это проще в проксировании за nginx и автоматически переподключается в браузере:
- Каждый клиент автоматически подписан на `"all"` и (если авторизован) на личную тему `"user:<id>"`.
- Клиент может подписаться на дополнительные темы через `?topics=chat:1,arena:5,pixel,radio`.
- Модули могут защищать приватные темы через `core.GuardTopic(prefix, func(c *Ctx, topic string) bool)`.
- Методы отправки:
  - `a.Hub.Publish(topic, eventName, data)` — всем подписчикам темы.
  - `a.Hub.ToUser(uid, eventName, data)` — лично пользователю.
  - `a.Hub.Listeners(topic)` — количество активных слушателей темы.
- Каждые 25 секунд отправляется keep-alive комментарий `: ping\n\n`; выставляется `X-Accel-Buffering: no`.

### 2.5. Ленты, уведомления, текст, медиа и кроны

- **[`feed.go`](../internal/core/feed.go)**: хелперы `a.Notify(...)` (таблица `notification` + push SSE `notify`), `a.AddTape(...)` (лента событий друзей `tape`), `a.AddDiscussion(...)` (обсуждения `discussions`).
- **[`text.go`](../internal/core/text.go)**: парсер BB-кодов (`[b]`, `[i]`, `[u]`, `[s]`, `[url]`, `[img]`, `[quote]`, `[code]`, `[spoiler]`, `[cut]`, `[color]`, `[bg]`, `[rainbow]`, `[box]`, `[center]`, `[right]`, `[hr]`), замена смайлов, автоссылки, антимат.
- **[`image.go`](../internal/core/image.go)**: декодирование/ресайз изображений (JPEG/PNG/GIF/WebP), генерация миниатюр и аватаров.
- **[`mail.go`](../internal/core/mail.go)**: асинхронная очередь отправки email (`mail_to_send`) через SMTP.
- **[`cron.go`](../internal/core/cron.go)**: планировщик периодических задач `a.Cron(name, interval, fn)` с защитой `recover()` от паник. Встроенная задача `core.everyday` раз в сутки чистит старых гостей, визиты, неактивированные аккаунты и просроченные сессии.
- **[`registry.go`](../internal/core/registry.go) и [`hooks.go`](../internal/core/hooks.go)**: точки интеграции модулей:
  - `a.Counter(key, fn)` — бейджи счётчиков в меню и шапке.
  - `a.ProfileStat(fn)` — блоки статистики на странице профиля пользователя.
  - `a.Describer(typ, fn)` — универсальное описание объекта `(type, id)` для лент, уведомлений, закладок и жалоб.
  - `a.HomeBlock(key, fn)` — динамические виджеты для главной страницы.

---

## 3. Слой хранения (`internal/store/store.go`)

`internal/store` — собственный легковесный типизированный ORM поверх `database/sql` + `go-sql-driver/mysql`:

- **Модель**: любая структура таблицы встраивает `store.Base` (поле `ID int64`).
- **Регистрация**: `tbl := store.NewTable[MyRow](db, "table_name").Index("user", func(r *MyRow) string { return store.I(r.IDUser) })`.
  > **Ограничение**: нельзя регистрировать две таблицы с одинаковым именем — `NewTable` вызовет `panic: store: duplicate table <name>`. Если другому модулю нужен доступ к данным чужой таблицы, модуль-владелец должен экспортировать функции доступа (пример: `music.AllTracks()` для модуля `radio`).
- **Автомиграция (`db.Load()`)**:
  - Создаёт таблицу `InnoDB` в `utf8mb4_unicode_ci` по тегам `json:"col_name"` полей Go-структуры (`int64` → `BIGINT`, `bool` → `TINYINT(1)`, `string` → `TEXT`/`VARCHAR`, `float64` → `DOUBLE`).
  - Если в структуру добавили новое поле — автоматически делает `ALTER TABLE ADD COLUMN`.
  - Для каждого `.Index(name, fn)` создаёт служебную индексируемую колонку и B-tree индекс в MySQL.
- **Основные методы `Table[T, PT]`**:
  - `Insert(row *T) int64` — вставка с присвоением автоинкрементного `ID`.
  - `Get(id int64) (T, bool)` — чтение по первичному ключу.
  - `Update(id int64, fn func(*T)) bool` — потокобезопасное обновление записи.
  - `Delete(id int64) bool`, `DeleteBy(idx, key)`, `DeleteWhere(pred)`.
  - `All() []T`, `By(idx, key) []T`, `OneBy(idx, key) (T, bool)`, `CountBy(idx, key) int`, `Find(pred) []T`, `Count(pred) int`.
  - `Select(store.Opts[T]{Where, Less, Desc, Offset, Limit}) ([]T, int)` — фильтрация, сортировка и пагинация.
- **Утилиты**: `store.I(n)` (быстрая конвертация `int64` → `string`), `store.Key(parts...)` (составной ключ индекса), `db.Stats()` (версия СУБД и размер БД), `db.DumpSQL(w)` (полный SQL-дамп всех таблиц для бэкапов в админке).
