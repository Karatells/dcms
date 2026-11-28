// Система тикетов техподдержки: пользовательская (/support, /support/:id)
// и панель персонала (/admin/support) с маршрутизацией L1 → L2 → L3 и внутренними заметками.
import { h, api, ui, router, state, icon, fmt } from '../core.js';

const CATS = {
  general: 'Общий вопрос',
  bug: 'Ошибка / Баг',
  account: 'Аккаунт и доступ',
  payment: 'Монеты / VIP',
  report: 'Жалоба',
};

const STATUS_BADGE = st => {
  if (st === 'open') return h('span.badge.warn', 'Открыт');
  if (st === 'answered') return h('span.badge.ok', 'Есть ответ');
  return h('span.badge', 'Закрыт');
};

// ───────── Пользователь: список своих обращений + создание нового тикета
router.add('/support', async ctx => {
  ctx.title('Техподдержка');
  const d = await api.get('/api/support/tickets');
  const items = d.items || [];

  const subjIn = h('input.input', { placeholder: 'Кратко опишите суть вопроса', maxlength: 120 });
  const catSel = h('select.input', ...Object.entries(CATS).map(([k, v]) => h('option', { value: k }, v)));
  const ed = ui.bbEditor({ rows: 5, maxlength: 4000, placeholder: 'Подробно опишите вашу проблему или вопрос (можно использовать BB-коды)…' });

  const formCard = h('details.card', items.length === 0 ? { open: true } : null,
    h('summary.card-title', { style: 'cursor:pointer;list-style:none' }, icon('plus', 17), 'Создать новое обращение'),
    h('div.card-body.stack',
      h('div.grid.c2',
        h('div.field', h('label', 'Тема обращения'), subjIn),
        h('div.field', h('label', 'Категория'), catSel),
      ),
      h('div.field', h('label', 'Сообщение'), ed.el),
      h('div.row', ui.btn('Отправить в техподдержку', {
        ic: 'send', kind: 'primary',
        onclick: async () => {
          const subject = subjIn.value.trim();
          const text = ed.value.trim();
          if (!subject || !text) { ui.toast('Заполните тему и текст обращения', 'error'); return; }
          const r = await api.post('/api/support/tickets', { subject, category: catSel.value, text });
          ui.ok('Обращение #' + r.ticket.id + ' создано и направлено в техподдержку!');
          router.go('/support/' + r.ticket.id);
        },
      })),
    ),
  );

  const listEl = items.length
    ? h('div.list', items.map(t => h('a.list-item', { href: '/support/' + t.id },
      h('div.main',
        h('div.row', { style: 'gap:6px' }, h('b', `#${t.id} ${t.subject}`), STATUS_BADGE(t.status)),
        h('div.meta', CATS[t.category] || t.category, ' · отдел: ', t.target_group_name || 'Техподдержка', ' · сообщений: ', String(t.messages), ' · ', fmt.ago(t.updated)),
      ),
      icon('chevron-right', 16),
    )))
    : ui.empty('У вас пока нет обращений в техподдержку', 'message-circle');

  return [
    ui.pageHead('Техподдержка',
      d.is_staff ? ui.btn('Панель сотрудника', { small: true, kind: 'primary', href: '/admin/support' }) : null,
    ),
    formCard,
    h('div.card', h('div.card-title', icon('message-circle', 17), 'Мои обращения'), listEl),
  ];
}, { auth: true });

