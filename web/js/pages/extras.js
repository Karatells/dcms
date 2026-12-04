import { h, api, ui, router, state, icon, link, fmt } from '../core.js';

const me = () => state.user;
const crumbs = (...c) => ui.breadcrumbs(c);
state.adminLinks.push({ group: 'Контент', title: 'Подарки', href: '/admin/gifts', access: 'adm_panel_show', icon: 'gift', desc: 'Категории и каталог подарков, цены' });
const cur = d => d.currency || 'монет';
const wrap = (...c) => c.filter(Boolean);

// ───────── закладки
const BM_ICONS = { people: 'users', file: 'file', foto: 'camera', forum: 'message', notes: 'book' };
const bmIndex = async ctx => {
  const uid = ctx.params.uid || (me() && me().id);
  const d = await api.get('/api/bookmarks/' + uid);
  ctx.title('Закладки ' + d.owner.nick);
  return [crumbs({ href: '/id' + d.owner.id, title: d.owner.nick }, { title: 'Закладки' }), ui.pageHead('Закладки ' + d.owner.nick),
    d.mine ? h('div.card.pad.small.muted', 'С помощью закладок вы можете сохранить ссылку на интересного человека, файл, фотографию, тему форума или блог.') : null,
    ui.card(h('div.list', d.items.map(x => h('a.list-item', { href: `/user/bookmark/${uid}/${x.type}` }, h('div.forum-ico', icon(BM_ICONS[x.type] || 'star', 22)), h('div.main', h('div.title', x.name)), h('span.badge', String(x.count))))))];
};
router.add('/user/bookmark', bmIndex, { auth: true });
router.add('/user/bookmark/:uid', bmIndex);
router.add('/user/bookmark/:uid/:type', async ctx => {
  const { uid, type } = ctx.params, reload = () => router.render();
  const d = await api.get(`/api/bookmarks/${uid}/${type}`, { page: ctx.page });
  const names = { people: 'Люди', file: 'Файлы', foto: 'Фотографии', forum: 'Форум', notes: 'Блоги' };
  ctx.title('Закладки — ' + names[type]);
  const del = it => d.mine ? ui.btn('', { ic: 'trash', small: true, onclick: async () => { await api.post('/api/bookmark/toggle', { type, id: it.id }); ui.ok('Закладка удалена'); reload(); } }) : null;
  return [crumbs({ href: '/user/bookmark/' + uid, title: 'Закладки' }, { title: names[type] }), ui.pageHead('Закладки — ' + names[type]),
    ui.card(d.items.length ? h('div.list', d.items.map(it => type === 'people'
      ? h('div.list-item', ui.avatar(it.user, 40), h('div.main', ui.userLink(it.user), h('div.small.muted', fmt.ago(it.time))), del(it))
      : h('div.list-item', h('a.main', { href: it.link }, h('div.title', it.title), it.text ? h('div.small.muted.clip', it.text) : null, h('div.small.muted', it.owner && it.owner.nick ? it.owner.nick + ' · ' : '', fmt.ago(it.time))), del(it)))) : ui.empty('Нет результатов', 'star')), ui.pager(d)];
});

// ───────── лидеры (формируется из VIP-подписчиков с включённым выводом в Топ)
router.add('/user/liders', async ctx => {
  ctx.title('Лидеры');
  const reload = () => router.render();
  const d = await api.get('/api/liders', { page: ctx.page });
  return [ui.pageHead('Лидеры', me() ? ui.btn('Попасть в Топ (VIP)', { ic: 'crown', kind: 'primary', small: true, href: '/vip' }) : null),
    ui.card(d.items.length ? h('div.list', d.items.map(l => h('div.list-item', ui.avatar(l.user, 44), h('div.main', h('div.row', ui.userLink(l.user), h('span.grow'), h('span.small.muted', 'до ' + fmt.datetime(l.time))),
      h('div', { html: l.msg })),
      d.admin ? ui.btn('', { ic: 'trash', small: true, kind: 'danger', onclick: async () => { if (await ui.confirm('Удалить пользователя из лидеров?', { danger: true })) { await api.del('/api/liders/' + l.user.id); ui.ok('Пользователь удалён из списка лидеров'); reload(); } } }) : null))) : ui.empty('В топе пока никого нет', 'crown')), ui.pager(d),
    me() ? h('div.card.pad.row', link('/vip', icon('crown', 16), ' Подключить VIP-подписку и вывести анкету в Топ')) : null];
});

// ───────── VIP-подписка (/vip)
const NICK_STYLE_NAMES = { '': 'Стандартный', gold: 'Золотой', neon: 'Неоновый', sunset: 'Закат', ocean: 'Океан', emerald: 'Изумруд', rainbow: 'Радужный' };
const COVER_NAMES = { '': 'Стандартный', aurora: 'Аврора', royal: 'Королевский', cyber: 'Киберпанк', sunset: 'Закат', emerald: 'Изумруд', midnight: 'Космос' };
const VIP_PERKS = [
  ['👑', 'Уникальная иконка возле ника', 'Выбирайте из 10 премиальных значков — видна в профиле, чатах, комментариях и ленте'],
  ['🎨', 'Градиентный цвет ника', '6 эксклюзивных цветовых стилей для вашего логина по всему сайту'],
  ['🖼️', '6 уникальных дизайнов всего профиля', 'Полное преображение вашей страницы: анимированный баннер, цветовая палитра карточек, рамок, плиток и свечение аватара'],
  ['✨', 'Золотая рамка аватара', 'Элегантное золотое свечение вокруг аватара в профиле'],
  ['📈', 'Продвижение анкеты в Топ и Знакомства', 'Включайте и выключайте показ своей анкеты со своей подписью в разделах «Лидеры» и «Знакомства» бесплатно'],
  ['👻', 'Режим невидимки в гостях', 'Просматривайте чужие страницы, не оставляя следов в их списке гостей'],
  ['⚡', 'До 25 историй за 24 часа', 'Увеличенный лимит активных историй (25 вместо 10)'],
  ['⭐', 'Бесплатная «Оценка 5+»', 'Автоматически активна на весь срок действия VIP-подписки'],
  ['💰', 'Выгодный обмен баллов (-20%)', '400 баллов за монету вместо 500 при обмене в магазине услуг'],
  ['💎', 'Достижение «VIP-клуб»', 'Особый золотой бейдж в блоке достижений вашего профиля'],
];

