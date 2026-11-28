package core

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"dcms/internal/model"
)

const pbkdf2Iter = 120000

// HashPassword возвращает PBKDF2-SHA256 хеш в формате pbkdf2$iter$salt$hash.
func HashPassword(pw string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	k, _ := pbkdf2.Key(sha256.New, pw, salt, pbkdf2Iter, 32)
	return fmt.Sprintf("pbkdf2$%d$%s$%s", pbkdf2Iter, base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(k))
}

// CheckPassword проверяет пароль.
func CheckPassword(pw, enc string) bool {
	p := strings.Split(enc, "$")
	if len(p) != 4 || p[0] != "pbkdf2" {
		return false
	}
	it, _ := strconv.Atoi(p[1])
	salt, err1 := base64.RawStdEncoding.DecodeString(p[2])
	want, err2 := base64.RawStdEncoding.DecodeString(p[3])
	if err1 != nil || err2 != nil || it <= 0 {
		return false
	}
	k, _ := pbkdf2.Key(sha256.New, pw, salt, it, len(want))
	return subtle.ConstantTimeCompare(k, want) == 1
}

// RandToken — случайная hex-строка из n байт.
func RandToken(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

const (
	cookieName         = "dcms_sid"
	accountsCookieName = "dcms_accs"
	impCookieName      = "dcms_imp"
	maxSavedAccounts   = 8
)

func isSecureReq(a *App, c *Ctx) bool {
	return c.R.TLS != nil || (a.Cfg.Bool("trust_proxy") && c.R.Header.Get("X-Forwarded-Proto") == "https")
}

func readAccountTokens(c *Ctx) []string {
	seen := map[string]bool{}
	var out []string
	add := func(t string) {
		t = strings.TrimSpace(t)
		if t == "" || seen[t] {
			return
		}
		seen[t] = true
		out = append(out, t)
	}
	if ck, err := c.R.Cookie(accountsCookieName); err == nil && ck.Value != "" {
		for _, part := range strings.Split(ck.Value, ",") {
			add(part)
		}
	}
	if ck, err := c.R.Cookie(cookieName); err == nil && ck.Value != "" {
		add(ck.Value)
	}
	return out
}

func writeAccountTokens(a *App, c *Ctx, tokens []string) {
	secure := isSecureReq(a, c)
	if len(tokens) == 0 {
		http.SetCookie(c.W, &http.Cookie{Name: accountsCookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure})
		return
	}
	if len(tokens) > maxSavedAccounts {
		tokens = tokens[len(tokens)-maxSavedAccounts:]
	}
	http.SetCookie(c.W, &http.Cookie{
		Name: accountsCookieName, Value: strings.Join(tokens, ","), Path: "/",
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Expires: time.Now().Add(180 * 24 * time.Hour), Secure: secure,
	})
}

// authenticate определяет пользователя по cookie, обновляет активность (как sys/inc/user.php).
func (a *App) authenticate(c *Ctx) {
	ck, err := c.R.Cookie(cookieName)
	if err != nil || ck.Value == "" {
		a.trackGuest(c)
		return
	}
	s, ok := a.T.Sessions.OneBy("token", ck.Value)
	if !ok {
		a.trackGuest(c)
		return
	}
	u, ok := a.T.Users.Get(s.UserID)
	if !ok || u.Activation != "" {
		a.trackGuest(c)
		return
	}
	now := Now()
	// обновляем активность не чаще раза в 20 с, чтобы не писать журнал на каждый запрос
	if now-u.DateLast >= 20 {
		a.T.Users.Update(u.ID, func(x *model.User) {
			d := now - x.DateLast
			if d < 120 {
				x.Time += d
			}
			x.DateLast = now
			x.IP = c.IP()
			if ua := c.R.UserAgent(); ua != "" {
				if len(ua) > 200 {
					ua = ua[:200]
				}
				x.UA = ua
			}
			x.Browser = browserKind(c.R.UserAgent())
		})
		a.T.Users.Update(u.ID, func(x *model.User) {
			if x.RatingTmp > 1000 {
				col := x.RatingTmp / 1000
				x.Rating += col
				x.RatingTmp -= col * 1000
			}
		})
		u, _ = a.T.Users.Get(u.ID)
		a.dropRef(u.ID)
	}
	if lv := a.groupLevel(u.GroupAccess); lv != u.Level {
		u.Level = lv
	}
	c.user = &u
	c.Sess = &s
}

func browserKind(ua string) string {
	l := strings.ToLower(ua)
	for _, k := range []string{"mobile", "android", "iphone", "opera mini", "midp"} {
		if strings.Contains(l, k) {
			return "wap"
		}
	}
	return "web"
}

func (a *App) trackGuest(c *Ctx) {
	if strings.HasPrefix(c.R.URL.Path, "/api/") && c.R.Method == http.MethodGet && !strings.HasPrefix(c.R.URL.Path, "/api/events") {
		ip := ipToInt(c.IP())
		ua := c.R.UserAgent()
		if len(ua) > 32 {
			ua = ua[:32]
		}
		now := Now()
		if g, ok := a.T.Guests.OneBy("key", fmt.Sprintf("%d|%s", ip, ua)); ok {
			if now-g.DateLast > 15 {
				a.T.Guests.Update(g.ID, func(x *model.Guests) { x.DateLast = now; x.Pereh++; x.Url = c.R.Header.Get("X-Page") })
			}
		} else {
			a.T.Guests.Insert(&model.Guests{IP: ip, Ua: ua, DateAut: now, DateLast: now})
		}
	}
}

func ipToInt(s string) int64 {
	var a, b, c, d int64
	if n, _ := fmt.Sscanf(s, "%d.%d.%d.%d", &a, &b, &c, &d); n == 4 {
		return a<<24 | b<<16 | c<<8 | d
	}
	return 0
}

// IPToInt — IPv4 → число (для бана по диапазонам, как ip2long); 0 для IPv6/ошибок.
func IPToInt(s string) int64 { return ipToInt(s) }

// Login создаёт сессию, ставит активную cookie и добавляет токен в список сохранённых аккаунтов (dcms_accs).
func (a *App) Login(c *Ctx, uid int64) {
	now := Now()
	tok := RandToken(32)
	a.T.Sessions.Insert(&model.Session{Token: tok, UserID: uid, Created: now, Last: now, IP: c.IP(), UA: c.R.UserAgent()})
	secure := isSecureReq(a, c)
	http.SetCookie(c.W, &http.Cookie{Name: cookieName, Value: tok, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Expires: time.Now().Add(180 * 24 * time.Hour), Secure: secure})

	// Обновляем список мультиаккаунтов (не стирая другие аккаунты)
	existing := readAccountTokens(c)
	kept := make([]string, 0, len(existing)+1)
	for _, t := range existing {
		if s, ok := a.T.Sessions.OneBy("token", t); ok && s.UserID != uid {
			kept = append(kept, t)
		}
	}
	kept = append(kept, tok)
	writeAccountTokens(a, c, kept)

	a.T.Users.Update(uid, func(u *model.User) { u.DateAut = now; u.DateLast = now; u.IP = c.IP() })
	a.T.UserLog.Insert(&model.UserLog{IDUser: uid, Method: true, Time: now, IP: ipToInt(c.IP()), Ua: trunc(c.R.UserAgent(), 32)})
}

// Logout удаляет текущую сессию и убирает её из списка сохранённых аккаунтов.
func (a *App) Logout(c *Ctx) {
	curTok := ""
	if c.Sess != nil {
		curTok = c.Sess.Token
		a.T.Sessions.Delete(c.Sess.ID)
	}
	if curTok != "" {
		existing := readAccountTokens(c)
		kept := make([]string, 0, len(existing))
		for _, t := range existing {
			if t != curTok {
				kept = append(kept, t)
			}
		}
		writeAccountTokens(a, c, kept)
	}
	secure := isSecureReq(a, c)
	http.SetCookie(c.W, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure})
}