// ───────── Просмотр и переписка по тикету (/support/:id и /admin/support/:id)
async function renderTicketPage(ctx, fromAdmin = false) {
  const tid = +ctx.params.id;
  const d = await api.get('/api/support/tickets/' + tid);
  const t = d.ticket;
  const msgs = d.messages || [];
  const isStaff = !!d.is_staff;
  const depts = d.departments || [];
  ctx.title(`Тикет #${t.id}: ${t.subject}`);

  const msgNodes = msgs.map(m => {
    const htmlBox = h('div.text', { style: 'margin-top:4px' });
    htmlBox.innerHTML = m.html || '';
    const bgStyle = m.is_internal
      ? 'background:color-mix(in srgb, var(--warn) 12%, var(--bg-card));border-left:3px solid var(--warn)'
      : (m.is_staff ? 'background:var(--accent-soft)' : '');
    return h('div.post', { style: bgStyle },
      ui.avatar(m.user, 38),
      h('div.post-main',
        h('div.post-head',
          ui.userLink(m.user),
          m.is_internal ? h('span.badge.warn', '🔒 Только для персонала') : (m.is_staff ? h('span.badge.primary', m.user?.group || 'Техподдержка') : null),
          h('span.grow'),
          ui.time(m.time),
        ),
        htmlBox,
      ),
    );
  });

  const ed = ui.bbEditor({ rows: 4, maxlength: 4000, placeholder: isStaff ? 'Ответ пользователю (или внутренняя заметка)…' : 'Дополнить обращение…' });
  const internalCb = h('input', { type: 'checkbox' });
  const canReply = t.status !== 'closed' || isStaff;

  const setStatus = async status => {
    await api.post(`/api/support/tickets/${t.id}/status`, { status });
    ui.ok('Статус тикета обновлён');
    router.render();
  };

  const actions = [];
  if (t.status !== 'closed') {
    actions.push(ui.btn('Закрыть тикет', { small: true, kind: 'danger', onclick: () => setStatus('closed') }));
  } else if (isStaff) {
    actions.push(ui.btn('Открыть снова', { small: true, onclick: () => setStatus('open') }));
  }

  // Блок передачи тикета в другой отдел (L1 → Модераторы разделов → Старшая администрация)
  let transferCard = null;
  if (isStaff && depts.length > 0) {
    const grouped = new Map();
    for (const dp of depts) {
      if (dp.id === t.target_group) continue;
      if (!grouped.has(dp.tier)) grouped.set(dp.tier, []);
      grouped.get(dp.tier).push(dp);
    }
    const deptSel = h('select.input', ...[...grouped.entries()].map(([tier, list]) =>
      h('optgroup', { label: tier }, ...list.map(dp => h('option', { value: dp.id }, dp.name))),
    ));
    const noteIn = h('input.input', { placeholder: 'Комментарий для коллег (не виден пользователю)…', maxlength: 500 });
    transferCard = h('details.card',
      h('summary.card-title', { style: 'cursor:pointer;list-style:none' }, icon('send', 16), '🔀 Передать тикет в другой отдел (эскалация)'),
      h('div.card-body.stack',
        h('div.small.muted', 'Сейчас тикет в отделе: ', h('b', t.target_group_name || 'Техподдержка'), '. Вы можете передать его профильному модератору раздела или старшей администрации.'),
        h('div.grid.c2',
          h('div.field', h('label', 'Куда передать'), deptSel),
          h('div.field', h('label', 'Служебный комментарий'), noteIn),
        ),
        h('div.row', ui.btn('Передать тикет', {
          ic: 'send', kind: 'primary', small: true,
          onclick: async () => {
            const gid = +deptSel.value;
            if (!gid) return;
            const r = await api.post(`/api/support/tickets/${t.id}/transfer`, { target_group: gid, note: noteIn.value.trim() });
            ui.ok('Тикет передан в отдел «' + (r.target_group_name || '') + '»');
            router.go(fromAdmin ? '/admin/support' : '/support/' + t.id);
          },
        })),
      ),
    );
  }

  return [
    ui.breadcrumbs(fromAdmin
      ? [{ href: '/admin', title: 'Панель управления' }, { href: '/admin/support', title: 'Техподдержка' }, { title: 'Тикет #' + t.id }]
      : [{ href: '/support', title: 'Техподдержка' }, { title: 'Тикет #' + t.id }]),
    ui.pageHead(`#${t.id} ${t.subject}`, STATUS_BADGE(t.status), h('span.badge.primary', t.target_group_name || 'Техподдержка'), ...actions),
    h('div.card.pad.small.muted',
      'Автор: ', ui.userLink(t.user),
      ' · Категория: ', h('b', CATS[t.category] || t.category),
      t.assigned ? [' · Отвечал: ', ui.userLink(t.assigned)] : null,
      ' · Создан: ', fmt.datetime(t.created),
    ),
    transferCard,
    h('div.card', h('div.posts', ...msgNodes)),
    canReply
      ? h('div.card.pad.stack',
        h('div.field', h('label', isStaff ? 'Ответ сотрудника' : 'Ваш ответ'), ed.el),
        isStaff ? h('label.check', internalCb, h('span.small', '🔒 Отправить как внутреннюю заметку (видна только персоналу)')) : null,
        h('div.row', ui.btn('Отправить', {
          ic: 'send', kind: 'primary',
          onclick: async () => {
            const text = ed.value.trim();
            if (!text) { ui.toast('Введите текст сообщения', 'error'); return; }
            await api.post(`/api/support/tickets/${t.id}/reply`, { text, internal: isStaff && internalCb.checked });
            ui.ok(isStaff && internalCb.checked ? 'Внутренняя заметка добавлена' : 'Ответ отправлен');
            router.render();
          },
        })),
      )
      : h('div.card.pad.muted.small', 'Обращение закрыто. Если вопрос актуален, создайте новый тикет.'),
  ];
}

