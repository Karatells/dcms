# 06. Модульная система и руководство по разработке и улучшению движка

DCMS Social спроектирован так, чтобы любую новую функцию (игру, раздел, сервис, виджет) можно было добавить **максимально изолированно**, не ломая существующий код. Ниже приведено полное пошаговое руководство.

---

## 1. Как создать новый модуль с нуля (пошагово)

Допустим, мы создаём модуль `polls` (глобальные опросы).

### Шаг 1. Бэкенд-пакет (`internal/mods/polls/polls.go`)

```go
package polls

import (
	"dcms/internal/core"
	"dcms/internal/store"
)

type Poll struct {
	store.Base
	IDUser  int64  `json:"id_user"`
	Title   string `json:"title"`
	Created int64  `json:"created"`
}

var pollsT *store.Table[Poll, *Poll]

func Register(a *core.App) {
	// 1. Регистрируем таблицу (обязательно уникальное имя!)
	pollsT = store.NewTable[Poll](a.DB, "site_polls").
		Index("user", func(p *Poll) string { return store.I(p.IDUser) })

	// 2. Очистка при удалении пользователя
	a.OnUserDelete(func(uid int64) {
		pollsT.DeleteBy("user", store.I(uid))
	})

	// 3. HTTP-маршруты
	a.GET("/api/polls", func(c *core.Ctx) error {
		items := pollsT.All()
		return c.JSON(map[string]any{"items": items})
	})

	a.POST("/api/polls", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		var in struct {
			Title string `json:"title"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		p := Poll{IDUser: me.ID, Title: in.Title, Created: core.Now()}
		pollsT.Insert(&p)
		// Пример SSE-события всем подписчикам темы "polls"
		a.Hub.Publish("polls", "poll_new", p)
		return c.JSON(map[string]any{"item": p})
	}, core.Auth)
}
```

### Шаг 2. Регистрация модуля в [`main.go`](../main.go)

1. Добавьте импорт `"dcms/internal/mods/polls"`.
2. Добавьте `polls.Register` в срез регистрации в `main()` (до `a.Start()`).

### Шаг 3. (Если нужны SSE-события) Добавьте имя события в [`web/js/core.js`](../web/js/core.js)

Найдите массив `EventSource` (~строка 889) и добавьте новое имя события (например, `'poll_new'`):
```js
['notify', ..., 'radio_chat', 'poll_new'].forEach(ev => es.addEventListener(...));
```
> **Если пропустить этот шаг**, сервер будет отправлять SSE-событие, но браузер его проигнорирует!

### Шаг 4. (Если нужен доступ без авторизации при `guest_select=1`)

Добавьте префикс маршрута в белый список в [`internal/core/auth.go`](../internal/core/auth.go) (`banGate`, ~строка 195). Это критично для публичных потоков, вебхуков и внешних плееров (как `/api/radio/stream.mp3`).

### Шаг 5. Страница фронтенда (`web/js/pages/polls.js` и `web/css/polls.css`)

```js
import { h, api, ui, router, state, icon, fmt, events } from '../core.js';

if (!document.querySelector('link[href="/css/polls.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/polls.css' }));
}

