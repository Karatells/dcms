// 2.5D Изометрический движок «Город DCMS» — карта 24x24, персонаж (клик + WASD),
// мультиплеер онлайн, здания 1..5 ур., трафик, фонари, камера с пролётами и облачка чата.
const MAP = 24;
const TW = 68;
const TH = 34;

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

export const MUNICIPAL = [
  { id: 'hall', x: 8,  y: 8,  w: 2, h: 2, name: 'Мэрия и Работа', emoji: '🏛️', wall: '#e2e8f0', roof: '#1d4ed8', height: 54 },
  { id: 'cafe', x: 14, y: 8,  w: 2, h: 2, name: 'Кафе «Уют»',     emoji: '☕', wall: '#fef3c7', roof: '#d97706', height: 38 },
  { id: 'uni',  x: 8,  y: 14, w: 2, h: 2, name: 'Университет',    emoji: '🎓', wall: '#ede9fe', roof: '#6d28d9', height: 48 },
  { id: 'shop', x: 14, y: 14, w: 2, h: 2, name: 'Авто и Стиль',   emoji: '🛍️', wall: '#fce7f3', roof: '#db2777', height: 42 },
];

const BIZ_EMOJI = { house: '🏡', coffee: '☕', bakery: '🥐', barber: '✂️', it: '💻', club: '🎵', mall: '🛍️' };
const VEH_SPEED = { walk: 3.6, bike: 5.2, scooter: 6.7, car: 8.8 };

export class CityEngine {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onInteract = opts.onInteract || (() => {});
    this.onMoveSync = opts.onMoveSync || (() => {});
    this.onCameraChange = opts.onCameraChange || (() => {});

    this.meUid = opts.meUid || 0;
    this.meNick = opts.meNick || 'Житель';
    this.world = null;
    this.plots = [];

    this.w = 900;
    this.h = 560;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Игрок
    this.player = {
      x: 11.5, y: 12.2,
      tx: 11.5, ty: 12.2,
      moving: false,
      vehicle: 'walk',
      style: { coat: '#6366f1', hat: 'none' },
      walkPhase: 0,
      pendingAction: null,
    };
    this.keys = new Set();
    this._lastSync = 0;

    // Другие игроки онлайн (uid -> {x, y, tx, ty, nick, vehicle, style, level, ts})
    this.others = new Map();
    // Облачка чата (uid -> {text, until})
    this.bubbles = new Map();

    // Камера
    this.cam = { x: 0, y: 0, zoom: 0.95, tx: 0, ty: 0, tzoom: 0.95 };
    this.follow = true;
    this.tour = false;
    this.tourT = 0;
    this.flyAnim = null;
    this.timeMode = 'auto'; // auto | day | sunset | night

    // Ввод
    this.hoverObj = null;
    this.drag = { active: false, moved: false, sx: 0, sy: 0, cx: 0, cy: 0 };
    this.pointers = new Map();
    this.pinchDist = 0;
    this.pinchZoom = 1;

    // Живой трафик (машинки на проспектах x=6,17 и y=6,17)
    const carCols = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#f8fafc', '#06b6d4'];
    this.cars = Array.from({ length: 8 }, (_, i) => ({
      axis: i % 2 === 0 ? 'x' : 'y',
      lane: i % 4 < 2 ? 6.5 : 17.5,
      pos: (i * 3.1) % MAP,
      dir: i % 3 === 0 ? -1 : 1,
      speed: 2.2 + (i % 3) * 0.7,
      col: carCols[i % carCols.length],
    }));

    this.floats = [];
    this._t = 0;
    this._last = performance.now();
    this._raf = 0;
    this._destroyed = false;