router.add('/support/:id', ctx => renderTicketPage(ctx, false), { auth: true });
router.add('/admin/support/:id', ctx => renderTicketPage(ctx, true), { auth: true });

// ───────── Панель персонала (/admin/support) — для Техподдержки, Модераторов разделов и Старшей администрации
router.add('/admin/support', async ctx => {
  ctx.title('Техподдержка — Тикеты');
  const status = ctx.query.status || 'open';
  const scope = ctx.query.scope || '';
  const d = await api.get('/api/admin/support/tickets', { status, scope });
  const cnt = d.counts || {};
  const items = d.items || [];
  const curScope = d.scope || 'mine';

  const mkUrl = (st, sc) => `/admin/support?status=${st}${sc ? '&scope=' + sc : ''}`;

  const tabs = [
    ['open', `Открытые (${cnt.open || 0})`],
    ['answered', `Отвеченные (${cnt.answered || 0})`],
    ['closed', `Закрытые (${cnt.closed || 0})`],
    ['all', `Все (${cnt.all || 0})`],
  ];

  const scopeChips = d.is_senior ? h('div.chips',
    h('a.chip' + (curScope === 'all' ? '.active' : ''), { href: mkUrl(status, 'all') }, '🌐 Все отделы'),
    h('a.chip' + (curScope === 'mine' ? '.active' : ''), { href: mkUrl(status, 'mine') }, `📌 Мой отдел (${d.my_department || ''})`),
  ) : h('div.small.muted', 'Показаны тикеты, назначенные вашему отделу: ', h('b', d.my_department || ''));

  const listEl = items.length
    ? h('div.list', items.map(t => h('a.list-item', { href: '/admin/support/' + t.id },
      ui.avatar(t.user, 36),
      h('div.main',
        h('div.row', { style: 'gap:6px' },
          h('b', `#${t.id} ${t.subject}`),
          STATUS_BADGE(t.status),
          h('span.badge.primary', t.target_group_name || 'Техподдержка'),
        ),
        h('div.meta', t.user ? t.user.nick : '', ' · ', CATS[t.category] || t.category, ' · сообщ.: ', String(t.messages), ' · ', fmt.ago(t.updated)),
      ),
      icon('chevron-right', 16),
    )))
    : ui.empty('В этой очереди тикетов нет', 'check');

  return [
    ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { title: 'Техподдержка' }]),
    ui.pageHead('Тикеты техподдержки'),
    scopeChips,
    h('div.tabs', ...tabs.map(([k, lbl]) =>
      h('a.tab' + (status === k ? '.active' : ''), { href: mkUrl(k, curScope) }, lbl),
    )),
    h('div.card', listEl),
  ];
}, { auth: true });
