// Клиентская часть плагина «Солнечная Долина — Онлайн-Ферма» (ES-модуль)
import { h, api, ui, router, state, icon, fmt, bus } from '/js/core.js';
import { FarmRenderer } from './renderer.js';
import { FarmAudio } from './audio.js';

const WEATHER_ICONS = {
  sunny: '☀️',
  breeze: '🍃',
  rain: '🌧️',
  starfall: '🌠',
};

const TIME_MODES = [
  { id: 'auto', label: '🌗 Авто' },
  { id: 'morning', label: '🌅 Утро' },
  { id: 'day', label: '☀️ День' },
  { id: 'sunset', label: '🌇 Закат' },
  { id: 'night', label: '🌙 Ночь' },
];

function barnTotalCount(barn) {
  let n = 0;
  for (const k in (barn || {})) n += Number(barn[k] || 0);
  return n;
}

function fmtSec(sec) {
  if (sec < 60) return sec + 'с';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}м ${s}с` : `${m}м`;
}

// ────────────────────────── ГЛАВНАЯ СТРАНИЦА ИГРЫ /p/sunny-farm ──────────────────────────
router.add('/p/sunny-farm', async ctx => {
  ctx.title('Солнечная Долина — Онлайн-Ферма');

  if (!state.user) {
    return [
      ui.pageHead('🌾 Солнечная Долина'),
      h('div.card.pad.stack',
        h('p', 'Войдите в свой аккаунт, чтобы разбить собственную 2.5D ферму, выращивать урожай и ходить в гости к соседям!'),
        h('div.row', ui.btn('Войти в аккаунт', { kind: 'primary', href: '/login' })),
      ),
    ];
  }

  let data = await api.get('/api/p/sunny-farm/state');
  let visitingUid = null;
  let activeTool = 'auto'; // auto | plant | water | fertilize | harvest
  let selectedCrop = 'carrot';
  let timeModeIdx = 0;
  let busy = false;
  let isFullscreen = false;

  const audio = new FarmAudio();
  const canvas = h('canvas.sf-canvas');
  const stage = h('div.sf-stage', canvas);

  const hudTopLeft = h('div.sf-hud-group');
  const hudTopRight = h('div.sf-hud-group');
  const hudTop = h('div.sf-hud-top', hudTopLeft, hudTopRight);

  const toolsDock = h('div.sf-dock');
  const seedsDock = h('div.sf-dock');
  const hudBottom = h('div.sf-hud-bottom', toolsDock, seedsDock);

  const actionsBar = h('div.sf-actions-bar');

  stage.append(hudTop, hudBottom);

  const renderer = new FarmRenderer(canvas, {
    onPlotClick: idx => handlePlotClick(idx),
    onCameraChange: () => renderHudTop(),
  });
  renderer.setState(data);
  renderer.setTool(activeTool, selectedCrop);
  setTimeout(() => renderer.startIntroFlyover(), 60);

  // Живые уведомления от соседей и долины
  const offSSE = bus.on('sse:plg_farm_event', ev => {
    if (!ev || !ev.text) return;
    ui.toast('🌾 ' + ev.text, 'ok');
    if (ev.type === 'help' || ev.type === 'gift') {
      if (!visitingUid) refreshState();
    }
  });

  // Автосинхронизация раз в 30 сек (обновление погоды/рынка)
  const syncTimer = setInterval(() => {
    if (!visitingUid && !busy) refreshState(true);
  }, 30000);

  ctx.onLeave(() => {
    offSSE && offSSE();
    clearInterval(syncTimer);
    renderer.destroy();
    document.body.style.overflow = '';
  });

  async function refreshState(silent = false) {
    try {
      const url = visitingUid ? `/api/p/sunny-farm/visit/${visitingUid}` : '/api/p/sunny-farm/state';
      data = await api.get(url, null, { silent });
      renderer.setState(data);
      renderAllUI();
    } catch {}
  }

  async function visitFarmer(uid) {
    if (uid === state.user.id) {
      visitingUid = null;
      await refreshState();
      renderer.startIntroFlyover();
      return;
    }
    try {
      const res = await api.get(`/api/p/sunny-farm/visit/${uid}`);
      visitingUid = uid;
      data = res;
      renderer.setState(data);
      renderer.startIntroFlyover();
      renderAllUI();
      ui.ok('Вы в гостях у ' + (data.owner ? data.owner.nick : 'фермера') + '!');
    } catch {}
  }

  async function handlePlotClick(idx) {
    if (busy || !data || !data.farm) return;
    if (visitingUid) {
      renderer.focusPlot(idx);
      return;
    }
    const p = data.farm.plots[idx];
    if (!p) return;
    const now = renderer.serverNow();
    const ready = p.crop && (now - p.plantedAt >= p.duration);

    busy = true;
    try {
      // 1. Закрытый участок → покупка
      if (!p.unlocked) {
        if (data.farm.coins < data.unlockPrice) {
          ui.toast(`Для покупки участка нужно ${data.unlockPrice} 🪙`, 'error');
          return;
        }
        const ok = await ui.confirm(`Купить новый участок земли за ${data.unlockPrice} 🪙?`);
        if (!ok) return;
        const r = await api.post('/api/p/sunny-farm/unlock', { plot: idx });
        applyResponse(r);
        audio.coin();
        renderer.spawnBurst(idx, 'unlock', '+Участок!');
        if (r.leveledUp) onLevelUp();
        return;
      }

      // Определяем действие в зависимости от инструмента
      let act = activeTool;
      if (act === 'auto') {
        if (!p.crop) act = 'plant';
        else if (ready) act = 'harvest';
        else if (!p.watered) act = 'water';
        else act = 'fertilize';
      }

      if (act === 'plant') {
        if (p.crop) {
          ui.toast('Грядка уже занята', 'error');
          return;
        }
        const r = await api.post('/api/p/sunny-farm/plant', { plot: idx, crop: selectedCrop });
        applyResponse(r);
        audio.plant();
        const c = (data.crops || []).find(x => x.id === selectedCrop);
        renderer.spawnBurst(idx, 'plant', c ? c.emoji : '🌱');
      } else if (act === 'water') {
        const r = await api.post('/api/p/sunny-farm/water', { plot: idx });
        applyResponse(r);
        audio.water();
        (r.wateredPlots || [idx]).forEach(pi => renderer.spawnBurst(pi, 'water', '💧 -32%'));
        if (r.leveledUp) onLevelUp();
      } else if (act === 'fertilize') {
        const r = await api.post('/api/p/sunny-farm/fertilize', { plot: idx });
        applyResponse(r);
        audio.fertilize();
        renderer.spawnBurst(idx, 'fertilize', '✨ Ускорено!');
      } else if (act === 'harvest') {
        const r = await api.post('/api/p/sunny-farm/harvest', { plot: idx });
        applyResponse(r);
        audio.harvest();
        const info = (r.harvested && r.harvested[0]) || null;
        renderer.spawnBurst(idx, 'harvest', info ? `+${info.qty} ${info.emoji}  +${info.xp} XP` : '🧺 Собрано!');
        if (r.leveledUp) onLevelUp();
      }
    } catch {
      // api.post уже показал toast с ошибкой
    } finally {
      busy = false;
    }
  }

  function applyResponse(r) {
    data = r;
    renderer.setState(data);
    renderAllUI();
  }

  function onLevelUp() {
    audio.levelUp();
    renderer.spawnBurst(-1, 'levelup', `🎉 УРОВЕНЬ ${data.farm.level}!`);
    ui.ok(`Поздравляем! Вы достигли ${data.farm.level} уровня! (+${50 * data.farm.level} 🪙 и +2 удобрения)`);
  }

  // ───────── HUD СВЕРХУ ─────────
  function renderHudTop() {
    const f = data.farm;
    const pct = Math.min(100, Math.round(((f.xp || 0) / Math.max(1, data.nextLevelXp)) * 100));
    const w = data.weather || { type: 'sunny', title: 'Солнечно', desc: '' };

    const leftItems = [];
    if (visitingUid) {
      leftItems.push(
        h('button.sf-pill.sf-pill-btn', {
          type: 'button',
          onclick: () => visitFarmer(state.user.id),
        }, '← Моя ферма'),
        h('div.sf-pill', `🏡 В гостях: ${data.owner ? data.owner.nick : 'Фермер'} · Ур.${f.level}`),
        data.canHelp ? h('button.sf-pill.sf-pill-btn.active', {
          type: 'button',
          onclick: async () => {
            try {
              const r = await api.post(`/api/p/sunny-farm/help/${visitingUid}`, {});
              applyResponse(r);
              audio.water();
              renderer.spawnBurst(-1, 'water', `💧 +${r.rewardCoins || 45} 🪙`);
              ui.ok(`Вы помогли соседу (полито грядок: ${r.helpedWatered || 0}) и получили +${r.rewardCoins || 45} 🪙!`);
            } catch {}
          },
        }, '💧 Помочь соседу (+45 🪙)') : h('div.sf-pill', '✅ Вы уже помогали сегодня'),
      );
    } else {
      leftItems.push(
        h('div.sf-pill', { title: `Опыт: ${f.xp}/${data.nextLevelXp}` },
          h('span', `⭐ Ур.${f.level}`),
          h('div.sf-xp-bar', h('div.sf-xp-fill', { style: `width:${pct}%` })),
        ),
        h('div.sf-pill', `🪙 ${fmt.num(f.coins)}`),
        h('div.sf-pill', { title: 'Удобрения (ускоряют рост на 55% и дают шанс ×2 урожая)' }, `✨ ${f.fertilizers || 0}`),
      );
    }
    leftItems.push(
      h('div.sf-pill', { title: w.desc }, `${WEATHER_ICONS[w.type] || '☀️'} ${w.title}`),
    );
    hudTopLeft.replaceChildren(...leftItems);

    const tm = TIME_MODES[timeModeIdx];
    hudTopRight.replaceChildren(
      h('button.sf-pill.sf-pill-btn' + (renderer.tourActive ? '.active' : ''), {
        type: 'button', title: 'Кинематографичный облёт долины',
        onclick: () => { audio.click(); renderer.toggleTour(); renderHudTop(); },
      }, renderer.tourActive ? '⏹ Стоп облёт' : '🎥 Облёт'),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Центрировать камеру',
        onclick: () => { audio.click(); renderer.centerCamera(); },
      }, '🎯'),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Приблизить',
        onclick: () => renderer.zoomBy(1.18),
      }, '＋'),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Отдалить',
        onclick: () => renderer.zoomBy(0.84),
      }, '−'),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Переключить время суток',
        onclick: () => {
          audio.click();
          timeModeIdx = (timeModeIdx + 1) % TIME_MODES.length;
          renderer.setTimeMode(TIME_MODES[timeModeIdx].id);
          renderHudTop();
        },
      }, tm.label),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Звук вкл/выкл',
        onclick: () => { audio.toggle(); renderHudTop(); },
      }, audio.muted ? '🔇' : '🔊'),
      h('button.sf-pill.sf-pill-btn', {
        type: 'button', title: 'Во весь экран',
        onclick: () => {
          audio.click();
          isFullscreen = !isFullscreen;
          stage.classList.toggle('sf-fullscreen', isFullscreen);
          document.body.style.overflow = isFullscreen ? 'hidden' : '';
          setTimeout(() => renderer.centerCamera(), 80);
          renderHudTop();
        },
      }, isFullscreen ? '✕' : '⛶'),
    );
  }

  // ───────── HUD СНИЗУ (инструменты и семена) ─────────
  function renderHudBottom() {
    if (visitingUid) {
      hudBottom.style.display = 'none';
      return;
    }
    hudBottom.style.display = '';

    const tools = [
      { id: 'auto', label: '✋ Авто', tip: 'Умный режим: сажает, поливает и собирает в 1 клик' },
      { id: 'plant', label: '🌱 Посадка', tip: 'Посадить выбранную культуру' },
      { id: 'water', label: '💧 Лейка', tip: 'Полить грядки (-32% времени роста)' },
      { id: 'fertilize', label: '✨ Удобрить', tip: 'Ускорить на 55% + шанс двойного урожая' },
      { id: 'harvest', label: '🧺 Сбор', tip: 'Собрать созревший урожай' },
    ];

    toolsDock.replaceChildren(
      ...tools.map(t => h('button.sf-tool-btn' + (activeTool === t.id ? '.active' : ''), {
        type: 'button', title: t.tip,
        onclick: () => {
          audio.click();
          activeTool = t.id;
          renderer.setTool(activeTool, selectedCrop);
          renderHudBottom();
        },
      }, t.label)),
      h('button.sf-tool-btn.gold', {
        type: 'button', style: 'margin-left:auto',
        title: 'Собрать весь созревший урожай на поле сразу',
        onclick: async () => {
          if (busy) return;
          busy = true;
          try {
            const r = await api.post('/api/p/sunny-farm/harvest', { all: true });
            applyResponse(r);
            audio.harvest();
            (r.harvested || []).forEach(it => renderer.spawnBurst(it.plot, 'harvest', `+${it.qty} ${it.emoji}`));
            ui.ok(`Собрано грядок: ${(r.harvested || []).length} (+${r.gainedXp || 0} XP)`);
            if (r.leveledUp) onLevelUp();
          } catch {} finally { busy = false; }
        },
      }, '🌾 Собрать всё'),
    );

    const lvl = data.farm.level || 1;
    seedsDock.replaceChildren(...(data.crops || []).map(c => {
      const locked = lvl < c.reqLvl;
      const isHot = data.market && data.market.hotCrop === c.id;
      return h('button.sf-seed-btn' + (selectedCrop === c.id ? '.active' : ''), {
        type: 'button',
        disabled: locked,
        title: locked
          ? `${c.name} — откроется на ${c.reqLvl} уровне`
          : `${c.name} · Рост: ${fmtSec(c.growSec)} · Продажа ~${c.sell} 🪙` + (isHot ? ' · 🔥 ХИТ РЫНКА (+45%)!' : ''),
        onclick: () => {
          audio.click();
          selectedCrop = c.id;
          if (activeTool !== 'auto' && activeTool !== 'plant') activeTool = 'auto';
          renderer.setTool(activeTool, selectedCrop);
          renderHudBottom();
        },
      },
        h('span.sf-seed-ico', c.emoji + (isHot ? '🔥' : '')),
        h('span', c.name),
        h('span.sf-seed-price', locked ? `🔒 Ур.${c.reqLvl}` : `${c.seedCost}🪙 · ${fmtSec(c.growSec)}`),
      );
    }));
  }

  // ───────── ПАНЕЛЬ КАРТОЧЕК (АМБАР, ЗАКАЗЫ, УЛУЧШЕНИЯ, СОСЕДИ) ─────────
  function renderActionsBar() {
    const f = data.farm;
    const inBarn = barnTotalCount(f.barn);
    const hotCrop = (data.crops || []).find(c => data.market && c.id === data.market.hotCrop);
    actionsBar.replaceChildren(
      h('button.sf-action-card', { type: 'button', onclick: () => openMarketModal() },
        h('span.sf-action-ico', '🏚️'),
        h('div',
          h('div.sf-action-title', `Амбар и Рынок (${inBarn})`),
          h('div.sf-action-sub', hotCrop ? `🔥 Хит: ${hotCrop.emoji} ${hotCrop.name} +45%` : 'Продажа урожая'),
        ),
      ),
      h('button.sf-action-card', { type: 'button', onclick: () => openOrdersModal() },
        h('span.sf-action-ico', '📋'),
        h('div',
          h('div.sf-action-title', `Заказы (${(f.orders || []).length})`),
          h('div.sf-action-sub', 'Контракты +38% и удобрения'),
        ),
      ),
      h('button.sf-action-card', { type: 'button', onclick: () => openUpgradesModal() },
        h('span.sf-action-ico', '⚙️'),
        h('div',
          h('div.sf-action-title', 'Улучшения'),
          h('div.sf-action-sub', `Лейка ${f.upgrades.watering} · Амбар ${f.upgrades.barn} · Мельница ${f.upgrades.windmill}`),
        ),
      ),
      h('button.sf-action-card', { type: 'button', onclick: () => openNeighborsModal() },
        h('span.sf-action-ico', '🏆'),
        h('div',
          h('div.sf-action-title', 'Соседи и Топ'),
          h('div.sf-action-sub', 'Рейтинг и визиты на фермы'),
        ),
      ),
    );
  }

  // ───────── МОДАЛКА: АМБАР И РЫНОК ─────────
  function openMarketModal() {
    if (visitingUid) { ui.toast('Вернитесь на свою ферму, чтобы открыть амбар', 'error'); return; }
    audio.click();
    const f = data.farm;
    const market = data.market || { mults: {}, rewardMult: 1 };
    const barnBonus = 1 + Math.max(0, (f.upgrades.barn || 1) - 1) * 0.10;
    const body = h('div.stack');

    function fill() {
      const ff = data.farm;
      const rows = (data.crops || []).filter(c => (ff.barn[c.id] || 0) > 0);
      let totalVal = 0;
      const list = rows.map(c => {
        const qty = ff.barn[c.id] || 0;
        const mult = market.mults[c.id] || 1;
        const unit = Math.round(c.sell * mult * (market.rewardMult || 1) * barnBonus);
        totalVal += unit * qty;
        const hot = market.hotCrop === c.id;
        return h('div.list-item',
          h('div', { style: 'font-size:24px' }, c.emoji),
          h('div.main',
            h('div.title', c.name, ' ', h('span.badge', `×${qty}`), hot ? h('span.badge.ok', '🔥 +45%') : null),
            h('div.small.muted', `${unit} 🪙/шт. (рынок ×${mult}) · всего ${fmt.num(unit * qty)} 🪙`),
          ),
          ui.btn('Продать', {
            small: true, kind: 'primary',
            onclick: async () => {
              const r = await api.post('/api/p/sunny-farm/sell', { crop: c.id });
              applyResponse(r);
              audio.coin();
              ui.ok(`Продано за +${fmt.num(r.earned)} 🪙!`);
              fill();
            },
          }),
        );
      });

      const exRate = data.exchangeCoins || 0;
      const exBox = exRate > 0 ? h('div.sf-order-card',
        h('div.row',
          h('div.grow',
            h('b', '💎 Обмен на баллы сайта DCMS'),
            h('div.small.muted', `Курс: ${fmt.num(exRate)} ферм. монет → +10 баллов в профиль`),
          ),
          ui.btn(`Обменять (${exRate} 🪙)`, {
            small: true,
            disabled: ff.coins < exRate,
            onclick: async () => {
              const r = await api.post('/api/p/sunny-farm/exchange', { packs: 1 });
              applyResponse(r);
              audio.coin();
              ui.ok(`Начислено +${r.exchangedBalls} баллов в ваш профиль DCMS!`);
              fill();
            },
          }),
        ),
      ) : null;

      body.replaceChildren(
        h('div.row',
          h('div.grow.small.muted', `Бонус амбара: +${Math.round((barnBonus - 1) * 100)}% · В амбаре на ${fmt.num(totalVal)} 🪙`),
          rows.length ? ui.btn(`Продать всё (+${fmt.num(totalVal)} 🪙)`, {
            kind: 'primary', small: true,
            onclick: async () => {
              const r = await api.post('/api/p/sunny-farm/sell', { all: true });
              applyResponse(r);
              audio.coin();
              ui.ok(`Весь урожай продан за +${fmt.num(r.earned)} 🪙!`);
              fill();
            },
          }) : null,
        ),
        rows.length ? h('div.list', ...list) : ui.empty('Амбар пуст. Соберите созревший урожай на грядках!'),
        exBox,
      );
    }

    fill();
    ui.modal({ title: '🏚️ Амбар и Биржа урожая', body, wide: true });
  }

  // ───────── МОДАЛКА: ЗАКАЗЫ ДОЛИНЫ ─────────
  function openOrdersModal() {
    if (visitingUid) { ui.toast('Вернитесь на свою ферму', 'error'); return; }
    audio.click();
    const body = h('div.stack');

    function fill() {
      const f = data.farm;
      const cropById = Object.fromEntries((data.crops || []).map(c => [c.id, c]));
      const cards = (f.orders || []).map(ord => {
        let readyAll = true;
        const reqNodes = Object.entries(ord.items || {}).map(([cid, need]) => {
          const have = (f.barn && f.barn[cid]) || 0;
          if (have < need) readyAll = false;
          const c = cropById[cid] || { emoji: '🌱', name: cid };
          return h('span.badge' + (have >= need ? '.ok' : ''), `${c.emoji} ${c.name}: ${have}/${need}`);
        });
        return h('div.sf-order-card',
          h('div.row',
            h('b.grow', '🧑‍🌾 ' + ord.client),
            h('span.badge.primary', `+${fmt.num(ord.rewardCoins)} 🪙`),
            h('span.badge', `+${ord.rewardXp} XP`),
            h('span.badge.ok', `+${ord.rewardFert || 1} ✨`),
          ),
          h('div.row', ...reqNodes),
          h('div.row',
            ui.btn(readyAll ? 'Выполнить заказ' : 'Недостаточно урожая', {
              small: true, kind: readyAll ? 'primary' : '',
              disabled: !readyAll,
              onclick: async () => {
                const r = await api.post('/api/p/sunny-farm/order/complete', { id: ord.id });
                applyResponse(r);
                audio.coin();
                ui.ok(`Заказ выполнен! +${fmt.num(ord.rewardCoins)} 🪙, +${ord.rewardXp} XP, +1 ✨`);
                if (r.leveledUp) onLevelUp();
                fill();
              },
            }),
          ),
        );
      });
      body.replaceChildren(...cards);
    }

    fill();
    ui.modal({ title: '📋 Доска заказов долины', body, wide: true });
  }

  // ───────── МОДАЛКА: УЛУЧШЕНИЯ ─────────
  function openUpgradesModal() {
    if (visitingUid) { ui.toast('Вернитесь на свою ферму', 'error'); return; }
    audio.click();
    const body = h('div.stack');

    function fill() {
      const f = data.farm;
      const ups = data.upgrades || {};
      const cards = Object.entries(ups).map(([kind, spec]) => {
        const cur = (f.upgrades && f.upgrades[kind]) || 1;
        const maxed = cur >= spec.maxLvl;
        const cost = maxed ? 0 : spec.costs[cur];
        const icons = { watering: '💧', barn: '🏚️', windmill: '🌬️' };
        return h('div.sf-order-card',
          h('div.row',
            h('div.grow',
              h('b', `${icons[kind] || '⚙️'} ${spec.name} · Ур. ${cur}/${spec.maxLvl}`),
              h('div.small.muted', spec.desc),
              h('div.small', 'Сейчас: ', h('b', spec.labels[cur - 1] || ''), !maxed ? ` → Далее: ${spec.labels[cur]}` : ' (Максимум!)'),
            ),
            maxed ? h('span.badge.ok', 'MAX') : ui.btn(`Улучшить (${fmt.num(cost)} 🪙)`, {
              small: true, kind: 'primary',
              disabled: f.coins < cost,
              onclick: async () => {
                const r = await api.post('/api/p/sunny-farm/upgrade', { kind });
                applyResponse(r);
                audio.levelUp();
                ui.ok(`${spec.name} улучшена до ур. ${cur + 1}!`);
                if (r.leveledUp) onLevelUp();
                fill();
              },
            }),
          ),
        );
      });

      const fertCard = h('div.sf-order-card',
        h('div.row',
          h('div.grow',
            h('b', `✨ Магазин удобрений (у вас: ${f.fertilizers || 0})`),
            h('div.small.muted', 'Сокращает оставшееся время роста на 55% и даёт шанс ×2 урожая'),
          ),
          ui.btn('Купить ×1 (35 🪙)', {
            small: true, disabled: f.coins < 35,
            onclick: async () => {
              const r = await api.post('/api/p/sunny-farm/buy-fertilizer', { qty: 1 });
              applyResponse(r); audio.coin(); fill();
            },
          }),
          ui.btn('×5 (175 🪙)', {
            small: true, kind: 'primary', disabled: f.coins < 175,
            onclick: async () => {
              const r = await api.post('/api/p/sunny-farm/buy-fertilizer', { qty: 5 });
              applyResponse(r); audio.coin(); fill();
            },
          }),
        ),
      );

      body.replaceChildren(...cards, fertCard);
    }

    fill();
    ui.modal({ title: '⚙️ Улучшения фермы и магазин', body, wide: true });
  }

  // ───────── МОДАЛКА: ТОП ФЕРМЕРОВ И ВИЗИТЫ К СОСЕДЯМ ─────────
  async function openNeighborsModal() {
    audio.click();
    const res = await api.get('/api/p/sunny-farm/leaderboard');
    const items = res.items || [];
    const mo = ui.modal({
      title: `🏆 Лучшие фермеры долины (${res.total || items.length})`,
      wide: true,
      body: items.length ? h('div.list', ...items.map((it, i) => {
        const isMe = it.uid === state.user.id;
        return h('div.list-item',
          h('b', { style: 'width:26px;text-align:center' }, i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`),
          it.user ? ui.avatar(it.user, 34) : null,
          h('div.main',
            h('div.title', it.user ? it.user.nick : 'ID ' + it.uid, isMe ? h('span.badge.primary', 'Вы') : null),
            h('div.small.muted', `Ур. ${it.level} · 🪙 ${fmt.num(it.coins)} · 🌾 Собрано: ${fmt.num(it.harvested)} · Грядок: ${it.unlocked}/36`),
          ),
          ui.btn(isMe ? 'Моя ферма' : '🏡 В гости', {
            small: true, kind: isMe ? '' : 'primary',
            onclick: () => { mo.close(); visitFarmer(it.uid); },
          }),
        );
      })) : ui.empty('Фермеров пока нет'),
    });
  }

  function renderAllUI() {
    renderHudTop();
    renderHudBottom();
    renderActionsBar();
  }

  renderAllUI();

  return [
    ui.pageHead('🌾 Солнечная Долина',
      h('span.small.muted', 'Перетаскивайте карту, крутите колесо для зума, нажмите «🎥 Облёт» для полёта камеры'),
    ),
    h('div.sf-wrap', stage, actionsBar),
  ];
});

