// Package arena — многопользовательские реалтайм-игры поверх Go + SSE:
// 1) «Арена Захвата» (territory, 2–6 игроков, 60 сек)
// 2) «Бомбер-Арена» (bomber, 2–4 игрока, выживание)
package arena

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"math"
	mrand "math/rand"
	"sort"
	"sync"
	"time"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// ArenaStat — статистика игрока в многопользовательской арене.
type ArenaStat struct {
	store.Base
	IDUser        int64 `json:"id_user"`
	Games         int64 `json:"games"`
	Wins          int64 `json:"wins"`
	Kills         int64 `json:"kills"`
	BestTerritory int64 `json:"best_territory"`
	Points        int64 `json:"points"`
}

type Player struct {
	Slot        int    `json:"slot"` // 1..6
	UserID      int64  `json:"user_id"`
	Nick        string `json:"nick"`
	Avatar      string `json:"avatar"`
	IsBot       bool   `json:"is_bot"`
	Color       string `json:"color"`
	X           int    `json:"x"`
	Y           int    `json:"y"`
	Dir         string `json:"dir"`
	Alive       bool   `json:"alive"`
	Score       int    `json:"score"`
	BonusPts    int    `json:"bonus_pts"`
	Kills       int    `json:"kills"`
	MaxBombs    int    `json:"max_bombs"`
	BombRange   int    `json:"bomb_range"`
	TurboUntil  int    `json:"turbo_until"`
	FreezeUntil int    `json:"freeze_until"`
	MoveTick    int    `json:"-"`
	WantBomb    bool   `json:"-"`
}

type Powerup struct {
	X    int    `json:"x"`
	Y    int    `json:"y"`
	Kind string `json:"kind"` // territory: bomb|turbo|freeze|star; bomber: range|extra_bomb|turbo
}

type Bomb struct {
	X     int `json:"x"`
	Y     int `json:"y"`
	Owner int `json:"owner"` // slot
	Range int `json:"range"`
	Timer int `json:"timer"` // тики до взрыва
}

type Flame struct {
	X     int `json:"x"`
	Y     int `json:"y"`
	Timer int `json:"timer"`
}

type Burst struct {
	X     int    `json:"x"`
	Y     int    `json:"y"`
	Color string `json:"color"`
	Kind  string `json:"kind"`
}

type Room struct {
	mu          sync.Mutex
	ID          string
	Mode        string // territory | bomber
	HostID      int64
	MaxPlayers  int
	Bet         int64
	Status      string // lobby | playing | finished
	W           int
	H           int
	Grid        []int
	Players     []*Player
	Powerups    []Powerup
	Bombs       []Bomb
	Flames      []Flame
	Bursts      []Burst
	Tick        int
	MaxTicks    int
	WinnerSlot  int
	WinnerText  string
	CreatedAt   time.Time
	UpdatedAt   time.Time
	stopCh      chan struct{}
	app         *core.App
}

var (
	statsT  *store.Table[ArenaStat, *ArenaStat]
	roomsMu sync.Mutex
	rooms   = map[string]*Room{}
)

var playerColors = []string{"#6366f1", "#ec4899", "#10b981", "#f59e0b", "#06b6d4", "#ef4444"}
var botNames = []string{"Неон-Бот", "Пиксель", "Турбо-ИИ", "Вектор", "Спарк", "Омега"}

func i64(n int64) string { return store.I(n) }