// SavedAccounts возвращает все валидные сессии мультиаккаунта в текущем браузере.
func (a *App) SavedAccounts(c *Ctx) []model.Session {
	tokens := readAccountTokens(c)
	seenUID := map[int64]bool{}
	var valid []model.Session
	var validTokens []string
	for _, t := range tokens {
		s, ok := a.T.Sessions.OneBy("token", t)
		if !ok || seenUID[s.UserID] {
			continue
		}
		u, ok := a.T.Users.Get(s.UserID)
		if !ok || u.Activation != "" {
			continue
		}
		seenUID[s.UserID] = true
		valid = append(valid, s)
		validTokens = append(validTokens, t)
	}
	if len(validTokens) != len(tokens) {
		writeAccountTokens(a, c, validTokens)
	}
	return valid
}

// SwitchAccount переключает активную cookie dcms_sid на один из сохранённых аккаунтов.
func (a *App) SwitchAccount(c *Ctx, targetUID int64) (model.User, error) {
	for _, s := range a.SavedAccounts(c) {
		if s.UserID == targetUID {
			u, ok := a.T.Users.Get(s.UserID)
			if !ok || u.Activation != "" {
				return model.User{}, ErrNotFound("Аккаунт недоступен")
			}
			now := Now()
			a.T.Sessions.Update(s.ID, func(x *model.Session) { x.Last = now })
			a.T.Users.Update(u.ID, func(x *model.User) { x.DateLast = now; x.IP = c.IP() })
			secure := isSecureReq(a, c)
			http.SetCookie(c.W, &http.Cookie{
				Name: cookieName, Value: s.Token, Path: "/",
				HttpOnly: true, SameSite: http.SameSiteLaxMode,
				Expires: time.Now().Add(180 * 24 * time.Hour), Secure: secure,
			})
			c.user = &u
			c.Sess = &s
			return u, nil
		}
	}
	return model.User{}, ErrBad("Сессия этого аккаунта не найдена или истекла — войдите заново")
}

