// Серверная логика плагина «Город DCMS» (dcms-city)
// Использует dcms.store (БД), dcms.mem (живые координаты и чат в RAM), dcms.sse и dcms.on (хуки движка).
dcms.log("Запуск мегаполиса «Город DCMS» v1.0.0");

var MAP_SIZE = 24;

// Карьерная лестница (6 этапов жизни персонажа)
var JOBS = [
  { id: "courier",  name: "Курьер доставки",        emoji: "📦", reqLvl: 1,  reqInt: 0, reqCha: 0, reqBus: 0, pay: 55,  xp: 14, energy: 14, skill: "charisma" },
  { id: "barista",  name: "Бариста в кофейне",      emoji: "☕", reqLvl: 2,  reqInt: 1, reqCha: 2, reqBus: 0, pay: 95,  xp: 22, energy: 16, skill: "charisma" },
  { id: "taxi",     name: "Водитель такси",         emoji: "🚕", reqLvl: 3,  reqInt: 2, reqCha: 3, reqBus: 1, pay: 145, xp: 30, energy: 18, skill: "business" },
  { id: "dev",      name: "IT-разработчик",         emoji: "💻", reqLvl: 5,  reqInt: 6, reqCha: 2, reqBus: 2, pay: 240, xp: 45, energy: 20, skill: "intellect" },
  { id: "producer", name: "Медиа-продюсер",         emoji: "🎬", reqLvl: 7,  reqInt: 5, reqCha: 8, reqBus: 4, pay: 360, xp: 62, energy: 22, skill: "charisma" },
  { id: "director", name: "Инвестиционный директор",emoji: "🏦", reqLvl: 10, reqInt: 9, reqCha: 7, reqBus: 8, pay: 560, xp: 90, energy: 25, skill: "business" }
];

// Типы бизнесов и жилья на участках
var BUILDING_TYPES = [
  { id: "house",  name: "Жилой дом",      emoji: "🏡", isBiz: false, buildCost: 220,  incomeHr: 18,  reqBus: 0, desc: "Уютный дом: ускоряет восстановление энергии и даёт статус" },
  { id: "coffee", name: "Кофейня",        emoji: "☕", isBiz: true,  buildCost: 480,  incomeHr: 65,  reqBus: 1, desc: "Гости пьют кофе (+энергия), а вы получаете выручку" },
  { id: "bakery", name: "Пекарня",        emoji: "🥐", isBiz: true,  buildCost: 760,  incomeHr: 105, reqBus: 2, desc: "Ароматная выпечка: стабильный доход каждый час" },
  { id: "barber", name: "Барбершоп",      emoji: "✂️", isBiz: true,  buildCost: 1150, incomeHr: 160, reqBus: 3, desc: "Модный салон для жителей мегаполиса" },
  { id: "it",     name: "IT-студия",      emoji: "💻", isBiz: true,  buildCost: 1850, incomeHr: 260, reqBus: 5, desc: "Разработка стартапов и приложений на заказ" },
  { id: "club",   name: "Ночной клуб",    emoji: "🎵", isBiz: true,  buildCost: 2900, incomeHr: 410, reqBus: 7, desc: "Главное место вечерних тусовок города" },
  { id: "mall",   name: "Торговый центр", emoji: "🛍️", isBiz: true,  buildCost: 4600, incomeHr: 680, reqBus: 9, desc: "Вершина бизнеса: огромный пассивный доход!" }
];

// Транспорт (ускоряет передвижение по карте и отображается на персонаже)
var VEHICLES = [
  { id: "walk",    name: "Пешком",     emoji: "🚶", price: 0,    speed: 1.0 },
  { id: "bike",    name: "Велосипед",  emoji: "🚲", price: 320,  speed: 1.45 },
  { id: "scooter", name: "Электроскутер", emoji: "🛵", price: 950, speed: 1.85 },
  { id: "car",     name: "Спорткар",   emoji: "🚗", price: 2800, speed: 2.45 }
];

// Меню кафе
var CAFE_MENU = [
  { id: "espresso", name: "Двойной эспрессо", emoji: "☕", price: 25, energy: 28, mood: 10 },
  { id: "croissant", name: "Сытный завтрак",  emoji: "🥐", price: 55, energy: 60, mood: 22 },
  { id: "feast",    name: "Ужин шеф-повара",  emoji: "🍽️", price: 95, energy: 100, mood: 45 }
];

