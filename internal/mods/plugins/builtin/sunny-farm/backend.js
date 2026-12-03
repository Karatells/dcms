// Серверная логика плагина «Солнечная Долина» (sunny-farm)
// Выполняется в Goja-песочнице DCMS Social без перекомпиляции.
dcms.log("Запуск онлайн-фермы «Солнечная Долина» v1.0.0");

var GRID_SIZE = 6;
var TOTAL_PLOTS = GRID_SIZE * GRID_SIZE;

var CROPS = [
  { id: "carrot",     name: "Морковь",        emoji: "🥕", reqLvl: 1,  seedCost: 10,  growSec: 30,   sell: 24,   xp: 6,   color: "#f97316" },
  { id: "strawberry", name: "Клубника",       emoji: "🍓", reqLvl: 1,  seedCost: 22,  growSec: 60,   sell: 56,   xp: 12,  color: "#ef4444" },
  { id: "wheat",      name: "Пшеница",        emoji: "🌾", reqLvl: 2,  seedCost: 35,  growSec: 120,  sell: 94,   xp: 18,  color: "#eab308" },
  { id: "tomato",     name: "Томат",          emoji: "🍅", reqLvl: 3,  seedCost: 55,  growSec: 180,  sell: 152,  xp: 26,  color: "#dc2626" },
  { id: "corn",       name: "Кукуруза",       emoji: "🌽", reqLvl: 4,  seedCost: 85,  growSec: 300,  sell: 242,  xp: 38,  color: "#facc15" },
  { id: "sunflower",  name: "Подсолнух",      emoji: "🌻", reqLvl: 5,  seedCost: 130, growSec: 420,  sell: 375,  xp: 54,  color: "#fbbf24" },
  { id: "pumpkin",    name: "Тыква",          emoji: "🎃", reqLvl: 6,  seedCost: 190, growSec: 600,  sell: 560,  xp: 76,  color: "#ea580c" },
  { id: "grape",      name: "Виноград",       emoji: "🍇", reqLvl: 8,  seedCost: 290, growSec: 900,  sell: 865,  xp: 112, color: "#9333ea" },
  { id: "watermelon", name: "Арбуз",          emoji: "🍉", reqLvl: 10, seedCost: 420, growSec: 1200, sell: 1290, xp: 158, color: "#16a34a" },
  { id: "moonflower", name: "Лунный цветок",  emoji: "🌟", reqLvl: 12, seedCost: 700, growSec: 1800, sell: 2350, xp: 265, color: "#38bdf8" }
];

var CROP_MAP = {};
for (var ci = 0; ci < CROPS.length; ci++) {
  CROP_MAP[CROPS[ci].id] = CROPS[ci];
}

var UPGRADES = {
  watering: {
    name: "Золотая лейка",
    desc: "Увеличивает площадь полива за одно нажатие",
    maxLvl: 3,
    costs: [0, 450, 1450],
    labels: ["1 грядка", "Крест (5 грядок)", "Квадрат 3×3 (9 грядок)"]
  },
  barn: {
    name: "Уютный амбар",
    desc: "+10% к доходу от продажи урожая на рынке за уровень",
    maxLvl: 5,
    costs: [0, 350, 850, 1800, 3600],
    labels: ["Базовый", "+10% к цене", "+20% к цене", "+30% к цене", "+40% к цене"]
  },
  windmill: {
    name: "Ветряная мельница",
    desc: "Ускоряет рост всех культур на 8% за уровень",
    maxLvl: 5,
    costs: [0, 400, 950, 2100, 4200],
    labels: ["Базовая", "-8% времени", "-16% времени", "-24% времени", "-32% времени"]
  }
};

function cfgNum(key, defVal) {
  var v = Number(dcms.config.get(key));
  if (isNaN(v)) return defVal;
  return v;
}

function xpForLevel(lvl) {
  return Math.floor(80 * Math.pow(lvl, 1.45));
}

