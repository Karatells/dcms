// Package pet — онлайн-игра «Тамагочи» с 6 персонажами, эволюцией, магазином, мини-игрой и визитами к друзьям.
package pet

import (
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"sort"
	"strings"
	"sync"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// Pet — виртуальный питомец пользователя.
type Pet struct {
	store.Base
	IDUser     int64   `json:"id_user"`
	Name       string  `json:"name"`
	Species    string  `json:"species"` // cat | dog | dragon | fox | bunny | robot
	Level      int64   `json:"level"`
	XP         int64   `json:"xp"`
	Hunger     float64 `json:"hunger"`     // 0..100 (сытость)
	Happiness  float64 `json:"happiness"`  // 0..100 (настроение)
	Energy     float64 `json:"energy"`     // 0..100 (энергия)
	Hygiene    float64 `json:"hygiene"`    // 0..100 (чистота)
	Health     float64 `json:"health"`     // 0..100 (здоровье)
	IsSleeping bool    `json:"is_sleeping"`
	IsSick     bool    `json:"is_sick"`
	Accessory  string  `json:"accessory"` // crown | hat | glasses | bow | scarf | headphones
	Outfit     string  `json:"outfit"`    // hoodie | cape | kimono | tuxedo | spacesuit | armor
	Room       string  `json:"room"`      // cozy | meadow | space | beach | cyber
	InvJSON    string  `json:"inv_json"`  // JSON map[string]int (еда/аптечка)
	OwnedJSON  string  `json:"owned_json"` // JSON []string (купленные аксессуары и фоны)
	BornAt     int64   `json:"born_at"`
	UpdatedAt  int64   `json:"updated_at"`
	LastWalkAt int64   `json:"last_walk_at"`
	LastPlayAt int64   `json:"last_play_at"`
	LastPetAt  int64   `json:"last_pet_at"`
	LastFeedAt int64   `json:"last_feed_at"`
	LastWashAt int64   `json:"last_wash_at"`
	TotalPets  int64   `json:"total_pets"`
}

// PetLog — журнал событий питомца.
type PetLog struct {
	store.Base
	IDPet int64  `json:"id_pet"`
	Text  string `json:"text"`
	Icon  string `json:"icon"`
	Time  int64  `json:"time"`
}

type speciesDef struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Emoji string `json:"emoji"`
	Trait string `json:"trait"`
	Color string `json:"color"`
	VIP   bool   `json:"vip,omitempty"`
}

