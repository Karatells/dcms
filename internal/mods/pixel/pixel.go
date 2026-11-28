// Package pixel — общий реалтайм-холст «Пиксель-Баттл» (128×128, как r/place) поверх Go + SSE.
package pixel

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"dcms/internal/core"
	"dcms/internal/store"
)

const (
	CanvasW = 128
	CanvasH = 128
)

// PixelStat — статистика художников Пиксель-Баттла.
type PixelStat struct {
	store.Base
	IDUser int64 `json:"id_user"`
	Pixels int64 `json:"pixels"`
}

type pixelMeta struct {
	UserID int64  `json:"u"`
	Nick   string `json:"n"`
	At     int64  `json:"t"`
}

var Palette = []string{
	"#ffffff", "#e2e8f0", "#94a3b8", "#334155", "#0f172a", "#000000",
	"#ef4444", "#f97316", "#f59e0b", "#facc15", "#a3e635", "#22c55e",
	"#10b981", "#14b8a6", "#06b6d4", "#38bdf8", "#3b82f6", "#6366f1",
	"#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#fb7185", "#92400e",
}

var (
	statsT    *store.Table[PixelStat, *PixelStat]
	mu        sync.Mutex
	canvas    [CanvasW * CanvasH]byte
	meta      = map[int]pixelMeta{}
	cooldowns = map[int64]int64{} // uid -> next allowed unix ms
	dirty     bool
)

func i64(n int64) string { return store.I(n) }

func canvasPath(a *core.App) string { return filepath.Join(a.DataDir, "pixel_canvas.bin") }
func metaPath(a *core.App) string   { return filepath.Join(a.DataDir, "pixel_meta.json") }

func loadCanvas(a *core.App) {
	mu.Lock()
	defer mu.Unlock()
	if raw, err := os.ReadFile(canvasPath(a)); err == nil && len(raw) == len(canvas) {
		copy(canvas[:], raw)
	}
	if raw, err := os.ReadFile(metaPath(a)); err == nil {
		_ = json.Unmarshal(raw, &meta)
	}
}

func saveCanvasIfDirty(a *core.App) {
	mu.Lock()
	if !dirty {
		mu.Unlock()
		return
	}
	snap := canvas
	metaCopy := make(map[int]pixelMeta, len(meta))
	for k, v := range meta {
		metaCopy[k] = v
	}
	dirty = false
	mu.Unlock()

	_ = os.WriteFile(canvasPath(a), snap[:], 0o644)
	if b, err := json.Marshal(metaCopy); err == nil {
		_ = os.WriteFile(metaPath(a), b, 0o644)
	}
}