    this._bindEvents();
    this._resize();
    this._ro = new ResizeObserver(() => this._resize());
    if (canvas.parentElement) this._ro.observe(canvas.parentElement);
    this._loop(performance.now());
  }

  destroy() {
    this._destroyed = true;
    cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
    this._unbindEvents();
  }

  setWorld(data) {
    this.world = data;
    this.plots = (data && data.plots) || [];
    if (data && data.citizen) {
      this.player.vehicle = data.citizen.vehicle || 'walk';
      this.player.style = data.citizen.style || { coat: '#6366f1', hat: 'none' };
    }
    if (data && Array.isArray(data.online)) {
      const now = Date.now();
      for (const p of data.online) {
        if (p.uid === this.meUid) continue;
        this.others.set(p.uid, { ...p, tx: p.x, ty: p.y, seenAt: now });
      }
    }
  }

  updateOtherPlayer(pos) {
    if (!pos || !pos.uid || pos.uid === this.meUid) return;
    const prev = this.others.get(pos.uid);
    if (prev) {
      prev.tx = pos.x; prev.ty = pos.y;
      prev.vehicle = pos.vehicle || prev.vehicle;
      prev.style = pos.style || prev.style;
      prev.level = pos.level || prev.level;
      prev.seenAt = Date.now();
    } else {
      this.others.set(pos.uid, { ...pos, tx: pos.x, ty: pos.y, seenAt: Date.now() });
    }
  }

  showBubble(uid, text) {
    this.bubbles.set(uid, { text, until: performance.now() + 6500 });
  }

  spawnFloat(gx, gy, text, col = '#fde047') {
    const pt = this.gridToWorld(gx, gy);
    this.floats.push({ x: pt.x, y: pt.y - 30, text, col, life: 0, max: 1.5 });
  }

  gridToWorld(gx, gy) {
    const cx = gx - MAP / 2;
    const cy = gy - MAP / 2;
    return { x: (cx - cy) * (TW / 2), y: (cx + cy) * (TH / 2) };
  }

  screenToGrid(sx, sy) {
    const wx = (sx - this.w / 2) / this.cam.zoom + this.cam.x;
    const wy = (sy - this.h / 2) / this.cam.zoom + this.cam.y;
    const a = wx / (TW / 2);
    const b = wy / (TH / 2);
    return {
      x: (a + b) / 2 + MAP / 2,
      y: (b - a) / 2 + MAP / 2,
    };
  }

  // ───────── Камера и пролёты ─────────

  startIntroFlyover() {
    this.tour = false;
    this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    this.cam.x = p.x - 240;
    this.cam.y = p.y - 140;
    this.cam.zoom = 0.45;
    this.flyAnim = {
      sx: this.cam.x, sy: this.cam.y, sz: 0.45,
      ex: p.x, ey: p.y - 10, ez: 0.96,
      t0: performance.now(), dur: 2200,
    };
  }

  focusPlayer() {
    this.tour = false;
    this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    this.flyAnim = {
      sx: this.cam.x, sy: this.cam.y, sz: this.cam.zoom,
      ex: p.x, ey: p.y - 10, ez: 0.98,
      t0: performance.now(), dur: 700,
    };
    this.onCameraChange({ tour: false, follow: true });
  }

  walkToPoint(gx, gy, action = null) {
    this.player.tx = clamp(gx, 0.5, MAP - 0.5);
    this.player.ty = clamp(gy, 0.5, MAP - 0.5);
    this.player.moving = true;
    this.player.pendingAction = action;
    this.follow = true;
    this.tour = false;
  }

  toggleTour() {
    this.tour = !this.tour;
    if (this.tour) { this.follow = false; this.flyAnim = null; this.tourT = 0; }
    else this.focusPlayer();
    this.onCameraChange({ tour: this.tour, follow: this.follow });
    return this.tour;
  }

  zoomBy(f) {
    this.tour = false;
    this.flyAnim = null;
    this.cam.tzoom = clamp(this.cam.tzoom * f, 0.36, 1.85);
  }

  setTimeMode(m) { this.timeMode = m; }

  getDayPhase() {
    if (this.timeMode !== 'auto') return this.timeMode;
    const hr = new Date().getHours();
    if (hr >= 7 && hr < 18) return 'day';
    if (hr >= 18 && hr < 21) return 'sunset';
    return 'night';
  }

  // Поиск здания/участка под координатами сетки
  hitObject(gx, gy) {
    for (const m of MUNICIPAL) {
      if (gx >= m.x - 0.15 && gx <= m.x + m.w + 0.15 && gy >= m.y - 0.15 && gy <= m.y + m.h + 0.15) {
        return { kind: 'municipal', obj: m };
      }
    }
    for (const p of this.plots) {
      if (gx >= p.x - 0.1 && gx <= p.x + 2.1 && gy >= p.y - 0.1 && gy <= p.y + 2.1) {
        return { kind: 'plot', obj: p };
      }
    }
    return null;
  }

  // ───────── События ─────────

  _bindEvents() {
    const c = this.canvas;
    this._onDown = e => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.tour) { this.tour = false; this.onCameraChange({ tour: false, follow: this.follow }); }
      this.flyAnim = null;
      if (this.pointers.size === 1) {
        this.drag = { active: true, moved: false, sx: e.clientX, sy: e.clientY, cx: this.cam.tx, cy: this.cam.ty };
      } else if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.pinchZoom = this.cam.tzoom;
        this.drag.active = false;
      }
    };
    this._onMove = e => {
      const r = c.getBoundingClientRect();
      const g = this.screenToGrid(e.clientX - r.left, e.clientY - r.top);
      this.hoverObj = this.hitObject(g.x, g.y);

      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && this.pinchDist > 0) {
        const pts = [...this.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.cam.tzoom = clamp(this.pinchZoom * (d / this.pinchDist), 0.36, 1.85);
        return;
      }
      if (this.drag.active) {
        const dx = e.clientX - this.drag.sx, dy = e.clientY - this.drag.sy;
        if (Math.hypot(dx, dy) > 7) {
          this.drag.moved = true;
          this.follow = false;
        }
        if (this.drag.moved) {
          this.cam.tx = clamp(this.drag.cx - dx / this.cam.zoom, -780, 780);
          this.cam.ty = clamp(this.drag.cy - dy / this.cam.zoom, -440, 440);
        }
      }
    };
    this._onUp = e => {
      const click = this.drag.active && !this.drag.moved && this.pointers.size <= 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.drag.active = false;
      if (click) {
        const r = c.getBoundingClientRect();
        const g = this.screenToGrid(e.clientX - r.left, e.clientY - r.top);
        const hit = this.hitObject(g.x, g.y);
        if (hit) {
          // Подходим ко входу в здание/участок и открываем его!
          const ex = hit.obj.x + 1.0;
          const ey = hit.obj.y + 2.35;
          const dist = Math.hypot(this.player.x - ex, this.player.y - ey);
          if (dist < 3.2) {
            this.onInteract(hit);
          } else {
            this.walkToPoint(ex, ey, hit);
          }
        } else if (g.x >= 0 && g.x <= MAP && g.y >= 0 && g.y <= MAP) {
          this.walkToPoint(g.x, g.y, null);
        }
      }
    };
    this._onWheel = e => {
      e.preventDefault();
      this.tour = false;
      this.flyAnim = null;
      this.cam.tzoom = clamp(this.cam.tzoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.36, 1.85);
    };
    this._onKeyDown = e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'ц', 'ф', 'ы', 'в'].includes(k)) {
        this.keys.add(k);
        this.follow = true;
        this.tour = false;
        this.player.pendingAction = null;
      }
    };
    this._onKeyUp = e => { this.keys.delete(e.key.toLowerCase()); };

    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onUp);
    c.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  _unbindEvents() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onUp);
    c.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
  }

  _resize() {
    const p = this.canvas.parentElement;
    if (!p) return;
    const r = p.getBoundingClientRect();
    this.w = Math.max(300, Math.floor(r.width));
    this.h = Math.max(340, Math.floor(r.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
  }

  // ───────── Цикл обновления и рендера ─────────

  _loop(now) {
    if (this._destroyed) return;
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this._t += dt;
    this._update(dt, now);
    this._draw(now);
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _update(dt, now) {
    const speed = VEH_SPEED[this.player.vehicle] || 3.6;

    // 1. Клавиатура WASD (в изометрических осях экрана)
    let kx = 0, ky = 0;
    if (this.keys.has('w') || this.keys.has('arrowup') || this.keys.has('ц')) { kx -= 1; ky -= 1; }
    if (this.keys.has('s') || this.keys.has('arrowdown') || this.keys.has('ы')) { kx += 1; ky += 1; }
    if (this.keys.has('a') || this.keys.has('arrowleft') || this.keys.has('ф')) { kx -= 1; ky += 1; }
    if (this.keys.has('d') || this.keys.has('arrowright') || this.keys.has('в')) { kx += 1; ky -= 1; }
    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      this.player.x = clamp(this.player.x + (kx / len) * speed * dt, 0.5, MAP - 0.5);
      this.player.y = clamp(this.player.y + (ky / len) * speed * dt, 0.5, MAP - 0.5);
      this.player.tx = this.player.x;
      this.player.ty = this.player.y;
      this.player.moving = true;
      this.player.walkPhase += dt * speed * 3.2;
    } else if (this.player.moving) {
      const dx = this.player.tx - this.player.x;
      const dy = this.player.ty - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.12) {
        this.player.x = this.player.tx;
        this.player.y = this.player.ty;
        this.player.moving = false;
        if (this.player.pendingAction) {
          const act = this.player.pendingAction;
          this.player.pendingAction = null;
          this.onInteract(act);
        }
      } else {
        const step = Math.min(dist, speed * dt);
        this.player.x += (dx / dist) * step;
        this.player.y += (dy / dist) * step;
        this.player.walkPhase += dt * speed * 3.2;
      }
    }

    // Синхронизация координат на сервер (не чаще раза в 900 мс при движении или раз в 20с для heartbeat)
    if (this.meUid && ((this.player.moving && now - this._lastSync > 900) || now - this._lastSync > 20000)) {
      this._lastSync = now;
      this.onMoveSync(this.player.x, this.player.y);
    }

    // 2. Плавное движение других игроков + очистка ушедших (>50с)
    const nowMs = Date.now();
    for (const [uid, o] of this.others) {
      if (nowMs - (o.seenAt || 0) > 55000) { this.others.delete(uid); continue; }
      o.x = lerp(o.x, o.tx, Math.min(1, dt * 5));
      o.y = lerp(o.y, o.ty, Math.min(1, dt * 5));
    }

    // 3. Трафик
    for (const car of this.cars) {
      car.pos += car.dir * car.speed * dt;
      if (car.pos > MAP) car.pos = 0;
      if (car.pos < 0) car.pos = MAP;
    }

    // 4. Камера
    if (this.flyAnim) {
      const p = clamp((now - this.flyAnim.t0) / this.flyAnim.dur, 0, 1);
      const e = easeOut(p);
      this.cam.x = lerp(this.flyAnim.sx, this.flyAnim.ex, e);
      this.cam.y = lerp(this.flyAnim.sy, this.flyAnim.ey, e);
      this.cam.zoom = lerp(this.flyAnim.sz, this.flyAnim.ez, e);
      this.cam.tx = this.cam.x; this.cam.ty = this.cam.y; this.cam.tzoom = this.cam.zoom;
      if (p >= 1) this.flyAnim = null;
    } else if (this.tour) {
      this.tourT += dt * 0.22;
      this.cam.tx = Math.sin(this.tourT) * 320;
      this.cam.ty = Math.sin(this.tourT * 2) * 145;
      this.cam.tzoom = 0.68 + Math.sin(this.tourT * 1.4) * 0.22;
      this.cam.x = lerp(this.cam.x, this.cam.tx, dt * 2.8);
      this.cam.y = lerp(this.cam.y, this.cam.ty, dt * 2.8);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, dt * 2.8);
    } else {
      if (this.follow) {
        const pw = this.gridToWorld(this.player.x, this.player.y);
        this.cam.tx = pw.x;
        this.cam.ty = pw.y - 12;
      }
      const k = Math.min(1, dt * 7);
      this.cam.x = lerp(this.cam.x, this.cam.tx, k);
      this.cam.y = lerp(this.cam.y, this.cam.ty, k);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, k);
    }

    // 5. Всплывающие тексты
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt;
      fl.y -= 28 * dt;
      if (fl.life >= fl.max) this.floats.splice(i, 1);
    }
  }

  _draw(now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const phase = this.getDayPhase();
    const isNight = phase === 'night';
    const isSunset = phase === 'sunset';

    // Фон вокруг города
    ctx.fillStyle = isNight ? '#0a1224' : isSunset ? '#2e2140' : '#0f2942';
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // 1. Базовая плита города (трава, дороги, разметка, площадь)
    this._drawCityGround(ctx, phase);

    // 2. Маркер цели движения
    if (this.player.moving) {
      const tp = this.gridToWorld(this.player.tx, this.player.ty);
      const r = 8 + Math.sin(this._t * 9) * 3;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(tp.x, tp.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Собираем все 3D-объекты и сортируем по глубине (x + y)
    const drawables = [];

    // Фонтан в центре площади
    drawables.push({ depth: 11.5 + 11.5, draw: () => this._drawFountain(ctx, 11.5, 11.5) });

    // Парковые деревья и фонари
    const trees = [[10.3, 10.3], [13.7, 10.3], [10.3, 13.7], [13.7, 13.7], [0.4, 12], [23.4, 12], [12, 0.4], [12, 23.4]];
    for (const [tx, ty] of trees) drawables.push({ depth: tx + ty, draw: () => this._drawTree(ctx, tx, ty) });
    const lamps = [[7.2, 7.2], [16.8, 7.2], [7.2, 16.8], [16.8, 16.8], [10.8, 11.5], [12.2, 11.5]];
    for (const [lx, ly] of lamps) drawables.push({ depth: lx + ly, draw: () => this._drawLamp(ctx, lx, ly, isNight || isSunset) });

    // Муниципальные здания
    for (const m of MUNICIPAL) {
      const hovered = this.hoverObj && this.hoverObj.kind === 'municipal' && this.hoverObj.obj.id === m.id;
      drawables.push({
        depth: m.x + m.y + 3.0,
        draw: () => this._drawIsoBox(ctx, m.x, m.y, m.w, m.h, m.height, m.wall, m.roof, m.emoji + ' ' + m.name, hovered, isNight || isSunset, 3),
      });
    }

    // 24 участка игроков
    for (const p of this.plots) {
      const hovered = this.hoverObj && this.hoverObj.kind === 'plot' && this.hoverObj.obj.id === p.id;
      drawables.push({
        depth: p.x + p.y + (p.ownerUid ? 3.0 : 1.5),
        draw: () => this._drawPlot(ctx, p, hovered, isNight || isSunset),
      });
    }

    // Машинки трафика
    for (const car of this.cars) {
      const cx = car.axis === 'x' ? car.pos : car.lane;
      const cy = car.axis === 'x' ? car.lane : car.pos;
      drawables.push({ depth: cx + cy, draw: () => this._drawCar(ctx, cx, cy, car.col, isNight || isSunset) });
    }

    // Другие игроки онлайн
    for (const [, o] of this.others) {
      drawables.push({
        depth: o.x + o.y + 0.2,
        draw: () => this._drawAvatar(ctx, o.x, o.y, o.nick, o.style, o.vehicle, false, this._t * 6, this.bubbles.get(o.uid), now),
      });
    }

    // Наш персонаж
    drawables.push({
      depth: this.player.x + this.player.y + 0.25,
      draw: () => this._drawAvatar(ctx, this.player.x, this.player.y, this.meNick, this.player.style, this.player.vehicle, true, this.player.walkPhase, this.bubbles.get(this.meUid), now),
    });

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    // Всплывающие тексты
    for (const fl of this.floats) {
      ctx.save();
      ctx.globalAlpha = clamp(1 - fl.life / fl.max, 0, 1);
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(15,23,42,0.85)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    ctx.restore();

    // Атмосферный фильтр
    if (isSunset) {
      const g = ctx.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, 'rgba(251, 146, 60, 0.14)');
      g.addColorStop(1, 'rgba(139, 92, 246, 0.12)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    } else if (isNight) {
      ctx.fillStyle = 'rgba(8, 16, 40, 0.26)';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    ctx.restore();
  }

  _drawQuad(ctx, x1, y1, x2, y2, fill, stroke = null) {
    const p1 = this.gridToWorld(x1, y1);
    const p2 = this.gridToWorld(x2, y1);
    const p3 = this.gridToWorld(x2, y2);
    const p4 = this.gridToWorld(x1, y2);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  _drawCityGround(ctx, phase) {
    // 3D-плита основания города
    const p2 = this.gridToWorld(MAP, 0);
    const p3 = this.gridToWorld(MAP, MAP);
    const p4 = this.gridToWorld(0, MAP);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(p4.x, p4.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p3.x, p3.y + 24); ctx.lineTo(p4.x, p4.y + 24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p3.x, p3.y + 24); ctx.lineTo(p2.x, p2.y + 24);
    ctx.closePath(); ctx.fill();

    // Основной зелёный газон города
    const grass = phase === 'night' ? '#1e4d33' : phase === 'sunset' ? '#4a8540' : '#58b347';
    this._drawQuad(ctx, 0, 0, MAP, MAP, grass, 'rgba(255,255,255,0.08)');

    // Тротуары вдоль проспектов
    const walk = phase === 'night' ? '#475569' : '#cbd5e1';
    this._drawQuad(ctx, 5.7, 0, 7.3, MAP, walk);
    this._drawQuad(ctx, 16.7, 0, 18.3, MAP, walk);
    this._drawQuad(ctx, 0, 5.7, MAP, 7.3, walk);
    this._drawQuad(ctx, 0, 16.7, MAP, 18.3, walk);

    // Асфальтовые дороги
    const road = phase === 'night' ? '#1e293b' : '#334155';
    this._drawQuad(ctx, 6, 0, 7, MAP, road);
    this._drawQuad(ctx, 17, 0, 18, MAP, road);
    this._drawQuad(ctx, 0, 6, MAP, 7, road);
    this._drawQuad(ctx, 0, 17, MAP, 18, road);

    // Дорожная разметка
    ctx.save();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 8]);
    [[6.5, 0, 6.5, MAP], [17.5, 0, 17.5, MAP], [0, 6.5, MAP, 6.5], [0, 17.5, MAP, 17.5]].forEach(([a, b, c, d]) => {
      const s = this.gridToWorld(a, b), e = this.gridToWorld(c, d);
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    });
    ctx.restore();

    // Центральная площадь
    this._drawQuad(ctx, 7.5, 7.5, 16.5, 16.5, phase === 'night' ? '#334155' : '#e2e8f0', 'rgba(15,23,42,0.12)');
    this._drawQuad(ctx, 10, 10, 14, 14, phase === 'night' ? '#475569' : '#f1f5f9', 'rgba(99,102,241,0.28)');
  }

  _drawPlot(ctx, p, hovered, lit) {
    if (!p.ownerUid) {
      this._drawQuad(ctx, p.x, p.y, p.x + 2, p.y + 2,
        hovered ? 'rgba(253, 224, 71, 0.35)' : 'rgba(255, 255, 255, 0.14)',
        hovered ? '#fde047' : 'rgba(255, 255, 255, 0.35)');
      const c = this.gridToWorld(p.x + 1, p.y + 1);
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath(); ctx.roundRect(c.x - 32, c.y - 10, 64, 18, 6); ctx.fill();
      ctx.fillStyle = hovered ? '#fde047' : '#e2e8f0';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🏷️ ' + p.price, c.x, c.y + 3);
      ctx.restore();
      return;
    }

    const h = 22 + (p.level || 1) * 14;
    const em = BIZ_EMOJI[p.bldType] || '🏡';
    const label = em + ' ' + (p.title || (p.owner ? p.owner.nick : 'Дом'));
    this._drawIsoBox(ctx, p.x + 0.1, p.y + 0.1, 1.8, 1.8, h, p.wallColor || '#f8fafc', p.roofColor || '#e11d48', label, hovered, lit, p.level || 1);

    // Значок прибыли в кассе для владельца
    if (p.ownerUid === this.meUid && ((p.pendingIncome || 0) + (p.vault || 0) >= 10)) {
      const c = this.gridToWorld(p.x + 1, p.y + 1);
      const bob = Math.sin(this._t * 5) * 4;
      ctx.save();
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💰', c.x, c.y - h - 22 + bob);
      ctx.restore();
    }
  }

  _drawIsoBox(ctx, gx, gy, gw, gh, height, wall, roof, label, hovered, lit, floors) {
    const p1 = this.gridToWorld(gx, gy);
    const p2 = this.gridToWorld(gx + gw, gy);
    const p3 = this.gridToWorld(gx + gw, gy + gh);
    const p4 = this.gridToWorld(gx, gy + gh);

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.moveTo(p1.x + 6, p1.y + 4); ctx.lineTo(p2.x + 10, p2.y + 4);
    ctx.lineTo(p3.x + 8, p3.y + 6); ctx.lineTo(p4.x + 2, p4.y + 6);
    ctx.closePath(); ctx.fill();

    // Левая стена
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(p4.x, p4.y); ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p3.x, p3.y - height); ctx.lineTo(p4.x, p4.y - height);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
    ctx.fill();

    // Правая стена
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(p3.x, p3.y); ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p2.x, p2.y - height); ctx.lineTo(p3.x, p3.y - height);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fill();

    // Окна по этажам
    const winCol = lit ? '#fde047' : '#38bdf8';
    ctx.fillStyle = winCol;
    const rows = Math.max(1, Math.min(5, floors));
    for (let f = 0; f < rows; f++) {
      const wy = -10 - f * ((height - 14) / rows);
      for (let k = 1; k <= 2; k++) {
        const t = k / 3;
        const lx = lerp(p4.x, p3.x, t), ly = lerp(p4.y, p3.y, t) + wy;
        ctx.fillRect(lx - 4, ly - 5, 7, 7);
        const rx = lerp(p3.x, p2.x, t), ry = lerp(p3.y, p2.y, t) + wy;
        ctx.fillRect(rx - 3, ry - 5, 7, 7);
      }
    }

    // Крыша
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y - height); ctx.lineTo(p2.x, p2.y - height);
    ctx.lineTo(p3.x, p3.y - height); ctx.lineTo(p4.x, p4.y - height);
    ctx.closePath(); ctx.fill();
    if (hovered) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Вывеска
    const cx = (p1.x + p3.x) / 2;
    const cy = (p1.y + p3.y) / 2 - height - 10;
    const short = label.length > 18 ? label.slice(0, 17) + '…' : label;
    ctx.save();
    ctx.font = 'bold 10.5px system-ui, sans-serif';
    const tw = ctx.measureText(short).width + 12;
    ctx.fillStyle = hovered ? 'rgba(234, 179, 8, 0.95)' : 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 11, tw, 17, 6); ctx.fill();
    ctx.fillStyle = hovered ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.fillText(short, cx, cy + 1);
    ctx.restore();
  }

  _drawFountain(ctx, gx, gy) {
    const c = this.gridToWorld(gx, gy);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath(); ctx.ellipse(0, 2, 34, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.ellipse(0, 0, 28, 13, 0, 0, Math.PI * 2); ctx.fill();
    // Струи воды
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      const h = 18 + Math.sin(this._t * 6 + i) * 4;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.quadraticCurveTo(i * 10, -h - 8, i * 16, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawTree(ctx, gx, gy) {
    const c = this.gridToWorld(gx, gy);
    const sw = Math.sin(this._t * 1.8 + gx) * 1.8;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(0, 2, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3, -14, 6, 16);
    ctx.fillStyle = '#15803d';
    ctx.beginPath(); ctx.arc(sw, -22, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.arc(-4 + sw, -26, 9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawLamp(ctx, gx, gy, lit) {
    const c = this.gridToWorld(gx, gy);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -26); ctx.stroke();
    ctx.fillStyle = lit ? '#fde047' : '#cbd5e1';
    ctx.beginPath(); ctx.arc(0, -28, 3.8, 0, Math.PI * 2); ctx.fill();
    if (lit) {
      const g = ctx.createRadialGradient(0, -28, 2, 0, -28, 38);
      g.addColorStop(0, 'rgba(253, 224, 71, 0.55)');
      g.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, -28, 38, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawCar(ctx, gx, gy, col, lit) {
    const c = this.gridToWorld(gx, gy);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 3, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.roundRect(-12, -8, 24, 11, 4); ctx.fill();
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath(); ctx.roundRect(-7, -13, 14, 7, 3); ctx.fill();
    if (lit) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
      ctx.beginPath(); ctx.arc(11, -3, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawAvatar(ctx, gx, gy, nick, style, vehicle, isMe, phase, bubble, now) {
    const c = this.gridToWorld(gx, gy);
    const coat = (style && style.coat) || (isMe ? '#6366f1' : '#10b981');
    const hat = (style && style.hat) || 'none';
    const bob = Math.abs(Math.sin(phase)) * (vehicle === 'car' ? 1 : 3.5);

    ctx.save();
    ctx.translate(c.x, c.y);

    // Кольцо под своим персонажем
    if (isMe) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 2, 14, 7, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // Тень
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 2, vehicle === 'car' ? 16 : 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();

    // Транспорт
    if (vehicle === 'car') {
      ctx.fillStyle = coat;
      ctx.beginPath(); ctx.roundRect(-15, -10, 30, 12, 5); ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath(); ctx.roundRect(-8, -16, 16, 7, 3); ctx.fill();
    } else {
      if (vehicle === 'bike' || vehicle === 'scooter') {
        ctx.strokeStyle = vehicle === 'scooter' ? '#f59e0b' : '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(-6, -2, 4, 0, Math.PI * 2); ctx.arc(6, -2, 4, 0, Math.PI * 2); ctx.stroke();
      }
      // Тело
      ctx.fillStyle = coat;
      ctx.beginPath(); ctx.roundRect(-6, -20 - bob, 12, 15, 5); ctx.fill();
      // Голова
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.arc(0, -26 - bob, 6.5, 0, Math.PI * 2); ctx.fill();
      // Головной убор
      if (hat === 'crown') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.moveTo(-5, -31 - bob); ctx.lineTo(-4, -37 - bob); ctx.lineTo(0, -33 - bob); ctx.lineTo(4, -37 - bob); ctx.lineTo(5, -31 - bob); ctx.closePath(); ctx.fill();
      } else if (hat === 'cap') {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(0, -29 - bob, 6.5, Math.PI, 0); ctx.fill();
        ctx.fillRect(0, -30 - bob, 9, 2.5);
      } else if (hat === 'beret') {
        ctx.fillStyle = '#a855f7';
        ctx.beginPath(); ctx.ellipse(0, -32 - bob, 8, 3.5, -0.15, 0, Math.PI * 2); ctx.fill();
      } else if (hat === 'headphones') {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, -26 - bob, 7.5, Math.PI, 0); ctx.stroke();
      }
    }

    // Ник над головой
    const ny = vehicle === 'car' ? -24 : -39 - bob;
    ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const nw = ctx.measureText(nick).width + 10;
    ctx.fillStyle = isMe ? 'rgba(14, 165, 233, 0.88)' : 'rgba(15, 23, 42, 0.75)';
    ctx.beginPath(); ctx.roundRect(-nw / 2, ny - 10, nw, 15, 5); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(nick, 0, ny + 1);

    // Облачко реплики чата
    if (bubble && bubble.until > now) {
      const txt = bubble.text.length > 34 ? bubble.text.slice(0, 33) + '…' : bubble.text;
      ctx.font = '11px system-ui, sans-serif';
      const bw = ctx.measureText(txt).width + 16;
      const by = ny - 32;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.beginPath(); ctx.roundRect(-bw / 2, by, bw, 20, 8); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillText(txt, 0, by + 14);
    }

    ctx.restore();
  }
}