func newRoomID() string {
	b := make([]byte, 5)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func cleanupRoomsLocked() {
	now := time.Now()
	for id, r := range rooms {
		r.mu.Lock()
		stale := (r.Status != "playing" && now.Sub(r.UpdatedAt) > 15*time.Minute) || (len(r.Players) == 0)
		r.mu.Unlock()
		if stale {
			r.stopLoop()
			delete(rooms, id)
		}
	}
}

func (r *Room) stopLoop() {
	r.mu.Lock()
	ch := r.stopCh
	r.stopCh = nil
	r.mu.Unlock()
	if ch != nil {
		close(ch)
	}
}

func (r *Room) snapshotLocked() map[string]any {
	remSec := 0
	if r.Status == "playing" {
		remSec = int(math.Ceil(float64(r.MaxTicks-r.Tick) / 20.0))
		if remSec < 0 {
			remSec = 0
		}
	}
	gridCopy := make([]int, len(r.Grid))
	copy(gridCopy, r.Grid)
	return map[string]any{
		"id":           r.ID,
		"mode":         r.Mode,
		"host_id":      r.HostID,
		"max_players":  r.MaxPlayers,
		"bet":          r.Bet,
		"status":       r.Status,
		"w":            r.W,
		"h":            r.H,
		"grid":         gridCopy,
		"players":      r.Players,
		"powerups":     r.Powerups,
		"bombs":        r.Bombs,
		"flames":       r.Flames,
		"bursts":       r.Bursts,
		"tick":         r.Tick,
		"time_left":    remSec,
		"winner_slot":  r.WinnerSlot,
		"winner_text":  r.WinnerText,
	}
}

func (r *Room) broadcastLocked() {
	snap := r.snapshotLocked()
	r.Bursts = nil
	if r.app != nil && r.app.Hub != nil {
		r.app.Hub.Publish("arena:"+r.ID, "arena_state", snap)
		// При смене статуса на finished дублируем напрямую каждому игроку, чтобы экран финиша гарантированно обновился
		if r.Status == "finished" {
			for _, p := range r.Players {
				if !p.IsBot && p.UserID > 0 {
					r.app.Hub.ToUser(p.UserID, "arena_state", snap)
				}
			}
		}
	}
}

func (r *Room) initGameLocked() {
	r.Tick = 0
	r.Powerups = nil
	r.Bombs = nil
	r.Flames = nil
	r.Bursts = nil
	r.WinnerSlot = 0
	r.WinnerText = ""

	if r.Mode == "bomber" {
		r.W, r.H = 13, 11
		r.MaxTicks = 2400 // 120 сек при 20 тиках/сек
		r.Grid = make([]int, r.W*r.H)
		// Колонны на нечётных (x, y)
		for y := 0; y < r.H; y++ {
			for x := 0; x < r.W; x++ {
				if x%2 == 1 && y%2 == 1 {
					r.Grid[y*r.W+x] = 1
				}
			}
		}
		// 4 безопасных угла для старта
		spawns := [][2]int{{0, 0}, {r.W - 1, r.H - 1}, {r.W - 1, 0}, {0, r.H - 1}}
		safe := func(x, y int) bool {
			for _, sp := range spawns {
				if absInt(x-sp[0])+absInt(y-sp[1]) <= 2 {
					return true
				}
			}
			return false
		}
		for y := 0; y < r.H; y++ {
			for x := 0; x < r.W; x++ {
				if r.Grid[y*r.W+x] == 0 && !safe(x, y) && mrand.Intn(100) < 58 {
					r.Grid[y*r.W+x] = 2
				}
			}
		}
		for i, p := range r.Players {
			sp := spawns[i%len(spawns)]
			p.X, p.Y = sp[0], sp[1]
			p.Dir = "stop"
			p.Alive = true
			p.Score = 0
			p.BonusPts = 0
			p.Kills = 0
			p.MaxBombs = 1
			p.BombRange = 2
			p.TurboUntil = 0
			p.FreezeUntil = 0
			p.MoveTick = 0
			p.WantBomb = false
		}
	} else {
		// territory
		r.W, r.H = 15, 15
		r.MaxTicks = 1200 // 60 сек при 20 тиках/сек
		r.Grid = make([]int, r.W*r.H)
		spawns := [][2]int{
			{1, 1}, {r.W - 2, r.H - 2}, {r.W - 2, 1}, {1, r.H - 2},
			{r.W / 2, 1}, {r.W / 2, r.H - 2},
		}
		dirs := []string{"right", "left", "down", "up", "down", "up"}
		for i, p := range r.Players {
			sp := spawns[i%len(spawns)]
			p.X, p.Y = sp[0], sp[1]
			p.Dir = dirs[i%len(dirs)]
			p.Alive = true
			p.Score = 1
			p.BonusPts = 0
			p.Kills = 0
			p.TurboUntil = 0
			p.FreezeUntil = 0
			p.MoveTick = 0
			r.Grid[p.Y*r.W+p.X] = p.Slot
		}
	}
	r.Status = "playing"
	r.UpdatedAt = time.Now()
}

func (r *Room) startLoop() {
	r.stopLoop()
	ch := make(chan struct{})
	r.mu.Lock()
	r.stopCh = ch
	r.mu.Unlock()

	go func() {
		ticker := time.NewTicker(50 * time.Millisecond) // 20 тиков/сек для низкой задержки
		defer ticker.Stop()
		for {
			select {
			case <-ch:
				return
			case <-ticker.C:
				r.mu.Lock()
				if r.Status != "playing" {
					r.mu.Unlock()
					return
				}
				r.Tick++
				if r.Mode == "bomber" {
					r.stepBomberLocked()
				} else {
					r.stepTerritoryLocked()
				}
				r.broadcastLocked()
				done := r.Status != "playing"
				r.mu.Unlock()
				if done {
					return
				}
			}
		}
	}()
}

// ─────────────────────────────── ЛОГИКА 1: АРЕНА ЗАХВАТА (TERRITORY)
func (r *Room) stepTerritoryLocked() {
	// Спавн бонусов каждые 3.5 сек (70 тиков)
	if r.Tick%70 == 20 && len(r.Powerups) < 5 {
		kinds := []string{"bomb", "turbo", "freeze", "star"}
		for tries := 0; tries < 15; tries++ {
			x, y := mrand.Intn(r.W), mrand.Intn(r.H)
			if r.powerupAt(x, y) < 0 {
				r.Powerups = append(r.Powerups, Powerup{X: x, Y: y, Kind: kinds[mrand.Intn(len(kinds))]})
				break
			}
		}
	}

	// Движение игроков и ИИ ботов
	for _, p := range r.Players {
		if !p.Alive {
			continue
		}
		stepInterval := 3 // ~6.6 кл/сек
		if r.Tick < p.TurboUntil {
			stepInterval = 2 // 10 кл/сек
		} else if r.Tick < p.FreezeUntil {
			stepInterval = 6
		}
		if r.Tick-p.MoveTick < stepInterval {
			continue
		}
		if p.IsBot {
			r.thinkTerritoryBotLocked(p)
		}
		p.MoveTick = r.Tick
		nx, ny := moveXY(p.X, p.Y, p.Dir)
		if nx >= 0 && nx < r.W && ny >= 0 && ny < r.H {
			p.X, p.Y = nx, ny
		}
		r.Grid[p.Y*r.W+p.X] = p.Slot

		// Проверка бонуса
		if idx := r.powerupAt(p.X, p.Y); idx >= 0 {
			pw := r.Powerups[idx]
			r.Powerups = append(r.Powerups[:idx], r.Powerups[idx+1:]...)
			switch pw.Kind {
			case "bomb":
				for dy := -1; dy <= 1; dy++ {
					for dx := -1; dx <= 1; dx++ {
						bx, by := p.X+dx, p.Y+dy
						if bx >= 0 && bx < r.W && by >= 0 && by < r.H {
							r.Grid[by*r.W+bx] = p.Slot
						}
					}
				}
				r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: p.Color, Kind: "bomb"})
			case "turbo":
				p.TurboUntil = r.Tick + 100
				r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: "#facc15", Kind: "turbo"})
			case "freeze":
				for _, other := range r.Players {
					if other.Slot != p.Slot {
						other.FreezeUntil = r.Tick + 70
					}
				}
				r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: "#38bdf8", Kind: "freeze"})
			case "star":
				p.BonusPts += 12
				if !p.IsBot && p.UserID > 0 {
					r.app.T.Users.Update(p.UserID, func(u *model.User) { u.Balls += 5 })
				}
				r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: "#fde047", Kind: "star"})
			}
		}
	}

	// Пересчёт очков (клетки + бонусы)
	counts := map[int]int{}
	for _, cell := range r.Grid {
		if cell > 0 {
			counts[cell]++
		}
	}
	for _, p := range r.Players {
		p.Score = counts[p.Slot] + p.BonusPts
	}

	if r.Tick >= r.MaxTicks {
		r.finishMatchLocked()
	}
}

