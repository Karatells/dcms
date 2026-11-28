// Расширенные инструменты администрирования:
// Промокоды, Техработы и Глобальный баннер, Детектор клонов, Антиспам и сессии, Диск и очистка, Живой монитор.
import { h, api, ui, router, icon, fmt } from '../core.js';

const crumbs = title => ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { title }]);

// ───────── 1. Промокоды (/admin/promos)
router.add('/admin/promos', async ctx => {
  ctx.title('Промокоды');
  const d = await api.get('/api/admin/promos');
  const items = d.items || [];

  const codeIn = h('input.input', { placeholder: 'Например: VIP2026', maxlength: 32, style: 'text-transform:uppercase' });
  const kindSel = h('select.input',
    h('option', { value: 'money' }, 'Монеты'),
    h('option', { value: 'balls' }, 'Баллы'),
    h('option', { value: 'vip_days' }, 'Дни VIP-подписки'),
  );
  const valIn = h('input.input', { type: 'number', min: 1, value: '10', placeholder: 'Количество' });
  const maxIn = h('input.input', { type: 'number', min: 0, value: '50', placeholder: '0 = безлимит' });
  const ttlIn = h('input.input', { type: 'number', min: 0, value: '30', placeholder: '0 = бессрочно' });
  const noteIn = h('input.input', { placeholder: 'Комментарий (для себя)', maxlength: 100 });

  const kindLabel = k => k === 'money' ? 'монет' : k === 'balls' ? 'баллов' : 'дн. VIP';

  return [
    crumbs('Промокоды'),
    ui.pageHead('Промокоды'),
    h('div.card',
      h('div.card-title', icon('gift', 17), 'Создать промокод'),
      h('div.card-body.stack',
        h('div.grid.c3',
          h('div.field', h('label', 'Код'), codeIn),
          h('div.field', h('label', 'Награда'), kindSel),
          h('div.field', h('label', 'Размер'), valIn),
        ),
        h('div.grid.c3',
          h('div.field', h('label', 'Лимит активаций (0=∞)'), maxIn),
          h('div.field', h('label', 'Срок в днях (0=∞)'), ttlIn),
          h('div.field', h('label', 'Заметка'), noteIn),
        ),
        h('div.row', ui.btn('Создать промокод', {
          ic: 'plus', kind: 'primary',
          onclick: async () => {
            await api.post('/api/admin/promos', {
              code: codeIn.value.trim(),
              kind: kindSel.value,
              value: +valIn.value,
              max_uses: +maxIn.value,
              days_ttl: +ttlIn.value,
              note: noteIn.value.trim(),
            });
            ui.ok('Промокод создан');
            router.render();
          },
        })),
      ),
    ),
    h('div.card',
      h('div.card-title', icon('list', 17), `Активные промокоды (${items.length})`),
      items.length ? h('div.list', items.map(p => h('div.list-item',
        h('div.main',
          h('div.row', { style: 'gap:6px' },
            h('code.bb-mono', { style: 'font-weight:700;font-size:.95rem' }, p.code),
            h('span.badge.ok', `+${p.value} ${kindLabel(p.kind)}`),
            h('span.badge', `${p.used_count} / ${p.max_uses || '∞'}`),
          ),
          h('div.meta', p.note ? p.note + ' · ' : '', p.expires_at ? 'до ' + fmt.datetime(p.expires_at) : 'бессрочно'),
        ),
        ui.btn('', {
          small: true, kind: 'danger', ic: 'trash', title: 'Удалить',
          onclick: async () => {
            if (!(await ui.confirm('Удалить промокод ' + p.code + '?', { danger: true }))) return;
            await api.del('/api/admin/promos/' + p.id);
            router.render();
          },
        }),
      ))) : ui.empty('Промокодов пока нет', 'gift'),
    ),
  ];
}, { auth: true, access: 'adm_set_sys' });