// Курсы в университете
var COURSES = [
  { id: "intellect", name: "Курс программирования и логики", emoji: "🧠", cost: 110, energy: 22, xp: 24 },
  { id: "charisma",  name: "Тренинг ораторского мастерства", emoji: "💬", cost: 110, energy: 22, xp: 24 },
  { id: "business",  name: "Школа предпринимательства",     emoji: "📊", cost: 130, energy: 25, xp: 28 }
];

// 24 земельных участка вокруг 4 районов города (координаты 2x2 на карте 24x24)
var PLOT_SPECS = [
  // Зелёный квартал (северо-запад, x=1..4, y=1..4)
  { id: "p1",  x: 1, y: 1, district: "Зелёный квартал",   price: 420 },
  { id: "p2",  x: 4, y: 1, district: "Зелёный квартал",   price: 450 },
  { id: "p3",  x: 1, y: 4, district: "Зелёный квартал",   price: 450 },
  { id: "p4",  x: 4, y: 4, district: "Зелёный квартал",   price: 490 },
  { id: "p5",  x: 8, y: 1, district: "Зелёный квартал",   price: 540 },
  { id: "p6",  x: 11, y: 1, district: "Зелёный квартал",  price: 580 },

  // Солнечный бульвар (северо-восток)
  { id: "p7",  x: 14, y: 1, district: "Солнечный бульвар", price: 650 },
  { id: "p8",  x: 19, y: 1, district: "Солнечный бульвар", price: 720 },
  { id: "p9",  x: 21, y: 4, district: "Солнечный бульвар", price: 750 },
  { id: "p10", x: 19, y: 4, district: "Солнечный бульвар", price: 780 },
  { id: "p11", x: 19, y: 8, district: "Солнечный бульвар", price: 820 },
  { id: "p12", x: 21, y: 11, district: "Солнечный бульвар", price: 860 },

  // Деловой район (юго-запад)
  { id: "p13", x: 1, y: 8,  district: "Деловой район",     price: 920 },
  { id: "p14", x: 4, y: 8,  district: "Деловой район",     price: 980 },
  { id: "p15", x: 1, y: 11, district: "Деловой район",     price: 1020 },
  { id: "p16", x: 4, y: 14, district: "Деловой район",     price: 1080 },
  { id: "p17", x: 1, y: 19, district: "Деловой район",     price: 1120 },
  { id: "p18", x: 4, y: 19, district: "Деловой район",     price: 1180 },

  // Золотая миля (юго-восток, элитный квартал)
  { id: "p19", x: 8,  y: 19, district: "Золотая миля",     price: 1350 },
  { id: "p20", x: 11, y: 19, district: "Золотая миля",     price: 1450 },
  { id: "p21", x: 14, y: 19, district: "Золотая миля",     price: 1550 },
  { id: "p22", x: 19, y: 14, district: "Золотая миля",     price: 1620 },
  { id: "p23", x: 19, y: 19, district: "Золотая миля",     price: 1750 },
  { id: "p24", x: 21, y: 21, district: "Золотая миля",     price: 1950 }
];

var PLOT_MAP = {};
for (var pi = 0; pi < PLOT_SPECS.length; pi++) PLOT_MAP[PLOT_SPECS[pi].id] = PLOT_SPECS[pi];
var JOB_MAP = {};
for (var ji = 0; ji < JOBS.length; ji++) JOB_MAP[JOBS[ji].id] = JOBS[ji];
var BLD_MAP = {};
for (var bi = 0; bi < BUILDING_TYPES.length; bi++) BLD_MAP[BUILDING_TYPES[bi].id] = BUILDING_TYPES[bi];
var VEH_MAP = {};
for (var vi = 0; vi < VEHICLES.length; vi++) VEH_MAP[VEHICLES[vi].id] = VEHICLES[vi];

function cfgNum(k, def) {
  var v = Number(dcms.config.get(k));
  return isNaN(v) ? def : v;
}

function xpNeed(lvl) {
  return Math.floor(90 * Math.pow(lvl, 1.42));
}

