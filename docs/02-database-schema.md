# 02. Полная схема базы данных (131 таблица)

Все таблицы создаются автоматически при запуске в **MySQL / MariaDB** (движок `InnoDB`, кодировка `utf8mb4_unicode_ci`). Каждая таблица имеет первичный ключ `id BIGINT AUTO_INCREMENT PRIMARY KEY` (из `store.Base`). Временные метки хранятся в Unix-секундах (`int64`).

---

## 1. Центральные таблицы ядра (32 таблицы)

Определены в [`internal/model/model.go`](../internal/model/model.go) и зарегистрированы в [`internal/core/tables.go`](../internal/core/tables.go) (и `mail_to_send` в [`internal/core/mail.go`](../internal/core/mail.go)).

| Таблица | Go-структура | Индексы | Назначение и ключевые поля |
| :--- | :--- | :--- | :--- |
| `user` | `model.User` | `nick`, `email`, `group` | Пользователи: учётные данные (`nick`, `pass_hash`, `email`, `activation`), статистика (`balls`, `rating`, `money`, `time`, `date_reg`, `date_last`), анкета (`ank_*`), аватар (`avatar_id`, `avatar_ext`), 2FA (`totp_secret`, `totp_enabled`), верификация (`verified`), тема (`theme`, `accent`), VIP (`vip_until`, `vip_badge`, `vip_nick_style`, `vip_cover`, `vip_stealth`, `vip_top`, `vip_top_msg`), рамка (`avatar_frame`). |
| `session` | `model.Session` | `token`, `user` | Активные сессии: `token`, `user_id`, `created`, `last`, `ip`, `ua`. |
| `kv` | `model.KV` | `key` | Системные настройки ключ-значение (`key`, `value`), управляемые из админки. |
| `user_group` | `model.UserGroup` | — | Группы пользователей (`name`, `level`). |
| `user_group_access` | `model.UserGroupAccess` | `group` | Связь групп и разрешений (`id_group`, `id_access`). |
| `all_accesses` | `model.AllAccesses` | `type` | Справочник всех ключей прав доступа (`type`, `name`). |
| `ban` | `model.Ban` | `user` | Блокировки пользователей (`id_user`, `id_ban`, `razdel`, `prich`, `time`, `navsegda`). |
| `ban_ip` | `model.BanIp` | — | Блокировки диапазонов IPv4 (`min`, `max`). |
| `frends` | `model.Frends` | `user`, `pair` | Друзья (`user`, `frend`, `time`) и персональные флаги ленты/обсуждений (`lenta_*`, `disc_*`). |
| `frends_new` | `model.FrendsNew` | `to`, `user` | Входящие/исходящие заявки в друзья (`user`, `to`, `time`). |
| `notification` | `model.Notification` | `user` | Личные уведомления (`id_user`, `avtor`, `type`, `id_object`, `read`, `time`). |
| `notification_set` | `model.NotificationSet` | `user` | Настройки уведомлений пользователя (`id_user`, `komm`). |
| `tape` | `model.Tape` | `user` | Лента событий друзей (`id_user`, `avtor`, `type`, `id_file`, `count`, `read`, `time`). |
| `tape_set` | `model.TapeSet` | `user` | Настройки типов событий в ленте (`lenta_*`). |
| `discussions` | `model.Discussions` | `user`, `obj` | Обсуждения контента (`id_user`, `avtor`, `type`, `id_sim`, `count`, `msg`, `time`). |
| `discussions_set` | `model.DiscussionsSet` | `user` | Настройки подписок на обсуждения (`disc_*`). |
| `guests` | `model.Guests` | `key` (`ip+ua`) | Неавторизованные гости онлайн (`ip`, `ua`, `url`, `date_last`, `pereh`). |
| `user_collision` | `model.UserCollision` | — | Совпадения IP/UA между аккаунтами (`id_user`, `id_user2`, `type`). |
| `user_log` | `model.UserLog` | `user` | Журнал входов пользователя (`id_user`, `ip`, `ua`, `method`, `time`). |
| `user_set` | `model.UserSet` | `user` | Приватность и привилегии (`privat_str`, `privat_mail`, `privat_wall`, `privat_friends`, `privat_stories`, `privat_duels`, `hide_online`, `ocenka`, `block_group_invites`). |
| `spamus` | `model.Spamus` | — | Жалобы на спам/нарушения (`id_user`, `id_spam`, `razdel`, `id_object`, `id_post`, `msg`, `time`). |
| `like_object` | `model.LikeObject` | `obj`, `uobj` | Универсальные лайки/дизлайки объектов (`id_user`, `type`, `id_object`, `like`). |
| `bookmarks` | `model.Bookmarks` | `user`, `uobj` | Закладки пользователя (`id_user`, `type`, `id_object`, `time`, `time_obn`). |
| `admin_log` | `model.AdminLog` | — | Журнал действий администрации (`id_user`, `mod`, `act`, `opis`, `time`). |
| `admin_log_mod` | `model.AdminLogMod` | — | Справочник модулей для `admin_log`. |
| `admin_log_act` | `model.AdminLogAct` | — | Справочник действий для `admin_log`. |
| `visit_everyday` | `model.VisitEveryday` | — | Дневная статистика посещаемости (`time`, `host`, `hit`, `host_ip_ua`). |
| `visit_today` | `model.VisitToday` | — | Визиты за текущие сутки (`ip`, `ua`, `time`). |
| `opsos` | `model.Opsos` | — | Справочник операторов связи по IP-диапазонам (`min`, `max`, `opsos`). |
| `menu` | `model.Menu` | — | Динамические пункты главного меню (`type`, `name`, `url`, `counter`, `pos`, `icon`). |
| `user_settings` | `model.UserSettings` | — | Пункты меню настроек пользователя. |
| `mail_to_send` | `core.MailToSend` | — | Очередь исходящих писем SMTP (`mail`, `them`, `msg`). |