function hashInt(n) {
  var x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// Текущая погода долины (меняется каждые 15 минут)
function getWeather() {
  var now = dcms.now();
  var slot = Math.floor(now / 900);
  var r = hashInt(slot + 101);
  var type = "sunny";
  var title = "Солнечно";
  var desc = "Отличная погода для урожая";
  if (r > 0.88) {
    type = "starfall";
    title = "Звёздный бриз";
    desc = "+25% опыта за сбор урожая!";
  } else if (r > 0.72) {
    type = "rain";
    title = "Тёплый дождь";
    desc = "Грядки поливаются сами при посадке!";
  } else if (r > 0.52) {
    type = "breeze";
    title = "Свежий ветер";
    desc = "Мельница крутится быстрее (-10% к росту)";
  }
  return {
    type: type,
    title: title,
    desc: desc,
    nextChange: (slot + 1) * 900
  };
}

// Динамические цены на рынке (меняются каждые 30 минут)
function getMarket() {
  var now = dcms.now();
  var slot = Math.floor(now / 1800);
  var mults = {};
  var hotIdx = Math.floor(hashInt(slot + 555) * CROPS.length);
  var hotId = CROPS[hotIdx].id;
  var rewardMult = Math.max(0.2, cfgNum("reward_mult", 1));
  for (var i = 0; i < CROPS.length; i++) {
    var c = CROPS[i];
    var h = hashInt(slot * 31 + i * 17 + 9);
    var m = 0.85 + h * 0.45; // 0.85 .. 1.30
    if (c.id === hotId) m = 1.45;
    mults[c.id] = Math.round(m * 100) / 100;
  }
  return {
    slot: slot,
    nextUpdate: (slot + 1) * 1800,
    hotCrop: hotId,
    mults: mults,
    rewardMult: rewardMult
  };
}

function generateOrders(lvl, seedBase) {
  var avail = [];
  for (var i = 0; i < CROPS.length; i++) {
    if (CROPS[i].reqLvl <= lvl) avail.push(CROPS[i]);
  }
  if (!avail.length) avail.push(CROPS[0]);
  var names = ["Пекарь Миша", "Тётушка Клава", "Шеф-повар Антон", "Травница Лиза", "Купец Егор", "Кондитер Соня"];
  var orders = [];
  for (var k = 0; k < 3; k++) {
    var s = seedBase + k * 97;
    var items = {};
    var countTypes = (avail.length >= 2 && k > 0) ? 2 : 1;
    var baseVal = 0;
    var baseXp = 0;
    for (var t = 0; t < countTypes; t++) {
      var pick = avail[Math.floor(hashInt(s + t * 13) * avail.length)];
      var qty = 2 + Math.floor(hashInt(s + t * 29) * 4);
      items[pick.id] = (items[pick.id] || 0) + qty;
      baseVal += pick.sell * qty;
      baseXp += pick.xp * qty;
    }
    orders.push({
      id: "ord_" + String(seedBase) + "_" + String(k),
      client: names[Math.floor(hashInt(s + 7) * names.length)],
      items: items,
      rewardCoins: Math.round(baseVal * 1.38),
      rewardXp: Math.round(baseXp * 1.25),
      rewardFert: 1
    });
  }
  return orders;
}

function createInitialFarm(uid) {
  var startCoins = Math.max(50, Math.round(cfgNum("start_coins", 180)));
  var plots = [];
  for (var y = 0; y < GRID_SIZE; y++) {
    for (var x = 0; x < GRID_SIZE; x++) {
      var unlocked = (x >= 1 && x <= 3 && y >= 1 && y <= 3);
      plots.push({
        unlocked: unlocked,
        crop: null,
        plantedAt: 0,
        duration: 0,
        watered: false,
        fertilized: false,
        bonusYield: false
      });
    }
  }
  var now = dcms.now();
  return {
    uid: uid,
    coins: startCoins,
    xp: 0,
    level: 1,
    fertilizers: 3,
    barn: {},
    plots: plots,
    upgrades: { watering: 1, barn: 1, windmill: 1 },
    orders: generateOrders(1, now),
    stats: { harvested: 0, earned: 0, helped: 0, visits: 0 },
    helpedMap: {},
    createdAt: now,
    updatedAt: now
  };
}

function loadFarm(uid) {
  var key = String(uid);
  var f = dcms.store.get("farms", key);
  if (!f || !f.plots || f.plots.length !== TOTAL_PLOTS) {
    f = createInitialFarm(uid);
    dcms.store.set("farms", key, f);
  }
  if (!f.barn) f.barn = {};
  if (!f.upgrades) f.upgrades = { watering: 1, barn: 1, windmill: 1 };
  if (!f.stats) f.stats = { harvested: 0, earned: 0, helped: 0, visits: 0 };
  if (!f.helpedMap) f.helpedMap = {};
  if (!f.orders || !f.orders.length) f.orders = generateOrders(f.level || 1, dcms.now());
  return f;
}

function saveFarm(f) {
  f.updatedAt = dcms.now();
  dcms.store.set("farms", String(f.uid), f);
}

function addXp(f, amount) {
  var leveledUp = false;
  f.xp = (f.xp || 0) + amount;
  while (f.xp >= xpForLevel(f.level)) {
    f.xp -= xpForLevel(f.level);
    f.level += 1;
    f.coins += 50 * f.level;
    f.fertilizers = (f.fertilizers || 0) + 2;
    leveledUp = true;
  }
  return leveledUp;
}

function unlockPrice(f) {
  var cnt = 0;
  for (var i = 0; i < f.plots.length; i++) {
    if (f.plots[i].unlocked) cnt++;
  }
  return 120 + Math.max(0, cnt - 9) * 95;
}

function isReady(p, now) {
  if (!p || !p.crop) return false;
  return (now - p.plantedAt) >= p.duration;
}

function buildStateResp(f, viewerUid) {
  var weather = getWeather();
  var market = getMarket();
  return {
    now: dcms.now(),
    farm: f,
    owner: dcms.users.ref(f.uid),
    isOwner: viewerUid === f.uid,
    nextLevelXp: xpForLevel(f.level),
    unlockPrice: unlockPrice(f),
    weather: weather,
    market: market,
    crops: CROPS,
    upgrades: UPGRADES,
    exchangeCoins: Math.max(0, Math.round(cfgNum("exchange_coins", 500)))
  };
}

// ────────────────────────── API МАРШРУТЫ ──────────────────────────

dcms.route("GET", "/state", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Войдите в аккаунт, чтобы играть на ферме");
  var f = loadFarm(ctx.user.id);
  return buildStateResp(f, ctx.user.id);
});

