// 2.5D Изометрический движок «Город DCMS» v3.0
// Карта 64×64 с многоуровневым 3D-рельефом (высоты 0..6), 2.5D интерьеры всех зданий (14×14),
// редактор мебели участка, GPS-маяки А→Б, мини-карта и поддержка CSS-поворота в альбомный режим.
const MAP = 64;
const ROOM = 14;
const TW = 64;
const TH = 32;
const STEP_H = 13; // пикселей высоты на 1 уровень рельефа

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

export const MUNICIPAL = [
  { id: 'hall',   x: 28, y: 26, w: 2, h: 2, name: 'Мэрия и Работа', emoji: '🏛️', wall: '#e2e8f0', roof: '#1d4ed8', height: 58, floors: 4 },
  { id: 'cafe',   x: 34, y: 26, w: 2, h: 2, name: 'Кафе «Уют»',     emoji: '☕', wall: '#fef3c7', roof: '#d97706', height: 34, floors: 2 },
  { id: 'uni',    x: 22, y: 17, w: 2, h: 2, name: 'Университет',    emoji: '🎓', wall: '#ede9fe', roof: '#6d28d9', height: 52, floors: 3 },
  { id: 'shop',   x: 18, y: 31, w: 2, h: 2, name: 'Авто и Стиль',   emoji: '🛍️', wall: '#fce7f3', roof: '#db2777', height: 42, floors: 3 },
  { id: 'bank',   x: 34, y: 33, w: 2, h: 2, name: 'Центр. Банк',    emoji: '🏦', wall: '#f1f5f9', roof: '#0f766e', height: 66, floors: 5 },
  { id: 'clinic', x: 27, y: 34, w: 2, h: 2, name: 'Клиника',        emoji: '🏥', wall: '#ffffff', roof: '#dc2626', height: 44, floors: 3 },
  { id: 'gas',    x: 16, y: 39, w: 2, h: 2, name: 'АЗС DCMS Oil',   emoji: '⛽', wall: '#fef08a', roof: '#ea580c', height: 28, floors: 1 },
  { id: 'port',   x: 45, y: 42, w: 2, h: 2, name: 'Порт и Склад',   emoji: '🏭', wall: '#cbd5e1', roof: '#475569', height: 40, floors: 2 },
  { id: 'pizza',  x: 41, y: 26, w: 2, h: 2, name: 'Пиццерия',       emoji: '🍕', wall: '#ffedd5', roof: '#b91c1c', height: 32, floors: 2 },
  { id: 'park',   x: 41, y: 18, w: 2, h: 2, name: 'Парк и Колесо',  emoji: '🎡', wall: '#dcfce7', roof: '#16a34a', height: 22, floors: 1, ferris: true },
];

// Интерьеры муниципальных зданий (14×14) с реальными точками взаимодействия!
const MUNICIPAL_INTERIORS = {
  hall:   { title: '🏛️ Мэрия и Биржа труда', floor: 'marble', wall: '#cbd5e1', stations: [
    { id: 'jobs',    x: 4, y: 3, emoji: '💼', label: 'Отдел кадров (Карьера)', action: 'jobs', color: '#2563eb' },
    { id: 'mission', x: 9, y: 3, emoji: '📋', label: 'Стойка заказов (А → Б)', action: 'mission_board', color: '#f59e0b' },
    { id: 'top',     x: 6, y: 7, emoji: '🏆', label: 'Доска почёта города',   action: 'leaderboard', color: '#eab308' },
  ] },
  cafe:   { title: '☕ Кафе «Уют»', floor: 'wood', wall: '#fef3c7', stations: [
    { id: 'bar',     x: 6, y: 3, emoji: '☕', label: 'Барная стойка (Меню)',  action: 'cafe', color: '#d97706' },
    { id: 'table1',  x: 3, y: 7, emoji: '🪑', label: 'Уютный столик',        action: 'cafe', color: '#92400e' },
    { id: 'pickup',  x: 10, y: 4, emoji: '📦', label: 'Окно доставки',       action: 'mission_step', color: '#22c55e' },
  ] },
  pizza:  { title: '🍕 Пиццерия «Марио»', floor: 'tile', wall: '#ffedd5', stations: [
    { id: 'oven',    x: 5, y: 3, emoji: '🍕', label: 'Печь и касса',         action: 'cafe', color: '#dc2626' },
    { id: 'pickup',  x: 10, y: 4, emoji: '📦', label: 'Выдача горячей пиццы', action: 'mission_step', color: '#f59e0b' },
  ] },
  uni:    { title: '🎓 Университет DCMS', floor: 'marble', wall: '#ede9fe', stations: [
    { id: 'it',      x: 3, y: 3, emoji: '🧠', label: 'Кафедра IT и логики',  action: 'uni', color: '#6366f1' },
    { id: 'cha',     x: 7, y: 3, emoji: '💬', label: 'Аудитория Харизмы',    action: 'uni', color: '#8b5cf6' },
    { id: 'bus',     x: 11, y: 3, emoji: '📊', label: 'Школа Бизнеса',       action: 'uni', color: '#7c3aed' },
    { id: 'pickup',  x: 10, y: 8, emoji: '📦', label: 'Деканат (Доставка)',  action: 'mission_step', color: '#22c55e' },
  ] },
  shop:   { title: '🛍️ Автосалон и Стиль', floor: 'loft', wall: '#fce7f3', stations: [
    { id: 'cars',    x: 4, y: 4, emoji: '🏎️', label: 'Подиум транспорта',    action: 'shop', color: '#db2777' },
    { id: 'style',   x: 10, y: 4, emoji: '👔', label: 'Примерочная и Стиль', action: 'shop', color: '#ec4899' },
    { id: 'pickup',  x: 6, y: 8, emoji: '📦', label: 'Выдача запчастей',     action: 'mission_step', color: '#22c55e' },
  ] },
  bank:   { title: '🏦 Центральный Банк DCMS', floor: 'marble', wall: '#e2e8f0', stations: [
    { id: 'cashier', x: 6, y: 3, emoji: '💎', label: 'Касса обмена на баллы', action: 'bank', color: '#0f766e' },
    { id: 'pickup',  x: 10, y: 5, emoji: '📦', label: 'Инкассация (Заказ)',   action: 'mission_step', color: '#f59e0b' },
  ] },
  clinic: { title: '🏥 Городская клиника', floor: 'tile', wall: '#f8fafc', stations: [
    { id: 'doc',     x: 6, y: 3, emoji: '💊', label: 'Регистратура (+100 ⚡)', action: 'clinic', color: '#dc2626' },
    { id: 'pickup',  x: 10, y: 5, emoji: '📦', label: 'Аптечный пункт',        action: 'mission_step', color: '#22c55e' },
  ] },
  gas:    { title: '⛽ АЗС «DCMS Oil»', floor: 'loft', wall: '#fef08a', stations: [
    { id: 'pump',    x: 6, y: 4, emoji: '⛽', label: 'Колонка заправки',       action: 'gas', color: '#ea580c' },
  ] },
  port:   { title: '🏭 Логистический Порт и Склад', floor: 'loft', wall: '#cbd5e1', stations: [
    { id: 'cargo',   x: 5, y: 4, emoji: '📦', label: 'Рампа погрузки (Заказ)', action: 'mission_step', color: '#f59e0b' },
    { id: 'jobs',    x: 10, y: 4, emoji: '📋', label: 'Диспетчерская',         action: 'jobs', color: '#3b82f6' },
  ] },
  park:   { title: '🎡 Павильон парка', floor: 'wood', wall: '#dcfce7', stations: [
    { id: 'wheel',   x: 6, y: 4, emoji: '🎡', label: 'Смотровая площадка',     action: 'park_rest', color: '#16a34a' },
    { id: 'pickup',  x: 10, y: 6, emoji: '📦', label: 'Точка встречи такси',   action: 'mission_step', color: '#22c55e' },
  ] },
};

const DECO_BUILDINGS = [
  { x: 22, y: 24, w: 1.7, h: 1.7, height: 72, wall: '#cbd5e1', roof: '#334155', floors: 5 },
  { x: 22, y: 34, w: 1.7, h: 1.7, height: 56, wall: '#e2e8f0', roof: '#475569', floors: 4 },
  { x: 34, y: 21, w: 1.7, h: 1.7, height: 78, wall: '#dbeafe', roof: '#1e3a8a', floors: 6 },
  { x: 40, y: 22, w: 1.7, h: 1.7, height: 60, wall: '#e0e7ff', roof: '#3730a3', floors: 4 },
  { x: 40, y: 38, w: 1.7, h: 1.7, height: 50, wall: '#f1f5f9', roof: '#0f172a', floors: 4 },
  { x: 16, y: 17, w: 1.6, h: 1.6, height: 38, wall: '#fef3c7', roof: '#b45309', floors: 2 },
  { x: 10, y: 26, w: 1.6, h: 1.6, height: 42, wall: '#e2e8f0', roof: '#64748b', floors: 3 },
  { x: 23, y: 38, w: 1.6, h: 1.6, height: 48, wall: '#e0f2fe', roof: '#0369a1', floors: 3 },
  { x: 34, y: 38, w: 1.6, h: 1.6, height: 64, wall: '#f8fafc', roof: '#334155', floors: 5 },
  { x: 54, y: 18, w: 1.4, h: 1.4, height: 72, wall: '#ffffff', roof: '#dc2626', floors: 4, lighthouse: true },
];