function titleForLevel(lvl) {
  if (lvl >= 15) return "Почётный мэр";
  if (lvl >= 11) return "Магнат мегаполиса";
  if (lvl >= 8)  return "Предприниматель";
  if (lvl >= 5)  return "Специалист";
  if (lvl >= 3)  return "Горожанин";
  return "Приезжий";
}

function loadCitizen(uid) {
  var c = dcms.store.get("citizens", String(uid));
  var now = dcms.now();
  if (!c) {
    c = {
      uid: uid,
      cash: Math.max(100, Math.round(cfgNum("start_cash", 400))),
      level: 1,
      xp: 0,
      energy: 100,
      mood: 85,
      skills: { intellect: 1, charisma: 1, business: 1 },
      job: "courier",
      vehicle: "walk",
      ownedVehicles: ["walk"],
      style: { coat: "#6366f1", hat: "none" },
      reputation: 0,
      lastWork: 0,
      lastRegen: now,
      stats: { shifts: 0, earned: 0, visits: 0 },
      likedPlots: {},
      createdAt: now,
      updatedAt: now
    };
    dcms.store.set("citizens", String(uid), c);
    return c;
  }
  if (!c.skills) c.skills = { intellect: 1, charisma: 1, business: 1 };
  if (!c.style) c.style = { coat: "#6366f1", hat: "none" };
  if (!c.ownedVehicles) c.ownedVehicles = ["walk"];
  if (!c.likedPlots) c.likedPlots = {};
  if (!c.stats) c.stats = { shifts: 0, earned: 0, visits: 0 };

  // Автореген энергии со временем (+1 каждые 40 сек, быстрее если есть дом)
  var elapsed = Math.max(0, now - (c.lastRegen || now));
  if (elapsed >= 40) {
    var gain = Math.floor(elapsed / 40);
    c.energy = Math.min(100, (c.energy || 0) + gain);
    c.mood = Math.max(35, Math.min(100, (c.mood || 70) + Math.floor(gain / 4)));
    c.lastRegen = now - (elapsed % 40);
  }
  return c;
}

function saveCitizen(c) {
  c.updatedAt = dcms.now();
  dcms.store.set("citizens", String(c.uid), c);
}

function addXp(c, amt) {
  var up = false;
  c.xp = (c.xp || 0) + amt;
  while (c.xp >= xpNeed(c.level)) {
    c.xp -= xpNeed(c.level);
    c.level += 1;
    c.cash += 80 * c.level;
    c.energy = 100;
    up = true;
  }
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
      vault: 0, lastCollect: 0, likes: 0, guestbook: []
    };
  }
  p.x = spec.x; p.y = spec.y; p.district = spec.district; p.price = spec.price;
  if (!p.guestbook) p.guestbook = [];
  return p;
}

function calcPendingIncome(p, now) {
  if (!p || !p.ownerUid || !p.bldType) return 0;
  var bt = BLD_MAP[p.bldType];
  if (!bt) return 0;
  var hrs = Math.min(48, Math.max(0, (now - (p.lastCollect || now)) / 3600));
  var mult = Math.max(0.2, cfgNum("salary_mult", 1));
  var lvlMult = 1 + Math.max(0, (p.level || 1) - 1) * 0.45;
  return Math.floor(bt.incomeHr * lvlMult * mult * hrs);
}

function listAllPlots() {
  var now = dcms.now();
  var out = [];
  for (var i = 0; i < PLOT_SPECS.length; i++) {
    var p = loadPlot(PLOT_SPECS[i].id);
    if (p.ownerUid) {
      p.owner = dcms.users.ref(p.ownerUid);
      p.pendingIncome = calcPendingIncome(p, now);
    }
    out.push(p);
  }
  return out;
}

function getOnlinePlayers() {
  var rows = dcms.mem.all("pos:") || [];
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    if (rows[i] && rows[i].value) out.push(rows[i].value);
  }
  return out;
}

// Хук движка: когда пользователь получает уведомление на сайте — лёгкий бонус настроения в городе!
dcms.on("notify", function(ev) {
  if (!ev || !ev.to) return;
  var c = dcms.store.get("citizens", String(ev.to));
  if (c) {
    c.mood = Math.min(100, (c.mood || 70) + 3);
    saveCitizen(c);
  }
});

// ────────────────────────── API ГОРОДА ──────────────────────────