dcms.route("POST", "/plant", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var body = ctx.body || {};
  var idx = Number(body.plot);
  var cropId = String(body.crop || "");
  var crop = CROP_MAP[cropId];
  if (!crop) return dcms.error(400, "Неизвестная культура");
  if (isNaN(idx) || idx < 0 || idx >= TOTAL_PLOTS) return dcms.error(400, "Некорректная грядка");

  var f = loadFarm(ctx.user.id);
  var p = f.plots[idx];
  if (!p.unlocked) return dcms.error(400, "Сначала разблокируйте этот участок");
  if (p.crop) return dcms.error(400, "На этой грядке уже что-то растёт");
  if (f.level < crop.reqLvl) return dcms.error(400, "Требуется уровень " + crop.reqLvl);
  if (f.coins < crop.seedCost) return dcms.error(400, "Недостаточно монет (" + crop.seedCost + " 🪙)");

  var weather = getWeather();
  var speedMult = Math.max(0.2, cfgNum("growth_speed", 1));
  var millBonus = 1 - Math.max(0, (f.upgrades.windmill || 1) - 1) * 0.08;
  var windBonus = weather.type === "breeze" ? 0.90 : 1.0;
  var dur = Math.max(8, Math.round((crop.growSec * millBonus * windBonus) / speedMult));
  var autoWater = weather.type === "rain";
  if (autoWater) dur = Math.max(6, Math.round(dur * 0.72));

  f.coins -= crop.seedCost;
  p.crop = crop.id;
  p.plantedAt = dcms.now();
  p.duration = dur;
  p.watered = autoWater;
  p.fertilized = false;
  p.bonusYield = false;
  saveFarm(f);
  return buildStateResp(f, ctx.user.id);
});