async function renderVIPPage(ctx) {
  ctx.title('VIP-подписка');
  const d = await api.get('/api/vip');
  const reload = () => router.render();
  const s = d.settings || {};

  const hero = h('div.card.vip-hero',
    h('div.row',
      h('div.grow',
        h('h2', { style: { margin: '0 0 4px' } }, '👑 VIP-подписка'),
        h('div', { style: { opacity: '.92', fontSize: '.92rem' } },
          d.active ? `Активна до ${fmt.datetime(d.until)}` : '10 эксклюзивных возможностей для выделения вашего аккаунта')),
      h('div.vip-bal',
        h('div', { style: { fontSize: '.74rem', opacity: '.82' } }, 'Ваш баланс'),
        h('b', { style: { fontSize: '1.15rem' } }, `${fmt.num(d.money)} ${cur(d)}`))),
    h('div.row', { style: { marginTop: '10px' } },
      ui.btn('Обменять баллы на монеты', { small: true, href: '/user/money' })));

  const plans = h('div.vip-plans', ...(d.plans || []).map(p => h('div.card.pad.vip-plan' + (p.months === 12 ? '.best' : ''),
    p.discount > 0 ? h('span.vip-disc', `−${p.discount}%`) : null,
    h('div.vip-plan-t', p.label),
    h('div.vip-plan-p',
      h('b', `${fmt.num(p.price)} ${cur(d)}`),
      p.discount > 0 ? h('span.vip-old', `${fmt.num(p.old_price)}`) : null),
    h('div.small.muted', `${Math.round(p.price / p.months)} ${cur(d)} / мес`),
    ui.btn(d.active ? 'Продлить' : 'Подключить', {
      ic: 'crown', kind: p.months === 12 || p.months === 3 ? 'primary' : '', small: true,
      onclick: async () => {
        if (d.money < p.price) return ui.toast(`Недостаточно монет (нужно ${p.price}, у вас ${d.money})`, 'warn');
        if (!(await ui.confirm(`${d.active ? 'Продлить' : 'Оформить'} VIP-подписку на ${p.label} за ${p.price} ${cur(d)}?`))) return;
        await api.post('/api/vip/buy', { months: p.months });
        ui.ok(`VIP-подписка оформлена на ${p.label}!`);
        reload();
      },
    }))));

  let settingsCard = null;
  if (d.active) {
    let badge = s.badge || '👑';
    let nickStyle = s.nick_style || '';
    let cover = s.cover || '';
    const stealthCb = h('input', { type: 'checkbox', checked: !!s.stealth });
    const topCb = h('input', { type: 'checkbox', checked: !!s.top });
    const topMsgIn = h('textarea.input', { rows: 2, maxlength: 215, value: s.top_msg || '', placeholder: 'Короткая подпись для разделов «Лидеры» и «Знакомства» (до 215 символов)…' });

    const previewNick = h('span');
    const previewWrap = h('div.card.pad', { style: { background: 'var(--bg-sunken)', display: 'flex', alignItems: 'center', gap: '8px' } },
      h('span.small.muted', 'Превью ника: '), previewNick);
    const updatePreview = () => {
      previewNick.replaceChildren(
        h('b' + (nickStyle ? '.vip-nick-' + nickStyle : ''), state.user ? state.user.nick : 'Ваш ник'),
        ' ',
        h('span.ub.vip-ic', badge));
    };

    const badgeWrap = h('div.row');
    const drawBadges = () => {
      badgeWrap.replaceChildren(...(d.badges || []).map(b => h('button.vip-pick' + (badge === b ? '.active' : ''), {
        type: 'button', onclick: () => { badge = b; drawBadges(); updatePreview(); },
      }, b)));
    };

    const styleWrap = h('div.row');
    const drawStyles = () => {
      styleWrap.replaceChildren(...(d.nick_styles || []).map(st => h('button.vip-style-btn' + (nickStyle === st ? '.active' : ''), {
        type: 'button', onclick: () => { nickStyle = st; drawStyles(); updatePreview(); },
      }, h('span' + (st ? '.vip-nick-' + st : ''), NICK_STYLE_NAMES[st] || st))));
    };

    const coverWrap = h('div.row');
    const drawCovers = () => {
      coverWrap.replaceChildren(...(d.covers || []).map(cv => h('button.vip-cov-btn' + (cv ? '.vip-cov-' + cv : '') + (cover === cv ? '.active' : ''), {
        type: 'button', onclick: () => { cover = cv; drawCovers(); },
      }, COVER_NAMES[cv] || cv)));
    };

    drawBadges();
    drawStyles();
    drawCovers();
    updatePreview();

    settingsCard = h('div.card.pad.stack',
      h('h3', { style: { margin: 0 } }, 'Настройка ваших VIP-привилегий'),
      previewWrap,
      h('div.field', h('label', 'Иконка возле ника'), badgeWrap),
      h('div.field', h('label', 'Стиль ника'), styleWrap),
      h('div.field', h('label', 'Дизайн всего профиля'), h('div.small.muted', 'Меняет оформление всей вашей страницы: баннер, рамки карточек, кнопки, плитки и свечение аватара.'), coverWrap),
      h('div.card.pad.stack-s', { style: { background: 'var(--bg-sunken)' } },
        h('label.check', topCb, h('b', ' Выводить анкету в «Лидеры» и «Знакомства»')),
        h('div.small.muted', 'Ваша анкета будет показываться в топе раздела знакомств и в списке лидеров, пока включён этот переключатель.'),
        topMsgIn),
      h('label.check', stealthCb, h('b', ' Режим невидимки в гостях'), ' ', h('span.small.muted', '(ваши визиты не отображаются в чужих гостях)')),
      ui.btn('Сохранить VIP-настройки', {
        ic: 'check', kind: 'primary',
        onclick: async () => {
          await api.put('/api/vip/settings', {
            badge, nick_style: nickStyle, cover, stealth: stealthCb.checked, top: topCb.checked, top_msg: topMsgIn.value.trim(),
          });
          ui.ok('VIP-настройки сохранены');
          reload();
        },
      }));
  }

  const perksCard = ui.section('Что даёт VIP-подписка (10 привилегий)',
    h('div.list', ...VIP_PERKS.map(([em, t, desc]) => h('div.list-item',
      h('span', { style: { fontSize: '1.35rem', width: '30px', textAlign: 'center', flex: 'none' } }, em),
      h('div.main', h('div.title', t), h('div.small.muted', desc))))));

  return [
    crumbs({ href: '/user/money', title: 'Услуги' }, { title: 'VIP-подписка' }),
    hero,
    h('div.create-sub', d.active ? 'Продлить подписку со скидкой' : 'Выберите период подписки'),
    plans,
    settingsCard,
    perksCard,
  ];
}
router.add('/vip', renderVIPPage, { auth: true });
router.add('/user/vip', renderVIPPage, { auth: true });

