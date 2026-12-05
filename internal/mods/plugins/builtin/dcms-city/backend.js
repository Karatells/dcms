// Серверная логика плагина «Город DCMS» v3.0
// Карта 64×64, многоуровневый 3D-рельеф + терраформинг высот, интерьеры всех зданий и редактор мебели участков.
dcms.log("Запуск мегаполиса «Город DCMS» v3.0.0");

var MAP_SIZE = 64;

var JOBS = [
  { id: "courier",  name: "Курьер доставки",         emoji: "📦", reqLvl: 1,  reqInt: 0, reqCha: 0, reqBus: 0, reqVeh: false, pay: 80,  xp: 18, energy: 12, desc: "Забирай посылки со Склада и доставляй по всему острову" },
  { id: "pizza",    name: "Доставщик пиццы",         emoji: "🍕", reqLvl: 2,  reqInt: 1, reqCha: 2, reqBus: 0, reqVeh: false, pay: 125, xp: 26, energy: 14, desc: "Горячая пицца из Пиццерии: +30% за быструю доставку!" },
  { id: "taxi",     name: "Водитель такси",          emoji: "🚕", reqLvl: 3,  reqInt: 2, reqCha: 3, reqBus: 1, reqVeh: true,  pay: 190, xp: 38, energy: 15, desc: "Перевозка пассажиров между районами (нужен свой транспорт)" },
  { id: "dev",      name: "IT-инженер выезда",       emoji: "💻", reqLvl: 5,  reqInt: 6, reqCha: 2, reqBus: 2, reqVeh: false, pay: 290, xp: 54, energy: 18, desc: "Настройка серверов между Университетом, Банком и офисами" },
  { id: "producer", name: "Медиа-продюсер",          emoji: "🎬", reqLvl: 7,  reqInt: 5, reqCha: 8, reqBus: 4, reqVeh: true,  pay: 440, xp: 74, energy: 20, desc: "Съёмки репортажей по знаковым локациям мегаполиса" },
  { id: "director", name: "Инвестиционный директор", emoji: "🏦", reqLvl: 10, reqInt: 9, reqCha: 7, reqBus: 8, reqVeh: true,  pay: 680, xp: 102, energy: 22, desc: "VIP-сделки между Банком, Мэрией и Островом миллионеров" }
];

var VEHICLES = [
  { id: "walk",    name: "Пешком",          emoji: "🚶", price: 0,    speed: 2.8,  usesFuel: false },
  { id: "bike",    name: "Велосипед",       emoji: "🚲", price: 320,  speed: 4.8,  usesFuel: false },
  { id: "scooter", name: "Электроскутер",   emoji: "🛵", price: 950,  speed: 7.0,  usesFuel: true  },
  { id: "sedan",   name: "Городской седан", emoji: "🚙", price: 1950, speed: 9.4,  usesFuel: true  },
  { id: "car",     name: "Спорткар GT",     emoji: "🏎️", price: 3800, speed: 12.2, usesFuel: true  }
];

var BUILDING_TYPES = [
  { id: "house",  name: "Жилой дом",      emoji: "🏡", isBiz: false, buildCost: 240,  incomeHr: 24,  reqBus: 0, desc: "Личный дом с редактором интерьера и бесплатным отдыхом" },
  { id: "coffee", name: "Кофейня",        emoji: "☕", isBiz: true,  buildCost: 520,  incomeHr: 80,  reqBus: 1, desc: "Гости заходят внутрь и покупают кофе (+выручка в кассу)" },
  { id: "bakery", name: "Пекарня",        emoji: "🥐", isBiz: true,  buildCost: 820,  incomeHr: 128, reqBus: 2, desc: "Ароматная выпечка: стабильный доход каждый час" },
  { id: "barber", name: "Барбершоп",      emoji: "✂️", isBiz: true,  buildCost: 1250, incomeHr: 195, reqBus: 3, desc: "Стильный салон в центре района" },
  { id: "it",     name: "IT-студия",      emoji: "💻", isBiz: true,  buildCost: 1950, incomeHr: 305, reqBus: 5, desc: "Разработка стартапов и приложений" },
  { id: "club",   name: "Ночной клуб",    emoji: "🎵", isBiz: true,  buildCost: 3100, incomeHr: 480, reqBus: 7, desc: "Главная вечерняя площадка города" },
  { id: "mall",   name: "Торговый центр", emoji: "🛍️", isBiz: true,  buildCost: 4900, incomeHr: 800, reqBus: 9, desc: "Вершина бизнес-империи мегаполиса!" }
];

// Каталог мебели и оборудования для редактора интерьера участка (14×14)
var FURNITURE_CATALOG = [
  { id: "counter",  name: "Касса / Стойка",   emoji: "💰", price: 90,  interactive: "vault",   desc: "Сбор выручки и обслуживание" },
  { id: "coffee_m", name: "Витрина сервиса",  emoji: "☕", price: 140, interactive: "service", desc: "Гости подходят и покупают услуги (+35 DC в кассу)" },
  { id: "bed",      name: "Кровать / Диван",  emoji: "🛏️", price: 120, interactive: "rest",    desc: "Бесплатно восстанавливает энергию дома!" },
  { id: "guest",    name: "Стойка отзывов",   emoji: "📖", price: 60,  interactive: "guest",   desc: "Гостевая книга и оценки гостей" },
  { id: "desk",     name: "Рабочий стол ПК",  emoji: "💻", price: 160, interactive: "none",    desc: "Декор и +3% к доходу бизнеса" },
  { id: "plant",    name: "Пальма в кадке",   emoji: "🪴", price: 45,  interactive: "none",    desc: "Уютный зелёный декор" },
  { id: "speaker",  name: "Аудиосистема",     emoji: "🎵", price: 180, interactive: "none",    desc: "Атмосфера и +4% к доходу" },
  { id: "wall",     name: "Перегородка",      emoji: "🧱", price: 30,  interactive: "none",    desc: "Зонирование комнат внутри здания" }
];

