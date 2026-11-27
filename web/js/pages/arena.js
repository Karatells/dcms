// Многопользовательская Онлайн-Арена (/arena и /arena/:id):
// 1) Арена Захвата (territory, 2–6 игроков, 60 сек)
// 2) Бомбер-Арена (bomber, 2–4 игрока, выживание)
import { h, api, ui, router, state, icon, fmt, events, bus } from '../core.js';

if (!document.querySelector('link[href="/css/arena.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/arena.css' }));
}

const MODE_INFO = {
  territory: { title: '⚡ Арена Захвата', desc: 'Закрась больше клеток за 60 сек! Бонусы: 💣 3×3, ⚡ турбо, ❄️ заморозка, ⭐ кристалл.' },
  bomber:    { title: '💣 Бомбер-Арена', desc: 'Взрывай ящики, собирай усиления 🔥💣⚡ и останься последним выжившим!' },
};

const PW_EMOJI = {
  bomb: '💣', turbo: '⚡', freeze: '❄️', star: '⭐',
  range: '🔥', extra_bomb: '💣',
};

// ─────────────────────────────── Лобби /arena
router.add('/arena', async ctx => {
  ctx.title('Онлайн-Арена');
  let mode = 'territory';
  let bet = 0;
  let maxP = 4;

  const host = h('div.stack');
  let pollIv = null;
  ctx.onLeave(() => { if (pollIv) clearInterval(pollIv); });

  const load = async (silent = false) => {
    const d = await api.get('/api/arena/rooms', null, { silent });
    render(d);
  };

  const render = d => {
    const rooms = d.rooms || [];
    const leaders = d.leaders || [];

    const modeCards = ['territory', 'bomber'].map(m => h('button.arena-mode-card' + (mode === m ? '.active' : ''), {
      type: 'button',
      onclick: () => { mode = m; if (m === 'bomber' && maxP > 4) maxP = 4; render(d); },
    }, h('b', MODE_INFO[m].title), h('span.small.muted', MODE_INFO[m].desc)));

    const betBtns = [0, 10, 25, 50].map(v => h('button.btn.sm' + (bet === v ? '.primary' : ''), {
      type: 'button', onclick: () => { bet = v; render(d); },
    }, v === 0 ? 'Бесплатно' : `${v} б.`));

    const maxBtns = (mode === 'bomber' ? [2, 3, 4] : [2, 4, 6]).map(n => h('button.btn.sm' + (maxP === n ? '.primary' : ''), {
      type: 'button', onclick: () => { maxP = n; render(d); },
    }, `${n} игр.`));

    const createCard = h('div.card.pad.stack',
      h('b', 'Создать комнату'),
      h('div.arena-modes', ...modeCards),
      h('div.row', h('span.small.muted', 'Ставка:'), ...betBtns),
      h('div.row', h('span.small.muted', 'Мест:'), ...maxBtns, h('span.grow'),
        ui.btn('Создать и войти', {
          ic: 'zap', kind: 'primary',
          onclick: async () => {
            if (!state.user) return router.go('/login');
            const r = await api.post('/api/arena/rooms', { mode, bet, max_players: maxP });
            router.go('/arena/' + r.room.id);
          },
        })));

    const roomsList = ui.section('Открытые комнаты', rooms.length
      ? h('div.list', ...rooms.map(rm => h('div.list-item',
        h('span', { style: { fontSize: '1.4rem' } }, rm.mode === 'bomber' ? '💣' : '⚡'),
        h('div.main',
          h('div.title', MODE_INFO[rm.mode]?.title || rm.mode, ' ',
            h('span.badge' + (rm.status === 'playing' ? '.ok' : ''), rm.status === 'playing' ? 'Идёт матч' : 'Ожидание')),
          h('div.meta', `Хост: ${rm.host?.nick || '—'} · Игроков: ${rm.players}/${rm.max_players}`, rm.bet ? ` · Ставка ${rm.bet} б.` : ' · Бесплатно')),
        ui.btn(rm.status === 'playing' ? 'Смотреть' : 'Войти', {
          small: true, kind: rm.status === 'lobby' ? 'primary' : undefined,
          onclick: async () => {
            if (!state.user) return router.go('/login');
            if (rm.status === 'lobby') await api.post(`/api/arena/rooms/${rm.id}/join`, {}).catch(() => {});
            router.go('/arena/' + rm.id);
          },
        }))))
      : h('div.pad.small.muted', 'Сейчас нет активных комнат — создайте первую и позовите друзей (или добавьте ботов)!'));

    const leadersCard = ui.section('Топ игроков Арены', leaders.length
      ? h('div.list', ...leaders.map((l, idx) => h('div.list-item',
        h('b', { style: { minWidth: '24px' } }, (idx + 1) + '.'),
        ui.avatar(l.user, 34),
        h('div.main',
          ui.userLink(l.user),
          h('div.meta', `Побед: ${l.wins} из ${l.games} · Фрагов: ${l.kills} · Рекорд захвата: ${l.best_territory}`)),
        h('span.badge', `${l.points} оч.`))))
      : h('div.pad.small.muted', 'Рейтинг пока пуст — сыграйте первый матч!'));

    host.replaceChildren(
      ui.pageHead('Онлайн-Арена', state.user ? h('span.badge', '💰 ' + fmt.num(d.balls) + ' б.') : null),
      createCard,
      roomsList,
      leadersCard);
  };

  await load(false);
  pollIv = setInterval(() => { if (document.visibilityState === 'visible') load(true).catch(() => {}); }, 4500);
  return host;
});

