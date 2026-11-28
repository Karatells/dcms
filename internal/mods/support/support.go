// Package support — система тикетов техподдержки (/support и /admin/support).
// Пользователи создают обращения, а сотрудники с правом support_tickets отвечают и управляют статусами.
package support

import (
	"sort"
	"strings"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// Ticket — обращение пользователя в техподдержку.
type Ticket struct {
	store.Base
	IDUser     int64  `json:"id_user"`
	Subject    string `json:"subject"`
	Category   string `json:"category"`    // general | bug | account | payment | report
	Status     string `json:"status"`      // open | answered | closed
	AssignedTo int64  `json:"assigned_to"` // ID сотрудника техподдержки
	Created    int64  `json:"created"`
	Updated    int64  `json:"updated"`
}

// TicketMsg — сообщение внутри тикета.
type TicketMsg struct {
	store.Base
	IDTicket int64  `json:"id_ticket"`
	IDUser   int64  `json:"id_user"`
	Raw      string `json:"raw"`
	IsStaff  bool   `json:"is_staff"`
	Created  int64  `json:"created"`
}

var (
	ticketsT *store.Table[Ticket, *Ticket]
	msgsT    *store.Table[TicketMsg, *TicketMsg]
)

func i(n int64) string { return store.I(n) }

func isSupportStaff(c *core.Ctx) bool {
	u := c.User()
	if u == nil {
		return false
	}
	return u.Level >= 2 || c.Can("support_tickets")
}

func Register(a *core.App) {
	ticketsT = store.NewTable[Ticket](a.DB, "support_tickets").
		Index("user", func(t *Ticket) string { return i(t.IDUser) }).
		Index("status", func(t *Ticket) string { return t.Status })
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
		if u == nil || (u.Level < 2 && !a.Can(u.ID, "support_tickets")) {
			return ""
		}
		n := ticketsT.CountBy("status", "open")
		if n == 0 {
			return ""
		}
		return i(int64(n))
	})

	ticketView := func(t Ticket) map[string]any {
		mc := msgsT.CountBy("ticket", i(t.ID))
		out := map[string]any{
			"id":       t.ID,
			"user":     a.Ref(t.IDUser),
			"subject":  t.Subject,
			"category": t.Category,
			"status":   t.Status,
			"messages": mc,
			"created":  t.Created,
			"updated":  t.Updated,
		}
		if t.AssignedTo > 0 {
			out["assigned"] = a.Ref(t.AssignedTo)
		}
		return out
	}

	msgView := func(m TicketMsg) map[string]any {
		return map[string]any{
			"id":       m.ID,
			"user":     a.Ref(m.IDUser),
			"raw":      m.Raw,
			"html":     a.Text.Render(m.Raw),
			"is_staff": m.IsStaff,
			"time":     m.Created,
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
		return c.JSON(map[string]any{"items": items, "is_staff": isSupportStaff(c)})
	}, core.Auth)

	// ── Пользователь: создать новый тикет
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
			IDUser:   me.ID,
			Subject:  subj,
			Category: cat,
			Status:   "open",
			Created:  now,
			Updated:  now,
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

	// ── Просмотр тикета (автор или сотрудник техподдержки)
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
		staff := isSupportStaff(c)
		if t.IDUser != me.ID && !staff {
			return core.ErrForbidden("Нет доступа к этому обращению")
		}
		mrows := msgsT.By("ticket", i(tid))
		sort.Slice(mrows, func(x, y int) bool { return mrows[x].Created < mrows[y].Created })
		msgs := make([]map[string]any, 0, len(mrows))
		for _, m := range mrows {
			msgs = append(msgs, msgView(m))
		}
		return c.JSON(map[string]any{
			"ticket":   ticketView(t),
			"messages": msgs,
			"is_staff": staff,
		})
	}, core.Auth)

	// ── Ответ в тикете (от пользователя или сотрудника техподдержки)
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
		staff := isSupportStaff(c)
		if t.IDUser != me.ID && !staff {
			return core.ErrForbidden("Нет доступа к этому обращению")
		}
		if t.Status == "closed" && !staff {
			return core.ErrBad("Тикет закрыт. Создайте новое обращение.")
		}
		var in struct {
			Text string `json:"text"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		txt := strings.TrimSpace(in.Text)
		if txt == "" || utf8.RuneCountInString(txt) > 4000 {
			return core.ErrBad("Текст ответа от 1 до 4000 символов")
		}
		asStaff := staff && t.IDUser != me.ID
		now := core.Now()
		m := TicketMsg{
			IDTicket: tid,
			IDUser:   me.ID,
			Raw:      txt,
			IsStaff:  asStaff,
			Created:  now,
		}
		mid := msgsT.Insert(&m)
		m.ID = mid

		nextStatus := "open"
		if asStaff {
			nextStatus = "answered"
		}
		ticketsT.Update(tid, func(x *Ticket) {
			x.Status = nextStatus
			x.Updated = now
			if asStaff {
				x.AssignedTo = me.ID
			}
		})
		if asStaff {
			a.Notify(me.ID, t.IDUser, "support_reply", tid, false)
		}
		return c.JSON(map[string]any{"ok": true, "msg": msgView(m), "status": nextStatus})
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
		staff := isSupportStaff(c)
		if t.IDUser != me.ID && !staff {
			return core.ErrForbidden("Нет доступа")
		}
		var in struct {
			Status string `json:"status"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		if !staff && in.Status != "closed" {
			return core.ErrForbidden("Пользователь может только закрыть тикет")
		}
		if in.Status != "open" && in.Status != "answered" && in.Status != "closed" {
			return core.ErrBad("Некорректный статус")
		}
		ticketsT.Update(tid, func(x *Ticket) {
			x.Status = in.Status
			x.Updated = core.Now()
			if staff && x.AssignedTo == 0 {
				x.AssignedTo = me.ID
			}
		})
		return c.OK()
	}, core.Auth)

	// ── Сотрудники техподдержки: очередь всех тикетов
	a.GET("/api/admin/support/tickets", func(c *core.Ctx) error {
		if _, err := c.Need(); err != nil {
			return err
		}
		if !isSupportStaff(c) {
			return core.ErrForbidden("Доступ только для сотрудников техподдержки")
		}
		status := c.Q("status")
		all := ticketsT.All()
		var cntOpen, cntAns, cntClosed int
		var filtered []Ticket
		for _, t := range all {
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
			"items": items,
			"counts": map[string]int{
				"open":     cntOpen,
				"answered": cntAns,
				"closed":   cntClosed,
				"all":      len(all),
			},
		})
	}, core.Auth)
}