// ───────── Единый каталог всех разделов и сервисов сайта (/services)
router.add('/services', async ctx => {
  ctx.title('Все сервисы и разделы');
  const u = me();
  const c = state.counters || {};

  const groups = [
    {
      title: '💬 Общение и контент',
      items: [
        { title: 'Новости', href: '/news', icon: 'rss', desc: 'Обновления и анонсы сайта' },
        { title: 'Форум', href: '/forum', icon: 'forum', desc: 'Обсуждения, темы и опросы' },
        { title: 'Чат-комнаты', href: '/chat', icon: 'message-circle', desc: 'Публичный чат и боты Умник/Шутник' },
        { title: 'Гостевая книга', href: '/guest', icon: 'edit', desc: 'Общая лента сообщений' },
        { title: 'Блоги и дневники', href: '/notes', icon: 'book', desc: 'Статьи и заметки пользователей' },
        { title: 'Фотогалерея', href: '/foto', icon: 'image', desc: 'Альбомы и оценки фотографий' },
        { title: 'Загрузки и файлы', href: '/obmen', icon: 'folder', desc: 'Файлообменник и личные папки' },
        { title: 'Знакомства', href: '/love', icon: 'heart', desc: 'Поиск новых друзей и симпатий' },
        { title: 'Участники', href: '/user/users', icon: 'users', desc: 'Все пользователи и кто онлайн' },
        ...(u ? [
          { title: 'События друзей', href: '/user/tape', icon: 'rss', desc: 'Лента активности друзей', cnt: c.tape },
          { title: 'Обсуждения', href: '/user/discussions', icon: 'message-circle', desc: 'Ответы в ваших темах и фото', cnt: c.discussions },
        ] : []),
      ],
    },
    {
      title: '🎮 Игры и развлечения',
      items: [
        { title: 'Онлайн-Арена', href: '/arena', icon: 'zap', desc: 'Арена Захвата и Бомбер-Арена онлайн' },
        { title: 'Пиксель-Баттл', href: '/pixel', icon: 'grid', desc: 'Общий живой холст 128×128' },
        { title: 'Тамагочи', href: '/pet', icon: 'heart', desc: 'Виртуальный питомец, уход и одежда' },
        { title: 'Мини-игры и дуэли', href: '/games', icon: 'dice', desc: 'Игры и PvP-дуэли на баллы' },
        ...(u ? [{ title: 'Задания и бонусы', href: '/quests', icon: 'award', desc: 'Ежедневные квесты и серии входов' }] : []),
        { title: 'Конкурсы и Розыгрыши', href: '/contests', icon: 'award', desc: 'Конкурсы работ с голосованием и честные розыгрыши с онлайн-рулеткой' },
        { title: 'Онлайн-Радио', href: '/radio', icon: 'rss', desc: 'Живой MP3-эфир для сайта и VLC' },
        { title: 'Музыка', href: '/music', icon: 'music', desc: 'Аудиотека и плейлисты' },
      ],
    },
    {
      title: '💳 Финансы, VIP и профиль',
      items: [
        ...(u ? [
          { title: 'DCMS Банк и карта', href: '/user/money', icon: 'coins', desc: 'Виртуальная карта, переводы, промокоды, история' },
          { title: 'VIP-подписка', href: '/vip', icon: 'crown', desc: 'Корона, градиент ника, обложки и скидки' },
          { title: 'Магазин рамок', href: '/shop', icon: 'shopping-bag', desc: 'Рамки для аватара за баллы и монеты' },
          { title: 'Подарки', href: '/user/gift', icon: 'gift', desc: 'Каталог подарков друзьям' },
          { title: 'Закладки', href: '/user/bookmark', icon: 'bookmark', desc: 'Сохранённые темы, фото и люди' },
          { title: 'Гости профиля', href: '/user/myguest', icon: 'eye', desc: 'Кто заходил на вашу страницу', cnt: c.myguest },
        ] : [
          { title: 'Магазин рамок', href: '/shop', icon: 'shopping-bag', desc: 'Рамки для аватара' },
        ]),
      ],
    },
    {
      title: '⚙️ Аккаунт, помощь и инструменты',
      items: [
        ...(u ? [
          { title: 'Настройки профиля', href: '/user/settings', icon: 'settings', desc: 'Приватность, тема, безопасность 2FA' },
          { title: 'Мои аккаунты', href: '/accounts', icon: 'users', desc: 'Быстрое переключение между аккаунтами' },
          { title: 'Техподдержка', href: '/support', icon: 'message-circle', desc: 'Создать тикет и получить помощь' },
        ] : []),
        { title: 'Приложения', href: '/apps', icon: 'smartphone', desc: 'Клиенты для Android, Linux и Windows' },
        { title: 'Разработчикам (API)', href: '/developers', icon: 'key', desc: 'OAuth 2.0, Bot API и документация' },
        { title: 'Правила сайта', href: '/rules', icon: 'shield', desc: 'Правила поведения и FAQ' },
      ],
    },
  ];

  const plgItems = [];
  (state.plugins || []).forEach(p => (p.menu || []).forEach(m => plgItems.push({ title: m.title, href: m.href, icon: m.icon || 'grid', desc: p.name })));
  if (plgItems.length) groups.push({ title: '🧩 Плагины и расширения', items: plgItems });

  let q = '';
  const searchIn = h('input.input', { type: 'search', placeholder: 'Поиск раздела или сервиса…' });
  const host = h('div.stack');

  function draw() {
    const s = q.trim().toLowerCase();
    const out = [];
    for (const g of groups) {
      const list = g.items.filter(it => !s || (it.title + ' ' + (it.desc || '')).toLowerCase().includes(s));
      if (!list.length) continue;
      out.push(h('div.admin-sec',
        h('h3.admin-h', g.title),
        h('div.admin-grid', list.map(it =>
          h('a.card.pad.admin-tile', { href: it.href },
            h('span.admin-ic', icon(it.icon || 'grid', 20)),
            h('div', { style: 'min-width:0;flex:1' },
              h('div.row', { style: 'gap:6px' }, h('b', it.title), it.cnt ? h('span.badge.danger', String(it.cnt)) : null),
              h('div.small.muted', it.desc || ''),
            ),
          ))),
      ));
    }
    host.replaceChildren(...(out.length ? out : [ui.card(ui.empty('Раздел не найден', 'search'))]));
  }
  searchIn.oninput = () => { q = searchIn.value; draw(); };
  draw();

  return [
    ui.pageHead('Все сервисы и разделы'),
    searchIn,
    host,
  ];
});

