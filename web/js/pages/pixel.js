// Пиксель-Баттл (/pixel) — общий реалтайм-холст 128×128 (r/place) поверх Go + SSE.
import { h, api, ui, router, state, icon, fmt, events } from '../core.js';

if (!document.querySelector('link[href="/css/pixel.css"]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/css/pixel.css' }));
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function b64ToBytes(b64) {
  const bin = atob(b64 || '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

router.add('/pixel', async ctx => {
  ctx.title('Пиксель-Баттл');
  const root = h('div.stack');

  let data;
  try {
    data = await api.get('/api/pixel/state');
  } catch (e) {
    root.replaceChildren(ui.empty(e.message || 'Не удалось загрузить холст'));
    return root;
  }

  const W = data.w || 128;
  const H = data.h || 128;
  const DISPLAY_BASE = 512; // 4px на пиксель при zoom=1
  const CELL = DISPLAY_BASE / W;
  const palette = data.palette || [];
  const rgbPalette = palette.map(hexToRgb);
  let pixels = b64ToBytes(data.data);
  if (pixels.length !== W * H) pixels = new Uint8Array(W * H);

  let selectedColor = 6; // ярко-красный по умолчанию
  let tool = 'draw'; // 'draw' | 'pick' | 'info'
  let cdUntil = data.cooldown_ms > 0 ? Date.now() + data.cooldown_ms : 0;
  let zoom = 1;
  let panX = -DISPLAY_BASE / 2;
  let panY = -DISPLAY_BASE / 2;
  let hoverX = -1, hoverY = -1;

  // Элементы интерфейса
  const cdPill = h('span.px-pill.ready', 'Готов');
  const onlinePill = h('span.px-pill', `🎨 Онлайн: ${Math.max(1, data.online || 1)}`);
  const coordChip = h('div.px-hud-chip', 'Наведите на холст');
  const lastChip = h('div.px-hud-chip', { style: 'display:none' });
  const infoText = h('span', data.is_vip
    ? 'VIP-режим активен: пауза между пикселями всего 2 сек!'
    : 'Пауза между пикселями: 5 сек (с VIP — 2 сек). Тяните холст мышкой или пальцем, крутите колёсико для зума.');

  const canvas = h('canvas.px-canvas', { width: W, height: H });
  const c2d = canvas.getContext('2d');
  const imgData = c2d.createImageData(W, H);
  const cursorBox = h('div.px-cursor', { style: `width:${CELL}px;height:${CELL}px` });
  const stage = h('div.px-stage', canvas, cursorBox);
  const viewport = h('div.px-viewport', stage, h('div.px-hud', coordChip, lastChip));

  function renderFullCanvas() {
    const d = imgData.data;
    for (let i = 0; i < W * H; i++) {
      const rgb = rgbPalette[pixels[i]] || rgbPalette[0] || [255, 255, 255];
      const o = i * 4;
      d[o] = rgb[0];
      d[o + 1] = rgb[1];
      d[o + 2] = rgb[2];
      d[o + 3] = 255;
    }
    c2d.putImageData(imgData, 0, 0);
  }

  function paintOne(x, y, col) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    pixels[y * W + x] = col;
    const rgb = rgbPalette[col] || [255, 255, 255];
    const o = (y * W + x) * 4;
    imgData.data[o] = rgb[0];
    imgData.data[o + 1] = rgb[1];
    imgData.data[o + 2] = rgb[2];
    imgData.data[o + 3] = 255;
    c2d.putImageData(imgData, 0, 0, x, y, 1, 1);
  }

  function applyTransform() {
    stage.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }

  function setZoom(nextZoom, anchorX = 0, anchorY = 0) {
    const clamped = Math.max(0.5, Math.min(12, nextZoom));
    if (clamped === zoom) return;
    const k = clamped / zoom;
    panX = anchorX - (anchorX - panX) * k;
    panY = anchorY - (anchorY - panY) * k;
    zoom = clamped;
    applyTransform();
  }

  function resetView() {
    const rect = viewport.getBoundingClientRect();
    const fit = rect.width ? Math.min((rect.width - 24) / DISPLAY_BASE, (rect.height - 24) / DISPLAY_BASE, 1.2) : 0.85;
    zoom = Math.max(0.55, Math.min(1.5, fit));
    panX = (-DISPLAY_BASE / 2) * zoom;
    panY = (-DISPLAY_BASE / 2) * zoom;
    applyTransform();
  }

  function clientToPixel(clientX, clientY) {
    const vr = viewport.getBoundingClientRect();
    const sx = clientX - vr.left - vr.width / 2;
    const sy = clientY - vr.top - vr.height / 2;
    const cx = (sx - panX) / zoom;
    const cy = (sy - panY) / zoom;
    const px = Math.floor(cx / CELL);
    const py = Math.floor(cy / CELL);
    if (px < 0 || px >= W || py < 0 || py >= H) return null;
    return { x: px, y: py };
  }

  function updateCursor(pt) {
    if (!pt) {
      cursorBox.style.display = 'none';
      hoverX = hoverY = -1;
      return;
    }
    hoverX = pt.x;
    hoverY = pt.y;
    cursorBox.style.display = 'block';
    cursorBox.style.left = (pt.x * CELL) + 'px';
    cursorBox.style.top = (pt.y * CELL) + 'px';
    coordChip.textContent = `X: ${pt.x}, Y: ${pt.y}`;
  }

  // Палитра
  const swatchEls = [];
  const paletteEl = h('div.px-palette');
  palette.forEach((hex, idx) => {
    const btn = h('button.px-swatch', {
      type: 'button',
      style: `background:${hex}`,
      title: hex,
      onclick: () => selectColor(idx),
    });
    swatchEls.push(btn);
    paletteEl.append(btn);
  });

  function selectColor(idx) {
    selectedColor = idx;
    swatchEls.forEach((el, i) => el.classList.toggle('active', i === idx));
    if (tool === 'pick') setTool('draw');
  }
  selectColor(selectedColor);

  // Кнопки инструментов
  const btnDraw = h('button.btn.sm.active', { onclick: () => setTool('draw') }, '✏️ Кисть');
  const btnPick = h('button.btn.sm', { onclick: () => setTool('pick') }, '💧 Пипетка');
  const btnInfo = h('button.btn.sm', { onclick: () => setTool('info') }, 'ℹ️ Автор');

  function setTool(next) {
    tool = next;
    btnDraw.classList.toggle('active', tool === 'draw');
    btnPick.classList.toggle('active', tool === 'pick');
    btnInfo.classList.toggle('active', tool === 'info');
  }

  async function handlePixelClick(pt) {
    if (!pt) return;
    if (tool === 'pick') {
      const col = pixels[pt.y * W + pt.x] || 0;
      selectColor(col);
      ui.toast('Цвет выбран');
      return;
    }
    if (tool === 'info') {
      try {
        const res = await api.get(`/api/pixel/info?x=${pt.x}&y=${pt.y}`);
        if (res.nick) {
          infoText.textContent = `Пиксель (${res.x}, ${res.y}): поставил ${res.nick} (${fmt.time(res.time)})`;
        } else {
          infoText.textContent = `Пиксель (${res.x}, ${res.y}): ещё не закрашен`;
        }
      } catch (e) {
        ui.toast(e.message || 'Ошибка', 'err');
      }
      return;
    }

    if (!state.user) {
      ui.toast('Войдите в аккаунт, чтобы рисовать', 'err');
      return;
    }
    const rem = cdUntil - Date.now();
    if (rem > 50) {
      ui.toast(`Подождите ещё ${(rem / 1000).toFixed(1)} сек`, 'err');
      return;
    }

    // Оптимистичная отрисовка
    const prevColor = pixels[pt.y * W + pt.x];
    paintOne(pt.x, pt.y, selectedColor);
    try {
      const res = await api.post('/api/pixel/put', { x: pt.x, y: pt.y, color: selectedColor });
      if (res.cooldown_ms) cdUntil = Date.now() + res.cooldown_ms;
      if (res.ok === false) {
        paintOne(pt.x, pt.y, prevColor);
        ui.toast(res.error || 'Подождите немного', 'err');
      }
    } catch (e) {
      paintOne(pt.x, pt.y, prevColor);
      ui.toast(e.message || 'Не удалось поставить пиксель', 'err');
    }
  }

  // Управление мышью и тачскрином (drag + pinch-to-zoom + click)
  const pointers = new Map();
  let dragging = false;
  let moved = false;
  let startX = 0, startY = 0;
  let lastPanX = 0, lastPanY = 0;
  let pinchDist = 0;

  viewport.addEventListener('pointerdown', e => {
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      lastPanX = panX;
      lastPanY = panY;
    } else if (pointers.size === 2) {
      dragging = false;
      moved = true;
      const pts = [...pointers.values()];
      pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  viewport.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pinchDist > 0) {
        const vr = viewport.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2 - vr.left - vr.width / 2;
        const midY = (pts[0].y + pts[1].y) / 2 - vr.top - vr.height / 2;
        setZoom(zoom * (d / pinchDist), midX, midY);
      }
      pinchDist = d;
      return;
    }
    if (dragging) {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 6) {
        moved = true;
        viewport.classList.add('panning');
      }
      if (moved) {
        panX = lastPanX + dx;
        panY = lastPanY + dy;
        applyTransform();
      }
    } else {
      updateCursor(clientToPixel(e.clientX, e.clientY));
    }
  });

  const endPointer = e => {
    const wasSingle = pointers.size === 1 && dragging;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (wasSingle) {
      dragging = false;
      viewport.classList.remove('panning');
      if (!moved) {
        const pt = clientToPixel(e.clientX, e.clientY);
        updateCursor(pt);
        handlePixelClick(pt);
      }
    }
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('pointerleave', () => {
    if (!dragging) updateCursor(null);
  });

  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const vr = viewport.getBoundingClientRect();
    const ax = e.clientX - vr.left - vr.width / 2;
    const ay = e.clientY - vr.top - vr.height / 2;
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    setZoom(zoom * factor, ax, ay);
  }, { passive: false });

  function downloadPNG() {
    const out = document.createElement('canvas');
    out.width = W * 4;
    out.height = H * 4;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = false;
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = 'dcms-pixel-battle.png';
    a.click();
  }

  // Топ художников
  const leadersBox = h('div.px-leaders');
  function renderLeaders(list) {
    if (!list || !list.length) {
      leadersBox.replaceChildren(h('div.muted', 'Пока никто не поставил ни одного пикселя. Станьте первым!'));
      return;
    }
    leadersBox.replaceChildren(...list.map((item, idx) =>
      h('div.px-leader-row',
        h('div.px-leader-left',
          h('span.px-rank', idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`),
          item.user ? ui.avatar(item.user, 28) : null,
          item.user ? ui.userLink(item.user) : h('span', 'Аноним'),
        ),
        h('span.badge', `${item.pixels} пкс.`),
      ),
    ));
  }
  renderLeaders(data.leaders);

  const adminClearBtn = state.user && state.user.level >= 2
    ? h('button.btn.sm.danger', {
      onclick: async () => {
        if (!(await ui.confirm('Очистить весь холст Пиксель-Баттла?'))) return;
        await api.post('/api/pixel/clear');
      },
    }, 'Очистить')
    : null;

  const toolbar = h('div.px-toolbar',
    h('div.px-tools', btnDraw, btnPick, btnInfo),
    h('div.px-tools',
      h('button.btn.sm', { onclick: () => setZoom(zoom / 1.35) }, '−'),
      h('button.btn.sm', { onclick: resetView }, '1:1'),
      h('button.btn.sm', { onclick: () => setZoom(zoom * 1.35) }, '+'),
      h('button.btn.sm', { onclick: downloadPNG }, icon('download', 15), ' PNG'),
      adminClearBtn,
    ),
  );

  const mainCard = h('div.card',
    h('div.px-head',
      h('div',
        h('h2', { style: 'margin:0' }, '🎨 Пиксель-Баттл'),
        h('div.muted', { style: 'font-size:13px' }, `Общий живой холст ${W}×${H} в реальном времени`),
      ),
      h('div.px-head-meta', onlinePill, cdPill),
    ),
    h('div', { style: 'height:12px' }),
    toolbar,
    viewport,
    paletteEl,
    h('div.px-info-bar', infoText),
  );

  const leadersCard = h('div.card',
    h('h3', { style: 'margin:0 0 10px' }, '🏆 Топ художников'),
    leadersBox,
  );

  root.replaceChildren(mainCard, leadersCard);
  renderFullCanvas();
  requestAnimationFrame(() => requestAnimationFrame(resetView));

  // Таймер кулдауна
  const cdTimer = setInterval(() => {
    const rem = cdUntil - Date.now();
    if (rem > 0) {
      cdPill.className = 'px-pill wait';
      cdPill.textContent = `⏳ ${(rem / 1000).toFixed(1)} с`;
    } else {
      cdPill.className = 'px-pill ready';
      cdPill.textContent = '✅ Готов к рисованию';
    }
  }, 150);

  // SSE подписка на холст
  let hideLastT = null;
  const unsub = events.join('pixel', (ev, d) => {
    if (ev === 'pixel_put' && d) {
      paintOne(d.x, d.y, d.color);
      if (d.nick) {
        lastChip.textContent = `🎨 ${d.nick} → (${d.x}, ${d.y})`;
        lastChip.style.display = 'block';
        clearTimeout(hideLastT);
        hideLastT = setTimeout(() => { lastChip.style.display = 'none'; }, 3000);
      }
    } else if (ev === 'pixel_clear') {
      pixels.fill(0);
      renderFullCanvas();
      ui.toast(`Холст очищен${d && d.by ? ' (' + d.by + ')' : ''}`);
    }
  });

  ctx.onLeave(() => {
    clearInterval(cdTimer);
    clearTimeout(hideLastT);
    unsub();
  });

  return root;
});