dcms.route("POST", "/water", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var idx = Number((ctx.body && ctx.body.plot));
  if (isNaN(idx) || idx < 0 || idx >= TOTAL_PLOTS) return dcms.error(400, "Некорректная грядка");

  var f = loadFarm(ctx.user.id);
  var wLvl = f.upgrades.watering || 1;
  var cx = idx % GRID_SIZE;
  var cy = Math.floor(idx / GRID_SIZE);
  var targets = [];
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      if (wLvl === 1 && (dx !== 0 || dy !== 0)) continue;
      if (wLvl === 2 && Math.abs(dx) + Math.abs(dy) > 1) continue;
      var nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && nx < GRID_SIZE && ny >= 0 && ny < GRID_SIZE) {
        targets.push(ny * GRID_SIZE + nx);
      }
    }
  }

  var now = dcms.now();
  var wateredPlots = [];
  for (var i = 0; i < targets.length; i++) {
    var ti = targets[i];
    var p = f.plots[ti];
    if (p.unlocked && p.crop && !p.watered && !isReady(p, now)) {
      var rem = Math.max(0, (p.plantedAt + p.duration) - now);
      var cut = Math.floor(rem * 0.32);
      p.duration = Math.max(4, p.duration - cut);
      p.watered = true;
      wateredPlots.push(ti);
    }
  }
  if (!wateredPlots.length) return dcms.error(400, "Нет сухих растущих грядок для полива");

  var leveled = addXp(f, wateredPlots.length * 2);
  saveFarm(f);
  var resp = buildStateResp(f, ctx.user.id);
  resp.wateredPlots = wateredPlots;
  resp.leveledUp = leveled;
  return resp;
});

dcms.route("POST", "/fertilize", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var idx = Number((ctx.body && ctx.body.plot));
  if (isNaN(idx) || idx < 0 || idx >= TOTAL_PLOTS) return dcms.error(400, "Некорректная грядка");

  var f = loadFarm(ctx.user.id);
  var p = f.plots[idx];
  var now = dcms.now();
  if (!p.unlocked || !p.crop) return dcms.error(400, "На грядке ничего не растёт");
  if (p.fertilized) return dcms.error(400, "Грядка уже удобрена");
  if (isReady(p, now)) return dcms.error(400, "Урожай уже созрел — собирайте!");

  if ((f.fertilizers || 0) > 0) {
    f.fertilizers -= 1;
  } else if (f.coins >= 35) {
    f.coins -= 35;
  } else {
    return dcms.error(400, "Нет удобрений (нужно 35 🪙 для покупки)");
  }

  var rem = Math.max(0, (p.plantedAt + p.duration) - now);
  p.duration = Math.max(2, p.duration - Math.floor(rem * 0.55));
  p.fertilized = true;
  p.bonusYield = Math.random() < 0.55;
  addXp(f, 5);
  saveFarm(f);
  return buildStateResp(f, ctx.user.id);
});

dcms.route("POST", "/harvest", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var body = ctx.body || {};
  var f = loadFarm(ctx.user.id);
  var now = dcms.now();
  var weather = getWeather();
  var xpMult = weather.type === "starfall" ? 1.25 : 1.0;

  var indices = [];
  if (body.all) {
    for (var i = 0; i < TOTAL_PLOTS; i++) {
      if (f.plots[i].unlocked && isReady(f.plots[i], now)) indices.push(i);
    }
  } else {
    var idx = Number(body.plot);
    if (isNaN(idx) || idx < 0 || idx >= TOTAL_PLOTS) return dcms.error(400, "Некорректная грядка");
    if (!isReady(f.plots[idx], now)) return dcms.error(400, "Урожай ещё не созрел");
    indices.push(idx);
  }
  if (!indices.length) return dcms.error(400, "Пока нет созревшего урожая");

  var gainedXp = 0;
  var harvested = [];
  for (var k = 0; k < indices.length; k++) {
    var pi = indices[k];
    var p = f.plots[pi];
    var crop = CROP_MAP[p.crop];
    if (!crop) continue;
    var qty = 1 + (p.bonusYield ? 1 : 0);
    if (p.watered && Math.random() < 0.25) qty += 1;
    f.barn[crop.id] = (f.barn[crop.id] || 0) + qty;
    var xp = Math.round(crop.xp * xpMult * (qty > 1 ? 1.25 : 1));
    gainedXp += xp;
    f.stats.harvested = (f.stats.harvested || 0) + qty;
    harvested.push({ plot: pi, crop: crop.id, emoji: crop.emoji, qty: qty, xp: xp });
    p.crop = null;
    p.plantedAt = 0;
    p.duration = 0;
    p.watered = false;
    p.fertilized = false;
    p.bonusYield = false;
  }

  var leveled = addXp(f, gainedXp);
  saveFarm(f);
  if (leveled) {
    dcms.sse.publish("all", "plg_farm_event", {
      type: "levelup",
      nick: ctx.user.nick,
      uid: ctx.user.id,
      level: f.level,
      text: ctx.user.nick + " достиг " + f.level + " уровня в Солнечной Долине! 🎉"
    });
  }
  var resp = buildStateResp(f, ctx.user.id);
  resp.harvested = harvested;
  resp.gainedXp = gainedXp;
  resp.leveledUp = leveled;
  return resp;
});