func (r *Room) thinkTerritoryBotLocked(p *Player) {
	// Выбираем лучшее направление: к ближайшему бонусу или к чужой/пустой клетке
	bestDir := p.Dir
	bestVal := -999.0
	for _, d := range []string{"up", "down", "left", "right"} {
		nx, ny := moveXY(p.X, p.Y, d)
		if nx < 0 || nx >= r.W || ny < 0 || ny >= r.H {
			continue
		}
		val := mrand.Float64() * 2.0
		cell := r.Grid[ny*r.W+nx]
		if cell == 0 {
			val += 6
		} else if cell != p.Slot {
			val += 9
		}
		if d == p.Dir {
			val += 1.5
		}
		for _, pw := range r.Powerups {
			dist := float64(absInt(pw.X-nx) + absInt(pw.Y-ny))
			if dist == 0 {
				val += 30
			} else if dist < 6 {
				val += 14.0 / dist
			}
		}
		if val > bestVal {
			bestVal = val
			bestDir = d
		}
	}
	p.Dir = bestDir
}

// ─────────────────────────────── ЛОГИКА 2: БОМБЕР-АРЕНА (BOMBER)
func (r *Room) stepBomberLocked() {
	// 1. Угасание огня
	var nextFlames []Flame
	for _, f := range r.Flames {
		f.Timer--
		if f.Timer > 0 {
			nextFlames = append(nextFlames, f)
		}
	}
	r.Flames = nextFlames

	// 2. Тик бомб и взрывы
	for i := range r.Bombs {
		r.Bombs[i].Timer--
	}
	exploded := true
	for exploded {
		exploded = false
		for i := 0; i < len(r.Bombs); i++ {
			if r.Bombs[i].Timer <= 0 {
				b := r.Bombs[i]
				r.Bombs = append(r.Bombs[:i], r.Bombs[i+1:]...)
				r.detonateBombLocked(b)
				exploded = true
				break
			}
		}
	}

	// 3. Проверка попадания игроков в огонь
	for _, p := range r.Players {
		if !p.Alive {
			continue
		}
		if r.flameAt(p.X, p.Y) {
			p.Alive = false
			r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: "#ef4444", Kind: "kill"})
		}
	}

	// 4. Движение игроков и установка бомб
	for _, p := range r.Players {
		if !p.Alive {
			continue
		}
		if p.IsBot {
			r.thinkBomberBotLocked(p)
		}
		if p.WantBomb {
			p.WantBomb = false
			if r.countBombsBy(p.Slot) < p.MaxBombs && r.bombAt(p.X, p.Y) < 0 {
				r.Bombs = append(r.Bombs, Bomb{X: p.X, Y: p.Y, Owner: p.Slot, Range: p.BombRange, Timer: 44}) // 2.2 сек при 20 тиках/сек
			}
		}
		if p.Dir == "stop" || p.Dir == "" {
			continue
		}
		stepInterval := 3
		if r.Tick < p.TurboUntil {
			stepInterval = 2
		}
		if r.Tick-p.MoveTick < stepInterval {
			continue
		}
		p.MoveTick = r.Tick
		nx, ny := moveXY(p.X, p.Y, p.Dir)
		if r.bomberWalkable(nx, ny) {
			p.X, p.Y = nx, ny
			if idx := r.powerupAt(p.X, p.Y); idx >= 0 {
				pw := r.Powerups[idx]
				r.Powerups = append(r.Powerups[:idx], r.Powerups[idx+1:]...)
				switch pw.Kind {
				case "range":
					if p.BombRange < 6 {
						p.BombRange++
					}
				case "extra_bomb":
					if p.MaxBombs < 5 {
						p.MaxBombs++
					}
				case "turbo":
					p.TurboUntil = r.Tick + 160
				}
				r.Bursts = append(r.Bursts, Burst{X: p.X, Y: p.Y, Color: "#facc15", Kind: pw.Kind})
			}
			if r.flameAt(p.X, p.Y) {
				p.Alive = false
			}
		}
	}

	// 5. Проверка завершения раунда
	aliveCount := 0
	for _, p := range r.Players {
		if p.Alive {
			aliveCount++
		}
	}
	if aliveCount <= 1 || r.Tick >= r.MaxTicks {
		r.finishMatchLocked()
	}
}

