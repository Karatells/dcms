# 07. Нативные клиенты (`clients/`) и деплой (`deploy/`)

DCMS Social поставляется не только как веб-приложение (PWA), но и с готовыми **нативными клиентами** под Android, Linux и Windows, а также полностью автоматизированной системой установки и обновления сервера.

---

## 1. Нативные клиенты (`clients/`)

### 1.1. Android-приложение (`clients/android/`)
- **Стек**: Kotlin, AndroidX, Gradle 8.5, WebView с нативным JS-мостом `window.dcmsNative`.
- **Ключевые возможности**:
  - **Экран ввода сервера / привязки к домену** (предзаполняется при сборке через `deploy/build-clients.sh`).
  - **Аппаратная 2FA (`AndroidKeyStore`)**: генерация пары ключей ECDSA P-256 в защищённом хранилище устройства, подтверждение входов с Number Matching (`internal/mods/account/mfa_app.go`).
  - **Нативный захват видео для Clip Studio**: `MediaStore.ACTION_VIDEO_CAPTURE` fallback для съёмки 60-сек. историй даже на серверах с самоподписанным TLS.
  - **Автообновление APK**: проверяет `GET /api/apps/check`, сверяет **SHA-256** скачанного файла и запускает установку через `FileProvider`.
- **Важно при сборке на ARM64 Linux**: на серверах `aarch64` используется системный `/usr/bin/aapt2` (из пакета Debian/Ubuntu `aapt`), так как стандартный `aapt2` из Android SDK собран под `x86_64`. Скрипт `deploy/build-clients.sh` настраивает это автоматически.

### 1.2. Desktop-приложение (`clients/desktop/`)
- **Стек**: Electron + `electron-builder`.
- **Файлы**: `src/main.js`, `src/preload.js` (пробрасывает `window.dcmsNative`), `src/offline.html`, `config.json`, `package.json`.
- **Сборка**:
  - **Linux**: `AppImage` / `.deb` для `x64` и `arm64`.
  - **Windows**: `x64` portable/installer (с `"signAndEditExecutable": false`, что позволяет собирать Windows-версию прямо на Linux ARM64 без Wine!).
- **Автообновление**: скачивает новую сборку в папку «Загрузки» с индикатором прогресса и проверкой SHA-256.

### 1.3. Сборка клиентов на сервере (`deploy/build-clients.sh`)
Скрипт автоматически устанавливает зависимости (Node.js 20, JDK 17, Gradle 8.5, Android SDK, `aapt`), компилирует Android APK и Desktop-сборки, считает SHA-256, складывает готовые файлы и `manifest.json` в `$DATA_DIR/apps/`, после чего они мгновенно появляются на странице `/apps` и в системе автообновлений.

---

## 2. Установка и управление сервером (`deploy/dcms.sh`)

Скрипт [`deploy/dcms.sh`](../deploy/dcms.sh) — единый инструмент развёртывания и администрирования на Linux (Ubuntu / Debian):

### Архитектура продакшен-развёртывания
- **Go-бинарник** (`/usr/local/bin/dcms`) работает как `systemd`-сервис `dcms.service` и слушает только `127.0.0.1:8080` (`DCMS_TRUST_PROXY=1`).
- **Nginx** всегда работает в роли reverse-proxy на портах `80` / `443` перед `127.0.0.1:8080`, с корректными настройками для больших загрузок (`client_max_body_size`), SSE и живых аудиопотоков (`proxy_buffering off` / `X-Accel-Buffering: no`).
- **MariaDB** хранит все 131 таблицу в `utf8mb4_unicode_ci`.
- **FFmpeg** используется для клипов (`/shorts`), видео-историй (`/stories`) и онлайн-радио (`/radio`).
- **Данные** хранятся в `/var/lib/dcms/data`, конфиг окружения — в `/etc/dcms/dcms.env`.

### Основные команды управления на сервере

| Команда | Назначение |
| :--- | :--- |
| `sudo dcms-update` | Подтягивает свежий код из Git, пересобирает Go-бинарник (со встроенным `web/`) и перезапускает `dcms.service`. |
| `sudo dcms domain <example.com>` | Переводит сервер с доступа по IP (порт 80) на домен с автоматическим выпуском и автопродлением сертификата **Let's Encrypt (TLS)** и 301-редиректом с IP на домен. |
| `sudo dcms migrate-proxy` | Мигрирует старую установку (где Go слушал порт 80 напрямую) на схему `nginx → 127.0.0.1:8080`. |
| `sudo journalctl -u dcms -f` | Просмотр логов сервера в реальном времени. |
| `sudo systemctl restart dcms` | Перезапуск движка. |

---

## 3. Переменные окружения продакшена (`/etc/dcms/dcms.env`)

| Переменная | Пример значения | Описание |
| :--- | :--- | :--- |
| `DCMS_ADDR` | `127.0.0.1:8080` | Адрес прослушивания HTTP-сервера |
| `DCMS_DATA` | `/var/lib/dcms/data` | Каталог загруженных файлов, музыки, холста и клиентов |
| `DCMS_DSN` | `dcms:PASS@tcp(127.0.0.1:3306)/dcms?charset=utf8mb4` | Строка подключения к MariaDB/MySQL |
| `DCMS_TRUST_PROXY` | `1` | Доверять заголовкам `X-Forwarded-For` / `X-Forwarded-Proto` от nginx |
| `DCMS_WEB` | *(пусто)* | Если задать путь, статика берётся с диска вместо встроенного `embed.FS` |