dcms.route("POST", "/unlock", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var idx = Number((ctx.body && ctx.body.plot));
  if (isNaN(idx) || idx < 0 || idx >= TOTAL_PLOTS) return dcms.error(400, "Некорректный участок");

  var f = loadFarm(ctx.user.id);
  var p = f.plots[idx];
  if (p.unlocked) return dcms.error(400, "Участок уже открыт");
  var price = unlockPrice(f);
  if (f.coins < price) return dcms.error(400, "Недостаточно монет (нужно " + price + " 🪙)");

  f.coins -= price;
  p.unlocked = true;
  var leveled = addXp(f, 25);
  saveFarm(f);
  var resp = buildStateResp(f, ctx.user.id);
  resp.leveledUp = leveled;
  return resp;
});

dcms.route("POST", "/sell", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var body = ctx.body || {};
  var f = loadFarm(ctx.user.id);
  var market = getMarket();
  var barnBonus = 1 + Math.max(0, (f.upgrades.barn || 1) - 1) * 0.10;
  var totalEarned = 0;
  var totalSold = 0;

  if (body.all) {
    for (var id in f.barn) {
      var q = f.barn[id] || 0;
      var crop = CROP_MAP[id];
      if (q > 0 && crop) {
        var unit = Math.round(crop.sell * (market.mults[id] || 1) * market.rewardMult * barnBonus);
        totalEarned += unit * q;
        totalSold += q;
        delete f.barn[id];
      }
    }
  } else {
    var cid = String(body.crop || "");
    var cropOne = CROP_MAP[cid];
    if (!cropOne) return dcms.error(400, "Неизвестная культура");
    var have = f.barn[cid] || 0;
    var qty = body.qty ? Math.min(have, Math.max(1, Math.floor(Number(body.qty)))) : have;
    if (qty <= 0) return dcms.error(400, "В амбаре нет этого урожая");
    var unitOne = Math.round(cropOne.sell * (market.mults[cid] || 1) * market.rewardMult * barnBonus);
    totalEarned = unitOne * qty;
    totalSold = qty;
    f.barn[cid] = have - qty;
    if (f.barn[cid] <= 0) delete f.barn[cid];
  }

  if (totalSold <= 0) return dcms.error(400, "Амбар пуст — нечего продавать");
  f.coins += totalEarned;
  f.stats.earned = (f.stats.earned || 0) + totalEarned;
  saveFarm(f);
  var resp = buildStateResp(f, ctx.user.id);
  resp.earned = totalEarned;
  resp.sold = totalSold;
  return resp;
});

dcms.route("POST", "/order/complete", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var ordId = String((ctx.body && ctx.body.id) || "");
  var f = loadFarm(ctx.user.id);
  var foundIdx = -1;
  for (var i = 0; i < f.orders.length; i++) {
    if (f.orders[i].id === ordId) { foundIdx = i; break; }
  }
  if (foundIdx < 0) return dcms.error(404, "Заказ не найден");
  var ord = f.orders[foundIdx];
  for (var cid in ord.items) {
    if ((f.barn[cid] || 0) < ord.items[cid]) {
      return dcms.error(400, "В амбаре недостаточно урожая для этого заказа");
    }
  }
  for (var cid2 in ord.items) {
    f.barn[cid2] -= ord.items[cid2];
    if (f.barn[cid2] <= 0) delete f.barn[cid2];
  }
  f.coins += ord.rewardCoins;
  f.fertilizers = (f.fertilizers || 0) + (ord.rewardFert || 1);
  f.stats.earned = (f.stats.earned || 0) + ord.rewardCoins;
  var leveled = addXp(f, ord.rewardXp);
  // Генерируем новый заказ взамен выполненного
  var fresh = generateOrders(f.level, dcms.now() + foundIdx * 31)[0];
  fresh.id = "ord_" + String(dcms.now()) + "_" + String(foundIdx);
  f.orders[foundIdx] = fresh;
  saveFarm(f);
  var resp = buildStateResp(f, ctx.user.id);
  resp.leveledUp = leveled;
  resp.completedOrder = ord;
  return resp;
});