func (r *Room) detonateBombLocked(b Bomb) {
	addFlame := func(x, y int) {
		r.Flames = append(r.Flames, Flame{X: x, Y: y, Timer: 10}) // 0.5 сек при 20 тиках/сек
		// Цепная реакция
		if bi := r.bombAt(x, y); bi >= 0 {
			r.Bombs[bi].Timer = 0
		}
		// Урон игрокам
		for _, p := range r.Players {
			if p.Alive && p.X == x && p.Y == y {
				p.Alive = false
				if p.Slot != b.Owner {
					for _, ow := range r.Players {
						if ow.Slot == b.Owner {
							ow.Kills++
							ow.Score += 10
						}
					}
				}
				r.Bursts = append(r.Bursts, Burst{X: x, Y: y, Color: "#ef4444", Kind: "kill"})
			}
		}
	}

	addFlame(b.X, b.Y)
	dirs := [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}
	for _, d := range dirs {
		for step := 1; step <= b.Range; step++ {
			nx, ny := b.X+d[0]*step, b.Y+d[1]*step
			if nx < 0 || nx >= r.W || ny < 0 || ny >= r.H {
				break
			}
			cell := r.Grid[ny*r.W+nx]
			if cell == 1 { // неразрушаемая стена
				break
			}
			addFlame(nx, ny)
			if cell == 2 { // ящик
				r.Grid[ny*r.W+nx] = 0
				for _, ow := range r.Players {
					if ow.Slot == b.Owner {
						ow.Score += 2
					}
				}
				if mrand.Intn(100) < 38 && r.powerupAt(nx, ny) < 0 {
					kinds := []string{"range", "extra_bomb", "turbo"}
					r.Powerups = append(r.Powerups, Powerup{X: nx, Y: ny, Kind: kinds[mrand.Intn(len(kinds))]})
				}
				break
			}
		}
	}
	r.Bursts = append(r.Bursts, Burst{X: b.X, Y: b.Y, Color: "#f97316", Kind: "explode"})
}