// ───────── 2. Режим техработ и Глобальный баннер (/admin/maintenance)
router.add('/admin/maintenance', async ctx => {
  ctx.title('Техработы и баннер');
  const d = await api.get('/api/admin/maintenance-banner');

  const mOn = h('input', { type: 'checkbox', checked: !!d.maintenance_mode });
  const mMsg = h('textarea.input', { rows: 3, value: d.maintenance_msg || '' });
  const mUntil = h('input.input', { value: d.maintenance_until || '', placeholder: 'Например: сегодня в 18:00 МСК' });

  const bOn = h('input', { type: 'checkbox', checked: !!d.banner_enabled });
  const bText = h('input.input', { value: d.banner_text || '', placeholder: 'Текст объявления вверху сайта…', maxlength: 200 });
  const bLink = h('input.input', { value: d.banner_link || '', placeholder: '/news или /arena (необязательно)', maxlength: 200 });
  const bKind = h('select.input',
    ...[['info', 'Синий (информация)'], ['ok', 'Зелёный (акция / новость)'], ['warn', 'Жёлтый (предупреждение)'], ['danger', 'Красный (срочно)']].map(
      ([v, l]) => h('option', { value: v, selected: d.banner_kind === v }, l),
    ),
  );
  const bBump = h('input', { type: 'checkbox', checked: false });

  const save = async () => {
    await api.put('/api/admin/maintenance-banner', {
      maintenance_mode: mOn.checked,
      maintenance_msg: mMsg.value,
      maintenance_until: mUntil.value,
      banner_enabled: bOn.checked,
      banner_text: bText.value,
      banner_link: bLink.value,
      banner_kind: bKind.value,
      bump_banner: bBump.checked,
    });
    ui.ok('Сохранено! Обновите страницу (F5) для проверки баннера.');
    router.render();
  };

  return [
    crumbs('Техработы и баннер'),
    ui.pageHead('Режим техработ и глобальный баннер'),
    h('div.card',
      h('div.card-title', icon('shield', 17), '🛠️ Режим технических работ'),
      h('div.card-body.stack',
        h('label.check', mOn, h('b', 'Включить режим техработ'), h('span.small.muted', '(обычные пользователи увидят заглушку, администраторы продолжат работу)')),
        h('div.field', h('label', 'Сообщение пользователям'), mMsg),
        h('div.field', h('label', 'Ориентировочное время окончания'), mUntil),
      ),
    ),
    h('div.card',
      h('div.card-title', icon('bell', 17), '📢 Глобальный баннер под шапкой сайта'),
      h('div.card-body.stack',
        h('label.check', bOn, h('b', 'Показывать баннер всем пользователям')),
        h('div.field', h('label', 'Текст баннера'), bText),
        h('div.grid.c2',
          h('div.field', h('label', 'Ссылка при клике (необязательно)'), bLink),
          h('div.field', h('label', 'Стиль баннера'), bKind),
        ),
        h('label.check', bBump, h('span.small', 'Показать повторно тем, кто уже закрывал предыдущий баннер')),
      ),
    ),
    h('div.row', ui.btn('Сохранить изменения', { ic: 'check', kind: 'primary', onclick: save })),
  ];
}, { auth: true, access: 'adm_set_sys' });

// ───────── 3. Детектор мультиаккаунтов (клонов) (/admin/collisions)
router.add('/admin/collisions', async ctx => {
  ctx.title('Детектор мультиаккаунтов');
  const d = await api.get('/api/admin/collisions');
  const ipGroups = d.ip_groups || [];
  const logged = d.logged || [];

  return [
    crumbs('Детектор клонов'),
    ui.pageHead('Детектор мультиаккаунтов (клонов)'),
    h('div.card',
      h('div.card-title', icon('users', 17), `Совпадения по IP-адресу (${ipGroups.length})`),
      ipGroups.length ? h('div.list', ipGroups.map(g => h('div.list-item', { style: 'flex-direction:column;align-items:flex-start;gap:6px' },
        h('div.row', h('code.bb-mono', g.ip), h('span.badge.warn', `${g.count} аккаунта`)),
        h('div.row', ...g.users.map(u => h('span.chip', ui.avatar(u, 22), ui.userLink(u)))),
      ))) : ui.empty('Совпадений по IP не найдено', 'check'),
    ),
    h('div.card',
      h('div.card-title', icon('shield', 17), `Зафиксированные пересечения (${logged.length})`),
      logged.length ? h('div.list', logged.map(c => h('div.list-item',
        h('div.main', ui.userLink(c.u1), ' ↔ ', ui.userLink(c.u2)),
        h('span.badge', c.type || 'ip/ua'),
      ))) : ui.empty('Записей в журнале пересечений пока нет', 'check'),
    ),
  ];
}, { auth: true, access: 'adm_panel_show' });

// ───────── 4. Антиспам и контроль сессий (/admin/security)
router.add('/admin/security', async ctx => {
  ctx.title('Антиспам и сессии');
  const d = await api.get('/api/admin/security');
  const sessions = d.sessions || [];

  const amCb = h('input', { type: 'checkbox', checked: !!d.antimat });
  const adCb = h('input', { type: 'checkbox', checked: !!d.antidos });
  const wordsIn = h('textarea.input', { rows: 4, value: d.antispam_words || '', placeholder: 'Запрещённые слова или домены (через запятую или с новой строки)…' });

  return [
    crumbs('Антиспам и сессии'),
    ui.pageHead('Безопасность: антиспам и активные сессии'),
    h('div.card',
      h('div.card-title', icon('shield', 17), 'Фильтры и антиспам'),
      h('div.card-body.stack',
        h('label.check', amCb, h('b', 'Включить фильтр нецензурных слов (Антимат)')),
        h('label.check', adCb, h('b', 'Включить защиту от флуда (Антидос)')),
        h('div.field', h('label', 'Дополнительный стоп-лист слов / ссылок'), wordsIn),
        h('div.row', ui.btn('Сохранить фильтры', {
          ic: 'check', kind: 'primary',
          onclick: async () => {
            await api.put('/api/admin/security', { antimat: amCb.checked, antidos: adCb.checked, antispam_words: wordsIn.value });
            ui.ok('Настройки безопасности сохранены');
          },
        })),
      ),
    ),
    h('div.card',
      h('div.card-title', icon('key', 17), `Активные сессии (${d.total_sessions || sessions.length})`),
      sessions.length ? h('div.list', sessions.map(s => h('div.list-item',
        s.user ? ui.avatar(s.user, 34) : null,
        h('div.main',
          h('div.title', s.user ? ui.userLink(s.user) : 'Пользователь', ' ', h('code.bb-mono', s.ip || '')),
          h('div.meta', (s.ua || '').slice(0, 70), ' · ', fmt.ago(s.last)),
        ),
        ui.btn('Завершить', {
          small: true, kind: 'danger',
          onclick: async () => {
            await api.del('/api/admin/sessions/' + s.id);
            ui.ok('Сессия завершена');
            router.render();
          },
        }),
      ))) : ui.empty('Сессий нет'),
    ),
  ];
}, { auth: true, access: 'adm_set_sys' });

