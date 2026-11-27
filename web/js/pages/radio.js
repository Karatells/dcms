// Интерактивное Онлайн-Радио (/radio) с настоящим MP3-потоком для браузера и VLC/AIMP/Winamp.
import { h, api, ui, router, state, icon, fmt, events } from '../core.js';

if (!document.querySelector('link[href="/css/radio.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/radio.css' }));
}

router.add('/radio', async ctx => {
  ctx.title('Онлайн-Радио');
  const root = h('div.stack');

  let st;
  try {
    st = await api.get('/api/radio/state');
  } catch (e) {
    root.replaceChildren(ui.empty(e.message || 'Не удалось загрузить радио'));
    return root;
  }

  const streamURL = `${location.origin}${st.stream_path || '/api/radio/stream.mp3'}`;
  const playlistURL = st.playlist_path || '/api/radio/playlist.m3u';
  let catalog = st.catalog || [];
  let myBalls = st.balls || 0;
  const canForceSkip = !!st.can_force_skip;

  // HTML5 аудиоплеер
  const audio = new Audio();
  audio.preload = 'none';
  audio.volume = Number(localStorage.getItem('dcms_radio_vol') ?? 0.8);
  let listening = false;

  // Элементы плеера
  const discEl = h('div.rd-disc');
  const eqEl = h('div.rd-eq', h('span'), h('span'), h('span'), h('span'));
  const liveBadge = h('span.rd-live-badge.idle', eqEl, h('span', 'Ожидание'));
  const listenersBadge = h('span.badge', '🎧 0 слушателей');
  const titleEl = h('h2.rd-track-title', 'Нажмите «Слушать», чтобы запустить эфир');
  const artistEl = h('div.rd-track-artist', '');
  const orderByEl = h('div.muted', { style: 'font-size:12px;margin-top:4px;display:none' });

  const playBtn = h('button.btn.primary.rd-play-btn', { onclick: togglePlay }, '▶ Слушать эфир');
  const skipBtn = h('button.btn', { onclick: voteSkip }, '⏭ Пропустить');

  const volInput = h('input', {
    type: 'range',
    min: '0',
    max: '1',
    step: '0.02',
    value: String(audio.volume),
    oninput: e => {
      audio.volume = Number(e.target.value);
      localStorage.setItem('dcms_radio_vol', String(audio.volume));
    },
  });

  function setListeningUI(active) {
    listening = active;
    discEl.classList.toggle('spin', active);
    playBtn.textContent = active ? '⏸ Остановить' : '▶ Слушать эфир';
  }

  async function togglePlay() {
    if (listening) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setListeningUI(false);
      return;
    }
    try {
      audio.src = `${st.stream_path || '/api/radio/stream.mp3'}?t=${Date.now()}`;
      setListeningUI(true);
      await audio.play();
    } catch (e) {
      setListeningUI(false);
      ui.toast('Не удалось подключиться к потоку. Проверьте, загружена ли музыка в раздел /music.', 'err');
    }
  }

  audio.addEventListener('error', () => {
    if (listening) {
      setListeningUI(false);
      ui.toast('Поток прервался. Возможно, в библиотеке /music пока нет треков.', 'err');
    }
  });

  async function voteSkip() {
    if (!state.user) {
      ui.toast('Войдите в аккаунт, чтобы голосовать за пропуск', 'err');
      return;
    }
    try {
      const r = await api.post('/api/radio/skip');
      if (r.state) applyState(r.state);
      ui.toast(r.skipped ? 'Трек пропущен!' : 'Голос за пропуск учтён');
    } catch (e) {
      ui.toast(e.message || 'Ошибка', 'err');
    }
  }

  // Блок внешнего плеера (VLC / AIMP / Winamp)
  const urlInput = h('input.rd-ext-url', { type: 'text', readonly: true, value: streamURL, onclick: e => e.target.select() });
  const copyBtn = h('button.btn.sm', {
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(streamURL);
      } catch {
        urlInput.select();
        document.execCommand('copy');
      }
      ui.toast('Ссылка на MP3-поток скопирована!');
    },
  }, icon('copy', 15), ' Копировать');

  const m3uLink = h('a.btn.sm.primary', { href: playlistURL, download: 'dcms-radio.m3u' }, icon('download', 15), ' Скачать .m3u');

  const extCard = h('div.card',
    h('div', { style: 'font-weight:700;font-size:15px' }, '📻 Слушать в VLC, AIMP, Winamp или другом плеере'),
    h('div.muted', { style: 'font-size:13px;margin-top:4px' },
      'Скачайте плейлист .m3u или вставьте прямую ссылку в любой MP3-плеер (в VLC: Медиа → Открыть URL). Названия треков передаются в плеер в реальном времени (ICY).'),
    h('div.rd-ext-box', urlInput, copyBtn, m3uLink),
  );

  // Очередь и заказ треков
  const queueBox = h('div.rd-queue-list');
  const ballsBadge = h('span.badge', `💰 Ваши баллы: ${myBalls}`);
  const searchInput = h('input', { type: 'search', placeholder: 'Поиск трека по названию или исполнителю…', oninput: renderCatalog });
  const catalogBox = h('div.rd-catalog-list');

  function renderQueue(q) {
    if (!q || !q.length) {
      queueBox.replaceChildren(h('div.muted', { style: 'font-size:13px' }, 'Очередь заказов пуста — играет автодиджей из раздела «Музыка».'));
      return;
    }
    queueBox.replaceChildren(...q.map((item, idx) =>
      h('div.rd-row',
        h('div.rd-row-info',
          h('div.rd-row-title', `${idx + 1}. ${item.title || 'Без названия'}`),
          h('div.rd-row-sub', `${item.artist || 'Неизвестный исполнитель'}${item.order_nick ? ' · заказал ' + item.order_nick : ''}`),
        ),
      ),
    ));
  }

  function renderCatalog() {
    const q = (searchInput.value || '').trim().toLowerCase();
    const list = q
      ? catalog.filter(t => ((t.title || '') + ' ' + (t.artist || '')).toLowerCase().includes(q))
      : catalog;
    if (!catalog.length) {
      catalogBox.replaceChildren(
        h('div.muted', { style: 'font-size:13px' },
          'В библиотеке пока нет треков. ',
          h('a', { href: '/music' }, 'Загрузите музыку в раздел «Музыка»'),
          ' — и она сразу зазвучит на радио!'),
      );
      return;
    }
    if (!list.length) {
      catalogBox.replaceChildren(h('div.muted', { style: 'font-size:13px' }, 'Ничего не найдено'));
      return;
    }
    catalogBox.replaceChildren(...list.slice(0, 40).map(tr =>
      h('div.rd-row',
        h('div.rd-row-info',
          h('div.rd-row-title', tr.title || 'Без названия'),
          h('div.rd-row-sub', tr.artist || 'Неизвестный исполнитель'),
        ),
        h('button.btn.sm', {
          onclick: async () => {
            if (!state.user) { ui.toast('Войдите в аккаунт для заказа трека', 'err'); return; }
            try {
              const r = await api.post('/api/radio/order', { track_id: tr.id });
              if (typeof r.balls === 'number') {
                myBalls = r.balls;
                ballsBadge.textContent = `💰 Ваши баллы: ${myBalls}`;
              }
              if (r.state) applyState(r.state);
              ui.toast(`Трек «${tr.title}» добавлен в очередь!`);
            } catch (e) {
              ui.toast(e.message || 'Не удалось заказать трек', 'err');
            }
          },
        }, 'Заказать · 5 б.'),
      ),
    ));
  }

  // Чат эфира
  const chatLog = h('div.rd-chat-log');
  const chatSeen = new Set();

  function mkChatNode(m) {
    return h('div.rd-chat-msg',
      m.user ? ui.avatar(m.user, 30) : null,
      h('div.rd-chat-body',
        h('div.rd-chat-head',
          m.user ? ui.userLink(m.user) : h('strong', 'Гость'),
          h('span.muted', fmt.time(m.time)),
        ),
        h('div.rd-chat-text', m.text),
      ),
    );
  }

  function renderChat(list) {
    chatSeen.clear();
    if (!list || !list.length) {
      chatLog.replaceChildren(h('div.muted', { style: 'font-size:13px;text-align:center;margin:auto' }, 'Чат эфира пока пуст. Передайте кому-нибудь привет!'));
      return;
    }
    chatLog.replaceChildren(...list.map(m => {
      chatSeen.add(m.id);
      return mkChatNode(m);
    }));
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function appendChat(m) {
    if (!m || chatSeen.has(m.id)) return;
    if (chatSeen.size === 0) chatLog.replaceChildren();
    chatSeen.add(m.id);
    chatLog.append(mkChatNode(m));
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  const chatInput = h('input', { type: 'text', maxlength: '300', placeholder: state.user ? 'Написать в чат эфира…' : 'Войдите, чтобы писать в чат', disabled: !state.user });
  const chatForm = h('form.rd-chat-form', {
    onsubmit: async e => {
      e.preventDefault();
      if (!state.user) return;
      const txt = chatInput.value.trim();
      if (!txt) return;
      chatInput.value = '';
      try {
        const r = await api.post('/api/radio/chat', { text: txt });
        if (r.msg) appendChat(r.msg);
      } catch (err) {
        ui.toast(err.message || 'Ошибка отправки', 'err');
      }
    },
  }, chatInput, h('button.btn.primary.sm', { type: 'submit', disabled: !state.user }, 'Отправить'));

  function applyState(s) {
    if (!s) return;
    const isLive = !!s.playing && !!s.current;
    liveBadge.className = isLive ? 'rd-live-badge' : 'rd-live-badge idle';
    eqEl.classList.toggle('live', isLive);
    liveBadge.lastChild.textContent = isLive ? 'В ЭФИРЕ' : 'Ожидание слушателей';
    const cnt = s.listeners || 0;
    listenersBadge.textContent = `🎧 ${cnt} ${cnt === 1 ? 'слушатель' : cnt >= 2 && cnt <= 4 ? 'слушателя' : 'слушателей'}`;

    if (s.current) {
      titleEl.textContent = s.current.title || 'Без названия';
      artistEl.textContent = s.current.artist || 'Неизвестный исполнитель';
      if (s.current.order_nick) {
        orderByEl.textContent = `⭐ Заказал: ${s.current.order_nick}`;
        orderByEl.style.display = 'block';
      } else {
        orderByEl.style.display = 'none';
      }
    } else {
      titleEl.textContent = 'Нажмите «Слушать эфир» или откройте поток в VLC';
      artistEl.textContent = 'Эфир запускается автоматически при подключении первого слушателя';
      orderByEl.style.display = 'none';
    }

    skipBtn.disabled = !s.current;
    skipBtn.textContent = canForceSkip
      ? '⏭ Пропустить'
      : `⏭ Пропустить (${s.skip_votes || 0}/${s.skip_needed || 2})`;

    renderQueue(s.queue);
  }

  const playerCard = h('div.card',
    h('div.rd-hero',
      discEl,
      h('div.rd-meta',
        h('div.rd-status-row', liveBadge, listenersBadge),
        titleEl,
        artistEl,
        orderByEl,
        h('div.rd-controls',
          playBtn,
          skipBtn,
          h('div.rd-vol', '🔊', volInput),
        ),
      ),
    ),
  );

  const orderCard = h('div.card',
    h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px' },
      h('h3', { style: 'margin:0' }, '🎵 Очередь и заказ треков'),
      state.user ? ballsBadge : null,
    ),
    queueBox,
    h('div', { style: 'height:12px' }),
    searchInput,
    h('div', { style: 'height:8px' }),
    catalogBox,
  );

  const chatCard = h('div.card',
    h('h3', { style: 'margin:0 0 8px' }, '💬 Чат эфира'),
    chatLog,
    chatForm,
  );

  root.replaceChildren(
    playerCard,
    extCard,
    h('div.rd-grid', orderCard, chatCard),
  );

  applyState(st);
  renderCatalog();
  renderChat(st.chat);

  const unsub = events.join('radio', (ev, d) => {
    if (ev === 'radio_state') applyState(d);
    else if (ev === 'radio_chat') appendChat(d);
  });

  ctx.onLeave(() => {
    unsub();
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  });

  return root;
});
