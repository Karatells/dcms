// 2.5D Изометрический движок «Город DCMS» v2.0 (остров 44×44, рельеф, терраформинг,
// миссии А→Б, GPS-маяки, мини-карта, виртуальный джойстик, 10 зданий + высотки + колесо обозрения).
const MAP = 44;
const TW = 64;
const TH = 32;

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

export const MUNICIPAL = [
  { id: 'hall',   x: 19, y: 17, w: 2, h: 2, name: 'Мэрия и Работа', emoji: '🏛️', wall: '#e2e8f0', roof: '#1d4ed8', height: 56, floors: 4 },
  { id: 'cafe',   x: 24, y: 17, w: 2, h: 2, name: 'Кафе «Уют»',     emoji: '☕', wall: '#fef3c7', roof: '#d97706', height: 34, floors: 2 },
  { id: 'uni',    x: 15, y: 11, w: 2, h: 2, name: 'Университет',    emoji: '🎓', wall: '#ede9fe', roof: '#6d28d9', height: 50, floors: 3 },
  { id: 'shop',   x: 13, y: 21, w: 2, h: 2, name: 'Авто и Стиль',   emoji: '🛍️', wall: '#fce7f3', roof: '#db2777', height: 42, floors: 3 },
  { id: 'bank',   x: 24, y: 23, w: 2, h: 2, name: 'Центр. Банк',    emoji: '🏦', wall: '#f1f5f9', roof: '#0f766e', height: 64, floors: 5 },
  { id: 'clinic', x: 19, y: 24, w: 2, h: 2, name: 'Клиника',        emoji: '🏥', wall: '#ffffff', roof: '#dc2626', height: 44, floors: 3 },
  { id: 'gas',    x: 11, y: 27, w: 2, h: 2, name: 'АЗС DCMS Oil',   emoji: '⛽', wall: '#fef08a', roof: '#ea580c', height: 28, floors: 1 },
  { id: 'port',   x: 32, y: 29, w: 2, h: 2, name: 'Порт и Склад',   emoji: '🏭', wall: '#cbd5e1', roof: '#475569', height: 38, floors: 2 },
  { id: 'pizza',  x: 29, y: 17, w: 2, h: 2, name: 'Пиццерия',       emoji: '🍕', wall: '#ffedd5', roof: '#b91c1c', height: 32, floors: 2 },
  { id: 'park',   x: 29, y: 11, w: 2, h: 2, name: 'Парк и Колесо',  emoji: '🎡', wall: '#dcfce7', roof: '#16a34a', height: 22, floors: 1, ferris: true },
];

// Атмосферные городские кварталы / высотки / маяк (делают мегаполис плотным и живым)
const DECO_BUILDINGS = [
  { x: 15, y: 16, w: 1.6, h: 1.6, height: 68, wall: '#cbd5e1', roof: '#334155', floors: 5 },
  { x: 15, y: 23, w: 1.6, h: 1.6, height: 54, wall: '#e2e8f0', roof: '#475569', floors: 4 },
  { x: 24, y: 14, w: 1.6, h: 1.6, height: 74, wall: '#dbeafe', roof: '#1e3a8a', floors: 6 },
  { x: 29, y: 14, w: 1.6, h: 1.6, height: 58, wall: '#e0e7ff', roof: '#3730a3', floors: 4 },
  { x: 29, y: 27, w: 1.6, h: 1.6, height: 48, wall: '#f1f5f9', roof: '#0f172a', floors: 4 },
  { x: 11, y: 10, w: 1.6, h: 1.6, height: 36, wall: '#fef3c7', roof: '#b45309', floors: 2 },
  { x: 7,  y: 17, w: 1.6, h: 1.6, height: 42, wall: '#e2e8f0', roof: '#64748b', floors: 3 },
  { x: 7,  y: 22, w: 1.6, h: 1.6, height: 38, wall: '#fce7f3', roof: '#9d174d', floors: 3 },
  { x: 16, y: 26, w: 1.6, h: 1.6, height: 46, wall: '#e0f2fe', roof: '#0369a1', floors: 3 },
  { x: 24, y: 26, w: 1.6, h: 1.6, height: 62, wall: '#f8fafc', roof: '#334155', floors: 5 },
  { x: 38, y: 12, w: 1.4, h: 1.4, height: 68, wall: '#ffffff', roof: '#dc2626', floors: 4, lighthouse: true },
];

const BIZ_EMOJI = { house: '🏡', coffee: '☕', bakery: '🥐', barber: '✂️', it: '💻', club: '🎵', mall: '🛍️' };
const VEH_SPEED = { walk: 2.7, bike: 4.5, scooter: 6.5, sedan: 8.6, car: 11.2 };

