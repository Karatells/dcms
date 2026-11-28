# 03. Все модули бэкенда (`internal/mods/*`)

В движке **25 независимых модулей**, подключаемых в [`main.go`](../main.go) через вызов `<pkg>.Register(a *core.App)`. Ниже приведено подробное описание каждого модуля: файлы, ответственность, ключевые REST API маршруты, SSE-события и особенности реализации.

---

## 1. Пользователи, авторизация и безопасность

### `account` ([`internal/mods/account/`](../internal/mods/account/))
- **Файлы**: `account.go`, `captcha.go`, `mfa_app.go`, `push.go`, `settings.go`, `totp.go`.
- **Функциональность**:
  - Регистрация (`open` / `close` / `open_mail` с подтверждением почты), вход, выход, сброс пароля по email, смена пароля/ника, управление сессиями, журнал входов (`user_log`), настройки приватности (`user_set`) и оформления (`theme`, `accent`).
  - **Мультиаккаунт (`/accounts`)**: безопасное хранение до 8 активных сессий в `HttpOnly` cookie `dcms_accs`, мгновенное переключение между аккаунтами без повторного ввода пароля (`GET /api/accounts`, `POST /api/accounts/switch`, `POST /api/accounts/remove`).
  - **Интерактивная 3-режимная капча** (`captcha.go`): `slider` (пазл-слайдер), `rotate` (поворот фигуры), `click` (выбор геометрических фигур). Устанавливает глобальный хук `core.CaptchaCheck`.
  - **TOTP 2FA** (`totp.go`): RFC 6238, секрет скрыт по умолчанию, QR-код генерируется на сервере по требованию (`GET /api/settings/2fa/qr`).
  - **Аппаратный Android 2FA** (`mfa_app.go`): подтверждение входа со смартфона через `AndroidKeyStore` (ECDSA P-256) с Number Matching (2-значный код) и SSE-событием `mfa_request`.
  - **Web Push** (`push.go`): сохранение подписок браузера (`push_subs`).
- **Ключевые API**: `/api/login`, `/api/register`, `/api/logout`, `/api/accounts/*`, `/api/captcha/*`, `/api/pass/*`, `/api/settings/*`, `/api/settings/2fa/*`, `/api/mfa/app/*`, `/api/push/*`.

### `profile` ([`internal/mods/profile/`](../internal/mods/profile/))
- **Файлы**: `profile.go`, `anketa.go`, `lists.go`, `social.go`.
- **Функциональность**:
  - Профили пользователей (`/id<N>`), анкетные данные, система достижений (`anketa.go`), рейтинг (`user_voice2`), медали (0..7 по рейтингу).
  - Стена профиля (`stena`, `stena_like`), статусы (`status`, `status_like`, `status_komm`).
  - Друзья (`frends`, `frends_new`), «Мои гости» (`my_guests`, с учётом VIP-режима невидимки `vip_stealth`), списки пользователей и «Кто онлайн».
- **Ключевые API**: `/api/users/{id}`, `/api/users`, `/api/users/online`, `/api/stena/*`, `/api/status/*`, `/api/friends/*`, `/api/myguest`, `/api/rating/*`.

### `admin` ([`internal/mods/admin/`](../internal/mods/admin/))
- **Файлы**: `admin.go`, `bans.go`, `system.go`, `broadcast.go`, `promos.go`, `tools.go`.
- **Функциональность**:
  - Панель управления сайтом, системные настройки (`kv`), управление пунктами меню (`menu`), группами прав (`user_group`, `user_group_access`), пользователями (смена группы, баланса, верификации, удаление).
  - **Рассылка уведомлений** (`broadcast.go`, `/admin/broadcast`): таргетинг (все, выбранные группы, VIP, онлайн), полноценные BB-коды, предпросмотр, история с редактированием и удалением.
  - **Промокоды** (`promos.go`, `/admin/promos` + `POST /api/promos/redeem`): коды на монеты, баллы или дни VIP с лимитом активаций и сроком действия.
  - **Расширенные инструменты** (`tools.go`): режим техработ и глобальный баннер (`/admin/maintenance`), детектор мультиаккаунтов/клонов по IP (`/admin/collisions`), антиспам и контроль активных сессий (`/admin/security`), менеджер диска и очистки (`/admin/storage`), живой монитор сервера RAM/горутин/SSE/онлайна (`/admin/monitor`), имперсонация «Войти как пользователь» для Создателя (`dcms_imp`).
  - Баны пользователей (`ban`) и диапазонов IP (`ban_ip`), разбор жалоб (`spamus`), лог действий администрации (`admin_log`), статистика посещаемости, SQL-дамп (`DB.DumpSQL`).
