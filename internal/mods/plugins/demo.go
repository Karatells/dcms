package plugins

import (
	"os"
	"path/filepath"

	"dcms/internal/core"
)

// installDemoPlugin создаёт готовый полнофункциональный пример плагина "hello-board"
// с бэкендом, фронтендом, стилями, настройками в админке и собственной страницей в админке.
func installDemoPlugin(m *manager) error {
	const slug = "hello-board"
	dir := m.pluginDir(slug)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}

	manifestJSON := `{
  "id": "hello-board",
  "name": "Доска объявлений (Демо-плагин)",
  "version": "1.0.0",
  "author": "DCMS Social",
  "description": "Полнофункциональный пример внешнего JS-плагина: своё API, хранилище, SSE, настройки и страница модерации в админке.",
  "permissions": ["store", "users", "sse"],
  "sse_events": ["plg_board_new"],
  "menu": [
    { "title": "Доска объявлений", "href": "/p/hello-board", "icon": "flag", "section": "media" }
  ],
  "admin_pages": [
    { "title": "Доска объявлений", "href": "/admin/p/hello-board", "icon": "flag", "desc": "Модерация объявлений и статистика демо-плагина" }
  ],
  "settings": [
    { "key": "board_title", "label": "Заголовок раздела", "type": "text", "default": "Доска объявлений" },
    { "key": "reward_balls", "label": "Награда за объявление (баллы)", "type": "number", "default": 5 },
    { "key": "max_len", "label": "Макс. длина текста", "type": "number", "default": 280 },
    { "key": "allow_posting", "label": "Разрешить публикацию пользователям", "type": "bool", "default": true }
  ]
}
`

	backendJS := `// Серверная логика плагина hello-board (выполняется в Goja без перекомпиляции)
dcms.log("Инициализация плагина hello-board");

dcms.route("GET", "/posts", function(ctx) {
  var rows = dcms.store.list("posts") || [];
  var items = rows.map(function(r) {
    var v = r.value || {};
    v.key = r.key;
    if (v.uid) v.user = dcms.users.ref(v.uid);
    return v;
  });
  return {
    title: dcms.config.get("board_title") || "Доска объявлений",
    allow_posting: !!dcms.config.get("allow_posting"),
    reward_balls: Number(dcms.config.get("reward_balls") || 0),
    items: items
  };
});

dcms.route("POST", "/posts", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  if (!dcms.config.get("allow_posting") && !ctx.isAdmin) {
    return dcms.error(403, "Публикация временно закрыта администратором");
  }
  var text = String((ctx.body && ctx.body.text) || "").trim();
  var maxLen = Number(dcms.config.get("max_len") || 280);
  if (!text || text.length > maxLen) {
    return dcms.error(400, "Текст должен быть от 1 до " + maxLen + " символов");
  }
  var key = String(dcms.now()) + "_" + String(ctx.user.id);
  var item = { uid: ctx.user.id, text: text, time: dcms.now() };
  dcms.store.set("posts", key, item);

  var reward = Number(dcms.config.get("reward_balls") || 0);
  if (reward > 0) dcms.users.addBalls(ctx.user.id, reward);

  item.key = key;
  item.user = dcms.users.ref(ctx.user.id);
  dcms.sse.publish("all", "plg_board_new", item);
  dcms.log("Новое объявление от " + ctx.user.nick);
  return { ok: true, item: item, reward: reward };
});

dcms.route("DELETE", "/posts/:key", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var key = ctx.params.key;
  var existing = dcms.store.get("posts", key);
  if (!existing) return dcms.error(404, "Объявление не найдено");
  if (!ctx.isAdmin && existing.uid !== ctx.user.id) {
    return dcms.error(403, "Недостаточно прав");
  }
  dcms.store.del("posts", key);
  return { ok: true };
});
`

	frontendJS := `// Клиентская часть плагина hello-board (ES-модуль)
import { h, api, ui, router, state, icon, fmt, bus } from '/js/core.js';

// 1. Пользовательская страница /p/hello-board
router.add('/p/hello-board', async ctx => {
  const data = await api.get('/api/p/hello-board/posts');
  ctx.title(data.title || 'Доска объявлений');
  const listEl = h('div.list');

  function renderItem(it) {
    const canDel = state.user && (state.user.level >= 3 || state.user.id === it.uid);
    return h('div.list-item',
      it.user ? ui.avatar(it.user, 36) : null,
      h('div.main',
        h('div.title', it.user ? ui.userLink(it.user) : 'Пользователь', ' ', h('span.small.muted', fmt.ago(it.time))),
        h('div.text', it.text),
      ),
      canDel ? h('button.btn.sm.ghost', {
        type: 'button', title: 'Удалить',
        onclick: async () => {
          await api.del('/api/p/hello-board/posts/' + encodeURIComponent(it.key));
          router.render();
        },
      }, icon('trash', 15)) : null,
    );
  }

  function renderList(items) {
    if (!items || !items.length) {
      listEl.replaceChildren(ui.empty('Объявлений пока нет. Будьте первым!', 'flag'));
      return;
    }
    listEl.replaceChildren(...items.map(renderItem));
  }
  renderList(data.items);

  const inp = h('input.input', { placeholder: 'Напишите объявление…', maxlength: 280 });
  const form = state.user && data.allow_posting ? h('form.card.pad.row', {
    onsubmit: async e => {
      e.preventDefault();
      const text = inp.value.trim();
      if (!text) return;
      const r = await api.post('/api/p/hello-board/posts', { text });
      inp.value = '';
      ui.ok(r.reward > 0 ? 'Опубликовано! +' + r.reward + ' б.' : 'Опубликовано!');
      router.render();
    },
  }, h('div.grow', inp), h('button.btn.primary', { type: 'submit' }, 'Опубликовать')) : null;

  const off = bus.on('sse:plg_board_new', it => {
    if (it && it.key) router.render();
  });
  ctx.onLeave(() => off && off());

  return [
    ui.pageHead(data.title || 'Доска объявлений',
      data.reward_balls > 0 ? h('span.badge.ok', '+' + data.reward_balls + ' б. за пост') : null,
    ),
    form,
    h('div.card', h('div.card-title', icon('flag', 17), 'Свежие объявления'), listEl),
  ];
});

// 2. Собственная страница плагина в админке (/admin/p/hello-board)
router.add('/admin/p/hello-board', async ctx => {
  ctx.title('Админка: Доска объявлений');
  const data = await api.get('/api/p/hello-board/posts');
  const rows = data.items || [];
  return [
    ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { href: '/admin/plugins', title: 'Плагины' }, { title: 'Доска объявлений' }]),
    ui.pageHead('Модерация: Доска объявлений',
      ui.btn('Настройки плагина', { small: true, href: '/admin/plugins' }),
      ui.btn('Открыть раздел', { small: true, kind: 'primary', href: '/p/hello-board' }),
    ),
    h('div.stat-grid',
      h('div.stat-card', h('div.stat-val', fmt.num(rows.length)), h('div.stat-lbl', 'Всего объявлений')),
      h('div.stat-card', h('div.stat-val', data.allow_posting ? 'Открыта' : 'Закрыта'), h('div.stat-lbl', 'Публикация')),
      h('div.stat-card', h('div.stat-val', String(data.reward_balls)), h('div.stat-lbl', 'Награда (баллы)')),
    ),
    h('div.card',
      h('div.card-title', icon('shield', 17), 'Все объявления'),
      rows.length ? h('div.list', rows.map(it => h('div.list-item',
        h('div.main',
          h('div.title', it.user ? ui.userLink(it.user) : 'ID ' + it.uid, ' · ', h('span.small.muted', fmt.ago(it.time))),
          h('div.text', it.text),
        ),
        h('button.btn.sm.danger', {
          type: 'button',
          onclick: async () => {
            await api.del('/api/p/hello-board/posts/' + encodeURIComponent(it.key));
            ui.ok('Удалено');
            router.render();
          },
        }, 'Удалить'),
      ))) : ui.empty('Объявлений нет'),
    ),
  ];
}, { auth: true, access: 'adm_panel_show' });
`

	styleCSS := `/* Стили демо-плагина hello-board (наследуют токены app.css) */`

	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(manifestJSON), 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "backend.js"), []byte(backendJS), 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "frontend.js"), []byte(frontendJS), 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "style.css"), []byte(styleCSS), 0o644); err != nil {
		return err
	}

	now := core.Now()
	if rec, ok := pluginsT.OneBy("slug", slug); ok {
		pluginsT.Update(rec.ID, func(r *PluginRec) { r.Enabled = true; r.UpdatedAt = now })
	} else {
		pluginsT.Insert(&PluginRec{Slug: slug, Enabled: true, ConfigJSON: "{}", InstalledAt: now, UpdatedAt: now})
	}
	return m.startPlugin(slug)
}
