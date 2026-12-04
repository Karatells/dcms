// Package contests — встроенный модуль «Конкурсы и Розыгрыши».
// Два направления:
//  1. Конкурсы от администрации (admin_vote): пользователи загружают работы/фото,
//     сообщество голосует, призы выдаются системой без списания с админа.
//  2. Розыгрыши от пользователей (user_giveaway): условия вступления в сообщества-спонсоры
//     и/или подписки на пользователей, эскроу призового фонда (монеты / баллы / VIP) с возвратом
//     неизрасходованного остатка, таймер и криптографически честная онлайн-рулетка (crypto/rand + SHA-256 Proof).
package contests

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/mods/extras"
	"dcms/internal/mods/groups"
	"dcms/internal/store"
)

const (
	KindAdminVote    = "admin_vote"
	KindUserGiveaway = "user_giveaway"

	StatusActive    = "active"
	StatusFinished  = "finished"
	StatusCancelled = "cancelled"

	PrizeMoney = "money"
	PrizeBalls = "balls"
	PrizeVIP   = "vip"
)

type Contest struct {
	store.Base
	Kind           string `json:"kind"` // admin_vote | user_giveaway
	Title          string `json:"title"`
	Description    string `json:"description"`
	CoverFile      string `json:"cover_file"`
	CreatorID      int64  `json:"creator_id"`
	IsOfficial     bool   `json:"is_official"`
	PrizeType      string `json:"prize_type"`   // money | balls | vip
	PrizeAmount    int64  `json:"prize_amount"` // на 1 победителя (монеты / баллы / дни VIP)
	WinnersCount   int    `json:"winners_count"`
	EscrowPaid     int64  `json:"escrow_paid"`
	EscrowCurrency string `json:"escrow_currency"` // coins | balls | ""
	ReqGroupsJSON  string `json:"req_groups_json"`
	ReqUsersJSON   string `json:"req_users_json"`
	AllowPhoto     bool   `json:"allow_photo"`
	CreatedAt      int64  `json:"created_at"`
	EndsAt         int64  `json:"ends_at"`
	FinishedAt     int64  `json:"finished_at"`
	Status         string `json:"status"` // active | finished | cancelled
	WinnersJSON    string `json:"winners_json"`
	Seed           string `json:"seed"`
	ProofHash      string `json:"proof_hash"`
	DrawOrderJSON  string `json:"draw_order_json"` // ID участников в момент розыгрыша (для повтора рулетки)
}

type ContestEntry struct {
	store.Base
	ContestID int64  `json:"contest_id"`
	UserID    int64  `json:"user_id"`
	Text      string `json:"text"`
	PhotoFile string `json:"photo_file"`
	Votes     int    `json:"votes"`
	CreatedAt int64  `json:"created_at"`
}

type ContestVote struct {
	store.Base
	ContestID int64 `json:"contest_id"`
	EntryID   int64 `json:"entry_id"`
	UserID    int64 `json:"user_id"`
	CreatedAt int64 `json:"created_at"`
}

type WinnerRec struct {
	Place     int           `json:"place"`
	UserID    int64         `json:"uid"`
	User      model.UserRef `json:"user"`
	EntryID   int64         `json:"entry_id,omitempty"`
	Votes     int           `json:"votes,omitempty"`
	PrizeText string        `json:"prize_text"`
}

var (
	contestsT *store.Table[Contest, *Contest]
	entriesT  *store.Table[ContestEntry, *ContestEntry]
	votesT    *store.Table[ContestVote, *ContestVote]
	drawMu    sync.Mutex
)

func i(n int64) string { return store.I(n) }