// Процедурный не-прямоугольный остров с проливом, мостами, горами, холмами и пляжем
export function baseTerrainAt(x, y) {
  if (x < 2 || y < 2 || x >= MAP - 2 || y >= MAP - 2) return 'water';

  // Восточный пролив между главным островом и Островом миллионеров (x = 35..36)
  if (x === 35 || x === 36) {
    if (y === 19 || y === 26) return 'bridge';
    return 'water';
  }

  // Восточный «Остров миллионеров» (x = 37..41, y = 11..28)
  if (x >= 37) {
    const dx = (x - 39) / 3.4;
    const dy = (y - 19.5) / 9.2;
    const d = dx * dx + dy * dy + Math.sin(y * 0.6) * 0.14;
    if (d > 1.02) return 'water';
    if (d > 0.86) return 'sand';
    if (y === 19 || y === 26 || x === 38) return 'road';
    return 'grass';
  }

  // Главный остров (органическая форма полуострова + бухты)
  const cx = (x - 20.5) / 15.2;
  const cy = (y - 19.8) / 14.8;
  const wave = Math.sin(x * 0.35 + y * 0.22) * 0.12 + Math.cos(y * 0.42 - x * 0.18) * 0.08;
  const dist = cx * cx + cy * cy + wave;
  if (dist > 1.06) return 'water';
  if (dist > 0.91 || (y >= 32 && dist > 0.72)) return 'sand';

  // Проспекты и дороги
  if (y === 19 && x >= 7 && x <= 34) return 'road';
  if (y === 26 && x >= 8 && x <= 34) return 'road';
  if (y === 11 && x >= 11 && x <= 32) return 'road';
  if (y === 31 && x >= 12 && x <= 33) return 'road';
  if (x === 12 && y >= 11 && y <= 31) return 'road';
  if (x === 22 && y >= 9 && y <= 31) return 'road';
  if (x === 27 && y >= 11 && y <= 31) return 'road';
  if (x === 31 && y >= 11 && y <= 31) return 'road';

  // Центральная площадь
  if (x >= 19 && x <= 25 && y >= 19 && y <= 23) return 'plaza';

  // Северные горы и зелёные холмы
  if (y <= 6 && dist < 0.85) return 'mountain';
  if (y <= 8 && dist < 0.88) return 'hill';
  if (x <= 7 && y >= 11 && y <= 16 && dist < 0.86) return 'hill';

  // Парковая зона
  if (x >= 28 && x <= 32 && y >= 9 && y <= 13) return 'park';
  return 'grass';
}

export class CityEngine {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onInteract = opts.onInteract || (() => {});
    this.onMoveSync = opts.onMoveSync || (() => {});
    this.onCameraChange = opts.onCameraChange || (() => {});
    this.onNearChange = opts.onNearChange || (() => {});
    this.onTerraform = opts.onTerraform || (() => {});

    this.meUid = opts.meUid || 0;
    this.meNick = opts.meNick || 'Житель';
    this.world = null;
    this.plots = [];
    this.terrainOverrides = {};
    this.terraformBrush = null; // null | 'grass' | 'hill' | 'mountain' | 'water' | 'sand' | 'road' | 'bridge' | 'park' | 'reset'

    this.w = 900;
    this.h = 560;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.player = {
      x: 21.5, y: 20.8,
      tx: 21.5, ty: 20.8,
      moving: false,
      vehicle: 'walk',
      fuel: 100,
      style: { coat: '#6366f1', hat: 'none' },
      walkPhase: 0,
      pendingAction: null,
    };
    this.keys = new Set();
    this.joy = { dx: 0, dy: 0 };
    this.gpsTarget = null; // { x, y, label }
    this._lastSync = 0;
    this._syncDist = 0;
    this._lastNearKey = '';

    this.others = new Map();
    this.bubbles = new Map();

    this.cam = { x: 0, y: 0, zoom: 0.92, tx: 0, ty: 0, tzoom: 0.92 };
    this.follow = true;
    this.tour = false;
    this.tourT = 0;
    this.flyAnim = null;
    this.timeMode = 'auto';

    this.hoverObj = null;
    this.drag = { active: false, moved: false, sx: 0, sy: 0, cx: 0, cy: 0 };
    this.pointers = new Map();
    this.pinchDist = 0;
    this.pinchZoom = 1;

    // 12 машинок трафика по главным проспектам
    const carCols = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#f8fafc', '#06b6d4'];
    this.cars = Array.from({ length: 12 }, (_, i) => {
      const horiz = i % 2 === 0;
      return {
        axis: horiz ? 'x' : 'y',
        lane: horiz ? (i % 4 === 0 ? 19.5 : 26.5) : (i % 4 === 1 ? 12.5 : 22.5),
        min: horiz ? 8 : 11,
        max: horiz ? 34 : 31,
        pos: 12 + (i * 2.3) % 18,
        dir: i % 3 === 0 ? -1 : 1,
        speed: 2.5 + (i % 3) * 0.8,
        col: carCols[i % carCols.length],
      };
    });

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