- **Ключевые API**: `/api/admin/*`, `/api/promos/redeem`, `/api/ban/*`, `/api/spam/*`.

### `support` ([`internal/mods/support/`](../internal/mods/support/))
- **Файлы**: `support.go`.
- **Функциональность**:
  - **Система тикетов техподдержки с 3-уровневой эскалацией** (`L1 Сотрудник техподдержки` → `L2 Модераторы разделов` → `L3 Старшая администрация`).
  - Новые тикеты пользователей поступают в группу «Сотрудник техподдержки» (ID `16`, право `support_tickets`), откуда их можно закрыть или передать профильному модератору раздела / администратору с внутренним служебным комментарием (`is_internal`, скрыт от пользователя) и мгновенным уведомлением (`support_transfer`).
- **Ключевые API**: `GET/POST /api/support/tickets`, `GET /api/support/tickets/{id}`, `POST /api/support/tickets/{id}/reply`, `POST /api/support/tickets/{id}/transfer`, `POST /api/support/tickets/{id}/status`, `GET /api/admin/support/tickets`.

---

## 2. Общение, мессенджер и звонки

### `feeds` ([`internal/mods/feeds/`](../internal/mods/feeds/))
- **Файлы**: `feeds.go`, `mail.go`.
- **Функциональность**:
  - Полноценный **1-на-1 мессенджер** (`/mail`): диалоги, контакты, папки/архив, ЧС, вложения (фото/файлы/голос), стикеры, ответы, пересылка, редактирование, удаление, эмодзи-реакции (`mail_reactions`), индикатор набора текста (`typing`) и статусы прочтения (`mail_read`).
  - Лента событий друзей (`tape`), личные уведомления (`notification`), обсуждения (`discussions`).
- **SSE-события**: `message`, `typing`, `mail_read`, `mail_react`, `mail_edit`, `notify`, `counters`, `event`.
- **Ключевые API**: `/api/mail/*`, `/api/notifications/*`, `/api/tape/*`, `/api/discussions/*`.

### `chats` ([`internal/mods/chats/`](../internal/mods/chats/))
- **Файлы**: `chats.go`.
- **Функциональность**:
  - Многопользовательские **групповые чаты** (`/chats`): создание, аватары, ссылки-приглашения, роли (`owner`/`admin`/`member`), мут, вложения, стикеры, ответы, редактирование, реакции (`gchat_reactions`), подключение ботов (`gchat_bots`).
- **SSE-события**: `gchat_msg`, `gchat_edit`, `gchat_react`, `gchat_typing`, `gchat_del` (тема `gchat:<id>`, защищена через `core.GuardTopic`).
- **Ключевые API**: `/api/gchats/*`.

### `calls` ([`internal/mods/calls/`](../internal/mods/calls/))
- **Файлы**: `calls.go`.
- **Функциональность**:
  - **1-на-1 WebRTC аудио- и видеозвонки** без внешнего сигнального сервера — сигналинг (`offer`, `answer`, `ice`, `hangup`, `busy`, `reject`) идёт через `a.Hub.ToUser(uid, "call_signal", ...)`.
  - Хранит активные сессии звонков в памяти (`callSession`) с защитой от звонков самому себе и автоматическим таймаутом.
- **SSE-события**: `call_signal`.
- **Ключевые API**: `POST /api/calls/signal`, `GET /api/calls/ice`.

### `chatnews` ([`internal/mods/chatnews/`](../internal/mods/chatnews/))
- **Файлы**: `chatnews.go`, `chat.go`, `guest.go`, `news.go`, `admin.go`, `home.go`.
- **Функциональность**:
  - Классические публичные **чат-комнаты** (`chat_rooms`, `chat_post`) со встроенными ботами **«Умник»** (викторина, `chat_vopros`) и **«Шутник»** (`chat_shutnik`), работающими в кронах.
  - **Гостевая книга** (`guest`), закрытый **чат администрации** (`adm_chat`, SSE `adm_chat`/`adm_chat_del`), **Новости сайта** (`news`, `news_komm`) и агрегатор данных главной страницы (`home.go`).
- **SSE-события**: `chat`, `adm_chat`, `adm_chat_del`.
- **Ключевые API**: `/api/home`, `/api/chat/*`, `/api/guest/*`, `/api/adm-chat/*`, `/api/news/*`.

