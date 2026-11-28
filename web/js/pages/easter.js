// Скрытые пасхалки DCMS Social (7 уровней скрытности: от лёгких до легендарной).
import { h, api, ui, router, state, icon } from '../core.js';

if (!document.querySelector('link[href="/css/easter.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/easter.css' }));
}

const TIER_LABEL = {
  easy: '🟢 Лёгкая',
  medium: '🟡 Средняя',
  hard: '🔴 Сложная',
  legendary: '🟣 Легендарная',
};

// Простой синтезатор приятных звуков без внешних аудиофайлов
function playTone(notes) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    let t = ac.currentTime;
    for (const [freq, dur, type = 'sine', gain = 0.08] of notes) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(ac.destination);
      osc.start(t);
      osc.stop(t + dur);
      t += dur * 0.85;
    }
    setTimeout(() => ac.close().catch(() => {}), 2000);
  } catch {}
}

function spawnConfetti(count = 45) {
  const colors = ['#6366f1', '#ec4899', '#22c55e', '#f59e0b', '#06b6d4', '#a855f7'];
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    el.className = 'ee-confetti';
    el.style.left = (Math.random() * 100) + 'vw';
    el.style.background = colors[i % colors.length];
    el.style.setProperty('--dur', (1.6 + Math.random() * 1.4).toFixed(2) + 's');
    el.style.setProperty('--dx', ((Math.random() - 0.5) * 220).toFixed(0) + 'px');
    el.style.setProperty('--rot', (360 + Math.random() * 720).toFixed(0) + 'deg');
    document.body.append(el);
    setTimeout(() => el.remove(), 3200);
  }
}

async function claimSecret(code) {
  try {
    const r = await api.post('/api/easter/claim', { code }, { silent: true });
    if (!r || !r.ok) return r;
    const tier = TIER_LABEL[r.tier] || '';
    if (r.guest) {
      ui.toast(`🎉 Пасхалка «${r.title}» (${tier})! Войдите в аккаунт, чтобы получать за них баллы.`, 'success');
    } else if (r.newly_found) {
      playTone([[523, 0.11, 'triangle'], [659, 0.11, 'triangle'], [784, 0.14, 'triangle'], [1046, 0.24, 'triangle']]);
      spawnConfetti(48);
      ui.toast(`🎉 Найдена пасхалка «${r.title}» (${tier})! +${r.reward} б. (${r.count}/${r.total})`, 'success');
    } else {
      ui.toast(`✨ Пасхалка «${r.title}» уже найдена (${r.count}/${r.total})`);
    }
    return r;
  } catch {
    return null;
  }
}

// ─────────────────────────── Эффект «Матрица»
let matrixStop = null;
function startMatrix(seconds = 12) {
  if (matrixStop) matrixStop();
  const canvas = document.createElement('canvas');
  canvas.className = 'ee-matrix-canvas';
  const wrap = h('div.ee-matrix-wrap', canvas);
  const exitBtn = h('button.ee-matrix-exit', { type: 'button', onclick: () => matrixStop && matrixStop() }, 'Выйти из Матрицы');
  document.body.append(wrap, exitBtn);

  const ctx = canvas.getContext('2d');
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  resize();
  addEventListener('resize', resize);

  const chars = 'アイウエオカキクケコ0123456789DCMS$#@%';
  const fontSize = 15;
  const drops = Array(Math.ceil(innerWidth / fontSize)).fill(1);
  let raf = 0;
  let last = 0;
  const draw = ts => {
    raf = requestAnimationFrame(draw);
    if (ts - last < 45) return;
    last = ts;
    ctx.fillStyle = 'rgba(0, 12, 6, 0.14)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#22c55e';
    ctx.font = fontSize + 'px monospace';
    for (let i = 0; i < drops.length; i++) {
      const ch = chars[Math.floor(Math.random() * chars.length)];
      ctx.fillText(ch, i * fontSize, drops[i] * fontSize);
      if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) drops[i] = 0;
      drops[i]++;
    }
  };
  raf = requestAnimationFrame(draw);

  const timer = setTimeout(() => matrixStop && matrixStop(), seconds * 1000);
  matrixStop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    wrap.remove();
    exitBtn.remove();
    matrixStop = null;
  };
}

// ─────────────────────────── Эффект «Barrel Roll»
function doBarrelRoll() {
  document.body.classList.remove('ee-barrel');
  void document.body.offsetWidth;
  document.body.classList.add('ee-barrel');
  setTimeout(() => document.body.classList.remove('ee-barrel'), 1250);
}