dcms.route("GET", "/world", function(ctx) {
  var me = ctx.user ? loadCitizen(ctx.user.id) : null;
  if (me) saveCitizen(me);
  var chat = dcms.mem.get("city_chat") || [];
  return {
    now: dcms.now(),
    mapSize: MAP_SIZE,
    citizen: me,
    title: me ? titleForLevel(me.level) : "",
    nextXp: me ? xpNeed(me.level) : 0,
    plots: listAllPlots(),
    online: getOnlinePlayers(),
    chat: chat.slice(-25),
    jobs: JOBS,
    buildings: BUILDING_TYPES,
    vehicles: VEHICLES,
    cafe: CAFE_MENU,
    courses: COURSES,
    exchangeDc: Math.max(0, Math.round(cfgNum("exchange_dc", 1000)))
  };
});

// Виджет для главной страницы (легковесный)
dcms.route("GET", "/widget/home", function(ctx) {
  var online = getOnlinePlayers();
  var totalCitizens = dcms.store.count("citizens");
  var me = ctx.user ? loadCitizen(ctx.user.id) : null;
  return {
    onlineCount: online.length,
    totalCitizens: totalCitizens,
    me: me ? { cash: me.cash, level: me.level, title: titleForLevel(me.level), job: JOB_MAP[me.job] ? JOB_MAP[me.job].name : "" } : null
  };
});

// Виджет для профиля конкретного пользователя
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
    found: true,
    level: c.level || 1,
    title: titleForLevel(c.level || 1),
    cash: c.cash || 0,
    reputation: c.reputation || 0,
    job: JOB_MAP[c.job] || JOBS[0],
    vehicle: VEH_MAP[c.vehicle] || VEHICLES[0],
    plots: myPlots
  };
});

// Живое перемещение персонажа (хранится в dcms.mem TTL 45с + SSE broadcast)
dcms.route("POST", "/move", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var x = Math.max(0.5, Math.min(MAP_SIZE - 0.5, Number(b.x) || 11.5));
  var y = Math.max(0.5, Math.min(MAP_SIZE - 0.5, Number(b.y) || 11.5));
  var c = loadCitizen(ctx.user.id);
  var pos = {
    uid: ctx.user.id,
    nick: ctx.user.nick,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    vehicle: c.vehicle || "walk",
    style: c.style || { coat: "#6366f1", hat: "none" },
    level: c.level || 1,
    ts: dcms.now()
  };
  dcms.mem.set("pos:" + String(ctx.user.id), pos, 45);
  dcms.sse.publish("all", "plg_city_move", pos);
  return { ok: true };
});

// Городской чат (облачка реплик над головой на карте!)
dcms.route("POST", "/chat", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var text = String((ctx.body && ctx.body.text) || "").trim();
  if (!text || text.length > 180) return dcms.error(400, "Сообщение от 1 до 180 символов");
  var msg = { uid: ctx.user.id, nick: ctx.user.nick, text: text, time: dcms.now() };
  var chat = dcms.mem.get("city_chat") || [];
  chat.push(msg);
  if (chat.length > 40) chat = chat.slice(-40);
  dcms.mem.set("city_chat", chat, 86400);
  dcms.sse.publish("all", "plg_city_chat", msg);
  return { ok: true, msg: msg };
});