---

## 3. Сообщества, форум и контент

### `groups` ([`internal/mods/groups/`](../internal/mods/groups/))
- **Файлы**: `groups.go`, `sections.go`, `invites.go`, `messages.go`, `polls.go`, `bot.go`, `api_export.go`.
- **Функциональность**:
  - Полноценные **сообщества** (`/groups`): открытые/закрытые/приватные, обложки, участники, роли, заявки, инвайт-ссылки и персональные приглашения.
  - Внутри каждого сообщества можно включать разделы: **Стена/Блог**, **Форум** (разделы/темы/посты), **Чат**, **Файлы**, **Опросы**, **Статистика** и **Сообщения сообществу (Inbox)** с папками диалогов.
  - **Платформа ботов сообществ** (`bot.go`, `api_export.go`): токены доступа (`group_tokens`), очередь обновлений (`group_updates`), интерактивные клавиатуры (`group_bot_keyboards`) и исходящие вебхуки (`group_webhooks`).
- **SSE-события**: `group_chat`, `group_dm`.
- **Ключевые API**: `/api/groups/*`, `/api/admin/communities/*`.

### `forum` ([`internal/mods/forum/`](../internal/mods/forum/))
- **Файлы**: `forum.go`, `structure.go`, `themes.go`, `posts.go`, `poll.go`, `files.go`, `lists.go`, `admin.go`.
- **Функциональность**:
  - Иерархический форум: Подфорум (`forum_f`) → Раздел (`forum_r`) → Тема (`forum_t`) → Сообщения (`forum_p`).
  - Опросы в темах (`votes_forum`, `votes_user`), вложения с рейтингом (`forum_files`, `forum_files_rating`), закрепление/закрытие тем, поиск по форуму, «Кто в форуме», закладки, модерация.
- **Ключевые API**: `/api/forum/*`.

### `foto` ([`internal/mods/foto/`](../internal/mods/foto/))
- **Файлы**: `foto.go`, `albums.go`, `photos.go`, `more.go`.
- **Функциональность**:
  - Фотоальбомы (`gallery`) с приватностью и паролем, загрузка фото (`gallery_foto`) с авто-ресайзом и генерацией миниатюр, установка аватара профиля, комментарии (`gallery_komm`), оценки 1–5 и VIP-оценка «5+» (`gallery_rating`).
- **Ключевые API**: `/api/foto/*`, `/api/avatar`.

### `files` ([`internal/mods/files/`](../internal/mods/files/))
- **Файлы**: `files.go`, `dirs.go`, `folders.go`, `file.go`, `music.go`.
- **Функциональность**:
  - Публичный файлообменник (`obmennik_dir`, `obmennik_files`), личные папки пользователей (`user_files`), скриншоты, комментарии (`obmennik_komm`), поиск, интеграция с разделом музыки (`user_music`).
- **Ключевые API**: `/api/obmen/*`, `/api/files/*`.

### `content` ([`internal/mods/content/`](../internal/mods/content/))
- **Файлы**: `content.go`, `notes.go`, `rules.go`, `smiles.go`, `rekl.go`.
- **Функциональность**:
  - Личные **дневники/блоги** (`notes`, `notes_dir`, `notes_komm`, `notes_like`, `notes_count`).
  - **Правила сайта** (`rules`, `rules_p`), **каталог смайлов** (`smile`, `smile_dir`) и **рекламные блоки** (`rekl`).
- **Ключевые API**: `/api/notes/*`, `/api/rules/*`, `/api/smiles/*`, `/api/rekl/*`.

### `shorts` ([`internal/mods/shorts/`](../internal/mods/shorts/))
- **Файлы**: `shorts.go`, `video.go`.
- **Функциональность**:
  - Вертикальные видео-клипы (`/shorts`) с асинхронным транскодированием в фоновой очереди через `ffmpeg` (`videoJob`, `ffprobe`), генерацией постера и прогрессом обработки в реальном времени (SSE `shorts_progress`, `shorts_ready`).
- **Ключевые API**: `/api/shorts/*`.

### `stories` ([`internal/mods/stories/`](../internal/mods/stories/))
- **Файлы**: `stories.go`.
- **Функциональность**:
  - **24-часовые фото- и видео-истории** (до 60 сек, с поддержкой нативной Android Clip Studio — стикеры, текст, фильтры), подсчёт просмотров (`story_views`), приватность (`privat_stories`), автоудаление просроченных историй по крону.