var CAFE_MENU = [
  { id: "espresso",  name: "Двойной эспрессо", emoji: "☕", price: 25, energy: 30, mood: 12 },
  { id: "croissant", name: "Сытный завтрак",   emoji: "🥐", price: 55, energy: 65, mood: 25 },
  { id: "feast",     name: "Ужин шеф-повара",  emoji: "🍽️", price: 95, energy: 100, mood: 48 }
];

var COURSES = [
  { id: "intellect", name: "Курс программирования и логики", emoji: "🧠", cost: 110, energy: 20, xp: 26 },
  { id: "charisma",  name: "Тренинг ораторского мастерства", emoji: "💬", cost: 110, energy: 20, xp: 26 },
  { id: "business",  name: "Школа предпринимательства",      emoji: "📊", cost: 130, energy: 22, xp: 30 }
];

// 10 ключевых муниципальных зданий по огромному острову 64×64
var LANDMARKS = [
  { id: "hall",   x: 28, y: 26, name: "Мэрия и Биржа труда", emoji: "🏛️" },
  { id: "cafe",   x: 34, y: 26, name: "Кафе «Уют»",          emoji: "☕" },
  { id: "uni",    x: 22, y: 17, name: "Университет DCMS",    emoji: "🎓" },
  { id: "shop",   x: 18, y: 31, name: "Автосалон и Стиль",   emoji: "🛍️" },
  { id: "bank",   x: 34, y: 33, name: "Центральный Банк",    emoji: "🏦" },
  { id: "clinic", x: 27, y: 34, name: "Городская клиника",   emoji: "🏥" },
  { id: "gas",    x: 16, y: 39, name: "АЗС «DCMS Oil»",      emoji: "⛽" },
  { id: "port",   x: 45, y: 42, name: "Порт и Склад",        emoji: "🏭" },
  { id: "pizza",  x: 41, y: 26, name: "Пиццерия «Марио»",    emoji: "🍕" },
  { id: "park",   x: 41, y: 18, name: "Парк и Колесо",       emoji: "🎡" }
];

// 28 участков игроков в 5 разновысотных районах (от набережной до Зелёных холмов и Острова миллионеров!)
var PLOT_SPECS = [
  // Старый город (запад, ур. высоты 2)
  { id: "p1",  x: 12, y: 21, district: "Старый город",       price: 420 },
  { id: "p2",  x: 12, y: 25, district: "Старый город",       price: 450 },
  { id: "p3",  x: 12, y: 29, district: "Старый город",       price: 480 },
  { id: "p4",  x: 12, y: 33, district: "Старый город",       price: 510 },
  { id: "p5",  x: 16, y: 22, district: "Старый город",       price: 560 },
  { id: "p6",  x: 16, y: 26, district: "Старый город",       price: 600 },

  // Зелёные холмы (северная возвышенность, высота 4!)
  { id: "p7",  x: 26, y: 14, district: "Зелёные холмы",      price: 720 },
  { id: "p8",  x: 30, y: 14, district: "Зелёные холмы",      price: 760 },
  { id: "p9",  x: 34, y: 14, district: "Зелёные холмы",      price: 800 },
  { id: "p10", x: 27, y: 18, district: "Зелёные холмы",      price: 860 },
  { id: "p11", x: 33, y: 18, district: "Зелёные холмы",      price: 900 },

  // Деловой сити (центральное плато, высота 3)
  { id: "p12", x: 40, y: 31, district: "Деловой сити",       price: 980 },
  { id: "p13", x: 44, y: 31, district: "Деловой сити",       price: 1060 },
  { id: "p14", x: 40, y: 35, district: "Деловой сити",       price: 1140 },
  { id: "p15", x: 44, y: 35, district: "Деловой сити",       price: 1200 },
  { id: "p16", x: 46, y: 22, district: "Деловой сити",       price: 1260 },
  { id: "p17", x: 46, y: 26, district: "Деловой сити",       price: 1320 },

  // Пляжная набережная (южный берег, высота 1–2)
  { id: "p18", x: 20, y: 42, district: "Пляжная набережная", price: 1380 },
  { id: "p19", x: 24, y: 42, district: "Пляжная набережная", price: 1450 },
  { id: "p20", x: 29, y: 42, district: "Пляжная набережная", price: 1520 },
  { id: "p21", x: 34, y: 42, district: "Пляжная набережная", price: 1580 },
  { id: "p22", x: 38, y: 42, district: "Пляжная набережная", price: 1650 },

  // Остров миллионеров (восточный утёс за проливом, высота 4!)
  { id: "p23", x: 52, y: 23, district: "Остров миллионеров", price: 2150 },
  { id: "p24", x: 52, y: 28, district: "Остров миллионеров", price: 2300 },
  { id: "p25", x: 52, y: 33, district: "Остров миллионеров", price: 2450 },
  { id: "p26", x: 56, y: 25, district: "Остров миллионеров", price: 2700 },
  { id: "p27", x: 56, y: 30, district: "Остров миллионеров", price: 2900 },
  { id: "p28", x: 56, y: 35, district: "Остров миллионеров", price: 3200 }
];

