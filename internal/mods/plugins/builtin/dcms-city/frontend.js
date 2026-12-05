// Клиентская часть плагина «Город DCMS» v3.0
// Плавный нативный touch-джойстик, принудительный альбомный режим, 2.5D интерьеры всех зданий и редактор мебели.
import { h, api, ui, router, state, icon, fmt, bus, pluginWidgets } from '/js/core.js';
import { CityEngine, MUNICIPAL } from './engine.js';

const TIME_MODES = [
  { id: 'auto', label: '🌗 Авто' }, { id: 'day', label: '☀️ День' },
  { id: 'sunset', label: '🌇 Закат' }, { id: 'night', label: '🌙 Ночь' },
];

const TERRA_BRUSHES = [
  ['raise', '⬆️ +Высота'], ['lower', '⬇️ -Высота'],
  ['grass', '🌿 Газон'], ['hill', '⛰️ Холм'], ['mountain', '🏔️ Гора'],
  ['water', '💧 Вода'], ['sand', '🏖️ Пляж'], ['road', '🛣️ Дорога'],
  ['bridge', '🌉 Мост'], ['park', '🌳 Парк'], ['reset', '↩️ Сброс'],
];

// ────────────────────────── ВИДЖЕТЫ (Главная и Профиль) ──────────────────────────
pluginWidgets.register('home', async () => {
  try {
    const d = await api.get('/api/p/dcms-city/widget/home', null, { silent: true });
    return h('div.dc-widget-banner',
      h('div', { style: 'font-size:28px;line-height:1' }, '🏙️'),
      h('div.grow',
        h('div.row', h('b', 'Город DCMS'), h('span.badge.ok', `👥 ${d.onlineCount || 0} в городе`), h('span.badge', `${d.totalCitizens || 0} жителей`)),
        h('div.small.muted', d.me ? `${d.me.title} (Ур.${d.me.level}) · 💵 ${fmt.num(d.me.cash)} DC · ${d.me.job}` : 'Островной 2.5D мегаполис 64×64: интерьеры, транспорт, миссии А→Б и дома!'),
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
      h('div.row', h('b.grow', `🏙️ Житель Города DCMS · ${d.title} (Ур.${d.level})`), ui.btn('Открыть город', { small: true, href: '/p/dcms-city' })),
      h('div.small.muted', `${d.job ? d.job.emoji + ' ' + d.job.name : ''} · ${d.vehicle ? d.vehicle.emoji + ' ' + d.vehicle.name : ''} · ⭐ Репутация: ${d.reputation || 0}`),
      plots.length ? h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...plots.map(p => h('span.badge.primary', `${p.emoji} ${p.title} (Ур.${p.level}, ⭐${p.likes})`))) : null,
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
        h('p', 'Войдите в аккаунт, чтобы поселиться в 2.5D мегаполисе DCMS, заходить внутрь зданий, строить интерьеры и ездить по острову!'),
        h('div.row', ui.btn('Войти в аккаунт', { kind: 'primary', href: '/login' })),
      ),
    ];
  }

  let world = await api.get('/api/p/dcms-city/world');
  let timeIdx = 0;
  let isFull = false;
  let isRotLandscape = false;
  let showChat = false;
  let showJoy = ('ontouchstart' in window) || window.innerWidth < 900;
  let terraOpen = false, terraBrush = 'raise';
  let editInteriorOpen = false, interiorBrush = 'counter';
  let curScene = 'world', curInterior = null;
  let nearObj = null;

  const canvas = h('canvas.dc-canvas');
  const stage = h('div.dc-stage', canvas);
  const hudLeft = h('div.dc-hud-grp');
  const hudRight = h('div.dc-hud-grp');
  const missionBar = h('div.dc-mission-bar', { style: 'display:none' });
  const toolsBar = h('div.dc-terra-bar', { style: 'display:none' });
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

  // ── Сверхплавный нативный touch-джойстик с 4 стрелочками направлений (как в image_0.png!)
  const joyKnob = h('div.dc-joy-knob');
  const joyRing = h('div.dc-joy-ring',
    h('span.dc-joy-arr.up', '▲'),
    h('span.dc-joy-arr.dn', '▼'),
    h('span.dc-joy-arr.lt', '◄'),
    h('span.dc-joy-arr.rt', '►'),
    joyKnob,
  );
  const joyZone = h('div.dc-joy-zone', joyRing);
  let activeTouchId = null;
  let mouseJoyDown = false;

  function applyJoyPoint(clientX, clientY) {
    const r = joyRing.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const maxR = 38;
    let dx, dy;
    if (isRotLandscape) {
      // При rotate(90deg) экранный Y -> локальный X, -экранный X -> локальный Y
      dx = clientY - cy;
      dy = -(clientX - cx);
    } else {
      dx = clientX - cx;
      dy = clientY - cy;
    }
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
    joyKnob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    engine.setJoystick(dx / maxR, dy / maxR);
  }
  function resetJoy() {
    activeTouchId = null;
    mouseJoyDown = false;
    joyKnob.style.transform = 'translate3d(0,0,0)';
    engine.setJoystick(0, 0);
  }

  joyZone.addEventListener('touchstart', e => {
    e.preventDefault(); e.stopPropagation();
    if (activeTouchId === null && e.changedTouches.length) {
      const t = e.changedTouches[0];
      activeTouchId = t.identifier;
      applyJoyPoint(t.clientX, t.clientY);
    }
  }, { passive: false });
  const onWinTouchMove = e => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === activeTouchId) {
        e.preventDefault();
        applyJoyPoint(e.touches[i].clientX, e.touches[i].clientY);
        return;
      }
    }
  };
  const onWinTouchEnd = e => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeTouchId) { resetJoy(); return; }
    }
  };
  window.addEventListener('touchmove', onWinTouchMove, { passive: false });
  window.addEventListener('touchend', onWinTouchEnd);
  window.addEventListener('touchcancel', onWinTouchEnd);

  // Поддержка мыши для джойстика на ПК
  joyZone.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); mouseJoyDown = true; applyJoyPoint(e.clientX, e.clientY); });
  const onWinMouseMove = e => { if (mouseJoyDown) applyJoyPoint(e.clientX, e.clientY); };
  const onWinMouseUp = () => { if (mouseJoyDown) resetJoy(); };
  window.addEventListener('mousemove', onWinMouseMove);
  window.addEventListener('mouseup', onWinMouseUp);

  stage.append(
    h('div.dc-hud-top', hudLeft, hudRight),
    missionBar,
    toolsBar,
    joyZone,
    actFab,
    h('div.dc-hud-bottom', chatDock, navDock),
  );

  const engine = new CityEngine(canvas, {
    meUid: state.user.id, meNick: state.user.nick,
    onInteract: hit => handleInteract(hit),
    onMoveSync: (x, y, dist, intrId) => {
      api.post('/api/p/dcms-city/move', { x, y, dist, interior: intrId }, { silent: true })
        .then(r => { if (r && r.fuel !== undefined && world.citizen) { world.citizen.fuel = r.fuel; engine.player.fuel = r.fuel; renderHud(); } })
        .catch(() => {});
    },
    onCameraChange: () => renderHud(),
    onNearChange: near => {
      nearObj = near;
      if (near) { actFab.textContent = near.label; actFab.style.display = ''; }
      else actFab.style.display = 'none';
    },
    onSceneChange: (scene, intr) => {
      curScene = scene; curInterior = intr;
      editInteriorOpen = false; terraOpen = false;
      engine.setInteriorBrush(null); engine.setTerraformBrush(null);
      renderHud();
    },
    onTerraform: async (x, y, kind) => {
      try {
        const r = await api.post('/api/p/dcms-city/terraform', { x, y, kind });
        engine.applyTerrainPatch(x, y, r.patch);
      } catch {}
    },
    onInteriorEdit: async (plotId, brush, x, y) => {
      try {
        const payload = brush === 'remove'
          ? { id: plotId, action: 'remove', x, y }
          : { id: plotId, action: 'place', kind: brush, x, y };
        const r = await api.post('/api/p/dcms-city/plot/interior', payload);
        applyCitizen(r);
      } catch {}
    },
  });
  engine.setWorld(world);
  setTimeout(() => {
    engine.startIntroFlyover();
    api.post('/api/p/dcms-city/move', { x: engine.player.x, y: engine.player.y, dist: 0, interior: '' }, { silent: true }).catch(() => {});
  }, 80);

  actFab.onclick = () => { if (nearObj) handleInteract(nearObj); };

  // ── Полный экран + 100% рабочий альбомный поворот на любом телефоне!
  async function toggleFullscreen(wantLandscape = false) {
    if (wantLandscape) {
      if (isRotLandscape) {
        isRotLandscape = false; isFull = false;
        stage.classList.remove('dc-rot-landscape', 'dc-full');
        document.body.style.overflow = '';
        engine.setRotated(false);
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        if (screen.orientation?.unlock) try { screen.orientation.unlock(); } catch {}
        renderHud(); return;
      }
      document.body.style.overflow = 'hidden';
      let nativeLocked = false;
      try {
        const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
        if (req) await req.call(stage);
        if (screen.orientation?.lock) { await screen.orientation.lock('landscape'); nativeLocked = true; }
      } catch {}
      // Если экран всё ещё портретный (iOS Safari или браузер запретил lock) — поворачиваем CSS!
      if (!nativeLocked && window.innerHeight > window.innerWidth) {
        isRotLandscape = true; isFull = true;
        stage.classList.remove('dc-full');
        stage.classList.add('dc-rot-landscape');
        engine.setRotated(true);
      } else {
        isFull = true; isRotLandscape = false;
        stage.classList.add('dc-full');
        engine.setRotated(false);
      }
      setTimeout(() => engine.focusPlayer(), 140);
      renderHud();
      return;
    }

    if (!isFull) {
      isFull = true; isRotLandscape = false;
      stage.classList.remove('dc-rot-landscape');
      stage.classList.add('dc-full');
      document.body.style.overflow = 'hidden';
      engine.setRotated(false);
      const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
      if (req) req.call(stage).catch(() => {});
    } else {
      isFull = false; isRotLandscape = false;
      stage.classList.remove('dc-full', 'dc-rot-landscape');
      document.body.style.overflow = '';
      engine.setRotated(false);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    }
    setTimeout(() => engine.focusPlayer(), 120);
    renderHud();
  }

  const onFsChange = () => {
    if (!document.fullscreenElement && isFull && !isRotLandscape) {
      isFull = false; stage.classList.remove('dc-full'); document.body.style.overflow = ''; renderHud();
    }
  };
  document.addEventListener('fullscreenchange', onFsChange);

  const offMove = bus.on('sse:plg_city_move', pos => { engine.updateOtherPlayer(pos); renderHud(); });
  const offChat = bus.on('sse:plg_city_chat', msg => { if (msg) engine.showBubble(msg.uid, msg.text); });
  const offTerr = bus.on('sse:plg_city_terrain', ev => { if (ev) engine.applyTerrainPatch(ev.x, ev.y, ev.patch); });
  const offEvent = bus.on('sse:plg_city_event', ev => { if (ev && ev.text) ui.toast('🏙️ ' + ev.text, 'ok'); reloadWorld(); });

  const syncTimer = setInterval(() => reloadWorld(), 35000);
  ctx.onLeave(() => {
    document.removeEventListener('fullscreenchange', onFsChange);
    window.removeEventListener('touchmove', onWinTouchMove);
    window.removeEventListener('touchend', onWinTouchEnd);
    window.removeEventListener('touchcancel', onWinTouchEnd);
    window.removeEventListener('mousemove', onWinMouseMove);
    window.removeEventListener('mouseup', onWinMouseUp);
    offMove && offMove(); offChat && offChat(); offTerr && offTerr(); offEvent && offEvent();
    clearInterval(syncTimer); engine.destroy(); document.body.style.overflow = '';
  });

  async function reloadWorld() {
    try { world = await api.get('/api/p/dcms-city/world', null, { silent: true }); engine.setWorld(world); renderHud(); } catch {}
  }

  function applyCitizen(r) {
    if (r.citizen) world.citizen = r.citizen;
    if (r.title) world.title = r.title;
    if (r.nextXp) world.nextXp = r.nextXp;
    if (r.plots) world.plots = r.plots;
    engine.setWorld(world);
    renderHud();
  }

  async function doMissionStep(insideId = '') {
    try {
      const r = await api.post('/api/p/dcms-city/mission/step', { x: engine.player.x, y: engine.player.y, insideId });
      applyCitizen(r);
      if (r.stage === 'deliver') {
        engine.spawnFloat(engine.player.x, engine.player.y, '📦 В ТОЧКУ Б!', '#4ade80');
        ui.ok(`Груз получен! Доставьте в: ${r.mission.to.name}`);
      } else if (r.stage === 'done') {
        engine.spawnFloat(engine.player.x, engine.player.y, `+${r.pay} DC`, '#fde047');
        ui.ok(`Заказ выполнен! +${r.pay} DC` + (r.fast ? ' (🔥 +30% за скорость!)' : ''));
        if (r.leveled) ui.ok(`🎉 Новый уровень ${r.citizen.level}!`);
      }
    } catch {}
  }

  async function handleInteract(hit) {
    if (!hit) return;
    // 1. События на улице → ВХОД В ИНТЕРЬЕР (или покупка свободной земли)
    if (hit.kind === 'enter_municipal') { engine.enterMunicipal(hit.obj); return; }
    if (hit.kind === 'enter_plot') {
      const fresh = (world.plots || []).find(p => p.id === hit.obj.id) || hit.obj;
      engine.enterPlot(fresh); return;
    }
    if (hit.kind === 'buy_plot') { openPlotManageModal(hit.obj); return; }
    if (hit.kind === 'exit') { engine.exitInterior(); return; }

    // 2. Взаимодействие со станцией ВНУТРИ ИНТЕРЬЕРА!
    if (hit.kind === 'station') {
      const st = hit.station, intr = hit.interior;
      if (intr.kind === 'municipal') {
        if (st.action === 'jobs' || st.action === 'mission_board') openJobsModal();
        else if (st.action === 'cafe') openCafeModal();
        else if (st.action === 'uni') openUniModal();
        else if (st.action === 'shop') openShopModal();
        else if (st.action === 'bank') openBankModal();
        else if (st.action === 'clinic') openClinicModal();
        else if (st.action === 'gas') openGasModal();
        else if (st.action === 'leaderboard') openLeaderboardModal();
        else if (st.action === 'park_rest') ui.ok('🎡 Отличный вид на мегаполис! Настроение на высоте.');
        else if (st.action === 'mission_step') await doMissionStep(intr.lmId);
      } else if (intr.kind === 'plot') {
        const p = (world.plots || []).find(x => x.id === intr.plotId) || intr.plot;
        if (st.kind === 'bed') {
          try {
            const r = await api.post('/api/p/dcms-city/plot/interior', { id: p.id, action: 'rest' });
            applyCitizen(r); ui.ok('🛏️ Вы отдохнули! +40 ⚡ энергии и +15% настроения!');
          } catch {}
        } else if (st.kind === 'counter') {
          if (intr.isOwner) {
            try {
              const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'collect' });
              applyCitizen(r); ui.ok(`💰 Забрано из кассы: +${r.collected} DC!`);
            } catch {}
          } else openPlotManageModal(p);
        } else if (st.kind === 'coffee_m' && !intr.isOwner) {
          try {
            const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'service' });
            applyCitizen(r); ui.ok('☕ Отличный сервис! +35 ⚡ энергии и +22% настроения!');
          } catch {}
        } else {
          openPlotManageModal(p);
        }
      }
    }
  }

  // ───────── HUD ─────────
  function renderHud() {
    const c = world.citizen;
    if (!c) return;
    const onlineCnt = 1 + engine.others.size;
    const usesFuel = ['scooter', 'sedan', 'car'].includes(c.vehicle);

    hudLeft.replaceChildren(
      curScene === 'interior' && curInterior
        ? h('button.dc-pill.dc-pill-btn.active', { type: 'button', onclick: () => engine.exitInterior() }, '← Выйти в город')
        : h('div.dc-pill', `⭐ Ур.${c.level}`),
      h('div.dc-pill', `💵 ${fmt.num(c.cash)}`),
      h('div.dc-pill', `⚡ ${c.energy}`),
      usesFuel && curScene === 'world' ? h('div.dc-pill', { style: c.fuel < 15 ? 'border-color:#ef4444;color:#fca5a5' : '' }, `⛽ ${Math.round(c.fuel)}%`) : null,
      h('div.dc-pill', `👥 ${onlineCnt}`),
    );

    const tm = TIME_MODES[timeIdx];
    hudRight.replaceChildren(
      curScene === 'world' ? h('button.dc-pill.dc-pill-btn' + (engine.tour ? '.active' : ''), { type: 'button', onclick: () => { engine.toggleTour(); renderHud(); } }, engine.tour ? '⏹' : '🎥') : null,
      h('button.dc-pill.dc-pill-btn', { type: 'button', title: 'На персонажа', onclick: () => engine.focusPlayer() }, '🎯'),
      h('button.dc-pill.dc-pill-btn' + (showJoy ? '.active' : ''), { type: 'button', title: 'Джойстик', onclick: () => { showJoy = !showJoy; renderHud(); } }, '🎮'),
      curScene === 'world' && world.isMayor ? h('button.dc-pill.dc-pill-btn' + (terraOpen ? '.active' : ''), {
        type: 'button', title: 'Терраформирование (Мэр)',
        onclick: () => { terraOpen = !terraOpen; engine.setTerraformBrush(terraOpen ? terraBrush : null); renderHud(); },
      }, '🏗️') : null,
      curScene === 'interior' && curInterior && curInterior.isOwner ? h('button.dc-pill.dc-pill-btn' + (editInteriorOpen ? '.active' : ''), {
        type: 'button', title: 'Редактор мебели и планировки',
        onclick: () => { editInteriorOpen = !editInteriorOpen; engine.setInteriorBrush(editInteriorOpen ? interiorBrush : null); renderHud(); },
      }, '🔨 Строить') : null,
      curScene === 'world' ? h('button.dc-pill.dc-pill-btn', { type: 'button', onclick: () => { timeIdx = (timeIdx + 1) % TIME_MODES.length; engine.setTimeMode(TIME_MODES[timeIdx].id); renderHud(); } }, tm.label.split(' ')[0]) : null,
      h('button.dc-pill.dc-pill-btn' + (isRotLandscape ? '.active' : ''), { type: 'button', title: 'Альбомный режим', onclick: () => toggleFullscreen(true) }, '📱🔄'),
      h('button.dc-pill.dc-pill-btn' + (isFull && !isRotLandscape ? '.active' : ''), { type: 'button', title: 'Полный экран', onclick: () => toggleFullscreen(false) }, isFull ? '✕' : '⛶'),
    );

    joyZone.style.display = showJoy ? 'flex' : 'none';
    chatDock.style.display = showChat ? 'flex' : 'none';

    // Панель инструментов (Терраформинг Мэра ИЛИ Редактор мебели внутри дома)
    if (curScene === 'world' && terraOpen && world.isMayor) {
      toolsBar.style.display = 'flex';
      toolsBar.replaceChildren(...TERRA_BRUSHES.map(([k, lbl]) => h('button.dc-btn' + (terraBrush === k ? '.gold' : ''), {
        type: 'button', onclick: () => { terraBrush = k; engine.setTerraformBrush(k); renderHud(); },
      }, lbl)));
    } else if (curScene === 'interior' && editInteriorOpen && curInterior && curInterior.isOwner) {
      toolsBar.style.display = 'flex';
      const furn = world.furniture || [];
      toolsBar.replaceChildren(
        ...furn.map(f => h('button.dc-btn' + (interiorBrush === f.id ? '.gold' : ''), {
          type: 'button', title: f.desc,
          onclick: () => { interiorBrush = f.id; engine.setInteriorBrush(f.id); renderHud(); },
        }, `${f.emoji} ${f.name} (${f.price})`)),
        h('button.dc-btn' + (interiorBrush === 'remove' ? '.danger' : ''), {
          type: 'button', onclick: () => { interiorBrush = 'remove'; engine.setInteriorBrush('remove'); renderHud(); },
        }, '🗑️ Удалить'),
      );
    } else {
      toolsBar.style.display = 'none';
    }

    // Баннер миссии А→Б
    const m = c.mission;
    if (m && !terraOpen && !editInteriorOpen) {
      missionBar.style.display = 'flex';
      const stepTxt = m.stage === 'pickup' ? `1/2 Войди в ${m.from.emoji} ${m.from.name} и забери ${m.item}` : `2/2 Войди в ${m.to.emoji} ${m.to.name} и сдай ${m.item}`;
      missionBar.replaceChildren(
        h('div.grow', h('b', `${m.emoji} Заказ (~${m.basePay} DC)`), h('div', stepTxt)),
        h('button.dc-btn', { type: 'button', onclick: async () => { const r = await api.post('/api/p/dcms-city/mission/cancel', {}); applyCitizen(r); } }, '✕'),
      );
    } else missionBar.style.display = 'none';

    // Нижняя панель
    const myPlot = (world.plots || []).find(p => p.ownerUid === state.user.id);
    if (curScene === 'interior' && curInterior) {
      navDock.replaceChildren(
        h('div.dc-pill', curInterior.title),
        curInterior.kind === 'plot' ? h('button.dc-btn.primary', {
          type: 'button',
          onclick: () => openPlotManageModal((world.plots || []).find(p => p.id === curInterior.plotId) || curInterior.plot),
        }, curInterior.isOwner ? '⚙️ Здание, Бизнес и Пол' : '📖 Инфо и Гостевая') : null,
        h('button.dc-btn', { type: 'button', onclick: () => { showChat = !showChat; renderHud(); if (showChat) chatIn.focus(); } }, '💬 Чат'),
      );
    } else {
      navDock.replaceChildren(
        h('button.dc-btn.primary', { type: 'button', onclick: () => openNavModal() }, '🧭 Навигатор / Такси'),
        myPlot ? h('button.dc-btn', { type: 'button', onclick: () => { engine.setGpsTarget({ x: myPlot.x + 1, y: myPlot.y + 2, label: myPlot.title || 'Мой дом' }); ui.ok('GPS проложен к вашему дому!'); } }, '🏡 Мой дом') : null,
        h('button.dc-btn', { type: 'button', onclick: () => { showChat = !showChat; renderHud(); if (showChat) chatIn.focus(); } }, '💬 Чат'),
        h('button.dc-btn', { type: 'button', onclick: () => openLeaderboardModal() }, '🏆 Топ'),
      );
    }
  }

  // ───────── МОДАЛКИ (открываются со станций внутри интерьеров!) ─────────
  function openNavModal() {
    const body = h('div.stack',
      h('div.small.muted', 'Поставьте GPS-маршрут бесплатно или вызовите такси за 35 DC. Чтобы воспользоваться зданием — зайдите в него через дверь!'),
      ...MUNICIPAL.map(lm => {
        const distM = Math.round(Math.hypot(engine.player.x - (lm.x + 1), engine.player.y - (lm.y + 2)) * 12);
        return h('div.dc-box', h('div.row',
          h('div.grow', h('b', `${lm.emoji} ${lm.name}`), h('div.small.muted', `~${distM} м`)),
          ui.btn('📍 GPS', { small: true, kind: 'primary', onclick: () => { engine.setGpsTarget({ x: lm.x + 1, y: lm.y + 2.4, label: lm.name }); mo.close(); ui.ok('Маршрут: ' + lm.name); } }),
          ui.btn('🚕 35 DC', { small: true, onclick: async () => { const r = await api.post('/api/p/dcms-city/taxi/ride', { to: lm.id }); applyCitizen(r); engine.teleportTo(r.x, r.y); mo.close(); } }),
        ));
      }),
    );
    const mo = ui.modal({ title: '🧭 Навигатор и Такси', body, wide: true });
  }

  function openJobsModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen, curJob = (world.jobs || []).find(j => j.id === c.job) || world.jobs[0];
      body.replaceChildren(
        h('div.dc-box', h('div.row',
          h('div.grow', h('b', `Профессия: ${curJob.emoji} ${curJob.name}`), h('div.small.muted', `${curJob.desc} · ~${curJob.pay} DC · ${curJob.energy} ⚡`)),
          !c.mission ? ui.btn('📋 Взять заказ (А → Б)', { kind: 'primary', onclick: async () => { const r = await api.post('/api/p/dcms-city/mission/start', {}); applyCitizen(r); mo.close(); ui.ok(`Заказ взят! Войдите в ${r.mission.from.name}`); } }) : h('span.badge.ok', 'Заказ активен'),
        )),
        ...(world.jobs || []).map(j => {
          const isCur = c.job === j.id, hasVeh = !j.reqVeh || (c.ownedVehicles || []).length > 1;
          const ok = c.level >= j.reqLvl && (c.skills.intellect || 1) >= j.reqInt && (c.skills.charisma || 1) >= j.reqCha && (c.skills.business || 1) >= j.reqBus && hasVeh;
          return h('div.dc-box', h('div.row',
            h('div.grow', h('b', `${j.emoji} ${j.name}`), h('div.small.muted', `~${j.pay} DC · Ур.${j.reqLvl}, 🧠${j.reqInt}, 💬${j.reqCha}, 📊${j.reqBus}` + (j.reqVeh ? ' + 🚲 транспорт' : ''))),
            isCur ? h('span.badge.ok', 'Работаете') : ui.btn(ok ? 'Устроиться' : 'Недоступно', { small: true, kind: ok ? 'primary' : '', disabled: !ok, onclick: async () => { const r = await api.post('/api/p/dcms-city/job/select', { job: j.id }); applyCitizen(r); fill(); } }),
          ));
        }),
      );
    }
    fill();
    const mo = ui.modal({ title: '🏛️ Отдел кадров и Биржа заказов', body, wide: true });
  }

  function openGasModal() {
    const c = world.citizen, need = Math.max(0, Math.ceil(100 - (c.fuel || 0))), cost = Math.max(10, Math.round(need * 0.6));
    const mo = ui.modal({ title: '⛽ Колонка АЗС', body: h('div.dc-box', h('b', `Топливо: ${Math.round(c.fuel || 0)}%`), ui.btn(need > 0 ? `Заправить до 100% (${cost} DC)` : 'Бак полон', { kind: 'primary', disabled: need <= 0 || c.cash < cost, onclick: async () => { const r = await api.post('/api/p/dcms-city/gas/refuel', {}); applyCitizen(r); mo.close(); ui.ok('Бак заправлен!'); } })) });
  }
  function openClinicModal() {
    const c = world.citizen;
    const mo = ui.modal({ title: '🏥 Регистратура клиники', body: h('div.dc-box', h('b', `Энергия: ⚡ ${c.energy}/100`), ui.btn('Восстановиться (45 DC)', { kind: 'primary', disabled: c.cash < 45, onclick: async () => { const r = await api.post('/api/p/dcms-city/clinic/heal', {}); applyCitizen(r); mo.close(); ui.ok('Вы полны сил!'); } })) });
  }
  function openBankModal() {
    const c = world.citizen, exRate = world.exchangeDc || 0;
    const mo = ui.modal({ title: '🏦 Касса Банка DCMS', body: h('div.dc-box', h('b', `Баланс: 💵 ${fmt.num(c.cash)} DC`), exRate > 0 ? ui.btn(`Обменять ${exRate} DC → +10 баллов`, { kind: 'primary', disabled: c.cash < exRate, onclick: async () => { const r = await api.post('/api/p/dcms-city/exchange', {}); applyCitizen(r); mo.close(); ui.ok('+10 баллов начислено!'); } }) : h('div.small.muted', 'Обмен отключён')) });
  }
  function openCafeModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(h('div.small.muted', `Энергия: ⚡ ${c.energy}/100 · Настроение: 😊 ${c.mood}%`),
        ...(world.cafe || []).map(it => h('div.dc-box', h('div.row', h('div.grow', h('b', `${it.emoji} ${it.name}`), h('div.small.muted', `+${it.energy} ⚡ · +${it.mood}% 😊`)), ui.btn(`${it.price} DC`, { small: true, kind: 'primary', disabled: c.cash < it.price, onclick: async () => { const r = await api.post('/api/p/dcms-city/cafe/eat', { id: it.id }); applyCitizen(r); fill(); } })))));
    }
    fill(); ui.modal({ title: '☕ Меню заведения', body });
  }
  function openUniModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      body.replaceChildren(...(world.courses || []).map(cr => {
        const cur = (c.skills && c.skills[cr.id]) || 1, cost = Math.round(cr.cost * (1 + (cur - 1) * 0.35));
        return h('div.dc-box', h('div.row', h('div.grow', h('b', `${cr.emoji} ${cr.name} (${cur}/20)`), h('div.small.muted', `${cr.energy} ⚡ · +1 навык`)), cur >= 20 ? h('span.badge.ok', 'MAX') : ui.btn(`Учиться (${cost} DC)`, { small: true, kind: 'primary', disabled: c.cash < cost || c.energy < cr.energy, onclick: async () => { const r = await api.post('/api/p/dcms-city/uni/study', { id: cr.id }); applyCitizen(r); fill(); } })));
      }));
    }
    fill(); ui.modal({ title: '🎓 Университет DCMS', body, wide: true });
  }
  function openShopModal() {
    const body = h('div.stack');
    function fill() {
      const c = world.citizen;
      const coats = ['#6366f1', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#1e293b'];
      const hats = [['none', 'Без шапки'], ['cap', '🧢 Кепка'], ['beret', '🎨 Берет'], ['headphones', '🎧 Наушники'], ['crown', '👑 Корона']];
      body.replaceChildren(
        h('b', '🏎️ Транспорт'),
        ...(world.vehicles || []).map(v => {
          const owned = (c.ownedVehicles || []).includes(v.id), active = c.vehicle === v.id;
          return h('div.dc-box', h('div.row', h('div.grow', h('b', `${v.emoji} ${v.name}`), h('div.small.muted', `Скорость: ${v.speed}` + (v.usesFuel ? ' · бензин ⛽' : ''))), active ? h('span.badge.ok', 'Выбрано') : ui.btn(owned ? 'Сесть' : `${v.price} DC`, { small: true, kind: 'primary', disabled: !owned && c.cash < v.price, onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/vehicle', { vehicle: v.id }); applyCitizen(r); fill(); } })));
        }),
        h('b', '👔 Стиль персонажа'),
        h('div.dc-box',
          h('div.row', ...coats.map(col => h('button', { type: 'button', style: `width:28px;height:28px;border-radius:50%;border:2px solid ${c.style.coat === col ? '#facc15' : 'transparent'};background:${col};cursor:pointer`, onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/style', { coat: col }); applyCitizen(r); fill(); } }))),
          h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...hats.map(([hid, lbl]) => ui.btn(lbl, { small: true, kind: c.style.hat === hid ? 'primary' : '', onclick: async () => { const r = await api.post('/api/p/dcms-city/shop/style', { hat: hid }); applyCitizen(r); fill(); } }))),
        ),
      );
    }
    fill(); ui.modal({ title: '🛍️ Автосалон и Стиль', body, wide: true });
  }

  function openPlotManageModal(plotInit) {
    const pid = plotInit.id, body = h('div.stack');
    const mo = ui.modal({ title: `🏡 Участок · ${plotInit.district}`, body, wide: true });
    function fill() {
      const p = (world.plots || []).find(x => x.id === pid) || plotInit, c = world.citizen;
      if (!p.ownerUid) {
        body.replaceChildren(h('div.dc-box', h('b', `🏷️ Свободная земля · ${p.district}`), h('div.small.muted', 'После покупки вы сможете войти внутрь, расставлять мебель, менять пол/стены и открыть бизнес!'), ui.btn(`Купить за ${fmt.num(p.price)} DC`, { kind: 'primary', disabled: c.cash < p.price, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/buy', { id: p.id }); applyCitizen(r); mo.close(); engine.enterPlot((world.plots || []).find(x => x.id === p.id) || p); } })));
        return;
      }
      const bt = (world.buildings || []).find(b => b.id === p.bldType) || world.buildings[0];
      const isMine = p.ownerUid === state.user.id, totalVault = (p.pendingIncome || 0) + (p.vault || 0);
      const upCost = Math.round(bt.buildCost * (0.85 * (p.level || 1)));
      const guestIn = h('input.input', { placeholder: 'Запись в гостевую книгу…', maxlength: 140 });
      const guestForm = h('form.row', { onsubmit: async e => { e.preventDefault(); if (!guestIn.value.trim()) return; const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'guestbook', text: guestIn.value.trim() }); applyCitizen(r); guestIn.value = ''; fill(); } }, h('div.grow', guestIn), h('button.btn.sm.primary', { type: 'submit' }, 'Написать'));

      const controls = [];
      if (isMine) {
        const titleIn = h('input.input', { value: p.title || '', placeholder: 'Название', maxlength: 36 });
        const mottoIn = h('input.input', { value: p.motto || '', placeholder: 'Приветствие', maxlength: 100 });
        const roofIn = h('input', { type: 'color', value: p.roofColor || '#e11d48' });
        const wallIn = h('input', { type: 'color', value: p.wallColor || '#f8fafc' });
        const intrWallIn = h('input', { type: 'color', value: (p.interior && p.interior.wall) || '#e2e8f0' });
        const floors = [['wood', 'Паркет'], ['marble', 'Мрамор'], ['tile', 'Плитка'], ['carpet', 'Ковёр'], ['loft', 'Лофт']];
        controls.push(
          h('div.dc-box', h('div.row',
            h('div.grow', h('b', `💰 Касса: ${fmt.num(totalVault)} DC`), h('div.small.muted', `Ур.${p.level}/5 · ~${Math.round(bt.incomeHr * (1 + (p.level - 1) * 0.45))} DC/час`)),
            ui.btn('Забрать', { small: true, kind: 'primary', disabled: totalVault <= 0, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'collect' }); applyCitizen(r); fill(); } }),
            p.level < 5 ? ui.btn(`Ур.${p.level + 1} (${upCost})`, { small: true, disabled: c.cash < upCost, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'upgrade' }); applyCitizen(r); fill(); } }) : h('span.badge.ok', 'MAX'),
          )),
          h('div.dc-box',
            h('b', '🎨 Пол и стены внутри интерьера'),
            h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...floors.map(([fid, flbl]) => ui.btn(flbl, {
              small: true, kind: (p.interior && p.interior.floor === fid) ? 'primary' : '',
              onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/interior', { id: p.id, action: 'style', floor: fid, wall: intrWallIn.value }); applyCitizen(r); fill(); },
            })), h('label.small', 'Стены ', intrWallIn), ui.btn('Применить цвет', { small: true, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/interior', { id: p.id, action: 'style', floor: (p.interior && p.interior.floor) || 'wood', wall: intrWallIn.value }); applyCitizen(r); fill(); } })),
          ),
          h('details.dc-box', h('summary', { style: 'cursor:pointer;font-weight:600' }, '🏢 Открыть / сменить бизнес'),
            h('div.stack', { style: 'margin-top:8px' }, ...(world.buildings || []).map(b => h('div.row', h('div.grow', h('b', `${b.emoji} ${b.name}`), h('div.small.muted', `${b.incomeHr} DC/час · Бизнес: ${b.reqBus}`)), p.bldType === b.id ? h('span.badge.ok', 'Построено') : ui.btn(`${b.buildCost} DC`, { small: true, disabled: c.cash < b.buildCost || (c.skills.business || 1) < b.reqBus, onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, bldType: b.id }); applyCitizen(r); fill(); } }))))),
          h('details.dc-box', h('summary', { style: 'cursor:pointer;font-weight:600' }, '🏠 Вывеска и фасад на улице'),
            h('div.stack', { style: 'margin-top:8px' }, titleIn, mottoIn, h('div.row', h('label.small', 'Крыша ', roofIn), h('label.small', 'Фасад ', wallIn), ui.btn('Сохранить', { small: true, kind: 'primary', onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/build', { id: p.id, action: 'customize', title: titleIn.value, motto: mottoIn.value, roofColor: roofIn.value, wallColor: wallIn.value }); applyCitizen(r); fill(); } })))),
        );
      } else {
        controls.push(h('div.row',
          ui.btn('⭐ Оценить дом (+20 DC)', { small: true, kind: 'primary', onclick: async () => { const r = await api.post('/api/p/dcms-city/plot/visit', { id: p.id, action: 'like' }); applyCitizen(r); fill(); } }),
          p.owner ? ui.btn('Профиль', { small: true, href: '/id' + p.ownerUid, onclick: () => mo.close() }) : null,
        ));
      }

      body.replaceChildren(
        h('div.dc-box', h('div.row', p.owner ? ui.avatar(p.owner, 36) : null, h('div.grow', h('b', `${bt.emoji} ${p.title || bt.name} · Ур.${p.level}`), h('div.small.muted', `${p.owner ? p.owner.nick : ''} · ⭐ ${p.likes || 0}`), p.motto ? h('div.small', '«', p.motto, '»') : null))),
        ...controls,
        h('div.dc-box', h('b', `📖 Гостевая книга (${(p.guestbook || []).length})`), guestForm, ...(p.guestbook || []).slice(0, 6).map(g => h('div.small', h('b', g.nick), ': ', g.text, ' ', h('span.muted', fmt.ago(g.time))))),
      );
    }
    fill();
  }

  async function openLeaderboardModal() {
    const res = await api.get('/api/p/dcms-city/leaderboard');
    const items = res.items || [];
    ui.modal({
      title: `🏆 Топ жителей Города DCMS (${res.total || items.length})`, wide: true,
      body: items.length ? h('div.list', ...items.map((it, i) => h('div.list-item', h('b', { style: 'width:26px;text-align:center' }, i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`), it.user ? ui.avatar(it.user, 34) : null, h('div.main', h('div.title', it.user ? ui.userLink(it.user) : 'ID ' + it.uid, ' ', h('span.badge', `Ур.${it.level} · ${it.title}`)), h('div.small.muted', `💵 ${fmt.num(it.cash)} DC · ⭐ ${it.reputation} · ${it.job}`))))) : ui.empty('Жителей пока нет'),
    });
  }

  renderHud();
  return [
    ui.pageHead('🏙️ Город DCMS', h('span.small.muted', 'Заходите в здания через двери · 🔨 Редактор внутри дома · 📱🔄 Альбомный режим')),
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
      ui.ok('Грант выдан жителю!'); router.render();
    },
  }, h('b', '🏛️ Выдать грант мэрии жителю'), h('div.row', uidIn, cashIn, h('button.btn.primary', { type: 'submit' }, 'Выдать DC')));

  return [
    ui.breadcrumbs([{ href: '/admin', title: 'Панель управления' }, { href: '/admin/plugins', title: 'Плагины' }, { title: 'Город DCMS' }]),
    ui.pageHead('🏙️ Управление: Город DCMS', ui.btn('Настройки плагина', { small: true, href: '/admin/plugins' }), ui.btn('Открыть город', { small: true, kind: 'primary', href: '/p/dcms-city' })),
    h('div.stat-grid',
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalCitizens || 0)), h('div.stat-lbl', 'Жителей')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.onlineCount || 0)), h('div.stat-lbl', 'Сейчас гуляют')),
      h('div.stat-card', h('div.stat-val', `${d.ownedPlots || 0}/${d.totalPlots || 28}`), h('div.stat-lbl', 'Застроено участков')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalCash || 0)), h('div.stat-lbl', 'DC в экономике')),
    ),
    grantForm,
    h('div.card', h('div.card-title', icon('users', 17), 'Жители мегаполиса'),
      players.length ? h('div.list', players.map(p => h('div.list-item', p.user ? ui.avatar(p.user, 34) : null, h('div.main', h('div.title', p.user ? ui.userLink(p.user) : 'ID ' + p.uid, ' ', h('span.badge', `Ур.${p.level}`)), h('div.small.muted', `ID: ${p.uid} · 💵 ${fmt.num(p.cash)} DC · ${fmt.ago(p.updatedAt)}`)), ui.btn('Выбрать', { small: true, onclick: () => { uidIn.value = String(p.uid); uidIn.focus(); } })))) : ui.empty('Жителей пока нет')),
  ];
}, { auth: true, access: 'adm_panel_show' });