- **Ключевые API**: `/api/stories/*`.

### `music` ([`internal/mods/music/`](../internal/mods/music/))
- **Файлы**: `music.go`.
- **Функциональность**:
  - Аудиотека (`/music`): загрузка MP3/OGG/WAV/M4A/FLAC в `$DATA_DIR/music/{id}.{ext}`, потоковая отдача с поддержкой `Range`-запросов (`/api/music/{id}/stream`), счётчик прослушиваний, пользовательские плейлисты (`music_playlists`).
  - Экспортирует `music.AllTracks()` и `music.GetTrack(id)` для модуля `radio`.
- **Ключевые API**: `/api/music/*`.

### `socialplus` ([`internal/mods/socialplus/`](../internal/mods/socialplus/))
- **Файлы**: `socialplus.go`.
- **Функциональность**:
  - **Умная лента** (`/feed`), объединяющая свежий контент со всего сайта (клипы, фото, посты сообществ, дневники, статусы), а также универсальные эмодзи-реакции (`content_reactions`).
- **Ключевые API**: `/api/feed`, `/api/reactions/*`.

### `search` ([`internal/mods/search/`](../internal/mods/search/))
- **Файлы**: `search.go`.
- **Функциональность**:
  - Глобальный поиск по сайту (`/search`): пользователи, темы форума, сообщества, дневники, файлы, музыка.
- **Ключевые API**: `GET /api/search?q=...`.

---

## 4. Экономика, VIP, геймификация и развлечения

### `extras` ([`internal/mods/extras/`](../internal/mods/extras/))
- **Файлы**: `extras.go`, `money.go`, `vip.go`, `gifts.go`, `bookmarks.go`, `love.go`.
- **Функциональность**:
  - **DCMS Банк (`/user/money`)**: 16-значные виртуальные карты (`user_cards`), переводы монет и баллов с комментариями (`POST /api/money/transfer`), обмен баллов на монеты (500 б. или 400 б. для VIP), полная история операций (`money_tx`, `GET /api/money/history`).
  - **VIP-подписка (`/vip`)**: тарифы (1/3/6/12 мес.), настройка короны/бейджа, градиента ника, обложки профиля, режима невидимки и VIP-топа.
  - **Подарки** (`/user/gift`), **Закладки** (`/user/bookmark`), **Знакомства** (`/love`), услуга **«Оценка 5+»**.
- **Ключевые API**: `/api/money/*`, `/api/vip/*`, `/api/gifts/*`, `/api/bookmarks/*`, `/api/love/*`, `/api/liders/*`.

### `gamify` ([`internal/mods/gamify/`](../internal/mods/gamify/))
- **Файлы**: `gamify.go`.
- **Функциональность**:
  - Ежедневные задания и серии входов (`user_streaks`, `/quests`).
  - Мини-игры и PvP-дуэли (`game_duels`, SSE `duel_update`, `/games`) — включая Морской бой и игры на баллы.
  - **Магазин рамок аватаров** (`user_shop_items`, `/shop`).
- **Ключевые API**: `/api/quests/*`, `/api/games/*`, `/api/shop/*`.

### `pet` ([`internal/mods/pet/`](../internal/mods/pet/))
- **Файлы**: `pet.go`.
- **Функциональность**:
  - **Онлайн-Тамагочи** (`/pet`, `/pet/:uid`): 6 базовых + 3 эксклюзивных VIP-питомца (`unicorn`, `phoenix`, `astrocat`), динамический расчёт голода/энергии/настроения/здоровья, кормление, игры, сон, лечение, мини-игра, магазин визуальной одежды за баллы и монеты, карточка питомца в профиле пользователя.
- **Ключевые API**: `/api/pet/*`.

### `arena` ([`internal/mods/arena/`](../internal/mods/arena/))
- **Файлы**: `arena.go`.
- **Функциональность**:
  - **Мультиплеерная Онлайн-Арена** (`/arena`): два динамичных режима в реальном времени — **Арена Захвата** (2–6 игроков, 60 сек) и **Бомбер-Арена** (2–4 игрока, выживание).
  - Серверный тикрейт **20 Гц**, умные боты (для Бомбера реализован BFS-поиск безопасного пути бегства от бомб), комнаты со ставками, таблица лидеров (`arena_stats`).
- **SSE-события**: `arena_state` (тема `arena:<roomID>`).
- **Ключевые API**: `/api/arena/*`.