// ───────── 5. Менеджер диска и очистки (/admin/storage)
router.add('/admin/storage', async ctx => {
  ctx.title('Диск и очистка');
  const d = await api.get('/api/admin/storage');
  const dirs = d.dirs || [];

  return [
    crumbs('Диск и очистка'),
    ui.pageHead('Диск, база данных и очистка', ui.btn('Очистить мусор', {
      ic: 'trash', kind: 'primary', small: true,
      onclick: async () => {
        if (!(await ui.confirm('Удалить старых гостей, суточные визиты и неактивные сессии старше 90 дней?'))) return;
        const r = await api.post('/api/admin/storage/clean');
        ui.ok(`Очищено: гостей ${r.guests}, визитов ${r.visits}, сессий ${r.sessions}`);
        router.render();
      },
    })),
    h('div.stat-grid',
      h('div.stat-card', h('div.stat-val', fmt.size(d.total_disk || 0)), h('div.stat-lbl', 'Файлы на диске')),
      h('div.stat-card', h('div.stat-val', fmt.size(d.db_bytes || 0)), h('div.stat-lbl', `База данных (${d.db_tables || 0} табл.)`)),
      h('div.stat-card', h('div.stat-val', fmt.num((d.old_guests || 0) + (d.old_visits || 0) + (d.old_sessions || 0))), h('div.stat-lbl', 'Записей к очистке')),
    ),
    h('div.card',
      h('div.card-title', icon('database', 17), 'Использование диска по разделам'),
      h('div.list', dirs.map(x => h('div.list-item',
        h('div.main', h('div.title', x.label), h('div.meta', `Файлов: ${fmt.num(x.files)}`)),
        h('span.badge.primary', fmt.size(x.bytes || 0)),
      ))),
    ),
  ];
}, { auth: true, access: 'adm_set_sys' });

// ───────── 6. Живой монитор сервера (/admin/monitor)
router.add('/admin/monitor', async ctx => {
  ctx.title('Живой монитор сервера');
  const box = h('div.stack');
  let timer = null;

  const fmtUp = sec => {
    const d = Math.floor(sec / 86400), hh = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return (d ? d + 'д ' : '') + hh + 'ч ' + m + 'м';
  };

  async function load() {
    try {
      const m = await api.get('/api/admin/monitor', null, { silent: true });
      const users = m.online_users || [];
      box.replaceChildren(
        h('div.stat-grid',
          h('div.stat-card', h('div.stat-val.ok', fmt.num(m.online_count)), h('div.stat-lbl', `Онлайн (+${m.guests_online} гостей)`)),
          h('div.stat-card', h('div.stat-val', fmt.num(m.sse_all)), h('div.stat-lbl', `SSE (🎨 ${m.sse_pixel} · 📻 ${m.sse_radio})`)),
          h('div.stat-card', h('div.stat-val', fmt.size(m.heap_alloc)), h('div.stat-lbl', `RAM Heap / ${fmt.size(m.total_sys)}`)),
          h('div.stat-card', h('div.stat-val', fmt.num(m.goroutines)), h('div.stat-lbl', `Горутины (${m.cpus} CPU)`)),
          h('div.stat-card', h('div.stat-val', fmtUp(m.uptime_sec || 0)), h('div.stat-lbl', m.go_version || 'Uptime')),
        ),
        h('div.card',
          h('div.card-title', icon('users', 17), `Кто сейчас онлайн и где (${users.length})`),
          users.length ? h('div.list', users.map(x => h('div.list-item',
            ui.avatar(x.user, 32),
            h('div.main', ui.userLink(x.user), h('div.meta', x.url || '/')),
            h('span.small.muted', fmt.ago(x.last)),
          ))) : ui.empty('Сейчас никого нет онлайн'),
        ),
      );
    } catch {}
  }

  await load();
  timer = setInterval(load, 4000);
  ctx.onLeave(() => clearInterval(timer));

  return [
    crumbs('Живой монитор'),
    ui.pageHead('Живой монитор сервера', h('span.badge.ok', 'Обновляется каждые 4 с')),
    box,
  ];
}, { auth: true, access: 'adm_info' });