// ───────── DCMS Банк, виртуальная карта, магазин услуг и история операций
if (!document.querySelector('link[href="/css/bank.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/bank.css' }));
}

const fmtCardNum = num => String(num || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
const maskCardNum = num => {
  const s = String(num || '').replace(/\D/g, '');
  if (s.length < 8) return fmtCardNum(s);
  return `${s.slice(0, 4)} •••• •••• ${s.slice(-4)}`;
};
const validThru = ts => {
  const d = ts ? new Date((ts + 5 * 365 * 86400) * 1000) : new Date(Date.now() + 5 * 365 * 86400 * 1000);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(-2)}`;
};

const badgeOn = on => h('span.badge' + (on ? '.ok' : '.danger'), on ? 'Активна' : 'Купить');

router.add('/user/money', async ctx => {
  ctx.title('DCMS Банк и услуги');
  const tab = ctx.query.tab || 'card';
  const histFilter = ctx.query.f || 'all';
  const reload = (nextTab = tab, nextF = histFilter) => {
    const q = new URLSearchParams();
    if (nextTab && nextTab !== 'card') q.set('tab', nextTab);
    if (nextTab === 'history' && nextF && nextF !== 'all') q.set('f', nextF);
    const qs = q.toString();
    router.go('/user/money' + (qs ? '?' + qs : ''), true);
  };

  const d = await api.get('/api/money');
  const rawCard = d.card || '';
  const prettyCard = fmtCardNum(rawCard);

  const tabs = h('div.tabs',
    h('button.tab' + (tab === 'card' ? '.active' : ''), { type: 'button', onclick: () => reload('card') }, '💳 Карта и переводы'),
    h('button.tab' + (tab === 'services' ? '.active' : ''), { type: 'button', onclick: () => reload('services') }, '🛍️ Магазин услуг'),
    h('button.tab' + (tab === 'history' ? '.active' : ''), { type: 'button', onclick: () => reload('history', histFilter) }, '📜 История операций'),
  );

  const out = [
    ui.pageHead('DCMS Банк и услуги',
      h('span.badge.primary', `${fmt.num(d.money)} ${cur(d)}`),
      h('span.badge', `${fmt.num(d.balls)} баллов`),
    ),
    tabs,
  ];

  // ── Вкладка 1: Виртуальная банковская карта + Перевод + Обменник
  if (tab === 'card') {
    const savedSkin = localStorage.getItem('dcms_card_skin') || (d.is_vip ? 'vip' : 'indigo');
    let skin = savedSkin === 'vip' && !d.is_vip ? 'indigo' : savedSkin;
    let revealed = false;

    const numEl = h('div.bk-num', {
      title: 'Нажмите, чтобы скопировать номер карты',
      onclick: async () => {
        try { await navigator.clipboard.writeText(rawCard); } catch {}
        ui.ok('Номер карты скопирован: ' + prettyCard);
      },
    }, maskCardNum(rawCard));

    const eyeBtn = h('button.bk-card-btn', {
      type: 'button',
      onclick: () => {
        revealed = !revealed;
        numEl.textContent = revealed ? prettyCard : maskCardNum(rawCard);
        eyeBtn.textContent = revealed ? 'Скрыть' : 'Показать';
      },
    }, 'Показать');

    const copyCardBtn = h('button.bk-card-btn', {
      type: 'button',
      onclick: async () => {
        try { await navigator.clipboard.writeText(rawCard); } catch {}
        ui.ok('Номер карты скопирован');
      },
    }, 'Копировать');

    const cardEl = h('div.bk-card' + (skin !== 'indigo' ? '.skin-' + skin : ''),
      h('div.bk-top',
        h('div.bk-brand', d.is_vip ? '👑 DCMS PAY VIP' : 'DCMS PAY'),
        h('div.row', { style: 'gap:6px' }, eyeBtn, copyCardBtn),
      ),
      h('div.bk-chip-row',
        h('div.bk-chip'),
        h('div.bk-balance',
          h('div.bk-balance-val', `${fmt.num(d.money)} ${cur(d)}`),
          h('div.bk-balance-sub', `${fmt.num(d.balls)} баллов активности`),
        ),
      ),
      h('div.bk-num-row', numEl),
      h('div.bk-bottom',
        h('div', h('div.bk-lbl', 'Владелец карты'), h('div.bk-holder', d.holder || (me() && me().nick) || 'USER')),
        h('div', { style: 'text-align:right' }, h('div.bk-lbl', 'Valid Thru'), h('div', { style: 'font-weight:700;font-size:.9rem' }, validThru(d.card_since))),
      ),
    );

    const skinsList = [
      ['indigo', 'Индиго', 'linear-gradient(135deg,#4f46e5,#a855f7)'],
      ['emerald', 'Изумруд', 'linear-gradient(135deg,#065f46,#14b8a6)'],
      ['sunset', 'Закат', 'linear-gradient(135deg,#be123c,#f59e0b)'],
    ];
    if (d.is_vip) skinsList.push(['vip', 'VIP Black Gold', 'linear-gradient(135deg,#0f172a,#eab308)']);

    const skinDots = skinsList.map(([id, title, bg]) => {
      const btn = h('button.bk-skin-dot' + (skin === id ? '.active' : ''), {
        type: 'button', title, style: `background:${bg}`,
        onclick: () => {
          skin = id;
          localStorage.setItem('dcms_card_skin', id);
          cardEl.className = 'bk-card' + (id !== 'indigo' ? ' skin-' + id : '');
          skinDots.forEach((b, i) => b.classList.toggle('active', skinsList[i][0] === id));
        },
      });
      return btn;
    });

    // Форма быстрого перевода
    const trCard = h('input.input', {
      placeholder: '4444 0000 0000 0000', maxlength: 19, inputmode: 'numeric',
      oninput: e => { e.target.value = fmtCardNum(e.target.value.slice(0, 19)); },
    });
    const trCur = h('select.input',
      h('option', { value: 'coins' }, `${cur(d)} (баланс: ${d.money})`),
      h('option', { value: 'balls' }, `баллы (баланс: ${d.balls})`),
    );
    const trAmt = h('input.input', { type: 'number', min: 1, placeholder: 'Сумма' });
    const trNote = h('input.input', { placeholder: 'Комментарий к переводу (необязательно)', maxlength: 120 });

    const transferCard = h('div.card',
      h('div.card-title', icon('send', 17), 'Перевод по номеру карты'),
      h('div.card-body.stack',
        h('div.field', h('label', 'Номер карты получателя'), trCard),
        h('div.grid.c2',
          h('div.field', h('label', 'Валюта'), trCur),
          h('div.field', h('label', 'Сумма'), trAmt),
        ),
        h('div.field', h('label', 'Комментарий'), trNote),
        ui.btn('Отправить перевод', {
          ic: 'send', kind: 'primary',
          onclick: async () => {
            await api.post('/api/money/transfer', {
              card: trCard.value,
              amount: +trAmt.value,
              currency: trCur.value,
              note: trNote.value.trim(),
            });
            ui.ok('Перевод успешно выполнен');
            reload('card');
          },
        }),
      ),
    );

    // Обмен баллов на монеты
    const exSelect = h('select.input', { style: { flex: '1', minWidth: '200px' } },
      Array.from({ length: 20 }, (_, k) => h('option', { value: k + 1 }, `${k + 1} ${cur(d)} — ${(k + 1) * d.balls_per_coin} баллов`)));

    const exchangeCard = h('div.card',
      h('div.card-title', icon('coins', 17), 'Обмен баллов на монеты'),
      h('div.card-body.stack',
        h('div.row',
          exSelect,
          ui.btn('Обменять', {
            ic: 'plus', kind: 'primary',
            onclick: async () => {
              await api.post('/api/money/exchange', { n: +exSelect.value });
              ui.ok('Пополнение счёта произведено');
              reload('card');
            },
          }),
        ),
        d.is_vip
          ? h('div.small.ok', '👑 Действует VIP-курс обмена: 400 баллов за монету (-20%)')
          : h('div.small.muted', `Текущий курс: ${d.balls_per_coin} баллов за 1 ${cur(d)}. С VIP-подпиской — на 20% выгоднее!`),
      ),
    );

    const promoIn = h('input.input', { placeholder: 'Введите промокод (например: VIP2026)', maxlength: 32, style: 'flex:1;min-width:180px;text-transform:uppercase' });
    const promoCard = h('div.card',
      h('div.card-title', icon('gift', 17), 'Активировать промокод'),
      h('div.card-body',
        h('div.row', promoIn, ui.btn('Активировать', {
          ic: 'check', kind: 'primary',
          onclick: async () => {
            const code = promoIn.value.trim();
            if (!code) { ui.toast('Введите промокод', 'error'); return; }
            const r = await api.post('/api/promos/redeem', { code });
            ui.ok('Промокод активирован: ' + (r.reward || 'награда начислена!'));
            promoIn.value = '';
            reload('card');
          },
        })),
      ),
    );

    out.push(
      h('div.bk-hero',
        h('div',
          cardEl,
          h('div.bk-skins', h('span.small.muted', 'Дизайн карты:'), ...skinDots),
        ),
        transferCard,
      ),
      exchangeCard,
      promoCard,
    );
  }

  // ── Вкладка 2: Магазин услуг (вынесено в отдельное меню)
  if (tab === 'services') {
    out.push(
      h('div.card',
        h('div.card-title', icon('shopping-bag', 17), 'Платные услуги и привилегии'),
        h('div.list',
          h('a.list-item', { href: '/vip' },
            h('span', { style: { fontSize: '1.4rem', width: '32px', textAlign: 'center' } }, '👑'),
            h('div.main',
              h('div.title', 'VIP-подписка'),
              h('div.meta', d.is_vip ? 'Активна до ' + fmt.datetime(d.vip_until) + ' · Настроить привилегии' : 'Золотая карта, корона, цвет ника, обложки, скидка 20% на обмен и др.'),
            ),
            badgeOn(d.is_vip),
          ),
          h('a.list-item', { href: '/user/money/plus5' },
            icon('star', 22),
            h('div.main',
              h('div.title', 'Оценка 5+'),
              h('div.meta', d.is_plus5 ? 'Активна до ' + fmt.datetime(d.plus5_until) : 'Ставьте фотографиям оценку «5+» (входит бесплатно в VIP)'),
            ),
            badgeOn(d.is_plus5),
          ),
          h('a.list-item', { href: '/shop' },
            icon('award', 22),
            h('div.main',
              h('div.title', 'Магазин рамок аватара'),
              h('div.meta', 'Красивые анимированные и неоновые рамки для вашего профиля'),
            ),
            h('span.badge.primary', 'Открыть'),
          ),
          h('a.list-item', { href: '/user/gift' },
            icon('gift', 22),
            h('div.main',
              h('div.title', 'Подарки друзьям'),
              h('div.meta', 'Отправляйте красивые подарки пользователям сайта'),
            ),
            h('span.badge', 'Каталог'),
          ),
          h('a.list-item', { href: '/pet' },
            icon('heart', 22),
            h('div.main',
              h('div.title', 'Бутик одежды для питомца'),
              h('div.meta', 'Шапки, очки, костюмы и аксессуары для вашего Тамагочи'),
            ),
            h('span.badge', 'Тамагочи'),
          ),
        ),
      ),
    );
  }

  // ── Вкладка 3: История переводов и трат
  if (tab === 'history') {
    const hData = await api.get('/api/money/history', { filter: histFilter });
    const filters = [
      ['all', 'Все'],
      ['in', 'Поступления'],
      ['out', 'Переводы'],
      ['services', 'Услуги и обмен'],
    ];

    const txList = (hData.items || []).length
      ? h('div.list', hData.items.map(tx => {
        const isPos = tx.amount > 0;
        const unit = tx.currency === 'balls' ? 'баллов' : cur(d);
        const icoCls = tx.kind === 'service' ? 'srv' : (isPos ? 'in' : 'out');
        const icoSym = tx.kind === 'exchange' ? '🔄' : tx.kind === 'service' ? '🛍️' : (isPos ? '↓' : '↑');
        return h('div.list-item',
          tx.peer ? ui.avatar(tx.peer, 38) : h('div.bk-tx-ico.' + icoCls, icoSym),
          h('div.main',
            h('div.title', tx.title, tx.peer ? [' · ', ui.userLink(tx.peer)] : null),
            h('div.meta', tx.note ? `${tx.note} · ` : '', fmt.ago(tx.time)),
          ),
          h('div.bk-tx-amt.' + (isPos ? 'pos' : 'neg'), `${isPos ? '+' : ''}${fmt.num(tx.amount)} ${unit}`),
        );
      }))
      : ui.empty('Операций пока нет. Совершите перевод, обмен или покупку услуги!', 'coins');

    out.push(
      h('div.stat-grid',
        h('div.stat-card', h('div.stat-val.ok', `+${fmt.num(hData.total_in)}`), h('div.stat-lbl', `Поступило (${cur(d)})`)),
        h('div.stat-card', h('div.stat-val.err', `-${fmt.num(hData.total_out)}`), h('div.stat-lbl', `Потрачено (${cur(d)})`)),
        h('div.stat-card', h('div.stat-val', fmt.num(hData.count)), h('div.stat-lbl', 'Всего операций')),
      ),
      h('div.chips', ...filters.map(([id, label]) =>
        h('button.chip' + (histFilter === id ? '.active' : ''), { type: 'button', onclick: () => reload('history', id) }, label),
      )),
      h('div.card',
        h('div.card-title', icon('clock', 17), 'Лента операций'),
        txList,
      ),
    );
  }

  return out;
}, { auth: true });

const stavSelect = d => h('select.input', Array.from({ length: 7 }, (_, k) => h('option', { value: k + 1 }, `${k + 1} ${cur(d)} — ${k + 1} ${fmt.plural ? fmt.plural(k + 1, ['день', 'дня', 'дней']) : 'дн.'}`)));
router.add('/user/money/liders', async () => { router.go('/vip', true); return ui.loading(); }, { auth: true });
router.add('/user/money/plus5', async ctx => {
  ctx.title('Оценка 5+');
  const d = await api.get('/api/money');
  const st = stavSelect(d);
  return [crumbs({ href: '/user/money', title: 'Услуги' }, { title: 'Оценка 5+' }), ui.pageHead('Услуга «Оценка 5+»'), h('div.card.pad.small', '1 монета = 1 день пользования привилегией. Позволяет ставить фотографиям оценку «5+».'),
    d.is_plus5 ? h('div.card.pad', 'Услуга подключена до ' + fmt.datetime(d.plus5_until))
      : h('div.card.pad.stack', h('div.field', h('label', 'Ставка'), st), ui.btn('Купить услугу', { ic: 'star', kind: 'primary', onclick: async () => { await api.post('/api/money/plus5', { stav: +st.value }); ui.ok('Услуга успешно подключена'); router.go('/user/money'); } }))];
}, { auth: true });
router.add('/user/money/translate', async ctx => {
  ctx.title('Перевод');
  const d = await api.get('/api/money');
  const card = h('input.input', { placeholder: '4444 0000 0000 0000', maxlength: 19, inputmode: 'numeric' }), amount = h('input.input', { type: 'number', min: 1, placeholder: 'Сумма' });
  return [crumbs({ href: '/user/money', title: 'Услуги' }, { title: 'Перевод' }), ui.pageHead('Перевод монет'), h('div.card.pad.small.muted', 'Ваш баланс: ', h('b', String(d.money), ' ', cur(d))),
    h('div.card.pad.stack', h('div.field', h('label', 'Номер карты получателя'), card), h('div.field', h('label', 'Сумма'), amount),
      ui.btn('Отправить', { ic: 'send', kind: 'primary', onclick: async () => { await api.post('/api/money/transfer', { card: card.value, amount: +amount.value }); ui.ok('Перевод успешно выполнен'); router.go('/user/money'); } }))];
}, { auth: true });

// ───────── подарки
const giftPic = (g, size = 72) => g.img ? h('img', { src: g.img, alt: g.name, style: { maxWidth: size + 'px', maxHeight: size + 'px' } }) : h('span', { style: { fontSize: size * .8 + 'px', lineHeight: 1 } }, g.emoji || '🎁');
const giftsUser = async ctx => {
  const uid = ctx.params.uid || me().id, reload = () => router.render();
  const d = await api.get('/api/gifts/user/' + uid, { page: ctx.page });
  ctx.title('Подарки ' + d.owner.nick);
  return [crumbs({ href: '/id' + d.owner.id, title: d.owner.nick }, { title: 'Подарки' }), ui.pageHead('Подарки ' + d.owner.nick, !d.mine ? ui.btn('Подарить', { ic: 'gift', kind: 'primary', small: true, href: '/user/gift/send/' + uid }) : null),
    ui.card(d.items.length ? h('div.list', d.items.map(x => h('div.list-item', { style: { flexDirection: 'column', alignItems: 'center', textAlign: 'center' } },
      h('a', { href: '/user/gift/item/' + x.id }, giftPic(x.gift, 96)), h('div.small', x.gift.name, x.status === 0 ? h('span.badge.danger', { style: { marginLeft: '6px' } }, 'NEW') : null),
      h('div.small.muted', ui.userLink(x.from), ' · ', fmt.ago(x.time)),
      !d.mine || !x.can_reply ? null : ui.btn('Подарить в ответ', { ic: 'gift', small: true, href: '/user/gift/send/' + x.from.id }),
      x.status === 0 && d.mine ? h('div.row', ui.btn('Принять', { small: true, kind: 'primary', onclick: async () => { await api.post(`/api/gifts/${x.id}/accept`); reload(); } }), ui.btn('Отказаться', { small: true, onclick: async () => { await api.post(`/api/gifts/${x.id}/decline`); reload(); } })) : null))) : ui.empty('Нет подарков', 'gift')), ui.pager(d)];
};
router.add('/user/gift', giftsUser, { auth: true });
router.add('/user/gift/send/:uid', async ctx => {
  const d = await api.get('/api/gifts/catalog');
  const to = await api.get('/api/user/' + ctx.params.uid).catch(() => null);
  ctx.title('Выбор подарка');
  return [ui.pageHead('Подарок' + (to ? ' для ' + (to.user ? to.user.nick : to.nick) : '')), ui.card(h('div.list', d.items.map(k => h('a.list-item', { href: `/user/gift/send/${ctx.params.uid}/${k.id}` }, h('div.forum-ico', icon('gift', 22)), h('div.main', h('div.title', k.name)), h('span.badge', String(k.count)))))),
    d.admin ? h('div.card.pad', link('/admin/gifts', icon('settings', 16), ' Управление подарками')) : null];
}, { auth: true });
router.add('/user/gift/send/:uid/:cat', async ctx => {
  const { uid, cat } = ctx.params;
  const d = await api.get('/api/gifts/catalog/' + cat);
  ctx.title(d.category.name);
  return [crumbs({ href: '/user/gift/send/' + uid, title: 'Категории' }, { title: d.category.name }), ui.pageHead(d.category.name),
    d.items.length ? h('div.grid-gifts', d.items.map(g => h('a.card.pad.gift-tile', { href: `/user/gift/send/${uid}/${cat}/${g.id}` }, giftPic(g), h('div.title', g.name), h('div.small', { style: { color: 'var(--success,#16a34a)' } }, g.money, ' ', cur(d))))) : ui.card(ui.empty('Нет подарков', 'gift'))];
}, { auth: true });
router.add('/user/gift/send/:uid/:cat/:gift', async ctx => {
  const { uid, cat, gift } = ctx.params;
  const d = await api.get('/api/gifts/catalog/' + cat), m = await api.get('/api/money');
  const g = d.items.find(x => x.id == gift);
  if (!g) return ui.empty('Подарок не найден', 'gift');
  ctx.title('Подарок');
  const ed = ui.bbEditor({ rows: 3, maxlength: 150, placeholder: 'Комментарий (необязательно)' });
  return [crumbs({ href: `/user/gift/send/${uid}`, title: 'Категории' }, { href: `/user/gift/send/${uid}/${cat}`, title: d.category.name }, { title: g.name }), ui.pageHead('Отправка подарка'),
    h('div.card.pad.stack', h('div', { style: { textAlign: 'center' } }, giftPic(g, 120), h('div.title', g.name)), h('div', 'Цена: ', h('b', g.money, ' ', cur(d)), ' (у вас ', m.money, ')'), ed.el,
      h('div.row', ui.btn('Подарить', { ic: 'gift', kind: 'primary', onclick: async () => { await api.post('/api/gifts/send', { to: +uid, gift: g.id, msg: ed.value }); ui.ok('Ваш подарок успешно отправлен'); router.go('/user/gift/' + uid); } }), ui.btn('Отмена', { href: '/id' + uid })))];
}, { auth: true });
router.add('/user/gift/item/:id', async ctx => {
  const d = await api.get('/api/gifts/' + ctx.params.id), reload = () => router.render();
  ctx.title(d.gift.name);
  return [crumbs({ href: '/id' + d.to.id, title: d.to.nick }, { href: '/user/gift/' + d.to.id, title: 'Подарки' }, { title: d.gift.name }), ui.pageHead(d.gift.name),
    h('div.card.pad.stack', { style: { textAlign: 'center' } }, giftPic(d.gift, 140), h('div.small.muted', fmt.datetime(d.time)), h('div.row', { style: { justifyContent: 'center' } }, ui.avatar(d.from, 32), ui.userLink(d.from)), d.msg ? h('div.muted', { html: d.msg }) : null,
      d.mine && d.status === 0 ? h('div.row', { style: { justifyContent: 'center' } }, ui.btn('Принять', { kind: 'primary', onclick: async () => { await api.post(`/api/gifts/${d.id}/accept`); reload(); } }), ui.btn('Отказаться', { onclick: async () => { await api.post(`/api/gifts/${d.id}/decline`); router.go('/user/gift/' + d.to.id); } })) : null,
      d.can_delete && d.status === 1 ? ui.btn('Удалить подарок', { ic: 'trash', kind: 'danger', small: true, onclick: async () => { if (await ui.confirm('Удалить подарок?', { danger: true })) { await api.del('/api/gifts/' + d.id); router.go('/user/gift/' + d.to.id); } } }) : null)];
}, { auth: true });
router.add('/user/gift/:uid', giftsUser, { auth: true });

// управление каталогом подарков
router.add('/admin/gifts', async ctx => {
  ctx.title('Подарки'); const reload = () => router.render();
  const d = await api.get('/api/gifts/catalog');
  const name = h('input.input', { maxlength: 128, placeholder: 'Название категории' });
  return [crumbs({ href: '/admin', title: 'Панель управления' }, { title: 'Подарки' }), ui.pageHead('Категории подарков'),
    ui.card(d.items.length ? h('div.list', d.items.map(k => h('div.list-item', h('a.row.nowrap.grow', { href: '/admin/gifts/' + k.id }, h('div.forum-ico', icon('gift', 22)), h('div.main', h('div.title', k.name))), h('span.badge', String(k.count)),
      ui.btn('', { ic: 'edit', small: true, onclick: async () => { const v = await ui.prompt('Название категории', k.name, { title: 'Переименовать' }); if (v) { await api.put('/api/gifts/cat/' + k.id, { name: v }); reload(); } } }),
      ui.btn('', { ic: 'trash', small: true, kind: 'danger', onclick: async () => { if (await ui.confirm(`Удалить категорию «${k.name}» со всеми подарками?`, { danger: true })) { await api.del('/api/gifts/cat/' + k.id); ui.ok('Категория удалена'); reload(); } } })))) : ui.empty('Нет категорий', 'gift')),
    h('div.card.pad.row.nowrap', name, ui.btn('Добавить', { ic: 'plus', kind: 'primary', onclick: async () => { await api.post('/api/gifts/cat', { name: name.value }); ui.ok('Категория добавлена'); reload(); } }))];
}, { auth: true, access: 'adm_panel_show' });
router.add('/admin/gifts/:cat', async ctx => {
  const cat = ctx.params.cat, reload = () => router.render();
  const d = await api.get('/api/gifts/catalog/' + cat);
  ctx.title(d.category.name);
  const name = h('input.input', { maxlength: 128, placeholder: 'Название' }), money = h('input.input', { type: 'number', min: 1, placeholder: 'Цена', style: { width: '110px' } }), emoji = h('input.input', { maxlength: 8, placeholder: 'Эмодзи', style: { width: '110px' } }), file = h('input', { type: 'file', accept: 'image/*' });
  return [crumbs({ href: '/admin/gifts', title: 'Подарки' }, { title: d.category.name }), ui.pageHead(d.category.name),
    ui.card(d.items.length ? h('div.list', d.items.map(g => h('div.list-item', giftPic(g, 40), h('div.main', h('div.title', g.name), h('div.small.muted', g.money, ' ', cur(d))),
      ui.btn('', { ic: 'edit', small: true, onclick: async () => {
        const n = await ui.prompt('Название', g.name, { title: 'Редактирование подарка' }); if (!n) return;
        const p = await ui.prompt('Цена', String(g.money), { title: 'Редактирование подарка' }); if (!p) return;
        await api.put('/api/gifts/item/' + g.id, { name: n, money: +p, emoji: g.emoji, category: +cat }); ui.ok('Подарок отредактирован'); reload(); } }),
      ui.btn('', { ic: 'trash', small: true, kind: 'danger', onclick: async () => { if (await ui.confirm('Удалить подарок?', { danger: true })) { await api.del('/api/gifts/item/' + g.id); ui.ok('Подарок удалён'); reload(); } } })))) : ui.empty('Нет подарков', 'gift')),
    h('div.card.pad.stack', h('h3', 'Добавить подарок'), name, h('div.row', money, emoji), h('div.field', h('label', 'Картинка (png/gif, необязательно, если указано эмодзи)'), file),
      ui.btn('Добавить', { ic: 'plus', kind: 'primary', onclick: async () => { await api.upload('/api/gifts/item', { category: cat, name: name.value, money: money.value, emoji: emoji.value, gift: file.files[0] || '' }); ui.ok('Подарок добавлен'); reload(); } }))];
}, { auth: true, access: 'adm_panel_show' });

// ───────── музыка
router.add('/user/music/:uid', async ctx => {
  const uid = ctx.params.uid, reload = () => router.render();
  const d = await api.get('/api/music/' + uid, { page: ctx.page });
  ctx.title('Музыка ' + d.owner.nick);
  const audio = h('audio', { controls: true, style: { width: '100%' } });
  let idx = -1; const rows = [];
  const play = k => { if (k < 0 || k >= d.items.length) return; idx = k; audio.src = d.items[k].src; audio.play().catch(() => {}); rows.forEach((r, j) => r.classList.toggle('active', j === k)); };
  audio.onended = () => play(idx + 1);
  const list = d.items.map((t, k) => { const r = h('div.list-item', ui.btn('', { ic: 'play', small: true, onclick: () => play(k) }), h('div.main', h('a.title', { href: t.link }, t.name), h('div.small.muted', t.size_str, ' · ', t.ras)),
    h('a.btn.small', { href: t.download, title: 'Скачать' }, icon('download', 16)), d.mine ? ui.btn('', { ic: 'trash', small: true, onclick: async () => { await api.post('/api/music/toggle/' + t.file); ui.ok('Трек удалён из плейлиста'); reload(); } }) : null); rows.push(r); return r; });
  return [crumbs({ href: '/id' + d.owner.id, title: d.owner.nick }, { title: 'Музыка' }), ui.pageHead('Музыка ' + d.owner.nick), d.items.length ? h('div.card.pad', audio) : null,
    ui.card(d.items.length ? h('div.list', list) : ui.empty('Нет треков в плейлисте', 'music')), ui.pager(d)];
});

// ───────── знакомства
router.add('/user/love', async ctx => {
  ctx.title('Знакомства');
  const o = ctx.query.orders || 'all';
  const d = await api.get('/api/love', { page: ctx.page, orders: o });
  return [ui.pageHead('Знакомства'), h('div.chips', [['all', 'Все'], ['woman', 'Девушки'], ['man', 'Парни']].map(([v, l]) => h('a.chip' + (o === v ? '.active' : ''), { href: '/user/love?orders=' + v }, l))),
    d.lider ? h('div.card.pad.row', ui.avatar(d.lider.user, 44), h('div.main', h('div.row', icon('crown', 16), ui.userLink(d.lider.user)), h('div', { html: d.lider.msg }), link('/user/liders', 'Все лидеры (' + d.lider.total + ')'))) : null,
    ui.card(d.items.length ? h('div.list', d.items.map(x => h('div.list-item', ui.avatar(x.user, 44), h('div.main', ui.userLink(x.user), h('div.small', { html: x.msg }))))) : ui.empty('Список анкет пуст', 'heart')), ui.pager(d)];
});
document.head.append(h('style', '.grid-gifts{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}.gift-tile{text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px}.list-item.active{background:var(--accent-soft,rgba(99,102,241,.12))}.badge.ok{background:#dcfce7;color:#166534}'));
