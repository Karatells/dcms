// Клиентская часть плагина «Город DCMS — Онлайн-Мегаполис» (ES-модуль)
import { h, api, ui, router, state, icon, fmt, bus, pluginWidgets } from '/js/core.js';
import { CityEngine, MUNICIPAL } from './engine.js';

const TIME_MODES = [
  { id: 'auto', label: '🌗 Авто' },
  { id: 'day', label: '☀️ День' },
  { id: 'sunset', label: '🌇 Закат' },
  { id: 'night', label: '🌙 Ночь' },
];

// ────────────────────────── ВИДЖЕТЫ ПЛАГИНА (Главная и Профиль) ──────────────────────────
pluginWidgets.register('home', async () => {
  try {
    const d = await api.get('/api/p/dcms-city/widget/home', null, { silent: true });
    return h('div.dc-widget-banner',
      h('div', { style: 'font-size:28px;line-height:1' }, '🏙️'),
      h('div.grow',
        h('div.row',
          h('b', 'Город DCMS'),
          h('span.badge.ok', `👥 ${d.onlineCount || 0} гуляют`),
          h('span.badge', `${d.totalCitizens || 0} жителей`),
        ),
        h('div.small.muted', d.me
          ? `${d.me.title} (Ур.${d.me.level}) · 💵 ${fmt.num(d.me.cash)} DC · ${d.me.job}`
          : 'Гуляй по 2.5D мегаполису, строй карьеру, покупай дома и открывай бизнесы!'),
      ),
      ui.btn('Войти в город', { kind: 'primary', small: true, href: '/p/dcms-city' }),
    );
  } catch { return null; }
});

pluginWidgets.register('profile', async ({ user }) => {
  if (!user || !user.id) return null;
  try {
    const d = await api.get('/api/p/dcms-city/widget/profile/' + user.id, null, { silent: true });
    if (!d || !d.found) return null;
    const plots = d.plots || [];
    return h('div.card.pad.stack',
      h('div.row',
        h('b.grow', `🏙️ Житель Города DCMS · ${d.title} (Ур.${d.level})`),
        ui.btn('Открыть город', { small: true, href: '/p/dcms-city' }),
      ),
      h('div.small.muted', `${d.job ? d.job.emoji + ' ' + d.job.name : ''} · ${d.vehicle ? d.vehicle.emoji + ' ' + d.vehicle.name : ''} · ⭐ Репутация: ${d.reputation || 0}`),
      plots.length ? h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...plots.map(p =>
        h('span.badge.primary', `${p.emoji} ${p.title} (Ур.${p.level}, ⭐${p.likes})`),
      )) : null,
    );
  } catch { return null; }
});

