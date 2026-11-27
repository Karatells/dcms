// Package easter — система скрытых пасхалок разной сложности с одноразовыми наградами в баллах.
package easter

import (
	"encoding/json"
	"net/http"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// EasterFound — запись о найденной пользователем пасхалке.
type EasterFound struct {
	store.Base
	IDUser  int64  `json:"id_user"`
	Code    string `json:"code"`
	Created int64  `json:"created"`
}

type secretDef struct {
	Title  string
	Tier   string // easy | medium | hard | legendary
	Reward int64
}

var secrets = map[string]secretDef{
	"logo_tap":        {Title: "Семь раз кликни", Tier: "easy", Reward: 15},
	"secret_search":   {Title: "Ответ на главный вопрос (42)", Tier: "easy", Reward: 20},
	"konami":          {Title: "Код Конами (Матрица)", Tier: "medium", Reward: 30},
	"theme_disco":     {Title: "Повелитель света и тьмы", Tier: "medium", Reward: 30},
	"devtools_console":{Title: "Призрак в консоли", Tier: "hard", Reward: 50},
	"teapot_418":      {Title: "Ошибка 418: Я — чайник", Tier: "hard", Reward: 50},
	"terminal_secret": {Title: "Режим Бога (IDDQD Терминал)", Tier: "legendary", Reward: 100},
}

func Register(a *core.App) {
	foundT := store.NewTable[EasterFound](a.DB, "easter_found").
		Index("user", func(x *EasterFound) string { return store.I(x.IDUser) })

	a.OnUserDelete(func(uid int64) {
		foundT.DeleteBy("user", store.I(uid))
	})

	// Настоящий RFC 2324 HTTP 418 I'm a teapot!
	a.Route("GET /api/coffee", func(c *core.Ctx) error {
		c.W.Header().Set("Content-Type", "application/json; charset=utf-8")
		c.W.Header().Set("X-Easter-Hint", "Попробуй открыть /418 в браузере или набрать iddqd на любой странице")
		c.W.WriteHeader(http.StatusTeapot)
		_ = json.NewEncoder(c.W).Encode(map[string]any{
			"status":  418,
			"error":   "I'm a teapot",
			"message": "Этот сервер отказывается варить кофе, потому что он — чайник ☕",
			"hint":    "Загляни на страницу /418",
		})
		return nil
	})

	// Статус найденных пасхалок текущего пользователя
	a.GET("/api/easter/status", func(c *core.Ctx) error {
		me := c.User()
		if me == nil {
			return c.JSON(map[string]any{"found": []map[string]any{}, "count": 0, "total": len(secrets)})
		}
		rows := foundT.By("user", store.I(me.ID))
		list := make([]map[string]any, 0, len(rows))
		for _, r := range rows {
			def, ok := secrets[r.Code]
			if !ok {
				continue
			}
			list = append(list, map[string]any{
				"code":    r.Code,
				"title":   def.Title,
				"tier":    def.Tier,
				"reward":  def.Reward,
				"created": r.Created,
			})
		}
		return c.JSON(map[string]any{
			"found": list,
			"count": len(list),
			"total": len(secrets),
		})
	})

	// Забрать награду за найденную пасхалку (один раз на пользователя)
	a.POST("/api/easter/claim", func(c *core.Ctx) error {
		var in struct {
			Code string `json:"code"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		def, ok := secrets[in.Code]
		if !ok {
			return core.ErrBad("Неизвестный секрет")
		}
		me := c.User()
		if me == nil {
			return c.JSON(map[string]any{
				"ok":          true,
				"guest":       true,
				"newly_found": false,
				"title":       def.Title,
				"tier":        def.Tier,
				"reward":      def.Reward,
				"total":       len(secrets),
			})
		}

		rows := foundT.By("user", store.I(me.ID))
		already := false
		for _, r := range rows {
			if r.Code == in.Code {
				already = true
				break
			}
		}

		count := len(rows)
		if !already {
			rec := EasterFound{IDUser: me.ID, Code: in.Code, Created: core.Now()}
			foundT.Insert(&rec)
			count++
			a.T.Users.Update(me.ID, func(u *model.User) { u.Balls += def.Reward })
		}

		return c.JSON(map[string]any{
			"ok":          true,
			"newly_found": !already,
			"title":       def.Title,
			"tier":        def.Tier,
			"reward":      def.Reward,
			"count":       count,
			"total":       len(secrets),
		})
	})
}
