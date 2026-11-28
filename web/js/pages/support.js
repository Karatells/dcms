// Система тикетов техподдержки: пользовательская (/support, /support/:id) и панель сотрудника (/admin/support).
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
          ui.ok('Обращение #' + r.ticket.id + ' создано!');
          router.go('/support/' + r.ticket.id);
        },
      })),
    ),
  );

  const listEl = items.length
    ? h('div.list', items.map(t => h('a.list-item', { href: '/support/' + t.id },
      h('div.main',
        h('div.row', { style: 'gap:6px' }, h('b', `#${t.id} ${t.subject}`), STATUS_BADGE(t.status)),
        h('div.meta', CATS[t.category] || t.category, ' · сообщений: ', String(t.messages), ' · ', fmt.ago(t.updated)),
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

// ───────── Просмотр и переписка по тикету (/support/:id)
async function renderTicketPage(ctx, fromAdmin = false) {
  const tid = +ctx.params.id;
  const d = await api.get('/api/support/tickets/' + tid);
  const t = d.ticket;
  const msgs = d.messages || [];
  const isStaff = !!d.is_staff;
  ctx.title(`Тикет #${t.id}: ${t.subject}`);

  const msgNodes = msgs.map(m => {
    const htmlBox = h('div.text', { style: 'margin-top:4px' });
    htmlBox.innerHTML = m.html || '';
    return h('div.post', { style: m.is_staff ? 'background:var(--accent-soft)' : '' },
      ui.avatar(m.user, 38),
      h('div.post-main',
        h('div.post-head',
          ui.userLink(m.user),
          m.is_staff ? h('span.badge.primary', 'Техподдержка') : null,
          h('span.grow'),
          ui.time(m.time),
        ),
        htmlBox,
      ),
    );
  });

  const ed = ui.bbEditor({ rows: 4, maxlength: 4000, placeholder: isStaff ? 'Ответ сотрудника техподдержки…' : 'Дополнить обращение…' });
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

  return [
    ui.breadcrumbs(fromAdmin
      ? [{ href: '/admin', title: 'Панель управления' }, { href: '/admin/support', title: 'Техподдержка' }, { title: 'Тикет #' + t.id }]
      : [{ href: '/support', title: 'Техподдержка' }, { title: 'Тикет #' + t.id }]),
    ui.pageHead(`#${t.id} ${t.subject}`, STATUS_BADGE(t.status), ...actions),
    h('div.card.pad.small.muted',
      'Автор: ', ui.userLink(t.user),
      ' · Категория: ', h('b', CATS[t.category] || t.category),
      t.assigned ? [' · Ответственный: ', ui.userLink(t.assigned)] : null,
      ' · Создан: ', fmt.datetime(t.created),
    ),
    h('div.card', h('div.posts', ...msgNodes)),
    canReply
      ? h('div.card.pad.stack',
        h('div.field', h('label', isStaff ? 'Ответ от имени техподдержки' : 'Ваш ответ'), ed.el),
        h('div.row', ui.btn('Отправить ответ', {
          ic: 'send', kind: 'primary',
          onclick: async () => {
            const text = ed.value.trim();
            if (!text) { ui.toast('Введите текст ответа', 'error'); return; }
            await api.post(`/api/support/tickets/${t.id}/reply`, { text });
            ui.ok('Ответ отправлен');
            router.render();
          },
        })),
      )
      : h('div.card.pad.muted.small', 'Обращение закрыто. Если вопрос актуален, создайте новый тикет.'),
  ];
}

router.add('/support/:id', ctx => renderTicketPage(ctx, false), { auth: true });
router.add('/admin/support/:id', ctx => renderTicketPage(ctx, true), { auth: true, access: 'support_tickets' });

// ───────── Панель сотрудника техподдержки (/admin/support)
router.add('/admin/support', async ctx => {
  ctx.title('Техподдержка — Тикеты');
  const status = ctx.query.status || 'open';
  const d = await api.get('/api/admin/support/tickets', { status });
  const cnt = d.counts || {};
  const items = d.items || [];

  const tabs = [
    ['open', `Открытые (${cnt.open || 0})`],
    ['answered', `Отвеченные (${cnt.answered || 0})`],
    ['closed', `Закрытые (${cnt.closed || 0})`],
    ['all', `Все (${cnt.all || 0})`],
  ];

  const listEl = items.length
    ? h('div.list', items.map(t => h('a.list-item', { href: '/admin/support/' + t.id },
      ui.avatar(t.user, 36),
      h('div.main',
        h('div.row', { style: 'gap:6px' }, h('b', `#${t.id} ${t.subject}`), STATUS_BADGE(t.status)),
        h('div.meta', t.user ? t.user.nick : '', ' · ', CATS[t.category] || t.category, ' · сообщ.: ', String(t.messages), ' · ', fmt.ago(t.updated)),
      ),
      icon('chevron-right', 16),
    )))
    : ui.empty('В этой категории тикетов нет', 'check');

  return [
    ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { title: 'Техподдержка' }]),
    ui.pageHead('Тикеты техподдержки'),
    h('div.tabs', ...tabs.map(([k, lbl]) =>
      h('a.tab' + (status === k ? '.active' : ''), { href: '/admin/support?status=' + k }, lbl),
    )),
    h('div.card', listEl),
  ];
}, { auth: true, access: 'support_tickets' });