var PLOT_MAP = {}, JOB_MAP = {}, BLD_MAP = {}, VEH_MAP = {}, LM_MAP = {}, FURN_MAP = {};
for (var i0 = 0; i0 < PLOT_SPECS.length; i0++) PLOT_MAP[PLOT_SPECS[i0].id] = PLOT_SPECS[i0];
for (var i1 = 0; i1 < JOBS.length; i1++) JOB_MAP[JOBS[i1].id] = JOBS[i1];
for (var i2 = 0; i2 < BUILDING_TYPES.length; i2++) BLD_MAP[BUILDING_TYPES[i2].id] = BUILDING_TYPES[i2];
for (var i3 = 0; i3 < VEHICLES.length; i3++) VEH_MAP[VEHICLES[i3].id] = VEHICLES[i3];
for (var i4 = 0; i4 < LANDMARKS.length; i4++) LM_MAP[LANDMARKS[i4].id] = LANDMARKS[i4];
for (var i5 = 0; i5 < FURNITURE_CATALOG.length; i5++) FURN_MAP[FURNITURE_CATALOG[i5].id] = FURNITURE_CATALOG[i5];

function cfgNum(k, def) { var v = Number(dcms.config.get(k)); return isNaN(v) ? def : v; }
function xpNeed(lvl) { return Math.floor(95 * Math.pow(lvl, 1.42)); }
function titleForLevel(lvl) {
  if (lvl >= 15) return "Почётный мэр";
  if (lvl >= 11) return "Магнат мегаполиса";
  if (lvl >= 8)  return "Предприниматель";
  if (lvl >= 5)  return "Специалист";
  if (lvl >= 3)  return "Горожанин";
  return "Приезжий";
}
function isMayor(ctx, c) { return !!(ctx.isAdmin || (c && (c.level || 1) >= 15)); }

function defaultInterior(bldType) {
  var furn = [
    { id: "f1", kind: "counter", x: 6, y: 3 },
    { id: "f2", kind: "guest",   x: 10, y: 5 },
    { id: "f3", kind: "plant",   x: 2, y: 2 },
    { id: "f4", kind: "plant",   x: 11, y: 2 }
  ];
  if (bldType === "house") furn.push({ id: "f5", kind: "bed", x: 3, y: 6 });
  else furn.push({ id: "f5", kind: "coffee_m", x: 3, y: 5 });
  return { floor: "wood", wall: "#e2e8f0", furniture: furn };
}

function loadCitizen(uid) {
  var c = dcms.store.get("citizens", String(uid));
  var now = dcms.now();
  if (!c) {
    c = {
      uid: uid, cash: Math.max(100, Math.round(cfgNum("start_cash", 450))),
      level: 1, xp: 0, energy: 100, mood: 85, fuel: 100,
      skills: { intellect: 1, charisma: 1, business: 1 },
      job: "courier", vehicle: "walk", ownedVehicles: ["walk"],
      style: { coat: "#6366f1", hat: "none" },
      reputation: 0, mission: null, lastRegen: now, lastRest: 0,
      stats: { shifts: 0, earned: 0, visits: 0 }, likedPlots: {},
      createdAt: now, updatedAt: now
    };
    dcms.store.set("citizens", String(uid), c);
    return c;
  }
  if (!c.skills) c.skills = { intellect: 1, charisma: 1, business: 1 };
  if (!c.style) c.style = { coat: "#6366f1", hat: "none" };
  if (!c.ownedVehicles) c.ownedVehicles = ["walk"];
  if (!c.likedPlots) c.likedPlots = {};
  if (!c.stats) c.stats = { shifts: 0, earned: 0, visits: 0 };
  if (c.fuel === undefined || c.fuel === null) c.fuel = 100;

  var elapsed = Math.max(0, now - (c.lastRegen || now));
  if (elapsed >= 40) {
    var gain = Math.floor(elapsed / 40);
    c.energy = Math.min(100, (c.energy || 0) + gain);
    c.mood = Math.max(35, Math.min(100, (c.mood || 70) + Math.floor(gain / 4)));
    c.lastRegen = now - (elapsed % 40);
  }
  return c;
}
function saveCitizen(c) { c.updatedAt = dcms.now(); dcms.store.set("citizens", String(c.uid), c); }
function addXp(c, amt) {
  var up = false;
  c.xp = (c.xp || 0) + amt;
  while (c.xp >= xpNeed(c.level)) { c.xp -= xpNeed(c.level); c.level += 1; c.cash += 90 * c.level; c.energy = 100; up = true; }
  return up;
}

function loadPlot(pid) {
  var spec = PLOT_MAP[pid];
  if (!spec) return null;
  var p = dcms.store.get("plots", pid);
  if (!p) {
    return {
      id: spec.id, x: spec.x, y: spec.y, district: spec.district, price: spec.price,
      ownerUid: 0, bldType: "", level: 0, title: "", motto: "",
      roofColor: "#e11d48", wallColor: "#f8fafc",
      vault: 0, lastCollect: 0, likes: 0, guestbook: [],
      interior: defaultInterior("house")
    };
  }
  p.x = spec.x; p.y = spec.y; p.district = spec.district; p.price = spec.price;
  if (!p.guestbook) p.guestbook = [];
  if (!p.interior || !p.interior.furniture) p.interior = defaultInterior(p.bldType || "house");
  return p;
}

function calcPendingIncome(p, now) {
  if (!p || !p.ownerUid || !p.bldType) return 0;
  var bt = BLD_MAP[p.bldType];
  if (!bt) return 0;
  var hrs = Math.min(48, Math.max(0, (now - (p.lastCollect || now)) / 3600));
  var mult = Math.max(0.2, cfgNum("salary_mult", 1));
  var lvlMult = 1 + Math.max(0, (p.level || 1) - 1) * 0.45;
  // Бонус от декора/оборудования внутри интерьера!
  var decoBonus = 1.0;
  var furn = (p.interior && p.interior.furniture) || [];
  for (var i = 0; i < furn.length; i++) {
    if (furn[i].kind === "desk") decoBonus += 0.03;
    if (furn[i].kind === "speaker") decoBonus += 0.04;
  }
  return Math.floor(bt.incomeHr * lvlMult * Math.min(1.6, decoBonus) * mult * hrs);
}

