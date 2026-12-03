// 2.5D Изометрический Canvas-движок «Солнечная Долина» (камера, пролёты, погода, 10 культур, частицы)
const GRID = 6;
const TW = 92; // ширина изометрического тайла
const TH = 46; // высота изометрического тайла

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

export class FarmRenderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPlotClick = opts.onPlotClick || (() => {});
    this.onCameraChange = opts.onCameraChange || (() => {});

    this.state = null;
    this.timeOffset = 0; // serverNow - Date.now()/1000
    this.tool = 'auto';  // auto | plant | water | fertilize | harvest | unlock
    this.selectedCrop = 'carrot';
    this.timeMode = 'auto'; // auto | morning | day | sunset | night

    this.w = 900;
    this.h = 560;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Камера (world coordinates: (0,0) = центр поля 6x6)
    this.cam = { x: 0, y: 12, zoom: 1.0, tx: 0, ty: 12, tzoom: 1.0 };
    this.flyAnim = null;
    this.tourActive = false;
    this.tourTime = 0;

    // Ввод
    this.hoverPlot = -1;
    this.drag = { active: false, moved: false, sx: 0, sy: 0, cx: 0, cy: 0 };
    this.pointers = new Map();
    this.pinchDist = 0;
    this.pinchZoom = 1;

    // Живой мир (облака, бабочки, светлячки, дождь, звёзды, дым, частицы)
    this.clouds = Array.from({ length: 6 }, (_, i) => ({
      x: -750 + i * 280 + Math.random() * 80,
      y: -380 + (i % 3) * 190 + Math.random() * 50,
      s: 0.7 + Math.random() * 0.65,
      sp: 8 + Math.random() * 10,
    }));
    this.butterflies = Array.from({ length: 7 }, (_, i) => ({
      a: i * 1.1,
      r: 70 + Math.random() * 170,
      cx: (Math.random() - 0.5) * 200,
      cy: (Math.random() - 0.5) * 100,
      sp: 0.7 + Math.random() * 0.7,
      col: ['#fde047', '#f472b6', '#38bdf8', '#fb923c', '#ffffff'][i % 5],
    }));
    this.fireflies = Array.from({ length: 18 }, () => ({
      x: (Math.random() - 0.5) * 620,
      y: (Math.random() - 0.5) * 320,
      p: Math.random() * Math.PI * 2,
      sp: 0.6 + Math.random() * 1.2,
    }));
    this.rain = Array.from({ length: 90 }, () => ({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      l: 12 + Math.random() * 14,
      sp: 480 + Math.random() * 220,
    }));
    this.smoke = [];
    this.particles = [];
    this.floats = [];
    this.stars = Array.from({ length: 45 }, () => ({
      x: Math.random(), y: Math.random() * 0.55, r: 0.8 + Math.random() * 1.6, p: Math.random() * 6.28,
    }));
    this.shootingStars = [];

    this._raf = 0;
    this._last = performance.now();
    this._t = 0;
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

  setState(st) {
    this.state = st;
    if (st && st.now) {
      this.timeOffset = st.now - Date.now() / 1000;
    }
  }

  setTool(tool, crop) {
    this.tool = tool;
    if (crop) this.selectedCrop = crop;
  }

  setTimeMode(mode) {
    this.timeMode = mode;
  }

  serverNow() {
    return Date.now() / 1000 + this.timeOffset;
  }

  // Преобразование координат сетки (gx, gy в 0..GRID) -> мировые (wx, wy)
  gridToWorld(gx, gy) {
    const cx = gx - GRID / 2;
    const cy = gy - GRID / 2;
    return {
      x: (cx - cy) * (TW / 2),
      y: (cx + cy) * (TH / 2),
    };
  }

  plotCenter(idx) {
    const gx = (idx % GRID) + 0.5;
    const gy = Math.floor(idx / GRID) + 0.5;
    return this.gridToWorld(gx, gy);
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.w / 2) / this.cam.zoom + this.cam.x,
      y: (sy - this.h / 2) / this.cam.zoom + this.cam.y,
    };
  }

  screenToPlot(sx, sy) {
    const w = this.screenToWorld(sx, sy);
    // Обратная изометрия: x = (cx - cy)*TW/2, y = (cx + cy)*TH/2
    const a = w.x / (TW / 2);
    const b = w.y / (TH / 2);
    const cx = (a + b) / 2 + GRID / 2;
    const cy = (b - a) / 2 + GRID / 2;
    const gx = Math.floor(cx);
    const gy = Math.floor(cy);
    if (gx >= 0 && gx < GRID && gy >= 0 && gy < GRID) {
      return gy * GRID + gx;
    }
    return -1;
  }

  // ───────── Камера и кинематографичные пролёты ─────────

  fitZoom() {
    const base = Math.min(this.w / 820, this.h / 520);
    return clamp(base * 1.02, 0.58, 1.35);
  }

  flyTo(x, y, zoom, durationMs = 1100) {
    this.tourActive = false;
    this.flyAnim = {
      sx: this.cam.x, sy: this.cam.y, sz: this.cam.zoom,
      ex: x, ey: y, ez: clamp(zoom, 0.48, 2.1),
      t0: performance.now(), dur: durationMs,
    };
  }

  startIntroFlyover() {
    this.tourActive = false;
    const fz = this.fitZoom();
    this.cam.x = -210;
    this.cam.y = -115;
    this.cam.zoom = fz * 0.62;
    this.cam.tx = this.cam.x;
    this.cam.ty = this.cam.y;
    this.cam.tzoom = this.cam.zoom;
    this.flyAnim = {
      sx: -210, sy: -115, sz: fz * 0.62,
      ex: 0, ey: 14, ez: fz * 1.04,
      arcY: -45,
      t0: performance.now(), dur: 2400,
    };
  }

  centerCamera() {
    this.flyTo(0, 14, this.fitZoom() * 1.02, 850);
    this.onCameraChange({ tour: false });
  }

  focusPlot(idx) {
    if (idx < 0 || idx >= GRID * GRID) return;
    const pt = this.plotCenter(idx);
    this.flyTo(pt.x, pt.y - 10, Math.max(this.fitZoom() * 1.25, 1.15), 750);
  }

  zoomBy(factor) {
    this.tourActive = false;
    this.flyAnim = null;
    this.cam.tzoom = clamp(this.cam.tzoom * factor, 0.5, 2.1);
    this.onCameraChange({ tour: false });
  }

  toggleTour() {
    this.tourActive = !this.tourActive;
    if (this.tourActive) {
      this.flyAnim = null;
      this.tourTime = 0;
    } else {
      this.centerCamera();
    }
    this.onCameraChange({ tour: this.tourActive });
    return this.tourActive;
  }

  // ───────── Частицы и всплывающие тексты ─────────

  spawnBurst(plotIdx, kind, text = '') {
    const pt = plotIdx >= 0 ? this.plotCenter(plotIdx) : { x: 0, y: 0 };
    const count = kind === 'levelup' ? 46 : kind === 'water' ? 18 : 14;
    const palettes = {
      plant: ['#854d0e', '#a16207', '#4ade80', '#22c55e'],
      water: ['#38bdf8', '#7dd3fc', '#bae6fd', '#0ea5e9'],
      fertilize: ['#fde047', '#fbbf24', '#fef08a', '#f59e0b'],
      harvest: ['#fbbf24', '#4ade80', '#fb923c', '#f43f5e', '#ffffff'],
      unlock: ['#a3e635', '#facc15', '#ffffff', '#38bdf8'],
      levelup: ['#f43f5e', '#fbbf24', '#38bdf8', '#4ade80', '#c084fc', '#fb923c'],
    };
    const cols = palettes[kind] || palettes.harvest;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (kind === 'levelup' ? 75 : 35) + Math.random() * (kind === 'levelup' ? 140 : 70);
      this.particles.push({
        x: pt.x + (Math.random() - 0.5) * 24,
        y: pt.y - 8 + (Math.random() - 0.5) * 12,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp * 0.55 - (kind === 'water' ? 55 : 75),
        g: kind === 'fertilize' ? 35 : 190,
        r: (kind === 'levelup' ? 3.5 : 2.6) + Math.random() * 2.4,
        col: cols[i % cols.length],
        life: 0,
        maxLife: 0.65 + Math.random() * 0.55,
      });
    }
    if (text) {
      this.floats.push({
        x: pt.x, y: pt.y - 22,
        text,
        col: kind === 'water' ? '#7dd3fc' : kind === 'levelup' ? '#fde047' : '#ffffff',
        life: 0, maxLife: kind === 'levelup' ? 2.2 : 1.35,
        big: kind === 'levelup',
      });
    }
  }

  // ───────── События мыши и тач-экрана ─────────

  _bindEvents() {
    const c = this.canvas;
    this._onDown = e => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.tourActive) {
        this.tourActive = false;
        this.onCameraChange({ tour: false });
      }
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
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      this.hoverPlot = this.screenToPlot(sx, sy);

      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (this.pointers.size === 2 && this.pinchDist > 0) {
        const pts = [...this.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.cam.tzoom = clamp(this.pinchZoom * (d / this.pinchDist), 0.5, 2.1);
        return;
      }
      if (this.drag.active) {
        const dx = e.clientX - this.drag.sx;
        const dy = e.clientY - this.drag.sy;
        if (Math.hypot(dx, dy) > 6) this.drag.moved = true;
        if (this.drag.moved) {
          this.cam.tx = clamp(this.drag.cx - dx / this.cam.zoom, -340, 340);
          this.cam.ty = clamp(this.drag.cy - dy / this.cam.zoom, -220, 220);
        }
      }
    };
    this._onUp = e => {
      const wasClick = this.drag.active && !this.drag.moved && this.pointers.size <= 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.drag.active = false;
      if (wasClick) {
        const rect = c.getBoundingClientRect();
        const plot = this.screenToPlot(e.clientX - rect.left, e.clientY - rect.top);
        if (plot >= 0) this.onPlotClick(plot);
      }
    };
    this._onWheel = e => {
      e.preventDefault();
      if (this.tourActive) {
        this.tourActive = false;
        this.onCameraChange({ tour: false });
      }
      this.flyAnim = null;
      const f = e.deltaY < 0 ? 1.12 : 0.89;
      this.cam.tzoom = clamp(this.cam.tzoom * f, 0.5, 2.1);
    };
    this._onLeave = () => { this.hoverPlot = -1; };

    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onUp);
    c.addEventListener('pointerleave', this._onLeave);
    c.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _unbindEvents() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onUp);
    c.removeEventListener('pointerleave', this._onLeave);
    c.removeEventListener('wheel', this._onWheel);
  }

  _resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const r = parent.getBoundingClientRect();
    this.w = Math.max(300, Math.floor(r.width));
    this.h = Math.max(320, Math.floor(r.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
  }

  // ───────── Время суток ─────────

  getDayPhase() {
    if (this.timeMode !== 'auto') return this.timeMode;
    const hr = new Date().getHours();
    if (hr >= 6 && hr < 10) return 'morning';
    if (hr >= 10 && hr < 18) return 'day';
    if (hr >= 18 && hr < 21) return 'sunset';
    return 'night';
  }

  // ───────── Главный цикл рендера ─────────

  _loop(now) {
    if (this._destroyed) return;
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this._t += dt;

    this._update(dt, now);
    this._draw();
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _update(dt, now) {
    // 1. Обновление камеры (пролёт / тур / плавный lerp)
    if (this.flyAnim) {
      const p = clamp((now - this.flyAnim.t0) / this.flyAnim.dur, 0, 1);
      const e = easeInOutCubic(p);
      this.cam.x = lerp(this.flyAnim.sx, this.flyAnim.ex, e);
      this.cam.y = lerp(this.flyAnim.sy, this.flyAnim.ey, e) + (this.flyAnim.arcY || 0) * Math.sin(p * Math.PI);
      this.cam.zoom = lerp(this.flyAnim.sz, this.flyAnim.ez, e);
      this.cam.tx = this.cam.x;
      this.cam.ty = this.cam.y;
      this.cam.tzoom = this.cam.zoom;
      if (p >= 1) this.flyAnim = null;
    } else if (this.tourActive) {
      this.tourTime += dt * 0.28;
      const fz = this.fitZoom();
      this.cam.tx = Math.sin(this.tourTime) * 175;
      this.cam.ty = Math.sin(this.tourTime * 2) * 68 - 10;
      this.cam.tzoom = fz * (0.86 + Math.sin(this.tourTime * 1.3 + 0.5) * 0.24);
      this.cam.x = lerp(this.cam.x, this.cam.tx, Math.min(1, dt * 3.5));
      this.cam.y = lerp(this.cam.y, this.cam.ty, Math.min(1, dt * 3.5));
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, Math.min(1, dt * 3.5));
    } else {
      const k = Math.min(1, dt * 10);
      this.cam.x = lerp(this.cam.x, this.cam.tx, k);
      this.cam.y = lerp(this.cam.y, this.cam.ty, k);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, k);
    }

    // 2. Облака
    const windSp = (this.state && this.state.weather && this.state.weather.type === 'breeze') ? 2.1 : 1.0;
    for (const cl of this.clouds) {
      cl.x += cl.sp * windSp * dt;
      if (cl.x > 820) cl.x = -820;
    }

    // 3. Дым из трубы амбара
    if (Math.random() < dt * 3.2) {
      this.smoke.push({ x: -242, y: -158, r: 5, a: 0.55, vx: 8 + Math.random() * 8, vy: -18 - Math.random() * 10 });
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.r += 7 * dt;
      s.a -= 0.22 * dt;
      if (s.a <= 0) this.smoke.splice(i, 1);
    }

    // 4. Частицы
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life >= p.maxLife) this.particles.splice(i, 1);
    }

    // 5. Всплывающие надписи
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt;
      fl.y -= 28 * dt;
      if (fl.life >= fl.maxLife) this.floats.splice(i, 1);
    }

    // 6. Дождь и падающие звёзды
    const wType = (this.state && this.state.weather && this.state.weather.type) || 'sunny';
    if (wType === 'rain') {
      for (const r of this.rain) {
        r.x -= r.sp * 0.22 * dt;
        r.y += r.sp * dt;
        if (r.y > this.h + 20) { r.y = -20; r.x = Math.random() * (this.w + 200); }
      }
    }
    if ((wType === 'starfall' || this.getDayPhase() === 'night') && Math.random() < dt * (wType === 'starfall' ? 1.8 : 0.25)) {
      this.shootingStars.push({
        x: Math.random() * this.w * 0.9 + 80,
        y: Math.random() * this.h * 0.25,
        vx: -380 - Math.random() * 160,
        vy: 150 + Math.random() * 90,
        life: 0, maxLife: 0.75,
      });
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const s = this.shootingStars[i];
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life >= s.maxLife) this.shootingStars.splice(i, 1);
    }
  }

  _draw() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const phase = this.getDayPhase();
    const wType = (this.state && this.state.weather && this.state.weather.type) || 'sunny';
    const isNight = phase === 'night';
    const isSunset = phase === 'sunset';

    // 1. Фон: живое озеро / небо
    this._drawWaterBackground(ctx, phase);

    // 2. Мировые координаты (камера)
    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // 3. Остров долины (земляной срез + сочный луг + тропинки + причал)
    this._drawIsland(ctx, phase);

    // 4. Дальние постройки и декор (амбар, мельница, колодец, дальние деревья)
    this._drawBarn(ctx, isNight, isSunset);
    this._drawWindmill(ctx, isNight);
    this._drawWell(ctx);
    this._drawTree(ctx, -355, -35, 1.05, 'apple');
    this._drawTree(ctx, -305, -90, 0.9, 'pine');
    this._drawTree(ctx, 325, -45, 1.0, 'apple');
    this._drawTree(ctx, 360, 15, 0.88, 'pine');
    this._drawTree(ctx, 20, -215, 0.92, 'pine');
    this._drawLantern(ctx, -185, -55, isNight || isSunset);
    this._drawLantern(ctx, 195, -55, isNight || isSunset);

    // 5. Грядки 6×6 (в правильном изометрическом порядке глубины)
    this._drawPlots(ctx, isNight);

    // 6. Ближний декор (причал, лодка, табличка владельца, передние деревья, фонарь)
    this._drawDockAndBoat(ctx);
    this._drawSign(ctx);
    this._drawTree(ctx, -300, 130, 0.95, 'pine');
    this._drawTree(ctx, 290, 145, 0.92, 'apple');
    this._drawLantern(ctx, -15, 195, isNight || isSunset);

    // 7. Живые существа (бабочки днём / светлячки ночью) и дым
    this._drawSmoke(ctx);
    if (!isNight && wType !== 'rain') this._drawButterflies(ctx);
    if (isNight || isSunset || wType === 'starfall') this._drawFireflies(ctx);

    // 8. Частицы и всплывающий текст
    this._drawParticles(ctx);

    // 9. Облака (мягкие тени + пушистые облачка)
    this._drawClouds(ctx, phase);

    ctx.restore();

    // 10. Атмосферный фильтр времени суток и погоды
    this._drawAtmosphere(ctx, phase, wType);

    // 11. Тултип наведённой грядки
    if (this.hoverPlot >= 0 && this.state && this.state.farm) {
      this._drawPlotTooltip(ctx, this.hoverPlot);
    }

    ctx.restore();
  }

  _drawWaterBackground(ctx, phase) {
    const grad = ctx.createLinearGradient(0, 0, 0, this.h);
    if (phase === 'night') {
      grad.addColorStop(0, '#0b1630');
      grad.addColorStop(0.5, '#13284d');
      grad.addColorStop(1, '#0e1f3d');
    } else if (phase === 'sunset') {
      grad.addColorStop(0, '#3b2454');
      grad.addColorStop(0.45, '#7c3f58');
      grad.addColorStop(1, '#31537a');
    } else if (phase === 'morning') {
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(0.55, '#0ea5e9');
      grad.addColorStop(1, '#0284c7');
    } else {
      grad.addColorStop(0, '#1ea7e1');
      grad.addColorStop(0.5, '#0e8ec9');
      grad.addColorStop(1, '#0b71a8');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.w, this.h);

    // Анимированная рябь на воде
    ctx.save();
    ctx.strokeStyle = phase === 'night' ? 'rgba(148,197,255,0.12)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) {
      const y = ((i * 53 + this._t * 6) % (this.h + 40)) - 20;
      const x = ((i * 197 + Math.sin(this._t * 0.7 + i) * 35) % (this.w + 120)) - 60;
      const len = 36 + (i % 4) * 18;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len * 0.5, y - 3, x + len, y);
      ctx.stroke();
    }
    ctx.restore();

    // Звёзды в отражении ночью
    if (phase === 'night') {
      ctx.save();
      for (const s of this.stars) {
        const tw = 0.4 + 0.6 * Math.sin(this._t * 2.1 + s.p);
        ctx.fillStyle = `rgba(224,242,254,${(tw * 0.6).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * this.w, s.y * this.h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawIsland(ctx, phase) {
    // Тень острова в воде
    ctx.save();
    ctx.fillStyle = 'rgba(2, 24, 48, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 56, 465, 255, 0, 0, Math.PI * 2);
    ctx.fill();

    // Волновая пенка у берега
    const foamPulse = Math.sin(this._t * 2.2) * 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 46, 456 + foamPulse, 246 + foamPulse * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Объёмный земляной борт острова (3D глубина)
    const cliffGrad = ctx.createLinearGradient(0, 30, 0, 290);
    cliffGrad.addColorStop(0, '#8b5a2b');
    cliffGrad.addColorStop(0.5, '#6b4220');
    cliffGrad.addColorStop(1, '#4a2c14');
    ctx.fillStyle = cliffGrad;
    ctx.beginPath();
    ctx.ellipse(0, 42, 442, 236, 0, 0, Math.PI * 2);
    ctx.fill();

    // Песчаный бережок
    ctx.fillStyle = '#e6c98a';
    ctx.beginPath();
    ctx.ellipse(0, 22, 438, 228, 0, 0, Math.PI * 2);
    ctx.fill();

    // Основной зелёный луг долины
    const grassGrad = ctx.createRadialGradient(-60, -30, 40, 0, 12, 430);
    if (phase === 'night') {
      grassGrad.addColorStop(0, '#2e6b3e');
      grassGrad.addColorStop(0.7, '#225432');
      grassGrad.addColorStop(1, '#193d25');
    } else if (phase === 'sunset') {
      grassGrad.addColorStop(0, '#6aa84f');
      grassGrad.addColorStop(0.7, '#4c883b');
      grassGrad.addColorStop(1, '#36692d');
    } else {
      grassGrad.addColorStop(0, '#78c850');
      grassGrad.addColorStop(0.65, '#59ad3d');
      grassGrad.addColorStop(1, '#3f8c2f');
    }
    ctx.fillStyle = grassGrad;
    ctx.beginPath();
    ctx.ellipse(0, 10, 426, 218, 0, 0, Math.PI * 2);
    ctx.fill();

    // Подложка под поле 6×6 (аккуратная земляная рамка)
    const top = this.gridToWorld(0, 0);
    const right = this.gridToWorld(GRID, 0);
    const bottom = this.gridToWorld(GRID, GRID);
    const left = this.gridToWorld(0, GRID);
    ctx.fillStyle = 'rgba(42, 74, 24, 0.35)';
    ctx.beginPath();
    ctx.moveTo(top.x, top.y - 10);
    ctx.lineTo(right.x + 18, right.y);
    ctx.lineTo(bottom.x, bottom.y + 12);
    ctx.lineTo(left.x - 18, left.y);
    ctx.closePath();
    ctx.fill();

    // Декоративные камешки тропинки к амбару
    const stones = [[-165, -78], [-190, -90], [-212, -100], [160, -82], [188, -94]];
    ctx.fillStyle = 'rgba(226, 215, 192, 0.65)';
    for (const [sx, sy] of stones) {
      ctx.beginPath();
      ctx.ellipse(sx, sy, 11, 5.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawBarn(ctx, isNight, isSunset) {
    ctx.save();
    ctx.translate(-245, -110);
    const barnLvl = (this.state && this.state.farm && this.state.farm.upgrades && this.state.farm.upgrades.barn) || 1;

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(6, 24, 58, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Левая стена
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.moveTo(-44, 6); ctx.lineTo(4, 26); ctx.lineTo(4, -22); ctx.lineTo(-44, -40);
    ctx.closePath();
    ctx.fill();

    // Правая (фронтон) стена
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(4, 26); ctx.lineTo(46, 8); ctx.lineTo(46, -34); ctx.lineTo(25, -56); ctx.lineTo(4, -22);
    ctx.closePath();
    ctx.fill();

    // Белые ворота амбара с крестом
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.moveTo(14, 21); ctx.lineTo(36, 12); ctx.lineTo(36, -12); ctx.lineTo(14, -3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(14, 21); ctx.lineTo(36, -12);
    ctx.moveTo(36, 12); ctx.lineTo(14, -3);
    ctx.stroke();

    // Окно на чердаке (светится ночью!)
    ctx.fillStyle = (isNight || isSunset) ? '#fde047' : '#bae6fd';
    ctx.beginPath();
    ctx.arc(25, -30, 6.5, 0, Math.PI * 2);
    ctx.fill();
    if (isNight || isSunset) {
      const g = ctx.createRadialGradient(25, -30, 2, 25, -30, 28);
      g.addColorStop(0, 'rgba(253,224,71,0.55)');
      g.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(25, -30, 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Дымоход
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-10, -68, 12, 24);

    // Крыша (скат)
    ctx.fillStyle = barnLvl >= 3 ? '#f59e0b' : '#7c2d12';
    ctx.beginPath();
    ctx.moveTo(-50, -38); ctx.lineTo(-22, -68); ctx.lineTo(28, -58); ctx.lineTo(2, -18);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, -18); ctx.lineTo(28, -58); ctx.lineTo(52, -32);
    ctx.stroke();

    // Табличка уровня амбара
    if (barnLvl > 1) {
      ctx.fillStyle = 'rgba(15,23,42,0.72)';
      ctx.beginPath();
      ctx.roundRect(-24, -84, 48, 16, 6);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★ Ур.' + barnLvl, 0, -72);
    }
    ctx.restore();
  }

  _drawWindmill(ctx, isNight) {
    ctx.save();
    ctx.translate(235, -108);
    const millLvl = (this.state && this.state.farm && this.state.farm.upgrades && this.state.farm.upgrades.windmill) || 1;
    const wType = (this.state && this.state.weather && this.state.weather.type) || 'sunny';
    const spinSpeed = (0.75 + millLvl * 0.22) * (wType === 'breeze' ? 1.8 : 1.0);

    // Тень
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(4, 22, 34, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Башня мельницы
    const grad = ctx.createLinearGradient(-22, 0, 22, 0);
    grad.addColorStop(0, '#e7e5e4');
    grad.addColorStop(0.6, '#d6d3d1');
    grad.addColorStop(1, '#a8a29e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-22, 20); ctx.lineTo(22, 20); ctx.lineTo(13, -48); ctx.lineTo(-13, -48);
    ctx.closePath();
    ctx.fill();

    // Дверца и окошко
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.roundRect(-7, 2, 14, 18, [6, 6, 0, 0]);
    ctx.fill();
    ctx.fillStyle = isNight ? '#fde047' : '#38bdf8';
    ctx.fillRect(-5, -24, 10, 10);

    // Коническая крыша
    ctx.fillStyle = '#0369a1';
    ctx.beginPath();
    ctx.moveTo(-18, -46); ctx.lineTo(0, -74); ctx.lineTo(18, -46);
    ctx.closePath();
    ctx.fill();

    // Вращающиеся лопасти
    ctx.save();
    ctx.translate(0, -42);
    ctx.rotate(this._t * spinSpeed);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, -48);
      ctx.stroke();
      ctx.fillStyle = 'rgba(254, 249, 195, 0.92)';
      ctx.fillRect(2, -46, 13, 34);
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1;
      ctx.strokeRect(2, -46, 13, 34);
    }
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  _drawWell(ctx) {
    ctx.save();
    ctx.translate(152, -132);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 18, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // Каменное основание
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.ellipse(0, 4, 15, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-15, -6, 30, 10);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(0, -6, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Стойки и крыша
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-12, -6); ctx.lineTo(-12, -24);
    ctx.moveTo(12, -6); ctx.lineTo(12, -24);
    ctx.stroke();
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.moveTo(-18, -22); ctx.lineTo(0, -35); ctx.lineTo(18, -22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawTree(ctx, x, y, scale, kind) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const sway = Math.sin(this._t * 1.6 + x * 0.03) * 2.5;

    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(2, 6, 22, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ствол
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-5, -22, 10, 26);

    if (kind === 'pine') {
      const layers = [[-22, 26, '#166534'], [-36, 22, '#15803d'], [-48, 16, '#22c55e']];
      for (const [ly, w, col] of layers) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sway * 0.7, ly - 20);
        ctx.lineTo(-w + sway * 0.2, ly + 8);
        ctx.lineTo(w + sway * 0.2, ly + 8);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // Пушистая яблоня
      ctx.fillStyle = '#15803d';
      ctx.beginPath(); ctx.arc(-11 + sway, -32, 18, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(12 + sway, -30, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath(); ctx.arc(sway, -44, 20, 0, Math.PI * 2); ctx.fill();
      // Яблочки
      ctx.fillStyle = '#ef4444';
      [[-10, -34], [8, -42], [14, -26], [-2, -26]].forEach(([ax, ay]) => {
        ctx.beginPath(); ctx.arc(ax + sway, ay, 3.2, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.restore();
  }

  _drawLantern(ctx, x, y, lit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -28); ctx.stroke();
    ctx.fillStyle = lit ? '#fde047' : '#cbd5e1';
    ctx.beginPath(); ctx.arc(0, -31, 4.5, 0, Math.PI * 2); ctx.fill();
    if (lit) {
      const g = ctx.createRadialGradient(0, -31, 2, 0, -31, 44);
      g.addColorStop(0, 'rgba(253, 224, 71, 0.55)');
      g.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, -31, 44, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawDockAndBoat(ctx) {
    ctx.save();
    ctx.translate(-340, 178);
    // Дощатый причал
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(44, -18); ctx.lineTo(28, 32); ctx.lineTo(-18, 48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 6; i++) {
      const f = i / 6;
      ctx.beginPath();
      ctx.moveTo(lerp(0, -18, f), lerp(0, 48, f));
      ctx.lineTo(lerp(44, 28, f), lerp(-18, 32, f));
      ctx.stroke();
    }
    // Покачивающаяся лодочка
    const bob = Math.sin(this._t * 2.1) * 3;
    ctx.translate(-42, 48 + bob);
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 10, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(0, -2, 18, 6, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawSign(ctx) {
    const nick = (this.state && this.state.owner && this.state.owner.nick) || 'Фермер';
    ctx.save();
    ctx.translate(-145, 162);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3, -10, 6, 22);
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-52, -32, 104, 24, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fffbeb';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🌾 ' + (nick.length > 13 ? nick.slice(0, 12) + '…' : nick), 0, -16);
    ctx.restore();
  }

  // ───────── Грядки и 10 культур ─────────

  _getWaterPreviewSet() {
    const set = new Set();
    if (this.hoverPlot < 0 || !this.state || !this.state.farm) return set;
    if (this.tool !== 'water') return set;
    const wLvl = (this.state.farm.upgrades && this.state.farm.upgrades.watering) || 1;
    const cx = this.hoverPlot % GRID;
    const cy = Math.floor(this.hoverPlot / GRID);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (wLvl === 1 && (dx !== 0 || dy !== 0)) continue;
        if (wLvl === 2 && Math.abs(dx) + Math.abs(dy) > 1) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID) set.add(ny * GRID + nx);
      }
    }
    return set;
  }

  _drawPlots(ctx, isNight) {
    const plots = (this.state && this.state.farm && this.state.farm.plots) || [];
    const now = this.serverNow();
    const waterSet = this._getWaterPreviewSet();

    for (let gy = 0; gy < GRID; gy++) {
      for (let gx = 0; gx < GRID; gx++) {
        const idx = gy * GRID + gx;
        const p = plots[idx] || { unlocked: false };
        const top = this.gridToWorld(gx, gy);
        const right = this.gridToWorld(gx + 1, gy);
        const bottom = this.gridToWorld(gx + 1, gy + 1);
        const left = this.gridToWorld(gx, gy + 1);
        const cx = (top.x + bottom.x) / 2;
        const cy = (top.y + bottom.y) / 2;

        const isHover = idx === this.hoverPlot || waterSet.has(idx);

        // 1. Базовая плитка
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(top.x, top.y + 1);
        ctx.lineTo(right.x - 1, right.y);
        ctx.lineTo(bottom.x, bottom.y - 1);
        ctx.lineTo(left.x + 1, left.y);
        ctx.closePath();

        if (!p.unlocked) {
          ctx.fillStyle = isHover ? 'rgba(134, 239, 172, 0.36)' : 'rgba(54, 114, 42, 0.38)';
          ctx.fill();
          ctx.strokeStyle = isHover ? 'rgba(254, 240, 138, 0.85)' : 'rgba(255,255,255,0.14)';
          ctx.lineWidth = isHover ? 2 : 1;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          // Иконка замка на закрытом участке
          if (isHover || (gx + gy) % 2 === 0) {
            ctx.fillStyle = isHover ? '#fef08a' : 'rgba(255,255,255,0.45)';
            ctx.font = (isHover ? 'bold 12px' : '11px') + ' system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(isHover ? '🔓 ' + (this.state ? this.state.unlockPrice : '') : '🔒', cx, cy + 4);
          }
          ctx.restore();
          continue;
        }

        // Открытая грядка (3D бортик + земля)
        const soilTop = p.watered ? '#52341c' : '#8a5a32';
        const soilEdge = p.watered ? '#3b2412' : '#633d1f';
        ctx.fillStyle = soilTop;
        ctx.fill();
        ctx.strokeStyle = isHover ? '#fde047' : soilEdge;
        ctx.lineWidth = isHover ? 2.4 : 1.2;
        ctx.stroke();

        // Борозды на вспаханной земле
        ctx.strokeStyle = p.watered ? 'rgba(30, 16, 6, 0.45)' : 'rgba(92, 54, 24, 0.4)';
        ctx.lineWidth = 1.6;
        for (let f = -1; f <= 1; f++) {
          ctx.beginPath();
          ctx.moveTo(cx - 18 + f * 9, cy - 3 + f * 4.5);
          ctx.lineTo(cx + 12 + f * 9, cy - 15 + f * 4.5);
          ctx.stroke();
        }

        // Золотистый ореол удобрения
        if (p.fertilized) {
          ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
          ctx.fill();
        }

        // Капелька влаги
        if (p.watered && p.crop) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.beginPath();
          ctx.arc(cx + 22, cy + 4, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Растение (если посажено)
        if (p.crop) {
          const progress = p.duration > 0 ? clamp((now - p.plantedAt) / p.duration, 0, 1) : 1;
          const ready = progress >= 1;
          this._drawCrop(ctx, cx, cy, p.crop, progress, idx, isNight);

          if (ready) {
            // Мерцающее золотое сияние готовности
            const pulse = 0.55 + 0.45 * Math.sin(this._t * 4.2 + idx);
            ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 * pulse).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(cx, cy - 16, 18 + pulse * 5, 0, Math.PI * 2);
            ctx.fill();
            // Прыгающий бейдж сбора
            const bob = Math.sin(this._t * 5 + idx) * 3;
            ctx.fillStyle = '#fef08a';
            ctx.font = 'bold 13px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('✨', cx + 16, cy - 26 + bob);
          } else {
            // Мини-полоска прогресса под растением
            const bw = 34;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
            ctx.fillRect(cx - bw / 2, cy + 9, bw, 4);
            ctx.fillStyle = p.watered ? '#38bdf8' : '#4ade80';
            ctx.fillRect(cx - bw / 2, cy + 9, bw * progress, 4);
          }
        }
        ctx.restore();
      }
    }
  }

  _drawCrop(ctx, cx, cy, cropId, progress, seed, isNight) {
    ctx.save();
    ctx.translate(cx, cy - 2);
    const sway = Math.sin(this._t * 2.4 + seed * 0.9) * (1.2 + progress * 2.4);

    // Стадия 0: семена
    if (progress < 0.18) {
      ctx.fillStyle = '#fde68a';
      [[-8, 0], [0, -3], [8, 1], [-3, 3]].forEach(([dx, dy]) => {
        ctx.beginPath(); ctx.ellipse(dx, dy, 2.5, 1.5, 0.3, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
      return;
    }

    // Стадия 1: росток
    if (progress < 0.42) {
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(0, 2); ctx.quadraticCurveTo(sway * 0.5, -8, sway, -12); ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath(); ctx.ellipse(-5 + sway * 0.6, -9, 6, 3, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(5 + sway * 0.6, -10, 6, 3, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      return;
    }

    // Стадия 2..4: уникальная графика каждой культуры
    const s = 0.62 + progress * 0.48;
    const ripe = progress >= 0.88;
    ctx.scale(s, s);

    switch (cropId) {
      case 'carrot': {
        // Оранжевые носики из земли + пышная зелёная ботва
        [[-10, 2], [2, -2], [11, 3]].forEach(([dx, dy]) => {
          ctx.fillStyle = ripe ? '#f97316' : '#fb923c';
          ctx.beginPath(); ctx.ellipse(dx, dy, 5.5, 4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#16a34a';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(dx, dy - 2); ctx.lineTo(dx - 4 + sway, dy - 16);
          ctx.moveTo(dx, dy - 2); ctx.lineTo(dx + sway, dy - 19);
          ctx.moveTo(dx, dy - 2); ctx.lineTo(dx + 4 + sway, dy - 15);
          ctx.stroke();
        });
        break;
      }
      case 'strawberry': {
        ctx.fillStyle = '#15803d';
        ctx.beginPath(); ctx.ellipse(sway * 0.3, -6, 18, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath(); ctx.ellipse(sway * 0.4, -10, 14, 8, 0, 0, Math.PI * 2); ctx.fill();
        const col = ripe ? '#ef4444' : '#ffffff';
        [[-9, -6], [0, -12], [9, -5], [-3, -3], [6, -10]].forEach(([dx, dy]) => {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(dx + sway * 0.4, dy, ripe ? 4 : 2.8, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }
      case 'wheat': {
        for (let i = -2; i <= 2; i++) {
          const bx = i * 6.5;
          ctx.strokeStyle = ripe ? '#ca8a04' : '#65a30d';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(bx, 3);
          ctx.quadraticCurveTo(bx + sway * 0.7, -14, bx + sway * 1.4, -27);
          ctx.stroke();
          ctx.fillStyle = ripe ? '#facc15' : '#84cc16';
          ctx.beginPath();
          ctx.ellipse(bx + sway * 1.4, -26, 3.4, 7.5, 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'tomato': {
        ctx.fillStyle = '#166534';
        ctx.beginPath(); ctx.arc(-6 + sway * 0.4, -12, 11, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(7 + sway * 0.4, -11, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath(); ctx.arc(sway * 0.5, -18, 11, 0, Math.PI * 2); ctx.fill();
        [[-8, -10], [6, -9], [0, -18], [-2, -7]].forEach(([dx, dy]) => {
          ctx.fillStyle = ripe ? '#dc2626' : '#84cc16';
          ctx.beginPath(); ctx.arc(dx + sway * 0.5, dy, 4.8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath(); ctx.arc(dx - 1.5 + sway * 0.5, dy - 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }
      case 'corn': {
        [-8, 0, 8].forEach((bx, i) => {
          const h = i === 1 ? 34 : 28;
          ctx.strokeStyle = '#15803d';
          ctx.lineWidth = 3.2;
          ctx.beginPath(); ctx.moveTo(bx, 3); ctx.lineTo(bx + sway, -h); ctx.stroke();
          ctx.fillStyle = ripe ? '#facc15' : '#a3e635';
          ctx.beginPath(); ctx.ellipse(bx + sway * 0.6 + 3, -h * 0.55, 4.2, 8.5, 0.3, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }
      case 'sunflower': {
        ctx.strokeStyle = '#15803d';
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(0, 3); ctx.quadraticCurveTo(sway * 0.5, -15, sway, -30); ctx.stroke();
        // Лепестки
        ctx.save();
        ctx.translate(sway, -31);
        ctx.fillStyle = ripe ? '#facc15' : '#fde047';
        for (let a = 0; a < 10; a++) {
          ctx.rotate((Math.PI * 2) / 10);
          ctx.beginPath(); ctx.ellipse(0, -10, 3.6, 6.8, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#451a03';
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        break;
      }
      case 'pumpkin': {
        // Листья плети
        ctx.fillStyle = '#15803d';
        ctx.beginPath(); ctx.ellipse(-12, -2, 10, 6, -0.3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(13, -1, 10, 6, 0.3, 0, Math.PI * 2); ctx.fill();
        // Тыква
        ctx.fillStyle = ripe ? '#ea580c' : '#65a30d';
        ctx.beginPath(); ctx.ellipse(-5, -8, 9, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(5, -8, 9, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ripe ? '#f97316' : '#84cc16';
        ctx.beginPath(); ctx.ellipse(0, -8, 8.5, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#166534';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, -18); ctx.quadraticCurveTo(3, -24, 7, -23); ctx.stroke();
        break;
      }
      case 'grape': {
        // Шпалера
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-12, 3); ctx.lineTo(-12, -26);
        ctx.moveTo(12, 3); ctx.lineTo(12, -26);
        ctx.moveTo(-14, -22); ctx.lineTo(14, -22);
        ctx.stroke();
        ctx.fillStyle = '#16a34a';
        ctx.beginPath(); ctx.ellipse(sway * 0.3, -22, 17, 7, 0, 0, Math.PI * 2); ctx.fill();
        // Грозди
        ctx.fillStyle = ripe ? '#9333ea' : '#a3e635';
        [[-6, -15], [-3, -11], [-9, -11], [-6, -7], [7, -15], [10, -11], [4, -11], [7, -7]].forEach(([gx, gy]) => {
          ctx.beginPath(); ctx.arc(gx + sway * 0.3, gy, 3.2, 0, Math.PI * 2); ctx.fill();
        });
        break;
      }
      case 'watermelon': {
        ctx.fillStyle = '#15803d';
        ctx.beginPath(); ctx.ellipse(-11, -2, 10, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#166534';
        ctx.beginPath(); ctx.ellipse(1, -9, 15, 11, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2.2;
        [-7, 0, 7].forEach(dx => {
          ctx.beginPath(); ctx.moveTo(dx, -19); ctx.quadraticCurveTo(dx + 2, -9, dx, 1); ctx.stroke();
        });
        break;
      }
      case 'moonflower': {
        // Биолюминесцентный кристальный цветок!
        if (isNight || ripe) {
          const glow = ctx.createRadialGradient(sway, -22, 2, sway, -22, 34);
          glow.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
          glow.addColorStop(0.5, 'rgba(192, 132, 252, 0.32)');
          glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(sway, -22, 34, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = '#0ea5e9';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, 3); ctx.quadraticCurveTo(sway * 0.5, -12, sway, -23); ctx.stroke();
        ctx.save();
        ctx.translate(sway, -24);
        for (let a = 0; a < 6; a++) {
          ctx.rotate(Math.PI / 3);
          ctx.fillStyle = a % 2 === 0 ? '#38bdf8' : '#c084fc';
          ctx.beginPath(); ctx.ellipse(0, -8, 3.8, 8.5, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        break;
      }
      default: {
        ctx.fillStyle = '#22c55e';
        ctx.beginPath(); ctx.arc(sway, -12, 10, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawSmoke(ctx) {
    ctx.save();
    for (const s of this.smoke) {
      ctx.fillStyle = `rgba(241, 245, 249, ${Math.max(0, s.a).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawButterflies(ctx) {
    ctx.save();
    for (const b of this.butterflies) {
      const a = b.a + this._t * b.sp;
      const x = b.cx + Math.cos(a) * b.r;
      const y = b.cy + Math.sin(a * 1.4) * b.r * 0.45 - 26;
      const flap = Math.abs(Math.sin(this._t * 14 + b.a));
      ctx.fillStyle = b.col;
      ctx.beginPath(); ctx.ellipse(x - 3, y, 4.5 * flap + 1, 3, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + 3, y, 4.5 * flap + 1, 3, 0.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawFireflies(ctx) {
    ctx.save();
    for (const f of this.fireflies) {
      const x = f.x + Math.sin(this._t * f.sp + f.p) * 24;
      const y = f.y + Math.cos(this._t * f.sp * 0.8 + f.p) * 14;
      const a = 0.25 + 0.75 * Math.abs(Math.sin(this._t * 2.5 + f.p));
      const g = ctx.createRadialGradient(x, y, 0.5, x, y, 10);
      g.addColorStop(0, `rgba(254, 240, 138, ${a.toFixed(2)})`);
      g.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawClouds(ctx, phase) {
    ctx.save();
    const alpha = phase === 'night' ? 0.14 : phase === 'sunset' ? 0.34 : 0.42;
    for (const cl of this.clouds) {
      ctx.save();
      ctx.translate(cl.x, cl.y);
      ctx.scale(cl.s, cl.s);
      ctx.fillStyle = phase === 'sunset' ? `rgba(254, 215, 170, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.arc(24, -6, 22, 0, Math.PI * 2);
      ctx.arc(46, 2, 18, 0, Math.PI * 2);
      ctx.arc(-22, 4, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    ctx.save();
    for (const p of this.particles) {
      const a = 1 - p.life / p.maxLife;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const fl of this.floats) {
      const a = 1 - Math.pow(fl.life / fl.maxLife, 2);
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.font = (fl.big ? 'bold 18px' : 'bold 13px') + ' system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.restore();
  }

  _drawAtmosphere(ctx, phase, wType) {
    ctx.save();
    if (phase === 'sunset') {
      const g = ctx.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, 'rgba(251, 146, 60, 0.16)');
      g.addColorStop(1, 'rgba(139, 92, 246, 0.14)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    } else if (phase === 'morning') {
      const g = ctx.createLinearGradient(0, 0, this.w, this.h);
      g.addColorStop(0, 'rgba(254, 240, 138, 0.12)');
      g.addColorStop(1, 'rgba(56, 189, 248, 0.05)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    } else if (phase === 'night') {
      ctx.fillStyle = 'rgba(10, 20, 48, 0.24)';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    if (wType === 'rain') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const r of this.rain) {
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - 4, r.y + r.l);
      }
      ctx.stroke();
    }

    // Падающие звёзды
    for (const s of this.shootingStars) {
      const a = 1 - s.life / s.maxLife;
      ctx.strokeStyle = `rgba(254, 249, 195, ${a.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.09, s.y - s.vy * 0.09);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPlotTooltip(ctx, idx) {
    const p = this.state.farm.plots[idx];
    if (!p) return;
    const pt = this.plotCenter(idx);
    const sx = (pt.x - this.cam.x) * this.cam.zoom + this.w / 2;
    const sy = (pt.y - this.cam.y) * this.cam.zoom + this.h / 2 - 42 * this.cam.zoom;

    let line1 = '', line2 = '';
    if (!p.unlocked) {
      line1 = '🔒 Закрытый участок';
      line2 = 'Нажмите, чтобы купить за ' + this.state.unlockPrice + ' 🪙';
    } else if (!p.crop) {
      const c = (this.state.crops || []).find(x => x.id === this.selectedCrop);
      line1 = '🌱 Свободная грядка';
      line2 = c ? `Посадить: ${c.emoji} ${c.name} (${c.seedCost} 🪙)` : 'Выберите семена';
    } else {
      const c = (this.state.crops || []).find(x => x.id === p.crop);
      const rem = Math.max(0, Math.ceil((p.plantedAt + p.duration) - this.serverNow()));
      line1 = (c ? c.emoji + ' ' + c.name : p.crop) + (p.watered ? ' 💧' : '') + (p.fertilized ? ' ✨' : '');
      if (rem <= 0) {
        line2 = 'Готово! Нажмите для сбора 🧺';
      } else {
        const m = Math.floor(rem / 60), s = rem % 60;
        line2 = `Осталось: ${m > 0 ? m + 'м ' : ''}${s}с` + (!p.watered ? ' · можно полить' : '');
      }
    }

    ctx.save();
    ctx.font = 'bold 12px system-ui, sans-serif';
    const w1 = ctx.measureText(line1).width;
    ctx.font = '11px system-ui, sans-serif';
    const w2 = ctx.measureText(line2).width;
    const bw = Math.max(w1, w2) + 22;
    const bh = 40;
    const bx = clamp(sx - bw / 2, 10, this.w - bw - 10);
    const by = clamp(sy - bh, 10, this.h - bh - 10);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(line1, bx + bw / 2, by + 16);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(line2, bx + bw / 2, by + 32);
    ctx.restore();
  }
}