func parseIDs(raw string) []int64 {
	var ids []int64
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	_ = json.Unmarshal([]byte(raw), &ids)
	seen := map[int64]bool{}
	var out []int64
	for _, id := range ids {
		if id > 0 && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

func marshalJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// vipCostPerWinner возвращает стоимость VIP на указанное число дней в монетах.
func vipCostPerWinner(a *core.App, days int64) int64 {
	monthPrice := int64(a.Cfg.Int("vip_price_month"))
	if monthPrice <= 0 {
		monthPrice = 50
	}
	// Округление вверх: ceil(monthPrice * days / 30), минимум 2 монеты за день
	cost := (monthPrice*days + 29) / 30
	if cost < days*2 {
		cost = days * 2
	}
	return cost
}

func prizeLabel(a *core.App, pType string, amount int64) string {
	moneyName := a.Cfg.Str("money_name")
	if moneyName == "" {
		moneyName = "монет"
	}
	switch pType {
	case PrizeMoney:
		return fmt.Sprintf("%d %s", amount, moneyName)
	case PrizeBalls:
		return fmt.Sprintf("%d баллов", amount)
	case PrizeVIP:
		return fmt.Sprintf("VIP на %d дн.", amount)
	default:
		return fmt.Sprintf("%d", amount)
	}
}

func cryptoRandInt(n int) int {
	if n <= 1 {
		return 0
	}
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0
	}
	return int(v.Int64())
}

func cryptoSeedHex() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func isFollowingUser(a *core.App, meID, sponsorUID int64) bool {
	if meID <= 0 || sponsorUID <= 0 {
		return false
	}
	if meID == sponsorUID {
		return true
	}
	if _, ok := a.T.Friends.OneBy("pair", store.Key(meID, sponsorUID)); ok {
		return true
	}
	// Заявка в друзья (подписка) также засчитывается мгновенно
	for _, r := range a.T.FriendReqs.By("user", i(meID)) {
		if r.To == sponsorUID {
			return true
		}
	}
	return false
}

func canAdminContest(c *core.Ctx, u *model.User) bool {
	if u == nil {
		return false
	}
	return u.Level >= 3 || c.Can("adm_panel_show") || c.Can("adm_set_sys")
}

func saveContestImage(a *core.App, up *core.Upload, prefix string) (string, error) {
	if up == nil {
		return "", nil
	}
	if !up.IsImage() {
		return "", core.ErrBad("Допустимы только изображения (JPG, PNG, GIF, WebP)")
	}
	data, ext, err := core.Thumb(up.Data, 1600, 1600, false)
	if err != nil {
		data = up.Data
		ext = up.Ext
	}
	if ext == "" {
		ext = "jpg"
	}
	name := fmt.Sprintf("%s_%d_%s.%s", prefix, core.Now(), cryptoSeedHex()[:8], ext)
	dir := filepath.Join(a.DataDir, "contests")
	_ = os.MkdirAll(dir, 0o755)
	if err := core.WriteFile(filepath.Join(dir, name), data); err != nil {
		return "", core.Err(500, "Не удалось сохранить изображение")
	}
	return name, nil
}

// grantPrize начисляет приз победителю и записывает транзакцию в DCMS Банк.
func grantPrize(a *core.App, ct Contest, winnerUID int64, place int) {
	pText := prizeLabel(a, ct.PrizeType, ct.PrizeAmount)
	note := fmt.Sprintf("Конкурс #%d «%s» (%d место)", ct.ID, ct.Title, place)
	now := core.Now()
	switch ct.PrizeType {
	case PrizeMoney:
		a.T.Users.Update(winnerUID, func(u *model.User) {
			u.Money += ct.PrizeAmount
		})
		extras.RecordTx(winnerUID, ct.CreatorID, "contest", ct.PrizeAmount, "coins", "Приз в конкурсе: "+pText, note)
	case PrizeBalls:
		a.T.Users.Update(winnerUID, func(u *model.User) {
			u.Balls += ct.PrizeAmount
		})
		extras.RecordTx(winnerUID, ct.CreatorID, "contest", ct.PrizeAmount, "balls", "Приз в конкурсе: "+pText, note)
	case PrizeVIP:
		addSec := ct.PrizeAmount * 86400
		a.T.Users.Update(winnerUID, func(u *model.User) {
			base := now
			if u.VIPUntil > base {
				base = u.VIPUntil
			}
			u.VIPUntil = base + addSec
			if u.VIPBadge == "" {
				u.VIPBadge = "👑"
			}
		})
	}
	a.Notify(ct.CreatorID, winnerUID, "contest_win", ct.ID, false)
}

// refundEscrow возвращает неизрасходованный эскроу создателю розыгрыша.
func refundEscrow(a *core.App, ct Contest, refundAmount int64, reason string) {
	if refundAmount <= 0 || ct.CreatorID <= 0 || ct.IsOfficial {
		return
	}
	note := fmt.Sprintf("Возврат по розыгрышу #%d «%s» (%s)", ct.ID, ct.Title, reason)
	switch ct.EscrowCurrency {
	case "coins":
		a.T.Users.Update(ct.CreatorID, func(u *model.User) { u.Money += refundAmount })
		extras.RecordTx(ct.CreatorID, 0, "contest_refund", refundAmount, "coins", "Возврат эскроу розыгрыша", note)
	case "balls":
		a.T.Users.Update(ct.CreatorID, func(u *model.User) { u.Balls += refundAmount })
		extras.RecordTx(ct.CreatorID, 0, "contest_refund", refundAmount, "balls", "Возврат эскроу розыгрыша", note)
	}
}

// finalizeContest проводит честный розыгрыш / подсчёт голосов, выдаёт призы и публикует SSE.
func finalizeContest(a *core.App, cid int64) (Contest, bool) {
	drawMu.Lock()
	defer drawMu.Unlock()

	ct, ok := contestsT.Get(cid)
	if !ok || ct.Status != StatusActive {
		return ct, false
	}

	entries := entriesT.By("contest", i(ct.ID))
	sort.Slice(entries, func(x, y int) bool { return entries[x].ID < entries[y].ID })

	now := core.Now()
	pText := prizeLabel(a, ct.PrizeType, ct.PrizeAmount)

	var winners []WinnerRec
	var drawIDs []int64
	for _, e := range entries {
		drawIDs = append(drawIDs, e.UserID)
	}

	seed := cryptoSeedHex()
	idStrs := make([]string, len(drawIDs))
	for idx, uid := range drawIDs {
		idStrs[idx] = strconv.FormatInt(uid, 10)
	}
	sum := sha256.Sum256([]byte(seed + ":" + strings.Join(idStrs, ",")))
	proofHash := hex.EncodeToString(sum[:])

	winCount := ct.WinnersCount
	if winCount < 1 {
		winCount = 1
	}
	if winCount > len(entries) {
		winCount = len(entries)
	}

	if ct.Kind == KindUserGiveaway {
		// Криптографически честное перемешивание Фишера–Йетса через crypto/rand
		pool := make([]ContestEntry, len(entries))
		copy(pool, entries)
		for k := len(pool) - 1; k > 0; k-- {
			j := cryptoRandInt(k + 1)
			pool[k], pool[j] = pool[j], pool[k]
		}
		for idx := 0; idx < winCount; idx++ {
			e := pool[idx]
			winners = append(winners, WinnerRec{
				Place:     idx + 1,
				UserID:    e.UserID,
				User:      a.Ref(e.UserID),
				EntryID:   e.ID,
				PrizeText: pText,
			})
		}
	} else {
		// Конкурс от администрации: сортируем по количеству голосов (при равенстве — крипто-случайный тайбрейк)
		type ranked struct {
			e   ContestEntry
			tie int
		}
		arr := make([]ranked, len(entries))
		for idx, e := range entries {
			arr[idx] = ranked{e: e, tie: cryptoRandInt(1_000_000)}
		}
		sort.Slice(arr, func(x, y int) bool {
			if arr[x].e.Votes != arr[y].e.Votes {
				return arr[x].e.Votes > arr[y].e.Votes
			}
			return arr[x].tie > arr[y].tie
		})
		for idx := 0; idx < winCount; idx++ {
			e := arr[idx].e
			winners = append(winners, WinnerRec{
				Place:     idx + 1,
				UserID:    e.UserID,
				User:      a.Ref(e.UserID),
				EntryID:   e.ID,
				Votes:     e.Votes,
				PrizeText: pText,
			})
		}
	}

	winJSON := marshalJSON(winners)
	drawJSON := marshalJSON(drawIDs)

	contestsT.Update(ct.ID, func(x *Contest) {
		x.Status = StatusFinished
		x.FinishedAt = now
		x.WinnersJSON = winJSON
		x.Seed = seed
		x.ProofHash = proofHash
		x.DrawOrderJSON = drawJSON
	})
	ct.Status = StatusFinished
	ct.FinishedAt = now
	ct.WinnersJSON = winJSON
	ct.Seed = seed
	ct.ProofHash = proofHash
	ct.DrawOrderJSON = drawJSON

	// Выдаём призы победителям
	for _, w := range winners {
		grantPrize(a, ct, w.UserID, w.Place)
	}

	// Возврат неизрасходованной части эскроу создателю (если участников меньше, чем призов)
	if !ct.IsOfficial && ct.EscrowPaid > 0 && len(winners) < ct.WinnersCount {
		unit := ct.EscrowPaid / int64(ct.WinnersCount)
		unused := ct.EscrowPaid - unit*int64(len(winners))
		if unused > 0 {
			reason := fmt.Sprintf("участников %d из %d призов", len(winners), ct.WinnersCount)
			refundEscrow(a, ct, unused, reason)
		}
	}

	// Публикуем SSE для мгновенного запуска онлайн-рулетки у всех зрителей
	evPayload := map[string]any{
		"contest_id": ct.ID,
		"kind":       ct.Kind,
		"title":      ct.Title,
		"winners":    winners,
		"seed":       seed,
		"proof_hash": proofHash,
		"draw_ids":   drawIDs,
	}
	a.Hub.Publish("contest:"+i(ct.ID), "contest_draw", evPayload)
	a.Hub.Publish("all", "contest_draw", evPayload)
	return ct, true
}

func checkExpiredContests(a *core.App) {
	if contestsT == nil {
		return
	}
	now := core.Now()
	for _, ct := range contestsT.By("status", StatusActive) {
		if ct.EndsAt > 0 && ct.EndsAt <= now {
			finalizeContest(a, ct.ID)
		}
	}
}

func Register(a *core.App) {
	contestsT = store.NewTable[Contest](a.DB, "contests").
		Index("status", func(c *Contest) string { return c.Status }).
		Index("kind", func(c *Contest) string { return c.Kind }).
		Index("creator", func(c *Contest) string { return i(c.CreatorID) })

	entriesT = store.NewTable[ContestEntry](a.DB, "contest_entries").
		Index("contest", func(e *ContestEntry) string { return i(e.ContestID) }).
		Index("pair", func(e *ContestEntry) string { return store.Key(e.ContestID, e.UserID) })

	votesT = store.NewTable[ContestVote](a.DB, "contest_votes").
		Index("contest", func(v *ContestVote) string { return i(v.ContestID) }).
		Index("entry", func(v *ContestVote) string { return i(v.EntryID) }).
		Index("pair", func(v *ContestVote) string { return store.Key(v.EntryID, v.UserID) })

	// Описатель уведомления о победе в конкурсе
	a.Describer("contest_win", func(id int64) (core.Desc, bool) {
		if ct, ok := contestsT.Get(id); ok {
			return core.Desc{Title: "🏆 Вы победили в конкурсе «" + ct.Title + "»!", Link: fmt.Sprintf("/contests/%d", ct.ID)}, true
		}
		return core.Desc{Title: "🏆 Вы победили в конкурсе!", Link: "/contests"}, true
	})

	// Автоматическое подведение итогов по истечении таймера каждые 10 секунд
	a.Cron("contests.finish", 10*time.Second, checkExpiredContests)

	// Сериализация карточки конкурса
	serializeCard := func(ct Contest, meID int64) map[string]any {
		entries := entriesT.By("contest", i(ct.ID))
		joined := false
		if meID > 0 {
			_, joined = entriesT.OneBy("pair", store.Key(ct.ID, meID))
		}
		var winners []WinnerRec
		if ct.WinnersJSON != "" {
			_ = json.Unmarshal([]byte(ct.WinnersJSON), &winners)
		}
		coverURL := ""
		if ct.CoverFile != "" {
			coverURL = "/api/contests/media/" + ct.CoverFile
		}
		return map[string]any{
			"id":              ct.ID,
			"kind":            ct.Kind,
			"title":           ct.Title,
			"description":     ct.Description,
			"cover_url":       coverURL,
			"creator_id":      ct.CreatorID,
			"creator":         a.Ref(ct.CreatorID),
			"is_official":     ct.IsOfficial,
			"prize_type":      ct.PrizeType,
			"prize_amount":    ct.PrizeAmount,
			"prize_label":     prizeLabel(a, ct.PrizeType, ct.PrizeAmount),
			"winners_count":   ct.WinnersCount,
			"escrow_paid":     ct.EscrowPaid,
			"escrow_currency": ct.EscrowCurrency,
			"allow_photo":     ct.AllowPhoto,
			"created_at":      ct.CreatedAt,
			"ends_at":         ct.EndsAt,
			"finished_at":     ct.FinishedAt,
			"status":          ct.Status,
			"entries_count":   len(entries),
			"joined":          joined,
			"winners":         winners,
			"req_groups_cnt":  len(parseIDs(ct.ReqGroupsJSON)),
			"req_users_cnt":   len(parseIDs(ct.ReqUsersJSON)),
		}
	}

	// ── Конфигурация и тарифы для формы создания
	a.GET("/api/contests/config", func(c *core.Ctx) error {
		me := c.User()
		var balls, money int64
		if me != nil {
			balls, money = me.Balls, me.Money
		}
		moneyName := a.Cfg.Str("money_name")
		if moneyName == "" {
			moneyName = "монет"
		}
		return c.JSON(map[string]any{
			"can_admin":      canAdminContest(c, me),
			"vip_month":      a.Cfg.Int("vip_price_month"),
			"vip_day_sample": vipCostPerWinner(a, 1),
			"money_name":     moneyName,
			"money":          money,
			"balls":          balls,
			"now":            core.Now(),
		})
	})

	// ── Поиск сообществ и пользователей для добавления спонсоров
	a.GET("/api/contests/sponsors", func(c *core.Ctx) error {
		q := strings.TrimSpace(c.Q("q"))
		ql := strings.ToLower(q)
		grpList := groups.SearchPublic(q, 10)
		var usrList []model.UserRef
		for _, u := range a.T.Users.All() {
			if ql != "" && !strings.Contains(strings.ToLower(u.Nick), ql) && i(u.ID) != ql {
				continue
			}
			usrList = append(usrList, a.Ref(u.ID))
			if len(usrList) >= 10 {
				break
			}
		}
		return c.JSON(map[string]any{"groups": grpList, "users": usrList})
	}, core.Auth)

	// ── Отдача изображений (обложки и конкурсные работы)
	a.GET("/api/contests/media/{file}", func(c *core.Ctx) error {
		name := filepath.Base(c.Path("file"))
		if name == "" || name == "." || strings.Contains(name, "..") {
			return core.ErrNotFound()
		}
		p := filepath.Join(a.DataDir, "contests", name)
		return c.ServeFile(p, name, "")
	})

	// ── Список конкурсов и розыгрышей
	a.GET("/api/contests", func(c *core.Ctx) error {
		checkExpiredContests(a)
		kind := c.Q("kind")
		status := c.Q("status")
		var meID int64
		if u := c.User(); u != nil {
			meID = u.ID
		}
		all := contestsT.All()
		var filtered []Contest
		for _, ct := range all {
			if ct.Status == StatusCancelled {
				continue
			}
			if kind != "" && kind != "all" && ct.Kind != kind {
				continue
			}
			if status == "active" && ct.Status != StatusActive {
				continue
			}
			if status == "finished" && ct.Status != StatusFinished {
				continue
			}
			filtered = append(filtered, ct)
		}
		sort.Slice(filtered, func(x, y int) bool {
			// Сначала активные (по ближайшему завершению), потом завершённые (свежие сверху)
			if filtered[x].Status != filtered[y].Status {
				return filtered[x].Status == StatusActive
			}
			if filtered[x].Status == StatusActive {
				return filtered[x].EndsAt < filtered[y].EndsAt
			}
			return filtered[x].FinishedAt > filtered[y].FinishedAt
		})
		items := make([]map[string]any, 0, len(filtered))
		for _, ct := range filtered {
			items = append(items, serializeCard(ct, meID))
		}
		return c.JSON(map[string]any{
			"items":     items,
			"now":       core.Now(),
			"can_admin": canAdminContest(c, c.User()),
		})
	})

	// ── Детали одного конкурса / розыгрыша
	a.GET("/api/contests/{id}", func(c *core.Ctx) error {
		cid := c.PathInt("id")
		ct, ok := contestsT.Get(cid)
		if !ok {
			return core.ErrNotFound("Конкурс не найден")
		}
		if ct.Status == StatusActive && ct.EndsAt > 0 && ct.EndsAt <= core.Now() {
			ct, _ = finalizeContest(a, ct.ID)
		}
		var meID int64
		me := c.User()
		if me != nil {
			meID = me.ID
		}

		// Проверка условий спонсоров для текущего пользователя
		reqGroups := []map[string]any{}
		allSatisfied := true
		for _, gid := range parseIDs(ct.ReqGroupsJSON) {
			gb, exists := groups.GetBrief(gid)
			if !exists {
				continue
			}
			okMem := meID > 0 && groups.IsMember(gid, meID)
			if !okMem {
				allSatisfied = false
			}
			reqGroups = append(reqGroups, map[string]any{
				"id":        gb.ID,
				"name":      gb.Name,
				"avatar":    gb.Avatar,
				"members":   gb.Members,
				"satisfied": okMem,
			})
		}
		reqUsers := []map[string]any{}
		for _, uid := range parseIDs(ct.ReqUsersJSON) {
			if _, exists := a.T.Users.Get(uid); !exists {
				continue
			}
			okFol := meID > 0 && isFollowingUser(a, meID, uid)
			if !okFol {
				allSatisfied = false
			}
			reqUsers = append(reqUsers, map[string]any{
				"id":        uid,
				"user":      a.Ref(uid),
				"satisfied": okFol,
			})
		}

		// Работы / участники
		entriesRaw := entriesT.By("contest", i(ct.ID))
		if ct.Kind == KindAdminVote {
			sort.Slice(entriesRaw, func(x, y int) bool {
				if entriesRaw[x].Votes != entriesRaw[y].Votes {
					return entriesRaw[x].Votes > entriesRaw[y].Votes
				}
				return entriesRaw[x].CreatedAt < entriesRaw[y].CreatedAt
			})
		} else {
			sort.Slice(entriesRaw, func(x, y int) bool { return entriesRaw[x].CreatedAt > entriesRaw[y].CreatedAt })
		}

		entries := make([]map[string]any, 0, len(entriesRaw))
		for _, e := range entriesRaw {
			voted := false
			if meID > 0 {
				_, voted = votesT.OneBy("pair", store.Key(e.ID, meID))
			}
			photoURL := ""
			if e.PhotoFile != "" {
				photoURL = "/api/contests/media/" + e.PhotoFile
			}
			entries = append(entries, map[string]any{
				"id":         e.ID,
				"user_id":    e.UserID,
				"user":       a.Ref(e.UserID),
				"text":       e.Text,
				"photo_url":  photoURL,
				"votes":      e.Votes,
				"voted":      voted,
				"created_at": e.CreatedAt,
				"can_delete": ct.Status == StatusActive && meID > 0 && (meID == e.UserID || canAdminContest(c, me)),
			})
		}

		// Участники рулетки (если уже разыграно — точный список на момент розыгрыша)
		var drawUsers []model.UserRef
		var drawIDs []int64
		if ct.DrawOrderJSON != "" {
			_ = json.Unmarshal([]byte(ct.DrawOrderJSON), &drawIDs)
		} else {
			for _, e := range entriesRaw {
				drawIDs = append(drawIDs, e.UserID)
			}
		}
		for _, uid := range drawIDs {
			drawUsers = append(drawUsers, a.Ref(uid))
		}

		card := serializeCard(ct, meID)
		card["now"] = core.Now()
		card["req_groups"] = reqGroups
		card["req_users"] = reqUsers
		card["all_satisfied"] = allSatisfied
		card["entries"] = entries
		card["seed"] = ct.Seed
		card["proof_hash"] = ct.ProofHash
		card["draw_users"] = drawUsers
		card["can_manage"] = me != nil && (canAdminContest(c, me) || me.ID == ct.CreatorID)
		card["can_finish"] = ct.Status == StatusActive && me != nil && (canAdminContest(c, me) || (ct.Kind == KindUserGiveaway && me.ID == ct.CreatorID))
		card["can_cancel"] = ct.Status == StatusActive && me != nil && (canAdminContest(c, me) || (me.ID == ct.CreatorID && len(entriesRaw) == 0))
		return c.JSON(card)
	})

	// ── Создание нового конкурса или розыгрыша
	a.POST("/api/contests", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		isAdm := canAdminContest(c, me)

		var kind, title, desc, prizeType string
		var prizeAmount, durationMin int64
		var winnersCount int
		var reqGroups, reqUsers []int64
		var allowPhoto, official bool
		var coverFile string

		ctHdr := c.R.Header.Get("Content-Type")
		if strings.HasPrefix(ctHdr, "multipart/form-data") {
			kind = strings.TrimSpace(c.FormValue("kind"))
			title = strings.TrimSpace(c.FormValue("title"))
			desc = strings.TrimSpace(c.FormValue("description"))
			prizeType = strings.TrimSpace(c.FormValue("prize_type"))
			prizeAmount, _ = strconv.ParseInt(c.FormValue("prize_amount"), 10, 64)
			winnersCount, _ = strconv.Atoi(c.FormValue("winners_count"))
			durationMin, _ = strconv.ParseInt(c.FormValue("duration_min"), 10, 64)
			allowPhoto = c.FormValue("allow_photo") == "1" || c.FormValue("allow_photo") == "true"
			official = c.FormValue("is_official") == "1" || c.FormValue("is_official") == "true"
			reqGroups = parseIDs(c.FormValue("req_groups"))
			reqUsers = parseIDs(c.FormValue("req_users"))
			if up, ferr := c.FormFile("cover", 8<<20); ferr == nil && up != nil {
				cf, serr := saveContestImage(a, up, "cover")
				if serr != nil {
					return serr
				}
				coverFile = cf
			}
		} else {
			var in struct {
				Kind         string  `json:"kind"`
				Title        string  `json:"title"`
				Description  string  `json:"description"`
				PrizeType    string  `json:"prize_type"`
				PrizeAmount  int64   `json:"prize_amount"`
				WinnersCount int     `json:"winners_count"`
				DurationMin  int64   `json:"duration_min"`
				ReqGroups    []int64 `json:"req_groups"`
				ReqUsers     []int64 `json:"req_users"`
				AllowPhoto   bool    `json:"allow_photo"`
				IsOfficial   bool    `json:"is_official"`
			}
			if err := c.Bind(&in); err != nil {
				return err
			}
			kind = strings.TrimSpace(in.Kind)
			title = strings.TrimSpace(in.Title)
			desc = strings.TrimSpace(in.Description)
			prizeType = strings.TrimSpace(in.PrizeType)
			prizeAmount = in.PrizeAmount
			winnersCount = in.WinnersCount
			durationMin = in.DurationMin
			reqGroups = in.ReqGroups
			reqUsers = in.ReqUsers
			allowPhoto = in.AllowPhoto
			official = in.IsOfficial
		}

		if kind == "" {
			kind = KindUserGiveaway
		}
		if kind != KindAdminVote && kind != KindUserGiveaway {
			return core.ErrBad("Некорректный тип конкурса")
		}
		if kind == KindAdminVote {
			if !isAdm {
				return core.ErrForbidden("Конкурсы с голосованием работ может создавать только администрация")
			}
			official = true
		} else if official && !isAdm {
			official = false
		}

		if len([]rune(title)) < 3 || len([]rune(title)) > 120 {
			return core.ErrBad("Название должно быть от 3 до 120 символов")
		}
		if len([]rune(desc)) > 4000 {
			return core.ErrBad("Описание слишком длинное (макс. 4000 символов)")
		}
		if prizeType != PrizeMoney && prizeType != PrizeBalls && prizeType != PrizeVIP {
			return core.ErrBad("Выберите тип награды: монеты, баллы или VIP")
		}
		if prizeAmount < 1 || prizeAmount > 1_000_000 {
			return core.ErrBad("Некорректный размер награды")
		}
		if prizeType == PrizeVIP && prizeAmount > 365 {
			return core.ErrBad("Максимальный срок VIP-награды — 365 дней")
		}
		if winnersCount < 1 || winnersCount > 20 {
			return core.ErrBad("Количество победителей — от 1 до 20")
		}
		if durationMin < 2 || durationMin > 43200 { // от 2 минут до 30 дней
			return core.ErrBad("Длительность конкурса — от 2 минут до 30 дней")
		}
		if len(reqGroups) > 5 || len(reqUsers) > 5 {
			return core.ErrBad("Можно указать не более 5 сообществ и 5 пользователей-спонсоров")
		}

		// Эскроу: для пользовательских розыгрышей (не официальных) замораживаем призовой фонд
		var escrowPaid int64
		var escrowCurrency string
		if !official {
			switch prizeType {
			case PrizeMoney:
				escrowPaid = prizeAmount * int64(winnersCount)
				escrowCurrency = "coins"
			case PrizeBalls:
				escrowPaid = prizeAmount * int64(winnersCount)
				escrowCurrency = "balls"
			case PrizeVIP:
				escrowPaid = vipCostPerWinner(a, prizeAmount) * int64(winnersCount)
				escrowCurrency = "coins"
			}
			// Атомарное списание
			charged := false
			a.T.Users.Update(me.ID, func(u *model.User) {
				if escrowCurrency == "coins" && u.Money >= escrowPaid {
					u.Money -= escrowPaid
					charged = true
				} else if escrowCurrency == "balls" && u.Balls >= escrowPaid {
					u.Balls -= escrowPaid
					charged = true
				}
			})
			if !charged {
				curName := "монет"
				if escrowCurrency == "balls" {
					curName = "баллов"
				}
				return core.ErrBad(fmt.Sprintf("Недостаточно средств на балансе: требуется %d %s для призового фонда", escrowPaid, curName))
			}
		}

		now := core.Now()
		ct := Contest{
			Kind:           kind,
			Title:          title,
			Description:    desc,
			CoverFile:      coverFile,
			CreatorID:      me.ID,
			IsOfficial:     official,
			PrizeType:      prizeType,
			PrizeAmount:    prizeAmount,
			WinnersCount:   winnersCount,
			EscrowPaid:     escrowPaid,
			EscrowCurrency: escrowCurrency,
			ReqGroupsJSON:  marshalJSON(reqGroups),
			ReqUsersJSON:   marshalJSON(reqUsers),
			AllowPhoto:     allowPhoto || kind == KindAdminVote,
			CreatedAt:      now,
			EndsAt:         now + durationMin*60,
			Status:         StatusActive,
		}
		id := contestsT.Insert(&ct)
		ct.ID = id

		if escrowPaid > 0 {
			extras.RecordTx(me.ID, 0, "contest_escrow", -escrowPaid, escrowCurrency,
				"Призовой фонд розыгрыша", fmt.Sprintf("Розыгрыш #%d «%s»", id, title))
		}
		return c.JSON(map[string]any{"ok": true, "id": id, "contest": serializeCard(ct, me.ID)})
	}, core.Auth)

	// ── Участие в розыгрыше или подача работы в конкурс
	a.POST("/api/contests/{id}/join", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		cid := c.PathInt("id")
		ct, ok := contestsT.Get(cid)
		if !ok {
			return core.ErrNotFound("Конкурс не найден")
		}
		if ct.Status != StatusActive || ct.EndsAt <= core.Now() {
			return core.ErrBad("Приём заявок уже завершён")
		}
		if _, dup := entriesT.OneBy("pair", store.Key(ct.ID, me.ID)); dup {
			return core.ErrBad("Вы уже участвуете в этом конкурсе")
		}

		if ct.Kind == KindUserGiveaway {
			if ct.CreatorID == me.ID && !ct.IsOfficial {
				return core.ErrBad("Создатель розыгрыша не может участвовать в собственном розыгрыше")
			}
			// Проверяем всех спонсоров: сообщества + пользователи
			for _, gid := range parseIDs(ct.ReqGroupsJSON) {
				if _, exists := groups.GetBrief(gid); exists && !groups.IsMember(gid, me.ID) {
					return core.ErrBad("Сначала вступите во все сообщества-спонсоры!")
				}
			}
			for _, uid := range parseIDs(ct.ReqUsersJSON) {
				if _, exists := a.T.Users.Get(uid); exists && !isFollowingUser(a, me.ID, uid) {
					return core.ErrBad("Сначала подпишитесь (добавьте в друзья) на всех пользователей-спонсоров!")
				}
			}
			entry := ContestEntry{
				ContestID: ct.ID,
				UserID:    me.ID,
				CreatedAt: core.Now(),
			}
			eid := entriesT.Insert(&entry)
			return c.JSON(map[string]any{"ok": true, "entry_id": eid})
		}

		// Конкурс от администрации: подача работы (текст + опционально фото)
		var text, photoFile string
		if strings.HasPrefix(c.R.Header.Get("Content-Type"), "multipart/form-data") {
			text = strings.TrimSpace(c.FormValue("text"))
			if up, ferr := c.FormFile("photo", 10<<20); ferr == nil && up != nil {
				pf, serr := saveContestImage(a, up, "work")
				if serr != nil {
					return serr
				}
				photoFile = pf
			}
		} else {
			var in struct {
				Text string `json:"text"`
			}
			_ = c.Bind(&in)
			text = strings.TrimSpace(in.Text)
		}
		if text == "" && photoFile == "" {
			return core.ErrBad("Добавьте фотографию или описание вашей конкурсной работы")
		}
		if len([]rune(text)) > 1500 {
			return core.ErrBad("Описание работы слишком длинное (макс. 1500 символов)")
		}
		entry := ContestEntry{
			ContestID: ct.ID,
			UserID:    me.ID,
			Text:      text,
			PhotoFile: photoFile,
			CreatedAt: core.Now(),
		}
		eid := entriesT.Insert(&entry)
		return c.JSON(map[string]any{"ok": true, "entry_id": eid})
	}, core.Auth)

	// ── Голосование за конкурсную работу (переключатель: голос / снять голос)
	a.POST("/api/contests/{id}/entries/{eid}/vote", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		cid := c.PathInt("id")
		eid := c.PathInt("eid")
		ct, ok := contestsT.Get(cid)
		if !ok || ct.Kind != KindAdminVote {
			return core.ErrNotFound("Конкурс не найден")
		}
		if ct.Status != StatusActive || ct.EndsAt <= core.Now() {
			return core.ErrBad("Голосование уже завершено")
		}
		entry, ok := entriesT.Get(eid)
		if !ok || entry.ContestID != ct.ID {
			return core.ErrNotFound("Работа не найдена")
		}
		if entry.UserID == me.ID {
			return core.ErrBad("Нельзя голосовать за собственную работу")
		}

		voted := false
		if existing, has := votesT.OneBy("pair", store.Key(entry.ID, me.ID)); has {
			votesT.Delete(existing.ID)
			voted = false
		} else {
			votesT.Insert(&ContestVote{
				ContestID: ct.ID,
				EntryID:   entry.ID,
				UserID:    me.ID,
				CreatedAt: core.Now(),
			})
			voted = true
		}
		cnt := votesT.CountBy("entry", i(entry.ID))
		entriesT.Update(entry.ID, func(e *ContestEntry) { e.Votes = cnt })
		return c.JSON(map[string]any{"ok": true, "voted": voted, "votes": cnt})
	}, core.Auth)

	// ── Удаление работы (автор или админ, пока конкурс активен)
	a.DELETE("/api/contests/{id}/entries/{eid}", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		cid := c.PathInt("id")
		eid := c.PathInt("eid")
		ct, ok := contestsT.Get(cid)
		if !ok || ct.Status != StatusActive {
			return core.ErrBad("Конкурс уже завершён или не найден")
		}
		entry, ok := entriesT.Get(eid)
		if !ok || entry.ContestID != ct.ID {
			return core.ErrNotFound("Заявка не найдена")
		}
		if entry.UserID != me.ID && !canAdminContest(c, me) {
			return core.ErrForbidden("Нет прав на удаление")
		}
		votesT.DeleteBy("entry", i(entry.ID))
		entriesT.Delete(entry.ID)
		if entry.PhotoFile != "" {
			core.RemoveFile(filepath.Join(a.DataDir, "contests", entry.PhotoFile))
		}
		return c.OK()
	}, core.Auth)

	// ── Досрочное подведение итогов / запуск рулетки
	a.POST("/api/contests/{id}/finish", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		cid := c.PathInt("id")
		ct, ok := contestsT.Get(cid)
		if !ok {
			return core.ErrNotFound("Конкурс не найден")
		}
		if ct.Status != StatusActive {
			return core.ErrBad("Конкурс уже завершён")
		}
		if !canAdminContest(c, me) && !(ct.Kind == KindUserGiveaway && ct.CreatorID == me.ID) {
			return core.ErrForbidden("Нет прав на завершение конкурса")
		}
		fin, done := finalizeContest(a, ct.ID)
		if !done {
			return core.ErrBad("Не удалось завершить конкурс")
		}
		return c.JSON(map[string]any{"ok": true, "contest": serializeCard(fin, me.ID)})
	}, core.Auth)

	// ── Отмена конкурса с возвратом эскроу
	a.POST("/api/contests/{id}/cancel", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		cid := c.PathInt("id")
		ct, ok := contestsT.Get(cid)
		if !ok {
			return core.ErrNotFound("Конкурс не найден")
		}
		if ct.Status != StatusActive {
			return core.ErrBad("Нельзя отменить завершённый конкурс")
		}
		entriesCnt := entriesT.CountBy("contest", i(ct.ID))
		if !canAdminContest(c, me) && !(ct.CreatorID == me.ID && entriesCnt == 0) {
			return core.ErrForbidden("Отменить розыгрыш с участниками может только администратор")
		}
		contestsT.Update(ct.ID, func(x *Contest) {
			x.Status = StatusCancelled
			x.FinishedAt = core.Now()
		})
		if ct.EscrowPaid > 0 {
			refundEscrow(a, ct, ct.EscrowPaid, "конкурс отменён")
		}
		return c.OK()
	}, core.Auth)
}