type shopItem struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`     // food | acc | outfit | room
	Currency string `json:"currency"` // balls | money
	Name     string `json:"name"`
	Emoji    string `json:"emoji"`
	Price    int64  `json:"price"`
	Desc     string `json:"desc"`
	Hunger   int    `json:"hunger,omitempty"`
	Happy    int    `json:"happy,omitempty"`
	Energy   int    `json:"energy,omitempty"`
	Health   int    `json:"health,omitempty"`
	XP       int64  `json:"xp,omitempty"`
}

var speciesList = []speciesDef{
	{ID: "cat", Name: "Котик", Emoji: "🐱", Trait: "+25% настроения от ласки", Color: "#f59e0b"},
	{ID: "dog", Name: "Щенок", Emoji: "🐶", Trait: "+25% опыта (XP) за игры", Color: "#d97706"},
	{ID: "dragon", Name: "Дракончик", Emoji: "🐉", Trait: "Медленнее теряет энергию", Color: "#10b981"},
	{ID: "fox", Name: "Лисёнок", Emoji: "🦊", Trait: "Находит больше баллов на прогулке", Color: "#f97316"},
	{ID: "bunny", Name: "Кролик", Emoji: "🐰", Trait: "Дольше остаётся чистым", Color: "#ec4899"},
	{ID: "robot", Name: "Кибер-бот", Emoji: "🤖", Trait: "Быстрее заряжается во сне", Color: "#6366f1"},
	// Эксклюзивные VIP-персонажи
	{ID: "unicorn", Name: "Единорог", Emoji: "🦄", Trait: "VIP: +30% XP и иммунитет к болезням", Color: "#c084fc", VIP: true},
	{ID: "phoenix", Name: "Феникс", Emoji: "🔥", Trait: "VIP: 2× заряд энергии и +30% баллов на прогулке", Color: "#ef4444", VIP: true},
	{ID: "astrocat", Name: "Космо-кот", Emoji: "🌌", Trait: "VIP: на 35% медленнее устаёт и голодает", Color: "#38bdf8", VIP: true},
}

var shopCatalog = []shopItem{
	// Еда и зелья
	{ID: "apple", Kind: "food", Currency: "balls", Name: "Сочное яблоко", Emoji: "🍎", Price: 8, Desc: "+22 сытости, +5 здоровья", Hunger: 22, Health: 5, XP: 5},
	{ID: "pizza", Kind: "food", Currency: "balls", Name: "Пицца", Emoji: "🍕", Price: 16, Desc: "+40 сытости, +12 настроения", Hunger: 40, Happy: 12, XP: 8},
	{ID: "sushi", Kind: "food", Currency: "balls", Name: "Сет суши", Emoji: "🍣", Price: 24, Desc: "+50 сытости, +20 настроения", Hunger: 50, Happy: 20, XP: 12},
	{ID: "cake", Kind: "food", Currency: "balls", Name: "Праздничный торт", Emoji: "🍰", Price: 30, Desc: "+35 сытости, +35 настроения", Hunger: 35, Happy: 35, XP: 15},
	{ID: "energy_drink", Kind: "food", Currency: "balls", Name: "Ягодный смузи", Emoji: "🥤", Price: 18, Desc: "+40 энергии, +10 настроения", Energy: 40, Happy: 10, XP: 8},
	{ID: "medkit", Kind: "food", Currency: "balls", Name: "Витаминки", Emoji: "💊", Price: 15, Desc: "+50 здоровья, лечит болезнь", Health: 50, XP: 6},
	// Одежда (за баллы и за монеты)
	{ID: "hoodie", Kind: "outfit", Currency: "balls", Name: "Уютное худи", Emoji: "👕", Price: 75, Desc: "Стильная фиолетовая толстовка с карманом"},
	{ID: "kimono", Kind: "outfit", Currency: "balls", Name: "Кимоно", Emoji: "🥋", Price: 110, Desc: "Восточное кимоно с красным поясом"},
	{ID: "cape", Kind: "outfit", Currency: "balls", Name: "Королевский плащ", Emoji: "🧥", Price: 130, Desc: "Алый плащ с золотой застёжкой"},
	{ID: "tuxedo", Kind: "outfit", Currency: "money", Name: "Смокинг", Emoji: "🤵", Price: 25, Desc: "Элегантный чёрный смокинг с бабочкой"},
	{ID: "spacesuit", Kind: "outfit", Currency: "money", Name: "Скафандр", Emoji: "🚀", Price: 40, Desc: "Космический костюм исследователя"},
	{ID: "armor", Kind: "outfit", Currency: "money", Name: "Золотая броня", Emoji: "⚔️", Price: 60, Desc: "Сияющие рыцарские доспехи"},
	// Аксессуары
	{ID: "bow", Kind: "acc", Currency: "balls", Name: "Бантик", Emoji: "🎀", Price: 40, Desc: "Милый красный бантик"},
	{ID: "glasses", Kind: "acc", Currency: "balls", Name: "Крутые очки", Emoji: "🕶️", Price: 60, Desc: "Стильные тёмные очки"},
	{ID: "scarf", Kind: "acc", Currency: "balls", Name: "Уютный шарф", Emoji: "🧣", Price: 55, Desc: "Тёплый полосатый шарф"},
	{ID: "headphones", Kind: "acc", Currency: "balls", Name: "Наушники", Emoji: "🎧", Price: 80, Desc: "Для любителей музыки"},
	{ID: "hat", Kind: "acc", Currency: "balls", Name: "Цилиндр", Emoji: "🎩", Price: 95, Desc: "Элегантная шляпа"},
	{ID: "crown", Kind: "acc", Currency: "money", Name: "Корона", Emoji: "👑", Price: 35, Desc: "Королевский статус"},
	// Фоны комнат
	{ID: "meadow", Kind: "room", Currency: "balls", Name: "Весенний луг", Emoji: "🌿", Price: 70, Desc: "Солнечная поляна и цветы"},
	{ID: "beach", Kind: "room", Currency: "balls", Name: "Тропический пляж", Emoji: "🏖️", Price: 90, Desc: "Океан, пальмы и песок"},
	{ID: "space", Kind: "room", Currency: "balls", Name: "Космос", Emoji: "🌌", Price: 120, Desc: "Звёзды, планеты и туманность"},
	{ID: "cyber", Kind: "room", Currency: "money", Name: "Неоновый город", Emoji: "🌃", Price: 30, Desc: "Ночной кибер-мегаполис"},
}

var (
	petsT     *store.Table[Pet, *Pet]
	petLogsT  *store.Table[PetLog, *PetLog]
	visitMu   sync.Mutex
	visitCool = map[string]int64{} // "visitor:owner" -> unix
)

func i64(n int64) string { return store.I(n) }

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func xpForLevel(lvl int64) int64 {
	if lvl < 1 {
		lvl = 1
	}
	return 60 + (lvl-1)*45
}

func stageName(lvl int64) (string, string) {
	switch {
	case lvl >= 10:
		return "legend", "Легендарный"
	case lvl >= 6:
		return "adult", "Взрослый"
	case lvl >= 3:
		return "teen", "Подросток"
	default:
		return "baby", "Малыш"
	}
}

func decodeInv(s string) map[string]int {
	m := map[string]int{}
	if s != "" {
		_ = json.Unmarshal([]byte(s), &m)
	}
	return m
}

func encodeInv(m map[string]int) string {
	b, _ := json.Marshal(m)
	return string(b)
}

func decodeOwned(s string) []string {
	var arr []string
	if s != "" {
		_ = json.Unmarshal([]byte(s), &arr)
	}
	return arr
}

func hasOwned(arr []string, id string) bool {
	if id == "" || id == "cozy" {
		return true
	}
	for _, x := range arr {
		if x == id {
			return true
		}
	}
	return false
}

func findSpecies(id string) (speciesDef, bool) {
	for _, sp := range speciesList {
		if sp.ID == id {
			return sp, true
		}
	}
	return speciesDef{}, false
}

func findShopItem(id string) (shopItem, bool) {
	for _, it := range shopCatalog {
		if it.ID == id {
			return it, true
		}
	}
	return shopItem{}, false
}

func addLog(petID int64, icon, text string) {
	petLogsT.Insert(&PetLog{IDPet: petID, Icon: icon, Text: text, Time: core.Now()})
	// Держим не более 25 последних записей на питомца
	all := petLogsT.By("pet", i64(petID))
	if len(all) > 25 {
		sort.Slice(all, func(a, b int) bool { return all[a].Time > all[b].Time })
		for _, old := range all[25:] {
			petLogsT.Delete(old.ID)
		}
	}
}

func addXP(p *Pet, amount int64) bool {
	if amount <= 0 {
		return false
	}
	if p.Species == "unicorn" {
		amount = amount * 130 / 100
	}
	p.XP += amount
	leveled := false
	for p.XP >= xpForLevel(p.Level) {
		p.XP -= xpForLevel(p.Level)
		p.Level++
		leveled = true
	}
	return leveled
}

// syncPetDecay пересчитывает состояние питомца по прошедшему времени (макс. 48ч за раз, чтобы питомец не «умирал» навсегда).
func syncPetDecay(p *Pet) bool {
	now := core.Now()
	if p.UpdatedAt <= 0 {
		p.UpdatedAt = now
		return true
	}
	dt := now - p.UpdatedAt
	if dt < 60 {
		return false
	}
	hours := float64(dt) / 3600.0
	if hours > 48 {
		hours = 48
	}

	hungerRate := 3.2
	happyRate := 2.6
	hygieneRate := 2.0
	energyRate := 2.4
	if p.Species == "dragon" {
		energyRate *= 0.7
	}
	if p.Species == "bunny" {
		hygieneRate *= 0.7
	}
	if p.Species == "astrocat" {
		hungerRate *= 0.65
		energyRate *= 0.65
	}

	if p.IsSleeping {
		sleepGain := 22.0
		if p.Species == "robot" {
			sleepGain = 32.0
		}
		if p.Species == "phoenix" {
			sleepGain = 44.0
		}
		p.Energy = clamp(p.Energy+hours*sleepGain, 0, 100)
		p.Hunger = clamp(p.Hunger-hours*(hungerRate*0.5), 0, 100)
		p.Happiness = clamp(p.Happiness-hours*(happyRate*0.3), 0, 100)
		p.Hygiene = clamp(p.Hygiene-hours*(hygieneRate*0.4), 0, 100)
		if p.Energy >= 99.5 {
			p.Energy = 100
			p.IsSleeping = false
		}
	} else {
		p.Hunger = clamp(p.Hunger-hours*hungerRate, 0, 100)
		p.Happiness = clamp(p.Happiness-hours*happyRate, 0, 100)
		p.Hygiene = clamp(p.Hygiene-hours*hygieneRate, 0, 100)
		p.Energy = clamp(p.Energy-hours*energyRate, 0, 100)
	}

	// Влияние запущенности на здоровье (у VIP-единорога иммунитет к болезням)
	if p.Hunger < 15 || p.Hygiene < 15 {
		if p.Species != "unicorn" {
			p.Health = clamp(p.Health-hours*3.0, 10, 100)
			if p.Health < 45 {
				p.IsSick = true
			}
		}
	} else if p.Hunger > 60 && p.Hygiene > 60 && !p.IsSick {
		p.Health = clamp(p.Health+hours*2.5, 0, 100)
	}

	p.UpdatedAt = now
	return true
}

func petMood(p *Pet) string {
	switch {
	case p.IsSleeping:
		return "sleeping"
	case p.IsSick || p.Health < 40:
		return "sick"
	case p.Hunger < 25:
		return "hungry"
	case p.Energy < 20:
		return "tired"
	case p.Hygiene < 25:
		return "dirty"
	case p.Happiness >= 75 && p.Hunger >= 60:
		return "ecstatic"
	case p.Happiness < 35:
		return "sad"
	default:
		return "happy"
	}
}

func petView(a *core.App, p *Pet, includePrivate bool) map[string]any {
	sp, _ := findSpecies(p.Species)
	stID, stTitle := stageName(p.Level)
	now := core.Now()
	ageDays := (now - p.BornAt) / 86400
	if ageDays < 0 {
		ageDays = 0
	}
	res := map[string]any{
		"id":          p.ID,
		"user":        a.Ref(p.IDUser),
		"name":        p.Name,
		"species":     p.Species,
		"species_info": sp,
		"level":       p.Level,
		"xp":          p.XP,
		"xp_next":     xpForLevel(p.Level),
		"stage":       stID,
		"stage_title": stTitle,
		"hunger":      math.Round(p.Hunger),
		"happiness":   math.Round(p.Happiness),
		"energy":      math.Round(p.Energy),
		"hygiene":     math.Round(p.Hygiene),
		"health":      math.Round(p.Health),
		"is_sleeping": p.IsSleeping,
		"is_sick":     p.IsSick,
		"mood":        petMood(p),
		"accessory":   p.Accessory,
		"outfit":      p.Outfit,
		"room":        p.Room,
		"born_at":     p.BornAt,
		"age_days":    ageDays,
		"total_pets":  p.TotalPets,
	}
	if includePrivate {
		res["inventory"] = decodeInv(p.InvJSON)
		res["owned"] = decodeOwned(p.OwnedJSON)
		res["walk_cd"] = maxInt64(0, p.LastWalkAt+300-now)
		res["play_cd"] = maxInt64(0, p.LastPlayAt+45-now)
		res["pet_cd"] = maxInt64(0, p.LastPetAt+15-now)
		res["feed_cd"] = maxInt64(0, p.LastFeedAt+20-now)
		res["wash_cd"] = maxInt64(0, p.LastWashAt+25-now)
		logs := petLogsT.By("pet", i64(p.ID))
		sort.Slice(logs, func(x, y int) bool { return logs[x].Time > logs[y].Time })
		if len(logs) > 12 {
			logs = logs[:12]
		}
		res["logs"] = logs
	}
	return res
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

func loadUserPet(uid int64) (*Pet, bool) {
	p, ok := petsT.OneBy("user", i64(uid))
	if !ok {
		return nil, false
	}
	if syncPetDecay(&p) {
		petsT.Update(p.ID, func(x *Pet) {
			x.Hunger, x.Happiness, x.Energy, x.Hygiene, x.Health = p.Hunger, p.Happiness, p.Energy, p.Hygiene, p.Health
			x.IsSleeping, x.IsSick, x.UpdatedAt = p.IsSleeping, p.IsSick, p.UpdatedAt
		})
	}
	return &p, true
}

func Register(a *core.App) {
	petsT = store.NewTable[Pet](a.DB, "pets").
		Index("user", func(x *Pet) string { return i64(x.IDUser) })
	petLogsT = store.NewTable[PetLog](a.DB, "pet_logs").
		Index("pet", func(x *PetLog) string { return i64(x.IDPet) })

	a.OnUserDelete(func(uid int64) {
		if p, ok := petsT.OneBy("user", i64(uid)); ok {
			petLogsT.DeleteBy("pet", i64(p.ID))
			petsT.Delete(p.ID)
		}
	})

	// ── Получить моего питомца + каталоги
	a.GET("/api/pet", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := loadUserPet(me.ID)
		var petData any
		if ok {
			petData = petView(a, p, true)
		}
		return c.JSON(map[string]any{
			"pet":     petData,
			"balls":   me.Balls,
			"money":   me.Money,
			"is_vip":  me.VIPUntil > core.Now(),
			"species": speciesList,
			"shop":    shopCatalog,
		})
	}, core.Auth)

	// ── Завести питомца
	a.POST("/api/pet/create", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if _, exists := petsT.OneBy("user", i64(me.ID)); exists {
			return core.ErrBad("У вас уже есть питомец")
		}
		var in struct {
			Species string `json:"species"`
			Name    string `json:"name"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		sp, ok := findSpecies(strings.TrimSpace(in.Species))
		if !ok {
			return core.ErrBad("Выберите одного из доступных персонажей")
		}
		if sp.VIP && me.VIPUntil <= core.Now() {
			return core.ErrForbidden("Этот эксклюзивный персонаж доступен только с VIP-статусом")
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = sp.Name
		}
		if utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 24 {
			return core.ErrBad("Имя питомца должно быть от 2 до 24 символов")
		}
		now := core.Now()
		initInv := encodeInv(map[string]int{"apple": 2, "medkit": 1})
		id := petsT.Insert(&Pet{
			IDUser:    me.ID,
			Name:      name,
			Species:   sp.ID,
			Level:     1,
			XP:        0,
			Hunger:    85,
			Happiness: 85,
			Energy:    90,
			Hygiene:   95,
			Health:    100,
			Room:      "cozy",
			InvJSON:   initInv,
			OwnedJSON: `["cozy"]`,
			BornAt:    now,
			UpdatedAt: now,
		})
		addLog(id, sp.Emoji, fmt.Sprintf("%s появился на свет! Позаботьтесь о нём.", name))
		p, _ := petsT.Get(id)
		return c.JSON(map[string]any{"pet": petView(a, &p, true), "balls": me.Balls})
	}, core.Auth)

	// ── Переименовать питомца
	a.POST("/api/pet/rename", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := loadUserPet(me.ID)
		if !ok {
			return core.ErrNotFound("Сначала заведите питомца")
		}
		var in struct {
			Name string `json:"name"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 24 {
			return core.ErrBad("Имя должно быть от 2 до 24 символов")
		}
		upd, _ := petsT.Update(p.ID, func(x *Pet) { x.Name = name })
		return c.JSON(map[string]any{"pet": petView(a, &upd, true)})
	}, core.Auth)

	// ── Действия ухода, прогулка и награда за мини-игру
	a.POST("/api/pet/action", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := loadUserPet(me.ID)
		if !ok {
			return core.ErrNotFound("Сначала заведите питомца")
		}
		var in struct {
			Action string `json:"action"` // pet | feed | wash | sleep | wake | heal | walk | play_reward
			Item   string `json:"item"`
			Score  int64  `json:"score"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		now := core.Now()
		msg := ""
		rewardBalls := int64(0)
		leveled := false

		switch in.Action {
		case "pet":
			if p.IsSleeping {
				return core.ErrBad("Питомец спит — сначала разбудите его")
			}
			if now-p.LastPetAt < 15 {
				return core.ErrBad("Питомец только что получил ласку, подождите немного")
			}
			gain := 9.0
			if p.Species == "cat" {
				gain = 12.0
			}
			p.Happiness = clamp(p.Happiness+gain, 0, 100)
			p.LastPetAt = now
			p.TotalPets++
			leveled = addXP(p, 4)
			msg = fmt.Sprintf("%s радостно мурлычет от поглаживания! ❤️", p.Name)

		case "feed":
			if p.IsSleeping {
				return core.ErrBad("Питомец спит — сначала разбудите его")
			}
			if in.Item == "" || in.Item == "porridge" {
				if now-p.LastFeedAt < 20 {
					return core.ErrBad("Питомец ещё жуёт, подождите немного")
				}
				p.Hunger = clamp(p.Hunger+18, 0, 100)
				p.Happiness = clamp(p.Happiness+4, 0, 100)
				p.LastFeedAt = now
				leveled = addXP(p, 5)
				msg = fmt.Sprintf("%s с аппетитом поел кашу! 🥣", p.Name)
			} else {
				it, ok := findShopItem(in.Item)
				if !ok || it.Kind != "food" {
					return core.ErrBad("Неизвестное угощение")
				}
				inv := decodeInv(p.InvJSON)
				if inv[it.ID] <= 0 {
					return core.ErrBad("Это угощение закончилось — купите в магазине")
				}
				inv[it.ID]--
				if inv[it.ID] <= 0 {
					delete(inv, it.ID)
				}
				p.InvJSON = encodeInv(inv)
				p.Hunger = clamp(p.Hunger+float64(it.Hunger), 0, 100)
				p.Happiness = clamp(p.Happiness+float64(it.Happy), 0, 100)
				p.Energy = clamp(p.Energy+float64(it.Energy), 0, 100)
				p.Health = clamp(p.Health+float64(it.Health), 0, 100)
				if it.ID == "medkit" {
					p.IsSick = false
				}
				leveled = addXP(p, it.XP)
				msg = fmt.Sprintf("%s съел %s %s!", p.Name, it.Emoji, it.Name)
				addLog(p.ID, it.Emoji, msg)
			}

		case "wash":
			if p.IsSleeping {
				return core.ErrBad("Питомец спит — сначала разбудите его")
			}
			if now-p.LastWashAt < 25 {
				return core.ErrBad("Питомец уже чистенький!")
			}
			p.Hygiene = clamp(p.Hygiene+38, 0, 100)
			p.Happiness = clamp(p.Happiness+5, 0, 100)
			p.LastWashAt = now
			leveled = addXP(p, 6)
			msg = fmt.Sprintf("%s принял тёплый душ с пузырями! 🫧", p.Name)
			addLog(p.ID, "🫧", msg)

		case "sleep":
			if p.IsSleeping {
				return core.ErrBad("Питомец уже спит")
			}
			p.IsSleeping = true
			msg = fmt.Sprintf("%s свернулся калачиком и уснул… 💤", p.Name)
			addLog(p.ID, "💤", msg)

		case "wake":
			if !p.IsSleeping {
				return core.ErrBad("Питомец не спит")
			}
			p.IsSleeping = false
			msg = fmt.Sprintf("%s сладко потянулся и проснулся! ☀️", p.Name)

		case "heal":
			if !p.IsSick && p.Health >= 95 {
				return core.ErrBad("Питомец полностью здоров!")
			}
			inv := decodeInv(p.InvJSON)
			if inv["medkit"] > 0 {
				inv["medkit"]--
				if inv["medkit"] <= 0 {
					delete(inv, "medkit")
				}
				p.InvJSON = encodeInv(inv)
			} else {
				if me.Balls < 10 {
					return core.ErrBad("Нужно 10 баллов (или витаминки в инвентаре)")
				}
				a.T.Users.Update(me.ID, func(u *model.User) { u.Balls -= 10 })
				me.Balls -= 10
			}
			p.Health = clamp(p.Health+50, 0, 100)
			p.IsSick = false
			leveled = addXP(p, 8)
			msg = fmt.Sprintf("%s принял витаминки и чувствует себя отлично! 💊", p.Name)
			addLog(p.ID, "💊", msg)

		case "walk":
			if p.IsSleeping {
				return core.ErrBad("Питомец спит — сначала разбудите его")
			}
			if p.IsSick {
				return core.ErrBad("Питомец приболел — сначала полечите его")
			}
			if p.Energy < 15 {
				return core.ErrBad("Питомец устал — уложите его поспать")
			}
			if now-p.LastWalkAt < 300 {
				return core.ErrBad(fmt.Sprintf("Следующая прогулка через %d сек.", p.LastWalkAt+300-now))
			}
			p.Energy = clamp(p.Energy-16, 0, 100)
			p.Hunger = clamp(p.Hunger-10, 0, 100)
			p.Hygiene = clamp(p.Hygiene-12, 0, 100)
			p.LastWalkAt = now

			roll := rand.Intn(5)
			bonus := int64(0)
			if p.Species == "fox" || p.Species == "phoenix" {
				bonus = 8
			}
			switch roll {
			case 0:
				rewardBalls = 15 + bonus
				p.Happiness = clamp(p.Happiness+16, 0, 100)
				leveled = addXP(p, 18)
				msg = fmt.Sprintf("На прогулке %s нашёл блестящий клад: +%d баллов! 🪙", p.Name, rewardBalls)
			case 1:
				p.Happiness = clamp(p.Happiness+24, 0, 100)
				leveled = addXP(p, 22)
				msg = fmt.Sprintf("%s подружился с бабочками на поляне! (+22 XP) 🦋", p.Name)
			case 2:
				inv := decodeInv(p.InvJSON)
				inv["apple"]++
				p.InvJSON = encodeInv(inv)
				p.Happiness = clamp(p.Happiness+14, 0, 100)
				leveled = addXP(p, 16)
				msg = fmt.Sprintf("%s нашёл спелое яблоко в саду и положил в рюкзак! 🍎", p.Name)
			case 3:
				rewardBalls = 10 + bonus
				p.Hygiene = clamp(p.Hygiene-8, 0, 100)
				p.Happiness = clamp(p.Happiness+20, 0, 100)
				leveled = addXP(p, 25)
				msg = fmt.Sprintf("%s весело попрыгал по лужам! Испачкался, зато +%d баллов и +25 XP 💦", p.Name, rewardBalls)
			default:
				rewardBalls = 20 + bonus
				p.Happiness = clamp(p.Happiness+18, 0, 100)
				leveled = addXP(p, 20)
				msg = fmt.Sprintf("%s поучаствовал в уличном конкурсе талантов и выиграл +%d баллов! 🏆", p.Name, rewardBalls)
			}
			if rewardBalls > 0 {
				a.T.Users.Update(me.ID, func(u *model.User) { u.Balls += rewardBalls })
				me.Balls += rewardBalls
			}
			addLog(p.ID, "🌳", msg)

		case "play_reward":
			if p.IsSleeping {
				return core.ErrBad("Питомец спит")
			}
			if now-p.LastPlayAt < 45 {
				return core.ErrBad(fmt.Sprintf("Подождите %d сек. перед следующей игрой", p.LastPlayAt+45-now))
			}
			if p.Energy < 10 {
				return core.ErrBad("Мало энергии для игры — уложите питомца спать")
			}
			sc := in.Score
			if sc < 0 {
				sc = 0
			}
			if sc > 40 {
				sc = 40
			}
			xpGain := 8 + sc
			if p.Species == "dog" {
				xpGain = xpGain * 125 / 100
			}
			rewardBalls = sc / 2
			p.Energy = clamp(p.Energy-12, 0, 100)
			p.Hunger = clamp(p.Hunger-6, 0, 100)
			p.Happiness = clamp(p.Happiness+12+float64(sc)*0.5, 0, 100)
			p.LastPlayAt = now
			leveled = addXP(p, xpGain)
			if rewardBalls > 0 {
				a.T.Users.Update(me.ID, func(u *model.User) { u.Balls += rewardBalls })
				me.Balls += rewardBalls
			}
			msg = fmt.Sprintf("Игра завершена! Очки: %d · +%d XP%s 🎮", sc, xpGain, func() string {
				if rewardBalls > 0 {
					return fmt.Sprintf(" · +%d баллов", rewardBalls)
				}
				return ""
			}())
			addLog(p.ID, "🎮", msg)

		default:
			return core.ErrBad("Неизвестное действие")
		}

		p.UpdatedAt = now
		if leveled {
			_, stTitle := stageName(p.Level)
			addLog(p.ID, "⭐", fmt.Sprintf("Уровень %d! %s теперь «%s»!", p.Level, p.Name, stTitle))
		}
		petsT.Update(p.ID, func(x *Pet) { *x = *p })
		return c.JSON(map[string]any{
			"pet":          petView(a, p, true),
			"balls":        me.Balls,
			"message":      msg,
			"leveled_up":   leveled,
			"reward_balls": rewardBalls,
		})
	}, core.Auth)

	// ── Покупка в магазине питомца за баллы или монеты
	a.POST("/api/pet/shop/buy", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := loadUserPet(me.ID)
		if !ok {
			return core.ErrNotFound("Сначала заведите питомца")
		}
		var in struct {
			ItemID string `json:"item_id"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		it, ok := findShopItem(in.ItemID)
		if !ok {
			return core.ErrNotFound("Товар не найден")
		}
		isMoney := it.Currency == "money"
		if isMoney {
			if me.Money < it.Price {
				return core.ErrBad(fmt.Sprintf("Недостаточно монет (нужно %d, у вас %d)", it.Price, me.Money))
			}
		} else if me.Balls < it.Price {
			return core.ErrBad(fmt.Sprintf("Недостаточно баллов (нужно %d, у вас %d)", it.Price, me.Balls))
		}

		owned := decodeOwned(p.OwnedJSON)
		if it.Kind == "acc" || it.Kind == "outfit" || it.Kind == "room" {
			if hasOwned(owned, it.ID) {
				return core.ErrBad("Этот предмет уже куплен")
			}
			owned = append(owned, it.ID)
			b, _ := json.Marshal(owned)
			p.OwnedJSON = string(b)
			if it.Kind == "acc" {
				p.Accessory = it.ID
			} else if it.Kind == "outfit" {
				p.Outfit = it.ID
			} else {
				p.Room = it.ID
			}
		} else {
			inv := decodeInv(p.InvJSON)
			inv[it.ID]++
			p.InvJSON = encodeInv(inv)
		}

		curLabel := "б."
		if isMoney {
			curLabel = "монет"
			a.T.Users.Update(me.ID, func(u *model.User) { u.Money -= it.Price })
			me.Money -= it.Price
		} else {
			a.T.Users.Update(me.ID, func(u *model.User) { u.Balls -= it.Price })
			me.Balls -= it.Price
		}
		petsT.Update(p.ID, func(x *Pet) {
			x.InvJSON, x.OwnedJSON, x.Accessory, x.Outfit, x.Room = p.InvJSON, p.OwnedJSON, p.Accessory, p.Outfit, p.Room
		})
		addLog(p.ID, it.Emoji, fmt.Sprintf("Куплено в магазине: %s (%d %s)", it.Name, it.Price, curLabel))
		return c.JSON(map[string]any{"pet": petView(a, p, true), "balls": me.Balls, "money": me.Money, "message": "Куплено: " + it.Name})
	}, core.Auth)

	// ── Надеть аксессуар, одежду или сменить комнату
	a.POST("/api/pet/equip", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := loadUserPet(me.ID)
		if !ok {
			return core.ErrNotFound("Сначала заведите питомца")
		}
		var in struct {
			Acc    *string `json:"acc"`
			Outfit *string `json:"outfit"`
			Room   *string `json:"room"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		owned := decodeOwned(p.OwnedJSON)
		if in.Acc != nil {
			v := strings.TrimSpace(*in.Acc)
			if v != "" && !hasOwned(owned, v) {
				return core.ErrBad("Сначала купите этот аксессуар в магазине")
			}
			p.Accessory = v
		}
		if in.Outfit != nil {
			v := strings.TrimSpace(*in.Outfit)
			if v != "" && !hasOwned(owned, v) {
				return core.ErrBad("Сначала купите эту одежду в магазине")
			}
			p.Outfit = v
		}
		if in.Room != nil {
			v := strings.TrimSpace(*in.Room)
			if v == "" {
				v = "cozy"
			}
			if !hasOwned(owned, v) {
				return core.ErrBad("Сначала купите этот фон в магазине")
			}
			p.Room = v
		}
		petsT.Update(p.ID, func(x *Pet) { x.Accessory, x.Outfit, x.Room = p.Accessory, p.Outfit, p.Room })
		return c.JSON(map[string]any{"pet": petView(a, p, true)})
	}, core.Auth)

	// ── Отпустить питомца (чтобы завести нового)
	a.POST("/api/pet/release", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		p, ok := petsT.OneBy("user", i64(me.ID))
		if !ok {
			return core.ErrNotFound("У вас нет питомца")
		}
		petLogsT.DeleteBy("pet", i64(p.ID))
		petsT.Delete(p.ID)
		return c.OK()
	}, core.Auth)

	// ── Топ питомцев соцсети
	a.GET("/api/pet/top", func(c *core.Ctx) error {
		all := petsT.All()
		sort.Slice(all, func(x, y int) bool {
			if all[x].Level != all[y].Level {
				return all[x].Level > all[y].Level
			}
			return all[x].XP > all[y].XP
		})
		if len(all) > 30 {
			all = all[:30]
		}
		items := make([]map[string]any, 0, len(all))
		for i := range all {
			p := all[i]
			syncPetDecay(&p)
			items = append(items, petView(a, &p, false))
		}
		return c.JSON(map[string]any{"items": items})
	})

	// ── Зайти в гости к питомцу другого пользователя
	a.GET("/api/pet/user/{uid}", func(c *core.Ctx) error {
		uid := c.PathInt("uid")
		p, ok := loadUserPet(uid)
		if !ok {
			return core.ErrNotFound("У этого пользователя пока нет питомца")
		}
		me := c.User()
		canVisit := me != nil && me.ID != uid
		var visitCD int64
		if canVisit {
			key := fmt.Sprintf("%d:%d", me.ID, uid)
			visitMu.Lock()
			if last, ok := visitCool[key]; ok {
				visitCD = maxInt64(0, last+3600-core.Now())
			}
			visitMu.Unlock()
		}
		return c.JSON(map[string]any{
			"pet":       petView(a, p, me != nil && me.ID == uid),
			"can_visit": canVisit,
			"visit_cd":  visitCD,
		})
	})

	// ── Погладить / угостить питомца друга
	a.POST("/api/pet/user/{uid}/visit", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		uid := c.PathInt("uid")
		if uid == me.ID {
			return core.ErrBad("Это ваш собственный питомец")
		}
		p, ok := loadUserPet(uid)
		if !ok {
			return core.ErrNotFound("Питомец не найден")
		}
		key := fmt.Sprintf("%d:%d", me.ID, uid)
		now := core.Now()
		visitMu.Lock()
		if last, ok := visitCool[key]; ok && now-last < 3600 {
			rem := last + 3600 - now
			visitMu.Unlock()
			return core.ErrBad(fmt.Sprintf("Вы уже навещали этого питомца. Повторно через %d мин.", (rem+59)/60))
		}
		visitCool[key] = now
		visitMu.Unlock()

		p.Happiness = clamp(p.Happiness+12, 0, 100)
		p.Hunger = clamp(p.Hunger+8, 0, 100)
		p.TotalPets++
		addXP(p, 6)
		petsT.Update(p.ID, func(x *Pet) { *x = *p })
		a.T.Users.Update(me.ID, func(u *model.User) { u.Balls += 5 })

		addLog(p.ID, "🤝", fmt.Sprintf("%s зашёл в гости, погладил и угостил %s!", me.Nick, p.Name))
		return c.JSON(map[string]any{
			"pet":     petView(a, p, false),
			"message": fmt.Sprintf("Вы погладили %s! Начислено +5 баллов за доброту ❤️", p.Name),
		})
	}, core.Auth)
}