// ────────────────────────── ГЛАВНАЯ СТРАНИЦА ГОРОДА /p/dcms-city ──────────────────────────
router.add('/p/dcms-city', async ctx => {
  ctx.title('Город DCMS — Онлайн-Мегаполис');

  if (!state.user) {
    return [
      ui.pageHead('🏙️ Город DCMS'),
      h('div.card.pad.stack',
        h('p', 'Войдите в аккаунт, чтобы поселиться в 2.5D мегаполисе DCMS, гулять по улицам с другими игроками, строить карьеру и открывать бизнесы!'),
        h('div.row', ui.btn('Войти в аккаунт', { kind: 'primary', href: '/login' })),
      ),
    ];
  }

  let world = await api.get('/api/p/dcms-city/world');
  let timeIdx = 0;
  let isFull = false;

  const canvas = h('canvas.dc-canvas');
  const stage = h('div.dc-stage', canvas);
  const hudLeft = h('div.dc-hud-grp');
  const hudRight = h('div.dc-hud-grp');
  const navDock = h('div.dc-dock');
  const chatIn = h('input.dc-chat-in', { placeholder: 'Сказать в городской чат (облачко над головой)…', maxlength: 180 });
  const chatDock = h('form.dc-dock', {
    onsubmit: async e => {
      e.preventDefault();
      const text = chatIn.value.trim();
      if (!text) return;
      chatIn.value = '';
      await api.post('/api/p/dcms-city/chat', { text });
    },
  }, h('span', { style: 'font-size:15px' }, '💬'), chatIn, h('button.dc-btn.primary', { type: 'submit' }, 'Сказать'));

  stage.append(h('div.dc-hud-top', hudLeft, hudRight), h('div.dc-hud-bottom', navDock, chatDock));

  const engine = new CityEngine(canvas, {
    meUid: state.user.id,
    meNick: state.user.nick,
    onInteract: hit => handleInteract(hit),
    onMoveSync: (x, y) => { api.post('/api/p/dcms-city/move', { x, y }, { silent: true }).catch(() => {}); },
    onCameraChange: () => renderHud(),
  });
  engine.setWorld(world);
  setTimeout(() => {
    engine.startIntroFlyover();
    api.post('/api/p/dcms-city/move', { x: engine.player.x, y: engine.player.y }, { silent: true }).catch(() => {});
  }, 80);

  // Живые SSE события мегаполиса
  const offMove = bus.on('sse:plg_city_move', pos => {
    engine.updateOtherPlayer(pos);
    renderHud();
  });
  const offChat = bus.on('sse:plg_city_chat', msg => {
    if (!msg) return;
    engine.showBubble(msg.uid, msg.text);
  });
  const offEvent = bus.on('sse:plg_city_event', ev => {
    if (ev && ev.text) ui.toast('🏙️ ' + ev.text, 'ok');
    reloadWorld();
  });

  const syncTimer = setInterval(() => reloadWorld(), 35000);
  ctx.onLeave(() => {
    offMove && offMove();
    offChat && offChat();
    offEvent && offEvent();
    clearInterval(syncTimer);
    engine.destroy();
    document.body.style.overflow = '';
  });

  async function reloadWorld() {
    try {
      world = await api.get('/api/p/dcms-city/world', null, { silent: true });
      engine.setWorld(world);
      renderHud();
    } catch {}
  }

  function applyCitizen(r) {
    if (r.citizen) world.citizen = r.citizen;
    if (r.title) world.title = r.title;
    if (r.nextXp) world.nextXp = r.nextXp;
    if (r.plots) world.plots = r.plots;
    engine.setWorld(world);
    renderHud();
  }

  function handleInteract(hit) {
    if (!hit) return;
    if (hit.kind === 'municipal') {
      if (hit.obj.id === 'hall') openJobsModal();
      else if (hit.obj.id === 'cafe') openCafeModal();
      else if (hit.obj.id === 'uni') openUniModal();
      else if (hit.obj.id === 'shop') openShopModal();
    } else if (hit.kind === 'plot') {
      const fresh = (world.plots || []).find(p => p.id === hit.obj.id) || hit.obj;
      openPlotModal(fresh);
    }
  }

  // ───────── HUD ─────────
  function renderHud() {
    const c = world.citizen;
    if (!c) return;
    const onlineCnt = 1 + engine.others.size;
    hudLeft.replaceChildren(
      h('div.dc-pill', { title: `Опыт: ${c.xp}/${world.nextXp}` }, `⭐ Ур.${c.level} · ${world.title || 'Житель'}`),
      h('div.dc-pill', `💵 ${fmt.num(c.cash)} DC`),
      h('div.dc-pill', { title: 'Энергия (восстанавливается со временем или в кафе)' }, `⚡ ${c.energy}/100`),
      h('div.dc-pill', { title: 'Настроение (75+ даёт +25% к зарплате!)' }, `😊 ${c.mood}%`),
      h('div.dc-pill', `👥 ${onlineCnt}`),
    );
    const tm = TIME_MODES[timeIdx];
    hudRight.replaceChildren(
      h('button.dc-pill.dc-pill-btn' + (engine.tour ? '.active' : ''), {
        type: 'button', onclick: () => { engine.toggleTour(); renderHud(); },
      }, engine.tour ? '⏹ Стоп' : '🎥 Облёт'),
      h('button.dc-pill.dc-pill-btn', { type: 'button', title: 'На персонажа', onclick: () => engine.focusPlayer() }, '🎯'),
      h('button.dc-pill.dc-pill-btn', { type: 'button', onclick: () => engine.zoomBy(1.18) }, '＋'),
      h('button.dc-pill.dc-pill-btn', { type: 'button', onclick: () => engine.zoomBy(0.84) }, '−'),
      h('button.dc-pill.dc-pill-btn', {
        type: 'button',
        onclick: () => { timeIdx = (timeIdx + 1) % TIME_MODES.length; engine.setTimeMode(TIME_MODES[timeIdx].id); renderHud(); },
      }, tm.label),
      h('button.dc-pill.dc-pill-btn', {
        type: 'button', title: 'Во весь экран',
        onclick: () => {
          isFull = !isFull;
          stage.classList.toggle('dc-full', isFull);
          document.body.style.overflow = isFull ? 'hidden' : '';
          setTimeout(() => engine.focusPlayer(), 80);
          renderHud();
        },
      }, isFull ? '✕' : '⛶'),
    );

    const myPlot = (world.plots || []).find(p => p.ownerUid === state.user.id);
    navDock.replaceChildren(
      h('button.dc-btn.primary', { type: 'button', onclick: () => goToBuilding('hall') }, '🏛️ Работа'),
      h('button.dc-btn', { type: 'button', onclick: () => goToBuilding('cafe') }, '☕ Кафе'),
      h('button.dc-btn', { type: 'button', onclick: () => goToBuilding('uni') }, '🎓 Универ'),
      h('button.dc-btn', { type: 'button', onclick: () => goToBuilding('shop') }, '🛍️ Авто и Стиль'),
      myPlot ? h('button.dc-btn', {
        type: 'button',
        onclick: () => engine.walkToPoint(myPlot.x + 1, myPlot.y + 2.3, { kind: 'plot', obj: myPlot }),
      }, '🏡 Мой участок') : null,
      h('button.dc-btn', { type: 'button', onclick: () => openLeaderboardModal() }, '🏆 Топ жителей'),
    );
  }

  function goToBuilding(id) {
    const m = MUNICIPAL.find(x => x.id === id);
    if (!m) return;
    engine.walkToPoint(m.x + 1, m.y + 2.35, { kind: 'municipal', obj: m });
  }

  // ───────── МОДАЛКА: МЭРИЯ И РАБОТА ─────────
  function openJobsModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      const curJob = (world.jobs || []).find(j => j.id === c.job) || world.jobs[0];
      const exRate = world.exchangeDc || 0;
      body.replaceChildren(
        h('div.dc-box',
          h('div.row',
            h('div.grow',
              h('b', `Текущая работа: ${curJob.emoji} ${curJob.name}`),
              h('div.small.muted', `Зарплата: ~${curJob.pay} DC · +${curJob.xp} XP · Расход: ${curJob.energy} ⚡` + (c.mood >= 75 ? ' · 🔥 +25% за настроение!' : '')),
            ),
            ui.btn('💼 Отработать смену', {
              kind: 'primary',
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/job/work', {});
                applyCitizen(r);
                engine.spawnFloat(engine.player.x, engine.player.y, `+${r.pay} DC  +${r.xp} XP`);
                ui.ok(`Смена завершена! Заработано +${r.pay} DC`);
                if (r.leveled) ui.ok(`🎉 Новый уровень ${r.citizen.level}!`);
                fill();
              },
            }),
          ),
        ),
        h('b', '📈 Карьерная лестница'),
        ...(world.jobs || []).map(j => {
          const isCur = c.job === j.id;
          const ok = c.level >= j.reqLvl && (c.skills.intellect || 1) >= j.reqInt && (c.skills.charisma || 1) >= j.reqCha && (c.skills.business || 1) >= j.reqBus;
          return h('div.dc-box',
            h('div.row',
              h('div.grow',
                h('b', `${j.emoji} ${j.name}`),
                h('div.small.muted', `Оплата: ${j.pay} DC · Требования: Ур.${j.reqLvl}, 🧠${j.reqInt}, 💬${j.reqCha}, 📊${j.reqBus}`),
              ),
              isCur ? h('span.badge.ok', 'Работаете') : ui.btn(ok ? 'Устроиться' : 'Недоступно', {
                small: true, kind: ok ? 'primary' : '', disabled: !ok,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/job/select', { job: j.id });
                  applyCitizen(r); ui.ok('Вы устроились: ' + j.name); fill();
                },
              }),
            ),
          );
        }),
        exRate > 0 ? h('div.dc-box',
          h('div.row',
            h('div.grow', h('b', '💎 Обмен на баллы сайта DCMS'), h('div.small.muted', `${fmt.num(exRate)} DC → +10 баллов в профиль`)),
            ui.btn(`Обменять (${exRate} DC)`, {
              small: true, disabled: c.cash < exRate,
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/exchange', {});
                applyCitizen(r); ui.ok('Начислено +10 баллов в ваш профиль!'); fill();
              },
            }),
          ),
        ) : null,
      );
    }
    fill();
    ui.modal({ title: '🏛️ Мэрия и Биржа труда', body, wide: true });
  }

  // ───────── МОДАЛКА: КАФЕ ─────────
  function openCafeModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(
        h('div.small.muted', `Ваша энергия: ⚡ ${c.energy}/100 · Настроение: 😊 ${c.mood}% · Баланс: 💵 ${fmt.num(c.cash)} DC`),
        ...(world.cafe || []).map(it => h('div.dc-box',
          h('div.row',
            h('div.grow', h('b', `${it.emoji} ${it.name}`), h('div.small.muted', `+${it.energy} ⚡ энергии · +${it.mood}% 😊 настроения`)),
            ui.btn(`Заказать (${it.price} DC)`, {
              small: true, kind: 'primary', disabled: c.cash < it.price,
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/cafe/eat', { id: it.id });
                applyCitizen(r);
                engine.spawnFloat(engine.player.x, engine.player.y, `+${it.energy} ⚡`, '#4ade80');
                fill();
              },
            }),
          ),
        )),
      );
    }
    fill();
    ui.modal({ title: '☕ Городское кафе «Уют»', body });
  }

  // ───────── МОДАЛКА: УНИВЕРСИТЕТ ─────────
  function openUniModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(
        h('div.small.muted', `Навыки открывают престижные профессии и прибыльные бизнесы. Энергия: ⚡ ${c.energy}/100`),
        ...(world.courses || []).map(cr => {
          const cur = (c.skills && c.skills[cr.id]) || 1;
          const cost = Math.round(cr.cost * (1 + (cur - 1) * 0.35));
          return h('div.dc-box',
            h('div.row',
              h('div.grow',
                h('b', `${cr.emoji} ${cr.name} (Ур. ${cur}/20)`),
                h('div.small.muted', `Расход: ${cr.energy} ⚡ · Награда: +1 навык, +${cr.xp} XP`),
              ),
              cur >= 20 ? h('span.badge.ok', 'MAX') : ui.btn(`Учиться (${cost} DC)`, {
                small: true, kind: 'primary', disabled: c.cash < cost || c.energy < cr.energy,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/uni/study', { id: cr.id });
                  applyCitizen(r);
                  engine.spawnFloat(engine.player.x, engine.player.y, `${cr.emoji} Ур.${r.newVal}!`, '#38bdf8');
                  fill();
                },
              }),
            ),
          );
        }),
      );
    }
    fill();
    ui.modal({ title: '🎓 Университет DCMS', body, wide: true });
  }

  // ───────── МОДАЛКА: АВТОСАЛОН И СТИЛЬ ─────────
  function openShopModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      const coats = ['#6366f1', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#1e293b'];
      const hats = [['none', 'Без шапки'], ['cap', '🧢 Кепка'], ['beret', '🎨 Берет'], ['headphones', '🎧 Наушники'], ['crown', '👑 Корона']];
      body.replaceChildren(
        h('b', '🚗 Транспорт (ускоряет передвижение по карте)'),
        ...(world.vehicles || []).map(v => {
          const owned = (c.ownedVehicles || []).includes(v.id);
          const active = c.vehicle === v.id;
          return h('div.dc-box',
            h('div.row',
              h('div.grow', h('b', `${v.emoji} ${v.name}`), h('div.small.muted', `Скорость: ×${v.speed}`)),
              active ? h('span.badge.ok', 'Используется')
                : ui.btn(owned ? 'Выбрать' : `Купить (${v.price} DC)`, {
                  small: true, kind: 'primary', disabled: !owned && c.cash < v.price,
                  onclick: async () => {
                    const r = await api.post('/api/p/dcms-city/shop/vehicle', { vehicle: v.id });
                    applyCitizen(r); ui.ok('Транспорт обновлён!'); fill();
                  },
                }),
            ),
          );
        }),
        h('b', '👔 Внешний вид персонажа'),
        h('div.dc-box',
          h('div.small.muted', 'Цвет куртки / автомобиля:'),
          h('div.row', ...coats.map(col => h('button', {
            type: 'button',
            style: `width:28px;height:28px;border-radius:50%;border:2px solid ${c.style.coat === col ? '#facc15' : 'transparent'};background:${col};cursor:pointer`,
            onclick: async () => {
              const r = await api.post('/api/p/dcms-city/shop/style', { coat: col });
              applyCitizen(r); fill();
            },
          }))),
          h('div.small.muted', 'Головной убор:'),
          h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...hats.map(([hid, lbl]) => ui.btn(lbl, {
            small: true, kind: c.style.hat === hid ? 'primary' : '',
            onclick: async () => {
              const r = await api.post('/api/p/dcms-city/shop/style', { hat: hid });
              applyCitizen(r); fill();
            },
          }))),
        ),
      );
    }
    fill();
    ui.modal({ title: '🛍️ Автосалон и Стиль', body, wide: true });
  }

  // ───────── МОДАЛКА: УЧАСТОК / ДОМ / БИЗНЕС ─────────
  function openPlotModal(plotInit) {
    let pid = plotInit.id;
    const body = h('div.stack');
    const mo = ui.modal({ title: `🏡 Участок · ${plotInit.district}`, body, wide: true });

    function fill() {
      const p = (world.plots || []).find(x => x.id === pid) || plotInit;
      const c = world.citizen;

      // 1. Свободный участок
      if (!p.ownerUid) {
        body.replaceChildren(
          h('div.dc-box',
            h('b', `🏷️ Свободная земля в районе «${p.district}»`),
            h('div.small.muted', 'Купите участок, чтобы построить свой дом, настроить вывеску или открыть прибыльный бизнес!'),
            h('div.row',
              ui.btn(`Купить участок за ${fmt.num(p.price)} DC`, {
                kind: 'primary', disabled: c.cash < p.price,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/plot/buy', { id: p.id });
                  applyCitizen(r);
                  engine.spawnFloat(p.x + 1, p.y + 1, '🏡 КУПЛЕНО!', '#4ade80');
                  ui.ok('Поздравляем с покупкой недвижимости!');
                  fill();
                },
              }),
            ),
          ),
        );
        return;
      }

      const bt = (world.buildings || []).find(b => b.id === p.bldType) || world.buildings[0];
      const isMine = p.ownerUid === state.user.id;
      const totalVault = (p.pendingIncome || 0) + (p.vault || 0);
      const upCost = Math.round(bt.buildCost * (0.85 * (p.level || 1)));

      const guestIn = h('input.input', { placeholder: 'Оставить запись в гостевой книге дома…', maxlength: 140 });
      const guestForm = h('form.row', {
        onsubmit: async e => {
          e.preventDefault();
          if (!guestIn.value.trim()) return;
          const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'guestbook', text: guestIn.value.trim() });
          applyCitizen(r); guestIn.value = ''; fill();
        },
      }, h('div.grow', guestIn), h('button.btn.sm.primary', { type: 'submit' }, 'Написать'));

      const ownerControls = [];
      if (isMine) {
        const titleIn = h('input.input', { value: p.title || '', placeholder: 'Название дома / бизнеса', maxlength: 36 });
        const mottoIn = h('input.input', { value: p.motto || '', placeholder: 'Приветствие гостям', maxlength: 100 });
        const roofIn = h('input', { type: 'color', value: p.roofColor || '#e11d48' });
        const wallIn = h('input', { type: 'color', value: p.wallColor || '#f8fafc' });
        ownerControls.push(
          h('div.dc-box',
            h('div.row',
              h('div.grow', h('b', `💰 Касса: ${fmt.num(totalVault)} DC`), h('div.small.muted', `Доход ~${Math.round(bt.incomeHr * (1 + (p.level - 1) * 0.45))} DC/час`)),
              ui.btn('Забрать выручку', {
                small: true, kind: 'primary', disabled: totalVault <= 0,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'collect' });
                  applyCitizen(r); engine.spawnFloat(p.x + 1, p.y + 1, `+${r.collected} DC`); ui.ok(`Собрано +${r.collected} DC!`); fill();
                },
              }),
              p.level < 5 ? ui.btn(`Улучшить Ур.${p.level + 1} (${upCost} DC)`, {
                small: true, disabled: c.cash < upCost,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'upgrade' });
                  applyCitizen(r); ui.ok(`Здание улучшено до ${p.level + 1} уровня!`); fill();
                },
              }) : h('span.badge.ok', 'MAX Ур.5'),
            ),
          ),
          h('details.dc-box',
            h('summary', { style: 'cursor:pointer;font-weight:600' }, '🏢 Открыть / сменить бизнес на участке'),
            h('div.stack', { style: 'margin-top:8px' }, ...(world.buildings || []).map(b => h('div.row',
              h('div.grow', h('b', `${b.emoji} ${b.name}`), h('div.small.muted', `${b.incomeHr} DC/час · Бизнес-навык: ${b.reqBus} · ${b.desc}`)),
              p.bldType === b.id ? h('span.badge.ok', 'Построено') : ui.btn(`Построить (${b.buildCost} DC)`, {
                small: true, disabled: c.cash < b.buildCost || (c.skills.business || 1) < b.reqBus,
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, bldType: b.id });
                  applyCitizen(r); ui.ok(`Построено: ${b.name}!`); fill();
                },
              }),
            ))),
          ),
          h('details.dc-box',
            h('summary', { style: 'cursor:pointer;font-weight:600' }, '🎨 Вывеска и цвета здания'),
            h('div.stack', { style: 'margin-top:8px' },
              titleIn, mottoIn,
              h('div.row', h('label.small', 'Крыша: ', roofIn), h('label.small', 'Стены: ', wallIn), ui.btn('Сохранить', {
                small: true, kind: 'primary',
                onclick: async () => {
                  const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'customize', title: titleIn.value, motto: mottoIn.value, roofColor: roofIn.value, wallColor: wallIn.value });
                  applyCitizen(r); ui.ok('Оформление сохранено!'); fill();
                },
              })),
            ),
          ),
        );
      } else {
        ownerControls.push(
          h('div.row',
            ui.btn('⭐ Оценить дом (+20 DC)', {
              small: true, kind: 'primary',
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'like' });
                applyCitizen(r); engine.spawnFloat(p.x + 1, p.y + 1, '⭐ +20 DC'); ui.ok('Вы оценили участок и получили +20 DC!'); fill();
              },
            }),
            bt.isBiz ? ui.btn(`${bt.emoji} Воспользоваться бизнесом (25 DC → +35 ⚡)`, {
              small: true,
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'service' });
                applyCitizen(r); engine.spawnFloat(p.x + 1, p.y + 1, '+35 ⚡', '#4ade80'); ui.ok('Отличный сервис! +35 энергии и +22% настроения!'); fill();
              },
            }) : null,
            p.owner ? ui.btn('Профиль владельца', { small: true, href: '/id' + p.ownerUid, onclick: () => mo.close() }) : null,
          ),
        );
      }

      body.replaceChildren(
        h('div.dc-box',
          h('div.row',
            p.owner ? ui.avatar(p.owner, 38) : null,
            h('div.grow',
              h('b', `${bt.emoji} ${p.title || bt.name} · Ур.${p.level}`),
              h('div.small.muted', `Владелец: ${p.owner ? p.owner.nick : 'ID ' + p.ownerUid} · ⭐ Лайков: ${p.likes || 0}`),
              p.motto ? h('div.small', '«', p.motto, '»') : null,
            ),
          ),
        ),
        ...ownerControls,
        h('div.dc-box',
          h('b', `📖 Гостевая книга (${(p.guestbook || []).length})`),
          guestForm,
          ...(p.guestbook || []).slice(0, 6).map(g => h('div.small', h('b', g.nick), ': ', g.text, ' ', h('span.muted', fmt.ago(g.time)))),
        ),
      );
    }
    fill();
  }

  // ───────── МОДАЛКА: РЕЙТИНГ ЖИТЕЛЕЙ ─────────
  async function openLeaderboardModal() {
    const res = await api.get('/api/p/dcms-city/leaderboard');
    const items = res.items || [];
    ui.modal({
      title: `🏆 Топ жителей Города DCMS (${res.total || items.length})`,
      wide: true,
      body: items.length ? h('div.list', ...items.map((it, i) => h('div.list-item',
        h('b', { style: 'width:26px;text-align:center' }, i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`),
        it.user ? ui.avatar(it.user, 34) : null,
        h('div.main',
          h('div.title', it.user ? ui.userLink(it.user) : 'ID ' + it.uid, ' ', h('span.badge', `Ур.${it.level} · ${it.title}`)),
          h('div.small.muted', `💵 ${fmt.num(it.cash)} DC · ⭐ ${it.reputation} · ${it.job}`),
        ),
      ))) : ui.empty('Жителей пока нет'),
    });
  }

  renderHud();

  return [
    ui.pageHead('🏙️ Город DCMS',
      h('span.small.muted', 'Кликайте по карте или используйте WASD для прогулки. Заходите в здания и на участки соседей!'),
    ),
    stage,
  ];
});

// ────────────────────────── АДМИН-СТРАНИЦА /admin/p/dcms-city ──────────────────────────
router.add('/admin/p/dcms-city', async ctx => {
  ctx.title('Админка: Город DCMS');
  const d = await api.get('/api/p/dcms-city/admin/stats');
  const players = d.players || [];
  const uidIn = h('input.input', { type: 'number', placeholder: 'ID игрока', style: 'max-width:160px' });
  const cashIn = h('input.input', { type: 'number', value: '1000', placeholder: 'Сумма DC', style: 'max-width:160px' });

  const grantForm = h('form.card.pad.stack', {
    onsubmit: async e => {
      e.preventDefault();
      if (!Number(uidIn.value)) { ui.toast('Укажите ID игрока', 'error'); return; }
      await api.post('/api/p/dcms-city/admin/grant', { uid: Number(uidIn.value), cash: Number(cashIn.value || 0) });
      ui.ok('Грант выдан жителю!');
      router.render();
    },
  },
    h('b', '🏛️ Выдать грант мэрии жителю'),
    h('div.row', uidIn, cashIn, h('button.btn.primary', { type: 'submit' }, 'Выдать DC')),
  );

  return [
    ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { href: '/admin/plugins', title: 'Плагины' }, { title: 'Город DCMS' }]),
    ui.pageHead('🏙️ Управление: Город DCMS',
      ui.btn('Настройки плагина', { small: true, href: '/admin/plugins' }),
      ui.btn('Открыть город', { small: true, kind: 'primary', href: '/p/dcms-city' }),
    ),
    h('div.stat-grid',
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalCitizens || 0)), h('div.stat-lbl', 'Жителей')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.onlineCount || 0)), h('div.stat-lbl', 'Сейчас гуляют')),
      h('div.stat-card', h('div.stat-val', `${d.ownedPlots || 0}/${d.totalPlots || 24}`), h('div.stat-lbl', 'Застроено участков')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalCash || 0)), h('div.stat-lbl', 'DC в экономике')),
    ),
    grantForm,
    h('div.card',
      h('div.card-title', icon('users', 17), 'Жители мегаполиса'),
      players.length ? h('div.list', players.map(p => h('div.list-item',
        p.user ? ui.avatar(p.user, 34) : null,
        h('div.main',
          h('div.title', p.user ? ui.userLink(p.user) : 'ID ' + p.uid, ' ', h('span.badge', `Ур.${p.level}`)),
          h('div.small.muted', `ID: ${p.uid} · 💵 ${fmt.num(p.cash)} DC · ${fmt.ago(p.updatedAt)}`),
        ),
        ui.btn('Выбрать для гранта', { small: true, onclick: () => { uidIn.value = String(p.uid); uidIn.focus(); } }),
      ))) : ui.empty('Жителей пока нет'),
    ),
  ];
}, { auth: true, access: 'adm_panel_show' });