// ────────────────────────── АДМИН-СТРАНИЦА /admin/p/sunny-farm ──────────────────────────
router.add('/admin/p/sunny-farm', async ctx => {
  ctx.title('Админка: Солнечная Долина');
  const d = await api.get('/api/p/sunny-farm/admin/stats');
  const players = d.players || [];

  const uidIn = h('input.input', { type: 'number', placeholder: 'ID пользователя', style: 'max-width:160px' });
  const coinsIn = h('input.input', { type: 'number', value: '500', placeholder: 'Монеты', style: 'max-width:140px' });
  const fertIn = h('input.input', { type: 'number', value: '5', placeholder: 'Удобрения', style: 'max-width:140px' });

  const giftForm = h('form.card.pad.stack', {
    onsubmit: async e => {
      e.preventDefault();
      const uid = Number(uidIn.value);
      if (!uid) { ui.toast('Укажите ID игрока', 'error'); return; }
      await api.post('/api/p/sunny-farm/admin/gift', {
        uid,
        coins: Number(coinsIn.value || 0),
        fertilizers: Number(fertIn.value || 0),
      });
      ui.ok('Подарок отправлен фермеру!');
      router.render();
    },
  },
    h('b', '🎁 Выдать подарок фермеру'),
    h('div.row', uidIn, coinsIn, fertIn, h('button.btn.primary', { type: 'submit' }, 'Отправить подарок')),
  );

  return [
    ui.breadcrumbs([
      { href: '/admin', title: 'Панель управления' },
      { href: '/admin/plugins', title: 'Плагины' },
      { title: 'Солнечная Долина' },
    ]),
    ui.pageHead('🌾 Управление: Солнечная Долина',
      ui.btn('Настройки плагина', { small: true, href: '/admin/plugins' }),
      ui.btn('Открыть игру', { small: true, kind: 'primary', href: '/p/sunny-farm' }),
    ),
    h('div.stat-grid',
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalPlayers || 0)), h('div.stat-lbl', 'Фермеров')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalHarvested || 0)), h('div.stat-lbl', 'Собрано урожая')),
      h('div.stat-card', h('div.stat-val', fmt.num(d.totalCoins || 0)), h('div.stat-lbl', 'Монет в экономике')),
      h('div.stat-card', h('div.stat-val', (d.weather && d.weather.title) || 'Солнечно'), h('div.stat-lbl', 'Погода долины')),
    ),
    giftForm,
    h('div.card',
      h('div.card-title', icon('users', 17), 'Игроки долины'),
      players.length ? h('div.list', players.map(p => h('div.list-item',
        p.user ? ui.avatar(p.user, 34) : null,
        h('div.main',
          h('div.title', p.user ? ui.userLink(p.user) : 'ID ' + p.uid, ' ', h('span.badge', `Ур. ${p.level}`)),
          h('div.small.muted', `ID: ${p.uid} · 🪙 ${fmt.num(p.coins)} · 🌾 ${fmt.num(p.harvested)} · ${fmt.ago(p.updatedAt)}`),
        ),
        ui.btn('Выбрать для подарка', {
          small: true,
          onclick: () => { uidIn.value = String(p.uid); uidIn.focus(); },
        }),
      ))) : ui.empty('Пока никто не открывал ферму'),
    ),
  ];
}, { auth: true, access: 'adm_panel_show' });