// dangerCellWith проверяет, попадёт ли клетка (x,y) под огонь существующих бомб (и опциональной гипотетической бомбы) с учётом стен.
func (r *Room) dangerCellWith(x, y int, extra *Bomb) bool {
	if r.flameAt(x, y) {
		return true
	}
	checkBomb := func(b Bomb) bool {
		if b.X == x && b.Y == y {
			return true
		}
		if b.X == x && absInt(b.Y-y) <= b.Range {
			step := 1
			if y < b.Y {
				step = -1
			}
			for cy := b.Y + step; cy != y; cy += step {
				if r.Grid[cy*r.W+x] != 0 {
					return false
				}
			}
			return true
		}
		if b.Y == y && absInt(b.X-x) <= b.Range {
			step := 1
			if x < b.X {
				step = -1
			}
			for cx := b.X + step; cx != x; cx += step {
				if r.Grid[y*r.W+cx] != 0 {
					return false
				}
			}
			return true
		}
		return false
	}
	for _, b := range r.Bombs {
		if checkBomb(b) {
			return true
		}
	}
	if extra != nil && checkBomb(*extra) {
		return true
	}
	return false
}

// findSafeStepBFS ищет первый шаг (направление) к ближайшей безопасной клетке с помощью BFS.
func (r *Room) findSafeStepBFS(sx, sy int, extra *Bomb) (string, bool) {
	type node struct {
		x, y     int
		firstDir string
		dist     int
	}
	visited := make([]bool, r.W*r.H)
	visited[sy*r.W+sx] = true
	q := []node{{sx, sy, "", 0}}
	dirs := []string{"up", "down", "left", "right"}
	for len(q) > 0 {
		cur := q[0]
		q = q[1:]
		if cur.dist > 0 && !r.dangerCellWith(cur.x, cur.y, extra) {
			return cur.firstDir, true
		}
		if cur.dist >= 6 {
			continue
		}
		for _, d := range dirs {
			nx, ny := moveXY(cur.x, cur.y, d)
			if !r.bomberWalkable(nx, ny) {
				continue
			}
			if extra != nil && nx == extra.X && ny == extra.Y {
				continue
			}
			if r.flameAt(nx, ny) {
				continue
			}
			idx := ny*r.W + nx
			if visited[idx] {
				continue
			}
			visited[idx] = true
			fd := cur.firstDir
			if fd == "" {
				fd = d
			}
			q = append(q, node{nx, ny, fd, cur.dist + 1})
		}
	}
	return "stop", false
}

func (r *Room) thinkBomberBotLocked(p *Player) {
	// 1. Если бот в зоне взрыва — немедленно бежит по кратчайшему безопасному пути BFS!
	if r.dangerCellWith(p.X, p.Y, nil) {
		if dir, ok := r.findSafeStepBFS(p.X, p.Y, nil); ok {
			p.Dir = dir
		} else {
			p.Dir = "stop"
		}
		return
	}

	// 2. Если рядом есть ящик или соперник — ставит бомбу ТОЛЬКО если гарантированно есть путь отхода!
	if r.countBombsBy(p.Slot) < p.MaxBombs && r.bombAt(p.X, p.Y) < 0 {
		nearTarget := false
		for _, d := range []string{"up", "down", "left", "right"} {
			nx, ny := moveXY(p.X, p.Y, d)
			if nx >= 0 && nx < r.W && ny >= 0 && ny < r.H && r.Grid[ny*r.W+nx] == 2 {
				nearTarget = true
			}
		}
		for _, o := range r.Players {
			if o.Alive && o.Slot != p.Slot && absInt(o.X-p.X)+absInt(o.Y-p.Y) <= p.BombRange {
				nearTarget = true
			}
		}
		if nearTarget && mrand.Intn(100) < 35 {
			hypo := &Bomb{X: p.X, Y: p.Y, Owner: p.Slot, Range: p.BombRange, Timer: 44}
			if escDir, canEscape := r.findSafeStepBFS(p.X, p.Y, hypo); canEscape {
				p.WantBomb = true
				p.Dir = escDir
				return
			}
		}
	}

	// 3. Обычное безопасное движение: никогда не шагает в опасную клетку
	bestDir := "stop"
	bestVal := -1.0
	for _, d := range []string{"up", "down", "left", "right"} {
		nx, ny := moveXY(p.X, p.Y, d)
		if !r.bomberWalkable(nx, ny) || r.dangerCellWith(nx, ny, nil) {
			continue
		}
		val := mrand.Float64() * 3.0
		if r.powerupAt(nx, ny) >= 0 {
			val += 25
		}
		// Тянемся к ящикам и соперникам
		for _, nd := range []string{"up", "down", "left", "right"} {
			tx, ty := moveXY(nx, ny, nd)
			if tx >= 0 && tx < r.W && ty >= 0 && ty < r.H && r.Grid[ty*r.W+tx] == 2 {
				val += 5
			}
		}
		if d == p.Dir {
			val += 2.0
		}
		if val > bestVal {
			bestVal = val
			bestDir = d
		}
	}
	p.Dir = bestDir
}