// RemoveAccount удаляет аккаунт из списка сохранённых (и завершает его сессию).
// Если удалён активный аккаунт, автоматически переключает на следующий оставшийся (если есть).
func (a *App) RemoveAccount(c *Ctx, targetUID int64) int64 {
	sessions := a.SavedAccounts(c)
	keptTokens := make([]string, 0, len(sessions))
	var nextSess *model.Session
	wasActive := c.user != nil && c.user.ID == targetUID

	for i := range sessions {
		s := sessions[i]
		if s.UserID == targetUID {
			a.T.Sessions.Delete(s.ID)
			continue
		}
		keptTokens = append(keptTokens, s.Token)
		if nextSess == nil {
			cp := s
			nextSess = &cp
		}
	}
	writeAccountTokens(a, c, keptTokens)

	secure := isSecureReq(a, c)
	if wasActive {
		if nextSess != nil {
			http.SetCookie(c.W, &http.Cookie{
				Name: cookieName, Value: nextSess.Token, Path: "/",
				HttpOnly: true, SameSite: http.SameSiteLaxMode,
				Expires: time.Now().Add(180 * 24 * time.Hour), Secure: secure,
			})
			return nextSess.UserID
		}
		http.SetCookie(c.W, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure})
	}
	return 0
}

// IsImpersonating возвращает true, если Создатель сейчас просматривает сайт от имени другого пользователя.
func (a *App) IsImpersonating(c *Ctx) bool {
	ck, err := c.R.Cookie(impCookieName)
	if err != nil || ck.Value == "" {
		return false
	}
	_, ok := a.T.Sessions.OneBy("token", ck.Value)
	return ok
}

// StartImpersonate временно переключает Создателя на аккаунт targetUID, сохраняя его реальную сессию в dcms_imp.
func (a *App) StartImpersonate(c *Ctx, targetUID int64) error {
	if c.user == nil || c.Sess == nil || c.user.Level < 10 {
		return ErrForbidden("Режим просмотра доступен только Создателю")
	}
	if targetUID == c.user.ID {
		return ErrBad("Вы уже находитесь в своём аккаунте")
	}
	if _, ok := a.T.Users.Get(targetUID); !ok {
		return ErrNotFound("Пользователь не найден")
	}
	now := Now()
	tok := RandToken(32)
	a.T.Sessions.Insert(&model.Session{Token: tok, UserID: targetUID, Created: now, Last: now, IP: c.IP(), UA: "impersonate"})
	secure := isSecureReq(a, c)
	if !a.IsImpersonating(c) {
		http.SetCookie(c.W, &http.Cookie{
			Name: impCookieName, Value: c.Sess.Token, Path: "/",
			HttpOnly: true, SameSite: http.SameSiteLaxMode,
			Expires: time.Now().Add(4 * time.Hour), Secure: secure,
		})
	}
	http.SetCookie(c.W, &http.Cookie{
		Name: cookieName, Value: tok, Path: "/",
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Expires: time.Now().Add(4 * time.Hour), Secure: secure,
	})
	return nil
}