// Устроиться на работу
dcms.route("POST", "/job/select", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var jobId = String((ctx.body && ctx.body.job) || "");
  var job = JOB_MAP[jobId];
  if (!job) return dcms.error(400, "Неизвестная профессия");
  var c = loadCitizen(ctx.user.id);
  if (c.level < job.reqLvl) return dcms.error(400, "Нужен уровень " + job.reqLvl);
  if ((c.skills.intellect || 0) < job.reqInt) return dcms.error(400, "Нужен Интеллект " + job.reqInt);
  if ((c.skills.charisma || 0) < job.reqCha) return dcms.error(400, "Нужна Харизма " + job.reqCha);
  if ((c.skills.business || 0) < job.reqBus) return dcms.error(400, "Нужен навык Бизнеса " + job.reqBus);
  c.job = job.id;
  saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Отработать смену
dcms.route("POST", "/job/work", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var c = loadCitizen(ctx.user.id);
  var job = JOB_MAP[c.job] || JOBS[0];
  var now = dcms.now();
  if (now - (c.lastWork || 0) < 12) {
    return dcms.error(400, "Подождите " + (12 - (now - c.lastWork)) + " сек. перед следующей сменой");
  }
  if (c.energy < job.energy) {
    return dcms.error(400, "Недостаточно энергии (" + job.energy + " ⚡). Зайдите в кафе или отдохните!");
  }
  var moodBonus = c.mood >= 75 ? 1.25 : (c.mood < 35 ? 0.8 : 1.0);
  var mult = Math.max(0.2, cfgNum("salary_mult", 1));
  var pay = Math.round(job.pay * moodBonus * mult);

  c.energy -= job.energy;
  c.mood = Math.max(10, c.mood - 6);
  c.cash += pay;
  c.lastWork = now;
  c.stats.shifts = (c.stats.shifts || 0) + 1;
  c.stats.earned = (c.stats.earned || 0) + pay;
  var leveled = addXp(c, job.xp);
  saveCitizen(c);
  return { ok: true, pay: pay, xp: job.xp, leveled: leveled, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Кафе (восстановление энергии и настроения)
dcms.route("POST", "/cafe/eat", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var id = String((ctx.body && ctx.body.id) || "");
  var item = null;
  for (var i = 0; i < CAFE_MENU.length; i++) if (CAFE_MENU[i].id === id) item = CAFE_MENU[i];
  if (!item) return dcms.error(400, "Блюдо не найдено");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < item.price) return dcms.error(400, "Недостаточно монет (" + item.price + " DC)");
  c.cash -= item.price;
  c.energy = Math.min(100, c.energy + item.energy);
  c.mood = Math.min(100, c.mood + item.mood);
  saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Университет (прокачка навыков)
dcms.route("POST", "/uni/study", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var id = String((ctx.body && ctx.body.id) || "");
  var course = null;
  for (var i = 0; i < COURSES.length; i++) if (COURSES[i].id === id) course = COURSES[i];
  if (!course) return dcms.error(400, "Курс не найден");
  var c = loadCitizen(ctx.user.id);
  var cur = c.skills[course.id] || 1;
  if (cur >= 20) return dcms.error(400, "Навык уже прокачан до максимума (20)!");
  var cost = Math.round(course.cost * (1 + (cur - 1) * 0.35));
  if (c.cash < cost) return dcms.error(400, "Недостаточно монет (" + cost + " DC)");
  if (c.energy < course.energy) return dcms.error(400, "Нужно " + course.energy + " ⚡ энергии");
  c.cash -= cost;
  c.energy -= course.energy;
  c.skills[course.id] = cur + 1;
  var leveled = addXp(c, course.xp);
  saveCitizen(c);
  return { ok: true, newVal: cur + 1, leveled: leveled, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Автосалон и стиль персонажа
dcms.route("POST", "/shop/vehicle", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var vid = String((ctx.body && ctx.body.vehicle) || "");
  var veh = VEH_MAP[vid];
  if (!veh) return dcms.error(400, "Транспорт не найден");
  var c = loadCitizen(ctx.user.id);
  var owned = c.ownedVehicles.indexOf(vid) >= 0;
  if (!owned) {
    if (c.cash < veh.price) return dcms.error(400, "Недостаточно монет (" + veh.price + " DC)");
    c.cash -= veh.price;
    c.ownedVehicles.push(vid);
  }
  c.vehicle = vid;
  saveCitizen(c);
  return { ok: true, citizen: c, title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

dcms.route("POST", "/shop/style", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var c = loadCitizen(ctx.user.id);
  if (b.coat && /^#[0-9a-fA-F]{6}$/.test(String(b.coat))) c.style.coat = String(b.coat);
  var hats = ["none", "cap", "crown", "beret", "headphones"];
  if (b.hat && hats.indexOf(String(b.hat)) >= 0) c.style.hat = String(b.hat);
  saveCitizen(c);
  return { ok: true, citizen: c };
});

// Покупка земельного участка
dcms.route("POST", "/plot/buy", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var pid = String((ctx.body && ctx.body.id) || "");
  var p = loadPlot(pid);
  if (!p) return dcms.error(404, "Участок не найден");
  if (p.ownerUid && p.ownerUid !== 0) return dcms.error(400, "Участок уже принадлежит другому жителю");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < p.price) return dcms.error(400, "Недостаточно монет (" + p.price + " DC)");
  c.cash -= p.price;
  addXp(c, 50);
  p.ownerUid = ctx.user.id;
  p.bldType = "house";
  p.level = 1;
  p.title = "Дом " + ctx.user.nick;
  p.motto = "Добро пожаловать в гости!";
  p.lastCollect = dcms.now();
  dcms.store.set("plots", pid, p);
  saveCitizen(c);
  dcms.sse.publish("all", "plg_city_event", { type: "buy_plot", text: ctx.user.nick + " купил участок в районе «" + p.district + "»! 🏡" });
  return { ok: true, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Постройка / смена бизнеса / улучшение / кастомизация своего участка
dcms.route("POST", "/plot/build", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var pid = String(b.id || "");
  var p = loadPlot(pid);
  if (!p || p.ownerUid !== ctx.user.id) return dcms.error(403, "Это не ваш участок");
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
    if (inc <= 0) return dcms.error(400, "В кассе пока пусто");
    c.cash += inc;
    c.stats.earned = (c.stats.earned || 0) + inc;
    p.vault = 0;
    p.lastCollect = now;
    dcms.store.set("plots", pid, p);
    saveCitizen(c);
    return { ok: true, collected: inc, citizen: c, plots: listAllPlots() };
  }

  if (b.action === "upgrade") {
    if (p.level >= 5) return dcms.error(400, "Здание уже максимального 5-го уровня!");
    var bt = BLD_MAP[p.bldType] || BUILDING_TYPES[0];
    var cost = Math.round(bt.buildCost * (0.85 * p.level));
    if (c.cash < cost) return dcms.error(400, "Нужно " + cost + " DC для улучшения");
    c.cash -= cost;
    p.vault = (p.vault || 0) + calcPendingIncome(p, now);
    p.lastCollect = now;
    p.level += 1;
    var leveled = addXp(c, 45 * p.level);
    dcms.store.set("plots", pid, p);
    saveCitizen(c);
    return { ok: true, leveled: leveled, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
  }

  // Построить новый тип здания/бизнеса
  var bType = String(b.bldType || "");
  var spec = BLD_MAP[bType];
  if (!spec) return dcms.error(400, "Неизвестный тип здания");
  if ((c.skills.business || 1) < spec.reqBus) {
    return dcms.error(400, "Для открытия «" + spec.name + "» нужен навык Бизнеса " + spec.reqBus + " (Университет)");
  }
  if (c.cash < spec.buildCost) return dcms.error(400, "Нужно " + spec.buildCost + " DC для постройки");
  c.cash -= spec.buildCost;
  p.vault = (p.vault || 0) + calcPendingIncome(p, now);
  p.bldType = spec.id;
  p.level = 1;
  p.title = spec.name + " «" + ctx.user.nick + "»";
  p.lastCollect = now;
  var leveled2 = addXp(c, 60);
  dcms.store.set("plots", pid, p);
  saveCitizen(c);
  dcms.sse.publish("all", "plg_city_event", { type: "new_biz", text: ctx.user.nick + " открыл " + spec.emoji + " «" + spec.name + "» в Городе DCMS!" });
  return { ok: true, leveled: leveled2, citizen: c, plots: listAllPlots(), title: titleForLevel(c.level), nextXp: xpNeed(c.level) };
});

// Взаимодействие с чужим участком (лайк, клиент бизнеса, гостевая книга)
dcms.route("POST", "/plot/visit", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var b = ctx.body || {};
  var pid = String(b.id || "");
  var p = loadPlot(pid);
  if (!p || !p.ownerUid) return dcms.error(404, "Участок свободен");
  var c = loadCitizen(ctx.user.id);
  var now = dcms.now();

  if (b.action === "like") {
    if (p.ownerUid === ctx.user.id) return dcms.error(400, "Нельзя лайкать собственный дом");
    var last = (c.likedPlots && c.likedPlots[pid]) || 0;
    if (now - last < 43200) return dcms.error(400, "Вы уже оценивали этот участок сегодня");
    c.likedPlots[pid] = now;
    c.cash += 20;
    c.stats.visits = (c.stats.visits || 0) + 1;
    addXp(c, 12);
    p.likes = (p.likes || 0) + 1;
    dcms.store.set("plots", pid, p);
    saveCitizen(c);
    var owner = loadCitizen(p.ownerUid);
    owner.reputation = (owner.reputation || 0) + 1;
    saveCitizen(owner);
    dcms.sse.toUser(p.ownerUid, "plg_city_event", { type: "like", text: ctx.user.nick + " оценил ваш участок «" + p.title + "» ⭐" });
    return { ok: true, reward: 20, citizen: c, plots: listAllPlots() };
  }

  if (b.action === "service") {
    var bt = BLD_MAP[p.bldType];
    if (!bt || !bt.isBiz) return dcms.error(400, "Это жилой дом, а не бизнес");
    if (p.ownerUid === ctx.user.id) return dcms.error(400, "Вы владелец этого бизнеса");
    var fee = 25;
    if (c.cash < fee) return dcms.error(400, "Нужно " + fee + " DC");
    c.cash -= fee;
    c.energy = Math.min(100, c.energy + 35);
    c.mood = Math.min(100, c.mood + 22);
    addXp(c, 10);
    p.vault = (p.vault || 0) + 35; // владелец получает выручку + субсидию города!
    dcms.store.set("plots", pid, p);
    saveCitizen(c);
    dcms.sse.toUser(p.ownerUid, "plg_city_event", { type: "sale", text: ctx.user.nick + " зашёл в ваш бизнес «" + p.title + "» (+35 DC в кассу!)" });
    return { ok: true, citizen: c, plots: listAllPlots() };
  }

  if (b.action === "guestbook") {
    var msg = String(b.text || "").trim();
    if (!msg || msg.length > 140) return dcms.error(400, "Запись от 1 до 140 символов");
    p.guestbook.unshift({ uid: ctx.user.id, nick: ctx.user.nick, text: msg, time: now });
    if (p.guestbook.length > 20) p.guestbook = p.guestbook.slice(0, 20);
    dcms.store.set("plots", pid, p);
    return { ok: true, plots: listAllPlots() };
  }

  return dcms.error(400, "Неизвестное действие");
});

// Обмен DC на баллы сайта DCMS
dcms.route("POST", "/exchange", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var rate = Math.round(cfgNum("exchange_dc", 1000));
  if (rate <= 0) return dcms.error(403, "Обмен на баллы сайта отключён администратором");
  var c = loadCitizen(ctx.user.id);
  if (c.cash < rate) return dcms.error(400, "Нужно " + rate + " DC");
  c.cash -= rate;
  saveCitizen(c);
  dcms.users.addBalls(ctx.user.id, 10);
  return { ok: true, balls: 10, citizen: c };
});

// Рейтинг жителей мегаполиса
dcms.route("GET", "/leaderboard", function(ctx) {
  var rows = dcms.store.list("citizens") || [];
  var items = [];
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i].value;
    if (!c || !c.uid) continue;
    items.push({
      uid: c.uid,
      user: dcms.users.ref(c.uid),
      level: c.level || 1,
      title: titleForLevel(c.level || 1),
      cash: c.cash || 0,
      reputation: c.reputation || 0,
      job: JOB_MAP[c.job] ? JOB_MAP[c.job].emoji + " " + JOB_MAP[c.job].name : ""
    });
  }
  items.sort(function(a, b) { return b.level - a.level || b.cash - a.cash; });
  return { items: items.slice(0, 30), total: items.length };
});

// Админ-статистика и выдача грантов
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
  return {
    totalCitizens: players.length,
    onlineCount: getOnlinePlayers().length,
    ownedPlots: ownedPlots,
    totalPlots: PLOT_SPECS.length,
    totalCash: totalCash,
    players: players.slice(0, 50)
  };
});

dcms.route("POST", "/admin/grant", function(ctx) {
  if (!ctx.isAdmin) return dcms.error(403, "Только для администраторов");
  var b = ctx.body || {};
  var uid = Number(b.uid);
  var cash = Math.max(0, Math.min(500000, Math.floor(Number(b.cash || 0))));
  if (!uid || !cash) return dcms.error(400, "Укажите ID игрока и сумму");
  var c = loadCitizen(uid);
  c.cash += cash;
  saveCitizen(c);
  dcms.sse.toUser(uid, "plg_city_event", { type: "grant", text: "Мэрия выдала вам грант +" + cash + " DC! 🏛️" });
  return { ok: true, cash: c.cash };
});
