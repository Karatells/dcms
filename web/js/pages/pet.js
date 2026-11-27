// Онлайн-игра «Тамагочи» (/pet и /pet/:uid): 6 анимированных SVG-персонажей, уход,
// встроенная мини-игра «Поймай вкусняшку», прогулки, магазин, гардероб, топ и визиты к друзьям.
import { h, api, ui, router, state, icon, fmt, link } from '../core.js';

if (!document.querySelector('link[href="/css/pet.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/pet.css' }));
}

const MOOD_TEXT = {
  sleeping: 'Спит и восстанавливает силы… 💤',
  sick: 'Приболел! Нужны витаминки 🤒',
  hungry: 'Очень проголодался! Покормите меня 🍽️',
  tired: 'Устал… Хочется поспать 🥱',
  dirty: 'Пора принять душ с пузырями 🫧',
  ecstatic: 'На седьмом небе от счастья! ✨',
  sad: 'Скучно… Погладьте или поиграйте со мной 🥺',
  happy: 'Отличное настроение! 😊',
};

const ROOM_NAMES = {
  cozy: 'Уютная комната',
  meadow: 'Весенний луг',
  beach: 'Тропический пляж',
  space: 'Космос',
  cyber: 'Неоновый город',
};

// Генератор живого SVG-персонажа с эмоциями, одеждой и надетыми аксессуарами
export function renderPetSVG(species, mood = 'happy', acc = '', stage = 'baby', outfit = '') {
  const palettes = {
    cat:      { body: '#f59e0b', dark: '#d97706', belly: '#fef3c7', cheek: '#fb7185' },
    dog:      { body: '#c27d38', dark: '#92400e', belly: '#fde68a', cheek: '#fca5a5' },
    dragon:   { body: '#10b981', dark: '#047857', belly: '#a7f3d0', cheek: '#fbbf24' },
    fox:      { body: '#f97316', dark: '#c2410c', belly: '#fff7ed', cheek: '#fda4af' },
    bunny:    { body: '#f472b6', dark: '#db2777', belly: '#fdf2f8', cheek: '#fda4af' },
    robot:    { body: '#6366f1', dark: '#4338ca', belly: '#e0e7ff', cheek: '#38bdf8' },
    unicorn:  { body: '#f5f3ff', dark: '#a855f7', belly: '#fae8ff', cheek: '#f472b6' },
    phoenix:  { body: '#ef4444', dark: '#b91c1c', belly: '#fef08a', cheek: '#fb923c' },
    astrocat: { body: '#1e293b', dark: '#0f172a', belly: '#334155', cheek: '#38bdf8' },
  };
  const c = palettes[species] || palettes.cat;

  // Задние элементы (ушки / крылья / хвост / плащ)
  let back = '';
  if (outfit === 'cape') {
    back += `<path d="M56,104 L26,162 Q100,174 174,162 L144,104 Z" fill="#dc2626" stroke="#991b1b" stroke-width="2.5"/>`;
  }
  if (species === 'cat' || species === 'astrocat') {
    back += `<polygon points="56,64 46,24 84,48" fill="${c.body}" stroke="${c.dark}" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="59,56 54,34 75,49" fill="${species === 'astrocat' ? '#38bdf8' : '#fda4af'}"/>
            <polygon points="144,64 154,24 116,48" fill="${c.body}" stroke="${c.dark}" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="141,56 146,34 125,49" fill="${species === 'astrocat' ? '#38bdf8' : '#fda4af'}"/>
            <path d="M148,146 Q178,136 172,108" fill="none" stroke="${c.body}" stroke-width="11" stroke-linecap="round"/>`;
  } else if (species === 'dog') {
    back += `<ellipse cx="48" cy="86" rx="16" ry="30" transform="rotate(14 48 86)" fill="${c.dark}"/>
            <ellipse cx="152" cy="86" rx="16" ry="30" transform="rotate(-14 152 86)" fill="${c.dark}"/>
            <path d="M148,145 Q176,125 166,104" fill="none" stroke="${c.dark}" stroke-width="10" stroke-linecap="round"/>`;
  } else if (species === 'dragon') {
    back += `<path d="M52,102 L18,74 L30,116 Z" fill="${c.dark}"/>
            <path d="M148,102 L182,74 L170,116 Z" fill="${c.dark}"/>
            <polygon points="74,44 64,20 86,38" fill="#fbbf24"/>
            <polygon points="126,44 136,20 114,38" fill="#fbbf24"/>
            <path d="M146,148 Q182,146 176,118" fill="none" stroke="${c.body}" stroke-width="10" stroke-linecap="round"/>`;
  } else if (species === 'fox') {
    back += `<polygon points="54,66 40,20 84,46" fill="${c.body}" stroke="${c.dark}" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="56,56 49,30 75,47" fill="#fff7ed"/>
            <polygon points="146,66 160,20 116,46" fill="${c.body}" stroke="${c.dark}" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="144,56 151,30 125,47" fill="#fff7ed"/>
            <ellipse cx="166" cy="136" rx="22" ry="12" transform="rotate(-24 166 136)" fill="${c.body}"/>
            <circle cx="180" cy="128" r="8" fill="#fff7ed"/>`;
  } else if (species === 'bunny') {
    back += `<ellipse cx="74" cy="36" rx="13" ry="34" transform="rotate(-8 74 36)" fill="${c.body}" stroke="${c.dark}" stroke-width="3"/>
            <ellipse cx="74" cy="38" rx="6" ry="22" transform="rotate(-8 74 38)" fill="#fce7f3"/>
            <ellipse cx="126" cy="36" rx="13" ry="34" transform="rotate(8 126 36)" fill="${c.body}" stroke="${c.dark}" stroke-width="3"/>
            <ellipse cx="126" cy="38" rx="6" ry="22" transform="rotate(8 126 38)" fill="#fce7f3"/>`;
  } else if (species === 'robot') {
    back += `<line x1="100" y1="42" x2="100" y2="20" stroke="${c.dark}" stroke-width="5" stroke-linecap="round"/>
            <circle cx="100" cy="16" r="8" fill="#38bdf8"/>
            <rect x="38" y="88" width="12" height="26" rx="6" fill="${c.dark}"/>
            <rect x="150" y="88" width="12" height="26" rx="6" fill="${c.dark}"/>`;
  } else if (species === 'unicorn') {
    back += `<path d="M52,62 Q36,42 62,48" fill="#ec4899"/><path d="M48,74 Q30,62 56,64" fill="#38bdf8"/>
            <polygon points="62,64 56,30 82,52" fill="${c.body}" stroke="${c.dark}" stroke-width="2.5"/>
            <polygon points="138,64 144,30 118,52" fill="${c.body}" stroke="${c.dark}" stroke-width="2.5"/>
            <polygon points="92,50 100,10 108,50" fill="#fbbf24" stroke="#d97706" stroke-width="2"/>`;
  } else if (species === 'phoenix') {
    back += `<path d="M54,104 Q14,64 26,118 Q18,136 52,132 Z" fill="#f97316" stroke="#b91c1c" stroke-width="2"/>
            <path d="M146,104 Q186,64 174,118 Q182,136 148,132 Z" fill="#f97316" stroke="#b91c1c" stroke-width="2"/>
            <polygon points="88,52 96,18 104,46 112,24 114,52" fill="#facc15" stroke="#ea580c" stroke-width="2"/>`;
  }

  // Тело
  const bodyShape = species === 'robot'
    ? `<rect x="48" y="44" width="104" height="114" rx="28" fill="${c.body}" stroke="${c.dark}" stroke-width="3"/>
       <rect x="62" y="64" width="76" height="52" rx="14" fill="#0f172a"/>
       <rect x="74" y="128" width="52" height="16" rx="8" fill="${c.belly}" opacity="0.85"/>`
    : `<ellipse cx="100" cy="108" rx="54" ry="56" fill="${c.body}" stroke="${c.dark}" stroke-width="3"/>
       <ellipse cx="100" cy="126" rx="34" ry="30" fill="${c.belly}"/>` +
       (species === 'astrocat' ? `<circle cx="70" cy="70" r="2.2" fill="#fde047"/><circle cx="132" cy="74" r="2" fill="#38bdf8"/><circle cx="122" cy="136" r="2.4" fill="#fde047"/><circle cx="76" cy="134" r="1.8" fill="#c084fc"/>` : '');

  // Одежда на тело (outfit)
  let outfitSvg = '';
  if (outfit === 'hoodie') {
    outfitSvg = `<path d="M52,118 Q100,130 148,118 Q154,154 128,162 L72,162 Q46,154 52,118 Z" fill="#7c3aed" stroke="#4c1d95" stroke-width="2.5"/>
                 <rect x="82" y="136" width="36" height="16" rx="6" fill="#6d28d9" stroke="#ddd6fe" stroke-width="1.5"/>
                 <line x1="92" y1="122" x2="90" y2="134" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
                 <line x1="108" y1="122" x2="110" y2="134" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>`;
  } else if (outfit === 'kimono') {
    outfitSvg = `<path d="M52,116 L100,132 L148,116 Q152,154 128,162 L72,162 Q48,154 52,116 Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>
                 <path d="M74,118 L112,158 M126,118 L92,148" stroke="#e11d48" stroke-width="4"/>
                 <rect x="56" y="136" width="88" height="11" rx="4" fill="#e11d48"/>`;
  } else if (outfit === 'cape') {
    outfitSvg = `<path d="M76,120 Q100,130 124,120" fill="none" stroke="#fbbf24" stroke-width="5" stroke-linecap="round"/>
                 <circle cx="100" cy="126" r="6" fill="#fbbf24" stroke="#b45309" stroke-width="2"/>`;
  } else if (outfit === 'tuxedo') {
    outfitSvg = `<path d="M52,118 Q100,128 148,118 Q152,154 128,162 L72,162 Q48,154 52,118 Z" fill="#0f172a" stroke="#334155" stroke-width="2"/>
                 <polygon points="86,120 114,120 100,152" fill="#fff"/>
                 <polygon points="90,122 100,127 90,132" fill="#ef4444"/><polygon points="110,122 100,127 110,132" fill="#ef4444"/>
                 <circle cx="100" cy="127" r="3" fill="#b91c1c"/>`;
  } else if (outfit === 'spacesuit') {
    outfitSvg = `<path d="M50,116 Q100,126 150,116 Q154,154 128,162 L72,162 Q46,154 50,116 Z" fill="#e2e8f0" stroke="#64748b" stroke-width="2.5"/>
                 <rect x="82" y="130" width="36" height="20" rx="5" fill="#1e293b"/>
                 <circle cx="91" cy="140" r="3.5" fill="#38bdf8"/><circle cx="100" cy="140" r="3.5" fill="#22c55e"/><circle cx="109" cy="140" r="3.5" fill="#f59e0b"/>
                 <circle cx="100" cy="96" r="56" fill="rgba(186,230,253,0.16)" stroke="#bae6fd" stroke-width="2.5"/>`;
  } else if (outfit === 'armor') {
    outfitSvg = `<path d="M50,116 Q100,128 150,116 Q154,154 128,162 L72,162 Q46,154 50,116 Z" fill="#f59e0b" stroke="#92400e" stroke-width="2.5"/>
                 <ellipse cx="56" cy="120" rx="14" ry="9" fill="#fbbf24" stroke="#92400e" stroke-width="2"/>
                 <ellipse cx="144" cy="120" rx="14" ry="9" fill="#fbbf24" stroke="#92400e" stroke-width="2"/>
                 <polygon points="100,128 112,138 100,154 88,138" fill="#fef08a" stroke="#b45309" stroke-width="2"/>`;
  }

  // Глаза и рот по настроению
  const eyeCol = (species === 'robot' || species === 'astrocat') ? '#38bdf8' : '#1e293b';
  let eyes = '';
  let mouth = '';
  if (mood === 'sleeping') {
    eyes = `<path d="M72,92 Q80,98 88,92" fill="none" stroke="${eyeCol}" stroke-width="4" stroke-linecap="round"/>
            <path d="M112,92 Q120,98 128,92" fill="none" stroke="${eyeCol}" stroke-width="4" stroke-linecap="round"/>`;
    mouth = `<circle cx="100" cy="108" r="4" fill="${eyeCol}" opacity="0.7"/>`;
  } else if (mood === 'ecstatic') {
    eyes = `<path d="M71,94 Q80,82 89,94" fill="none" stroke="${eyeCol}" stroke-width="4" stroke-linecap="round"/>
            <path d="M111,94 Q120,82 129,94" fill="none" stroke="${eyeCol}" stroke-width="4" stroke-linecap="round"/>`;
    mouth = `<path d="M88,106 Q100,120 112,106" fill="none" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>`;
  } else if (mood === 'sick') {
    eyes = `<path d="M73,86 L87,98 M87,86 L73,98" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>
            <path d="M113,86 L127,98 M127,86 L113,98" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>`;
    mouth = `<path d="M88,113 Q100,104 112,113" fill="none" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>`;
  } else if (mood === 'sad' || mood === 'hungry' || mood === 'dirty') {
    eyes = `<circle cx="80" cy="92" r="7" fill="${eyeCol}"/><circle cx="78" cy="89" r="2.3" fill="#fff"/>
            <circle cx="120" cy="92" r="7" fill="${eyeCol}"/><circle cx="118" cy="89" r="2.3" fill="#fff"/>`;
    mouth = `<path d="M90,113 Q100,105 110,113" fill="none" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>`;
  } else {
    eyes = `<g class="pet-eyes">
              <circle cx="80" cy="91" r="7.5" fill="${eyeCol}"/><circle cx="77.5" cy="88" r="2.5" fill="#fff"/>
              <circle cx="120" cy="91" r="7.5" fill="${eyeCol}"/><circle cx="117.5" cy="88" r="2.5" fill="#fff"/>
            </g>`;
    mouth = `<path d="M90,107 Q100,116 110,107" fill="none" stroke="${eyeCol}" stroke-width="3.5" stroke-linecap="round"/>`;
  }

  const cheeks = species !== 'robot'
    ? `<ellipse cx="64" cy="102" rx="8" ry="4.5" fill="${c.cheek}" opacity="0.55"/>
       <ellipse cx="136" cy="102" rx="8" ry="4.5" fill="${c.cheek}" opacity="0.55"/>`
    : '';

  // Лапки
  const paws = `<ellipse cx="76" cy="162" rx="14" ry="8" fill="${c.dark}"/>
                <ellipse cx="124" cy="162" rx="14" ry="8" fill="${c.dark}"/>`;

  // Аксессуары
  let accSvg = '';
  if (acc === 'crown') {
    accSvg = `<polygon points="74,50 80,26 92,40 100,20 108,40 120,26 126,50" fill="#fbbf24" stroke="#b45309" stroke-width="2.5" stroke-linejoin="round"/>
              <circle cx="100" cy="40" r="3.5" fill="#ef4444"/>`;
  } else if (acc === 'hat') {
    accSvg = `<rect x="64" y="42" width="72" height="8" rx="4" fill="#1e293b"/>
              <rect x="76" y="14" width="48" height="30" rx="5" fill="#1e293b"/>
              <rect x="76" y="34" width="48" height="6" fill="#ef4444"/>`;
  } else if (acc === 'glasses') {
    accSvg = `<rect x="64" y="81" width="30" height="20" rx="6" fill="#0f172a" stroke="#e2e8f0" stroke-width="2.5"/>
              <rect x="106" y="81" width="30" height="20" rx="6" fill="#0f172a" stroke="#e2e8f0" stroke-width="2.5"/>
              <line x1="94" y1="89" x2="106" y2="89" stroke="#e2e8f0" stroke-width="3"/>`;
  } else if (acc === 'bow') {
    accSvg = `<polygon points="100,48 78,36 82,56" fill="#ef4444"/>
              <polygon points="100,48 122,36 118,56" fill="#ef4444"/>
              <circle cx="100" cy="47" r="6" fill="#b91c1c"/>`;
  } else if (acc === 'scarf') {
    accSvg = `<rect x="56" y="124" width="88" height="16" rx="8" fill="#ef4444"/>
              <rect x="114" y="132" width="16" height="26" rx="6" fill="#dc2626"/>
              <line x1="64" y1="132" x2="136" y2="132" stroke="#fef08a" stroke-width="3" stroke-dasharray="8 8"/>`;
  } else if (acc === 'headphones') {
    accSvg = `<path d="M46,92 A54,54 0 0,1 154,92" fill="none" stroke="#334155" stroke-width="7" stroke-linecap="round"/>
              <rect x="38" y="78" width="14" height="30" rx="7" fill="#6366f1"/>
              <rect x="148" y="78" width="14" height="30" rx="7" fill="#6366f1"/>`;
  }

  const aura = stage === 'legend'
    ? `<circle cx="100" cy="105" r="76" fill="none" stroke="#fbbf24" stroke-width="3" stroke-dasharray="10 8" opacity="0.65" class="pet-aura"/>`
    : '';

  const wrap = h('div.pet-svg-wrap');
  wrap.innerHTML = `<svg viewBox="0 0 200 180" class="pet-svg" aria-hidden="true">
    ${aura}
    <ellipse cx="100" cy="166" rx="50" ry="9" fill="rgba(0,0,0,0.22)"/>
    ${back}${bodyShape}${outfitSvg}${paws}${cheeks}${eyes}${mouth}${accSvg}
  </svg>`;
  return wrap;
}

