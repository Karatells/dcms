// Модуль «Конкурсы и Розыгрыши» (/contests, /contests/:id)
import { h, api, ui, router, state, icon, fmt, bus, events } from '/js/core.js';

function fmtCountdown(sec) {
  if (sec <= 0) return '00:00:00';
  const d = Math.floor(sec / 86400);
  const hr = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = n => String(n).padStart(2, '0');
  return (d > 0 ? `${d}д ` : '') + `${pad(hr)}:${pad(m)}:${pad(s)}`;
}

function prizeIcon(type) {
  return type === 'vip' ? '👑' : type === 'balls' ? '⭐' : '🪙';
}

function playTickSound(freq = 640, dur = 0.03) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!window._ctAudio) window._ctAudio = new AC();
    const ctx = window._ctAudio;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    g.gain.setValueAtTime(0.05, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.01);
  } catch {}
}

function launchConfetti() {
  const cv = h('canvas.ct-confetti');
  cv.width = window.innerWidth;
  cv.height = window.innerHeight;
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  const cols = ['#facc15', '#ec4899', '#38bdf8', '#4ade80', '#a855f7', '#fb923c'];
  const ps = Array.from({ length: 85 }, () => ({
    x: Math.random() * cv.width,
    y: -20 - Math.random() * 160,
    vx: (Math.random() - 0.5) * 4,
    vy: 2.5 + Math.random() * 4.5,
    s: 5 + Math.random() * 6,
    r: Math.random() * 6.28,
    vr: (Math.random() - 0.5) * 0.2,
    c: cols[Math.floor(Math.random() * cols.length)],
  }));
  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      ctx.restore();
    }
    if (++frame < 150) requestAnimationFrame(step);
    else cv.remove();
  }
  requestAnimationFrame(step);
}