const BIZ_EMOJI = { house: '🏡', coffee: '☕', bakery: '🥐', barber: '✂️', it: '💻', club: '🎵', mall: '🛍️' };
const FURN_VISUAL = {
  counter:  { emoji: '💰', col: '#eab308', h: 16, label: 'Касса' },
  coffee_m: { emoji: '☕', col: '#d97706', h: 18, label: 'Сервис' },
  bed:      { emoji: '🛏️', col: '#6366f1', h: 12, label: 'Отдых' },
  guest:    { emoji: '📖', col: '#0ea5e9', h: 16, label: 'Книга' },
  desk:     { emoji: '💻', col: '#475569', h: 15, label: 'ПК' },
  plant:    { emoji: '🪴', col: '#16a34a', h: 20, label: '' },
  speaker:  { emoji: '🎵', col: '#1e293b', h: 22, label: '' },
  wall:     { emoji: '🧱', col: '#94a3b8', h: 32, label: '' },
};
const VEH_SPEED = { walk: 2.8, bike: 4.8, scooter: 7.0, sedan: 9.4, car: 12.2 };

// Многоуровневый 3D-рельеф острова 64×64: { t: тип, h: 0..6 }
export function baseCellAt(x, y) {
  if (x < 3 || y < 3 || x >= MAP - 3 || y >= MAP - 3) return { t: 'water', h: 0 };

  // Пролив (x = 49..50) с двумя мостами
  if (x === 49 || x === 50) {
    if (y === 28 || y === 36) return { t: 'bridge', h: 3 };
    return { t: 'water', h: 0 };
  }

  // Восточный «Остров миллионеров» на возвышенном утёсе (h = 4!)
  if (x >= 51) {
    const dx = (x - 55) / 5.2;
    const dy = (y - 29) / 13.5;
    const d = dx * dx + dy * dy + Math.sin(y * 0.45) * 0.14;
    if (d > 1.04) return { t: 'water', h: 0 };
    if (d > 0.90) return { t: 'sand', h: 1 };
    if (y === 28 || y === 36 || x === 55) return { t: 'road', h: 4 };
    return { t: 'hill', h: 4 };
  }

  // Основной не-прямоугольный остров с террасами высот 1 → 2 → 3 → 4 → 5..6!
  const cx = (x - 29) / 21.5;
  const cy = (y - 29) / 20.5;
  const wave = Math.sin(x * 0.28 + y * 0.19) * 0.12 + Math.cos(y * 0.34 - x * 0.15) * 0.08;
  const dist = cx * cx + cy * cy + wave;
  if (dist > 1.06) return { t: 'water', h: 0 };
  if (dist > 0.92 || (y >= 46 && dist > 0.72)) return { t: 'sand', h: 1 };

  // Базовая высота по рельефу острова:
  // Юг (y >= 41) и крайний запад (x <= 14) — нижняя терраса h=2
  // Центр — плато h=3
  // Север (y <= 19) — Зелёные холмы h=4
  // Крайний север (y <= 11) — Горы h=5..6!
  let h = 3;
  if (y >= 41 || x <= 14) h = 2;
  if (y <= 19 && x >= 20 && x <= 44) h = 4;
  if (y <= 11 && dist < 0.88) return { t: 'mountain', h: y <= 8 ? 6 : 5 };

  // Дороги проложены по реальной высоте рельефа (плавные серпантины/подъёмы!)
  if (y === 28 && x >= 10 && x <= 48) return { t: 'road', h };
  if (y === 36 && x >= 11 && x <= 48) return { t: 'road', h };
  if (y === 16 && x >= 16 && x <= 44) return { t: 'road', h };
  if (y === 41 && x >= 16 && x <= 46) return { t: 'road', h };
  if (x === 16 && y >= 16 && y <= 41) return { t: 'road', h };
  if (x === 31 && y >= 13 && y <= 43) return { t: 'road', h };
  if (x === 38 && y >= 16 && y <= 42) return { t: 'road', h };
  if (x === 44 && y >= 16 && y <= 43) return { t: 'road', h };

  // Центральная площадь на плато h=3
  if (x >= 27 && x <= 35 && y >= 28 && y <= 32) return { t: 'plaza', h: 3 };
  if (x >= 40 && x <= 44 && y >= 16 && y <= 20) return { t: 'park', h };
  if (h >= 4) return { t: 'hill', h };
  return { t: 'grass', h };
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
    this.onSceneChange = opts.onSceneChange || (() => {});
    this.onInteriorEdit = opts.onInteriorEdit || (() => {});

    this.meUid = opts.meUid || 0;
    this.meNick = opts.meNick || 'Житель';
    this.world = null;
    this.plots = [];
    this.terrainOverrides = {};
    this.terraformBrush = null;
    this.rotated = false; // принудительный CSS-поворот в альбомный режим на мобильных

    // Режим сцены: 'world' или 'interior'
    this.scene = 'world';
    this.interior = null; // { id, kind: 'municipal'|'plot', title, floor, wall, stations, plotId, isOwner, returnPos }
    this.interiorBrush = null; // null | furnitureKind | 'remove'

    this.w = 900; this.h = 560;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.player = {
      x: 31.2, y: 29.8, tx: 31.2, ty: 29.8, moving: false,
      vehicle: 'walk', fuel: 100, style: { coat: '#6366f1', hat: 'none' },
      walkPhase: 0, pendingAction: null,
    };
    this.keys = new Set();
    this.joy = { dx: 0, dy: 0 };
    this.gpsTarget = null;
    this._lastSync = 0; this._syncDist = 0; this._lastNearKey = '';

    this.others = new Map();
    this.bubbles = new Map();

    this.cam = { x: 0, y: 0, zoom: 0.90, tx: 0, ty: 0, tzoom: 0.90 };
    this.follow = true; this.tour = false; this.tourT = 0; this.flyAnim = null;
    this.timeMode = 'auto';

    this.hoverObj = null;
    this.drag = { active: false, moved: false, sx: 0, sy: 0, cx: 0, cy: 0 };
    this.pointers = new Map();
    this.pinchDist = 0; this.pinchZoom = 1;

    const carCols = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#f8fafc', '#06b6d4'];
    this.cars = Array.from({ length: 14 }, (_, i) => {
      const horiz = i % 2 === 0;
      return {
        axis: horiz ? 'x' : 'y',
        lane: horiz ? (i % 4 === 0 ? 28.5 : 36.5) : (i % 4 === 1 ? 16.5 : 31.5),
        min: horiz ? 12 : 16, max: horiz ? 47 : 41,
        pos: 18 + (i * 2.5) % 24, dir: i % 3 === 0 ? -1 : 1,
        speed: 2.8 + (i % 3) * 0.8, col: carCols[i % carCols.length],
      };
    });

    this.floats = [];
    this._t = 0; this._last = performance.now(); this._raf = 0; this._destroyed = false;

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

  setRotated(flag) {
    this.rotated = !!flag;
    setTimeout(() => this._resize(), 60);
  }

  // Точное преобразование экранных координат в координаты Canvas (учитывает CSS rotate(90deg)!)
  _clientToCanvas(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    if (!this.rotated) {
      return { x: clientX - r.left, y: clientY - r.top };
    }
    // При transform: rotate(90deg) ось X элемента идёт вниз, ось Y — влево
    const sx = (clientY - r.top) * (this.w / Math.max(1, r.height));
    const sy = (r.right - clientX) * (this.h / Math.max(1, r.width));
    return { x: sx, y: sy };
  }

  cellAt(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= MAP || iy >= MAP) return { t: 'water', h: 0 };
    const base = baseCellAt(ix, iy);
    const ov = this.terrainOverrides[ix + ',' + iy];
    if (!ov) return base;
    const t = ov.t || base.t;
    const h = clamp(base.h + (ov.dh || 0), t === 'water' ? 0 : 1, 6);
    return { t, h };
  }

  isWalkable(x, y) {
    if (this.scene === 'interior') {
      if (x < 0.8 || y < 0.8 || x > ROOM - 0.8 || y > ROOM - 0.8) return false;
      // Проверка перегородок в интерьере
      if (this.interior && this.interior.stations) {
        for (const st of this.interior.stations) {
          if (st.kind === 'wall' && Math.abs(x - (st.x + 0.5)) < 0.55 && Math.abs(y - (st.y + 0.5)) < 0.55) return false;
        }
      }
      return true;
    }
    const c = this.cellAt(x, y);
    return c.t !== 'water' && c.t !== 'mountain';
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
    // Если мы внутри участка игрока — обновляем его мебель в реальном времени
    if (this.scene === 'interior' && this.interior && this.interior.kind === 'plot') {
      const p = this.plots.find(x => x.id === this.interior.plotId);
      if (p) this._syncPlotInterior(p);
    }
    if (data && Array.isArray(data.online)) {
      const now = Date.now();
      for (const p of data.online) {
        if (p.uid === this.meUid) continue;
        this.others.set(p.uid, { ...p, tx: p.x, ty: p.y, seenAt: now });
      }
    }
  }

  _syncPlotInterior(p) {
    const intr = p.interior || { floor: 'wood', wall: '#e2e8f0', furniture: [] };
    const stations = (intr.furniture || []).map(f => {
      const vis = FURN_VISUAL[f.kind] || { emoji: '📦', col: '#64748b', h: 14, label: '' };
      return { id: f.id, kind: f.kind, x: f.x, y: f.y, emoji: vis.emoji, color: vis.col, h: vis.h, label: vis.label };
    });
    this.interior = {
      id: 'plot:' + p.id, kind: 'plot', plotId: p.id, plot: p,
      isOwner: p.ownerUid === this.meUid,
      title: (BIZ_EMOJI[p.bldType] || '🏡') + ' ' + (p.title || 'Участок'),
      floor: intr.floor || 'wood', wall: intr.wall || '#e2e8f0',
      stations,
      returnPos: (this.interior && this.interior.returnPos) || { x: p.x + 1, y: p.y + 2.5 },
    };
  }

  // ───────── Вход / выход из 2.5D интерьеров ─────────

  enterMunicipal(lm) {
    const cfg = MUNICIPAL_INTERIORS[lm.id] || MUNICIPAL_INTERIORS.hall;
    this.scene = 'interior';
    this.interiorBrush = null;
    this.interior = {
      id: 'm:' + lm.id, kind: 'municipal', lmId: lm.id,
      title: cfg.title, floor: cfg.floor, wall: cfg.wall,
      stations: cfg.stations,
      returnPos: { x: lm.x + 1, y: lm.y + 2.5 },
    };
    this.player.x = 6.5; this.player.y = 11.2;
    this.player.tx = 6.5; this.player.ty = 11.2; this.player.moving = false;
    this.follow = true; this.tour = false;
    this.cam.tzoom = 1.08;
    this.onSceneChange(this.scene, this.interior);
  }

  enterPlot(p) {
    this.scene = 'interior';
    this.interiorBrush = null;
    this.interior = { returnPos: { x: p.x + 1, y: p.y + 2.5 } };
    this._syncPlotInterior(p);
    this.player.x = 6.5; this.player.y = 11.2;
    this.player.tx = 6.5; this.player.ty = 11.2; this.player.moving = false;
    this.follow = true; this.tour = false;
    this.cam.tzoom = 1.08;
    this.onSceneChange(this.scene, this.interior);
  }

  exitInterior() {
    if (this.scene !== 'interior') return;
    const ret = (this.interior && this.interior.returnPos) || { x: 31.2, y: 29.8 };
    this.scene = 'world';
    this.interior = null;
    this.interiorBrush = null;
    this.player.x = ret.x; this.player.y = ret.y;
    this.player.tx = ret.x; this.player.ty = ret.y; this.player.moving = false;
    this.cam.tzoom = 0.90;
    this.focusPlayer();
    this.onSceneChange('world', null);
  }

  setInteriorBrush(b) { this.interiorBrush = b; }
  applyTerrainPatch(x, y, patch) {
    const key = x + ',' + y;
    if (!patch) delete this.terrainOverrides[key];
    else this.terrainOverrides[key] = patch;
  }
  setTerraformBrush(k) { this.terraformBrush = k; }
  setJoystick(dx, dy) {
    this.joy.dx = dx; this.joy.dy = dy;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      this.follow = true; this.tour = false; this.player.pendingAction = null;
    }
  }
  setGpsTarget(t) { this.gpsTarget = t; }
  teleportTo(x, y) {
    if (this.scene === 'interior') this.exitInterior();
    this.player.x = x; this.player.y = y; this.player.tx = x; this.player.ty = y; this.player.moving = false;
    this.focusPlayer();
  }

  updateOtherPlayer(pos) {
    if (!pos || !pos.uid || pos.uid === this.meUid) return;
    const prev = this.others.get(pos.uid);
    if (prev) { prev.tx = pos.x; prev.ty = pos.y; prev.interior = pos.interior || ''; prev.vehicle = pos.vehicle || prev.vehicle; prev.style = pos.style || prev.style; prev.seenAt = Date.now(); }
    else this.others.set(pos.uid, { ...pos, tx: pos.x, ty: pos.y, seenAt: Date.now() });
  }
  showBubble(uid, text) { this.bubbles.set(uid, { text, until: performance.now() + 6500 }); }
  spawnFloat(gx, gy, text, col = '#fde047') {
    const pt = this.gridToWorld(gx, gy);
    this.floats.push({ x: pt.x, y: pt.y - 36, text, col, life: 0, max: 1.6 });
  }

  gridToWorld(gx, gy) {
    const sz = this.scene === 'interior' ? ROOM : MAP;
    const cx = gx - sz / 2, cy = gy - sz / 2;
    return { x: (cx - cy) * (TW / 2), y: (cx + cy) * (TH / 2) };
  }

  screenToGrid(sx, sy) {
    const sz = this.scene === 'interior' ? ROOM : MAP;
    const wx = (sx - this.w / 2) / this.cam.zoom + this.cam.x;
    const wy = (sy - this.h / 2) / this.cam.zoom + this.cam.y;
    const a = wx / (TW / 2), b = wy / (TH / 2);
    return { x: (a + b) / 2 + sz / 2, y: (b - a) / 2 + sz / 2 };
  }

  startIntroFlyover() {
    this.tour = false; this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    const elev = this.cellAt(this.player.x, this.player.y).h * STEP_H;
    this.cam.x = p.x - 360; this.cam.y = p.y - elev - 200; this.cam.zoom = 0.42;
    this.flyAnim = { sx: this.cam.x, sy: this.cam.y, sz: 0.42, ex: p.x, ey: p.y - elev - 10, ez: 0.92, t0: performance.now(), dur: 2200 };
  }

  focusPlayer() {
    this.tour = false; this.follow = true;
    const p = this.gridToWorld(this.player.x, this.player.y);
    const elev = this.scene === 'world' ? this.cellAt(this.player.x, this.player.y).h * STEP_H : 0;
    this.flyAnim = { sx: this.cam.x, sy: this.cam.y, sz: this.cam.zoom, ex: p.x, ey: p.y - elev - 10, ez: this.scene === 'interior' ? 1.08 : 0.92, t0: performance.now(), dur: 600 };
    this.onCameraChange({ tour: false, follow: true });
  }

  toggleTour() {
    if (this.scene === 'interior') return false;
    this.tour = !this.tour;
    if (this.tour) { this.follow = false; this.flyAnim = null; this.tourT = 0; }
    else this.focusPlayer();
    this.onCameraChange({ tour: this.tour, follow: this.follow });
    return this.tour;
  }

  zoomBy(f) { this.tour = false; this.flyAnim = null; this.cam.tzoom = clamp(this.cam.tzoom * f, 0.28, 1.85); }
  setTimeMode(m) { this.timeMode = m; }
  getDayPhase() {
    if (this.timeMode !== 'auto') return this.timeMode;
    const hr = new Date().getHours();
    return (hr >= 7 && hr < 18) ? 'day' : (hr >= 18 && hr < 21) ? 'sunset' : 'night';
  }

  hitWorldObject(gx, gy) {
    for (const m of MUNICIPAL) {
      if (gx >= m.x - 0.3 && gx <= m.x + m.w + 0.3 && gy >= m.y - 0.3 && gy <= m.y + m.h + 0.3) return { kind: 'municipal', obj: m };
    }
    for (const p of this.plots) {
      if (gx >= p.x - 0.2 && gx <= p.x + 2.2 && gy >= p.y - 0.2 && gy <= p.y + 2.2) return { kind: 'plot', obj: p };
    }
    return null;
  }

  getNearestInteractable() {
    const px = this.player.x, py = this.player.y;
    if (this.scene === 'interior' && this.interior) {
      if (Math.hypot(px - 6.5, py - 12.2) <= 2.2) {
        return { kind: 'exit', label: '🚪 Выйти в город' };
      }
      let best = null, bestD = 2.4;
      for (const st of (this.interior.stations || [])) {
        if (st.kind === 'wall' || st.kind === 'plant' || st.kind === 'desk' || st.kind === 'speaker') continue;
        const d = Math.hypot(px - (st.x + 0.5), py - (st.y + 0.5));
        if (d < bestD) {
          bestD = d;
          best = { kind: 'station', station: st, interior: this.interior, label: `${st.emoji} ${st.label || 'Взаимодействовать'}` };
        }
      }
      return best;
    }

    // В мире: двери зданий (вход внутрь!) и свободные участки
    let best = null, bestD = 3.8;
    for (const lm of MUNICIPAL) {
      const d = Math.hypot(px - (lm.x + 1), py - (lm.y + 1.8));
      if (d < bestD) { bestD = d; best = { kind: 'enter_municipal', obj: lm, label: `🚪 Войти: ${lm.emoji} ${lm.name}` }; }
    }
    for (const p of this.plots) {
      const d = Math.hypot(px - (p.x + 1), py - (p.y + 1.8));
      if (d < bestD) {
        bestD = d;
        best = p.ownerUid
          ? { kind: 'enter_plot', obj: p, label: `🚪 Войти: ${p.title || 'Дом'}` }
          : { kind: 'buy_plot', obj: p, label: `🏷️ Купить участок (${p.price} DC)` };
      }
    }
    return best;
  }

  // ───────── События ─────────

  _bindEvents() {
    const c = this.canvas;
    this._onDown = e => {
      c.setPointerCapture(e.pointerId);
      const pt = this._clientToCanvas(e.clientX, e.clientY);
      this.pointers.set(e.pointerId, pt);
      if (this.tour) { this.tour = false; this.onCameraChange({ tour: false, follow: this.follow }); }
      this.flyAnim = null;
      if (this.pointers.size === 1) {
        this.drag = { active: true, moved: false, sx: pt.x, sy: pt.y, cx: this.cam.tx, cy: this.cam.ty };
      } else if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.pinchZoom = this.cam.tzoom;
        this.drag.active = false;
      }
    };
    this._onMove = e => {
      const pt = this._clientToCanvas(e.clientX, e.clientY);
      if (this.scene === 'world') {
        const g = this.screenToGrid(pt.x, pt.y);
        this.hoverObj = this.hitWorldObject(g.x, g.y);
      } else this.hoverObj = null;

      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, pt);
      if (this.pointers.size === 2 && this.pinchDist > 0) {
        const pts = [...this.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.cam.tzoom = clamp(this.pinchZoom * (d / this.pinchDist), 0.28, 1.85);
        return;
      }
      if (this.drag.active) {
        const dx = pt.x - this.drag.sx, dy = pt.y - this.drag.sy;
        if (Math.hypot(dx, dy) > 8) { this.drag.moved = true; this.follow = false; }
        if (this.drag.moved) {
          this.cam.tx = clamp(this.drag.cx - dx / this.cam.zoom, -1900, 1900);
          this.cam.ty = clamp(this.drag.cy - dy / this.cam.zoom, -1100, 1100);
        }
      }
    };
    this._onUp = e => {
      const click = this.drag.active && !this.drag.moved && this.pointers.size <= 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) this.drag.active = false;
      if (!click) return;

      const pt = this._clientToCanvas(e.clientX, e.clientY);

      if (this.scene === 'world' && this._miniRect && pt.x >= this._miniRect.x && pt.x <= this._miniRect.x + this._miniRect.s && pt.y >= this._miniRect.y && pt.y <= this._miniRect.y + this._miniRect.s) {
        this.gpsTarget = { x: ((pt.x - this._miniRect.x) / this._miniRect.s) * MAP, y: ((pt.y - this._miniRect.y) / this._miniRect.s) * MAP, label: 'Метка на карте' };
        return;
      }

      const g = this.screenToGrid(pt.x, pt.y);

      if (this.scene === 'interior') {
        if (this.interiorBrush && this.interior && this.interior.isOwner) {
          const ix = Math.floor(g.x), iy = Math.floor(g.y);
          if (ix >= 1 && iy >= 1 && ix <= 12 && iy <= 11) {
            this.onInteriorEdit(this.interior.plotId, this.interiorBrush, ix, iy);
          }
          return;
        }
        if (Math.hypot(g.x - 6.5, g.y - 12.2) < 1.8) { this.exitInterior(); return; }
        if (this.isWalkable(g.x, g.y)) {
          this.player.tx = clamp(g.x, 1, ROOM - 1);
          this.player.ty = clamp(g.y, 1, ROOM - 1);
          this.player.moving = true; this.follow = true;
        }
        return;
      }

      if (this.terraformBrush) {
        const ix = Math.floor(g.x), iy = Math.floor(g.y);
        if (ix >= 1 && iy >= 1 && ix < MAP - 1 && iy < MAP - 1) this.onTerraform(ix, iy, this.terraformBrush);
        return;
      }

      const hit = this.hitWorldObject(g.x, g.y);
      if (hit) {
        const ex = hit.obj.x + 1.0, ey = hit.obj.y + 2.4;
        const act = hit.kind === 'municipal'
          ? { kind: 'enter_municipal', obj: hit.obj }
          : (hit.obj.ownerUid ? { kind: 'enter_plot', obj: hit.obj } : { kind: 'buy_plot', obj: hit.obj });
        if (Math.hypot(this.player.x - ex, this.player.y - ey) < 4.2) {
          this.onInteract(act);
        } else {
          this.player.tx = clamp(ex, 1, MAP - 1); this.player.ty = clamp(ey, 1, MAP - 1);
          this.player.moving = true; this.player.pendingAction = act; this.follow = true;
        }
      } else if (this.isWalkable(g.x, g.y)) {
        this.player.tx = clamp(g.x, 1, MAP - 1); this.player.ty = clamp(g.y, 1, MAP - 1);
        this.player.moving = true; this.player.pendingAction = null; this.follow = true;
      }
    };
    this._onWheel = e => {
      e.preventDefault(); this.tour = false; this.flyAnim = null;
      this.cam.tzoom = clamp(this.cam.tzoom * (e.deltaY < 0 ? 1.12 : 0.89), 0.28, 1.85);
    };
    this._onKeyDown = e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'e' || k === 'у') { const near = this.getNearestInteractable(); if (near) this.onInteract(near); return; }
      if (k === 'escape' && this.scene === 'interior') { this.exitInterior(); return; }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'ц', 'ф', 'ы', 'в'].includes(k)) {
        this.keys.add(k); this.follow = true; this.tour = false; this.player.pendingAction = null;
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
    this.w = Math.max(300, Math.floor(p.clientWidth));
    this.h = Math.max(280, Math.floor(p.clientHeight));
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
    this._last = now; this._t += dt;
    this._update(dt, now);
    this._draw(now);
    this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _tryMove(dx, dy, speed, dt) {
    const lim = this.scene === 'interior' ? ROOM - 0.8 : MAP - 1;
    const step = speed * dt;
    const nx = clamp(this.player.x + dx * step, 0.8, lim);
    const ny = clamp(this.player.y + dy * step, 0.8, lim);
    if (this.isWalkable(nx, ny)) {
      this._syncDist += Math.hypot(nx - this.player.x, ny - this.player.y);
      this.player.x = nx; this.player.y = ny; return true;
    }
    if (this.isWalkable(nx, this.player.y)) { this._syncDist += Math.abs(nx - this.player.x); this.player.x = nx; return true; }
    if (this.isWalkable(this.player.x, ny)) { this._syncDist += Math.abs(ny - this.player.y); this.player.y = ny; return true; }
    return false;
  }

  _update(dt, now) {
    let speed = 3.8;
    if (this.scene === 'world') {
      const usesFuel = ['scooter', 'sedan', 'car'].includes(this.player.vehicle);
      speed = (usesFuel && this.player.fuel <= 0) ? VEH_SPEED.walk : (VEH_SPEED[this.player.vehicle] || 2.8);
      const cur = this.cellAt(this.player.x, this.player.y).t;
      if (cur === 'road' || cur === 'bridge') speed *= 1.15;
      if (cur === 'sand' || cur === 'hill') speed *= 0.84;
    }

    let vx = 0, vy = 0;
    if (this.keys.has('w') || this.keys.has('arrowup') || this.keys.has('ц')) { vx -= 1; vy -= 1; }
    if (this.keys.has('s') || this.keys.has('arrowdown') || this.keys.has('ы')) { vx += 1; vy += 1; }
    if (this.keys.has('a') || this.keys.has('arrowleft') || this.keys.has('ф')) { vx -= 1; vy += 1; }
    if (this.keys.has('d') || this.keys.has('arrowright') || this.keys.has('в')) { vx += 1; vy -= 1; }
    if (Math.abs(this.joy.dx) > 0.04 || Math.abs(this.joy.dy) > 0.04) {
      vx += this.joy.dx + this.joy.dy;
      vy += this.joy.dy - this.joy.dx;
    }

    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      this._tryMove(vx / len, vy / len, speed, dt);
      this.player.tx = this.player.x; this.player.ty = this.player.y;
      this.player.moving = true; this.player.walkPhase += dt * speed * 2.8;
    } else if (this.player.moving) {
      const dx = this.player.tx - this.player.x, dy = this.player.ty - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.18) {
        this.player.moving = false;
        if (this.player.pendingAction) { const act = this.player.pendingAction; this.player.pendingAction = null; this.onInteract(act); }
      } else {
        if (!this._tryMove(dx / dist, dy / dist, speed, dt)) this.player.moving = false;
        this.player.walkPhase += dt * speed * 2.8;
      }
    }

    const near = this.getNearestInteractable();
    const nearKey = near ? (near.kind + ':' + (near.obj ? near.obj.id : near.station ? near.station.id : 'x')) : '';
    if (nearKey !== this._lastNearKey) { this._lastNearKey = nearKey; this.onNearChange(near); }

    if (this.meUid && ((this._syncDist > 0.6 && now - this._lastSync > 900) || now - this._lastSync > 20000)) {
      this._lastSync = now;
      const d = this._syncDist; this._syncDist = 0;
      this.onMoveSync(this.player.x, this.player.y, d, this.interior ? this.interior.id : '');
    }

    const nowMs = Date.now();
    for (const [uid, o] of this.others) {
      if (nowMs - (o.seenAt || 0) > 55000) { this.others.delete(uid); continue; }
      o.x = lerp(o.x, o.tx, Math.min(1, dt * 5)); o.y = lerp(o.y, o.ty, Math.min(1, dt * 5));
    }

    for (const car of this.cars) {
      car.pos += car.dir * car.speed * dt;
      if (car.pos > car.max) car.pos = car.min;
      if (car.pos < car.min) car.pos = car.max;
    }

    if (this.flyAnim) {
      const p = clamp((now - this.flyAnim.t0) / this.flyAnim.dur, 0, 1);
      const e = easeOut(p);
      this.cam.x = lerp(this.flyAnim.sx, this.flyAnim.ex, e);
      this.cam.y = lerp(this.flyAnim.sy, this.flyAnim.ey, e);
      this.cam.zoom = lerp(this.flyAnim.sz, this.flyAnim.ez, e);
      this.cam.tx = this.cam.x; this.cam.ty = this.cam.y; this.cam.tzoom = this.cam.zoom;
      if (p >= 1) this.flyAnim = null;
    } else if (this.tour && this.scene === 'world') {
      this.tourT += dt * 0.16;
      this.cam.tx = Math.sin(this.tourT) * 650;
      this.cam.ty = Math.sin(this.tourT * 2) * 300;
      this.cam.tzoom = 0.50 + Math.sin(this.tourT * 1.3) * 0.16;
      this.cam.x = lerp(this.cam.x, this.cam.tx, dt * 2.5);
      this.cam.y = lerp(this.cam.y, this.cam.ty, dt * 2.5);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, dt * 2.5);
    } else {
      if (this.follow) {
        const pw = this.gridToWorld(this.player.x, this.player.y);
        const elev = this.scene === 'world' ? this.cellAt(this.player.x, this.player.y).h * STEP_H : 0;
        this.cam.tx = pw.x; this.cam.ty = pw.y - elev - 10;
      }
      const k = Math.min(1, dt * 7);
      this.cam.x = lerp(this.cam.x, this.cam.tx, k);
      this.cam.y = lerp(this.cam.y, this.cam.ty, k);
      this.cam.zoom = lerp(this.cam.zoom, this.cam.tzoom, k);
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i]; fl.life += dt; fl.y -= 28 * dt;
      if (fl.life >= fl.max) this.floats.splice(i, 1);
    }
  }

  // ───────── РЕНДЕР: МИР ИЛИ ИНТЕРЬЕР ─────────

  _draw(now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (this.scene === 'interior' && this.interior) {
      this._drawInteriorScene(ctx, now);
      ctx.restore();
      return;
    }

    const phase = this.getDayPhase();
    const isNight = phase === 'night', isSunset = phase === 'sunset';

    // Богатый океан с градиентом и анимированными волнами
    const waterGrad = ctx.createLinearGradient(0, 0, this.w, this.h);
    if (isNight) { waterGrad.addColorStop(0, '#040d1d'); waterGrad.addColorStop(1, '#0b1e3b'); }
    else if (isSunset) { waterGrad.addColorStop(0, '#1e2749'); waterGrad.addColorStop(0.5, '#3b2d54'); waterGrad.addColorStop(1, '#1a385c'); }
    else { waterGrad.addColorStop(0, '#0284c7'); waterGrad.addColorStop(0.5, '#0ea5e9'); waterGrad.addColorStop(1, '#0369a1'); }
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.strokeStyle = isNight ? 'rgba(148,197,255,0.12)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 20; i++) {
      const wy = ((i * 49 + this._t * 7) % (this.h + 40)) - 20;
      const wx = ((i * 173 + Math.sin(this._t * 0.8 + i) * 32) % (this.w + 120)) - 60;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + 24, wy - 3, wx + 48, wy); ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // Видимые тайлы (Frustum culling)
    const tl = this.screenToGrid(0, -120), tr = this.screenToGrid(this.w, -120);
    const bl = this.screenToGrid(0, this.h + 140), br = this.screenToGrid(this.w, this.h + 140);
    const minX = Math.max(0, Math.floor(Math.min(tl.x, tr.x, bl.x, br.x)) - 2);
    const maxX = Math.min(MAP - 1, Math.ceil(Math.max(tl.x, tr.x, bl.x, br.x)) + 2);
    const minY = Math.max(0, Math.floor(Math.min(tl.y, tr.y, bl.y, br.y)) - 2);
    const maxY = Math.min(MAP - 1, Math.ceil(Math.max(tl.y, tr.y, bl.y, br.y)) + 2);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const cell = this.cellAt(x, y);
        if (cell.t === 'water') continue;
        this._drawTerrainTile(ctx, x, y, cell, phase);
      }
    }

    // Деревянный причал и лодочка у южного пляжа
    this._drawPierAndBoat(ctx, 26, 48);

    const activeTarget = this._getActiveTarget();
    if (activeTarget) {
      const p1 = this.gridToWorld(this.player.x, this.player.y);
      const e1 = this.cellAt(this.player.x, this.player.y).h * STEP_H;
      const p2 = this.gridToWorld(activeTarget.x, activeTarget.y);
      const e2 = this.cellAt(activeTarget.x, activeTarget.y).h * STEP_H;
      ctx.save();
      ctx.strokeStyle = activeTarget.color; ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]); ctx.lineDashOffset = -this._t * 38;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y - e1); ctx.lineTo(p2.x, p2.y - e2); ctx.stroke();
      ctx.restore();
    }

    const drawables = [];
    drawables.push({ depth: 31 + 30, draw: () => this._drawFountain(ctx, 31, 30, this.cellAt(31, 30).h * STEP_H) });

    // Светофоры, фонари, скамейки и пожарные гидранты вдоль улиц
    const signals = [[16.2, 28.2], [31.2, 28.2], [38.2, 28.2], [31.2, 36.2], [38.2, 36.2]];
    for (const [sx, sy] of signals) {
      const elev = this.cellAt(sx, sy).h * STEP_H;
      drawables.push({ depth: sx + sy + 0.1, draw: () => this._drawTrafficLight(ctx, sx, sy, elev) });
    }
    const lamps = [[27.4, 28.4], [35.4, 28.4], [27.4, 32.4], [35.4, 32.4], [20.4, 41.4], [34.4, 41.4], [15.4, 24.4], [15.4, 32.4]];
    for (const [lx, ly] of lamps) {
      const elev = this.cellAt(lx, ly).h * STEP_H;
      drawables.push({ depth: lx + ly + 0.1, draw: () => this._drawStreetLamp(ctx, lx, ly, elev, isNight || isSunset) });
    }
    const streetProps = [
      [15.4, 22.6, 'bench'], [15.4, 30.6, 'bench'], [28.4, 32.6, 'bench'], [34.4, 32.6, 'bench'],
      [16.6, 25.5, 'hydrant'], [31.6, 33.5, 'hydrant'], [18.2, 27.6, 'hydrant'], [24.2, 40.6, 'bench'],
    ];
    for (const [px, py, kind] of streetProps) {
      const elev = this.cellAt(px, py).h * STEP_H;
      drawables.push({ depth: px + py + 0.08, draw: () => this._drawStreetProp(ctx, px, py, elev, kind) });
    }

    for (const m of MUNICIPAL) {
      const hov = this.hoverObj && this.hoverObj.kind === 'municipal' && this.hoverObj.obj.id === m.id;
      const elev = this.cellAt(m.x + 1, m.y + 1).h * STEP_H;
      drawables.push({
        depth: m.x + m.y + 3.1,
        draw: () => {
          this._drawIsoBox(ctx, m.x, m.y, m.w, m.h, m.height, m.wall, m.roof, m.emoji + ' ' + m.name, hov, isNight || isSunset, m.floors, elev, { isShop: m.id === 'shop', roofProps: true });
          if (m.ferris) this._drawFerrisWheel(ctx, m.x + 1, m.y + 1, elev);
        },
      });
    }

    for (const b of DECO_BUILDINGS) {
      const elev = this.cellAt(b.x, b.y).h * STEP_H;
      drawables.push({
        depth: b.x + b.y + 2.5,
        draw: () => this._drawIsoBox(ctx, b.x, b.y, b.w, b.h, b.height, b.wall, b.roof, b.lighthouse ? '🚨 Маяк' : '', false, isNight || isSunset, b.floors, elev, { roofProps: true }),
      });
    }

    for (const p of this.plots) {
      const hov = this.hoverObj && this.hoverObj.kind === 'plot' && this.hoverObj.obj.id === p.id;
      const elev = this.cellAt(p.x + 1, p.y + 1).h * STEP_H;
      drawables.push({ depth: p.x + p.y + (p.ownerUid ? 3.0 : 1.5), draw: () => this._drawPlot(ctx, p, hov, isNight || isSunset, elev) });
    }

    for (const car of this.cars) {
      const cx = car.axis === 'x' ? car.pos : car.lane, cy = car.axis === 'x' ? car.lane : car.pos;
      const elev = this.cellAt(cx, cy).h * STEP_H;
      drawables.push({ depth: cx + cy, draw: () => this._drawCar(ctx, cx, cy, car.col, isNight || isSunset, elev) });
    }

    for (const [, o] of this.others) {
      if (o.interior) continue;
      const elev = this.cellAt(o.x, o.y).h * STEP_H;
      drawables.push({ depth: o.x + o.y + 0.2, draw: () => this._drawAvatar(ctx, o.x, o.y, o.nick, o.style, o.vehicle, false, this._t * 6, this.bubbles.get(o.uid), now, elev) });
    }

    const myElev = this.cellAt(this.player.x, this.player.y).h * STEP_H;
    drawables.push({ depth: this.player.x + this.player.y + 0.25, draw: () => this._drawAvatar(ctx, this.player.x, this.player.y, this.meNick, this.player.style, this.player.vehicle, true, this.player.walkPhase, this.bubbles.get(this.meUid), now, myElev) });

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    // Птицы в небе над островом
    this._drawBirds(ctx);

    if (activeTarget) this._drawBeacon(ctx, activeTarget);

    for (const fl of this.floats) {
      ctx.save(); ctx.globalAlpha = clamp(1 - fl.life / fl.max, 0, 1);
      ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(15,23,42,0.85)'; ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.col; ctx.fillText(fl.text, fl.x, fl.y); ctx.restore();
    }

    ctx.restore();

    // Тёплые объёмные солнечные лучи (God rays) и атмосферный фильтр
    if (!isNight) {
      ctx.save();
      const rayGrad = ctx.createLinearGradient(0, 0, this.w * 0.72, this.h * 0.78);
      if (isSunset) {
        rayGrad.addColorStop(0, 'rgba(251, 146, 60, 0.24)');
        rayGrad.addColorStop(0.5, 'rgba(253, 186, 116, 0.08)');
        rayGrad.addColorStop(1, 'rgba(139, 92, 246, 0.14)');
      } else {
        rayGrad.addColorStop(0, 'rgba(254, 249, 195, 0.17)');
        rayGrad.addColorStop(0.45, 'rgba(254, 240, 138, 0.05)');
        rayGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
      }
      ctx.fillStyle = rayGrad;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(6, 14, 36, 0.28)';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    this._drawMinimap(ctx, activeTarget);
    ctx.restore();
  }

  // ───────── РЕНДЕР 2.5D ИНТЕРЬЕРА (14×14) ─────────

  _drawInteriorScene(ctx, now) {
    const intr = this.interior;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.w / 2, this.h / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    const floorCols = {
      wood: ['#b47b47', '#a66e3d'], marble: ['#e2e8f0', '#cbd5e1'],
      tile: ['#f1f5f9', '#dbeafe'], carpet: ['#7c3aed', '#6d28d9'], loft: ['#64748b', '#475569'],
    };
    const fc = floorCols[intr.floor] || floorCols.wood;

    // 1. Пол 14×14 в шахматной плитке
    for (let y = 0; y < ROOM; y++) {
      for (let x = 0; x < ROOM; x++) {
        const p1 = this.gridToWorld(x, y), p2 = this.gridToWorld(x + 1, y);
        const p3 = this.gridToWorld(x + 1, y + 1), p4 = this.gridToWorld(x, y + 1);
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath();
        ctx.fillStyle = fc[(x + y) % 2]; ctx.fill();
        if (this.interiorBrush) { ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.8; ctx.stroke(); }
      }
    }

    // 2. Две задние 3D-стены помещения
    const wallH = 74;
    const c0 = this.gridToWorld(0, 0), cX = this.gridToWorld(ROOM, 0), cY = this.gridToWorld(0, ROOM);
    ctx.fillStyle = intr.wall || '#e2e8f0';
    ctx.beginPath(); ctx.moveTo(c0.x, c0.y); ctx.lineTo(cX.x, cX.y); ctx.lineTo(cX.x, cX.y - wallH); ctx.lineTo(c0.x, c0.y - wallH); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15,23,42,0.08)'; ctx.fill();

    ctx.fillStyle = intr.wall || '#e2e8f0';
    ctx.beginPath(); ctx.moveTo(c0.x, c0.y); ctx.lineTo(cY.x, cY.y); ctx.lineTo(cY.x, cY.y - wallH); ctx.lineTo(c0.x, c0.y - wallH); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15,23,42,0.18)'; ctx.fill();

    // Коврик выхода внизу комнаты (x=6..7, y=12..13)
    const e1 = this.gridToWorld(5.5, 11.8), e2 = this.gridToWorld(7.5, 11.8), e3 = this.gridToWorld(7.5, 13.2), e4 = this.gridToWorld(5.5, 13.2);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.55)';
    ctx.beginPath(); ctx.moveTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.lineTo(e3.x, e3.y); ctx.lineTo(e4.x, e4.y); ctx.closePath(); ctx.fill();
    const ec = this.gridToWorld(6.5, 12.5);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🚪 ВЫХОД', ec.x, ec.y + 4);

    // 3. Объекты интерьера и игроки внутри (отсортированы по глубине)
    const drawables = [];
    for (const st of (intr.stations || [])) {
      drawables.push({
        depth: st.x + st.y + 0.5,
        draw: () => this._drawIsoBox(ctx, st.x, st.y, 1, 1, st.h || 20, '#f8fafc', st.color || '#6366f1', (st.emoji || '') + (st.label ? ' ' + st.label : ''), false, false, 1, 0),
      });
    }
    for (const [, o] of this.others) {
      if (o.interior !== intr.id) continue;
      drawables.push({ depth: o.x + o.y + 0.2, draw: () => this._drawAvatar(ctx, o.x, o.y, o.nick, o.style, 'walk', false, this._t * 6, this.bubbles.get(o.uid), now, 0) });
    }
    drawables.push({ depth: this.player.x + this.player.y + 0.25, draw: () => this._drawAvatar(ctx, this.player.x, this.player.y, this.meNick, this.player.style, 'walk', true, this.player.walkPhase, this.bubbles.get(this.meUid), now, 0) });

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    ctx.restore();
  }

  _drawTerrainTile(ctx, x, y, cell, phase) {
    const t = cell.t, h = cell.h;
    const elev = h * STEP_H;
    const p1 = this.gridToWorld(x, y), p2 = this.gridToWorld(x + 1, y);
    const p3 = this.gridToWorld(x + 1, y + 1), p4 = this.gridToWorld(x, y + 1);

    // Рисуем 3D-бортик склона/обрыва только если соседний передний тайл ниже (супер-выразительный 3D-рельеф!)
    const hRight = this.cellAt(x + 1, y).h;
    const hFront = this.cellAt(x, y + 1).h;
    if (h > hFront) {
      const drop = (h - hFront) * STEP_H + 3;
      ctx.fillStyle = t === 'sand' ? '#f59e0b' : t === 'mountain' ? '#475569' : t === 'bridge' ? '#78350f' : h >= 4 ? '#6b4c30' : '#7c5a38';
      ctx.beginPath();
      ctx.moveTo(p4.x, p4.y - elev); ctx.lineTo(p3.x, p3.y - elev);
      ctx.lineTo(p3.x, p3.y - elev + drop); ctx.lineTo(p4.x, p4.y - elev + drop);
      ctx.closePath(); ctx.fill();
    }
    if (h > hRight) {
      const drop = (h - hRight) * STEP_H + 3;
      ctx.fillStyle = t === 'sand' ? '#d97706' : t === 'mountain' ? '#334155' : t === 'bridge' ? '#451a03' : h >= 4 ? '#4e3520' : '#5e4329';
      ctx.beginPath();
      ctx.moveTo(p3.x, p3.y - elev); ctx.lineTo(p2.x, p2.y - elev);
      ctx.lineTo(p2.x, p2.y - elev + drop); ctx.lineTo(p3.x, p3.y - elev + drop);
      ctx.closePath(); ctx.fill();
    }

    const hash = (x * 17 + y * 31) & 15;
    const colors = {
      grass:    phase === 'night' ? '#1e4d33' : phase === 'sunset' ? '#4f8c42' : (hash < 5 ? '#65c452' : hash < 11 ? '#57b546' : '#4ca63d'),
      park:     phase === 'night' ? '#166534' : (hash % 2 ? '#34d399' : '#22c55e'),
      sand:     phase === 'night' ? '#7c6a46' : (hash % 2 ? '#f7dc94' : '#edc975'),
      hill:     phase === 'night' ? '#246640' : (hash % 2 ? '#4ca83e' : '#3e9434'),
      mountain: phase === 'night' ? '#475569' : '#94a3b8',
      road:     phase === 'night' ? '#1b2538' : '#2c3749',
      bridge:   '#9a5321',
      plaza:    phase === 'night' ? '#334155' : (hash % 2 ? '#e2e8f0' : '#f1f5f9'),
    };

    // Белая пенка прибоя у берега океана
    if (h === 1 && (hFront === 0 || hRight === 0)) {
      const pulse = Math.sin(this._t * 2.8 + x * 0.7) * 2.5;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(p4.x, p4.y + 4 + pulse); ctx.lineTo(p3.x, p3.y + 4 + pulse); ctx.lineTo(p2.x, p2.y + 4 + pulse);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y - elev); ctx.lineTo(p2.x, p2.y - elev);
    ctx.lineTo(p3.x, p3.y - elev); ctx.lineTo(p4.x, p4.y - elev);
    ctx.closePath();
    ctx.fillStyle = colors[t] || colors.grass;
    ctx.fill();

    if (t === 'mountain') {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath(); ctx.moveTo(cx, cy - 18); ctx.lineTo(cx + 16, cy + 4); ctx.lineTo(cx - 16, cy + 4); ctx.closePath(); ctx.fill();
    }
    if (t === 'road') {
      // Бордюр и разметка / пешеходная зебра на перекрёстках
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)'; ctx.lineWidth = 1; ctx.stroke();
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      const isCross = (x === 16 || x === 31 || x === 38 || x === 44) && (y === 16 || y === 28 || y === 36 || y === 41);
      if (isCross) {
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        for (let z = -8; z <= 8; z += 5) ctx.fillRect(cx + z - 1.5, cy - 3, 2.5, 6);
      } else {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.65)';
        ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Пышная 3D-растительность (дубы, берёзы, сосны, пальмы, клумбы — богатая плотность!)
    if ((t === 'park' || t === 'hill' || t === 'grass') && (hash === 3 || hash === 11) && x > 4 && y > 4) {
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      const kind = (x + y) % 3;
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(cx + 3, cy + 2, 10, 4.5, 0, 0, Math.PI * 2); ctx.fill();
      if (kind === 0) {
        // Многоярусная сосна
        ctx.fillStyle = '#78350f'; ctx.fillRect(cx - 2, cy - 9, 4, 10);
        ctx.fillStyle = '#14532d'; ctx.beginPath(); ctx.moveTo(cx, cy - 24); ctx.lineTo(cx + 11, cy - 7); ctx.lineTo(cx - 11, cy - 7); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#15803d'; ctx.beginPath(); ctx.moveTo(cx, cy - 30); ctx.lineTo(cx + 8, cy - 15); ctx.lineTo(cx - 8, cy - 15); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(cx, cy - 34); ctx.lineTo(cx + 5, cy - 23); ctx.lineTo(cx - 5, cy - 23); ctx.closePath(); ctx.fill();
      } else if (kind === 1) {
        // Белоствольная берёза
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(cx - 1.8, cy - 13, 3.6, 14);
        ctx.fillStyle = '#1e293b'; ctx.fillRect(cx - 1.8, cy - 9, 2, 1.5); ctx.fillRect(cx, cy - 5, 1.8, 1.5);
        ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(cx, cy - 18, 9.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#86efac'; ctx.beginPath(); ctx.arc(cx - 3, cy - 21, 5.5, 0, Math.PI * 2); ctx.fill();
      } else {
        // Пышный дуб
        ctx.fillStyle = '#78350f'; ctx.fillRect(cx - 2.5, cy - 12, 5, 13);
        ctx.fillStyle = '#15803d'; ctx.beginPath(); ctx.arc(cx - 5, cy - 16, 7.5, 0, Math.PI * 2); ctx.arc(cx + 5, cy - 15, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(cx, cy - 21, 8.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#86efac'; ctx.beginPath(); ctx.arc(cx - 2, cy - 24, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (t === 'sand' && hash === 7) {
      // Пальма на пляже
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.quadraticCurveTo(cx + 4, cy - 11, cx + 6, cy - 20); ctx.stroke();
      ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 2.2;
      [[-10, -4], [10, -3], [-8, -11], [9, -10], [0, -13]].forEach(([dx, dy]) => {
        ctx.beginPath(); ctx.moveTo(cx + 6, cy - 20); ctx.quadraticCurveTo(cx + 6 + dx * 0.6, cy - 24 + dy * 0.5, cx + 6 + dx, cy - 18 + dy); ctx.stroke();
      });
    } else if ((t === 'park' || t === 'grass') && hash === 9) {
      // Цветочная клумба
      const cx = (p1.x + p3.x) / 2, cy = (p1.y + p3.y) / 2 - elev;
      ['#f43f5e', '#facc15', '#c084fc', '#38bdf8'].forEach((fc, idx) => {
        ctx.fillStyle = fc; ctx.beginPath(); ctx.arc(cx - 5 + idx * 3.5, cy - 2 + (idx % 2) * 3, 2.3, 0, Math.PI * 2); ctx.fill();
      });
    }
  }

  _getActiveTarget() {
    const m = this.world && this.world.citizen && this.world.citizen.mission;
    if (m) {
      const t = m.stage === 'pickup' ? m.from : m.to;
      return { x: t.x, y: t.y, label: (m.stage === 'pickup' ? 'А: Забрать (' : 'Б: Доставить (') + t.name + ')', color: m.stage === 'pickup' ? '#facc15' : '#4ade80' };
    }
    if (this.gpsTarget) return { x: this.gpsTarget.x, y: this.gpsTarget.y, label: '📍 ' + this.gpsTarget.label, color: '#38bdf8' };
    return null;
  }

  _drawBeacon(ctx, target) {
    const pt = this.gridToWorld(target.x, target.y);
    const elev = this.cellAt(target.x, target.y).h * STEP_H;
    const py = pt.y - elev;
    const pulse = 0.65 + 0.35 * Math.sin(this._t * 6);
    ctx.save();
    const g = ctx.createLinearGradient(pt.x, py, pt.x, py - 140);
    g.addColorStop(0, target.color); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.44 * pulse; ctx.fillStyle = g; ctx.fillRect(pt.x - 10, py - 140, 20, 140);
    ctx.globalAlpha = 1;
    const distM = Math.round(Math.hypot(this.player.x - target.x, this.player.y - target.y) * 12);
    const txt = `${target.label} · ${distM} м`;
    ctx.font = 'bold 11px system-ui, sans-serif';
    const tw = ctx.measureText(txt).width + 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath(); ctx.roundRect(pt.x - tw / 2, py - 84, tw, 20, 7); ctx.fill();
    ctx.fillStyle = target.color; ctx.textAlign = 'center'; ctx.fillText(txt, pt.x, py - 70);
    ctx.restore();
  }

  _drawFerrisWheel(ctx, gx, gy, elev) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y - elev - 56);
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-14, 34); ctx.lineTo(0, 0); ctx.lineTo(14, 34); ctx.stroke();
    const cols = ['#ef4444', '#facc15', '#38bdf8', '#4ade80', '#ec4899', '#a855f7'];
    for (let i = 0; i < 6; i++) {
      const a = this._t * 0.7 + (i * Math.PI * 2) / 6;
      const cx = Math.cos(a) * 26, cy = Math.sin(a) * 26;
      ctx.fillStyle = cols[i]; ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawPlot(ctx, p, hovered, lit, elev) {
    if (!p.ownerUid) {
      const p1 = this.gridToWorld(p.x, p.y), p2 = this.gridToWorld(p.x + 2, p.y);
      const p3 = this.gridToWorld(p.x + 2, p.y + 2), p4 = this.gridToWorld(p.x, p.y + 2);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y - elev); ctx.lineTo(p2.x, p2.y - elev);
      ctx.lineTo(p3.x, p3.y - elev); ctx.lineTo(p4.x, p4.y - elev); ctx.closePath();
      ctx.fillStyle = hovered ? 'rgba(253, 224, 71, 0.30)' : 'rgba(134, 239, 172, 0.16)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.2; ctx.stroke();

      // Объёмная 3D живая изгородь ИЛИ деревянный заборчик по заднему периметру (как в image_0.png!)
      const isHedge = (p.x + p.y) % 2 === 0;
      const fh = isHedge ? 9 : 7;
      ctx.fillStyle = isHedge ? '#15803d' : '#a16207';
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y - elev); ctx.lineTo(p2.x, p2.y - elev); ctx.lineTo(p2.x, p2.y - elev - fh); ctx.lineTo(p1.x, p1.y - elev - fh); ctx.closePath(); ctx.fill();
      ctx.fillStyle = isHedge ? '#166534' : '#854d0e';
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y - elev); ctx.lineTo(p4.x, p4.y - elev); ctx.lineTo(p4.x, p4.y - elev - fh); ctx.lineTo(p1.x, p1.y - elev - fh); ctx.closePath(); ctx.fill();

      const c = this.gridToWorld(p.x + 1, p.y + 1);
      const cy = c.y - elev;
      // Стройматериалы: штабель брёвен + оранжевый конус + паллета кирпичей
      ctx.fillStyle = '#b45309'; ctx.fillRect(c.x - 20, cy - 4, 14, 5); ctx.fillStyle = '#d97706'; ctx.fillRect(c.x - 19, cy - 8, 12, 4);
      ctx.fillStyle = '#dc2626'; ctx.fillRect(c.x + 8, cy - 5, 11, 6);
      ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.moveTo(c.x + 1, cy - 11); ctx.lineTo(c.x + 5, cy - 2); ctx.lineTo(c.x - 3, cy - 2); ctx.closePath(); ctx.fill();

      // Парящий объёмный 3D-ценник
      const bob = Math.sin(this._t * 3.0 + p.x) * 2.5;
      const py = cy - 22 + bob;
      ctx.save();
      ctx.fillStyle = hovered ? '#22c55e' : 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = hovered ? '#fef08a' : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.roundRect(c.x - 32, py - 10, 64, 19, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fde047'; ctx.font = 'bold 10.5px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🏷️ ' + p.price, c.x, py + 3);
      ctx.restore();
      return;
    }
    const h = 26 + (p.level || 1) * 15;
    const label = (BIZ_EMOJI[p.bldType] || '🏡') + ' ' + (p.title || (p.owner ? p.owner.nick : 'Дом'));
    this._drawIsoBox(ctx, p.x + 0.1, p.y + 0.1, 1.8, 1.8, h, p.wallColor || '#f8fafc', p.roofColor || '#c2410c', label, hovered, lit, p.level || 1, elev, { roofProps: true });
  }

  _drawIsoBox(ctx, gx, gy, gw, gh, height, wall, roof, label, hovered, lit, floors, elev, extra = {}) {
    const p1 = this.gridToWorld(gx, gy), p2 = this.gridToWorld(gx + gw, gy);
    const p3 = this.gridToWorld(gx + gw, gy + gh), p4 = this.gridToWorld(gx, gy + gh);
    const y1 = p1.y - elev, y2 = p2.y - elev, y3 = p3.y - elev, y4 = p4.y - elev;

    // Глубокая мягкая тень здания
    ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.beginPath(); ctx.moveTo(p1.x + 8, y1 + 5); ctx.lineTo(p2.x + 15, y2 + 6); ctx.lineTo(p3.x + 12, y3 + 9); ctx.lineTo(p4.x + 3, y4 + 8); ctx.closePath(); ctx.fill();

    // Левая стена
    ctx.fillStyle = wall;
    ctx.beginPath(); ctx.moveTo(p4.x, y4); ctx.lineTo(p3.x, y3); ctx.lineTo(p3.x, y3 - height); ctx.lineTo(p4.x, y4 - height); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)'; ctx.fill();

    // Правая стена
    ctx.fillStyle = wall;
    ctx.beginPath(); ctx.moveTo(p3.x, y3); ctx.lineTo(p2.x, y2); ctx.lineTo(p2.x, y2 - height); ctx.lineTo(p3.x, y3 - height); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)'; ctx.fill();

    // Стеклянные окна с бликами и тёплым интерьером внутри
    if (height >= 26) {
      const rows = Math.max(1, Math.min(6, floors || 2));
      for (let f = 0; f < rows; f++) {
        const wy = -10 - f * ((height - 14) / rows);
        for (let k = 1; k <= 2; k++) {
          const t = k / 3;
          const lx = lerp(p4.x, p3.x, t), ly = lerp(y4, y3, t) + wy;
          const rx = lerp(p3.x, p2.x, t), ry = lerp(y3, y2, t) + wy;
          const ww = extra.isShop && f === 0 ? 10 : 7, wh = extra.isShop && f === 0 ? 10 : 7;
          ctx.fillStyle = lit ? '#fde047' : (extra.isShop ? '#f472b6' : '#38bdf8');
          ctx.fillRect(lx - ww / 2, ly - wh / 2, ww, wh);
          ctx.fillRect(rx - ww / 2, ry - wh / 2, ww, wh);
          // Диагональный глянцевый блик стекла
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.fillRect(lx - ww / 2 + 1, ly - wh / 2 + 1, 2, wh - 2);
          ctx.fillRect(rx - ww / 2 + 1, ry - wh / 2 + 1, 2, wh - 2);
        }
      }
    }

    // Крыша + парапет
    ctx.fillStyle = roof;
    ctx.beginPath(); ctx.moveTo(p1.x, y1 - height); ctx.lineTo(p2.x, y2 - height); ctx.lineTo(p3.x, y3 - height); ctx.lineTo(p4.x, y4 - height); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = hovered ? '#fde047' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = hovered ? 2.6 : 1; ctx.stroke();

    // Вентиляция (HVAC) и антенна на крыше
    if (extra.roofProps && height >= 32) {
      const rcX = (p1.x + p3.x) / 2, rcY = (y1 + y3) / 2 - height;
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(rcX - 8, rcY - 5, 10, 6);
      ctx.fillStyle = '#64748b'; ctx.fillRect(rcX - 6, rcY - 4, 6, 3);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(rcX + 7, rcY - 2); ctx.lineTo(rcX + 7, rcY - 14); ctx.stroke();
    }

    if (label) {
      const cx = (p1.x + p3.x) / 2, cy = (y1 + y3) / 2 - height - 13;
      const short = label.length > 18 ? label.slice(0, 17) + '…' : label;
      ctx.font = 'bold 10.5px system-ui, sans-serif';
      const tw = ctx.measureText(short).width + 14;
      ctx.fillStyle = extra.isShop ? 'rgba(219, 39, 119, 0.92)' : hovered ? 'rgba(234, 179, 8, 0.96)' : 'rgba(15, 23, 42, 0.84)';
      ctx.strokeStyle = extra.isShop ? '#fbcfe8' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 11, tw, 18, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = hovered && !extra.isShop ? '#0f172a' : '#f8fafc'; ctx.textAlign = 'center'; ctx.fillText(short, cx, cy + 2);
    }
  }

  _drawPierAndBoat(ctx, gx, gy) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y);
    ctx.fillStyle = '#92400e';
    ctx.beginPath(); ctx.moveTo(-12, -10); ctx.lineTo(14, -22); ctx.lineTo(36, 4); ctx.lineTo(10, 16); ctx.closePath(); ctx.fill();
    const bob = Math.sin(this._t * 2.4) * 3;
    ctx.translate(34, 18 + bob);
    ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.ellipse(0, 0, 18, 7, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.ellipse(0, -1, 12, 4, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawTrafficLight(ctx, gx, gy, elev) {
    const c = this.gridToWorld(gx, gy);
    const cy = c.y - elev;
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(c.x, cy); ctx.lineTo(c.x, cy - 22); ctx.stroke();
    ctx.fillStyle = '#0f172a'; ctx.fillRect(c.x - 3, cy - 27, 6, 12);
    const phase = Math.floor(this._t * 0.5) % 3;
    ctx.fillStyle = phase === 0 ? '#ef4444' : phase === 1 ? '#facc15' : '#22c55e';
    ctx.beginPath(); ctx.arc(c.x, cy - 24 + phase * 3.5, 2, 0, Math.PI * 2); ctx.fill();
  }

  _drawStreetLamp(ctx, gx, gy, elev, lit) {
    const c = this.gridToWorld(gx, gy);
    const cy = c.y - elev;
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(c.x, cy); ctx.lineTo(c.x, cy - 26); ctx.stroke();
    ctx.fillStyle = lit ? '#fde047' : '#e2e8f0';
    ctx.beginPath(); ctx.arc(c.x, cy - 28, 3.2, 0, Math.PI * 2); ctx.fill();
    if (lit) {
      const g = ctx.createRadialGradient(c.x, cy - 28, 1, c.x, cy - 28, 32);
      g.addColorStop(0, 'rgba(253,224,71,0.52)'); g.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, cy - 28, 32, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawStreetProp(ctx, gx, gy, elev, kind) {
    const c = this.gridToWorld(gx, gy);
    const cy = c.y - elev;
    if (kind === 'hydrant') {
      ctx.fillStyle = '#dc2626'; ctx.fillRect(c.x - 2.5, cy - 9, 5, 9);
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(c.x, cy - 9, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(c.x - 4, cy - 7, 8, 2);
    } else {
      // Деревянная скамейка
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(c.x, cy + 1, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#78350f'; ctx.fillRect(c.x - 8, cy - 5, 16, 4);
      ctx.fillStyle = '#b45309'; ctx.fillRect(c.x - 8, cy - 9, 16, 3);
    }
  }

  _drawBirds(ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a = this._t * 0.35 + i * 1.6;
      const bx = Math.cos(a) * 380 + i * 40, by = Math.sin(a * 1.3) * 190 - 180;
      const wing = Math.sin(this._t * 10 + i * 2) * 3.5;
      ctx.beginPath();
      ctx.moveTo(bx - 6, by + wing); ctx.quadraticCurveTo(bx - 2, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 2, by - 3, bx + 6, by + wing); ctx.stroke();
    }
    ctx.restore();
  }

  _drawFountain(ctx, gx, gy, elev) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y - elev);
    ctx.fillStyle = '#94a3b8'; ctx.beginPath(); ctx.ellipse(0, 2, 30, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.ellipse(0, 0, 24, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      const h = 16 + Math.sin(this._t * 6 + i) * 4;
      ctx.beginPath(); ctx.moveTo(0, -2); ctx.quadraticCurveTo(i * 9, -h - 7, i * 14, 0); ctx.stroke();
    }
    ctx.restore();
  }

  _drawCar(ctx, gx, gy, col, lit, elev) {
    const c = this.gridToWorld(gx, gy);
    ctx.save(); ctx.translate(c.x, c.y - elev);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 3, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-11, -7, 22, 10, 4); ctx.fill();
    ctx.fillStyle = '#bae6fd'; ctx.beginPath(); ctx.roundRect(-6, -12, 12, 6, 3); ctx.fill();
    if (lit) { ctx.fillStyle = 'rgba(254, 240, 138, 0.8)'; ctx.beginPath(); ctx.arc(10, -2, 2.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  _drawAvatar(ctx, gx, gy, nick, style, vehicle, isMe, phase, bubble, now, elev) {
    const c = this.gridToWorld(gx, gy);
    const coat = (style && style.coat) || (isMe ? '#6366f1' : '#10b981');
    const hat = (style && style.hat) || 'none';
    const isCar = vehicle === 'car' || vehicle === 'sedan';
    const bob = Math.abs(Math.sin(phase)) * (isCar ? 0.8 : 3.2);

    ctx.save(); ctx.translate(c.x, c.y - elev);
    if (isMe) { ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 2, 14, 7, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(0, 2, isCar ? 15 : 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();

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
      if (hat === 'crown') { ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.moveTo(-5, -31 - bob); ctx.lineTo(-4, -37 - bob); ctx.lineTo(0, -33 - bob); ctx.lineTo(4, -37 - bob); ctx.lineTo(5, -31 - bob); ctx.closePath(); ctx.fill(); }
      else if (hat === 'cap') { ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(0, -29 - bob, 6.5, Math.PI, 0); ctx.fill(); ctx.fillRect(0, -30 - bob, 9, 2.5); }
      else if (hat === 'beret') { ctx.fillStyle = '#a855f7'; ctx.beginPath(); ctx.ellipse(0, -32 - bob, 8, 3.5, -0.15, 0, Math.PI * 2); ctx.fill(); }
      else if (hat === 'headphones') { ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, -26 - bob, 7.5, Math.PI, 0); ctx.stroke(); }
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
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.roundRect(-bw / 2, ny - 32, bw, 19, 7); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.fillText(txt, 0, ny - 19);
    }
    ctx.restore();
  }

  _drawMinimap(ctx, activeTarget) {
    const s = this.w < 600 ? 88 : 114;
    const r = s / 2;
    const x0 = this.w - s - 12, y0 = 52;
    const cx = x0 + r, cy = y0 + r;
    this._miniRect = { x: x0, y: y0, s };

    ctx.save();
    // Круглая 3D-миникарта в глянцевой оправе
    ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'; ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)'; ctx.lineWidth = 2.5; ctx.stroke();

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#073b61'; ctx.fillRect(x0, y0, s, s);
    const cell = s / MAP;
    for (let y = 0; y < MAP; y += 2) {
      for (let x = 0; x < MAP; x += 2) {
        const c = this.cellAt(x, y);
        if (c.t === 'water') continue;
        ctx.fillStyle = c.t === 'road' || c.t === 'bridge' ? '#94a3b8' : c.t === 'mountain' ? '#f1f5f9' : c.t === 'sand' ? '#fde68a' : (c.h >= 4 ? '#15803d' : '#22c55e');
        ctx.fillRect(x0 + x * cell, y0 + y * cell, cell * 2.1, cell * 2.1);
      }
    }
    ctx.fillStyle = '#f472b6';
    for (const [, o] of this.others) { if (!o.interior) { ctx.beginPath(); ctx.arc(x0 + o.x * cell, y0 + o.y * cell, 2.2, 0, Math.PI * 2); ctx.fill(); } }
    if (activeTarget) {
      ctx.fillStyle = activeTarget.color;
      ctx.beginPath(); ctx.arc(x0 + activeTarget.x * cell, y0 + activeTarget.y * cell, 3.6 + Math.sin(this._t * 7) * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    const px = x0 + this.player.x * cell, py = y0 + this.player.y * cell;
    ctx.strokeStyle = 'rgba(56,189,248,0.5)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(px, py, 6 + Math.sin(this._t * 4) * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#38bdf8'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Глянцевый блик сверху и буква N
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)'; ctx.beginPath(); ctx.arc(cx, y0 - 1, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', cx, y0 + 2);
    ctx.restore();
  }
}