// StopImpersonate возвращает Создателя в его собственный аккаунт и удаляет временную сессию.
func (a *App) StopImpersonate(c *Ctx) error {
	ck, err := c.R.Cookie(impCookieName)
	if err != nil || ck.Value == "" {
		return ErrBad("Режим просмотра не активен")
	}
	origSess, ok := a.T.Sessions.OneBy("token", ck.Value)
	if !ok {
		return ErrBad("Исходная сессия не найдена")
	}
	if c.Sess != nil && c.Sess.ID != origSess.ID && c.Sess.UA == "impersonate" {
		a.T.Sessions.Delete(c.Sess.ID)
	}
	secure := isSecureReq(a, c)
	http.SetCookie(c.W, &http.Cookie{
		Name: cookieName, Value: origSess.Token, Path: "/",
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Expires: time.Now().Add(180 * 24 * time.Hour), Secure: secure,
	})
	http.SetCookie(c.W, &http.Cookie{Name: impCookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure})
	return nil
}

// LogoutAll закрывает все сессии пользователя (кроме keep, если >0).
func (a *App) LogoutAll(uid, keep int64) {
	for _, s := range a.T.Sessions.By("user", i64(uid)) {
		if s.ID != keep {
			a.T.Sessions.Delete(s.ID)
		}
	}
}

func trunc(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// Trunc — обрезка строки по рунам.
func Trunc(s string, n int) string { return trunc(s, n) }

// banGate: забаненные во всём разделе "all" могут только читать профиль бана и выходить.
func (a *App) banGate(c *Ctx) error {
	p0 := c.R.URL.Path
	if n := ipToInt(c.IP()); n != 0 && p0 != "/api/me" && p0 != "/api/config" && p0 != "/api/ban/status" && strings.HasPrefix(p0, "/api/") {
		if a.T.BanIP.Count(func(b *model.BanIp) bool { return n >= b.Min && n <= b.Max }) > 0 {
			return Err(403, "Ваш IP-адрес заблокирован")
		}
	}
	if a.Cfg.Bool("maintenance_mode") && strings.HasPrefix(p0, "/api/") && (c.user == nil || c.user.Level < 2) {
		allowed := false
		for _, ok := range []string{"/api/me", "/api/config", "/api/login", "/api/logout", "/api/accounts", "/api/admin/impersonate/stop"} {
			if strings.HasPrefix(p0, ok) {
				allowed = true
				break
			}
		}
		if !allowed {
			msg := a.Cfg.Str("maintenance_msg")
			if msg == "" {
				msg = "На сайте проводятся технические работы"
			}
			return Err(503, msg)
		}
	}
	if c.user == nil && a.Cfg.Str("guest_select") == "1" && strings.HasPrefix(p0, "/api/") {
		for _, ok := range []string{"/api/me", "/api/config", "/api/login", "/api/register", "/api/captcha", "/api/apps", "/api/pass/", "/api/ban/", "/api/dev/", "/api/menu", "/api/events", "/api/counters", "/api/radio/stream.mp3", "/api/radio/playlist.m3u", "/api/radio/state", "/api/plugins/client", "/api/accounts"} {
			if strings.HasPrefix(p0, ok) {
				return nil
			}
		}
		return Err(401, "Доступ к сайту разрешен только авторизованым пользователям")
	}
	if c.user == nil || c.R.Method == http.MethodGet {
		return nil
	}
	p := c.R.URL.Path
	if p == "/api/logout" || p == "/api/login" {
		return nil
	}
	if b, ok := a.ActiveBan(c.user.ID, "all"); ok {
		msg := "Вы заблокированы"
		if b.Prich != "" {
			msg += ": " + b.Prich
		}
		return Err(403, msg)
	}
	return nil
}

// ActiveBan возвращает действующий бан пользователя в разделе (razdel: all, forum, chat, guest, obmen, foto, notes ...).
func (a *App) ActiveBan(uid int64, razdel string) (model.Ban, bool) {
	now := Now()
	for _, b := range a.T.Bans.By("user", i64(uid)) {
		if b.Razdel == razdel && (b.Navsegda == 1 || b.Time > now) {
			return b, true
		}
	}
	return model.Ban{}, false
}

// IsBanned — есть ли любой действующий бан (значок бана).
func (a *App) IsBanned(uid int64) bool {
	now := Now()
	for _, b := range a.T.Bans.By("user", i64(uid)) {
		if b.Navsegda == 1 || b.Time > now {
			return true
		}
	}
	return false
}