// ────────────────────────── МОДАЛКА СОЗДАНИЯ КОНКУРСА / РОЗЫГРЫША ──────────────────────────
async function openCreateContestModal(defaultKind = 'user_giveaway') {
  const cfg = await api.get('/api/contests/config');
  let kind = (defaultKind === 'admin_vote' && cfg.can_admin) ? 'admin_vote' : 'user_giveaway';
  let isOfficial = kind === 'admin_vote';
  let prizeType = 'money';
  let prizeAmount = 50;
  let winnersCount = 1;
  let durationMin = 60;
  let title = '';
  let desc = '';
  let coverFile = null;
  const selGroups = new Map(); // id -> {id, name}
  const selUsers = new Map();  // id -> {id, nick}

  const vipDayCost = Math.max(2, Math.ceil((cfg.vip_month || 50) / 30));
  function calcEscrow() {
    if (isOfficial) return { cost: 0, label: 'Бесплатно (от администрации сайта)' };
    if (prizeType === 'money') return { cost: prizeAmount * winnersCount, cur: 'coins', label: `${fmt.num(prizeAmount * winnersCount)} ${cfg.money_name || 'монет'}` };
    if (prizeType === 'balls') return { cost: prizeAmount * winnersCount, cur: 'balls', label: `${fmt.num(prizeAmount * winnersCount)} баллов` };
    const per = Math.max(prizeAmount * 2, Math.ceil(((cfg.vip_month || 50) * prizeAmount) / 30));
    return { cost: per * winnersCount, cur: 'coins', label: `${fmt.num(per * winnersCount)} ${cfg.money_name || 'монет'} (VIP ${prizeAmount} дн. × ${winnersCount})` };
  }

  const body = h('div.stack');
  const escrowBox = h('div.bb-box');
  const sponsorsBox = h('div.stack');
  const chipsRow = h('div.row', { style: 'flex-wrap:wrap;gap:6px' });

  function updateEscrowUI() {
    const e = calcEscrow();
    const have = e.cur === 'balls' ? (cfg.balls || 0) : (cfg.money || 0);
    const ok = isOfficial || have >= e.cost;
    escrowBox.className = 'bb-box ' + (ok ? '' : 'bb-box-danger');
    escrowBox.replaceChildren(
      h('b', isOfficial ? '🛡️ Официальный фонд: ' : '🔒 К заморозке (эскроу): '),
      h('span', e.label),
      !isOfficial ? h('div.small.muted', `Ваш баланс: ${fmt.num(cfg.money || 0)} ${cfg.money_name || 'монет'} · ${fmt.num(cfg.balls || 0)} баллов. Неизрасходованный остаток вернётся автоматически.`) : null,
    );
    sponsorsBox.style.display = kind === 'user_giveaway' ? '' : 'none';
  }

  function renderChips() {
    chipsRow.replaceChildren(
      ...[...selGroups.values()].map(g => h('span.ct-sponsor-chip',
        `👥 ${g.name}`,
        h('button.btn.sm.ghost', { type: 'button', style: 'padding:0 4px', onclick: () => { selGroups.delete(g.id); renderChips(); } }, '×'),
      )),
      ...[...selUsers.values()].map(u => h('span.ct-sponsor-chip',
        `👤 ${u.nick}`,
        h('button.btn.sm.ghost', { type: 'button', style: 'padding:0 4px', onclick: () => { selUsers.delete(u.id); renderChips(); } }, '×'),
      )),
    );
  }

  const kindSel = cfg.can_admin ? h('select.input', {
    onchange: e => {
      kind = e.target.value;
      isOfficial = kind === 'admin_vote';
      if (officialCb) officialCb.checked = isOfficial;
      updateEscrowUI();
    },
  },
    h('option', { value: 'user_giveaway', selected: kind === 'user_giveaway' }, '🎁 Розыгрыш с онлайн-рулеткой (рандом)'),
    h('option', { value: 'admin_vote', selected: kind === 'admin_vote' }, '🏆 Конкурс работ / фото с голосованием (Админ)'),
  ) : null;

  const officialCb = cfg.can_admin ? h('input', {
    type: 'checkbox', checked: isOfficial,
    onchange: e => {
      if (kind === 'admin_vote') { e.target.checked = true; return; }
      isOfficial = e.target.checked;
      updateEscrowUI();
    },
  }) : null;

  const titleIn = h('input.input', { placeholder: 'Например: Розыгрыш 500 монет или Конкурс лучшего фото', maxlength: 120, oninput: e => { title = e.target.value; } });
  const descIn = h('textarea.input', { rows: 3, placeholder: 'Правила и описание конкурса…', oninput: e => { desc = e.target.value; } });
  const coverIn = h('input.input', { type: 'file', accept: 'image/*', onchange: e => { coverFile = e.target.files[0] || null; } });

  const prizeTypeSel = h('select.input', {
    onchange: e => { prizeType = e.target.value; updateEscrowUI(); },
  },
    h('option', { value: 'money', selected: true }, `🪙 Монеты (${cfg.money_name || 'монет'})`),
    h('option', { value: 'balls' }, '⭐ Баллы сайта'),
    h('option', { value: 'vip' }, `👑 VIP-статус (дней, ~${vipDayCost} мон./день)`),
  );
  const prizeAmtIn = h('input.input', { type: 'number', min: 1, value: '50', oninput: e => { prizeAmount = Math.max(1, Number(e.target.value) || 1); updateEscrowUI(); } });
  const winCntIn = h('input.input', { type: 'number', min: 1, max: 20, value: '1', oninput: e => { winnersCount = Math.max(1, Math.min(20, Number(e.target.value) || 1)); updateEscrowUI(); } });
  const durIn = h('input.input', { type: 'number', min: 2, max: 43200, value: '60', oninput: e => { durationMin = Math.max(2, Number(e.target.value) || 60); } });

  const presets = [
    ['5 мин', 5], ['30 мин', 30], ['1 час', 60], ['6 ч', 360], ['24 ч', 1440], ['3 дня', 4320], ['7 дней', 10080],
  ];
  const presetRow = h('div.row', { style: 'flex-wrap:wrap;gap:6px' }, ...presets.map(([lbl, m]) =>
    h('button.btn.sm', { type: 'button', onclick: () => { durationMin = m; durIn.value = String(m); } }, lbl),
  ));

  // Поиск спонсоров
  const spIn = h('input.input', { placeholder: 'Найти сообщество или пользователя-спонсора…' });
  const spRes = h('div.list');
  let spTimer = null;
  spIn.oninput = () => {
    clearTimeout(spTimer);
    spTimer = setTimeout(async () => {
      const q = spIn.value.trim();
      if (!q) { spRes.replaceChildren(); return; }
      const r = await api.get('/api/contests/sponsors?q=' + encodeURIComponent(q), null, { silent: true });
      const items = [];
      (r.groups || []).slice(0, 4).forEach(g => items.push(h('div.list-item',
        h('div.main', h('b', '👥 ' + g.name), h('div.small.muted', `Сообщество · ${g.members} уч.`)),
        ui.btn('Добавить', { small: true, onclick: () => { selGroups.set(g.id, g); renderChips(); spRes.replaceChildren(); spIn.value = ''; } }),
      )));
      (r.users || []).slice(0, 4).forEach(u => items.push(h('div.list-item',
        ui.avatar(u, 28),
        h('div.main', h('b', u.nick), h('div.small.muted', `Пользователь #${u.id}`)),
        ui.btn('Добавить', { small: true, onclick: () => { selUsers.set(u.id, u); renderChips(); spRes.replaceChildren(); spIn.value = ''; } }),
      )));
      spRes.replaceChildren(...items);
    }, 260);
  };
  sponsorsBox.append(
    h('div.field', h('label', 'Спонсоры (необязательно: вступление в группы / подписка на пользователей)'), spIn, chipsRow, spRes),
  );

  updateEscrowUI();

  const mo = ui.modal({
    title: '🎉 Создать конкурс / розыгрыш',
    wide: true,
    body: body,
  });

  body.append(
    kindSel ? h('div.field', h('label', 'Формат'), kindSel) : null,
    officialCb ? h('label.check', officialCb, h('span', h('b', 'Официальный от администрации'), h('div.hint', 'Призы выдаются системой, с вашего баланса ничего не списывается'))) : null,
    h('div.field', h('label', 'Название'), titleIn),
    h('div.field', h('label', 'Описание и правила'), descIn),
    h('div.grid-2',
      h('div.field', h('label', 'Тип награды'), prizeTypeSel),
      h('div.field', h('label', 'Размер (на 1 победителя / дн. VIP)'), prizeAmtIn),
    ),
    h('div.grid-2',
      h('div.field', h('label', 'Кол-во победителей (1–20)'), winCntIn),
      h('div.field', h('label', 'Таймер (минут)'), durIn),
    ),
    presetRow,
    sponsorsBox,
    h('div.field', h('label', 'Обложка (необязательно)'), coverIn),
    escrowBox,
    h('div.row',
      ui.btn('Запустить конкурс', {
        kind: 'primary', ic: 'zap',
        onclick: async () => {
          if (title.trim().length < 3) { ui.toast('Введите название (минимум 3 символа)', 'error'); return; }
          const fd = new FormData();
          fd.append('kind', kind);
          fd.append('title', title.trim());
          fd.append('description', desc.trim());
          fd.append('prize_type', prizeType);
          fd.append('prize_amount', String(prizeAmount));
          fd.append('winners_count', String(winnersCount));
          fd.append('duration_min', String(durationMin));
          fd.append('is_official', isOfficial ? '1' : '0');
          fd.append('allow_photo', kind === 'admin_vote' ? '1' : '0');
          fd.append('req_groups', JSON.stringify([...selGroups.keys()]));
          fd.append('req_users', JSON.stringify([...selUsers.keys()]));
          if (coverFile) fd.append('cover', coverFile);
          const r = await api.upload('/api/contests', fd);
          ui.ok('Конкурс успешно создан!');
          mo.close();
          router.go('/contests/' + r.id);
        },
      }),
    ),
  );
}