function statBar(label, val, ic, color) {
  const v = Math.max(0, Math.min(100, Math.round(val || 0)));
  const low = v < 25;
  return h('div.pet-stat' + (low ? '.low' : ''),
    h('div.pet-stat-top', h('span', ic, ' ', label), h('b', v + '%')),
    h('div.pet-bar', h('i', { style: { width: v + '%', background: low ? '#ef4444' : color } })));
}

// ─────────────────────────────── Встроенная аркадная мини-игра «Поймай вкусняшку!»
function startCatchMiniGame(stageEl, onFinish) {
  let score = 0;
  let timeLeft = 15;
  const gameLayer = h('div.pet-game-layer');
  const hud = h('div.pet-game-hud',
    h('span.badge', '⏱ 15с'),
    h('span.badge.ok', '⭐ Очки: 0'));
  const timeBadge = hud.children[0];
  const scoreBadge = hud.children[1];
  gameLayer.append(hud);
  stageEl.append(gameLayer);

  const GOOD = [
    { em: '🍓', pts: 1 }, { em: '🍎', pts: 1 }, { em: '🐟', pts: 2 },
    { em: '🍰', pts: 2 }, { em: '⭐', pts: 3 },
  ];

  const spawn = () => {
    const isBomb = Math.random() < 0.22;
    const item = isBomb ? { em: '💣', pts: -3 } : GOOD[Math.floor(Math.random() * GOOD.length)];
    const x = 10 + Math.random() * 80;
    const dur = 1800 + Math.random() * 1100;
    const el = h('button.pet-drop' + (isBomb ? '.bomb' : ''), {
      type: 'button',
      style: { left: x + '%', animationDuration: dur + 'ms' },
      onpointerdown: e => {
        e.stopPropagation();
        score = Math.max(0, score + item.pts);
        scoreBadge.textContent = '⭐ Очки: ' + score;
        const pop = h('span.pet-pop', { style: { left: x + '%', top: el.offsetTop + 'px', color: isBomb ? '#ef4444' : '#22c55e' } }, item.pts > 0 ? `+${item.pts}` : `${item.pts}`);
        gameLayer.append(pop);
        setTimeout(() => pop.remove(), 600);
        el.remove();
      },
    }, item.em);
    gameLayer.append(el);
    setTimeout(() => el.remove(), dur + 50);
  };

  const spawnIv = setInterval(spawn, 480);
  spawn();
  const timerIv = setInterval(() => {
    timeLeft--;
    timeBadge.textContent = `⏱ ${timeLeft}с`;
    if (timeLeft <= 0) {
      clearInterval(spawnIv);
      clearInterval(timerIv);
      gameLayer.remove();
      onFinish(score);
    }
  }, 1000);

  return () => { clearInterval(spawnIv); clearInterval(timerIv); gameLayer.remove(); };
}