func Register(a *core.App) {
	statsT = store.NewTable[PixelStat](a.DB, "pixel_stats").
		Index("user", func(x *PixelStat) string { return i64(x.IDUser) })

	loadCanvas(a)

	// Периодическое сохранение холста на диск раз в 4 секунды при изменениях
	go func() {
		t := time.NewTicker(4 * time.Second)
		defer t.Stop()
		for range t.C {
			saveCanvasIfDirty(a)
		}
	}()

	// Состояние холста (base64 байтов 128×128), палитра, кулдаун и топ художников
	a.GET("/api/pixel/state", func(c *core.Ctx) error {
		mu.Lock()
		b64 := base64.StdEncoding.EncodeToString(canvas[:])
		var cdMs int64
		if me := c.User(); me != nil {
			if next, ok := cooldowns[me.ID]; ok {
				rem := next - time.Now().UnixMilli()
				if rem > 0 {
					cdMs = rem
				}
			}
		}
		mu.Unlock()

		all := statsT.All()
		sort.Slice(all, func(x, y int) bool { return all[x].Pixels > all[y].Pixels })
		if len(all) > 20 {
			all = all[:20]
		}
		leaders := make([]map[string]any, 0, len(all))
		for _, s := range all {
			leaders = append(leaders, map[string]any{
				"user":   a.Ref(s.IDUser),
				"pixels": s.Pixels,
			})
		}

		isVIP := false
		if me := c.User(); me != nil && me.VIPUntil > core.Now() {
			isVIP = true
		}
		return c.JSON(map[string]any{
			"w":            CanvasW,
			"h":            CanvasH,
			"palette":      Palette,
			"data":         b64,
			"cooldown_ms":  cdMs,
			"step_cd_sec":  map[bool]int{true: 2, false: 5}[isVIP],
			"is_vip":       isVIP,
			"online":       a.Hub.Listeners("pixel"),
			"leaders":      leaders,
		})
	})

	// Информация об авторе конкретного пикселя
	a.GET("/api/pixel/info", func(c *core.Ctx) error {
		if c.Q("x") == "" || c.Q("y") == "" {
			return core.ErrBad("Некорректные координаты")
		}
		x := int(c.QInt("x"))
		y := int(c.QInt("y"))
		if x < 0 || x >= CanvasW || y < 0 || y >= CanvasH {
			return core.ErrBad("Некорректные координаты")
		}
		idx := y*CanvasW + x
		mu.Lock()
		col := int(canvas[idx])
		m, ok := meta[idx]
		mu.Unlock()
		res := map[string]any{"x": x, "y": y, "color": col}
		if ok {
			res["user_id"] = m.UserID
			res["nick"] = m.Nick
			res["time"] = m.At
		}
		return c.JSON(res)
	})

	// Поставить пиксель
	a.POST("/api/pixel/put", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if b, ok := a.ActiveBan(me.ID, "all"); ok {
			return core.ErrForbidden("Вы заблокированы: " + b.Prich)
		}
		var in struct {
			X     int `json:"x"`
			Y     int `json:"y"`
			Color int `json:"color"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		if in.X < 0 || in.X >= CanvasW || in.Y < 0 || in.Y >= CanvasH {
			return core.ErrBad("Координаты вне холста")
		}
		if in.Color < 0 || in.Color >= len(Palette) {
			return core.ErrBad("Некорректный цвет")
		}

		nowMs := time.Now().UnixMilli()
		cdSec := int64(5)
		if me.VIPUntil > core.Now() {
			cdSec = 2
		}

		idx := in.Y*CanvasW + in.X
		mu.Lock()
		if next, ok := cooldowns[me.ID]; ok && nowMs < next {
			rem := next - nowMs
			mu.Unlock()
			return c.JSON(map[string]any{"ok": false, "cooldown_ms": rem, "error": "Подождите немного перед следующим пикселем"})
		}
		canvas[idx] = byte(in.Color)
		meta[idx] = pixelMeta{UserID: me.ID, Nick: me.Nick, At: core.Now()}
		cooldowns[me.ID] = nowMs + cdSec*1000
		dirty = true
		mu.Unlock()

		st, ok := statsT.OneBy("user", i64(me.ID))
		if !ok {
			st = PixelStat{IDUser: me.ID, Pixels: 1}
			statsT.Insert(&st)
		} else {
			statsT.Update(st.ID, func(x *PixelStat) { x.Pixels++ })
		}

		a.Hub.Publish("pixel", "pixel_put", map[string]any{
			"x":     in.X,
			"y":     in.Y,
			"color": in.Color,
			"nick":  me.Nick,
		})
		return c.JSON(map[string]any{"ok": true, "cooldown_ms": cdSec * 1000})
	}, core.Auth)

	// Очистить холст (только админ)
	a.POST("/api/pixel/clear", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 2 {
			return core.ErrForbidden("Только для администрации")
		}
		mu.Lock()
		for i := range canvas {
			canvas[i] = 0
		}
		meta = map[int]pixelMeta{}
		dirty = true
		mu.Unlock()
		saveCanvasIfDirty(a)
		a.Hub.Publish("pixel", "pixel_clear", map[string]any{"by": me.Nick})
		return c.OK()
	}, core.Auth)
}