function listAllPlots() {
  var now = dcms.now();
  var out = [];
  for (var i = 0; i < PLOT_SPECS.length; i++) {
    var p = loadPlot(PLOT_SPECS[i].id);
    if (p.ownerUid) { p.owner = dcms.users.ref(p.ownerUid); p.pendingIncome = calcPendingIncome(p, now); }
    out.push(p);
  }
  return out;
}

function getTerrainOverrides() { return dcms.store.get("terrain", "overrides_v3") || {}; }
function getOnlinePlayers() {
  var rows = dcms.mem.all("pos:") || [];
  var out = [];
  for (var i = 0; i < rows.length; i++) if (rows[i] && rows[i].value) out.push(rows[i].value);
  return out;
}

function createMissionForJob(job) {
  var fromList, toList, itemLabel;
  if (job.id === "courier") { fromList = [LM_MAP.port, LM_MAP.shop]; toList = [LM_MAP.cafe, LM_MAP.uni, LM_MAP.clinic, LM_MAP.bank, LM_MAP.park]; itemLabel = "посылку"; }
  else if (job.id === "pizza") { fromList = [LM_MAP.pizza]; toList = [LM_MAP.uni, LM_MAP.park, LM_MAP.clinic, LM_MAP.shop, LM_MAP.port, LM_MAP.bank]; itemLabel = "горячую пиццу"; }
  else if (job.id === "taxi") { fromList = [LM_MAP.park, LM_MAP.cafe, LM_MAP.port, LM_MAP.shop]; toList = [LM_MAP.bank, LM_MAP.uni, LM_MAP.clinic, LM_MAP.hall, LM_MAP.pizza]; itemLabel = "пассажира"; }
  else if (job.id === "dev") { fromList = [LM_MAP.uni, LM_MAP.bank]; toList = [LM_MAP.hall, LM_MAP.port, LM_MAP.clinic, LM_MAP.shop]; itemLabel = "серверный модуль"; }
  else if (job.id === "producer") { fromList = [LM_MAP.park, LM_MAP.cafe]; toList = [LM_MAP.hall, LM_MAP.port, LM_MAP.bank, LM_MAP.uni]; itemLabel = "репортаж"; }
  else { fromList = [LM_MAP.bank]; toList = [LM_MAP.hall, LM_MAP.port, LM_MAP.park, LM_MAP.uni]; itemLabel = "VIP-контракт"; }

  var a = fromList[Math.floor(Math.random() * fromList.length)];
  var b = toList[Math.floor(Math.random() * toList.length)];
  if (b.id === a.id) b = LM_MAP.hall;
  var dist = Math.hypot(a.x - b.x, a.y - b.y);
  var now = dcms.now();
  return {
    id: "m_" + String(now) + "_" + String(Math.floor(Math.random() * 999)),
    jobId: job.id, emoji: job.emoji, item: itemLabel, stage: "pickup",
    from: { id: a.id, name: a.name, emoji: a.emoji, x: a.x + 1, y: a.y + 2.2 },
    to:   { id: b.id, name: b.name, emoji: b.emoji, x: b.x + 1, y: b.y + 2.2 },
    startedAt: now,
    bonusDeadline: now + Math.max(40, Math.round(dist * 2.5 + 25)),
    basePay: Math.round(job.pay * (0.9 + Math.min(0.65, dist / 42))),
    xp: job.xp
  };
}

dcms.on("notify", function(ev) {
  if (!ev || !ev.to) return;
  var c = dcms.store.get("citizens", String(ev.to));
  if (c) { c.mood = Math.min(100, (c.mood || 70) + 3); saveCitizen(c); }
});

// ────────────────────────── API ──────────────────────────

dcms.route("GET", "/world", function(ctx) {
  var me = ctx.user ? loadCitizen(ctx.user.id) : null;
  if (me) saveCitizen(me);
  var chat = dcms.mem.get("city_chat") || [];
  return {
    now: dcms.now(), mapSize: MAP_SIZE, citizen: me, isMayor: isMayor(ctx, me),
    title: me ? titleForLevel(me.level) : "", nextXp: me ? xpNeed(me.level) : 0,
    plots: listAllPlots(), terrain: getTerrainOverrides(),
    online: getOnlinePlayers(), chat: chat.slice(-25),
    jobs: JOBS, buildings: BUILDING_TYPES, furniture: FURNITURE_CATALOG,
    vehicles: VEHICLES, cafe: CAFE_MENU, courses: COURSES, landmarks: LANDMARKS,
    exchangeDc: Math.max(0, Math.round(cfgNum("exchange_dc", 1000)))
  };
});

dcms.route("GET", "/widget/home", function(ctx) {
  var online = getOnlinePlayers();
  var me = ctx.user ? loadCitizen(ctx.user.id) : null;
  return {
    onlineCount: online.length, totalCitizens: dcms.store.count("citizens"),
    me: me ? { cash: me.cash, level: me.level, title: titleForLevel(me.level), job: JOB_MAP[me.job] ? JOB_MAP[me.job].name : "" } : null
  };
});

dcms.route("GET", "/widget/profile/:uid", function(ctx) {
  var uid = Number(ctx.params.uid);
  if (!uid) return { found: false };
  var c = dcms.store.get("citizens", String(uid));
  if (!c) return { found: false };
  var myPlots = [];
  for (var i = 0; i < PLOT_SPECS.length; i++) {
    var p = dcms.store.get("plots", PLOT_SPECS[i].id);
    if (p && p.ownerUid === uid) {
      var bt = BLD_MAP[p.bldType];
      myPlots.push({ id: p.id, district: PLOT_SPECS[i].district, title: p.title || (bt ? bt.name : "Участок"), emoji: bt ? bt.emoji : "🏡", level: p.level || 1, likes: p.likes || 0 });
    }
  }
  return {
    found: true, level: c.level || 1, title: titleForLevel(c.level || 1),
    cash: c.cash || 0, reputation: c.reputation || 0,
    job: JOB_MAP[c.job] || JOBS[0], vehicle: VEH_MAP[c.vehicle] || VEHICLES[0], plots: myPlots
  };
});

