package admin

import (
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"dcms/internal/core"
	"dcms/internal/model"
)

var serverStartedAt = time.Now()

func dirSizeBytes(root string) (int64, int) {
	var total int64
	var files int
	_ = filepath.WalkDir(root, func(_ string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, err := d.Info(); err == nil {
			total += info.Size()
			files++
		}
		return nil
	})
	return total, files
}

func registerAdminTools(a *core.App) {
	needSys := func(c *core.Ctx) (*model.User, error) {
		me, err := c.Need()
		if err != nil {
			return nil, err
		}
		if me.Level < 3 && !c.Can("adm_set_sys") {
			return nil, core.ErrForbidden()
		}
		return me, nil
	}

	// ── 1. Режим техработ и Глобальный баннер
	a.GET("/api/admin/maintenance-banner", func(c *core.Ctx) error {
		if _, err := needSys(c); err != nil {
			return err
		}
		return c.JSON(map[string]any{
			"maintenance_mode":  a.Cfg.Bool("maintenance_mode"),
			"maintenance_msg":   a.Cfg.Str("maintenance_msg"),
			"maintenance_until": a.Cfg.Str("maintenance_until"),
			"banner_enabled":    a.Cfg.Bool("banner_enabled"),
			"banner_text":       a.Cfg.Str("banner_text"),
			"banner_link":       a.Cfg.Str("banner_link"),
			"banner_kind":       a.Cfg.Str("banner_kind"),
			"banner_id":         a.Cfg.Str("banner_id"),
		})
	}, core.Auth)

	a.PUT("/api/admin/maintenance-banner", func(c *core.Ctx) error {
		me, err := needSys(c)
		if err != nil {
			return err
		}
		var in struct {
			MaintenanceMode  bool   `json:"maintenance_mode"`
			MaintenanceMsg   string `json:"maintenance_msg"`
			MaintenanceUntil string `json:"maintenance_until"`
			BannerEnabled    bool   `json:"banner_enabled"`
			BannerText       string `json:"banner_text"`
			BannerLink       string `json:"banner_link"`
			BannerKind       string `json:"banner_kind"`
			BumpBanner       bool   `json:"bump_banner"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		b2s := func(b bool) string {
			if b {
				return "1"
			}
			return "0"
		}
		a.Cfg.Set("maintenance_mode", b2s(in.MaintenanceMode))
		a.Cfg.Set("maintenance_msg", strings.TrimSpace(in.MaintenanceMsg))
		a.Cfg.Set("maintenance_until", strings.TrimSpace(in.MaintenanceUntil))
		a.Cfg.Set("banner_enabled", b2s(in.BannerEnabled))
		a.Cfg.Set("banner_text", strings.TrimSpace(in.BannerText))
		a.Cfg.Set("banner_link", strings.TrimSpace(in.BannerLink))
		kind := in.BannerKind
		if kind != "info" && kind != "warn" && kind != "ok" && kind != "danger" {
			kind = "info"
		}
		a.Cfg.Set("banner_kind", kind)
		if in.BumpBanner {
			a.Cfg.Set("banner_id", core.RandToken(4))
		}
		a.AdminLog(me.ID, "Система", "Техработы/Баннер", "Обновлены настройки техработ и баннера")
		return c.OK()
	}, core.Auth)

	// ── 2. Детектор мультиаккаунтов (пересечения IP и user_collision)
	a.GET("/api/admin/collisions", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 2 && !c.Can("user_collisions") {
			return core.ErrForbidden()
		}
		byIP := map[string][]model.User{}
		for _, u := range a.T.Users.All() {
			ip := strings.TrimSpace(u.IP)
			if ip == "" || ip == "127.0.0.1" || ip == "::1" {
				continue
			}
			byIP[ip] = append(byIP[ip], u)
		}
		var ipGroups []map[string]any
		for ip, users := range byIP {
			if len(users) < 2 {
				continue
			}
			refs := make([]any, 0, len(users))
			for _, u := range users {
				refs = append(refs, a.Ref(u.ID))
			}
			ipGroups = append(ipGroups, map[string]any{
				"ip":    ip,
				"count": len(users),
				"users": refs,
			})
		}
		sort.Slice(ipGroups, func(i, j int) bool { return ipGroups[i]["count"].(int) > ipGroups[j]["count"].(int) })
		if len(ipGroups) > 60 {
			ipGroups = ipGroups[:60]
		}

		var logged []map[string]any
		cols := a.T.Collisions.All()
		if len(cols) > 60 {
			cols = cols[len(cols)-60:]
		}
		for _, col := range cols {
			logged = append(logged, map[string]any{
				"u1":   a.Ref(col.IDUser),
				"u2":   a.Ref(col.IDUser2),
				"type": col.Type,
			})
		}
		return c.JSON(map[string]any{"ip_groups": ipGroups, "logged": logged})
	}, core.Auth)

	// ── 3. Антиспам (стоп-слова) и контроль активных сессий
	a.GET("/api/admin/security", func(c *core.Ctx) error {
		if _, err := needSys(c); err != nil {
			return err
		}
		sessions := a.T.Sessions.All()
		sort.Slice(sessions, func(i, j int) bool { return sessions[i].Last > sessions[j].Last })
		if len(sessions) > 80 {
			sessions = sessions[:80]
		}
		sList := make([]map[string]any, 0, len(sessions))
		for _, s := range sessions {
			sList = append(sList, map[string]any{
				"id":      s.ID,
				"user":    a.Ref(s.UserID),
				"ip":      s.IP,
				"ua":      s.UA,
				"created": s.Created,
				"last":    s.Last,
			})
		}
		return c.JSON(map[string]any{
			"antimat":        a.Cfg.Bool("antimat"),
			"antidos":        a.Cfg.Bool("antidos"),
			"antispam_words": a.Cfg.Str("antispam_words"),
			"sessions":       sList,
			"total_sessions": a.T.Sessions.Len(),
		})
	}, core.Auth)

	a.PUT("/api/admin/security", func(c *core.Ctx) error {
		me, err := needSys(c)
		if err != nil {
			return err
		}
		var in struct {
			Antimat       bool   `json:"antimat"`
			Antidos       bool   `json:"antidos"`
			AntispamWords string `json:"antispam_words"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		b2s := func(b bool) string {
			if b {
				return "1"
			}
			return "0"
		}
		a.Cfg.Set("antimat", b2s(in.Antimat))
		a.Cfg.Set("antidos", b2s(in.Antidos))
		a.Cfg.Set("antispam_words", strings.TrimSpace(in.AntispamWords))
		a.AdminLog(me.ID, "Безопасность", "Антиспам", "Обновлены настройки антиспама")
		return c.OK()
	}, core.Auth)

	a.DELETE("/api/admin/sessions/{id}", func(c *core.Ctx) error {
		if _, err := needSys(c); err != nil {
			return err
		}
		a.T.Sessions.Delete(c.PathInt("id"))
		return c.OK()
	}, core.Auth)

	a.DELETE("/api/admin/sessions/user/{uid}", func(c *core.Ctx) error {
		me, err := needSys(c)
		if err != nil {
			return err
		}
		uid := c.PathInt("uid")
		a.LogoutAll(uid, 0)
		a.AdminLog(me.ID, "Безопасность", "Сброс сессий", "Завершены все сессии пользователя #"+core.Trunc(c.Path("uid"), 12))
		return c.OK()
	}, core.Auth)

	// ── 4. Менеджер диска и очистки (Storage)
	a.GET("/api/admin/storage", func(c *core.Ctx) error {
		if _, err := needSys(c); err != nil {
			return err
		}
		dirs := [][2]string{
			{"Фотографии (uploads/foto)", filepath.Join(a.DataDir, "uploads", "foto")},
			{"Файлы и обменник (uploads/files)", filepath.Join(a.DataDir, "uploads", "files")},
			{"Клипы (uploads/shorts)", filepath.Join(a.DataDir, "uploads", "shorts")},
			{"Истории (uploads/stories)", filepath.Join(a.DataDir, "uploads", "stories")},
			{"Музыка (music)", filepath.Join(a.DataDir, "music")},
			{"Сообщества (uploads/groups)", filepath.Join(a.DataDir, "uploads", "groups")},
			{"Почта и чаты (uploads/mail+chats)", filepath.Join(a.DataDir, "uploads", "mail")},
			{"Клиенты Android/Desktop (apps)", filepath.Join(a.DataDir, "apps")},
			{"Внешние плагины (plugins)", filepath.Join(a.DataDir, "plugins")},
		}
		var totalDisk int64
		items := make([]map[string]any, 0, len(dirs))
		for _, pair := range dirs {
			sz, cnt := dirSizeBytes(pair[1])
			totalDisk += sz
			items = append(items, map[string]any{
				"label": pair[0],
				"bytes": sz,
				"files": cnt,
			})
		}
		dbStats, _ := a.DB.Stats()
		now := core.Now()
		oldGuests := a.T.Guests.Count(func(g *model.Guests) bool { return g.DateLast < now-600 })
		oldVisits := a.T.VisitToday.Count(func(v *model.VisitToday) bool { return v.Time < now-86400 })
		oldSessions := a.T.Sessions.Count(func(s *model.Session) bool { return s.Last < now-90*86400 })
		return c.JSON(map[string]any{
			"dirs":         items,
			"total_disk":   totalDisk,
			"db_bytes":     dbStats.SizeBytes,
			"db_tables":    dbStats.Tables,
			"db_version":   dbStats.Version,
			"old_guests":   oldGuests,
			"old_visits":   oldVisits,
			"old_sessions": oldSessions,
		})
	}, core.Auth)

	a.POST("/api/admin/storage/clean", func(c *core.Ctx) error {
		me, err := needSys(c)
		if err != nil {
			return err
		}
		now := core.Now()
		gDel := a.T.Guests.DeleteWhere(func(g *model.Guests) bool { return g.DateLast < now-600 })
		vDel := a.T.VisitToday.DeleteWhere(func(v *model.VisitToday) bool { return v.Time < now-86400 })
		sDel := a.T.Sessions.DeleteWhere(func(s *model.Session) bool { return s.Last < now-90*86400 })
		a.AdminLog(me.ID, "Обслуживание", "Очистка", "Очищены старые гости, визиты и просроченные сессии")
		return c.JSON(map[string]any{"ok": true, "guests": gDel, "visits": vDel, "sessions": sDel})
	}, core.Auth)

	// ── 5. Живой монитор сервера (реалтайм RAM, горутины, SSE, онлайн по страницам)
	a.GET("/api/admin/monitor", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 2 && !c.Can("adm_info") {
			return core.ErrForbidden()
		}
		var ms runtime.MemStats
		runtime.ReadMemStats(&ms)
		now := core.Now()
		var onlineUsers []map[string]any
		for _, u := range a.T.Users.All() {
			if u.DateLast > now-600 {
				onlineUsers = append(onlineUsers, map[string]any{
					"user": a.Ref(u.ID),
					"url":  u.URL,
					"last": u.DateLast,
				})
			}
		}
		sort.Slice(onlineUsers, func(i, j int) bool { return onlineUsers[i]["last"].(int64) > onlineUsers[j]["last"].(int64) })
		return c.JSON(map[string]any{
			"uptime_sec":    int64(time.Since(serverStartedAt).Seconds()),
			"heap_alloc":    ms.HeapAlloc,
			"heap_sys":      ms.HeapSys,
			"total_sys":     ms.Sys,
			"goroutines":    runtime.NumGoroutine(),
			"cpus":          runtime.NumCPU(),
			"go_version":    runtime.Version(),
			"sse_all":       a.Hub.Listeners("all"),
			"sse_pixel":     a.Hub.Listeners("pixel"),
			"sse_radio":     a.Hub.Listeners("radio"),
			"online_count":  len(onlineUsers),
			"online_users":  onlineUsers,
			"guests_online": a.T.Guests.Count(func(g *model.Guests) bool { return g.DateLast > now-600 }),
		})
	}, core.Auth)

	// ── 6. Имперсонация («Войти как пользователь» — только Создатель level >= 10)
	a.POST("/api/admin/impersonate", func(c *core.Ctx) error {
		var in struct {
			UserID int64 `json:"user_id"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		if err := a.StartImpersonate(c, in.UserID); err != nil {
			return err
		}
		return c.OK()
	}, core.Auth)

	a.POST("/api/admin/impersonate/stop", func(c *core.Ctx) error {
		if err := a.StopImpersonate(c); err != nil {
			return err
		}
		return c.OK()
	})
}