// ─────────────────────────── 7. Легендарная: Ретро-терминал DCMS OS (iddqd / Ctrl+Shift+~)
let termOpen = false;
function openSecretTerminal() {
  if (termOpen) return;
  termOpen = true;
  claimSecret('terminal_secret');

  const out = h('div.ee-term-out');
  const print = (txt, cls = '') => {
    out.append(h('div.ee-term-line' + (cls ? '.' + cls : ''), txt));
    out.scrollTop = out.scrollHeight;
  };

  print('DCMS OS v1.0 [Secret Kernel Build] — GOD MODE ENABLED', 'ok');
  print('Добро пожаловать в скрытый терминал. Введите "help" для списка команд.', 'dim');

  const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'введите команду…' });
  const close = () => {
    termOpen = false;
    back.remove();
  };

  async function runCmd(raw) {
    const cmd = raw.trim().toLowerCase();
    if (!cmd) return;
    print(`root@dcms:~$ ${raw}`, 'warn');

    if (cmd === 'help') {
      print('Команды: help, whoami, neofetch, secrets, matrix, barrel, coffee, clear, exit');
    } else if (cmd === 'clear') {
      out.replaceChildren();
    } else if (cmd === 'exit' || cmd === 'quit') {
      close();
    } else if (cmd === 'whoami') {
      print(state.user ? `${state.user.nick} (id=${state.user.id}, level=${state.user.level})` : 'guest (anonymous)');
    } else if (cmd === 'neofetch') {
      print([
        '   ____  ____ __  __ ____  ',
        '  |  _ \\/ ___|  \\/  / ___|   OS: DCMS Social Engine',
        '  | | | | |  | |\\/| \\___ \\   Core: Go + Vanilla ES Modules',
        '  | |_| | |__| |  | |___) |  Mode: IDDQD Secret Shell',
        '  |____/\\____|_|  |_|____/   Uptime: ∞',
      ].join('\n'), 'ok');
    } else if (cmd === 'matrix') {
      print('Запускаю цифровой дождь…', 'ok');
      close();
      startMatrix(14);
    } else if (cmd === 'barrel') {
      print('Выполняю бочку 360°!', 'ok');
      close();
      doBarrelRoll();
    } else if (cmd === 'coffee') {
      print('HTTP 418 I\'m a teapot ☕ — открываю /418…', 'warn');
      close();
      router.go('/418');
    } else if (cmd === 'secrets') {
      try {
        const s = await api.get('/api/easter/status', null, { silent: true });
        print(`Найдено пасхалок: ${s.count || 0} из ${s.total || 7}`, 'ok');
        (s.found || []).forEach((f, i) => print(`  ${i + 1}. [${TIER_LABEL[f.tier] || f.tier}] ${f.title} (+${f.reward} б.)`));
        if ((s.count || 0) < (s.total || 7)) {
          print('Подсказки: клики по логотипу, поиск "42", код Конами, переключение темы, F12 Console, /418.', 'dim');
        }
      } catch {
        print('Не удалось загрузить прогресс пасхалок.', 'dim');
      }
    } else {
      print(`Неизвестная команда: ${cmd}. Введите "help".`, 'dim');
    }
  }

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const v = input.value;
      input.value = '';
      runCmd(v);
    } else if (e.key === 'Escape') {
      close();
    }
  });

  const back = h('div.ee-term-back', { onclick: e => { if (e.target === back) close(); } },
    h('div.ee-term',
      h('div.ee-term-head',
        h('span', '>_ DCMS OS — Secret Terminal'),
        h('button.btn.sm.ghost', { type: 'button', style: 'color:#6ee7b7', onclick: close }, '✕'),
      ),
      out,
      h('div.ee-term-in', h('span', 'root@dcms:~$'), input),
    ),
  );
  document.body.append(back);
  setTimeout(() => input.focus(), 30);
}

// ─────────────────────────── 1. Лёгкая: 7 кликов по логотипу (.logo)
let logoClicks = 0;
let logoTimer = null;
document.addEventListener('click', e => {
  const logo = e.target && e.target.closest && e.target.closest('.logo');
  if (!logo) return;
  logoClicks++;
  clearTimeout(logoTimer);
  logoTimer = setTimeout(() => { logoClicks = 0; }, 2200);
  if (logoClicks >= 7) {
    logoClicks = 0;
    e.preventDefault();
    doBarrelRoll();
    claimSecret('logo_tap');
  }
}, true);

// ─────────────────────────── 2. Лёгкая: Секретный поиск "42" / "do a barrel roll"
document.addEventListener('submit', e => {
  const form = e.target;
  if (!form || form.tagName !== 'FORM') return;
  const inp = form.querySelector('input[type="search"], input[name="q"]');
  if (!inp) return;
  const v = (inp.value || '').trim().toLowerCase();
  if (v === '42' || v === 'do a barrel roll' || v === 'котик') {
    if (v === 'do a barrel roll') doBarrelRoll();
    playTone([[440, 0.12], [554, 0.12], [659, 0.2]]);
    claimSecret('secret_search');
  }
}, true);