dcms.route("POST", "/move", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var x = Math.max(1, Math.min(MAP_SIZE - 1, Number(b.x) || 30.5));
  var y = Math.max(1, Math.min(MAP_SIZE - 1, Number(b.y) || 29.5));
  var c = loadCitizen(ctx.user.id);
  var veh = VEH_MAP[c.vehicle] || VEHICLES[0];
  if (veh.usesFuel && Number(b.dist || 0) > 0.5 && !b.interior) {
    c.fuel = Math.max(0, Math.round((c.fuel - Number(b.dist) * 0.35) * 10) / 10);
    saveCitizen(c);
  }
  var pos = {
    uid: ctx.user.id, nick: ctx.user.nick,
    x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100,
    interior: String(b.interior || ""),
    vehicle: c.vehicle || "walk", style: c.style || { coat: "#6366f1", hat: "none" },
    level: c.level || 1, ts: dcms.now()
  };
  dcms.mem.set("pos:" + String(ctx.user.id), pos, 45);
  dcms.sse.publish("all", "plg_city_move", pos);
  return { ok: true, fuel: c.fuel };
});

dcms.route("POST", "/chat", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var text = String((ctx.body && ctx.body.text) || "").trim();
  if (!text || text.length > 180) return dcms.error(400, "От 1 до 180 символов");
  var msg = { uid: ctx.user.id, nick: ctx.user.nick, text: text, time: dcms.now() };
  var chat = dcms.mem.get("city_chat") || [];
  chat.push(msg);
  if (chat.length > 40) chat = chat.slice(-40);
  dcms.mem.set("city_chat", chat, 86400);
  dcms.sse.publish("all", "plg_city_chat", msg);
  return { ok: true, msg: msg };
});

// Терраформирование рельефа и высот (Мэр Ур.15+ или Админ)
dcms.route("POST", "/terraform", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id);
  if (!isMayor(ctx, c)) return dcms.error(403, "Только для Мэра (Ур.15+) и Администрации");
  var b = ctx.body || {};
  var x = Math.floor(Number(b.x)), y = Math.floor(Number(b.y));
  var action = String(b.kind || "");
  if (isNaN(x) || isNaN(y) || x < 1 || y < 1 || x >= MAP_SIZE - 1 || y >= MAP_SIZE - 1) return dcms.error(400, "За пределами карты");
  var ov = getTerrainOverrides();
  var key = String(x) + "," + String(y);
  var cur = ov[key] || {};
  if (action === "reset") {
    delete ov[key];
  } else if (action === "raise") {
    cur.dh = Math.min(3, (cur.dh || 0) + 1);
    ov[key] = cur;
  } else if (action === "lower") {
    cur.dh = Math.max(-3, (cur.dh || 0) - 1);
    ov[key] = cur;
  } else {
    var allowed = ["grass", "hill", "mountain", "water", "sand", "road", "bridge", "park"];
    if (allowed.indexOf(action) < 0) return dcms.error(400, "Неизвестная кисть");
    cur.t = action;
    ov[key] = cur;
  }
  dcms.store.set("terrain", "overrides_v3", ov);
  dcms.sse.publish("all", "plg_city_terrain", { x: x, y: y, patch: ov[key] || null });
  return { ok: true, patch: ov[key] || null };
});

// Редактор интерьера участка (расстановка мебели, пол, стены, отдых дома)
dcms.route("POST", "/plot/interior", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var pid = String(b.id || "");
  var p = loadPlot(pid);
  if (!p || !p.ownerUid) return dcms.error(404, "Участок не найден");
  var c = loadCitizen(ctx.user.id);

  // Отдых на кровати/диване внутри дома (доступно владельцу и гостям!)
  if (b.action === "rest") {
    var now = dcms.now();
    if (now - (c.lastRest || 0) < 30) return dcms.error(400, "Вы уже отдыхали недавно, подождите 30 сек.");
    c.energy = Math.min(100, c.energy + 40);
    c.mood = Math.min(100, c.mood + 15);
    c.lastRest = now;
    saveCitizen(c);
    return { ok: true, citizen: c };
  }

  if (p.ownerUid !== ctx.user.id) return dcms.error(403, "Редактировать интерьер может только владелец участка");
  if (!p.interior) p.interior = defaultInterior(p.bldType || "house");

  if (b.action === "style") {
    var floors = ["wood", "marble", "tile", "carpet", "loft"];
    if (floors.indexOf(String(b.floor)) >= 0) p.interior.floor = String(b.floor);
    if (b.wall && /^#[0-9a-fA-F]{6}$/.test(String(b.wall))) p.interior.wall = String(b.wall);
    dcms.store.set("plots", pid, p);
    return { ok: true, plots: listAllPlots() };
  }

  if (b.action === "place") {
    var kind = String(b.kind || "");
    var spec = FURN_MAP[kind];
    if (!spec) return dcms.error(400, "Неизвестный предмет");
    var fx = Math.floor(Number(b.x)), fy = Math.floor(Number(b.y));
    if (fx < 1 || fy < 1 || fx > 12 || fy > 11) return dcms.error(400, "Поставьте внутри комнаты (не в дверном проёме)");
    if (p.interior.furniture.length >= 28) return dcms.error(400, "Максимум 28 предметов в интерьере");
    // Если в этой клетке уже есть предмет — заменяем
    for (var i = 0; i < p.interior.furniture.length; i++) {
      if (p.interior.furniture[i].x === fx && p.interior.furniture[i].y === fy) {
        return dcms.error(400, "Эта клетка уже занята другим предметом");
      }
    }
    if (c.cash < spec.price) return dcms.error(400, "Нужно " + spec.price + " DC");
    c.cash -= spec.price;
    p.interior.furniture.push({ id: "f_" + String(dcms.now()) + "_" + String(Math.floor(Math.random() * 999)), kind: kind, x: fx, y: fy });
    dcms.store.set("plots", pid, p);
    saveCitizen(c);
    return { ok: true, citizen: c, plots: listAllPlots() };
  }

  if (b.action === "remove") {
    var rx = Math.floor(Number(b.x)), ry = Math.floor(Number(b.y));
    var next = [];
    var removed = false;
    for (var j = 0; j < p.interior.furniture.length; j++) {
      var it = p.interior.furniture[j];
      if (!removed && it.x === rx && it.y === ry) { removed = true; continue; }
      next.push(it);
    }
    if (!removed) return dcms.error(404, "На этой клетке нет мебели");
    p.interior.furniture = next;
    dcms.store.set("plots", pid, p);
    return { ok: true, plots: listAllPlots() };
  }

  return dcms.error(400, "Неизвестное действие");
});