  terrainAt(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= MAP || iy >= MAP) return 'water';
    const ov = this.terrainOverrides[ix + ',' + iy];
    return ov || baseTerrainAt(ix, iy);
  }

  isWalkable(x, y) {
    const t = this.terrainAt(x, y);
    return t !== 'water' && t !== 'mountain';
  }

  tileElevation(t) {
    if (t === 'mountain') return 26;
    if (t === 'hill') return 10;
    if (t === 'water') return -5;
    if (t === 'bridge') return 3;
    return 0;
  }

  setWorld(data) {
    this.world = data;
    this.plots = (data && data.plots) || [];
    if (data && data.terrain) this.terrainOverrides = data.terrain;
    if (data && data.citizen) {
      this.player.vehicle = data.citizen.vehicle || 'walk';
      this.player.fuel = data.citizen.fuel ?? 100;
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

  applyTerrainPatch(x, y, kind) {
    const key = x + ',' + y;
    if (kind === 'reset') delete this.terrainOverrides[key];
    else this.terrainOverrides[key] = kind;
  }

  setTerraformBrush(kind) { this.terraformBrush = kind; }
  setJoystick(dx, dy) {
    this.joy.dx = dx; this.joy.dy = dy;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      this.follow = true; this.tour = false; this.player.pendingAction = null;
    }
  }
  setGpsTarget(t) { this.gpsTarget = t; }
  teleportTo(x, y) {
    this.player.x = x; this.player.y = y;
    this.player.tx = x; this.player.ty = y;
    this.player.moving = false;
    this.focusPlayer();
  }

  updateOtherPlayer(pos) {
    if (!pos || !pos.uid || pos.uid === this.meUid) return;
    const prev = this.others.get(pos.uid);
    if (prev) {
      prev.tx = pos.x; prev.ty = pos.y;
      prev.vehicle = pos.vehicle || prev.vehicle;
      prev.style = pos.style || prev.style;
      prev.seenAt = Date.now();
    } else {
      this.others.set(pos.uid, { ...pos, tx: pos.x, ty: pos.y, seenAt: Date.now() });
    }
  }

  showBubble(uid, text) { this.bubbles.set(uid, { text, until: performance.now() + 6500 }); }
  spawnFloat(gx, gy, text, col = '#fde047') {
    const pt = this.gridToWorld(gx, gy);
    this.floats.push({ x: pt.x, y: pt.y - 32, text, col, life: 0, max: 1.6 });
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
    return { x: (a + b) / 2 + MAP / 2, y: (b - a) / 2 + MAP / 2 };
  }

  startIntroFlyover() {
    this.tour = false; this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    this.cam.x = p.x - 320; this.cam.y = p.y - 180; this.cam.zoom = 0.42;
    this.flyAnim = { sx: this.cam.x, sy: this.cam.y, sz: 0.42, ex: p.x, ey: p.y - 10, ez: 0.94, t0: performance.now(), dur: 2200 };
  }

  focusPlayer() {
    this.tour = false; this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    this.flyAnim = { sx: this.cam.x, sy: this.cam.y, sz: this.cam.zoom, ex: p.x, ey: p.y - 10, ez: 0.96, t0: performance.now(), dur: 650 };
    this.onCameraChange({ tour: false, follow: true });
  }

  toggleTour() {
    this.tour = !this.tour;
    if (this.tour) { this.follow = false; this.flyAnim = null; this.tourT = 0; }
    else this.focusPlayer();
    this.onCameraChange({ tour: this.tour, follow: this.follow });
    return this.tour;
  }

  zoomBy(f) {
    this.tour = false; this.flyAnim = null;
    this.cam.tzoom = clamp(this.cam.tzoom * f, 0.30, 1.85);
  }

  setTimeMode(m) { this.timeMode = m; }

  getDayPhase() {
    if (this.timeMode !== 'auto') return this.timeMode;
    const hr = new Date().getHours();
    if (hr >= 7 && hr < 18) return 'day';
    if (hr >= 18 && hr < 21) return 'sunset';
    return 'night';
  }

  hitObject(gx, gy) {
    for (const m of MUNICIPAL) {
      if (gx >= m.x - 0.15 && gx <= m.x + m.w + 0.15 && gy >= m.y - 0.15 && gy <= m.y + m.h + 0.15) return { kind: 'municipal', obj: m };
    }
    for (const p of this.plots) {
      if (gx >= p.x - 0.1 && gx <= p.x + 2.1 && gy >= p.y - 0.1 && gy <= p.y + 2.1) return { kind: 'plot', obj: p };
    }
    return null;
  }

  getNearestInteractable() {
    const px = this.player.x, py = this.player.y;
    const m = this.world && this.world.citizen && this.world.citizen.mission;
    if (m) {
      const tgt = m.stage === 'pickup' ? m.from : m.to;
      if (Math.hypot(px - tgt.x, py - tgt.y) <= 4.0) {
        return { kind: 'mission', stage: m.stage, mission: m, label: m.stage === 'pickup' ? `📦 Забрать ${m.item}` : `✅ Доставить ${m.item}` };
      }
    }
    let best = null, bestD = 3.6;
    for (const lm of MUNICIPAL) {
      const d = Math.hypot(px - (lm.x + 1), py - (lm.y + 1.5));
      if (d < bestD) { bestD = d; best = { kind: 'municipal', obj: lm, label: `${lm.emoji} ${lm.name}` }; }
    }
    for (const p of this.plots) {
      const d = Math.hypot(px - (p.x + 1), py - (p.y + 1.5));
      if (d < bestD) { bestD = d; best = { kind: 'plot', obj: p, label: p.ownerUid ? `🏡 ${p.title || 'Участок'}` : `🏷️ Купить (${p.price} DC)` }; }
    }
    return best;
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
        this.cam.tzoom = clamp(this.pinchZoom * (d / this.pinchDist), 0.30, 1.85);
        return;
      }
      if (this.drag.active) {
        const dx = e.clientX - this.drag.sx, dy = e.clientY - this.drag.sy;
        if (Math.hypot(dx, dy) > 8) { this.drag.moved = true; this.follow = false; }
        if (this.drag.moved) {
          this.cam.tx = clamp(this.drag.cx - dx / this.cam.zoom, -1350, 1350);
          this.cam.ty = clamp(this.drag.cy - dy / this.cam.zoom, -760, 760);
        }
      }
    };
    this._onUp = e => {
      const click = this.drag.active && !this.drag.moved && this.pointers.size <= 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.drag.active = false;
      if (!click) return;

      const r = c.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;

      // Клик по мини-карте ставит GPS-метку
      if (this._miniRect && sx >= this._miniRect.x && sx <= this._miniRect.x + this._miniRect.s && sy >= this._miniRect.y && sy <= this._miniRect.y + this._miniRect.s) {
        const mx = ((sx - this._miniRect.x) / this._miniRect.s) * MAP;
        const my = ((sy - this._miniRect.y) / this._miniRect.s) * MAP;
        this.gpsTarget = { x: mx, y: my, label: 'Метка на карте' };
        return;
      }

      const g = this.screenToGrid(sx, sy);
      // Режим терраформирования Мэра
      if (this.terraformBrush) {
        const ix = Math.floor(g.x), iy = Math.floor(g.y);
        if (ix >= 1 && iy >= 1 && ix < MAP - 1 && iy < MAP - 1) {
          this.onTerraform(ix, iy, this.terraformBrush);
        }
        return;
      }

      const hit = this.hitObject(g.x, g.y);
      if (hit) {
        const ex = hit.obj.x + 1.0, ey = hit.obj.y + 2.3;
        if (Math.hypot(this.player.x - ex, this.player.y - ey) < 4.0) {
          this.onInteract(hit);
        } else {
          this.player.tx = clamp(ex, 1, MAP - 1);
          this.player.ty = clamp(ey, 1, MAP - 1);
          this.player.moving = true;
          this.player.pendingAction = hit;
          this.follow = true;
        }
      } else if (this.isWalkable(g.x, g.y)) {
        this.player.tx = clamp(g.x, 1, MAP - 1);
        this.player.ty = clamp(g.y, 1, MAP - 1);
        this.player.moving = true;
        this.player.pendingAction = null;
        this.follow = true;
      }
    };
    this._onWheel = e => {
      e.preventDefault();
      this.tour = false; this.flyAnim = null;
      this.cam.tzoom = clamp(this.cam.tzoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.30, 1.85);
    };
    this._onKeyDown = e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'e' || k === 'у') {
        const near = this.getNearestInteractable();
        if (near) this.onInteract(near);
        return;
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'ц', 'ф', 'ы', 'в'].includes(k)) {
        this.keys.add(k);
        this.follow = true; this.tour = false; this.player.pendingAction = null;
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
    this.h = Math.max(320, Math.floor(r.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
  }

  // ───────── Обновление ─────────

  _loop(now) {
    if (this._destroyed) return;
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this._t += dt;
    this._update(dt, now);
    this._draw(now);
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _tryMove(dx, dy, speed, dt) {
    const step = speed * dt;
    const nx = clamp(this.player.x + dx * step, 1, MAP - 1);
    const ny = clamp(this.player.y + dy * step, 1, MAP - 1);
    if (this.isWalkable(nx, ny)) {
      this._syncDist += Math.hypot(nx - this.player.x, ny - this.player.y);
      this.player.x = nx; this.player.y = ny;
      return true;
    }
    if (this.isWalkable(nx, this.player.y)) {
      this._syncDist += Math.abs(nx - this.player.x);
      this.player.x = nx; return true;
    }
    if (this.isWalkable(this.player.x, ny)) {
      this._syncDist += Math.abs(ny - this.player.y);
      this.player.y = ny; return true;
    }
    return false;
  }

  _update(dt, now) {
    // Если кончился бензин у моторного транспорта — едем со скоростью пешком
    const usesFuel = ['scooter', 'sedan', 'car'].includes(this.player.vehicle);
    let speed = (usesFuel && this.player.fuel <= 0) ? VEH_SPEED.walk : (VEH_SPEED[this.player.vehicle] || 2.7);
    const curTile = this.terrainAt(this.player.x, this.player.y);
    if (curTile === 'road' || curTile === 'bridge') speed *= 1.15; // по дороге быстрее!
    if (curTile === 'sand' || curTile === 'hill') speed *= 0.82;

    // 1. Ввод (клавиатура + мобильный джойстик)
    let vx = 0, vy = 0;
    if (this.keys.has('w') || this.keys.has('arrowup') || this.keys.has('ц')) { vx -= 1; vy -= 1; }
    if (this.keys.has('s') || this.keys.has('arrowdown') || this.keys.has('ы')) { vx += 1; vy += 1; }
    if (this.keys.has('a') || this.keys.has('arrowleft') || this.keys.has('ф')) { vx -= 1; vy += 1; }
    if (this.keys.has('d') || this.keys.has('arrowright') || this.keys.has('в')) { vx += 1; vy -= 1; }
    if (Math.abs(this.joy.dx) > 0.05 || Math.abs(this.joy.dy) > 0.05) {
      // Переводим экранный вектор джойстика (dx, dy) в изометрические (vx, vy)
      vx += this.joy.dx + this.joy.dy;
      vy += this.joy.dy - this.joy.dx;
    }

    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      this._tryMove(vx / len, vy / len, speed, dt);
      this.player.tx = this.player.x; this.player.ty = this.player.y;
      this.player.moving = true;
      this.player.walkPhase += dt * speed * 2.8;
    } else if (this.player.moving) {
      const dx = this.player.tx - this.player.x, dy = this.player.ty - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.16) {
        this.player.moving = false;
        if (this.player.pendingAction) {
          const act = this.player.pendingAction;
          this.player.pendingAction = null;
          this.onInteract(act);
        }
      } else {
        const moved = this._tryMove(dx / dist, dy / dist, speed, dt);
        this.player.walkPhase += dt * speed * 2.8;
        if (!moved) this.player.moving = false;
      }
    }

    // Проверка ближайшего объекта для мобильной кнопки действия
    const near = this.getNearestInteractable();
    const nearKey = near ? (near.kind + ':' + (near.obj ? near.obj.id : near.stage)) : '';
    if (nearKey !== this._lastNearKey) {
      this._lastNearKey = nearKey;
      this.onNearChange(near);
    }

    // Синхронизация координат и топлива на сервер
    if (this.meUid && ((this._syncDist > 0.6 && now - this._lastSync > 900) || now - this._lastSync > 20000)) {
      this._lastSync = now;
      const d = this._syncDist;
      this._syncDist = 0;
      this.onMoveSync(this.player.x, this.player.y, d);
    }

    // Другие игроки
    const nowMs = Date.now();
    for (const [uid, o] of this.others) {
      if (nowMs - (o.seenAt || 0) > 55000) { this.others.delete(uid); continue; }
      o.x = lerp(o.x, o.tx, Math.min(1, dt * 5));
      o.y = lerp(o.y, o.ty, Math.min(1, dt * 5));
    }

    // Трафик
    for (const car of this.cars) {
      car.pos += car.dir * car.speed * dt;
      if (car.pos > car.max) car.pos = car.min;
      if (car.pos < car.min) car.pos = car.max;
    }

    // Камера
    if (this.flyAnim) {
      const p = clamp((now - this.flyAnim.t0) / this.flyAnim.dur, 0, 1);
      const e = easeOut(p);
      this.cam.x = lerp(this.flyAnim.sx, this.flyAnim.ex, e);
      this.cam.y = lerp(this.flyAnim.sy, this.flyAnim.ey, e);
      this.cam.zoom = lerp(this.flyAnim.sz, this.flyAnim.ez, e);
      this.cam.tx = this.cam.x; this.cam.ty = this.cam.y; this.cam.tzoom = this.cam.zoom;
      if (p >= 1) this.flyAnim = null;
    } else if (this.tour) {
      this.tourT += dt * 0.18;
      this.cam.tx = Math.sin(this.tourT) * 520;
      this.cam.ty = Math.sin(this.tourT * 2) * 240;
      this.cam.tzoom = 0.54 + Math.sin(this.tourT * 1.3) * 0.18;
      this.cam.x = lerp(this.cam.x, this.cam.tx, dt * 2.6);
      this.cam.y = lerp(this.cam.y, this.cam.ty, dt * 2.6);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, dt * 2.6);
    } else {
      if (this.follow) {
        const pw = this.gridToWorld(this.player.x, this.player.y);
        this.cam.tx = pw.x; this.cam.ty = pw.y - 12;
      }
      const k = Math.min(1, dt * 7);
      this.cam.x = lerp(this.cam.x, this.cam.tx, k);
      this.cam.y = lerp(this.cam.y, this.cam.ty, k);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, k);
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.life += dt; fl.y -= 28 * dt;
      if (fl.life >= fl.max) this.floats.splice(i, 1);
    }
  }

  // ───────── Рендер ─────────

  _draw(now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const phase = this.getDayPhase();
    const isNight = phase === 'night';
    const isSunset = phase === 'sunset';

    // Анимированный океан на фоне
    ctx.fillStyle = isNight ? '#071429' : isSunset ? '#1e2c4a' : '#0b6ea3';
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // 1. Видимые тайлы рельефа (Frustum culling для стабильных 60 FPS)
    const tl = this.screenToGrid(0, 0);
    const tr = this.screenToGrid(this.w, 0);
    const bl = this.screenToGrid(0, this.h);
    const br = this.screenToGrid(this.w, this.h);
    const minX = Math.max(0, Math.floor(Math.min(tl.x, tr.x, bl.x, br.x)) - 2);
    const maxX = Math.min(MAP - 1, Math.ceil(Math.max(tl.x, tr.x, bl.x, br.x)) + 2);
    const minY = Math.max(0, Math.floor(Math.min(tl.y, tr.y, bl.y, br.y)) - 2);
    const maxY = Math.min(MAP - 1, Math.ceil(Math.max(tl.y, tr.y, bl.y, br.y)) + 2);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = this.terrainAt(x, y);
        if (t === 'water') continue; // вода уже на фоне (рисуем только сушу, мосты, холмы, горы!)
        this._drawTerrainTile(ctx, x, y, t, phase);
      }
    }

    // 2. GPS-линия маршрута к активной цели (миссия А/Б или метка)
    const activeTarget = this._getActiveTarget();
    if (activeTarget) {
      const p1 = this.gridToWorld(this.player.x, this.player.y);
      const p2 = this.gridToWorld(activeTarget.x, activeTarget.y);
      ctx.save();
      ctx.strokeStyle = activeTarget.color;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -this._t * 36;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      ctx.restore();
    }

    // 3. Собираем 3D-объекты и сортируем по глубине
    const drawables = [];
    drawables.push({ depth: 22 + 21, draw: () => this._drawFountain(ctx, 22, 21) });

    for (const m of MUNICIPAL) {
      const hov = this.hoverObj && this.hoverObj.kind === 'municipal' && this.hoverObj.obj.id === m.id;
      drawables.push({
        depth: m.x + m.y + 3.1,
        draw: () => {
          this._drawIsoBox(ctx, m.x, m.y, m.w, m.h, m.height, m.wall, m.roof, m.emoji + ' ' + m.name, hov, isNight || isSunset, m.floors);
          if (m.ferris) this._drawFerrisWheel(ctx, m.x + 1, m.y + 1);
        },
      });
    }

    for (const b of DECO_BUILDINGS) {
      drawables.push({
        depth: b.x + b.y + 2.5,
        draw: () => this._drawIsoBox(ctx, b.x, b.y, b.w, b.h, b.height, b.wall, b.roof, b.lighthouse ? '🚨 Маяк' : '', false, isNight || isSunset, b.floors),
      });
    }

    for (const p of this.plots) {
      const hov = this.hoverObj && this.hoverObj.kind === 'plot' && this.hoverObj.obj.id === p.id;
      drawables.push({
        depth: p.x + p.y + (p.ownerUid ? 3.0 : 1.5),
        draw: () => this._drawPlot(ctx, p, hov, isNight || isSunset),
      });
    }

    for (const car of this.cars) {
      const cx = car.axis === 'x' ? car.pos : car.lane;
      const cy = car.axis === 'x' ? car.lane : car.pos;
      drawables.push({ depth: cx + cy, draw: () => this._drawCar(ctx, cx, cy, car.col, isNight || isSunset) });
    }

    for (const [, o] of this.others) {
      drawables.push({
        depth: o.x + o.y + 0.2,
        draw: () => this._drawAvatar(ctx, o.x, o.y, o.nick, o.style, o.vehicle, false, this._t * 6, this.bubbles.get(o.uid), now),
      });
    }

    drawables.push({
      depth: this.player.x + this.player.y + 0.25,
      draw: () => this._drawAvatar(ctx, this.player.x, this.player.y, this.meNick, this.player.style, this.player.vehicle, true, this.player.walkPhase, this.bubbles.get(this.meUid), now),
    });

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    // 4. Световой маяк над точкой А / Б миссии!
    if (activeTarget) this._drawBeacon(ctx, activeTarget);

    // 5. Всплывающие надписи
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

    // Атмосферный свет
    if (isSunset) {
      const g = ctx.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, 'rgba(251, 146, 60, 0.14)');
      g.addColorStop(1, 'rgba(139, 92, 246, 0.12)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
    } else if (isNight) {
      ctx.fillStyle = 'rgba(8, 16, 40, 0.25)';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // 6. Мини-карта (радар) в правом верхнем углу под кнопками
    this._drawMinimap(ctx, activeTarget);

    ctx.restore();
  }

  _getActiveTarget() {
    const m = this.world && this.world.citizen && this.world.citizen.mission;
    if (m) {
      const t = m.stage === 'pickup' ? m.from : m.to;
      return {
        x: t.x, y: t.y,
        label: (m.stage === 'pickup' ? 'А: Забрать (' : 'Б: Доставить (') + t.name + ')',
        color: m.stage === 'pickup' ? '#facc15' : '#4ade80',
      };
    }
    if (this.gpsTarget) {
      return { x: this.gpsTarget.x, y: this.gpsTarget.y, label: '📍 ' + this.gpsTarget.label, color: '#38bdf8' };
    }
    return null;
  }

  _drawTerrainTile(ctx, x, y, t, phase) {
    const elev = this.tileElevation(t);
    const p1 = this.gridToWorld(x, y);
    const p2 = this.gridToWorld(x + 1, y);
    const p3 = this.gridToWorld(x + 1, y + 1);
    const p4 = this.gridToWorld(x, y + 1);

    const colors = {
      grass:    phase === 'night' ? '#1e4d33' : phase === 'sunset' ? '#4a8540' : '#58b347',
      park:     phase === 'night' ? '#166534' : '#34d399',
      sand:     phase === 'night' ? '#7c6a46' : '#f3d48c',
      hill:     phase === 'night' ? '#25603e' : '#4fa33e',
      mountain: phase === 'night' ? '#475569' : '#94a3b8',
      road:     phase === 'night' ? '#1e293b' : '#334155',
      bridge:   '#92400e',
      plaza:    phase === 'night' ? '#334155' : '#e2e8f0',
    };

    // 3D-бортик для возвышенностей (холмы, горы, мосты)
    if (elev > 0) {
      ctx.fillStyle = t === 'mountain' ? '#475569' : t === 'bridge' ? '#78350f' : '#5c3d22';
      ctx.beginPath();
      ctx.moveTo(p4.x, p4.y - elev); ctx.lineTo(p3.x, p3.y - elev);
      ctx.lineTo(p3.x, p3.y + 4); ctx.lineTo(p4.x, p4.y + 4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = t === 'mountain' ? '#334155' : t === 'bridge' ? '#451a03' : '#3f2915';
      ctx.beginPath();
      ctx.moveTo(p3.x, p3.y - elev); ctx.lineTo(p2.x, p2.y - elev);
      ctx.lineTo(p2.x, p2.y + 4); ctx.lineTo(p3.x, p3.y + 4);
      ctx.closePath(); ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y - elev); ctx.lineTo(p2.x, p2.y - elev);
    ctx.lineTo(p3.x, p3.y - elev); ctx.lineTo(p4.x, p4.y - elev);
    ctx.closePath();
    ctx.fillStyle = colors[t] || colors.grass;
    ctx.fill();

    // Снежная шапка на горах
    if (t === 'mountain') {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 14); ctx.lineTo(cx + 16, cy + 4); ctx.lineTo(cx - 16, cy + 4);
      ctx.closePath(); ctx.fill();
    }

    // Дорожная разметка
    if (t === 'road') {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2;
      ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
      ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();
    }

    // Редкие деревья на парке и холмах
    if ((t === 'park' || t === 'hill') && (x * 7 + y * 13) % 5 === 0) {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      ctx.fillStyle = '#78350f'; ctx.fillRect(cx - 2, cy - 9, 4, 10);
      ctx.fillStyle = '#15803d'; ctx.beginPath(); ctx.arc(cx, cy - 14, 8, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawBeacon(ctx, target) {
    const pt = this.gridToWorld(target.x, target.y);
    const pulse = 0.65 + 0.35 * Math.sin(this._t * 6);
    ctx.save();
    const g = ctx.createLinearGradient(pt.x, pt.y, pt.x, pt.y - 130);
    g.addColorStop(0, target.color);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.42 * pulse;
    ctx.fillStyle = g;
    ctx.fillRect(pt.x - 10, pt.y - 130, 20, 130);

    ctx.globalAlpha = 1;
    ctx.strokeStyle = target.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, 14 + pulse * 6, 7 + pulse * 3, 0, 0, Math.PI * 2);
    ctx.stroke();

    const distM = Math.round(Math.hypot(this.player.x - target.x, this.player.y - target.y) * 12);
    const txt = `${target.label} · ${distM} м`;
    ctx.font = 'bold 11px system-ui, sans-serif';
    const tw = ctx.measureText(txt).width + 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath(); ctx.roundRect(pt.x - tw / 2, pt.y - 72, tw, 20, 7); ctx.fill();
    ctx.fillStyle = target.color;
    ctx.textAlign = 'center';
    ctx.fillText(txt, pt.x, pt.y - 58);
    ctx.restore();
  }

  _drawFerrisWheel(ctx, gx, gy) {
    const c = this.gridToWorld(gx, gy);
    ctx.save();
    ctx.translate(c.x, c.y - 56);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-14, 34); ctx.lineTo(0, 0); ctx.lineTo(14, 34); ctx.stroke();
    const cols = ['#ef4444', '#facc15', '#38bdf8', '#4ade80', '#ec4899', '#a855f7'];
    for (let i = 0; i < 6; i++) {
      const a = this._t * 0.7 + (i * Math.PI * 2) / 6;
      const cx = Math.cos(a) * 26, cy = Math.sin(a) * 26;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.fillStyle = cols[i];
      ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawPlot(ctx, p, hovered, lit) {
    if (!p.ownerUid) {
      const p1 = this.gridToWorld(p.x, p.y);
      const p2 = this.gridToWorld(p.x + 2, p.y);
      const p3 = this.gridToWorld(p.x + 2, p.y + 2);
      const p4 = this.gridToWorld(p.x, p.y + 2);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fillStyle = hovered ? 'rgba(253, 224, 71, 0.35)' : 'rgba(255, 255, 255, 0.14)';
      ctx.fill();
      ctx.strokeStyle = hovered ? '#fde047' : 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.2; ctx.stroke();
      const c = this.gridToWorld(p.x + 1, p.y + 1);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath(); ctx.roundRect(c.x - 30, c.y - 9, 60, 17, 5); ctx.fill();
      ctx.fillStyle = hovered ? '#fde047' : '#e2e8f0';
      ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🏷️ ' + p.price, c.x, c.y + 3);
      return;
    }
    const h = 22 + (p.level || 1) * 14;
    const em = BIZ_EMOJI[p.bldType] || '🏡';
    const label = em + ' ' + (p.title || (p.owner ? p.owner.nick : 'Дом'));
    this._drawIsoBox(ctx, p.x + 0.1, p.y + 0.1, 1.8, 1.8, h, p.wallColor || '#f8fafc', p.roofColor || '#e11d48', label, hovered, lit, p.level || 1);
    if (p.ownerUid === this.meUid && ((p.pendingIncome || 0) + (p.vault || 0) >= 10)) {
      const c = this.gridToWorld(p.x + 1, p.y + 1);
      ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('💰', c.x, c.y - h - 22 + Math.sin(this._t * 5) * 4);
    }
  }

  _drawIsoBox(ctx, gx, gy, gw, gh, height, wall, roof, label, hovered, lit, floors) {
    const p1 = this.gridToWorld(gx, gy);
    const p2 = this.gridToWorld(gx + gw, gy);
    const p3 = this.gridToWorld(gx + gw, gy + gh);
    const p4 = this.gridToWorld(gx, gy + gh);

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.moveTo(p1.x + 5, p1.y + 4); ctx.lineTo(p2.x + 9, p2.y + 4);
    ctx.lineTo(p3.x + 7, p3.y + 6); ctx.lineTo(p4.x + 2, p4.y + 6);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = wall;
    ctx.beginPath(); ctx.moveTo(p4.x, p4.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p3.x, p3.y - height); ctx.lineTo(p4.x, p4.y - height); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.10)'; ctx.fill();

    ctx.fillStyle = wall;
    ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p2.x, p2.y - height); ctx.lineTo(p3.x, p3.y - height); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)'; ctx.fill();

    ctx.fillStyle = lit ? '#fde047' : '#38bdf8';
    const rows = Math.max(1, Math.min(6, floors || 2));
    for (let f = 0; f < rows; f++) {
      const wy = -9 - f * ((height - 12) / rows);
      for (let k = 1; k <= 2; k++) {
        const t = k / 3;
        ctx.fillRect(lerp(p4.x, p3.x, t) - 3.5, lerp(p4.y, p3.y, t) + wy - 4, 6, 6);
        ctx.fillRect(lerp(p3.x, p2.x, t) - 2.5, lerp(p3.y, p2.y, t) + wy - 4, 6, 6);
      }
    }

    ctx.fillStyle = roof;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y - height); ctx.lineTo(p2.x, p2.y - height); ctx.lineTo(p3.x, p3.y - height); ctx.lineTo(p4.x, p4.y - height); ctx.closePath(); ctx.fill();
    if (hovered) { ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; ctx.stroke(); }

    if (label) {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - height - 10;
      const short = label.length > 17 ? label.slice(0, 16) + '…' : label;
      ctx.font = 'bold 10px system-ui, sans-serif';
      const tw = ctx.measureText(short).width + 10;
      ctx.fillStyle = hovered ? 'rgba(234, 179, 8, 0.95)' : 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 10, tw, 16, 5); ctx.fill();
      ctx.fillStyle = hovered ? '#0f172a' : '#f8fafc';
      ctx.textAlign = 'center'; ctx.fillText(short, cx, cy + 1);
    }
  }

  _drawFountain(ctx, gx, gy) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y);
    ctx.fillStyle = '#94a3b8'; ctx.beginPath(); ctx.ellipse(0, 2, 30, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      const h = 16 + Math.sin(this._t * 6 + i) * 4;
      ctx.beginPath(); ctx.moveTo(0, -2); ctx.quadraticCurveTo(i * 9, -h - 7, i * 14, 0); ctx.stroke();
    }
    ctx.restore();
  }

  _drawCar(ctx, gx, gy, col, lit) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 3, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-11, -7, 22, 10, 4); ctx.fill();
    ctx.fillStyle = '#bae6fd'; ctx.beginPath(); ctx.roundRect(-6, -12, 12, 6, 3); ctx.fill();
    if (lit) { ctx.fillStyle = 'rgba(254, 240, 138, 0.8)'; ctx.beginPath(); ctx.arc(10, -2, 2.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  _drawAvatar(ctx, gx, gy, nick, style, vehicle, isMe, phase, bubble, now) {
    const elev = this.tileElevation(this.terrainAt(gx, gy));
    const c = this.gridToWorld(gx, gy);
    const coat = (style && style.coat) || (isMe ? '#6366f1' : '#10b981');
    const hat = (style && style.hat) || 'none';
    const isCar = vehicle === 'car' || vehicle === 'sedan';
    const bob = Math.abs(Math.sin(phase)) * (isCar ? 0.8 : 3.2);

    ctx.save();
    ctx.translate(c.x, c.y - elev);

    if (isMe) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 2, 14, 7, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 2, isCar ? 15 : 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();

    if (isCar) {
      ctx.fillStyle = coat; ctx.beginPath(); ctx.roundRect(-15, -10, 30, 12, 5); ctx.fill();
      ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.roundRect(-8, -16, 16, 7, 3); ctx.fill();
    } else {
      if (vehicle === 'bike' || vehicle === 'scooter') {
        ctx.strokeStyle = vehicle === 'scooter' ? '#f59e0b' : '#e2e8f0'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(-6, -2, 4, 0, Math.PI * 2); ctx.arc(6, -2, 4, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = coat; ctx.beginPath(); ctx.roundRect(-6, -20 - bob, 12, 15, 5); ctx.fill();
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(0, -26 - bob, 6.5, 0, Math.PI * 2); ctx.fill();
      if (hat === 'crown') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.moveTo(-5, -31 - bob); ctx.lineTo(-4, -37 - bob); ctx.lineTo(0, -33 - bob); ctx.lineTo(4, -37 - bob); ctx.lineTo(5, -31 - bob); ctx.closePath(); ctx.fill();
      } else if (hat === 'cap') {
        ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(0, -29 - bob, 6.5, Math.PI, 0); ctx.fill(); ctx.fillRect(0, -30 - bob, 9, 2.5);
      } else if (hat === 'beret') {
        ctx.fillStyle = '#a855f7'; ctx.beginPath(); ctx.ellipse(0, -32 - bob, 8, 3.5, -0.15, 0, Math.PI * 2); ctx.fill();
      } else if (hat === 'headphones') {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, -26 - bob, 7.5, Math.PI, 0); ctx.stroke();
      }
    }

    const ny = isCar ? -24 : -38 - bob;
    ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    const nw = ctx.measureText(nick).width + 10;
    ctx.fillStyle = isMe ? 'rgba(14, 165, 233, 0.9)' : 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath(); ctx.roundRect(-nw / 2, ny - 10, nw, 15, 5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(nick, 0, ny + 1);

    if (bubble && bubble.until > now) {
      const txt = bubble.text.length > 34 ? bubble.text.slice(0, 33) + '…' : bubble.text;
      ctx.font = '11px system-ui, sans-serif';
      const bw = ctx.measureText(txt).width + 14;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.roundRect(-bw / 2, ny - 32, bw, 19, 7); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.fillText(txt, 0, ny - 19);
    }
    ctx.restore();
  }

  _drawMinimap(ctx, activeTarget) {
    const s = this.w < 600 ? 84 : 112;
    const x0 = this.w - s - 10;
    const y0 = 54;
    this._miniRect = { x: x0, y: y0, s };

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x0 - 2, y0 - 2, s + 4, s + 4, 10); ctx.fill(); ctx.stroke();

    const cell = s / MAP;
    for (let y = 0; y < MAP; y += 2) {
      for (let x = 0; x < MAP; x += 2) {
        const t = this.terrainAt(x, y);
        if (t === 'water') continue;
        ctx.fillStyle = t === 'road' || t === 'bridge' ? '#94a3b8' : t === 'mountain' ? '#cbd5e1' : t === 'sand' ? '#fde68a' : '#22c55e';
        ctx.fillRect(x0 + x * cell, y0 + y * cell, cell * 2.1, cell * 2.1);
      }
    }
    // Другие игроки
    ctx.fillStyle = '#f472b6';
    for (const [, o] of this.others) {
      ctx.beginPath(); ctx.arc(x0 + o.x * cell, y0 + o.y * cell, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    // Цель GPS / миссии
    if (activeTarget) {
      ctx.fillStyle = activeTarget.color;
      ctx.beginPath(); ctx.arc(x0 + activeTarget.x * cell, y0 + activeTarget.y * cell, 3.5 + Math.sin(this._t * 7) * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    // Мы
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x0 + this.player.x * cell, y0 + this.player.y * cell, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}
