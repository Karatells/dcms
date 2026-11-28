package admin

import (
	"sort"
	"strings"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// Promo — промокод на монеты, баллы или дни VIP-подписки.
type Promo struct {
	store.Base
	Code      string `json:"code"`      // UPPERCASE
	Kind      string `json:"kind"`      // money | balls | vip_days
	Value     int64  `json:"value"`     // сумма или кол-во дней
	MaxUses   int64  `json:"max_uses"`  // 0 = безлимит
	UsedCount int64  `json:"used_count"`
	ExpiresAt int64  `json:"expires_at"` // 0 = бессрочно
	Note      string `json:"note"`
	CreatedBy int64  `json:"created_by"`
	Created   int64  `json:"created"`
}

// PromoUse — запись об активации промокода пользователем.
type PromoUse struct {
	store.Base
	IDPromo int64 `json:"id_promo"`
	IDUser  int64 `json:"id_user"`
	Time    int64 `json:"time"`
}

func registerPromos(a *core.App) {
	promosT := store.NewTable[Promo](a.DB, "promos").
		Index("code", func(p *Promo) string { return p.Code })
	usesT := store.NewTable[PromoUse](a.DB, "promo_uses").
		Index("promo", func(u *PromoUse) string { return store.I(u.IDPromo) }).
		Index("pair", func(u *PromoUse) string { return store.Key(u.IDPromo, u.IDUser) })

	a.OnUserDelete(func(uid int64) {
		usesT.DeleteWhere(func(u *PromoUse) bool { return u.IDUser == uid })
	})

	// ── Админ: список промокодов
	a.GET("/api/admin/promos", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 3 && !c.Can("adm_set_sys") {
			return core.ErrForbidden()
		}
		rows := promosT.All()
		sort.Slice(rows, func(i, j int) bool { return rows[i].Created > rows[j].Created })
		items := make([]map[string]any, 0, len(rows))
		for _, p := range rows {
			items = append(items, map[string]any{
				"id":         p.ID,
				"code":       p.Code,
				"kind":       p.Kind,
				"value":      p.Value,
				"max_uses":   p.MaxUses,
				"used_count": p.UsedCount,
				"expires_at": p.ExpiresAt,
				"note":       p.Note,
				"created":    p.Created,
				"author":     a.Ref(p.CreatedBy),
			})
		}
		return c.JSON(map[string]any{"items": items})
	}, core.Auth)

	// ── Админ: создать промокод
	a.POST("/api/admin/promos", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 3 && !c.Can("adm_set_sys") {
			return core.ErrForbidden()
		}
		var in struct {
			Code    string `json:"code"`
			Kind    string `json:"kind"`
			Value   int64  `json:"value"`
			MaxUses int64  `json:"max_uses"`
			DaysTTL int64  `json:"days_ttl"`
			Note    string `json:"note"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		code := strings.ToUpper(strings.TrimSpace(in.Code))
		if code == "" || utf8.RuneCountInString(code) < 3 || utf8.RuneCountInString(code) > 32 {
			return core.ErrBad("Код должен быть от 3 до 32 символов")
		}
		if _, dup := promosT.OneBy("code", code); dup {
			return core.ErrBad("Такой промокод уже существует")
		}
		if in.Kind != "money" && in.Kind != "balls" && in.Kind != "vip_days" {
			return core.ErrBad("Некорректный тип награды")
		}
		if in.Value <= 0 {
			return core.ErrBad("Укажите размер награды больше нуля")
		}
		var exp int64
		if in.DaysTTL > 0 {
			exp = core.Now() + in.DaysTTL*86400
		}
		p := Promo{
			Code:      code,
			Kind:      in.Kind,
			Value:     in.Value,
			MaxUses:   max(0, in.MaxUses),
			ExpiresAt: exp,
			Note:      strings.TrimSpace(in.Note),
			CreatedBy: me.ID,
			Created:   core.Now(),
		}
		promosT.Insert(&p)
		a.AdminLog(me.ID, "Промокоды", "Создание", code)
		return c.JSON(map[string]any{"ok": true, "promo": p})
	}, core.Auth)

	// ── Админ: удалить промокод
	a.DELETE("/api/admin/promos/{id}", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 3 && !c.Can("adm_set_sys") {
			return core.ErrForbidden()
		}
		id := c.PathInt("id")
		p, ok := promosT.Get(id)
		if !ok {
			return core.ErrNotFound("Промокод не найден")
		}
		promosT.Delete(id)
		usesT.DeleteBy("promo", store.I(id))
		a.AdminLog(me.ID, "Промокоды", "Удаление", p.Code)
		return c.OK()
	}, core.Auth)

	// ── Пользователь: активировать промокод
	a.POST("/api/promos/redeem", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		var in struct {
			Code string `json:"code"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		code := strings.ToUpper(strings.TrimSpace(in.Code))
		p, ok := promosT.OneBy("code", code)
		if !ok {
			return core.ErrBad("Промокод не найден")
		}
		now := core.Now()
		if p.ExpiresAt > 0 && p.ExpiresAt < now {
			return core.ErrBad("Срок действия промокода истёк")
		}
		if p.MaxUses > 0 && p.UsedCount >= p.MaxUses {
			return core.ErrBad("Лимит активаций этого промокода исчерпан")
		}
		if _, used := usesT.OneBy("pair", store.Key(p.ID, me.ID)); used {
			return core.ErrBad("Вы уже активировали этот промокод")
		}

		usesT.Insert(&PromoUse{IDPromo: p.ID, IDUser: me.ID, Time: now})
		promosT.Update(p.ID, func(x *Promo) { x.UsedCount++ })

		var rewardText string
		switch p.Kind {
		case "money":
			a.T.Users.Update(me.ID, func(u *model.User) { u.Money += p.Value })
			rewardText = "+" + store.I(p.Value) + " " + a.Cfg.Str("money_name")
		case "balls":
			a.T.Users.Update(me.ID, func(u *model.User) { u.Balls += p.Value })
			rewardText = "+" + store.I(p.Value) + " баллов"
		case "vip_days":
			a.T.Users.Update(me.ID, func(u *model.User) {
				base := now
				if u.VIPUntil > base {
					base = u.VIPUntil
				}
				u.VIPUntil = base + p.Value*86400
			})
			rewardText = "+" + store.I(p.Value) + " дн. VIP-подписки"
		}
		return c.JSON(map[string]any{"ok": true, "reward": rewardText, "kind": p.Kind, "value": p.Value})
	}, core.Auth)
}