// ────────────────────────── СПИСОК КОНКУРСОВ /contests ──────────────────────────
router.add('/contests', async ctx => {
  ctx.title('Конкурсы и Розыгрыши');
  let filterKind = ctx.query.kind || 'all';
  let filterStatus = ctx.query.status || 'all';

  const data = await api.get(`/api/contests?kind=${encodeURIComponent(filterKind)}&status=${encodeURIComponent(filterStatus)}`);
  const offset = (data.now || Math.floor(Date.now() / 1000)) - Math.floor(Date.now() / 1000);
  const timers = [];

  const tick = setInterval(() => {
    const now = Math.floor(Date.now() / 1000) + offset;
    timers.forEach(({ el, endsAt }) => {
      const rem = endsAt - now;
      el.textContent = rem > 0 ? fmtCountdown(rem) : 'Подводим итоги…';
    });
  }, 1000);
  ctx.onLeave(() => clearInterval(tick));

  const tabs = [
    ['all', 'all', 'Все'],
    ['admin_vote', 'active', '🏆 От администрации'],
    ['user_giveaway', 'active', '🎁 Розыгрыши'],
    ['all', 'finished', '✅ Завершённые'],
  ];

  const cards = (data.items || []).map(ct => {
    const isVote = ct.kind === 'admin_vote';
    const coverStyle = ct.cover_url ? `background-image:url('${ct.cover_url}')` : '';
    const tEl = h('span.ct-timer', ct.status === 'active'
      ? fmtCountdown(ct.ends_at - (Math.floor(Date.now() / 1000) + offset))
      : 'Завершён');
    if (ct.status === 'active') timers.push({ el: tEl, endsAt: ct.ends_at });

    return h('a.ct-card', { href: `/contests/${ct.id}`, onclick: e => { e.preventDefault(); router.go(`/contests/${ct.id}`); } },
      h('div.ct-cover.' + (isVote ? 'vote' : 'giveaway'), { style: coverStyle },
        h('div.row',
          h('span.badge' + (isVote ? '.primary' : ''), isVote ? '🏆 Конкурс работ' : '🎁 Розыгрыш'),
          ct.is_official ? h('span.badge.ok', '🛡️ Официальный') : null,
          ct.joined ? h('span.badge.ok', '✓ Участвую') : null,
        ),
        h('div.ct-prize-pill', `${prizeIcon(ct.prize_type)} ${ct.prize_label}` + (ct.winners_count > 1 ? ` × ${ct.winners_count}` : '')),
      ),
      h('div.ct-card-body',
        h('b', { style: 'font-size:1.02rem' }, ct.title),
        ct.description ? h('div.small.muted', ct.description.length > 95 ? ct.description.slice(0, 95) + '…' : ct.description) : null,
        h('div.row', { style: 'margin-top:auto;justify-content:space-between;padding-top:6px' },
          h('span.small.muted', `👥 ${ct.entries_count} уч.` + ((ct.req_groups_cnt + ct.req_users_cnt) > 0 ? ` · ${ct.req_groups_cnt + ct.req_users_cnt} спонс.` : '')),
          tEl,
        ),
      ),
    );
  });

  return [
    ui.pageHead('🏆 Конкурсы и Розыгрыши',
      state.user ? ui.btn('Создать розыгрыш', { ic: 'plus', kind: 'primary', small: true, onclick: () => openCreateContestModal('user_giveaway') }) : null,
      data.can_admin ? ui.btn('Конкурс (Админ)', { ic: 'shield', small: true, onclick: () => openCreateContestModal('admin_vote') }) : null,
    ),
    h('div.tabs', ...tabs.map(([k, s, lbl]) => h('a.tab' + (filterKind === k && filterStatus === s ? '.active' : ''), {
      href: `/contests?kind=${k}&status=${s}`,
      onclick: e => { e.preventDefault(); router.go(`/contests?kind=${k}&status=${s}`); },
    }, lbl))),
    cards.length ? h('div.ct-grid', ...cards) : ui.card(ui.empty('Конкурсов в этой категории пока нет. Создайте первый розыгрыш!', 'award')),
  ];
});

