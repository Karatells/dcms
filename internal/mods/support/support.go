// Package support — система тикетов техподдержки с маршрутизацией и эскалацией (L1 Техподдержка → L2 Модераторы разделов → L3 Старшая администрация).
package support

import (
	"sort"
	"strings"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

const defaultSupportGroupID int64 = 16 // «Сотрудник техподдержки»

// Ticket — обращение пользователя в техподдержку.
type Ticket struct {
	store.Base
	IDUser      int64  `json:"id_user"`
	Subject     string `json:"subject"`
	Category    string `json:"category"`     // general | bug | account | payment | report
	Status      string `json:"status"`       // open | answered | closed
	TargetGroup int64  `json:"target_group"` // ID группы-отдела, у которого сейчас тикет (по умолчанию 16 — Техподдержка)
	AssignedTo  int64  `json:"assigned_to"`  // ID последнего ответившего сотрудника
	Created     int64  `json:"created"`
	Updated     int64  `json:"updated"`
}

// TicketMsg — сообщение внутри тикета (обычное или внутренняя заметка/лог передачи только для персонала).
type TicketMsg struct {
	store.Base
	IDTicket   int64  `json:"id_ticket"`
	IDUser     int64  `json:"id_user"`
	Raw        string `json:"raw"`
	IsStaff    bool   `json:"is_staff"`
	IsInternal bool   `json:"is_internal"` // true = видно только персоналу (передачи, заметки)
	Created    int64  `json:"created"`
}

var (
	ticketsT *store.Table[Ticket, *Ticket]
	msgsT    *store.Table[TicketMsg, *TicketMsg]
)

func i(n int64) string { return store.I(n) }

// isStaff — любой сотрудник персонала (техподдержка, модератор раздела, модератор, админ, создатель).
func isStaff(a *core.App, u *model.User) bool {
	if u == nil {
		return false
	}
	return u.Level >= 1 || a.Can(u.ID, "support_tickets")
}

// isSeniorAdmin — старшая администрация (Администратор, Главный администратор, Создатель): видит все отделы.
func isSeniorAdmin(u *model.User) bool {
	return u != nil && u.Level >= 3
}

func ticketGroupID(t Ticket) int64 {
	if t.TargetGroup > 0 {
		return t.TargetGroup
	}
	return defaultSupportGroupID
}

// canHandleTicket — имеет ли сотрудник право просматривать и обрабатывать данный тикет.
func canHandleTicket(a *core.App, u *model.User, t Ticket) bool {
	if u == nil {
		return false
	}
	if isSeniorAdmin(u) {
		return true
	}
	if !isStaff(a, u) {
		return false
	}
	tg := ticketGroupID(t)
	if u.GroupAccess == tg || t.AssignedTo == u.ID {
		return true
	}
	// Общий модератор (level 2) также видит тикеты базовой техподдержки
	if u.Level >= 2 && tg == defaultSupportGroupID {
		return true
	}
	return false
}

func Register(a *core.App) {
	ticketsT = store.NewTable[Ticket](a.DB, "support_tickets").
		Index("user", func(t *Ticket) string { return i(t.IDUser) }).
		Index("status", func(t *Ticket) string { return t.Status }).
		Index("group", func(t *Ticket) string { return i(t.TargetGroup) })
	msgsT = store.NewTable[TicketMsg](a.DB, "support_messages").
		Index("ticket", func(m *TicketMsg) string { return i(m.IDTicket) })

	a.OnUserDelete(func(uid int64) {
		for _, t := range ticketsT.By("user", i(uid)) {
			msgsT.DeleteBy("ticket", i(t.ID))
			ticketsT.Delete(t.ID)
		}
	})

	a.Describer("support", func(id int64) (core.Desc, bool) {
		t, ok := ticketsT.Get(id)
		if !ok {
			return core.Desc{}, false
		}
		return core.Desc{
			Title: "Тикет #" + i(t.ID) + ": " + t.Subject,
			Link:  "/support/" + i(t.ID),
			Owner: t.IDUser,
		}, true
	})

	a.Counter("support", func(a *core.App, u *model.User) string {
		if !isStaff(a, u) {
			return ""
		}
		n := 0
		for _, t := range ticketsT.By("status", "open") {
			if isSeniorAdmin(u) || canHandleTicket(a, u, t) {
				n++
			}
		}
		if n == 0 {
			return ""
		}
		return i(int64(n))
	})

	groupName := func(gid int64) string {
		if gid <= 0 {
			gid = defaultSupportGroupID
		}
		if g, ok := a.T.Groups.Get(gid); ok {
			return g.Name
		}
		return "Техподдержка"
	}

	staffDepartments := func() []map[string]any {
		groups := a.T.Groups.All()
		var list []model.UserGroup
		for _, g := range groups {
			if g.Level >= 1 {
				list = append(list, g)
			}
		}
		sort.Slice(list, func(x, y int) bool {
			// Техподдержка (16) первой, затем по возрастанию уровня
			if list[x].ID == defaultSupportGroupID {
				return true
			}
			if list[y].ID == defaultSupportGroupID {
				return false
			}
			if list[x].Level != list[y].Level {
				return list[x].Level < list[y].Level
			}
			return list[x].ID < list[y].ID
		})
		out := make([]map[string]any, 0, len(list))
		for _, g := range list {
			tier := "Модераторы разделов"
			if g.ID == defaultSupportGroupID {
				tier = "1-я линия (Техподдержка)"
			} else if g.Level >= 3 {
				tier = "Старшая администрация"
			}
			out = append(out, map[string]any{
				"id":    g.ID,
				"name":  g.Name,
				"level": g.Level,
				"tier":  tier,
			})
		}
		return out
	}

	ticketView := func(t Ticket) map[string]any {
		tg := ticketGroupID(t)
		mc := 0
		for _, m := range msgsT.By("ticket", i(t.ID)) {
			if !m.IsInternal {
				mc++
			}
		}
		out := map[string]any{
			"id":                t.ID,
			"user":              a.Ref(t.IDUser),
			"subject":           t.Subject,
			"category":          t.Category,
			"status":            t.Status,
			"target_group":      tg,
			"target_group_name": groupName(tg),
			"messages":          mc,
			"created":           t.Created,
			"updated":           t.Updated,
		}
		if t.AssignedTo > 0 {
			out["assigned"] = a.Ref(t.AssignedTo)
		}
		return out
	}

	msgView := func(m TicketMsg) map[string]any {
		return map[string]any{
			"id":          m.ID,
			"user":        a.Ref(m.IDUser),
			"raw":         m.Raw,
			"html":        a.Text.Render(m.Raw),
			"is_staff":    m.IsStaff,
			"is_internal": m.IsInternal,
			"time":        m.Created,
		}
	}

	// ── Пользователь: список своих тикетов
	a.GET("/api/support/tickets", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		rows := ticketsT.By("user", i(me.ID))
		sort.Slice(rows, func(x, y int) bool { return rows[x].Updated > rows[y].Updated })
		items := make([]map[string]any, 0, len(rows))
		for _, t := range rows {
			items = append(items, ticketView(t))
		}
		return c.JSON(map[string]any{"items": items, "is_staff": isStaff(a, me)})
	}, core.Auth)

	// ── Пользователь: создать новый тикет (всегда поступает сначала в 1-ю линию — Техподдержку)
	a.POST("/api/support/tickets", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		var in struct {
			Subject  string `json:"subject"`
			Category string `json:"category"`
			Text     string `json:"text"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		subj := strings.TrimSpace(in.Subject)
		txt := strings.TrimSpace(in.Text)
		if subj == "" || utf8.RuneCountInString(subj) > 120 {
			return core.ErrBad("Укажите тему обращения (до 120 символов)")
		}
		if txt == "" || utf8.RuneCountInString(txt) > 4000 {
			return core.ErrBad("Опишите проблему (от 1 до 4000 символов)")
		}
		cat := in.Category
		switch cat {
		case "general", "bug", "account", "payment", "report":
		default:
			cat = "general"
		}
		now := core.Now()
		t := Ticket{
			IDUser:      me.ID,
			Subject:     subj,
			Category:    cat,
			Status:      "open",
			TargetGroup: defaultSupportGroupID,
			Created:     now,
			Updated:     now,
		}
		tid := ticketsT.Insert(&t)
		t.ID = tid
		msgsT.Insert(&TicketMsg{
			IDTicket: tid,
			IDUser:   me.ID,
			Raw:      txt,
			IsStaff:  false,
			Created:  now,
		})
		return c.JSON(map[string]any{"ok": true, "ticket": ticketView(t)})
	}, core.Auth)

	// ── Просмотр тикета (автор или сотрудник отдела / старшая администрация)
	a.GET("/api/support/tickets/{id}", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		tid := c.PathInt("id")
		t, ok := ticketsT.Get(tid)
		if !ok {
			return core.ErrNotFound("Тикет не найден")
		}
		staffAccess := canHandleTicket(a, me, t)
		if t.IDUser != me.ID && !staffAccess {
			return core.ErrForbidden("Нет доступа к этому обращению")
		}
		mrows := msgsT.By("ticket", i(tid))
		sort.Slice(mrows, func(x, y int) bool { return mrows[x].Created < mrows[y].Created })
		msgs := make([]map[string]any, 0, len(mrows))
		for _, m := range mrows {
			if m.IsInternal && !staffAccess {
				continue
			}
			msgs = append(msgs, msgView(m))
		}
		res := map[string]any{
			"ticket":   ticketView(t),
			"messages": msgs,
			"is_staff": staffAccess,
		}
		if staffAccess {
			res["departments"] = staffDepartments()
		}
		return c.JSON(res)
	}, core.Auth)

	// ── Ответ в тикете (обычный ответ или внутренняя заметка только для персонала)
	a.POST("/api/support/tickets/{id}/reply", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		tid := c.PathInt("id")
		t, ok := ticketsT.Get(tid)
		if !ok {
			return core.ErrNotFound("Тикет не найден")
		}
		staffAccess := canHandleTicket(a, me, t)
		if t.IDUser != me.ID && !staffAccess {
			return core.ErrForbidden("Нет доступа к этому обращению")
		}
		if t.Status == "closed" && !staffAccess {
			return core.ErrBad("Тикет закрыт. Создайте новое обращение.")
		}
		var in struct {
			Text     string `json:"text"`
			Internal bool   `json:"internal"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		txt := strings.TrimSpace(in.Text)
		if txt == "" || utf8.RuneCountInString(txt) > 4000 {
			return core.ErrBad("Текст ответа от 1 до 4000 символов")
		}
		isInternal := in.Internal && staffAccess
		asStaff := staffAccess && (t.IDUser != me.ID || isInternal)
		now := core.Now()
		m := TicketMsg{
			IDTicket:   tid,
			IDUser:     me.ID,
			Raw:        txt,
			IsStaff:    asStaff,
			IsInternal: isInternal,
			Created:    now,
		}
		mid := msgsT.Insert(&m)
		m.ID = mid

		nextStatus := t.Status
		if !isInternal {
			if asStaff {
				nextStatus = "answered"
			} else {
				nextStatus = "open"
			}
		}
		ticketsT.Update(tid, func(x *Ticket) {
			x.Status = nextStatus
			x.Updated = now
			if asStaff {
				x.AssignedTo = me.ID
			}
		})
		if asStaff && !isInternal {
			a.Notify(me.ID, t.IDUser, "support_reply", tid, false)
		}
		return c.JSON(map[string]any{"ok": true, "msg": msgView(m), "status": nextStatus})
	}, core.Auth)

	// ── Передать (эскалировать) тикет в другой отдел (Техподдержка → Модератор раздела → Старшая администрация)
	a.POST("/api/support/tickets/{id}/transfer", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		tid := c.PathInt("id")
		t, ok := ticketsT.Get(tid)
		if !ok {
			return core.ErrNotFound("Тикет не найден")
		}
		if !canHandleTicket(a, me, t) {
			return core.ErrForbidden("Нет прав на передачу этого тикета")
		}
		var in struct {
			TargetGroup int64  `json:"target_group"`
			Note        string `json:"note"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		dstGroup, ok := a.T.Groups.Get(in.TargetGroup)
		if !ok || dstGroup.Level < 1 {
			return core.ErrBad("Выберите корректный отдел персонала")
		}
		if ticketGroupID(t) == dstGroup.ID {
			return core.ErrBad("Тикет уже находится в этом отделе")
		}
		oldName := groupName(ticketGroupID(t))
		note := strings.TrimSpace(in.Note)
		if utf8.RuneCountInString(note) > 1000 {
			note = string([]rune(note)[:1000])
		}

		now := core.Now()
		ticketsT.Update(tid, func(x *Ticket) {
			x.TargetGroup = dstGroup.ID
			x.AssignedTo = 0
			x.Status = "open"
			x.Updated = now
		})

		logTxt := "[b]🔀 Тикет передан:[/b] " + oldName + " → [b]" + dstGroup.Name + "[/b]"
		if note != "" {
			logTxt += "\n[i]Комментарий для отдела:[/i] " + note
		}
		msgsT.Insert(&TicketMsg{
			IDTicket:   tid,
			IDUser:     me.ID,
			Raw:        logTxt,
			IsStaff:    true,
			IsInternal: true,
			Created:    now,
		})

		// Уведомляем сотрудников целевого отдела (до 20 чел.)
		notified := 0
		for _, u := range a.T.Users.By("group", i(dstGroup.ID)) {
			if u.ID == me.ID || u.Activation != "" {
				continue
			}
			a.Notify(me.ID, u.ID, "support_transfer", tid, false)
			notified++
			if notified >= 20 {
				break
			}
		}
		a.AdminLog(me.ID, "Техподдержка", "Передача тикета", "#"+i(tid)+" → "+dstGroup.Name)
		return c.JSON(map[string]any{"ok": true, "target_group": dstGroup.ID, "target_group_name": dstGroup.Name})
	}, core.Auth)

	// ── Сменить статус тикета (пользователь может закрыть свой; сотрудник — любой статус)
	a.POST("/api/support/tickets/{id}/status", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		tid := c.PathInt("id")
		t, ok := ticketsT.Get(tid)
		if !ok {
			return core.ErrNotFound("Тикет не найден")
		}
		staffAccess := canHandleTicket(a, me, t)
		if t.IDUser != me.ID && !staffAccess {
			return core.ErrForbidden("Нет доступа")
		}
		var in struct {
			Status string `json:"status"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		if !staffAccess && in.Status != "closed" {
			return core.ErrForbidden("Пользователь может только закрыть тикет")
		}
		if in.Status != "open" && in.Status != "answered" && in.Status != "closed" {
			return core.ErrBad("Некорректный статус")
		}
		ticketsT.Update(tid, func(x *Ticket) {
			x.Status = in.Status
			x.Updated = core.Now()
			if staffAccess && x.AssignedTo == 0 {
				x.AssignedTo = me.ID
			}
		})
		return c.OK()
	}, core.Auth)

	// ── Очередь тикетов для сотрудников (учитывает отдел сотрудника и права старшей администрации)
	a.GET("/api/admin/support/tickets", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if !isStaff(a, me) {
			return core.ErrForbidden("Доступ только для сотрудников техподдержки и персонала")
		}
		status := c.Q("status")
		scope := c.Q("scope") // mine | all
		senior := isSeniorAdmin(me)
		if !senior {
			scope = "mine"
		} else if scope == "" {
			scope = "all"
		}

		all := ticketsT.All()
		var cntOpen, cntAns, cntClosed, cntTotal int
		var filtered []Ticket
		for _, t := range all {
			if scope == "mine" {
				if senior {
					if ticketGroupID(t) != me.GroupAccess && t.AssignedTo != me.ID {
						continue
					}
				} else if !canHandleTicket(a, me, t) {
					continue
				}
			}
			cntTotal++
			switch t.Status {
			case "open":
				cntOpen++
			case "answered":
				cntAns++
			case "closed":
				cntClosed++
			}
			if status == "" || status == "all" || t.Status == status {
				filtered = append(filtered, t)
			}
		}
		sort.Slice(filtered, func(x, y int) bool { return filtered[x].Updated > filtered[y].Updated })
		if len(filtered) > 100 {
			filtered = filtered[:100]
		}
		items := make([]map[string]any, 0, len(filtered))
		for _, t := range filtered {
			items = append(items, ticketView(t))
		}
		return c.JSON(map[string]any{
			"items":          items,
			"is_senior":      senior,
			"scope":          scope,
			"my_department":  groupName(me.GroupAccess),
			"counts": map[string]int{
				"open":     cntOpen,
				"answered": cntAns,
				"closed":   cntClosed,
				"all":      cntTotal,
			},
		})
	}, core.Auth)
}