// ───────── Карьера, Миссии, АЗС, Клиника, Кафе, Универ, Автосалон, Участки ─────────

dcms.route("POST", "/job/select", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var job = JOB_MAP[String((ctx.body && ctx.body.job) || "")];
  if (!job) return dcms.error(400, "Неизвестная профессия");
  var c = loadCitizen(ctx.user.id);
  if (c.level < job.reqLvl) return dcms.error(400, "Нужен уровень " + job.reqLvl);
  if ((c.skills.intellect || 0) < job.reqInt) return dcms.error(400, "Нужен Интеллект " + job.reqInt);
  if ((c.skills.charisma || 0) < job.reqCha) return dcms.error(400, "Нужна Харизма " + job.reqCha);
  if ((c.skills.business || 0) < job.reqBus) return dcms.error(400, "Нужен Бизнес " + job.reqBus);
  if (job.reqVeh && c.ownedVehicles.length <= 1) return dcms.error(400, "Для этой работы нужен свой транспорт!");
  c.job = job.id; c.mission = null; saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/mission/start", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id);
  var job = JOB_MAP[c.job] || JOBS[0];
  if (c.energy < job.energy) return dcms.error(400, "Нужно " + job.energy + " ⚡ энергии");
  c.mission = createMissionForJob(job); saveCitizen(c);
  return { ok: true, mission: c.mission, citizen: c };
});

dcms.route("POST", "/mission/cancel", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id); c.mission = null; saveCitizen(c);
  return { ok: true, citizen: c };
});

dcms.route("POST", "/mission/step", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var px = Number(b.x), py = Number(b.y), insideId = String(b.insideId || "");
  var c = loadCitizen(ctx.user.id);
  var m = c.mission;
  if (!m) return dcms.error(400, "Нет активного заказа");

  if (m.stage === "pickup") {
    var nearA = (insideId && insideId === m.from.id) || Math.hypot(px - m.from.x, py - m.from.y) <= 5.5;
    if (!nearA) return dcms.error(400, "Доберитесь до точки А (" + m.from.name + ")!");
    m.stage = "deliver"; c.mission = m; saveCitizen(c);
    return { ok: true, stage: "deliver", mission: m, citizen: c };
  }

  var nearB = (insideId && insideId === m.to.id) || Math.hypot(px - m.to.x, py - m.to.y) <= 5.5;
  if (!nearB) return dcms.error(400, "Доберитесь до точки Б (" + m.to.name + ")!");
  var job = JOB_MAP[m.jobId] || JOBS[0];
  var now = dcms.now();
  var fastBonus = now <= m.bonusDeadline ? 1.30 : 1.0;
  var moodBonus = c.mood >= 75 ? 1.20 : 1.0;
  var pay = Math.round(m.basePay * fastBonus * moodBonus * Math.max(0.2, cfgNum("salary_mult", 1)));
  c.energy = Math.max(0, c.energy - job.energy);
  c.mood = Math.max(15, c.mood - 5);
  c.cash += pay; c.stats.shifts = (c.stats.shifts || 0) + 1; c.stats.earned = (c.stats.earned || 0) + pay;
  c.mission = null;
  var leveled = addXp(c, m.xp); saveCitizen(c);
  return { ok: true, stage: "done", pay: pay, fast: fastBonus > 1, xp: m.xp, leveled: leveled, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/gas/refuel", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id);
  var need = Math.max(0, Math.ceil(100 - (c.fuel || 0)));
  if (need <= 0) return dcms.error(400, "Бак уже полон!");
  var cost = Math.max(10, Math.round(need * 0.6));
  if (c.cash < cost) return dcms.error(400, "Нужно " + cost + " DC");
  c.cash -= cost; c.fuel = 100; saveCitizen(c);
  return { ok: true, cost: cost, citizen: c };
});

dcms.route("POST", "/clinic/heal", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < 45) return dcms.error(400, "Нужно 45 DC");
  c.cash -= 45; c.energy = 100; c.mood = Math.min(100, c.mood + 20); saveCitizen(c);
  return { ok: true, citizen: c };
});

dcms.route("POST", "/taxi/ride", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var lm = LM_MAP[String((ctx.body && ctx.body.to) || "")];
  if (!lm) return dcms.error(400, "Точка не найдена");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < 35) return dcms.error(400, "Такси стоит 35 DC");
  c.cash -= 35; saveCitizen(c);
  return { ok: true, x: lm.x + 1, y: lm.y + 2.4, citizen: c };
});