### `pixel` ([`internal/mods/pixel/`](../internal/mods/pixel/))
- **Файлы**: `pixel.go`.
- **Функциональность**:
  - **Пиксель-Баттл** (`/pixel`): общий живой холст `128×128` (r/place), 24-цветная палитра, кулдаун 5 сек (2 сек для VIP), инспектор автора каждого пикселя, автосохранение на диск раз в 4 сек (`pixel_canvas.bin`, `pixel_meta.json`), рейтинг художников (`pixel_stats`).
- **SSE-события**: `pixel_put`, `pixel_clear` (тема `pixel`).
- **Ключевые API**: `GET /api/pixel/state`, `GET /api/pixel/info`, `POST /api/pixel/put`, `POST /api/pixel/clear`.

### `radio` ([`internal/mods/radio/`](../internal/mods/radio/))
- **Файлы**: `radio.go`.
- **Функциональность**:
  - **Интерактивное Онлайн-Радио** (`/radio`) на базе библиотеки модуля `music` (`music.AllTracks()`).
  - Фоновый бродкастер транскодирует треки в реальном времени через `ffmpeg -re` в **128 kbps MP3** (засыпает через 30 сек при 0 слушателей).
  - Поддерживает внешние плееры (**VLC, AIMP, Winamp, Foobar2000**): полноценные **ICY-метаданные** (`Icy-MetaData: 1`, `icy-metaint: 16384` — трансляция `StreamTitle='Artist — Title';`), файл плейлиста `.m3u`, заголовок `X-Accel-Buffering: no`.
  - Очередь заказов за 5 баллов, голосование за пропуск (модераторы пропускают сразу), счётчик слушателей и чат эфира.
- **SSE-события**: `radio_state`, `radio_chat` (тема `radio`).
- **Ключевые API**: `GET /api/radio/stream.mp3`, `GET /api/radio/playlist.m3u`, `GET /api/radio/state`, `POST /api/radio/order`, `POST /api/radio/skip`, `POST /api/radio/chat`.

### `easter` ([`internal/mods/easter/`](../internal/mods/easter/))
- **Файлы**: `easter.go`.
- **Функциональность**:
  - Система из **7 скрытых пасхалок** (лёгкие, средние, сложные, легендарная) с одноразовой наградой в баллах (`easter_found`) и настоящим ответом `HTTP 418 I'm a teapot` на `GET /api/coffee`.
- **Ключевые API**: `GET /api/coffee`, `GET /api/easter/status`, `POST /api/easter/claim`.

---

## 5. Внешние API и дистрибуция клиентов

### `oauth` ([`internal/mods/oauth/`](../internal/mods/oauth/))
- **Файлы**: `oauth.go`, `api_v1.go`, `api_v1_bot.go`, `api_v1_groups.go`.
- **Функциональность**:
  - Портал разработчиков (`/developers`): регистрация OAuth 2.0 приложений (`oauth_apps`), Authorization Code Flow (`oauth_codes`, `oauth_tokens`), публичный REST API `/api/v1/*` и Bot API для сторонних интеграций.

### `apps` ([`internal/mods/apps/`](../internal/mods/apps/))
- **Файлы**: `apps.go`.
- **Функциональность**:
  - Страница скачивания нативных клиентов (`/apps`) и сервер автообновлений: читает `$DATA_DIR/apps/manifest.json`, отдаёт установочные файлы (`.apk`, `.AppImage`, `.exe`) и SHA-256 контрольные суммы.
- **Ключевые API**: `GET /api/apps`, `GET /api/apps/check`, `GET /api/apps/download/{file}`.

### `plugins` ([`internal/mods/plugins/`](../internal/mods/plugins/))
- **Файлы**: `plugins.go`, `runtime.go`, `demo.go`.
- **Функциональность**:
  - Система внешних JS-плагинов без перекомпиляции и перезапуска сервера (встроенная песочница **Goja** + ES-модули фронтенда).
  - Поддерживает загрузку `.zip`-архивов из `/admin/plugins`, горячее Вкл/Выкл и перезагрузку, декларативные настройки в админке, собственные страницы плагинов в `/admin`, изолированное хранилище (`plugin_data`), SSE, уведомления, кроны и встроенный демо-плагин `hello-board`.
  - Подробное руководство: [08. Система внешних JS-плагинов](./08-plugin-system.md).
- **Ключевые API**: `GET /api/plugins/client`, `GET /plugins/{slug}/{file...}`, `ANY /api/p/{slug}/{rest...}`, `/api/admin/plugins/*`.