// ─────────────────────────────── Главная страница /pet
router.add('/pet', async ctx => {
  ctx.title('Тамагочи');
  let data = await api.get('/api/pet');
  let activeTab = 'care'; // care | bag | shop | diary | top
  let topData = null;
  let stopMiniGame = null;
  ctx.onLeave(() => { if (stopMiniGame) stopMiniGame(); });

  const host = h('div.stack');

  const renderCreate = () => {
    let chosen = (data.species && data.species[0]?.id) || 'cat';
    const nameIn = h('input.input', { placeholder: 'Придумайте имя питомцу (например, Мурзик)', maxlength: 24 });
    const cards = (data.species || []).map(sp => {
      const locked = !!(sp.vip && !data.is_vip);
      const card = h('button.pet-pick-card' + (sp.id === chosen ? '.active' : '') + (sp.vip ? '.vip' : '') + (locked ? '.locked' : ''), {
        type: 'button',
        onclick: () => {
          if (locked) {
            ui.toast('Этот эксклюзивный персонаж доступен с VIP-подпиской 👑', 'info');
            return;
          }
          chosen = sp.id;
          cards.forEach((c, i) => c.classList.toggle('active', data.species[i].id === chosen));
          if (!nameIn.value.trim()) nameIn.placeholder = `Имя (по умолчанию: ${sp.name})`;
        },
      },
        sp.vip ? h('span.pet-vip-tag', '👑 VIP') : null,
        renderPetSVG(sp.id, 'happy', '', 'baby', ''),
        h('b', sp.emoji + ' ' + sp.name),
        h('span.small.muted', sp.trait));
      return card;
    });

    const createBtn = ui.btn('Завести питомца', {
      ic: 'heart', kind: 'primary',
      onclick: async () => {
        const r = await api.post('/api/pet/create', { species: chosen, name: nameIn.value.trim() });
        data.pet = r.pet;
        data.balls = r.balls;
        ui.ok('Поздравляем! У вас появился новый друг 🎉');
        renderMain();
      },
    });

    host.replaceChildren(
      ui.pageHead('Тамагочи', h('div.row', h('span.badge', '💰 ' + fmt.num(data.balls) + ' б.'), h('span.badge', '🪙 ' + fmt.num(data.money || 0) + ' м.'))),
      ui.card(h('div.pad.stack',
        h('div', h('h2', { style: { margin: '0 0 4px' } }, 'Выберите своего питомца'),
          h('div.small.muted', 'Кормите, играйте, одевайте, ходите в гости к друзьям и растите до Легендарного уровня!', !data.is_vip ? [' · ', link('/vip', 'Открыть VIP-питомцев 👑')] : null)),
        h('div.pet-pick-grid', ...cards),
        h('div.field', h('label', 'Имя питомца'), nameIn),
        h('div.row', h('span.grow'), createBtn))));
  };

  const renderMain = () => {
    if (!data.pet) return renderCreate();
    const p = data.pet;
    const inv = p.inventory || {};
    const owned = p.owned || ['cozy'];
    const shop = data.shop || [];

    const bubbleEl = h('div.pet-speech', MOOD_TEXT[p.mood] || MOOD_TEXT.happy);
    const fxLayer = h('div.pet-fx-layer');
    const stageEl = h('div.pet-stage.room-' + (p.room || 'cozy') + (p.is_sleeping ? '.sleeping' : ''));
    const charWrap = h('div.pet-char' + (p.is_sleeping ? '.sleeping' : '.idle'), renderPetSVG(p.species, p.mood, p.accessory, p.stage, p.outfit));

    const spawnFX = (emoji, count = 5) => {
      for (let i = 0; i < count; i++) {
        const f = h('span.pet-fx', {
          style: { left: (25 + Math.random() * 50) + '%', top: (35 + Math.random() * 25) + '%', animationDelay: (i * 80) + 'ms' },
        }, emoji);
        fxLayer.append(f);
        setTimeout(() => f.remove(), 1100);
      }
    };

    const doAction = async (action, extra = {}, fx = '✨') => {
      try {
        const r = await api.post('/api/pet/action', { action, ...extra });
        data.pet = r.pet;
        if (r.balls != null) data.balls = r.balls;
        if (r.leveled_up) ui.ok(`🎉 Новый уровень ${r.pet.level}! (${r.pet.stage_title})`);
        else if (r.message) ui.ok(r.message);
        renderMain();
        setTimeout(() => {
          const fl = host.querySelector('.pet-fx-layer');
          if (fl && fx) {
            for (let i = 0; i < 6; i++) {
              const s = h('span.pet-fx', { style: { left: (25 + Math.random() * 50) + '%', top: (35 + Math.random() * 25) + '%', animationDelay: (i * 70) + 'ms' } }, fx);
              fl.append(s);
              setTimeout(() => s.remove(), 1100);
            }
          }
        }, 30);
      } catch {}
    };

    charWrap.onclick = () => {
      if (p.is_sleeping) {
        ui.toast('Питомец спит… Разбудите его, чтобы погладить 💤', 'info');
        return;
      }
      charWrap.classList.remove('bounce');
      void charWrap.offsetWidth;
      charWrap.classList.add('bounce');
      spawnFX('❤️', 5);
      doAction('pet', {}, '❤️');
    };

    const zzz = p.is_sleeping ? h('div.pet-zzz', h('span', 'Z'), h('span', 'z'), h('span', 'z')) : null;
    stageEl.append(
      h('div.pet-stage-top',
        h('span.pet-lvl-badge', `Ур. ${p.level} · ${p.stage_title}`),
        h('span.pet-room-badge', ROOM_NAMES[p.room] || 'Комната')),
      bubbleEl,
      charWrap,
      zzz,
      fxLayer);

    // XP прогресс
    const xpPct = Math.min(100, Math.round((p.xp / Math.max(1, p.xp_next)) * 100));
    const headerCard = h('div.card.pad.stack',
      h('div.row',
        h('div.grow',
          h('div.row',
            h('b', { style: { fontSize: '1.15rem' } }, p.name),
            h('span.badge', (p.species_info?.emoji || '') + ' ' + (p.species_info?.name || p.species)),
            p.is_sick ? h('span.badge', { style: { background: '#ef4444', color: '#fff' } }, '🤒 Болеет') : null),
          h('div.small.muted', `Возраст: ${p.age_days} дн. · XP: ${p.xp}/${p.xp_next} · ${p.species_info?.trait || ''}`)),
        h('button.btn.sm', {
          type: 'button', title: 'Переименовать',
          onclick: async () => {
            const n = await ui.prompt('Новое имя питомца (2–24 символа):', p.name, { title: 'Переименовать' });
            if (!n || !n.trim()) return;
            const r = await api.post('/api/pet/rename', { name: n.trim() });
            data.pet = r.pet;
            renderMain();
          },
        }, icon('edit', 14))),
      h('div.pet-xp-bar', h('i', { style: { width: xpPct + '%' } })),
      stageEl,
      h('div.pet-stats-grid',
        statBar('Сытость', p.hunger, '🍖', '#f59e0b'),
        statBar('Настроение', p.happiness, '😊', '#ec4899'),
        statBar('Энергия', p.energy, '⚡', '#6366f1'),
        statBar('Чистота', p.hygiene, '🧼', '#06b6d4'),
        statBar('Здоровье', p.health, '❤️', '#22c55e')));

    // Быстрые кнопки ухода
    const actionsRow = h('div.pet-actions-grid',
      h('button.pet-act-btn', { type: 'button', onclick: () => doAction('feed', { item: 'porridge' }, '🥣') },
        h('span.ic', '🥣'), h('b', 'Покормить'), h('small', 'Каша (беспл.)')),
      h('button.pet-act-btn', { type: 'button', onclick: () => doAction('wash', {}, '🫧') },
        h('span.ic', '🫧'), h('b', 'Помыть'), h('small', '+38 чистоты')),
      h('button.pet-act-btn', {
        type: 'button',
        onclick: () => doAction(p.is_sleeping ? 'wake' : 'sleep', {}, p.is_sleeping ? '☀️' : '💤'),
      }, h('span.ic', p.is_sleeping ? '☀️' : '💤'), h('b', p.is_sleeping ? 'Разбудить' : 'Спать'), h('small', p.is_sleeping ? 'Вставать!' : '+энергия')),
      h('button.pet-act-btn', {
        type: 'button',
        onclick: () => {
          if (p.is_sleeping) return ui.toast('Сначала разбудите питомца', 'warn');
          if (p.play_cd > 0) return ui.toast(`Подождите ${p.play_cd} сек.`, 'warn');
          if (p.energy < 10) return ui.toast('Мало энергии — уложите питомца спать', 'warn');
          if (stopMiniGame) stopMiniGame();
          stopMiniGame = startCatchMiniGame(stageEl, async score => {
            stopMiniGame = null;
            await doAction('play_reward', { score }, '🎮');
          });
        },
      }, h('span.ic', '🎮'), h('b', 'Играть'), h('small', p.play_cd > 0 ? `${p.play_cd}с` : 'Лови вкусняшки')),
      h('button.pet-act-btn', {
        type: 'button',
        onclick: () => doAction('walk', {}, '🌳'),
      }, h('span.ic', '🌳'), h('b', 'Прогулка'), h('small', p.walk_cd > 0 ? `${Math.ceil(p.walk_cd / 60)}м` : 'Приключение')),
      h('button.pet-act-btn' + (p.is_sick || p.health < 50 ? '.alert' : ''), {
        type: 'button',
        onclick: () => doAction('heal', {}, '💊'),
      }, h('span.ic', '💊'), h('b', 'Полечить'), h('small', inv.medkit > 0 ? `Аптечка (${inv.medkit})` : '10 баллов')));

    // Вкладки: Рюкзак/Гардероб, Магазин, Дневник, Топ
    const tabs = ui.tabs([
      { key: 'care', label: 'Уход', icon: 'heart' },
      { key: 'bag', label: 'Рюкзак и шкаф', icon: 'shopping-bag' },
      { key: 'shop', label: 'Магазин', icon: 'star' },
      { key: 'diary', label: 'Дневник', icon: 'book' },
      { key: 'top', label: 'Топ', icon: 'award' },
    ], activeTab, async k => {
      activeTab = k;
      if (k === 'top' && !topData) {
        topData = await api.get('/api/pet/top').catch(() => ({ items: [] }));
      }
      renderMain();
    });

    let tabBody;
    if (activeTab === 'care') {
      tabBody = h('div.stack', actionsRow,
        h('div.small.muted.center', 'Совет: нажимайте прямо на питомца на экране, чтобы погладить его! ❤️'));
    } else if (activeTab === 'bag') {
      const foodItems = shop.filter(x => x.kind === 'food' && (inv[x.id] || 0) > 0);
      const outfitItems = shop.filter(x => x.kind === 'outfit' && owned.includes(x.id));
      const accItems = shop.filter(x => x.kind === 'acc' && owned.includes(x.id));
      const roomItems = [{ id: 'cozy', emoji: '🏠', name: 'Уютная комната' }, ...shop.filter(x => x.kind === 'room' && owned.includes(x.id))];

      tabBody = h('div.card.pad.stack',
        h('b', 'Вкусняшки в рюкзаке'),
        foodItems.length ? h('div.pet-inv-grid', ...foodItems.map(it => h('button.pet-inv-item', {
          type: 'button',
          onclick: () => doAction('feed', { item: it.id }, it.emoji),
        }, h('span.em', it.emoji), h('b', it.name), h('span.badge', '×' + inv[it.id]))))
          : h('div.small.muted', 'Рюкзак пуст — купите угощения во вкладке «Магазин».'),
        h('b', { style: { marginTop: '6px' } }, 'Одежда'),
        h('div.row',
          h('button.btn.sm' + (!p.outfit ? '.primary' : ''), {
            type: 'button',
            onclick: async () => { const r = await api.post('/api/pet/equip', { outfit: '' }); data.pet = r.pet; renderMain(); },
          }, 'Без одежды'),
          ...outfitItems.map(it => h('button.btn.sm' + (p.outfit === it.id ? '.primary' : ''), {
            type: 'button',
            onclick: async () => { const r = await api.post('/api/pet/equip', { outfit: it.id }); data.pet = r.pet; renderMain(); },
          }, it.emoji + ' ' + it.name))),
        h('b', { style: { marginTop: '6px' } }, 'Аксессуары'),
        h('div.row',
          h('button.btn.sm' + (!p.accessory ? '.primary' : ''), {
            type: 'button',
            onclick: async () => { const r = await api.post('/api/pet/equip', { acc: '' }); data.pet = r.pet; renderMain(); },
          }, 'Без аксессуара'),
          ...accItems.map(it => h('button.btn.sm' + (p.accessory === it.id ? '.primary' : ''), {
            type: 'button',
            onclick: async () => { const r = await api.post('/api/pet/equip', { acc: it.id }); data.pet = r.pet; renderMain(); },
          }, it.emoji + ' ' + it.name))),
        h('b', { style: { marginTop: '6px' } }, 'Оформление комнаты'),
        h('div.row', ...roomItems.map(rm => h('button.btn.sm' + (p.room === rm.id ? '.primary' : ''), {
          type: 'button',
          onclick: async () => { const r = await api.post('/api/pet/equip', { room: rm.id }); data.pet = r.pet; renderMain(); },
        }, rm.emoji + ' ' + rm.name))));
    } else if (activeTab === 'shop') {
      const section = (title, kind) => h('div.stack-s',
        h('b', title),
        h('div.pet-shop-grid', ...shop.filter(x => x.kind === kind).map(it => {
          const isOwned = (kind === 'acc' || kind === 'outfit' || kind === 'room') && owned.includes(it.id);
          const curTxt = it.currency === 'money' ? `${it.price} 🪙` : `${it.price} б.`;
          return h('div.pet-shop-card',
            h('div.row', h('span.em', it.emoji), h('div.grow', h('b', it.name), h('div.small.muted', it.desc))),
            isOwned ? h('span.badge.ok', 'Куплено')
              : h('button.btn.sm.primary', {
                type: 'button',
                onclick: async () => {
                  const r = await api.post('/api/pet/shop/buy', { item_id: it.id });
                  data.pet = r.pet; data.balls = r.balls; if (r.money != null) data.money = r.money;
                  ui.ok(r.message);
                  renderMain();
                },
              }, `Купить · ${curTxt}`));
        })));
      tabBody = h('div.card.pad.stack',
        section('🍽️ Еда и витаминки', 'food'),
        section('👕 Одежда (за баллы и монеты)', 'outfit'),
        section('👑 Аксессуары', 'acc'),
        section('🎨 Фоны комнаты', 'room'));
    } else if (activeTab === 'diary') {
      const logs = p.logs || [];
      tabBody = h('div.card.pad.stack',
        logs.length ? h('div.list', ...logs.map(l => h('div.list-item',
          h('span', { style: { fontSize: '1.25rem' } }, l.icon || '✨'),
          h('div.main', h('div', l.text), h('div.meta', ui.time(l.time))))))
          : ui.empty('Пока нет событий', 'book'),
        h('div.row', h('span.grow'), ui.btn('Сменить питомца', {
          ic: 'trash', small: true, kind: 'danger',
          onclick: async () => {
            if (!await ui.confirm(`Отпустить ${p.name} и завести нового питомца? Весь прогресс будет сброшен.`, { danger: true })) return;
            await api.post('/api/pet/release', {});
            data.pet = null;
            ui.ok('Теперь можно выбрать нового питомца');
            renderMain();
          },
        })));
    } else if (activeTab === 'top') {
      const items = (topData && topData.items) || [];
      tabBody = ui.card(items.length ? h('div.list', ...items.map((it, idx) => h('div.list-item',
        h('b', { style: { minWidth: '24px' } }, (idx + 1) + '.'),
        h('span', { style: { fontSize: '1.5rem' } }, it.species_info?.emoji || '🐾'),
        h('div.main',
          h('div.title', it.name, ' ', h('span.badge', `Ур. ${it.level}`)),
          h('div.meta', 'Хозяин: ', ui.userLink(it.user), ' · ', it.stage_title)),
        it.user && state.user && it.user.id !== state.user.id
          ? link('/pet/' + it.user.id, h('span.btn.sm', 'В гости'))
          : h('span.badge.ok', 'Ваш')))) : ui.empty('Питомцев пока нет', 'award'));
    }

    host.replaceChildren(
      ui.pageHead('Тамагочи', h('div.row', h('span.badge', '💰 ' + fmt.num(data.balls) + ' б.'), h('span.badge', '🪙 ' + fmt.num(data.money || 0) + ' м.'))),
      headerCard,
      tabs,
      tabBody);
  };

  renderMain();
  return host;
}, { auth: true });