---

## 2. Модульные таблицы (99 таблиц)

### `account` (4 таблицы)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `reg_mail` | `RegMail` | Токены подтверждения email при регистрации (`reg_select=open_mail`). |
| `pass_reset` | `PassReset` | Токены сброса пароля (индекс `token`). |
| `mfa_devices` | `MFADevice` | Зарегистрированные Android-устройства для аппаратной 2FA (`AndroidKeyStore` ECDSA P-256 публичный ключ). |
| `push_subs` | `PushSub` | Подписки Web Push уведомлений браузера. |

### `admin` (4 таблицы)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `user_ref` | `Ref` | Статистика реферальных переходов на сайт (индекс `url`). |
| `broadcasts` | `Broadcast` | Массовые рассылки уведомлений от администрации (BB-коды, таргетинг по группам/VIP/онлайн, редактирование). |
| `promos` | `Promo` | Промокоды на монеты, баллы или дни VIP-подписки с лимитом активаций и сроком действия. |
| `promo_uses` | `PromoUse` | Журнал активаций промокодов пользователями (защита от повторного использования). |

### `support` (2 таблицы)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `support_tickets` | `Ticket` | Тикеты техподдержки (автор, тема, категория, статус `open/answered/closed`, целевой отдел `target_group`, назначенный сотрудник). |
| `support_messages` | `TicketMsg` | Сообщения в тикетах (обычные ответы и внутренние служебные заметки/логи передач `is_internal`, скрытые от пользователей). |

### `profile` (7 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `stena` | `Stena` | Записи на стене профиля (индекс `wall`). |
| `stena_like` | `StenaLike` | Лайки записей стены (индекс `post`). |
| `status` | `Status` | Статусы пользователя (индекс `user`). |
| `status_like` | `StatusLike` | Лайки статусов (индекс `st`). |
| `status_komm` | `StatusKomm` | Комментарии к статусам (индекс `st`). |
| `my_guests` | `MyGuest` | Гости профиля («Кто заходил ко мне»). |
| `user_voice2` | `Voice` | Оценки рейтинга между пользователями (`+/-`). |

### `feeds` (3 таблицы)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `mail` | `Mail` | Личные сообщения (текст, вложения, стикеры, ответы, пересылка, редактирование, прочтение). |
| `users_konts` | `Kont` | Список контактов/диалогов, закреплённые, архив, чёрный список. |
| `mail_reactions` | `MailReaction` | Эмодзи-реакции на личные сообщения. |

### `chats` (5 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `gchats` | `GroupChat` | Групповые чаты (мессенджер): название, аватар, описание, владелец, ссылка-приглашение. |
| `gchat_members` | `GroupChatMember` | Участники групповых чатов, роли (`owner`/`admin`/`member`), мут, последнее прочитанное. |
| `gchat_bots` | `GroupChatBot` | Подключённые боты в групповых чатах. |
| `gchat_msgs` | `GroupChatMsg` | Сообщения групповых чатов (текст, вложения, стикеры, ответы, редактирование). |
| `gchat_reactions` | `GroupChatReaction` | Эмодзи-реакции на сообщения групповых чатов. |