func (r *Room) finishMatchLocked() {
	r.Status = "finished"
	r.UpdatedAt = time.Now()

	// Определяем победителя
	var winner *Player
	if r.Mode == "bomber" {
		for _, p := range r.Players {
			if winner == nil {
				winner = p
				continue
			}
			if p.Alive != winner.Alive {
				if p.Alive {
					winner = p
				}
			} else if p.Kills != winner.Kills {
				if p.Kills > winner.Kills {
					winner = p
				}
			} else if p.Score > winner.Score {
				winner = p
			}
		}
	} else {
		for _, p := range r.Players {
			if winner == nil || p.Score > winner.Score {
				winner = p
			}
		}
	}

	realCount := int64(0)
	for _, p := range r.Players {
		if !p.IsBot {
			realCount++
		}
	}
	prize := r.Bet*realCount + 15
	if winner != nil {
		r.WinnerSlot = winner.Slot
		if r.Mode == "bomber" {
			r.WinnerText = fmt.Sprintf("Победил %s! (Фрагов: %d · Награда: +%d б.)", winner.Nick, winner.Kills, prize)
		} else {
			r.WinnerText = fmt.Sprintf("Победил %s! (Очков: %d · Награда: +%d б.)", winner.Nick, winner.Score, prize)
		}
		if !winner.IsBot && winner.UserID > 0 {
			r.app.T.Users.Update(winner.UserID, func(u *model.User) { u.Balls += prize })
		}
	}

	// Сохраняем статистику реальных игроков
	for _, p := range r.Players {
		if p.IsBot || p.UserID <= 0 {
			continue
		}
		isWin := winner != nil && p.Slot == winner.Slot
		st, ok := statsT.OneBy("user", i64(p.UserID))
		if !ok {
			st = ArenaStat{IDUser: p.UserID}
			st.ID = statsT.Insert(&st)
		}
		statsT.Update(st.ID, func(x *ArenaStat) {
			x.Games++
			if isWin {
				x.Wins++
				x.Points += 25
			} else {
				x.Points += 5
			}
			x.Kills += int64(p.Kills)
			if r.Mode == "territory" && int64(p.Score) > x.BestTerritory {
				x.BestTerritory = int64(p.Score)
			}
		})
	}
}