// ─────────────────────────────── Страница визита к питомцу друга /pet/:uid
router.add('/pet/:uid', async ctx => {
  const uid = +ctx.params.uid;
  if (state.user && state.user.id === uid) return router.go('/pet', true);
  ctx.title('В гостях у питомца');
  let d = await api.get('/api/pet/user/' + uid);
  const host = h('div.stack');

  const draw = () => {
    const p = d.pet;
    const stage = h('div.pet-stage.room-' + (p.room || 'cozy') + (p.is_sleeping ? '.sleeping' : ''),
      h('div.pet-stage-top',
        h('span.pet-lvl-badge', `Ур. ${p.level} · ${p.stage_title}`),
        h('span.pet-room-badge', ROOM_NAMES[p.room] || 'Комната')),
      h('div.pet-speech', MOOD_TEXT[p.mood] || MOOD_TEXT.happy),
      h('div.pet-char.idle', renderPetSVG(p.species, p.mood, p.accessory, p.stage, p.outfit)));

    const visitBtn = d.can_visit ? ui.btn(
      d.visit_cd > 0 ? `Снова через ${Math.ceil(d.visit_cd / 60)} мин.` : 'Погладить и угостить (+5 б.)',
      {
        ic: 'heart', kind: 'primary', disabled: d.visit_cd > 0,
        onclick: async () => {
          const r = await api.post(`/api/pet/user/${uid}/visit`, {});
          d.pet = r.pet;
          d.visit_cd = 3600;
          ui.ok(r.message);
          draw();
        },
      }) : null;

    host.replaceChildren(
      ui.breadcrumbs([{ href: '/pet', title: 'Тамагочи' }, { title: p.name }]),
      ui.pageHead(`${p.species_info?.emoji || '🐾'} ${p.name}`, visitBtn),
      ui.card(h('div.pad.stack',
        h('div.row.small.muted', 'Хозяин: ', ui.userLink(p.user), h('span.grow'), `Возраст: ${p.age_days} дн.`),
        stage,
        h('div.pet-stats-grid',
          statBar('Сытость', p.hunger, '🍖', '#f59e0b'),
          statBar('Настроение', p.happiness, '😊', '#ec4899'),
          statBar('Энергия', p.energy, '⚡', '#6366f1'),
          statBar('Чистота', p.hygiene, '🧼', '#06b6d4'),
          statBar('Здоровье', p.health, '❤️', '#22c55e')))));
  };
  draw();
  return host;
});