// ─────────────────────────── 3. Средняя: Код Конами + 7. IDDQD / Ctrl+Shift+~
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiPos = 0;
let typedBuf = '';
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.shiftKey && (e.code === 'Backquote' || e.key === '~' || e.key === 'Ё' || e.key === 'ё')) {
    e.preventDefault();
    openSecretTerminal();
    return;
  }
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement && document.activeElement.isContentEditable)) return;

  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === KONAMI[konamiPos]) {
    konamiPos++;
    if (konamiPos === KONAMI.length) {
      konamiPos = 0;
      startMatrix(14);
      claimSecret('konami');
    }
  } else {
    konamiPos = k === KONAMI[0] ? 1 : 0;
  }

  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    typedBuf = (typedBuf + e.key.toLowerCase()).slice(-12);
    if (typedBuf.endsWith('iddqd')) {
      typedBuf = '';
      openSecretTerminal();
    }
  }
});

// ─────────────────────────── 4. Средняя: 5 быстрых переключений темы (Диско-режим)
let themeFlips = 0;
let themeTimer = null;
const themeObs = new MutationObserver(() => {
  themeFlips++;
  clearTimeout(themeTimer);
  themeTimer = setTimeout(() => { themeFlips = 0; }, 3500);
  if (themeFlips >= 5) {
    themeFlips = 0;
    document.body.classList.add('ee-disco');
    setTimeout(() => document.body.classList.remove('ee-disco'), 7000);
    claimSecret('theme_disco');
  }
});
themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ─────────────────────────── 5. Сложная: Призрак в консоли DevTools (F12)
window.dcms = Object.freeze({
  unlock(key) {
    if (String(key || '').trim().toLowerCase() === 'redpill') {
      startMatrix(10);
      claimSecret('devtools_console');
      return 'Добро пожаловать в реальный мир, Нео. Награда начислена!';
    }
    return 'Неверный ключ. Подсказка: какую таблетку выбрал Нео?';
  },
  terminal: openSecretTerminal,
});

setTimeout(() => {
  try {
    console.log(
      '%c DCMS Social %c Привет, исследователь! ',
      'background:#6366f1;color:#fff;font-weight:700;padding:4px 8px;border-radius:6px 0 0 6px',
      'background:#0f172a;color:#34d399;font-weight:700;padding:4px 8px;border-radius:0 6px 6px 0',
    );
    console.log('%cТы нашёл тайную комнату разработчика. Введи в консоли: dcms.unlock("redpill")', 'color:#94a3b8;font-family:monospace');
  } catch {}
}, 1500);

// ─────────────────────────── 6. Сложная: Тайная страница /418 (HTTP 418 I'm a teapot)
router.add('/418', async ctx => {
  ctx.title('418 — Я чайник');
  const box = h('div.card.pad.center');
  const statusEl = h('div.muted.small', 'Нажмите кнопку ниже, чтобы проверить RFC 2324.');

  const art = [
    '        ;,\'',
    ' _o_    ;:;\'',
    ',-.---`__ ;',
    '((j`=====-,\'',
    ' `-\\     /',
    '    `-=-`',
  ].join('\n');

  const brewBtn = h('button.btn.primary', {
    type: 'button',
    onclick: async () => {
      box.classList.add('ee-boiling');
      statusEl.textContent = 'Чайник закипает… ☕';
      playTone([[620, 0.25, 'sine', 0.06], [880, 0.35, 'sine', 0.06], [1174, 0.45, 'sine', 0.05]]);
      try {
        const res = await fetch('/api/coffee');
        const j = await res.json().catch(() => ({}));
        statusEl.textContent = `Сервер ответил: HTTP ${res.status} — ${j.message || 'Я чайник!'}`;
      } catch {}
      await claimSecret('teapot_418');
      setTimeout(() => box.classList.remove('ee-boiling'), 3000);
    },
  }, '☕ Заварить чай');

  box.append(
    h('h1', 'Ошибка 418: Я — чайник'),
    h('div.ee-teapot-art', art),
    h('p.muted', 'По протоколу HTCPCP (RFC 2324) этот сервер категорически отказывается варить кофе.'),
    h('div.row.center', { style: 'margin:12px 0' }, brewBtn, h('a.btn', { href: '/' }, 'На главную')),
    statusEl,
  );

  return h('div.stack',
    h('div.page-head', h('h1', 'Тайная комната #418'), h('span.badge.warn', 'RFC 2324')),
    box,
  );
});
