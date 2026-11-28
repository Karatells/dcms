package admin

import (
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// Broadcast — массовая рассылка уведомлений от администрации с поддержкой BB-кодов.
type Broadcast struct {
	store.Base
	IDUser        int64  `json:"id_user"`
	Title         string `json:"title"`
	Raw           string `json:"raw"`
	Link          string `json:"link"`
	Target        string `json:"target"`         // all | groups | vip | online
	GroupIDs      string `json:"group_ids"`      // comma-separated group IDs when target=="groups"
	AudienceLabel string `json:"audience_label"` // человекочитаемое описание аудитории
	SentCount     int64  `json:"sent_count"`
	Created       int64  `json:"created"`
	Updated       int64  `json:"updated"`
}

func registerBroadcast(a *core.App) {
	bcastT := store.NewTable[Broadcast](a.DB, "broadcasts")

	// Describer для отображения рассылок внутри /user/notification с полным рендером BB-кодов
	a.Describer("broadcast", func(id int64) (core.Desc, bool) {
		b, ok := bcastT.Get(id)
		if !ok {
			return core.Desc{}, false
		}
		return core.Desc{
			Title: b.Title,
			Link:  b.Link,
			Owner: b.IDUser,
			Extra: map[string]any{
				"broadcast": true,
				"html":      a.Text.Render(b.Raw),
				"audience":  b.AudienceLabel,
			},
		}, true
	})

	needBroadcastAccess := func(c *core.Ctx) (*model.User, error) {
		me, err := c.Need()
		if err != nil {
			return nil, err
		}
		if me.Level < 2 && !c.Can("adm_set_sys") {
			return nil, core.ErrForbidden("Недостаточно прав для рассылки уведомлений")
		}
		return me, nil
	}

	bcastView := func(b Broadcast) map[string]any {
		return map[string]any{
			"id":         b.ID,
			"author":     a.Ref(b.IDUser),
			"title":      b.Title,
			"raw":        b.Raw,
			"html":       a.Text.Render(b.Raw),
			"link":       b.Link,
			"target":     b.Target,
			"group_ids":  b.GroupIDs,
			"audience":   b.AudienceLabel,
			"sent_count": b.SentCount,
			"created":    b.Created,
			"updated":    b.Updated,
		}
	}

	// Сводка аудиторий (группы + счётчики) и история рассылок
	a.GET("/api/admin/broadcast", func(c *core.Ctx) error {
		if _, err := needBroadcastAccess(c); err != nil {
			return err
		}
		now := core.Now()
		allUsers := a.T.Users.All()
		var cntAll, cntVIP, cntOnline int
		perGroup := map[int64]int{}
		for _, u := range allUsers {
			if u.Activation != "" {
				continue
			}
			cntAll++
			perGroup[u.GroupAccess]++
			if u.VIPUntil > now {
				cntVIP++
			}
			if u.DateLast > now-600 {
				cntOnline++
			}
		}

		groups := a.T.Groups.All()
		sort.Slice(groups, func(i, j int) bool {
			if groups[i].Level != groups[j].Level {
				return groups[i].Level < groups[j].Level
			}
			return groups[i].ID < groups[j].ID
		})
		gList := make([]map[string]any, 0, len(groups))
		for _, g := range groups {
			gList = append(gList, map[string]any{
				"id":    g.ID,
				"name":  g.Name,
				"level": g.Level,
				"count": perGroup[g.ID],
			})
		}

		rows := bcastT.All()
		sort.Slice(rows, func(i, j int) bool { return rows[i].Created > rows[j].Created })
		if len(rows) > 50 {
			rows = rows[:50]
		}
		items := make([]map[string]any, 0, len(rows))
		for _, r := range rows {
			items = append(items, bcastView(r))
		}

		return c.JSON(map[string]any{
			"groups": gList,
			"counts": map[string]int{
				"all":    cntAll,
				"vip":    cntVIP,
				"online": cntOnline,
			},
			"items": items,
		})
	}, core.Auth)

	// Серверный предпросмотр BB-кодов
	a.POST("/api/admin/broadcast/preview", func(c *core.Ctx) error {
		if _, err := needBroadcastAccess(c); err != nil {
			return err
		}
		var in struct {
			Raw string `json:"raw"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		return c.JSON(map[string]any{"html": a.Text.Render(in.Raw)})
	}, core.Auth)

	// Отправить новую рассылку
	a.POST("/api/admin/broadcast", func(c *core.Ctx) error {
		me, err := needBroadcastAccess(c)
		if err != nil {
			return err
		}
		var in struct {
			Title    string  `json:"title"`
			Raw      string  `json:"raw"`
			Link     string  `json:"link"`
			Target   string  `json:"target"`    // all | groups | vip | online
			GroupIDs []int64 `json:"group_ids"` // когда target == "groups"
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		title := strings.TrimSpace(in.Title)
		raw := strings.TrimSpace(in.Raw)
		link := strings.TrimSpace(in.Link)
		if title == "" || utf8.RuneCountInString(title) > 120 {
			return core.ErrBad("Заголовок должен быть от 1 до 120 символов")
		}
		if raw == "" || utf8.RuneCountInString(raw) > 4000 {
			return core.ErrBad("Текст уведомления должен быть от 1 до 4000 символов")
		}
		if link != "" && !strings.HasPrefix(link, "/") && !strings.HasPrefix(link, "http://") && !strings.HasPrefix(link, "https://") {
			return core.ErrBad("Ссылка должна начинаться с / или https://")
		}

		target := in.Target
		if target == "" {
			target = "all"
		}
		groupSet := map[int64]bool{}
		var groupNames []string
		var groupIDStrs []string
		if target == "groups" {
			for _, gid := range in.GroupIDs {
				if gid > 0 && !groupSet[gid] {
					groupSet[gid] = true
					groupIDStrs = append(groupIDStrs, strconv.FormatInt(gid, 10))
					if g, ok := a.T.Groups.Get(gid); ok {
						groupNames = append(groupNames, g.Name)
					}
				}
			}
			if len(groupSet) == 0 {
				return core.ErrBad("Выберите хотя бы одну группу пользователей")
			}
		}

		audLabel := "Все пользователи"
		switch target {
		case "vip":
			audLabel = "VIP-пользователи"
		case "online":
			audLabel = "Пользователи онлайн"
		case "groups":
			audLabel = strings.Join(groupNames, ", ")
		case "all":
			audLabel = "Все пользователи"
		default:
			return core.ErrBad("Некорректный тип аудитории")
		}

		now := core.Now()
		allUsers := a.T.Users.All()
		var recipients []int64
		for _, u := range allUsers {
			if u.Activation != "" {
				continue
			}
			switch target {
			case "all":
				recipients = append(recipients, u.ID)
			case "vip":
				if u.VIPUntil > now {
					recipients = append(recipients, u.ID)
				}
			case "online":
				if u.DateLast > now-600 {
					recipients = append(recipients, u.ID)
				}
			case "groups":
				if groupSet[u.GroupAccess] {
					recipients = append(recipients, u.ID)
				}
			}
		}
		if len(recipients) == 0 {
			return core.ErrBad("В выбранной аудитории нет ни одного пользователя")
		}

		rec := Broadcast{
			IDUser:        me.ID,
			Title:         title,
			Raw:           raw,
			Link:          link,
			Target:        target,
			GroupIDs:      strings.Join(groupIDStrs, ","),
			AudienceLabel: audLabel,
			SentCount:     int64(len(recipients)),
			Created:       now,
			Updated:       now,
		}
		id := bcastT.Insert(&rec)
		rec.ID = id

		for _, uid := range recipients {
			a.Notify(me.ID, uid, "broadcast", id, false)
		}
		a.AdminLog(me.ID, "Рассылка", "Отправка", title+" ("+audLabel+", "+store.I(int64(len(recipients)))+" чел.)")
		return c.JSON(map[string]any{"ok": true, "sent": len(recipients), "item": bcastView(rec)})
	}, core.Auth)

	// Редактировать текст/заголовок/ссылку уже отправленной рассылки
	a.PUT("/api/admin/broadcast/{id}", func(c *core.Ctx) error {
		me, err := needBroadcastAccess(c)
		if err != nil {
			return err
		}
		id := c.PathInt("id")
		b, ok := bcastT.Get(id)
		if !ok {
			return core.ErrNotFound("Рассылка не найдена")
		}
		var in struct {
			Title string `json:"title"`
			Raw   string `json:"raw"`
			Link  string `json:"link"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		title := strings.TrimSpace(in.Title)
		raw := strings.TrimSpace(in.Raw)
		link := strings.TrimSpace(in.Link)
		if title == "" || utf8.RuneCountInString(title) > 120 {
			return core.ErrBad("Заголовок должен быть от 1 до 120 символов")
		}
		if raw == "" || utf8.RuneCountInString(raw) > 4000 {
			return core.ErrBad("Текст уведомления должен быть от 1 до 4000 символов")
		}
		if link != "" && !strings.HasPrefix(link, "/") && !strings.HasPrefix(link, "http://") && !strings.HasPrefix(link, "https://") {
			return core.ErrBad("Ссылка должна начинаться с / или https://")
		}
		now := core.Now()
		bcastT.Update(id, func(x *Broadcast) {
			x.Title = title
			x.Raw = raw
			x.Link = link
			x.Updated = now
		})
		b, _ = bcastT.Get(id)
		a.AdminLog(me.ID, "Рассылка", "Редактирование", title)
		return c.JSON(map[string]any{"ok": true, "item": bcastView(b)})
	}, core.Auth)

	// Удалить рассылку (и разосланные уведомления)
	a.DELETE("/api/admin/broadcast/{id}", func(c *core.Ctx) error {
		me, err := needBroadcastAccess(c)
		if err != nil {
			return err
		}
		id := c.PathInt("id")
		b, ok := bcastT.Get(id)
		if !ok {
			return core.ErrNotFound("Рассылка не найдена")
		}
		bcastT.Delete(id)
		a.T.Notifications.DeleteWhere(func(n *model.Notification) bool {
			return n.Type == "broadcast" && n.IDObject == id
		})
		a.AdminLog(me.ID, "Рассылка", "Удаление", b.Title)
		return c.OK()
	}, core.Auth)
}