// ────────────────────────── СТРАНИЦА КОНКУРСА /contests/:id ──────────────────────────
router.add('/contests/:id', async ctx => {
  const cid = Number(ctx.params.id);
  let ct = await api.get(`/api/contests/${cid}`);
  ctx.title(ct.title);

  const offset = (ct.now || Math.floor(Date.now() / 1000)) - Math.floor(Date.now() / 1000);
  const timerEl = h('span', ct.status === 'active' ? fmtCountdown(ct.ends_at - (Math.floor(Date.now() / 1000) + offset)) : 'Завершён');
  const rouletteHost = h('div.stack');
  let roulettePlayed = false;

  // ── Анимация честной онлайн-рулетки
  async function playRoulette(drawUsers, winners) {
    if (!drawUsers || !drawUsers.length || !winners || !winners.length) return;
    roulettePlayed = true;
    const statusLbl = h('div.small.muted', '🎰 Запускаем криптографически честную рулетку…');
    const track = h('div.ct-roulette-track');
    const viewport = h('div.ct-roulette-viewport', h('div.ct-roulette-pointer'), track);
    rouletteHost.replaceChildren(
      h('div.ct-roulette-box.stack',
        h('div.row', h('b', '🎰 Онлайн-рулетка розыгрыша'), h('span.badge.primary', 'crypto/rand')),
        statusLbl,
        viewport,
      ),
    );

    const slotW = 104; // 96px + 8px gap
    for (let wi = 0; wi < winners.length; wi++) {
      const win = winners[wi];
      statusLbl.textContent = `🎯 Разыгрываем ${win.place}-е место (${win.prize_text})…`;

      // Формируем ленту из 64 слотов, победитель — строго на позиции 52
      const winPos = 52;
      const slots = [];
      for (let i = 0; i < 64; i++) {
        const u = i === winPos ? (win.user || { id: win.uid, nick: 'ID ' + win.uid }) : drawUsers[Math.floor(Math.random() * drawUsers.length)];
        slots.push(h('div.ct-r-slot', { 'data-i': String(i) }, ui.avatar(u, 46), h('div.ct-r-nick', u.nick || ('#' + u.id))));
      }
      track.style.transition = 'none';
      track.style.transform = 'translateX(0px)';
      track.replaceChildren(...slots);
      void track.offsetWidth; // reflow

      const vpW = viewport.clientWidth || 600;
      const jitter = (Math.random() - 0.5) * 44;
      const targetX = (winPos * slotW + 52) - vpW / 2 + jitter;

      // Мягкие тики во время вращения
      let ticks = 0;
      const tickInt = setInterval(() => {
        ticks++;
        if (ticks < 24) playTickSound(520 + (ticks % 4) * 45, 0.025);
        else clearInterval(tickInt);
      }, 160);

      track.style.transition = 'transform 4.6s cubic-bezier(0.08, 0.85, 0.14, 1)';
      track.style.transform = `translateX(${-targetX}px)`;

      await new Promise(res => setTimeout(res, 4800));
      clearInterval(tickInt);
      slots[winPos].classList.add('winner');
      playTickSound(880, 0.14);
      setTimeout(() => playTickSound(1174, 0.22), 90);
      statusLbl.textContent = `🏆 ${win.place}-е место: ${win.user ? win.user.nick : 'ID ' + win.uid} — ${win.prize_text}!`;
      launchConfetti();
      if (wi < winners.length - 1) await new Promise(res => setTimeout(res, 1500));
    }
  }

  // Слушаем SSE завершения розыгрыша в реальном времени!
  const unJoin = events.join('contest:' + cid, () => {});
  const offDraw = bus.on('sse:contest_draw', async ev => {
    if (!ev || Number(ev.contest_id) !== cid) return;
    ct = await api.get(`/api/contests/${cid}`, null, { silent: true });
    if (ct.kind === 'user_giveaway' && !roulettePlayed && (ct.winners || []).length) {
      await playRoulette(ct.draw_users || [], ct.winners || []);
      setTimeout(() => router.render(), 1800);
    } else {
      router.render();
    }
  });

  // Живой тикающий таймер
  const tick = setInterval(async () => {
    if (ct.status !== 'active') return;
    const rem = ct.ends_at - (Math.floor(Date.now() / 1000) + offset);
    timerEl.textContent = rem > 0 ? fmtCountdown(rem) : '00:00:00 · Запускаем рулетку…';
    if (rem <= -2) {
      clearInterval(tick);
      const fresh = await api.get(`/api/contests/${cid}`, null, { silent: true });
      if (fresh.status === 'finished' && !roulettePlayed) {
        ct = fresh;
        if (ct.kind === 'user_giveaway' && (ct.winners || []).length) {
          await playRoulette(ct.draw_users || [], ct.winners || []);
          setTimeout(() => router.render(), 1600);
        } else {
          router.render();
        }
      }
    }
  }, 1000);

  ctx.onLeave(() => {
    clearInterval(tick);
    offDraw && offDraw();
    unJoin && unJoin();
  });

  const isVote = ct.kind === 'admin_vote';
  const heroStyle = ct.cover_url ? `background-image:url('${ct.cover_url}')` : '';

  // ── Блок победителей (если завершён)
  const winnersList = ct.winners || [];
  const winnersCard = ct.status === 'finished' ? h('div.card.pad.stack',
    h('div.row',
      h('b.grow', { style: 'font-size:1.08rem' }, winnersList.length ? '🏆 Победители конкурса' : 'Конкурс завершён без участников'),
      ct.kind === 'user_giveaway' && winnersList.length ? ui.btn('🎰 Повтор рулетки', {
        small: true, kind: 'primary',
        onclick: () => playRoulette(ct.draw_users || [], winnersList),
      }) : null,
    ),
    winnersList.length ? h('div.list', ...winnersList.map(w => h('div.list-item',
      h('b', { style: 'font-size:1.25rem;width:28px;text-align:center' }, w.place <= 3 ? ['🥇', '🥈', '🥉'][w.place - 1] : `#${w.place}`),
      w.user ? ui.avatar(w.user, 38) : null,
      h('div.main',
        h('div.title', w.user ? ui.userLink(w.user) : 'ID ' + w.uid),
        h('div.small.muted', `${prizeIcon(ct.prize_type)} Награда зачислена: ${w.prize_text}` + (w.votes ? ` · ❤️ ${w.votes} голосов` : '')),
      ),
    ))) : h('div.small.muted', 'Участников не было. Замороженный призовой фонд возвращён создателю.'),
    ct.proof_hash ? h('details.small.muted',
      h('summary', { style: 'cursor:pointer' }, '🔍 Проверка честности (Provably Fair · crypto/rand)'),
      h('div', { style: 'margin-top:6px;word-break:break-all' },
        h('div', 'Seed: ', h('code.bb-mono', ct.seed || '')),
        h('div', 'SHA-256 Proof: ', h('code.bb-mono', ct.proof_hash || '')),
      ),
    ) : null,
  ) : null;

  // ── Блок участия для розыгрыша (user_giveaway)
  let actionBlock = null;
  if (ct.status === 'active' && !isVote) {
    const reqG = ct.req_groups || [];
    const reqU = ct.req_users || [];
    const hasReqs = reqG.length > 0 || reqU.length > 0;
    actionBlock = h('div.card.pad.stack',
      h('b', hasReqs ? '📋 Условия участия (Спонсоры)' : '🎁 Участие в розыгрыше'),
      hasReqs ? h('div.list',
        ...reqG.map(g => h('div.list-item',
          h('span', { style: 'font-size:18px' }, g.satisfied ? '✅' : '❌'),
          h('div.main',
            h('a', { href: `/groups/${g.id}`, onclick: e => { e.preventDefault(); router.go(`/groups/${g.id}`); } }, h('b', '👥 ' + g.name)),
            h('div.small.muted', g.satisfied ? 'Вы состоите в сообществе' : 'Необходимо вступить в сообщество'),
          ),
          !g.satisfied ? ui.btn('Перейти', { small: true, href: `/groups/${g.id}` }) : null,
        )),
        ...reqU.map(u => h('div.list-item',
          h('span', { style: 'font-size:18px' }, u.satisfied ? '✅' : '❌'),
          u.user ? ui.avatar(u.user, 32) : null,
          h('div.main',
            u.user ? ui.userLink(u.user) : 'ID ' + u.id,
            h('div.small.muted', u.satisfied ? 'Вы подписаны / в друзьях' : 'Необходимо подписаться (добавить в друзья)'),
          ),
          !u.satisfied ? ui.btn('Профиль', { small: true, href: `/user/${u.id}` }) : null,
        )),
      ) : h('div.small.muted', 'Дополнительных условий нет — участвовать может любой пользователь!'),
      h('div.row',
        !state.user ? ui.btn('Войти для участия', { kind: 'primary', href: '/login' })
          : ct.joined ? h('span.badge.ok', { style: 'padding:8px 14px;font-size:0.95rem' }, '✅ Вы участвуете в розыгрыше! Ждите рулетку.')
            : ui.btn(ct.all_satisfied ? '🎉 Участвовать в розыгрыше!' : '🔄 Проверить условия и участвовать', {
              kind: 'primary', ic: 'zap',
              onclick: async () => {
                await api.post(`/api/contests/${cid}/join`, {});
                ui.ok('Вы в списке участников! Удачи в рулетке!');
                router.render();
              },
            }),
        hasReqs && !ct.joined ? ui.btn('Обновить проверку', { small: true, onclick: () => router.render() }) : null,
      ),
    );
  }

  // ── Форма подачи работы для конкурса администрации (admin_vote)
  if (ct.status === 'active' && isVote && state.user && !ct.joined) {
    const workText = h('textarea.input', { rows: 2, placeholder: 'Опишите вашу работу или добавьте подпись к фото…' });
    const workPhoto = h('input.input', { type: 'file', accept: 'image/*' });
    actionBlock = h('form.card.pad.stack', {
      onsubmit: async e => {
        e.preventDefault();
        const fd = new FormData();
        fd.append('text', workText.value.trim());
        if (workPhoto.files && workPhoto.files[0]) fd.append('photo', workPhoto.files[0]);
        await api.upload(`/api/contests/${cid}/join`, fd);
        ui.ok('Ваша работа добавлена на конкурс!');
        router.render();
      },
    },
      h('b', '📸 Подать работу на конкурс'),
      ct.allow_photo ? h('div.field', h('label', 'Фотография / изображение работы'), workPhoto) : null,
      h('div.field', h('label', 'Описание / название работы'), workText),
      h('div.row', h('button.btn.primary', { type: 'submit' }, icon('upload', 15), h('span', 'Опубликовать работу'))),
    );
  }

  // ── Галерея работ (admin_vote) или список участников (user_giveaway)
  const winnerMap = new Map(winnersList.map(w => [w.uid, w.place]));
  let entriesSection = null;
  if (isVote) {
    const works = (ct.entries || []).map(e => {
      const place = winnerMap.get(e.user_id);
      const vBtn = h('button.btn.sm' + (e.voted ? '.primary' : ''), {
        type: 'button',
        disabled: ct.status !== 'active' || !state.user || state.user.id === e.user_id,
        onclick: async () => {
          const r = await api.post(`/api/contests/${cid}/entries/${e.id}/vote`, {});
          e.voted = r.voted;
          e.votes = r.votes;
          vBtn.className = 'btn sm' + (e.voted ? ' primary' : '');
          vBtn.textContent = `❤️ ${e.votes}`;
        },
      }, `❤️ ${e.votes}`);
      return h('div.ct-work-card' + (place ? '.win' : ''),
        e.photo_url ? h('img.ct-work-img', {
          src: e.photo_url, alt: 'Работа',
          onclick: () => ui.modal({ title: e.user ? e.user.nick : 'Работа', wide: true, body: h('img', { src: e.photo_url, style: 'width:100%;border-radius:10px' }) }),
        }) : null,
        h('div.ct-work-body',
          h('div.row',
            e.user ? ui.avatar(e.user, 30) : null,
            h('div.grow', e.user ? ui.userLink(e.user) : 'ID ' + e.user_id),
            place ? h('span.badge.ok', place <= 3 ? ['🥇', '🥈', '🥉'][place - 1] + ` ${place} место` : `#${place}`) : null,
          ),
          e.text ? h('div.small', e.text) : null,
          h('div.row', { style: 'margin-top:auto;justify-content:space-between' },
            vBtn,
            e.can_delete ? h('button.btn.sm.ghost', {
              type: 'button', title: 'Удалить работу',
              onclick: async () => {
                if (!(await ui.confirm('Удалить эту работу?'))) return;
                await api.del(`/api/contests/${cid}/entries/${e.id}`);
                router.render();
              },
            }, icon('trash', 14)) : null,
          ),
        ),
      );
    });
    entriesSection = h('div.stack',
      h('b', `🎨 Конкурсные работы (${works.length})`),
      works.length ? h('div.ct-works-grid', ...works) : ui.card(ui.empty('Работ пока нет — станьте первым участником!')),
    );
  } else {
    const parts = ct.entries || [];
    entriesSection = h('div.card',
      h('div.card-title', icon('users', 17), `Участники розыгрыша (${parts.length})`),
      parts.length ? h('div.list', ...parts.map((e, i) => h('div.list-item',
        h('span.small.muted', { style: 'width:24px' }, `#${parts.length - i}`),
        e.user ? ui.avatar(e.user, 32) : null,
        h('div.main', e.user ? ui.userLink(e.user) : 'ID ' + e.user_id, ' · ', h('span.small.muted', fmt.ago(e.created_at))),
        winnerMap.has(e.user_id) ? h('span.badge.ok', `🏆 ${winnerMap.get(e.user_id)} место`) : null,
      ))) : ui.empty('Участников пока нет — успейте занять место!'),
    );
  }

  return [
    ui.breadcrumbs([{ href: '/contests', title: 'Конкурсы' }, { title: ct.title }]),
    h('div.ct-hero.' + (isVote ? 'vote' : 'giveaway'), { style: heroStyle },
      h('div.stack',
        h('div.row',
          h('span.badge' + (isVote ? '.primary' : ''), isVote ? '🏆 Конкурс работ (голосование)' : '🎁 Онлайн-розыгрыш (рулетка)'),
          ct.is_official ? h('span.badge.ok', '🛡️ От администрации') : h('span.badge.ok', '🔒 Призовой фонд в эскроу'),
          ct.status === 'finished' ? h('span.badge', 'Завершён') : null,
        ),
        h('h1', { style: 'margin:0;font-size:1.45rem;color:#fff' }, ct.title),
        ct.description ? h('div', { style: 'opacity:0.92;white-space:pre-wrap' }, ct.description) : null,
        h('div.row', { style: 'flex-wrap:wrap;gap:10px;margin-top:4px' },
          h('div.ct-prize-pill', `${prizeIcon(ct.prize_type)} Приз: ${ct.prize_label}` + (ct.winners_count > 1 ? ` × ${ct.winners_count} побед.` : '')),
          h('div.ct-countdown-box', '⏱ ', timerEl),
        ),
        h('div.row', { style: 'margin-top:4px;opacity:0.9;font-size:13px' },
          'Организатор: ', ct.creator ? ui.userLink(ct.creator) : 'ID ' + ct.creator_id,
          ct.can_finish ? ui.btn('Подвести итоги сейчас', {
            small: true,
            onclick: async () => {
              if (!(await ui.confirm('Подвести итоги конкурса прямо сейчас и выдать призы?'))) return;
              await api.post(`/api/contests/${cid}/finish`, {});
              ui.ok('Итоги подведены!');
            },
          }) : null,
          ct.can_cancel ? ui.btn('Отменить', {
            small: true, kind: 'danger',
            onclick: async () => {
              if (!(await ui.confirm('Отменить конкурс? Замороженные средства вернутся на баланс.', { danger: true }))) return;
              await api.post(`/api/contests/${cid}/cancel`, {});
              ui.ok('Конкурс отменён');
              router.go('/contests');
            },
          }) : null,
        ),
      ),
    ),
    rouletteHost,
    winnersCard,
    actionBlock,
    entriesSection,
  ];
});