dcms.route("POST", "/cafe/eat", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var id = String((ctx.body && ctx.body.id) || "");
  var item = null;
  for (var i = 0; i < CAFE_MENU.length; i++) if (CAFE_MENU[i].id === id) item = CAFE_MENU[i];
  if (!item) return dcms.error(400, "Блюдо не найдено");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < item.price) return dcms.error(400, "Нужно " + item.price + " DC");
  c.cash -= item.price; c.energy = Math.min(100, c.energy + item.energy); c.mood = Math.min(100, c.mood + item.mood);
  saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/uni/study", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var id = String((ctx.body && ctx.body.id) || "");
  var course = null;
  for (var i = 0; i < COURSES.length; i++) if (COURSES[i].id === id) course = COURSES[i];
  if (!course) return dcms.error(400, "Курс не найден");
  var c = loadCitizen(ctx.user.id);
  var cur = c.skills[course.id] || 1;
  if (cur >= 20) return dcms.error(400, "Макс. уровень 20");
  var cost = Math.round(course.cost * (1 + (cur - 1) * 0.35));
  if (c.cash < cost) return dcms.error(400, "Нужно " + cost + " DC");
  if (c.energy < course.energy) return dcms.error(400, "Нужно " + course.energy + " ⚡");
  c.cash -= cost; c.energy -= course.energy; c.skills[course.id] = cur + 1;
  var leveled = addXp(c, course.xp); saveCitizen(c);
  return { ok: true, newVal: cur + 1, leveled: leveled, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/shop/vehicle", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var vid = String((ctx.body && ctx.body.vehicle) || "");
  var veh = VEH_MAP[vid];
  if (!veh) return dcms.error(400, "Транспорт не найден");
  var c = loadCitizen(ctx.user.id);
  if (c.ownedVehicles.indexOf(vid) < 0) {
    if (c.cash < veh.price) return dcms.error(400, "Нужно " + veh.price + " DC");
    c.cash -= veh.price; c.ownedVehicles.push(vid); c.fuel = 100;
  }
  c.vehicle = vid; saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/shop/style", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var c = loadCitizen(ctx.user.id);
  if (b.coat && /^#[0-9a-fA-F]{6}$/.test(String(b.coat))) c.style.coat = String(b.coat);
  if (["none", "cap", "crown", "beret", "headphones"].indexOf(String(b.hat)) >= 0) c.style.hat = String(b.hat);
  saveCitizen(c);
  return { ok: true, citizen: c };
});