// ─────────────────────────────── Хелперы
func moveXY(x, y int, dir string) (int, int) {
	switch dir {
	case "up":
		return x, y - 1
	case "down":
		return x, y + 1
	case "left":
		return x - 1, y
	case "right":
		return x + 1, y
	}
	return x, y
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func (r *Room) powerupAt(x, y int) int {
	for i, pw := range r.Powerups {
		if pw.X == x && pw.Y == y {
			return i
		}
	}
	return -1
}

func (r *Room) bombAt(x, y int) int {
	for i, b := range r.Bombs {
		if b.X == x && b.Y == y {
			return i
		}
	}
	return -1
}

func (r *Room) countBombsBy(slot int) int {
	n := 0
	for _, b := range r.Bombs {
		if b.Owner == slot {
			n++
		}
	}
	return n
}

func (r *Room) flameAt(x, y int) bool {
	for _, f := range r.Flames {
		if f.X == x && f.Y == y {
			return true
		}
	}
	return false
}

func (r *Room) bomberWalkable(x, y int) bool {
	if x < 0 || x >= r.W || y < 0 || y >= r.H {
		return false
	}
	if r.Grid[y*r.W+x] != 0 {
		return false
	}
	if r.bombAt(x, y) >= 0 {
		return false
	}
	return true
}

func (r *Room) nextFreeSlotLocked() int {
	used := map[int]bool{}
	for _, p := range r.Players {
		used[p.Slot] = true
	}
	for s := 1; s <= r.MaxPlayers; s++ {
		if !used[s] {
			return s
		}
	}
	return 0
}

// ─────────────────────────────── HTTP API
func Register(a *core.App) {
	statsT = store.NewTable[ArenaStat](a.DB, "arena_stats").
		Index("user", func(x *ArenaStat) string { return i64(x.IDUser) })

	// Список комнат + глобальный лидерборд
	a.GET("/api/arena/rooms", func(c *core.Ctx) error {
		roomsMu.Lock()
		cleanupRoomsLocked()
		list := make([]map[string]any, 0, len(rooms))
		for _, r := range rooms {
			r.mu.Lock()
			list = append(list, map[string]any{
				"id":          r.ID,
				"mode":        r.Mode,
				"status":      r.Status,
				"bet":         r.Bet,
				"players":     len(r.Players),
				"max_players": r.MaxPlayers,
				"host":        a.Ref(r.HostID),
			})
			r.mu.Unlock()
		}
		roomsMu.Unlock()

		allStats := statsT.All()
		sort.Slice(allStats, func(x, y int) bool {
			if allStats[x].Points != allStats[y].Points {
				return allStats[x].Points > allStats[y].Points
			}
			return allStats[x].Wins > allStats[y].Wins
		})
		if len(allStats) > 20 {
			allStats = allStats[:20]
		}
		leaders := make([]map[string]any, 0, len(allStats))
		for _, s := range allStats {
			leaders = append(leaders, map[string]any{
				"user":           a.Ref(s.IDUser),
				"games":          s.Games,
				"wins":           s.Wins,
				"kills":          s.Kills,
				"best_territory": s.BestTerritory,
				"points":         s.Points,
			})
		}
		var balls int64
		if me := c.User(); me != nil {
			balls = me.Balls
		}
		return c.JSON(map[string]any{"rooms": list, "leaders": leaders, "balls": balls})
	})

	// Создать комнату
	a.POST("/api/arena/rooms", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		var in struct {
			Mode       string `json:"mode"` // territory | bomber
			Bet        int64  `json:"bet"`
			MaxPlayers int    `json:"max_players"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		mode := "territory"
		maxP := 4
		if in.Mode == "bomber" {
			mode = "bomber"
			maxP = 4
		} else if in.MaxPlayers >= 2 && in.MaxPlayers <= 6 {
			maxP = in.MaxPlayers
		}
		if mode == "bomber" && in.MaxPlayers >= 2 && in.MaxPlayers <= 4 {
			maxP = in.MaxPlayers
		}
		bet := in.Bet
		if bet < 0 {
			bet = 0
		}
		if bet > 200 {
			bet = 200
		}
		if bet > me.Balls {
			return core.ErrBad("Недостаточно баллов для этой ставки")
		}

		now := time.Now()
		r := &Room{
			ID:         newRoomID(),
			Mode:       mode,
			HostID:     me.ID,
			MaxPlayers: maxP,
			Bet:        bet,
			Status:     "lobby",
			CreatedAt:  now,
			UpdatedAt:  now,
			app:        a,
			Players: []*Player{{
				Slot:   1,
				UserID: me.ID,
				Nick:   me.Nick,
				Avatar: core.AvatarURL(me, 64),
				Color:  playerColors[0],
				Alive:  true,
			}},
		}
		roomsMu.Lock()
		cleanupRoomsLocked()
		rooms[r.ID] = r
		roomsMu.Unlock()
		return c.JSON(map[string]any{"room": r.snapshotLocked()})
	}, core.Auth)

	// Состояние комнаты
	a.GET("/api/arena/rooms/{id}", func(c *core.Ctx) error {
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		r.mu.Lock()
		snap := r.snapshotLocked()
		r.mu.Unlock()
		return c.JSON(map[string]any{"room": snap})
	})

	// Войти в комнату
	a.POST("/api/arena/rooms/{id}/join", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, p := range r.Players {
			if p.UserID == me.ID {
				return c.JSON(map[string]any{"room": r.snapshotLocked()})
			}
		}
		if r.Status != "lobby" {
			return core.ErrBad("Матч уже идёт")
		}
		if len(r.Players) >= r.MaxPlayers {
			return core.ErrBad("В комнате нет свободных мест")
		}
		if r.Bet > me.Balls {
			return core.ErrBad(fmt.Sprintf("Для входа нужно минимум %d баллов", r.Bet))
		}
		slot := r.nextFreeSlotLocked()
		r.Players = append(r.Players, &Player{
			Slot:   slot,
			UserID: me.ID,
			Nick:   me.Nick,
			Avatar: core.AvatarURL(me, 64),
			Color:  playerColors[(slot-1)%len(playerColors)],
			Alive:  true,
		})
		r.UpdatedAt = time.Now()
		r.broadcastLocked()
		return c.JSON(map[string]any{"room": r.snapshotLocked()})
	}, core.Auth)

	// Выйти из комнаты
	a.POST("/api/arena/rooms/{id}/leave", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return c.OK()
		}
		r.mu.Lock()
		for i, p := range r.Players {
			if p.UserID == me.ID {
				if r.Status == "playing" {
					p.Alive = false
				} else {
					r.Players = append(r.Players[:i], r.Players[i+1:]...)
				}
				break
			}
		}
		if r.HostID == me.ID {
			for _, p := range r.Players {
				if !p.IsBot {
					r.HostID = p.UserID
					break
				}
			}
		}
		r.UpdatedAt = time.Now()
		r.broadcastLocked()
		r.mu.Unlock()
		return c.OK()
	}, core.Auth)

	// Добавить умного бота в лобби
	a.POST("/api/arena/rooms/{id}/bot", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.HostID != me.ID {
			return core.ErrForbidden("Только создатель комнаты может добавлять ботов")
		}
		if r.Status != "lobby" {
			return core.ErrBad("Нельзя добавить бота во время матча")
		}
		if len(r.Players) >= r.MaxPlayers {
			return core.ErrBad("Комната заполнена")
		}
		slot := r.nextFreeSlotLocked()
		r.Players = append(r.Players, &Player{
			Slot:   slot,
			UserID: -int64(slot),
			Nick:   botNames[(slot-1)%len(botNames)],
			IsBot:  true,
			Color:  playerColors[(slot-1)%len(playerColors)],
			Alive:  true,
		})
		r.UpdatedAt = time.Now()
		r.broadcastLocked()
		return c.JSON(map[string]any{"room": r.snapshotLocked()})
	}, core.Auth)

	// Старт матча
	a.POST("/api/arena/rooms/{id}/start", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		r.mu.Lock()
		if r.HostID != me.ID {
			r.mu.Unlock()
			return core.ErrForbidden("Запустить матч может только создатель комнаты")
		}
		if r.Status == "playing" {
			snap := r.snapshotLocked()
			r.mu.Unlock()
			return c.JSON(map[string]any{"room": snap})
		}
		if len(r.Players) < 2 {
			r.mu.Unlock()
			return core.ErrBad("Нужно минимум 2 игрока (можно добавить бота)")
		}
		// Списываем ставку с реальных игроков
		if r.Bet > 0 {
			for _, p := range r.Players {
				if p.IsBot {
					continue
				}
				u, ok := a.T.Users.Get(p.UserID)
				if !ok || u.Balls < r.Bet {
					r.mu.Unlock()
					return core.ErrBad(fmt.Sprintf("У игрока %s недостаточно баллов для ставки", p.Nick))
				}
			}
			for _, p := range r.Players {
				if !p.IsBot {
					a.T.Users.Update(p.UserID, func(u *model.User) { u.Balls -= r.Bet })
				}
			}
		}
		r.initGameLocked()
		r.broadcastLocked()
		snap := r.snapshotLocked()
		r.mu.Unlock()
		r.startLoop()
		return c.JSON(map[string]any{"room": snap})
	}, core.Auth)

	// Реванш (сброс в лобби)
	a.POST("/api/arena/rooms/{id}/rematch", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.HostID != me.ID {
			return core.ErrForbidden("Только создатель комнаты может начать реванш")
		}
		if r.Status == "playing" {
			return core.ErrBad("Матч ещё идёт")
		}
		r.Status = "lobby"
		r.WinnerSlot = 0
		r.WinnerText = ""
		for _, p := range r.Players {
			p.Alive = true
			p.Score = 0
			p.Kills = 0
		}
		r.UpdatedAt = time.Now()
		r.broadcastLocked()
		return c.JSON(map[string]any{"room": r.snapshotLocked()})
	}, core.Auth)

	// Управление игроком (направление + установка бомбы)
	a.POST("/api/arena/rooms/{id}/input", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		id := c.Path("id")
		roomsMu.Lock()
		r, ok := rooms[id]
		roomsMu.Unlock()
		if !ok {
			return core.ErrNotFound("Комната не найдена")
		}
		var in struct {
			Dir  string `json:"dir"`
			Bomb bool   `json:"bomb"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		r.mu.Lock()
		for _, p := range r.Players {
			if p.UserID == me.ID && p.Alive {
				switch in.Dir {
				case "up", "down", "left", "right", "stop":
					if p.Dir == "stop" && in.Dir != "stop" && r.Tick-p.MoveTick >= 1 {
						p.MoveTick = r.Tick - 3 // мгновенный старт с места без задержки
					}
					p.Dir = in.Dir
				}
				if in.Bomb {
					p.WantBomb = true
				}
				break
			}
		}
		r.mu.Unlock()
		return c.OK()
	}, core.Auth)
}