### `chatnews` (8 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `chat_rooms` | `Room` | Публичные чат-комнаты (включая комнаты с ботами Умник/Шутник). |
| `chat_post` | `ChatPost` | Сообщения в чат-комнатах (индекс `room`). |
| `chat_shutnik` | `Shutka` | База шуток бота «Шутник». |
| `chat_vopros` | `Vopros` | База вопросов викторины бота «Умник». |
| `guest` | `GuestPost` | Сообщения публичной гостевой книги (индекс `user`). |
| `adm_chat` | `AdmPost` | Закрытый чат администрации. |
| `news` | `News` | Новости сайта. |
| `news_komm` | `NewsKomm` | Комментарии к новостям. |

### `forum` (8 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `forum_f` | `Forum` | Подфорумы верхнего уровня (позиция, права доступа). |
| `forum_r` | `Razdel` | Разделы внутри подфорумов. |
| `forum_t` | `Them` | Темы форума (заголовок, закрепление, закрытие, опрос, просмотры). |
| `forum_p` | `Post` | Сообщения в темах форума. |
| `forum_files` | `FFile` | Прикреплённые к постам файлы. |
| `forum_files_rating` | `FileRating` | Оценки вложений форума. |
| `votes_forum` | `VoteOpt` | Варианты ответов опросов в темах. |
| `votes_user` | `VoteUser` | Голоса пользователей в опросах форума. |

### `foto` (4 таблицы)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `gallery` | `Gallery` | Фотоальбомы пользователей (индекс `user`, приватность, пароль). |
| `gallery_foto` | `Foto` | Фотографии в альбомах (название, описание, размер, расш.). |
| `gallery_komm` | `Komm` | Комментарии к фотографиям (индекс `foto`). |
| `gallery_rating` | `Rating` | Оценки фотографий (1–5 и «5+»). |

### `files` (5 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `obmennik_dir` | `Dir` | Категории публичного файлообменника. |
| `user_files` | `Folder` | Личные папки файлов пользователей. |
| `obmennik_files` | `File` | Файлы обменника и личных папок (размер, скачивания, скриншот, описание). |
| `user_music` | `Music` | Плейлист «Моя музыка» из файлообменника. |
| `obmennik_komm` | `Komm` | Комментарии к файлам. |

### `content` (10 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `notes` | `Note` | Дневники / блоги пользователей. |
| `notes_dir` | `NoteDir` | Рубрики дневников. |
| `notes_komm` | `NoteKomm` | Комментарии к записям дневников. |
| `notes_like` | `NoteLike` | Лайки дневников. |
| `notes_count` | `NoteView` | Счётчик уникальных просмотров дневников. |
| `rules` | `Rule` | Разделы правил сайта. |
| `rules_p` | `RulePost` | Пункты правил внутри разделов. |
| `smile` | `Smile` | Смайлы сайта (текстовый код → картинка). |
| `smile_dir` | `SmileDir` | Категории смайлов. |
| `rekl` | `Rekl` | Рекламные баннеры/ссылки (позиция, сроки показа). |

### `groups` (19 таблиц — самый крупный модуль)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `groups` | `Group` | Сообщества: название, slug, описание, обложка, тип (открытое/закрытое/приватное), включённые разделы. |
| `group_members` | `GroupMember` | Участники, роли (`owner`/`admin`/`moder`/`member`), баны внутри сообщества. |
| `group_blog` / `group_blog_komm` | `GroupPost`, `GroupPostKomm` | Стена/блог сообщества и комментарии. |
| `group_forum_r` / `group_forum_t` / `group_forum_p` | `GroupSubforum`, `GroupTopic`, `GroupTopicPost` | Внутренний форум сообщества (разделы, темы, посты). |
| `group_chat` | `GroupChat` | Чат сообщества (SSE `gchat_msg`). |
| `group_files` | `GroupFile` | Библиотека файлов сообщества. |
| `group_requests` / `group_links` / `group_invites` | `GroupRequest`, `GroupLink`, `GroupInvite` | Заявки на вступление, пригласительные ссылки и персональные приглашения. |
| `group_messages` / `group_dialog_folders` | `GroupMessage`, `GroupDialogFolder` | Личные сообщения сообществу (Inbox) и папки диалогов. |
| `group_polls` / `group_poll_votes` | `GroupPoll`, `GroupPollVote` | Опросы внутри сообщества и голоса. |
| `group_tokens` / `group_updates` / `group_bot_keyboards` / `group_webhooks` | `GroupToken`, `GroupUpdate`, `GroupBotKeyboard`, `GroupWebhook` | Платформа **Bot API** сообществ: токены, очередь long-poll обновлений, интерактивные клавиатуры и вебхуки. |

