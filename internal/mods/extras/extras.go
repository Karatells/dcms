// Package extras — закладки, лидеры, магазин услуг (деньги), подарки, знакомства.
package extras

import (
	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

type Lider struct {
	store.Base
	IDUser int64  `json:"id_user"`
	Stav   int64  `json:"stav"`
	Msg    string `json:"msg"`
	Time   int64  `json:"time"`   // до какого времени активен
	TimeP  int64  `json:"time_p"` // когда куплен
}
type Card struct {
	store.Base
	IDUser int64  `json:"id_user"`
	Number string `json:"number"`
}
type MoneyTx struct {
	store.Base
	IDUser   int64  `json:"id_user"`
	PeerID   int64  `json:"peer_id"`
	Kind     string `json:"kind"`     // transfer_in | transfer_out | exchange | service
	Amount   int64  `json:"amount"`   // >0 приход, <0 расход
	Currency string `json:"currency"` // coins | balls
	Title    string `json:"title"`
	Note     string `json:"note"`
	Created  int64  `json:"created"`
}

var (
	liders  *store.Table[Lider, *Lider]
	cards   *store.Table[Card, *Card]
	moneyTx *store.Table[MoneyTx, *MoneyTx]
)

func logTx(uid, peerID int64, kind string, amount int64, currency, title, note string) {
	if moneyTx == nil || uid == 0 {
		return
	}
	if currency == "" {
		currency = "coins"
	}
	moneyTx.Insert(&MoneyTx{
		IDUser:   uid,
		PeerID:   peerID,
		Kind:     kind,
		Amount:   amount,
		Currency: currency,
		Title:    title,
		Note:     note,
		Created:  core.Now(),
	})
}

// RecordTx записывает финансовую операцию в историю DCMS Банка из других модулей.
func RecordTx(uid, peerID int64, kind string, amount int64, currency, title, note string) {
	logTx(uid, peerID, kind, amount, currency, title, note)
}

func i(n int64) string { return store.I(n) }

func init() {
	core.Defaults["money_name"] = "монет"
}

// spend списывает валюту, если хватает.
func spend(a *core.App, uid, n int64) bool {
	ok := false
	a.T.Users.Update(uid, func(u *model.User) {
		if u.Money >= n {
			u.Money -= n
			ok = true
		}
	})
	return ok
}

func Register(a *core.App) {
	liders = store.NewTable[Lider](a.DB, "liders").Index("user", func(l *Lider) string { return i(l.IDUser) })
	cards = store.NewTable[Card](a.DB, "user_cards").Index("user", func(c *Card) string { return i(c.IDUser) }).Index("num", func(c *Card) string { return c.Number })
	moneyTx = store.NewTable[MoneyTx](a.DB, "money_tx").Index("user", func(t *MoneyTx) string { return i(t.IDUser) })
	registerBookmarks(a)
	registerMoney(a)
	registerGifts(a)
	registerLove(a)
	a.OnUserDelete(func(uid int64) {
		liders.DeleteBy("user", i(uid))
		cards.DeleteBy("user", i(uid))
		moneyTx.DeleteBy("user", i(uid))
		a.T.Bookmarks.DeleteWhere(func(b *model.Bookmarks) bool { return b.IDUser == uid || (b.Type == "people" && b.IDObject == uid) })
	})
}
