# Документация движка DCMS Social

**DCMS Social** — современная модульная социальная сеть на **Go 1.24** (единый бинарник со встроенным фронтендом через `//go:embed all:web`) и **Vanilla JavaScript (ES Modules SPA)** без тяжёлых сборщиков и внешних JS-фреймворков, работающая на **MySQL / MariaDB** с реальным временем поверх **SSE (Server-Sent Events)** и **WebRTC**.

---

## Содержание документации

1. **[01. Архитектура, ядро и слой хранения (`internal/core`, `internal/store`)](./01-architecture-and-core.md)**
   - Точка входа `main.go`, флаги запуска и переменные окружения.
   - Устройство `core.App`, `core.Ctx`, middleware, авторизации, RBAC-прав, банов, BB-кодов, кронов, уведомлений и SSE `Hub`.
   - Слой данных `internal/store`: автомиграции InnoDB (`utf8mb4`), типизированные таблицы `Table[T, PT]`, индексы, выборки и SQL-дампы.
2. **[02. Полная схема базы данных (все 131 таблица)](./02-database-schema.md)**
   - Все 32 центральные таблицы ядра (`internal/model/model.go` и `internal/core/mail.go`).
   - Все 99 модульных таблиц по каждому из 25 пакетов в `internal/mods/`.
   - Структура файлового хранилища (`$DATA_DIR`).
3. **[03. Все модули бэкенда (`internal/mods/*`)](./03-backend-modules.md)**
   - Подробное описание всех 25 модулей: назначение, бизнес-логика, REST API, SSE-события, фоновые процессы и права доступа.
4. **[04. Архитектура фронтенда (`web/`)](./04-frontend-architecture.md)**
   - Точка входа `index.html`, PWA (`sw.js`, `manifest.json`).
   - Ядро `web/js/core.js` (`h`, `api`, `router`, `ui`, `fmt`, `icon`, `events`, `bus`, `state`, `can`).
   - Оболочка приложения `web/js/app.js`, WebRTC-звонки `web/js/calls.js`, манифест страниц и все 24 модуля `web/js/pages/*.js`.
5. **[05. Дизайн-система и стили (`web/css/*`)](./05-design-system.md)**
   - CSS-переменные и токены (светлая, тёмная, автоматическая тема, акцентный цвет, View Transitions).
   - Сетка, адаптивность, компоненты, типографика и обзор всех 11 таблиц стилей.
   - Правила оформления новых страниц в едином стиле движка.
6. **[06. Модульная система и руководство разработчика](./06-module-development-guide.md)**
   - Пошаговое создание нового модуля (бэкенд + БД + API + SSE + фронтенд + стили).
   - Точки расширения ядра (`OnUserDelete`, `Counter`, `ProfileStat`, `Describer`, `HomeBlock`, `Cron`, `GuardTopic`).
   - Частые ошибки, правила безопасности и чек-лист перед публикацией.
7. **[07. Нативные клиенты и деплой (`clients/`, `deploy/`)](./07-clients-and-deployment.md)**
   - Android-приложение (Kotlin, WebView, аппаратный 2FA `AndroidKeyStore`, Clip Studio, автообновление).
   - Desktop-приложение (Electron для Linux x64/arm64 и Windows x64).
   - Сборка клиентов (`deploy/build-clients.sh`) и развёртывание сервера (`deploy/dcms.sh`, nginx, Let's Encrypt, `dcms-update`).
8. **[08. Система внешних JS-плагинов (без перекомпиляции)](./08-plugin-system.md)**
   - Структура плагина (`plugin.json`, `backend.js`, `frontend.js`, `style.css`), установка `.zip` из `/admin/plugins`.
   - Песочница Goja и API `dcms` (`route`, `store`, `config`, `users`, `sse`, `notify`, `cron`).
   - Декларативные настройки и добавление собственных страниц плагина в админку.

---

## Быстрый обзор структуры репозитория

```text
dcms-reborn/
├── main.go                    # Точка входа: флаги, embed web/, регистрация 25 модулей, запуск HTTP
├── go.mod / go.sum            # Go 1.24, минимальный набор зависимостей (mysql driver, crypto/image)
├── internal/
│   ├── store/                 # Типизированный слой MySQL/MariaDB (автомиграции, индексы, дамп)
│   ├── model/                 # Центральные структуры таблиц (User, Session, Ban, Frends и др.)
│   ├── core/                  # Ядро: App, Ctx, Auth, RBAC, Config, Hub (SSE), Text (BB), Cron, Seed
│   └── mods/                  # 25 независимых функциональных модулей бэкенда
├── web/
│   ├── index.html             # Единственная HTML-оболочка SPA
│   ├── manifest.json / sw.js  # PWA-манифест и Service Worker
│   ├── css/                   # Дизайн-система (app.css) + 10 модульных CSS-файлов
│   └── js/
│       ├── core.js            # DOM-хелперы, REST-клиент, роутер, UI-кит, SSE-клиент
│       ├── app.js             # Оболочка: шапка, сайдбар, таббар, темы, нативный мост
│       ├── calls.js           # 1-на-1 WebRTC аудио/видео звонки поверх SSE
│       └── pages/             # Манифест (manifest.js) и 24 страницы-модуля
├── clients/
│   ├── android/               # Нативный Android-клиент (Kotlin + Gradle)
│   └── desktop/               # Нативный Desktop-клиент (Electron)
├── deploy/
│   ├── dcms.sh                # Установщик/менеджер сервера (nginx, systemd, MariaDB, TLS, update)
│   └── build-clients.sh       # Сборщик APK и Desktop-клиентов на сервере
└── docs/                      # Эта документация
```

---

## Ключевые архитектурные принципы

- **Один бинарник**: весь фронтенд (`web/`) компилируется внутрь бинарника (`//go:embed all:web`). Для разработки можно подменить его флагом `-web ./web` (или `DCMS_WEB`).
- **Нулевая сборка фронтенда**: никаких Webpack/Vite/React — чистые браузерные ES-модули, мгновенная загрузка и простота правки.
- **Автомиграции БД**: таблицы и их колонки/индексы создаются и дополняются автоматически при старте (`store.DB.Load()`).
- **Изоляция модулей**: каждый модуль в `internal/mods/<name>` сам регистрирует свои таблицы, HTTP-маршруты, кроны, счётчики и очистку при удалении пользователя через единственную функцию `Register(a *core.App)`.
- **Единый реалтайм-канал**: все живые обновления (мессенджер, уведомления, звонки, арена, пиксель-баттл, радио, 2FA-подтверждение) работают через единое SSE-подключение `/api/events`.