dcms.route("POST", "/plot/buy", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var pid = String((ctx.body && ctx.body.id) || "");
  var p = loadPlot(pid);
  if (!p) return dcms.error(404, "Участок не найден");
  if (p.ownerUid) return dcms.error(400, "Участок уже занят");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < p.price) return dcms.error(400, "Нужно " + p.price + " DC");
  c.cash -= p.price; addXp(c, 55);
  p.ownerUid = ctx.user.id; p.bldType = "house"; p.level = 1;
  p.title = "Дом " + ctx.user.nick; p.motto = "Добро пожаловать в гости!";
  p.lastCollect = dcms.now(); p.interior = defaultInterior("house");
  dcms.store.set("plots", pid, p); saveCitizen(c);
  dcms.sse.publish("all", "plg_city_event", { type: "buy_plot", text: ctx.user.nick + " купил участок в «" + p.district + "»! 🏡" });
  return { ok: true, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/plot/build", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var pid = String(b.id || "");
  var p = loadPlot(pid);
  if (!p || p.ownerUid !== ctx.user.id) return dcms.error(403, "Не ваш участок");
  var c = loadCitizen(ctx.user.id);
  var now = dcms.now();

  if (b.action === "customize") {
    if (typeof b.title === "string") p.title = b.title.trim().slice(0, 36);
    if (typeof b.motto === "string") p.motto = b.motto.trim().slice(0, 100);
    if (b.roofColor && /^#[0-9a-fA-F]{6}$/.test(String(b.roofColor))) p.roofColor = String(b.roofColor);
    if (b.wallColor && /^#[0-9a-fA-F]{6}$/.test(String(b.wallColor))) p.wallColor = String(b.wallColor);
    dcms.store.set("plots", pid, p);
    return { ok: true, plots: listAllPlots() };
  }
  if (b.action === "collect") {
    var inc = calcPendingIncome(p, now) + (p.vault || 0);
    if (inc <= 0) return dcms.error(400, "В кассе пусто");
    c.cash += inc; c.stats.earned = (c.stats.earned || 0) + inc;
    p.vault = 0; p.lastCollect = now;
    dcms.store.set("plots", pid, p); saveCitizen(c);
    return { ok: true, collected: inc, citizen: c, plots: listAllPlots() };
  }
  if (b.action === "upgrade") {
    if (p.level >= 5) return dcms.error(400, "Макс. уровень 5");
    var bt = BLD_MAP[p.bldType] || BUILDING_TYPES[0];
    var cost = Math.round(bt.buildCost * (0.85 * p.level));
    if (c.cash < cost) return dcms.error(400, "Нужно " + cost + " DC");
    c.cash -= cost; p.vault = (p.vault || 0) + calcPendingIncome(p, now); p.lastCollect = now; p.level += 1;
    var leveled = addXp(c, 45 * p.level);
    dcms.store.set("plots", pid, p); saveCitizen(c);
    return { ok: true, leveled: leveled, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
  }

  var spec = BLD_MAP[String(b.bldType || "")];
  if (!spec) return dcms.error(400, "Неизвестное здание");
  if ((c.skills.business || 1) < spec.reqBus) return dcms.error(400, "Нужен навык Бизнеса " + spec.reqBus);
  if (c.cash < spec.buildCost) return dcms.error(400, "Нужно " + spec.buildCost + " DC");
  c.cash -= spec.buildCost; p.vault = (p.vault || 0) + calcPendingIncome(p, now);
  p.bldType = spec.id; p.level = 1; p.title = spec.name + " «" + ctx.user.nick + "»"; p.lastCollect = now;
  var leveled2 = addXp(c, 60);
  dcms.store.set("plots", pid, p); saveCitizen(c);
  dcms.sse.publish("all", "plg_city_event", { type: "new_biz", text: ctx.user.nick + " открыл " + spec.emoji + " «" + spec.name + "»!" });
  return { ok: true, leveled: leveled2, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/plot/visit", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var pid = String(b.id || "");
  var p = loadPlot(pid);
  if (!p || !p.ownerUid) return dcms.error(404, "Участок свободен");
  var c = loadCitizen(ctx.user.id);
  var now = dcms.now();

  if (b.action === "like") {
    if (p.ownerUid === ctx.user.id) return dcms.error(400, "Нельзя лайкать свой дом");
    if (now - ((c.likedPlots && c.likedPlots[pid]) || 0) < 43200) return dcms.error(400, "Уже оценивали сегодня");
    c.likedPlots[pid] = now; c.cash += 20; addXp(c, 12); p.likes = (p.likes || 0) + 1;
    dcms.store.set("plots", pid, p); saveCitizen(c);
    var owner = loadCitizen(p.ownerUid); owner.reputation = (owner.reputation || 0) + 1; saveCitizen(owner);
    return { ok: true, reward: 20, citizen: c, plots: listAllPlots() };
  }
  if (b.action === "service") {
    var bt = BLD_MAP[p.bldType];
    if (!bt || !bt.isBiz) return dcms.error(400, "Это жилой дом");
    if (p.ownerUid === ctx.user.id) return dcms.error(400, "Вы владелец");
    if (c.cash < 25) return dcms.error(400, "Нужно 25 DC");
    c.cash -= 25; c.energy = Math.min(100, c.energy + 35); c.mood = Math.min(100, c.mood + 22);
    addXp(c, 10); p.vault = (p.vault || 0) + 35;
    dcms.store.set("plots", pid, p); saveCitizen(c);
    dcms.sse.toUser(p.ownerUid, "plg_city_event", { type: "sale", text: ctx.user.nick + " воспользовался вашим бизнесом «" + p.title + "» (+35 DC!)" });
    return { ok: true, citizen: c, plots: listAllPlots() };
  }
  if (b.action === "guestbook") {
    var msg = String(b.text || "").trim();
    if (!msg || msg.length > 140) return dcms.error(400, "От 1 до 140 символов");
    p.guestbook.unshift({ uid: ctx.user.id, nick: ctx.user.nick, text: msg, time: now });
    if (p.guestbook.length > 20) p.guestbook = p.guestbook.slice(0, 20);
    dcms.store.set("plots", pid, p);
    return { ok: true, plots: listAllPlots() };
  }
  return dcms.error(400, "Неизвестное действие");
});

dcms.route("POST", "/exchange", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var rate = Math.round(cfgNum("exchange_dc", 1000));
  if (rate <= 0) return dcms.error(403, "Обмен отключён");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < rate) return dcms.error(400, "Нужно " + rate + " DC");
  c.cash -= rate; saveCitizen(c); dcms.users.addBalls(ctx.user.id, 10);
  return { ok: true, balls: 10, citizen: c };
});

dcms.route("GET", "/leaderboard", function(ctx) {
  var rows = dcms.store.list("citizens") || [];
  var items = [];
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i].value;
    if (!c || !c.uid) continue;
    items.push({ uid: c.uid, user: dcms.users.ref(c.uid), level: c.level || 1, title: titleForLevel(c.level || 1), cash: c.cash || 0, reputation: c.reputation || 0, job: JOB_MAP[c.job] ? JOB_MAP[c.job].emoji + " " + JOB_MAP[c.job].name : "" });
  }
  items.sort(function(a, b) { return b.level - a.level || b.cash - a.cash; });
  return { items: items.slice(0, 30), total: items.length };
});

dcms.route("GET", "/admin/stats", function(ctx) {
  if (!ctx.isAdmin) return dcms.error(403, "Только для администраторов");
  var rows = dcms.store.list("citizens") || [];
  var totalCash = 0, ownedPlots = 0, players = [];
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i].value;
    if (!c || !c.uid) continue;
    totalCash += c.cash || 0;
    players.push({ uid: c.uid, user: dcms.users.ref(c.uid), level: c.level || 1, cash: c.cash || 0, job: c.job, updatedAt: c.updatedAt || 0 });
  }
  var allPlots = listAllPlots();
  for (var j = 0; j < allPlots.length; j++) if (allPlots[j].ownerUid) ownedPlots++;
  players.sort(function(a, b) { return b.level - a.level || b.cash - a.cash; });
  return { totalCitizens: players.length, onlineCount: getOnlinePlayers().length, ownedPlots: ownedPlots, totalPlots: PLOT_SPECS.length, totalCash: totalCash, players: players.slice(0, 50) };
});

dcms.route("POST", "/admin/grant", function(ctx) {
  if (!ctx.isAdmin) return dcms.error(403, "Только для администраторов");
  var b = ctx.body || {};
  var uid = Number(b.uid), cash = Math.max(0, Math.min(500000, Math.floor(Number(b.cash || 0))));
  if (!uid || !cash) return dcms.error(400, "Укажите ID игрока и сумму");
  var c = loadCitizen(uid); c.cash += cash; saveCitizen(c);
  dcms.sse.toUser(uid, "plg_city_event", { type: "grant", text: "Мэрия выдала вам грант +" + cash + " DC! 🏛️" });
  return { ok: true, cash: c.cash };
});