dcms.route("POST", "/upgrade", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var kind = String((ctx.body && ctx.body.kind) || "");
  var spec = UPGRADES[kind];
  if (!spec) return dcms.error(400, "Неизвестное улучшение");

  var f = loadFarm(ctx.user.id);
  var cur = f.upgrades[kind] || 1;
  if (cur >= spec.maxLvl) return dcms.error(400, "Достигнут максимальный уровень");
  var cost = spec.costs[cur];
  if (f.coins < cost) return dcms.error(400, "Недостаточно монет (нужно " + cost + " 🪙)");

  f.coins -= cost;
  f.upgrades[kind] = cur + 1;
  var leveled = addXp(f, 40 * cur);
  saveFarm(f);
  var resp = buildStateResp(f, ctx.user.id);
  resp.leveledUp = leveled;
  return resp;
});

dcms.route("POST", "/buy-fertilizer", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var qty = Math.max(1, Math.min(20, Math.floor(Number((ctx.body && ctx.body.qty) || 1))));
  var cost = qty * 35;
  var f = loadFarm(ctx.user.id);
  if (f.coins < cost) return dcms.error(400, "Недостаточно монет (нужно " + cost + " 🪙)");
  f.coins -= cost;
  f.fertilizers = (f.fertilizers || 0) + qty;
  saveFarm(f);
  return buildStateResp(f, ctx.user.id);
});

dcms.route("POST", "/exchange", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var rate = Math.round(cfgNum("exchange_coins", 500));
  if (rate <= 0) return dcms.error(403, "Обмен на баллы сайта отключён администратором");
  var packs = Math.max(1, Math.min(50, Math.floor(Number((ctx.body && ctx.body.packs) || 1))));
  var cost = packs * rate;
  var balls = packs * 10;
  var f = loadFarm(ctx.user.id);
  if (f.coins < cost) return dcms.error(400, "Нужно " + cost + " фермерских монет");
  f.coins -= cost;
  saveFarm(f);
  dcms.users.addBalls(ctx.user.id, balls);
  var resp = buildStateResp(f, ctx.user.id);
  resp.exchangedBalls = balls;
  return resp;
});

dcms.route("GET", "/leaderboard", function(ctx) {
  var rows = dcms.store.list("farms") || [];
  var items = [];
  for (var i = 0; i < rows.length; i++) {
    var f = rows[i].value;
    if (!f || !f.uid) continue;
    var unlocked = 0;
    if (f.plots) {
      for (var j = 0; j < f.plots.length; j++) if (f.plots[j].unlocked) unlocked++;
    }
    items.push({
      uid: f.uid,
      user: dcms.users.ref(f.uid),
      level: f.level || 1,
      xp: f.xp || 0,
      coins: f.coins || 0,
      harvested: (f.stats && f.stats.harvested) || 0,
      unlocked: unlocked
    });
  }
  items.sort(function(a, b) {
    if (b.level !== a.level) return b.level - a.level;
    if (b.harvested !== a.harvested) return b.harvested - a.harvested;
    return b.coins - a.coins;
  });
  return { items: items.slice(0, 30), total: items.length };
});

dcms.route("GET", "/visit/:uid", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var targetUid = Number(ctx.params.uid);
  if (!targetUid) return dcms.error(400, "Некорректный ID фермера");
  var f = dcms.store.get("farms", String(targetUid));
  if (!f) return dcms.error(404, "У этого пользователя ещё нет фермы");
  var myFarm = loadFarm(ctx.user.id);
  var lastHelp = (myFarm.helpedMap && myFarm.helpedMap[String(targetUid)]) || 0;
  var canHelp = (targetUid !== ctx.user.id) && (dcms.now() - lastHelp >= 43200);
  var resp = buildStateResp(f, ctx.user.id);
  resp.canHelp = canHelp;
  resp.nextHelpAt = lastHelp + 43200;
  return resp;
});