router.add('/polls', async ctx => {
  ctx.title('Опросы');
  const d = await api.get('/api/polls');
  const list = h('div.list');

  const unsub = events.join('polls', (ev, data) => {
    if (ev === 'poll_new') list.prepend(h('div.list-item', data.title));
  });
  ctx.onLeave(() => unsub());

  // ВАЖНО: всегда возвращайте DOM-узел или массив узлов!
  return [
    ui.pageHead('Опросы'),
    h('div.card', h('div.card-title', icon('bar-chart', 17), 'Активные'), list),
  ];
});
```

### Шаг 6. Подключение страницы в манифест и навигацию

1. Добавьте `'polls'` в [`web/js/pages/manifest.js`](../web/js/pages/manifest.js).
2. Добавьте ссылку в сайдбар [`web/js/app.js`](../web/js/app.js) (`drawSide()`) и добавьте `'/polls'` в `seenUrls`, чтобы не было дублирования с `/api/menu`.

---

## 2. Все точки расширения ядра (`core.App`)

| Метод ядра | Назначение |
| :--- | :--- |
| `a.OnUserDelete(fn)` | Удаляет данные пользователя в модуле при вызове `a.DeleteUser(uid)`. |
| `a.Counter(key, fn)` | Добавляет живой счётчик в `/api/counters` и `/api/menu`. |
| `a.ProfileStat(fn)` | Добавляет карточку/счётчик модуля на страницу профиля `/id<N>`. |
| `a.Describer(typ, fn)` | Позволяет лентам, уведомлениям, закладкам и жалобам отображать объекты модуля. |
| `a.HomeBlock(key, fn)` | Встраивает виджет модуля на главную страницу (`/`). |
| `a.Cron(name, every, fn)` | Запускает фоновую периодическую задачу с защитой от паник. |
| `core.GuardTopic(prefix, fn)` | Защищает приватные SSE-темы от несанкционированной подписки. |
| `a.Notify(from, to, type, objID, ...)` | Создаёт уведомление в БД и пушит SSE `notify` получателю. |
| `a.AddTape(...)` / `a.AddDiscussion(...)` | Добавляет запись в ленту друзей / список обсуждений. |
| `a.UploadDir("mod", ...)` | Возвращает и создаёт каталог `$DATA_DIR/uploads/mod/...`. |

---

## 3. Частые ошибки («грабли») и как их избежать

1. **`panic: store: duplicate table <name>`**
   - Нельзя вызывать `store.NewTable` с именем таблицы, уже зарегистрированной другим модулем. Вместо этого экспортируйте из модуля-владельца функции чтения (например, `music.AllTracks()`, `music.GetTrack(id)`).
2. **`ctx.mount is not a function`**
   - В роутере DCMS нет `ctx.mount()`. Обработчик `router.add(path, async ctx => ...)` должен **вернуть** (`return`) DOM-элемент или массив DOM-элементов.
3. **`fmt.time is not a function`**
   - В `web/js/core.js` для форматирования времени используются `fmt.ago(ts)`, `fmt.datetime(ts)`, `fmt.date(ts)` или компонент `ui.time(ts)`.
4. **Не приходят SSE-события**
   - Проверьте, что имя события добавлено в массив `EventSource` в `web/js/core.js` и что страница подписалась на нужную тему через `events.join(topic, fn)`.
   - Не забывайте вызывать функцию отписки в `ctx.onLeave(...)` (а также чистить `setInterval`, `requestAnimationFrame` и `<audio>`).
5. **Сломанные отступы или «голые» инпуты**
   - В `app.css` у `.card` нет padding — используйте `.card.pad` или `.card` + `.card-body`. Всем `<input>`/`<select>`/`<textarea>` обязательно нужен класс `.input`.
6. **Буферизация потоков за nginx**
   - Для любых SSE или живых HTTP-потоков (как `/api/radio/stream.mp3`) обязательно выставляйте заголовок `X-Accel-Buffering: no`.
7. **Разработка фронтенда без пересборки Go**
   - Запускайте сервер с `-web ./web` (`go run . -web ./web`), тогда изменения в `web/` подхватываются простым обновлением страницы в браузере (F5).

---

## 4. Чек-лист перед коммитом и релизом

Перед каждым коммитом обязательно выполняйте полную проверку:

```bash
# 1. Статический анализ и компиляция Go
go vet ./...
go build -o /tmp/dcms-check . && rm -f /tmp/dcms-check

# 2. Юнит-тесты (если правили store/captcha/mfa)
go test ./...

# 3. Проверка синтаксиса изменённых JS-модулей
node --check web/js/core.js
node --check web/js/app.js
node --check web/js/pages/<изменённый_файл>.js
```