// ─────────────────────────────── Игровая комната /arena/:id
router.add('/arena/:id', async ctx => {
  const roomID = ctx.params.id;
  ctx.title('Арена #' + roomID);

  let room = (await api.get('/api/arena/rooms/' + roomID)).room;
  let lastDirSent = '';
  let lastHudSig = '';
  let lastStateAt = Date.now();
  let renderPos = {}; // slot -> { x, y } для плавной 60fps интерполяции
  let particles = [];
  let rafId = 0;
  let syncIv = null;

  const host = h('div.stack');
  const hudEl = h('div.arena-hud');
  const bannerEl = h('div');
  const canvas = h('canvas.arena-canvas');
  const c2d = canvas.getContext('2d');
  const controlsHost = h('div');

  const sendInput = (dir, bomb = false) => {
    if (!room || room.status !== 'playing') return;
    if (!bomb && dir && dir === lastDirSent) return;
    if (dir) lastDirSent = dir;
    fetch(`/api/arena/rooms/${roomID}/input`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DCMS': '1' },
      body: JSON.stringify({ dir: dir || '', bomb: !!bomb }),
    }).catch(() => {});
  };

  // Клавиатура (WASD / стрелки / Space)
  const onKeyDown = e => {
    if (!room || room.status !== 'playing' || e.repeat) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const map = {
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
    };
    if (map[e.code]) {
      e.preventDefault();
      sendInput(map[e.code], false);
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (room.mode === 'bomber') sendInput('', true);
      else sendInput('stop', false);
    }
  };
  const onKeyUp = e => {
    if (!room || room.status !== 'playing' || room.mode !== 'bomber') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      lastDirSent = '';
      sendInput('stop', false);
    }
  };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);

  // Свайпы по Canvas для мобильных
  let sx = 0, sy = 0;
  canvas.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: true });
  canvas.addEventListener('touchmove', e => {
    if (e.touches.length !== 1 || !room || room.status !== 'playing') return;
    const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
    if (Math.hypot(dx, dy) < 22) return;
    e.preventDefault();
    if (Math.abs(dx) > Math.abs(dy)) sendInput(dx > 0 ? 'right' : 'left');
    else sendInput(dy > 0 ? 'down' : 'up');
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
  }, { passive: false });

  const applyRoomState = data => {
    if (!data || data.id !== roomID) return;
    lastStateAt = Date.now();
    const prevStatus = room.status;
    room = data;
    if (room.bursts && room.bursts.length) {
      for (const b of room.bursts) {
        for (let i = 0; i < 12; i++) {
          const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
          const spd = 1.2 + Math.random() * 2.6;
          particles.push({ x: b.x + 0.5, y: b.y + 0.5, vx: Math.cos(ang) * spd * 0.08, vy: Math.sin(ang) * spd * 0.08, col: b.color || '#facc15', life: 1 });
        }
      }
    }
    if (prevStatus !== room.status) {
      lastDirSent = '';
      lastHudSig = '';
      renderPos = {};
      renderLayout();
    } else if (room.status === 'lobby') {
      renderLayout();
    } else {
      updateHUD();
    }
  };

  // Подписка на топик комнаты + личный канал SSE (гарантия получения финиша)
  const unsubTopic = events.join('arena:' + roomID, (ev, data) => {
    if (ev === 'arena_state') applyRoomState(data);
  });
  const unsubPersonal = bus.on('sse:arena_state', applyRoomState);

  // Fallback-синхронизация (если SSE задержался или матч закончился)
  syncIv = setInterval(async () => {
    if (!room || room.status === 'finished') return;
    const stale = Date.now() - lastStateAt > 1200;
    const nearEnd = room.status === 'playing' && (room.time_left ?? 99) <= 2;
    if (stale || nearEnd) {
      try {
        const r = await api.get('/api/arena/rooms/' + roomID, null, { silent: true });
        if (r && r.room) applyRoomState(r.room);
      } catch {}
    }
  }, 1500);

  // 60fps цикл отрисовки Canvas
  const drawFrame = () => {
    rafId = requestAnimationFrame(drawFrame);
    if (!room || room.status === 'lobby' || !room.w || !room.h) return;

    const cell = room.mode === 'bomber' ? 38 : 34;
    const cw = room.w * cell, ch = room.h * cell;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    // Фон
    c2d.fillStyle = '#0c101b';
    c2d.fillRect(0, 0, cw, ch);

    const slotColor = {};
    (room.players || []).forEach(p => { slotColor[p.slot] = p.color; });

    // Сетка / клетки
    const grid = room.grid || [];
    for (let y = 0; y < room.h; y++) {
      for (let x = 0; x < room.w; x++) {
        const v = grid[y * room.w + x] || 0;
        const px = x * cell, py = y * cell;
        if (room.mode === 'bomber') {
          c2d.fillStyle = (x + y) % 2 === 0 ? '#141a2b' : '#111626';
          c2d.fillRect(px, py, cell, cell);
          if (v === 1) {
            // Каменная стена
            c2d.fillStyle = '#334155';
            c2d.fillRect(px + 2, py + 2, cell - 4, cell - 4);
            c2d.fillStyle = '#475569';
            c2d.fillRect(px + 4, py + 4, cell - 8, 6);
          } else if (v === 2) {
            // Деревянный ящик
            c2d.fillStyle = '#92400e';
            c2d.fillRect(px + 3, py + 3, cell - 6, cell - 6);
            c2d.strokeStyle = '#d97706';
            c2d.lineWidth = 2;
            c2d.strokeRect(px + 5, py + 5, cell - 10, cell - 10);
          }
        } else {
          // Territory
          if (v > 0 && slotColor[v]) {
            c2d.fillStyle = slotColor[v] + 'aa';
            c2d.fillRect(px + 1, py + 1, cell - 2, cell - 2);
          } else {
            c2d.fillStyle = '#141a2b';
            c2d.fillRect(px + 1, py + 1, cell - 2, cell - 2);
          }
        }
      }
    }

    // Бонусы
    c2d.textAlign = 'center';
    c2d.textBaseline = 'middle';
    c2d.font = `${Math.round(cell * 0.62)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    for (const pw of (room.powerups || [])) {
      const cx = (pw.x + 0.5) * cell, cy = (pw.y + 0.5) * cell;
      c2d.fillStyle = 'rgba(255,255,255,0.14)';
      c2d.beginPath();
      c2d.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
      c2d.fill();
      c2d.fillText(PW_EMOJI[pw.kind] || '⭐', cx, cy + 1);
    }

    // Бомбы (в Бомбере)
    for (const b of (room.bombs || [])) {
      const cx = (b.x + 0.5) * cell, cy = (b.y + 0.5) * cell;
      const pulse = 0.34 + 0.06 * Math.sin(Date.now() * 0.02);
      c2d.fillStyle = b.timer < 6 ? '#ef4444' : '#1e293b';
      c2d.beginPath();
      c2d.arc(cx, cy, cell * pulse, 0, Math.PI * 2);
      c2d.fill();
      c2d.strokeStyle = '#facc15';
      c2d.lineWidth = 2;
      c2d.stroke();
      c2d.fillText('💣', cx, cy + 1);
    }

    // Огонь взрыва
    for (const fl of (room.flames || [])) {
      const px = fl.x * cell, py = fl.y * cell;
      c2d.fillStyle = 'rgba(249,115,22,0.88)';
      c2d.fillRect(px + 2, py + 2, cell - 4, cell - 4);
      c2d.fillStyle = 'rgba(254,240,138,0.85)';
      c2d.fillRect(px + 8, py + 8, cell - 16, cell - 16);
    }

    // Игроки с плавной 60fps интерполяцией (lerp)
    for (const p of (room.players || [])) {
      if (!p.alive) continue;
      let rp = renderPos[p.slot];
      if (!rp || Math.hypot(p.x - rp.x, p.y - rp.y) > 3) {
        rp = { x: p.x, y: p.y };
        renderPos[p.slot] = rp;
      } else {
        rp.x += (p.x - rp.x) * 0.35;
        rp.y += (p.y - rp.y) * 0.35;
      }
      const cx = (rp.x + 0.5) * cell, cy = (rp.y + 0.5) * cell;
      c2d.save();
      c2d.shadowColor = p.color;
      c2d.shadowBlur = 12;
      c2d.fillStyle = p.color;
      c2d.beginPath();
      c2d.arc(cx, cy, cell * 0.38, 0, Math.PI * 2);
      c2d.fill();
      c2d.lineWidth = 2.5;
      c2d.strokeStyle = state.user && p.user_id === state.user.id ? '#ffffff' : 'rgba(255,255,255,0.65)';
      c2d.stroke();
      c2d.restore();

      // Буква/ник
      c2d.fillStyle = '#fff';
      c2d.font = `700 ${Math.round(cell * 0.36)}px system-ui,sans-serif`;
      c2d.fillText((p.nick || '?')[0].toUpperCase(), cx, cy + 1);
    }

    // Частицы взрывов
    particles = particles.filter(pt => {
      pt.x += pt.vx; pt.y += pt.vy; pt.life -= 0.04;
      if (pt.life <= 0) return false;
      c2d.globalAlpha = pt.life;
      c2d.fillStyle = pt.col;
      c2d.beginPath();
      c2d.arc(pt.x * cell, pt.y * cell, 4 * pt.life, 0, Math.PI * 2);
      c2d.fill();
      c2d.globalAlpha = 1;
      return true;
    });
  };
  rafId = requestAnimationFrame(drawFrame);

  ctx.onLeave(() => {
    unsubTopic();
    unsubPersonal();
    if (syncIv) clearInterval(syncIv);
    cancelAnimationFrame(rafId);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
  });

  const updateHUD = () => {
    if (!room) return;
    const sig = `${room.time_left}|` + (room.players || []).map(p => `${p.slot}:${p.alive}:${p.score}:${p.kills}`).join(',');
    if (sig === lastHudSig) return;
    lastHudSig = sig;
    const chips = (room.players || []).map(p => h('div.arena-chip' + (!p.alive ? '.dead' : ''), { style: { borderColor: p.color } },
      h('span.arena-dot', { style: { background: p.color } }),
      h('b', p.nick),
      h('span', room.mode === 'bomber' ? (p.alive ? `💀${p.kills}` : '☠️') : String(p.score))));
    hudEl.replaceChildren(
      h('span.arena-timer', `⏱ ${room.time_left ?? 0}с`),
      ...chips);
  };

  const renderLayout = () => {
    const isHost = !!(state.user && room.host_id === state.user.id);
    const inRoom = !!(state.user && (room.players || []).some(p => p.user_id === state.user.id));

    if (room.status === 'lobby') {
      const playersList = h('div.list', ...(room.players || []).map(p => h('div.list-item',
        h('span.arena-dot', { style: { background: p.color, width: '16px', height: '16px' } }),
        h('div.main', h('b', p.nick), h('div.meta', p.is_bot ? 'Умный бот' : (p.user_id === room.host_id ? 'Создатель комнаты' : 'Игрок'))))));

      const actions = h('div.row',
        !inRoom && state.user ? ui.btn('Войти в комнату', {
          kind: 'primary',
          onclick: async () => { room = (await api.post(`/api/arena/rooms/${roomID}/join`, {})).room; renderLayout(); },
        }) : null,
        isHost && (room.players || []).length < room.max_players ? ui.btn('+ Добавить бота', {
          ic: 'plus',
          onclick: async () => { room = (await api.post(`/api/arena/rooms/${roomID}/bot`, {})).room; renderLayout(); },
        }) : null,
        isHost ? ui.btn('Начать матч!', {
          ic: 'zap', kind: 'primary',
          onclick: async () => { room = (await api.post(`/api/arena/rooms/${roomID}/start`, {})).room; renderLayout(); },
        }) : h('span.small.muted', 'Ожидание старта от создателя…'),
        h('span.grow'),
        ui.btn('Ссылка', {
          ic: 'copy', small: true,
          onclick: () => navigator.clipboard?.writeText(location.href).then(() => ui.ok('Ссылка на комнату скопирована')),
        }),
        inRoom ? ui.btn('Выйти', {
          small: true, kind: 'danger',
          onclick: async () => { await api.post(`/api/arena/rooms/${roomID}/leave`, {}); router.go('/arena'); },
        }) : null);

      host.replaceChildren(
        ui.breadcrumbs([{ href: '/arena', title: 'Онлайн-Арена' }, { title: 'Комната #' + roomID }]),
        ui.pageHead(MODE_INFO[room.mode]?.title || 'Комната', h('span.badge', `${(room.players || []).length}/${room.max_players}`)),
        ui.card(h('div.pad.stack',
          h('div.small.muted', MODE_INFO[room.mode]?.desc, room.bet ? ` · Ставка: ${room.bet} б.` : ' · Бесплатная игра'),
          playersList,
          actions)));
      return;
    }

    // Матч или финиш
    updateHUD();
    if (room.status === 'finished') {
      bannerEl.replaceChildren(h('div.card.pad.arena-win',
        h('b', { style: { fontSize: '1.1rem' } }, '🏆 ' + (room.winner_text || 'Матч завершён!')),
        h('div.row',
          isHost ? ui.btn('Реванш', {
            ic: 'rotate-ccw', kind: 'primary',
            onclick: async () => { room = (await api.post(`/api/arena/rooms/${roomID}/rematch`, {})).room; renderLayout(); },
          }) : null,
          ui.btn('В лобби', { href: '/arena' }))));
    } else {
      bannerEl.replaceChildren();
    }

    // Мобильный D-pad + кнопка бомбы
    const mkDir = (d, lbl) => h('button.arena-dpad-btn', {
      type: 'button',
      onpointerdown: e => { e.preventDefault(); sendInput(d, false); },
      onpointerup: () => { if (room.mode === 'bomber') sendInput('stop', false); },
    }, lbl);
    const dpad = h('div.arena-touch-row',
      h('div.arena-dpad',
        h('div'), mkDir('up', '▲'), h('div'),
        mkDir('left', '◀'), mkDir('down', '▼'), mkDir('right', '▶')),
      room.mode === 'bomber'
        ? h('button.arena-bomb-btn', { type: 'button', onpointerdown: e => { e.preventDefault(); sendInput('', true); } }, '💣', h('span', 'БОМБА'))
        : h('div.small.muted', 'Управление: WASD / стрелки или свайпы по полю'));
    controlsHost.replaceChildren(room.status === 'playing' ? dpad : null);

    host.replaceChildren(
      ui.breadcrumbs([{ href: '/arena', title: 'Онлайн-Арена' }, { title: MODE_INFO[room.mode]?.title || 'Матч' }]),
      bannerEl,
      hudEl,
      h('div.arena-board-wrap', canvas),
      controlsHost);
  };

  renderLayout();
  return host;
});