### `extras` (6 таблиц)
| Таблица | Структура | Назначение |
| :--- | :--- | :--- |
| `liders` | `Lider` | Платный блок лидеров (исторически, интегрирован с VIP-топом). |
| `user_cards` | `Card` | 16-значные виртуальные банковские карты DCMS PAY (`4444...`, индексы `user`, `num`). |
| `money_tx` | `MoneyTx` | История всех финансовых операций (`transfer_in`, `transfer_out`, `exchange`, `service`, сумма, валюта, комментарий, контрагент). |
| `gift_categories` / `gift_list` / `gifts_user` | `GiftCat`, `Gift`, `GiftUser` | Категории подарков, каталог подарков и подаренные пользователям подарки. |

### Медиа, социалка, игры и развлечения (19 таблиц)
| Модуль | Таблица | Структура | Назначение |
| :--- | :--- | :--- | :--- |
| `shorts` | `shorts`, `shorts_komm` | `Short`, `ShortKomm` | Короткие вертикальные видео-клипы (обработка через `ffmpeg`) и комментарии. |
| `stories` | `stories`, `story_views` | `Story`, `StoryView` | 24-часовые фото- и 60-сек. видео-истории и список их просмотров. |
| `music` | `music_tracks`, `music_playlists` | `Track`, `Playlist` | Аудиотека MP3/OGG/M4A/FLAC (также используется модулем `radio`) и пользовательские плейлисты. |
| `socialplus` | `content_reactions` | `ContentReaction` | Расширенные эмодзи-реакции на любой контент. |
| `gamify` | `user_streaks`, `game_duels`, `user_shop_items` | `UserStreak`, `GameDuel`, `ShopPurchase` | Серии ежедневного входа/квестов, мини-игры и дуэли (Морской бой, кости и др.), купленные рамки аватаров. |
| `pet` | `pets`, `pet_logs` | `Pet`, `PetLog` | Онлайн-Тамагочи (характеристики, 6 обычных + 3 VIP вида, купленная и надетая одежда) и лог ухода. |
| `arena` | `arena_stats` | `ArenaStat` | Статистика побед/игр в мультиплеерной Онлайн-Арене (Арена Захвата + Бомбер-Арена). |
| `pixel` | `pixel_stats` | `PixelStat` | Таблица лидеров художников Пиксель-Баттла (сам холст хранится в бинарном файле). |
| `oauth` | `oauth_apps`, `oauth_codes`, `oauth_tokens` | `OAuthApp`, `OAuthCode`, `OAuthToken` | OAuth 2.0 приложения сторонних разработчиков, коды авторизации и Bearer-токены. |
| `easter` | `easter_found` | `EasterFound` | Найденные пользователями скрытые пасхалки (защита от повторного получения баллов). |
| `plugins` | `plugins`, `plugin_data` | `PluginRec`, `PluginData` | Установленные внешние JS-плагины (статус, JSON-настройки) и их изолированное KV/коллекционное хранилище. |

---

## 3. Файловое хранилище (`$DATA_DIR`)

Помимо MySQL/MariaDB, движок хранит бинарные файлы в каталоге `-data` (по умолчанию `/var/lib/dcms/data` на проде или `./data` локально):

```text
$DATA_DIR/
├── uploads/
│   ├── foto/          # Фотографии галерей и миниатюры
│   ├── files/         # Файлы обменника и личных папок
│   ├── forum/         # Вложения форума
│   ├── mail/          # Вложения личных сообщений
│   ├── chats/         # Вложения и аватары групповых чатов
│   ├── groups/        # Аватары, обложки и файлы сообществ
│   ├── shorts/        # Готовые MP4-клипы и превью (после ffmpeg)
│   ├── stories/       # Фото и видео-истории (автоудаляются кроном через 24ч)
│   ├── gifts/         # Изображения подарков
│   └── smiles/        # Изображения смайлов
├── music/             # Аудиофайлы библиотеки /music ({id}.{ext}), читаются и /radio
├── apps/              # Собранные релизы клиентов (manifest.json, .apk, .AppImage, .exe)
├── pixel_canvas.bin   # Бинарный снимок холста Пиксель-Баттла (128×128 = 16 384 байт)
└── pixel_meta.json    # Метаданные авторов пикселей (user_id, nick, timestamp)
```