dcms.route("POST", "/help/:uid", function(ctx) {
  if (!ctx.user) return dcms.error(401, "Требуется авторизация");
  var targetUid = Number(ctx.params.uid);
  if (!targetUid || targetUid === ctx.user.id) return dcms.error(400, "Нельзя помогать самому себе");
  var target = dcms.store.get("farms", String(targetUid));
  if (!target) return dcms.error(404, "Ферма соседа не найдена");

  var myFarm = loadFarm(ctx.user.id);
  var now = dcms.now();
  var lastHelp = (myFarm.helpedMap && myFarm.helpedMap[String(targetUid)]) || 0;
  if (now - lastHelp < 43200) {
    return dcms.error(400, "Вы уже помогали этому соседу сегодня. Приходите позже!");
  }

  var helpedCount = 0;
  for (var i = 0; i < target.plots.length && helpedCount < 6; i++) {
    var p = target.plots[i];
    if (p.unlocked && p.crop && !p.watered && !isReady(p, now)) {
      var rem = Math.max(0, (p.plantedAt + p.duration) - now);
      p.duration = Math.max(4, p.duration - Math.floor(rem * 0.35));
      p.watered = true;
      helpedCount++;
    }
  }
  target.stats.visits = (target.stats.visits || 0) + 1;
  target.coins += 25;
  saveFarm(target);

  myFarm.helpedMap[String(targetUid)] = now;
  myFarm.coins += 45;
  myFarm.stats.helped = (myFarm.stats.helped || 0) + 1;
  addXp(myFarm, 18);
  saveFarm(myFarm);

  dcms.sse.toUser(targetUid, "plg_farm_event", {
    type: "help",
    from: ctx.user.nick,
    watered: helpedCount,
    text: ctx.user.nick + " заглянул на вашу ферму, полил " + helpedCount + " грядок и оставил +25 🪙!"
  });

  var resp = buildStateResp(target, ctx.user.id);
  resp.canHelp = false;
  resp.helpedWatered = helpedCount;
  resp.rewardCoins = 45;
  return resp;
});

// ────────────────────────── АДМИН-API ФЕРМЫ ──────────────────────────

dcms.route("GET", "/admin/stats", function(ctx) {
  if (!ctx.isAdmin) return dcms.error(403, "Доступ только для администраторов");
  var rows = dcms.store.list("farms") || [];
  var totalCoins = 0, totalHarvested = 0, players = [];
  for (var i = 0; i < rows.length; i++) {
    var f = rows[i].value;
    if (!f || !f.uid) continue;
    totalCoins += f.coins || 0;
    totalHarvested += (f.stats && f.stats.harvested) || 0;
    players.push({
      uid: f.uid,
      user: dcms.users.ref(f.uid),
      level: f.level || 1,
      coins: f.coins || 0,
      harvested: (f.stats && f.stats.harvested) || 0,
      updatedAt: f.updatedAt || 0
    });
  }
  players.sort(function(a, b) { return b.level - a.level || b.coins - a.coins; });
  return {
    totalPlayers: players.length,
    totalCoins: totalCoins,
    totalHarvested: totalHarvested,
    weather: getWeather(),
    players: players.slice(0, 50)
  };
});

dcms.route("POST", "/admin/gift", function(ctx) {
  if (!ctx.isAdmin) return dcms.error(403, "Доступ только для администраторов");
  var body = ctx.body || {};
  var uid = Number(body.uid);
  var coins = Math.max(0, Math.min(100000, Math.floor(Number(body.coins || 0))));
  var fert = Math.max(0, Math.min(100, Math.floor(Number(body.fertilizers || 0))));
  if (!uid) return dcms.error(400, "Укажите ID игрока");
  var f = loadFarm(uid);
  f.coins += coins;
  f.fertilizers = (f.fertilizers || 0) + fert;
  saveFarm(f);
  dcms.sse.toUser(uid, "plg_farm_event", {
    type: "gift",
    text: "Администратор подарил вашей ферме +" + coins + " 🪙" + (fert ? " и +" + fert + " удобр." : "") + "!"
  });
  return { ok: true, coins: f.coins, fertilizers: f.fertilizers };
});
