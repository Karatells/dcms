// Клиентская часть плагина «Город DCMS» v2.0 (мобильный HUD, Fullscreen + Альбом,
// джойстик, миссии А→Б, терраформинг Мэра, АЗС/Клиника/Банк/Такси, виджеты)
import { h, api, ui, router, state, icon, fmt, bus, pluginWidgets } from '/js/core.js';
import { CityEngine, MUNICIPAL } from './engine.js';

const TIME_MODES = [
  { id: 'auto', label: '🌗 Авто' },
  { id: 'day', label: '☀️ День' },
  { id: 'sunset', label: '🌇 Закат' },
  { id: 'night', label: '🌙 Ночь' },
];

const TERRA_BRUSHES = [
  ['grass', '🌿 Газон'], ['hill', '⛰️ Холм'], ['mountain', '🏔️ Гора'],
  ['water', '💧 Вода'], ['sand', '🏖️ Пляж'], ['road', '🛣️ Дорога'],
  ['bridge', '🌉 Мост'], ['park', '🌳 Парк'], ['reset', '↩️ Сброс'],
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
          h('span.badge.ok', `👥 ${d.onlineCount || 0} в городе`),
          h('span.badge', `${d.totalCitizens || 0} жителей`),
        ),
        h('div.small.muted', d.me
          ? `${d.me.title} (Ур.${d.me.level}) · 💵 ${fmt.num(d.me.cash)} DC · ${d.me.job}`
          : 'Большой 2.5D островной мегаполис: транспорт, миссии А→Б, бизнесы и дома!'),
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
        h('p', 'Войдите в аккаунт, чтобы поселиться в 2.5D мегаполисе DCMS, ездить на собственном транспорте, выполнять заказы доставки и строить бизнесы!'),
        h('div.row', ui.btn('Войти в аккаунт', { kind: 'primary', href: '/login' })),
      ),
    ];
  }

  let world = await api.get('/api/p/dcms-city/world');
  let timeIdx = 0;
  let isFull = false;
  let showChat = false;
  let showJoy = ('ontouchstart' in window) || window.innerWidth < 860;
  let terraOpen = false;
  let terraBrush = 'grass';
  let nearObj = null;

  const canvas = h('canvas.dc-canvas');
  const stage = h('div.dc-stage', canvas);
  const hudLeft = h('div.dc-hud-grp');
  const hudRight = h('div.dc-hud-grp');
  const missionBar = h('div.dc-mission-bar', { style: 'display:none' });
  const terraBar = h('div.dc-terra-bar', { style: 'display:none' });
  const actFab = h('button.dc-act-fab', { type: 'button', style: 'display:none' });
  const navDock = h('div.dc-dock');

  const chatIn = h('input.dc-chat-in', { placeholder: 'Сказать в городской чат…', maxlength: 180 });
  const chatDock = h('form.dc-dock', {
    style: 'display:none',
    onsubmit: async e => {
      e.preventDefault();
      const text = chatIn.value.trim();
      if (!text) return;
      chatIn.value = '';
      await api.post('/api/p/dcms-city/chat', { text });
    },
  }, h('span', '💬'), chatIn, h('button.dc-btn.primary', { type: 'submit' }, 'Сказать'));

  // Виртуальный джойстик (для мобильных и тач-устройств)
  const joyKnob = h('div.dc-joy-knob');
  const joyZone = h('div.dc-joy-zone', joyKnob);
  let joyPid = null;
  function updateJoy(e) {
    const r = joyZone.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const maxR = r.width * 0.38;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    engine.setJoystick(dx / maxR, dy / maxR);
  }
  joyZone.addEventListener('pointerdown', e => {
    e.stopPropagation();
    joyPid = e.pointerId;
    joyZone.setPointerCapture(e.pointerId);
    updateJoy(e);
  });
  joyZone.addEventListener('pointermove', e => { if (e.pointerId === joyPid) { e.stopPropagation(); updateJoy(e); } });
  const endJoy = e => {
    if (e.pointerId !== joyPid) return;
    joyPid = null;
    joyKnob.style.transform = 'translate(0,0)';
    engine.setJoystick(0, 0);
  };
  joyZone.addEventListener('pointerup', endJoy);
  joyZone.addEventListener('pointercancel', endJoy);

  stage.append(
    h('div.dc-hud-top', hudLeft, hudRight),
    missionBar,
    terraBar,
    joyZone,
    actFab,
    h('div.dc-hud-bottom', chatDock, navDock),
  );

  const engine = new CityEngine(canvas, {
    meUid: state.user.id,
    meNick: state.user.nick,
    onInteract: hit => handleInteract(hit),
    onMoveSync: (x, y, dist) => {
      api.post('/api/p/dcms-city/move', { x, y, dist }, { silent: true })
        .then(r => { if (r && r.fuel !== undefined && world.citizen) { world.citizen.fuel = r.fuel; engine.player.fuel = r.fuel; renderHud(); } })
        .catch(() => {});
    },
    onCameraChange: () => renderHud(),
    onNearChange: near => {
      nearObj = near;
      if (near) {
        actFab.textContent = near.label;
        actFab.style.display = '';
      } else {
        actFab.style.display = 'none';
      }
    },
    onTerraform: async (x, y, kind) => {
      try {
        await api.post('/api/p/dcms-city/terraform', { x, y, kind });
        engine.applyTerrainPatch(x, y, kind);
      } catch {}
    },
  });
  engine.setWorld(world);
  setTimeout(() => {
    engine.startIntroFlyover();
    api.post('/api/p/dcms-city/move', { x: engine.player.x, y: engine.player.y, dist: 0 }, { silent: true }).catch(() => {});
  }, 80);

  actFab.onclick = () => { if (nearObj) handleInteract(nearObj); };

  // Fullscreen + альбомная ориентация на мобильных
  async function toggleFullscreen(forceLandscape = false) {
    try {
      if (!isFull) {
        isFull = true;
        stage.classList.add('dc-full');
        document.body.style.overflow = 'hidden';
        const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
        if (req) await req.call(stage).catch(() => {});
        if (forceLandscape && screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock('landscape').catch(() => {});
        }
      } else {
        isFull = false;
        stage.classList.remove('dc-full');
        document.body.style.overflow = '';
        if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen().catch(() => {});
        if (screen.orientation && screen.orientation.unlock) { try { screen.orientation.unlock(); } catch {} }
      }
    } catch {}
    setTimeout(() => engine.focusPlayer(), 120);
    renderHud();
  }

  const onFsChange = () => {
    if (!document.fullscreenElement && isFull) {
      isFull = false;
      stage.classList.remove('dc-full');
      document.body.style.overflow = '';
      renderHud();
    }
  };
  document.addEventListener('fullscreenchange', onFsChange);

  // Живые SSE события
  const offMove = bus.on('sse:plg_city_move', pos => { engine.updateOtherPlayer(pos); renderHud(); });
  const offChat = bus.on('sse:plg_city_chat', msg => { if (msg) engine.showBubble(msg.uid, msg.text); });
  const offTerr = bus.on('sse:plg_city_terrain', ev => { if (ev) engine.applyTerrainPatch(ev.x, ev.y, ev.kind); });
  const offEvent = bus.on('sse:plg_city_event', ev => { if (ev && ev.text) ui.toast('🏙️ ' + ev.text, 'ok'); reloadWorld(); });

  const syncTimer = setInterval(() => reloadWorld(), 35000);
  ctx.onLeave(() => {
    document.removeEventListener('fullscreenchange', onFsChange);
    offMove && offMove();
    offChat && offChat();
    offTerr && offTerr();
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

  async function handleInteract(hit) {
    if (!hit) return;
    if (hit.kind === 'mission') {
      try {
        const r = await api.post('/api/p/dcms-city/mission/step', { x: engine.player.x, y: engine.player.y });
        applyCitizen(r);
        if (r.stage === 'deliver') {
          engine.spawnFloat(engine.player.x, engine.player.y, '📦 ЗАБРАНО! В ТОЧКУ Б!', '#4ade80');
          ui.ok(`Груз получен! Доставьте в: ${r.mission.to.name}`);
        } else if (r.stage === 'done') {
          engine.spawnFloat(engine.player.x, engine.player.y, `+${r.pay} DC  +${r.xp} XP`, '#fde047');
          ui.ok(`Заказ выполнен! +${r.pay} DC` + (r.fast ? ' (🔥 бонус +30% за скорость!)' : ''));
          if (r.leveled) ui.ok(`🎉 Поздравляем! Вы достигли ${r.citizen.level} уровня!`);
        }
      } catch {}
      return;
    }
    if (hit.kind === 'municipal') {
      const id = hit.obj.id;
      if (id === 'hall') openJobsModal();
      else if (id === 'cafe' || id === 'pizza') openCafeModal();
      else if (id === 'uni') openUniModal();
      else if (id === 'shop') openShopModal();
      else if (id === 'gas') openGasModal();
      else if (id === 'clinic') openClinicModal();
      else if (id === 'bank') openBankModal();
      else if (id === 'port') openJobsModal();
      else if (id === 'park') ui.ok('🎡 Вы в городском парке! Свежий воздух поднимает настроение.');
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
    const usesFuel = ['scooter', 'sedan', 'car'].includes(c.vehicle);

    hudLeft.replaceChildren(
      h('div.dc-pill', `⭐ Ур.${c.level}`),
      h('div.dc-pill', `💵 ${fmt.num(c.cash)}`),
      h('div.dc-pill', `⚡ ${c.energy}`),
      usesFuel ? h('div.dc-pill', { style: c.fuel < 15 ? 'border-color:#ef4444;color:#fca5a5' : '' }, `⛽ ${Math.round(c.fuel)}%`) : null,
      h('div.dc-pill', `👥 ${onlineCnt}`),
    );

    const tm = TIME_MODES[timeIdx];
    hudRight.replaceChildren(
      h('button.dc-pill.dc-pill-btn' + (engine.tour ? '.active' : ''), { type: 'button', onclick: () => { engine.toggleTour(); renderHud(); } }, engine.tour ? '⏹' : '🎥'),
      h('button.dc-pill.dc-pill-btn', { type: 'button', title: 'На персонажа', onclick: () => engine.focusPlayer() }, '🎯'),
      h('button.dc-pill.dc-pill-btn' + (showJoy ? '.active' : ''), { type: 'button', title: 'Джойстик', onclick: () => { showJoy = !showJoy; renderHud(); } }, '🎮'),
      world.isMayor ? h('button.dc-pill.dc-pill-btn' + (terraOpen ? '.active' : ''), {
        type: 'button', title: 'Терраформирование (Мэр)',
        onclick: () => {
          terraOpen = !terraOpen;
          engine.setTerraformBrush(terraOpen ? terraBrush : null);
          renderHud();
        },
      }, '🏗️') : null,
      h('button.dc-pill.dc-pill-btn', {
        type: 'button', title: 'Время суток',
        onclick: () => { timeIdx = (timeIdx + 1) % TIME_MODES.length; engine.setTimeMode(TIME_MODES[timeIdx].id); renderHud(); },
      }, tm.label.split(' ')[0]),
      h('button.dc-pill.dc-pill-btn', { type: 'button', title: 'Альбомный полный экран', onclick: () => toggleFullscreen(true) }, '📱🔄'),
      h('button.dc-pill.dc-pill-btn' + (isFull ? '.active' : ''), { type: 'button', title: 'Во весь экран', onclick: () => toggleFullscreen(false) }, isFull ? '✕' : '⛶'),
    );

    joyZone.style.display = showJoy ? 'flex' : 'none';
    chatDock.style.display = showChat ? 'flex' : 'none';

    // Панель терраформирования Мэра
    if (terraOpen && world.isMayor) {
      terraBar.style.display = 'flex';
      terraBar.replaceChildren(...TERRA_BRUSHES.map(([k, lbl]) => h('button.dc-btn' + (terraBrush === k ? '.gold' : ''), {
        type: 'button',
        onclick: () => { terraBrush = k; engine.setTerraformBrush(k); renderHud(); },
      }, lbl)));
    } else {
      terraBar.style.display = 'none';
    }

    // Баннер активной миссии А→Б
    const m = c.mission;
    if (m && !terraOpen) {
      missionBar.style.display = 'flex';
      const stepTxt = m.stage === 'pickup'
        ? `1/2 Забери ${m.item}: ${m.from.emoji} ${m.from.name}`
        : `2/2 Доставь ${m.item}: ${m.to.emoji} ${m.to.name}`;
      missionBar.replaceChildren(
        h('div.grow', h('b', `${m.emoji} Заказ (~${m.basePay} DC)`), h('div', stepTxt)),
        h('button.dc-btn', {
          type: 'button',
          onclick: async () => {
            const r = await api.post('/api/p/dcms-city/mission/cancel', {});
            applyCitizen(r); ui.toast('Заказ отменён');
          },
        }, '✕'),
      );
    } else {
      missionBar.style.display = 'none';
    }

    // Нижняя навигация (GPS-маршруты, заказ, такси, чат, рейтинг)
    const myPlot = (world.plots || []).find(p => p.ownerUid === state.user.id);
    navDock.replaceChildren(
      !m ? h('button.dc-btn.gold', {
        type: 'button',
        onclick: async () => {
          const r = await api.post('/api/p/dcms-city/mission/start', {});
          applyCitizen(r);
          ui.ok(`Новый заказ! Доберитесь до: ${r.mission.from.name}`);
        },
      }, '📋 Взять заказ') : null,
      h('button.dc-btn.primary', { type: 'button', onclick: () => openNavModal() }, '🧭 Навигатор / Такси'),
      h('button.dc-btn', { type: 'button', onclick: () => openJobsModal() }, '💼 Карьера'),
      myPlot ? h('button.dc-btn', {
        type: 'button',
        onclick: () => {
          engine.setGpsTarget({ x: myPlot.x + 1, y: myPlot.y + 2, label: myPlot.title || 'Мой участок' });
          ui.ok('Маршрут к вашему участку проложен на навигаторе!');
        },
      }, '🏡 Мой дом') : null,
      h('button.dc-btn', { type: 'button', onclick: () => { showChat = !showChat; renderHud(); if (showChat) chatIn.focus(); } }, '💬 Чат'),
      h('button.dc-btn', { type: 'button', onclick: () => openLeaderboardModal() }, '🏆 Топ'),
    );
  }

  // ───────── МОДАЛКА: НАВИГАТОР И ТАКСИ ─────────
  function openNavModal() {
    const body = h('div.stack',
      h('div.small.muted', 'Поставьте GPS-маршрут бесплатно (и доберитесь на своём транспорте) или вызовите такси за 35 DC.'),
      ...MUNICIPAL.map(lm => {
        const distM = Math.round(Math.hypot(engine.player.x - (lm.x + 1), engine.player.y - (lm.y + 2)) * 12);
        return h('div.dc-box',
          h('div.row',
            h('div.grow', h('b', `${lm.emoji} ${lm.name}`), h('div.small.muted', `Дистанция: ~${distM} м`)),
            ui.btn('📍 GPS', {
              small: true, kind: 'primary',
              onclick: () => { engine.setGpsTarget({ x: lm.x + 1, y: lm.y + 2.2, label: lm.name }); mo.close(); ui.ok('Маршрут проложен: ' + lm.name); },
            }),
            ui.btn('🚕 35 DC', {
              small: true,
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/taxi/ride', { to: lm.id });
                applyCitizen(r); engine.teleportTo(r.x, r.y); mo.close(); ui.ok('Такси доставило вас к: ' + lm.name);
              },
            }),
          ),
        );
      }),
    );
    const mo = ui.modal({ title: '🧭 Городской навигатор и Такси', body, wide: true });
  }

  // ───────── МОДАЛКА: КАРЬЕРА И МИССИИ ─────────
  function openJobsModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      const curJob = (world.jobs || []).find(j => j.id === c.job) || world.jobs[0];
      body.replaceChildren(
        h('div.dc-box',
          h('div.row',
            h('div.grow',
              h('b', `Текущая профессия: ${curJob.emoji} ${curJob.name}`),
              h('div.small.muted', `${curJob.desc} · ~${curJob.pay} DC / заказ · ${curJob.energy} ⚡`),
            ),
            !c.mission ? ui.btn('📋 Взять заказ (А → Б)', {
              kind: 'primary',
              onclick: async () => {
                const r = await api.post('/api/p/dcms-city/mission/start', {});
                applyCitizen(r); mo.close(); ui.ok(`Заказ взят! Езжайте в точку А: ${r.mission.from.name}`);
              },
            }) : h('span.badge.ok', 'Заказ активен'),
          ),
        ),
        h('b', '📈 Карьерная лестница'),
        ...(world.jobs || []).map(j => {
          const isCur = c.job === j.id;
          const hasVeh = !j.reqVeh || (c.ownedVehicles || []).length > 1;
          const ok = c.level >= j.reqLvl && (c.skills.intellect || 1) >= j.reqInt && (c.skills.charisma || 1) >= j.reqCha && (c.skills.business || 1) >= j.reqBus && hasVeh;
          return h('div.dc-box',
            h('div.row',
              h('div.grow',
                h('b', `${j.emoji} ${j.name}`),
                h('div.small.muted', `~${j.pay} DC · Ур.${j.reqLvl}, 🧠${j.reqInt}, 💬${j.reqCha}, 📊${j.reqBus}` + (j.reqVeh ? ' + 🚲 транспорт' : '')),
              ),
              isCur ? h('span.badge.ok', 'Работаете') : ui.btn(ok ? 'Устроиться' : 'Недоступно', {
                small: true, kind: ok ? 'primary' : '', disabled: !ok,
                onclick: async () => { const r = await api.post('/api/p/dcms-city/job/select', { job: j.id }); applyCitizen(r); fill(); },
              }),
            ),
          );
        }),
      );
    }
    fill();
    const mo = ui.modal({ title: '🏛️ Мэрия и Биржа труда', body, wide: true });
  }

  // ───────── АЗС, КЛИНИКА, БАНК, КАФЕ, УНИВЕР, АВТОСАЛОН ─────────
  function openGasModal() {
    const c = world.citizen;
    const need = Math.max(0, Math.ceil(100 - (c.fuel || 0)));
    const cost = Math.max(10, Math.round(need * 0.6));
    const mo = ui.modal({
      title: '⛽ АЗС «DCMS Oil»',
      body: h('div.stack',
        h('div.dc-box',
          h('b', `Топливо в баке: ${Math.round(c.fuel || 0)}%`),
          h('div.small.muted', 'Моторный транспорт (скутер, седан, спорткар) расходует топливо при поездках по острову.'),
          ui.btn(need > 0 ? `Заправить до 100% (${cost} DC)` : 'Бак полон!', {
            kind: 'primary', disabled: need <= 0 || c.cash < cost,
            onclick: async () => {
              const r = await api.post('/api/p/dcms-city/gas/refuel', {});
              applyCitizen(r); mo.close(); ui.ok('Бак заправлен на 100%!');
            },
          }),
        ),
      ),
    });
  }

  function openClinicModal() {
    const c = world.citizen;
    const mo = ui.modal({
      title: '🏥 Городская клиника',
      body: h('div.dc-box',
        h('b', `Ваша энергия: ⚡ ${c.energy}/100`),
        h('div.small.muted', 'Витаминный комплекс мгновенно восстановит 100% энергии и +20% настроения.'),
        ui.btn('Восстановиться (45 DC)', {
          kind: 'primary', disabled: c.cash < 45,
          onclick: async () => {
            const r = await api.post('/api/p/dcms-city/clinic/heal', {});
            applyCitizen(r); mo.close(); ui.ok('Вы полны сил! ⚡ 100/100');
          },
        }),
      ),
    });
  }

  function openBankModal() {
    const c = world.citizen;
    const exRate = world.exchangeDc || 0;
    const mo = ui.modal({
      title: '🏦 Центральный Банк DCMS',
      body: h('div.dc-box',
        h('b', `Ваш баланс: 💵 ${fmt.num(c.cash)} DC`),
        exRate > 0 ? h('div.small.muted', `Обмен: ${fmt.num(exRate)} DC → +10 баллов в профиль сайта DCMS`) : h('div.small.muted', 'Обмен отключён администратором'),
        exRate > 0 ? ui.btn(`Обменять (${exRate} DC → +10 баллов)`, {
          kind: 'primary', disabled: c.cash < exRate,
          onclick: async () => {
            const r = await api.post('/api/p/dcms-city/exchange', {});
            applyCitizen(r); mo.close(); ui.ok('Начислено +10 баллов в ваш профиль DCMS!');
          },
        }) : null,
      ),
    });
  }

  function openCafeModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(
        h('div.small.muted', `Энергия: ⚡ ${c.energy}/100 · Настроение: 😊 ${c.mood}% · Баланс: ${fmt.num(c.cash)} DC`),
        ...(world.cafe || []).map(it => h('div.dc-box',
          h('div.row',
            h('div.grow', h('b', `${it.emoji} ${it.name}`), h('div.small.muted', `+${it.energy} ⚡ · +${it.mood}% 😊`)),
            ui.btn(`Заказать (${it.price} DC)`, {
              small: true, kind: 'primary', disabled: c.cash < it.price,
              onclick: async () => { const r = await api.post('/api/p/dcms-city/cafe/eat', { id: it.id }); applyCitizen(r); fill(); },
            }),
          ),
        )),
      );
    }
    fill();
    ui.modal({ title: '☕ Кафе и Пиццерия', body });
  }

  function openUniModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(
        h('div.small.muted', `Энергия: ⚡ ${c.energy}/100 · Навыки открывают престижные профессии и бизнесы`),
        ...(world.courses || []).map(cr => {
          const cur = (c.skills && c.skills[cr.id]) || 1;
          const cost = Math.round(cr.cost * (1 + (cur - 1) * 0.35));
          return h('div.dc-box',
            h('div.row',
              h('div.grow', h('b', `${cr.emoji} ${cr.name} (Ур. ${cur}/20)`), h('div.small.muted', `${cr.energy} ⚡ · +1 навык, +${cr.xp} XP`)),
              cur >= 20 ? h('span.badge.ok', 'MAX') : ui.btn(`Учиться (${cost} DC)`, {
                small: true, kind: 'primary', disabled: c.cash < cost || c.energy < cr.energy,
                onclick: async () => { const r = await api.post('/api/p/dcms-city/uni/study', { id: cr.id }); applyCitizen(r); fill(); },
              }),
            ),
          );
        }),
      );
    }
    fill();
    ui.modal({ title: '🎓 Университет DCMS', body, wide: true });
  }

  function openShopModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      const coats = ['#6366f1', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#1e293b'];
      const hats = [['none', 'Без шапки'], ['cap', '🧢 Кепка'], ['beret', '🎨 Берет'], ['headphones', '🎧 Наушники'], ['crown', '👑 Корона']];
      body.replaceChildren(
        h('b', '🚗 Автосалон (транспорт ускоряет поездки по острову и открывает работу в такси!)'),
        ...(world.vehicles || []).map(v => {
          const owned = (c.ownedVehicles || []).includes(v.id);
          const active = c.vehicle === v.id;
          return h('div.dc-box',
            h('div.row',
              h('div.grow', h('b', `${v.emoji} ${v.name}`), h('div.small.muted', `Скорость: ${v.speed}` + (v.usesFuel ? ' · требуется бензин ⛽' : ' · без топлива'))),
              active ? h('span.badge.ok', 'Выбрано')
                : ui.btn(owned ? 'Сесть' : `Купить (${v.price} DC)`, {
                  small: true, kind: 'primary', disabled: !owned && c.cash < v.price,
                  onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/vehicle', { vehicle: v.id }); applyCitizen(r); ui.ok('Транспорт обновлён!'); fill(); },
                }),
            ),
          );
        }),
        h('b', '👔 Стиль персонажа'),
        h('div.dc-box',
          h('div.row', ...coats.map(col => h('button', {
            type: 'button',
            style: `width:28px;height:28px;border-radius:50%;border:2px solid ${c.style.coat === col ? '#facc15' : 'transparent'};background:${col};cursor:pointer`,
            onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/style', { coat: col }); applyCitizen(r); fill(); },
          }))),
          h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...hats.map(([hid, lbl]) => ui.btn(lbl, {
            small: true, kind: c.style.hat === hid ? 'primary' : '',
            onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/style', { hat: hid }); applyCitizen(r); fill(); },
          }))),
        ),
      );
    }
    fill();
    ui.modal({ title: '🛍️ Автосалон и Стиль', body, wide: true });
  }

  // ───────── УЧАСТОК / ДОМ / БИЗНЕС ─────────
  function openPlotModal(plotInit) {
    const pid = plotInit.id;
    const body = h('div.stack');
    const mo = ui.modal({ title: `🏡 Участок · ${plotInit.district}`, body, wide: true });

    function fill() {
      const p = (world.plots || []).find(x => x.id === pid) || plotInit;
      const c = world.citizen;
      if (!p.ownerUid) {
        body.replaceChildren(
          h('div.dc-box',
            h('b', `🏷️ Свободный участок · ${p.district}`),
            h('div.small.muted', 'Постройте свой дом или откройте прибыльный бизнес!'),
            ui.btn(`Купить участок за ${fmt.num(p.price)} DC`, {
              kind: 'primary', disabled: c.cash < p.price,
              onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/buy', { id: p.id }); applyCitizen(r); fill(); },
            }),
          ),
        );
        return;
      }
      const bt = (world.buildings || []).find(b => b.id === p.bldType) || world.buildings[0];
      const isMine = p.ownerUid === state.user.id;
      const totalVault = (p.pendingIncome || 0) + (p.vault || 0);
      const upCost = Math.round(bt.buildCost * (0.85 * (p.level || 1)));
      const guestIn = h('input.input', { placeholder: 'Запись в гостевую книгу…', maxlength: 140 });
      const guestForm = h('form.row', {
        onsubmit: async e => {
          e.preventDefault();
          if (!guestIn.value.trim()) return;
          const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'guestbook', text: guestIn.value.trim() });
          applyCitizen(r); guestIn.value = ''; fill();
        },
      }, h('div.grow', guestIn), h('button.btn.sm.primary', { type: 'submit' }, 'Написать'));

      const controls = [];
      if (isMine) {
        const titleIn = h('input.input', { value: p.title || '', placeholder: 'Название', maxlength: 36 });
        const mottoIn = h('input.input', { value: p.motto || '', placeholder: 'Приветствие', maxlength: 100 });
        const roofIn = h('input', { type: 'color', value: p.roofColor || '#e11d48' });
        const wallIn = h('input', { type: 'color', value: p.wallColor || '#f8fafc' });
        controls.push(
          h('div.dc-box',
            h('div.row',
              h('div.grow', h('b', `💰 Касса: ${fmt.num(totalVault)} DC`), h('div.small.muted', `~${Math.round(bt.incomeHr * (1 + (p.level - 1) * 0.45))} DC/час`)),
              ui.btn('Забрать', { small: true, kind: 'primary', disabled: totalVault <= 0, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'collect' }); applyCitizen(r); ui.ok(`+${r.collected} DC!`); fill(); } }),
              p.level < 5 ? ui.btn(`Ур.${p.level + 1} (${upCost} DC)`, { small: true, disabled: c.cash < upCost, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'upgrade' }); applyCitizen(r); fill(); } }) : h('span.badge.ok', 'MAX'),
            ),
          ),
          h('details.dc-box',
            h('summary', { style: 'cursor:pointer;font-weight:600' }, '🏢 Открыть / сменить бизнес'),
            h('div.stack', { style: 'margin-top:8px' }, ...(world.buildings || []).map(b => h('div.row',
              h('div.grow', h('b', `${b.emoji} ${b.name}`), h('div.small.muted', `${b.incomeHr} DC/час · Бизнес: ${b.reqBus}`)),
              p.bldType === b.id ? h('span.badge.ok', 'Построено') : ui.btn(`${b.buildCost} DC`, {
                small: true, disabled: c.cash < b.buildCost || (c.skills.business || 1) < b.reqBus,
                onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, bldType: b.id }); applyCitizen(r); fill(); },
              }),
            ))),
          ),
          h('details.dc-box',
            h('summary', { style: 'cursor:pointer;font-weight:600' }, '🎨 Вывеска и цвета'),
            h('div.stack', { style: 'margin-top:8px' }, titleIn, mottoIn,
              h('div.row', h('label.small', 'Крыша ', roofIn), h('label.small', 'Стены ', wallIn), ui.btn('Сохранить', {
                small: true, kind: 'primary',
                onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'customize', title: titleIn.value, motto: mottoIn.value, roofColor: roofIn.value, wallColor: wallIn.value }); applyCitizen(r); fill(); },
              })),
            ),
          ),
        );
      } else {
        controls.push(h('div.row',
          ui.btn('⭐ Оценить (+20 DC)', { small: true, kind: 'primary', onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'like' }); applyCitizen(r); fill(); } }),
          bt.isBiz ? ui.btn(`${bt.emoji} Сервис (25 DC → +35 ⚡)`, { small: true, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'service' }); applyCitizen(r); fill(); } }) : null,
          p.owner ? ui.btn('Профиль', { small: true, href: '/id' + p.ownerUid, onclick: () => mo.close() }) : null,
        ));
      }

      body.replaceChildren(
        h('div.dc-box',
          h('div.row', p.owner ? ui.avatar(p.owner, 36) : null,
            h('div.grow', h('b', `${bt.emoji} ${p.title || bt.name} · Ур.${p.level}`), h('div.small.muted', `${p.owner ? p.owner.nick : ''} · ⭐ ${p.likes || 0}`), p.motto ? h('div.small', '«', p.motto, '»') : null),
          ),
        ),
        ...controls,
        h('div.dc-box', h('b', `📖 Гостевая книга (${(p.guestbook || []).length})`), guestForm,
          ...(p.guestbook || []).slice(0, 6).map(g => h('div.small', h('b', g.nick), ': ', g.text, ' ', h('span.muted', fmt.ago(g.time)))),
        ),
      );
    }
    fill();
  }

  async function openLeaderboardModal() {
    const res = await api.get('/api/p/dcms-city/leaderboard');
    const items = res.items || [];
    ui.modal({
      title: `🏆 Топ жителей Города DCMS (${res.total || items.length})`,
      wide: true,
      body: items.length ? h('div.list', ...items.map((it, i) => h('div.list-item',
        h('b', { style: 'width:26px;text-align:center' }, i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`),
        it.user ? ui.avatar(it.user, 34) : null,
        h('div.main', h('div.title', it.user ? ui.userLink(it.user) : 'ID ' + it.uid, ' ', h('span.badge', `Ур.${it.level} · ${it.title}`)), h('div.small.muted', `💵 ${fmt.num(it.cash)} DC · ⭐ ${it.reputation} · ${it.job}`)),
      ))) : ui.empty('Жителей пока нет'),
    });
  }

  renderHud();

  return [
    ui.pageHead('🏙️ Город DCMS',
      h('span.small.muted', 'WASD / клик / джойстик · E — действие · 📱🔄 — альбомный полный экран'),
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
      h('div.stat-card', h('div.stat-val', `${d.ownedPlots || 0}/${d.totalPlots || 28}`), h('div.stat-lbl', 'Застроено участков')),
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
