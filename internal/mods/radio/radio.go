// Package radio — интерактивное онлайн-радио соцсети с настоящим HTTP MP3-потоком
// (/api/radio/stream.mp3 + ICY-метаданные для VLC/AIMP/Winamp + /api/radio/playlist.m3u),
// очередью заказов за баллы, голосованием за пропуск и чатом эфира.
package radio

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

// TrackRef — зеркало полей music_tracks для чтения библиотеки музыки.
type TrackRef struct {
	store.Base
	UserID  int64  `json:"user_id"`
	Title   string `json:"title"`
	Artist  string `json:"artist"`
	Ext     string `json:"ext"`
	Size    int64  `json:"size"`
	Plays   int64  `json:"plays"`
	Created int64  `json:"created"`
}

type QueueItem struct {
	TrackID   int64  `json:"track_id"`
	Title     string `json:"title"`
	Artist    string `json:"artist"`
	Ext       string `json:"ext"`
	OrderedBy int64  `json:"ordered_by"`
	OrderNick string `json:"order_nick"`
}

type ChatMsg struct {
	ID   int64         `json:"id"`
	User model.UserRef `json:"user"`
	Text string        `json:"text"`
	Time int64         `json:"time"`
}

type streamListener struct {
	ch chan []byte
}

type radioEngine struct {
	app        *core.App
	tracksT    *store.Table[TrackRef, *TrackRef]
	mu         sync.Mutex
	listeners  map[*streamListener]struct{}
	current    *QueueItem
	startedAt  int64
	queue      []QueueItem
	skipVotes  map[int64]bool
	chat       []ChatMsg
	nextChatID int64
	lastIDs    []int64
	running    bool
	skipCh     chan struct{}
}

var eng *radioEngine

func (e *radioEngine) trackFilePath(id int64, ext string) string {
	return filepath.Join(e.app.DataDir, "music", store.I(id)+"."+ext)
}

func (e *radioEngine) currentTitleLocked() string {
	if e.current == nil {
		return "DCMS Radio"
	}
	if e.current.Artist != "" && e.current.Title != "" {
		return e.current.Artist + " — " + e.current.Title
	}
	if e.current.Title != "" {
		return e.current.Title
	}
	return "DCMS Radio"
}

func (e *radioEngine) stateLocked() map[string]any {
	skipNeed := 2
	if n := len(e.listeners); n > 4 {
		skipNeed = (n + 1) / 2
	}
	return map[string]any{
		"playing":       e.current != nil,
		"current":       e.current,
		"started_at":    e.startedAt,
		"listeners":     len(e.listeners),
		"queue":         e.queue,
		"skip_votes":    len(e.skipVotes),
		"skip_needed":   skipNeed,
		"chat":          e.chat,
		"stream_path":   "/api/radio/stream.mp3",
		"playlist_path": "/api/radio/playlist.m3u",
	}
}

func (e *radioEngine) broadcastStateLocked() {
	if e.app != nil && e.app.Hub != nil {
		e.app.Hub.Publish("radio", "radio_state", e.stateLocked())
	}
}

func (e *radioEngine) addListener() *streamListener {
	l := &streamListener{ch: make(chan []byte, 48)}
	e.mu.Lock()
	e.listeners[l] = struct{}{}
	needStart := !e.running
	if needStart {
		e.running = true
		go e.runLoop()
	}
	e.broadcastStateLocked()
	e.mu.Unlock()
	return l
}

func (e *radioEngine) removeListener(l *streamListener) {
	e.mu.Lock()
	delete(e.listeners, l)
	e.broadcastStateLocked()
	e.mu.Unlock()
}

func (e *radioEngine) sendChunk(chunk []byte) {
	e.mu.Lock()
	for l := range e.listeners {
		select {
		case l.ch <- chunk:
		default:
			// медленный клиент пропускает пакет, чтобы не тормозить весь эфир
		}
	}
	e.mu.Unlock()
}

func (e *radioEngine) pickNextTrackLocked() *QueueItem {
	// 1. Сначала берём из очереди заказов
	for len(e.queue) > 0 {
		it := e.queue[0]
		e.queue = e.queue[1:]
		if _, err := os.Stat(e.trackFilePath(it.TrackID, it.Ext)); err == nil {
			return &it
		}
	}
	// 2. Иначе случайный трек из музыкальной библиотеки (избегая последних повторов)
	all := e.tracksT.All()
	var avail []TrackRef
	for _, t := range all {
		if _, err := os.Stat(e.trackFilePath(t.ID, t.Ext)); err == nil {
			avail = append(avail, t)
		}
	}
	if len(avail) == 0 {
		return nil
	}
	var fresh []TrackRef
	for _, t := range avail {
		recent := false
		for _, lid := range e.lastIDs {
			if lid == t.ID {
				recent = true
				break
			}
		}
		if !recent {
			fresh = append(fresh, t)
		}
	}
	pool := fresh
	if len(pool) == 0 {
		pool = avail
	}
	chosen := pool[rand.Intn(len(pool))]
	e.lastIDs = append(e.lastIDs, chosen.ID)
	if len(e.lastIDs) > 6 {
		e.lastIDs = e.lastIDs[len(e.lastIDs)-6:]
	}
	return &QueueItem{
		TrackID: chosen.ID,
		Title:   chosen.Title,
		Artist:  chosen.Artist,
		Ext:     chosen.Ext,
	}
}

func (e *radioEngine) triggerSkipLocked() {
	select {
	case e.skipCh <- struct{}{}:
	default:
	}
}

// runLoop — фоновый бродкастер MP3-потока через ffmpeg -re (засыпает при отсутствии слушателей).
func (e *radioEngine) runLoop() {
	idleTicks := 0
	for {
		e.mu.Lock()
		if len(e.listeners) == 0 {
			idleTicks++
			if idleTicks > 30 { // 30 сек без слушателей → засыпаем
				e.current = nil
				e.running = false
				e.broadcastStateLocked()
				e.mu.Unlock()
				return
			}
			e.mu.Unlock()
			time.Sleep(time.Second)
			continue
		}
		idleTicks = 0
		next := e.pickNextTrackLocked()
		e.current = next
		e.startedAt = core.Now()
		e.skipVotes = map[int64]bool{}
		// Сбрасываем старый сигнал skip
		select {
		case <-e.skipCh:
		default:
		}
		e.broadcastStateLocked()
		e.mu.Unlock()

		if next == nil {
			time.Sleep(3 * time.Second)
			continue
		}

		path := e.trackFilePath(next.TrackID, next.Ext)
		e.streamTrackFile(path)
	}
}

func (e *radioEngine) streamTrackFile(path string) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		// Fallback без ffmpeg: отдаём сырой mp3 порциями ~16 КБ/сек
		f, err := os.Open(path)
		if err != nil {
			time.Sleep(time.Second)
			return
		}
		defer f.Close()
		buf := make([]byte, 4096)
		ticker := time.NewTicker(250 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-e.skipCh:
				return
			case <-ticker.C:
				n, rerr := f.Read(buf)
				if n > 0 {
					cp := make([]byte, n)
					copy(cp, buf[:n])
					e.sendChunk(cp)
				}
				if rerr != nil {
					return
				}
			}
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Следим за командой Skip или уходом всех слушателей
	done := make(chan struct{})
	go func() {
		select {
		case <-e.skipCh:
			cancel()
		case <-done:
		}
	}()

	cmd := exec.CommandContext(ctx, ff,
		"-re", "-v", "error",
		"-i", path,
		"-vn",
		"-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-ac", "2",
		"-f", "mp3", "pipe:1",
	)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		close(done)
		time.Sleep(time.Second)
		return
	}
	if err := cmd.Start(); err != nil {
		close(done)
		time.Sleep(time.Second)
		return
	}

	buf := make([]byte, 4096)
	for {
		n, rerr := stdout.Read(buf)
		if n > 0 {
			cp := make([]byte, n)
			copy(cp, buf[:n])
			e.sendChunk(cp)
		}
		if rerr != nil {
			break
		}
	}
	_ = cmd.Wait()
	close(done)
}

func makeICYMetaBlock(title string) []byte {
	clean := strings.ReplaceAll(title, "'", "")
	s := fmt.Sprintf("StreamTitle='%s';", clean)
	b := []byte(s)
	if len(b) > 255*16 {
		b = b[:255*16]
	}
	blocks := (len(b) + 15) / 16
	if blocks == 0 {
		return []byte{0}
	}
	out := make([]byte, 1+blocks*16)
	out[0] = byte(blocks)
	copy(out[1:], b)
	return out
}

func Register(a *core.App) {
	tracksT := store.NewTable[TrackRef](a.DB, "music_tracks")
	eng = &radioEngine{
		app:       a,
		tracksT:   tracksT,
		listeners: map[*streamListener]struct{}{},
		skipVotes: map[int64]bool{},
		skipCh:    make(chan struct{}, 1),
	}

	// ── HTTP MP3-поток (совместим с браузером, VLC, AIMP, Winamp, Foobar2000, Android-плеерами!)
	a.Route("GET /api/radio/stream.mp3", func(c *core.Ctx) error {
		const metaInt = 16384
		wantICY := strings.TrimSpace(c.R.Header.Get("Icy-MetaData")) == "1"
		siteName := strings.TrimSpace(a.Cfg.Str("site_name"))
		if siteName == "" {
			siteName = "DCMS Social"
		}

		h := c.W.Header()
		h.Set("Content-Type", "audio/mpeg")
		h.Set("Cache-Control", "no-cache, no-store, must-revalidate")
		h.Set("Connection", "close")
		h.Set("X-Accel-Buffering", "no") // отключаем буферизацию nginx для живого аудиопотока
		h.Set("icy-name", siteName+" Radio")
		h.Set("icy-genre", "Various")
		h.Set("icy-br", "128")
		if wantICY {
			h.Set("icy-metaint", fmt.Sprintf("%d", metaInt))
		}
		c.W.WriteHeader(http.StatusOK)

		flusher, _ := c.W.(http.Flusher)
		if flusher != nil {
			flusher.Flush()
		}

		l := eng.addListener()
		defer eng.removeListener(l)

		ctx := c.R.Context()
		bytesUntilMeta := metaInt
		var lastSentTitle string

		for {
			select {
			case <-ctx.Done():
				return nil
			case chunk := <-l.ch:
				if !wantICY {
					if _, err := c.W.Write(chunk); err != nil {
						return nil
					}
				} else {
					rem := chunk
					for len(rem) > 0 {
						take := len(rem)
						if take > bytesUntilMeta {
							take = bytesUntilMeta
						}
						if _, err := c.W.Write(rem[:take]); err != nil {
							return nil
						}
						rem = rem[take:]
						bytesUntilMeta -= take
						if bytesUntilMeta == 0 {
							eng.mu.Lock()
							title := eng.currentTitleLocked()
							eng.mu.Unlock()
							var meta []byte
							if title != lastSentTitle {
								meta = makeICYMetaBlock(title)
								lastSentTitle = title
							} else {
								meta = []byte{0}
							}
							if _, err := c.W.Write(meta); err != nil {
								return nil
							}
							bytesUntilMeta = metaInt
						}
					}
				}
				if flusher != nil {
					flusher.Flush()
				}
			}
		}
	})

	// ── Плейлист .m3u для открытия в 1 клик в VLC / AIMP / Winamp
	a.Route("GET /api/radio/playlist.m3u", func(c *core.Ctx) error {
		scheme := "http"
		if c.R.TLS != nil || strings.EqualFold(c.R.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		siteName := strings.TrimSpace(a.Cfg.Str("site_name"))
		if siteName == "" {
			siteName = "DCMS Social"
		}
		streamURL := fmt.Sprintf("%s://%s/api/radio/stream.mp3", scheme, c.R.Host)
		var buf bytes.Buffer
		buf.WriteString("#EXTM3U\n")
		buf.WriteString(fmt.Sprintf("#EXTINF:-1,%s Radio\n", siteName))
		buf.WriteString(streamURL + "\n")
		c.W.Header().Set("Content-Type", "audio/x-mpegurl; charset=utf-8")
		c.W.Header().Set("Content-Disposition", `attachment; filename="dcms-radio.m3u"`)
		_, _ = io.Copy(c.W, &buf)
		return nil
	})

	// ── Текущее состояние эфира + список доступных треков для заказа
	a.GET("/api/radio/state", func(c *core.Ctx) error {
		eng.mu.Lock()
		st := eng.stateLocked()
		eng.mu.Unlock()

		all := tracksT.All()
		sort.Slice(all, func(x, y int) bool { return all[x].Created > all[y].Created })
		if len(all) > 60 {
			all = all[:60]
		}
		catalog := make([]map[string]any, 0, len(all))
		for _, t := range all {
			catalog = append(catalog, map[string]any{
				"id":     t.ID,
				"title":  t.Title,
				"artist": t.Artist,
			})
		}
		st["catalog"] = catalog
		if me := c.User(); me != nil {
			st["balls"] = me.Balls
			st["can_force_skip"] = me.Level >= 1
		}
		return c.JSON(st)
	})

	// ── Заказать трек в очередь эфира (5 баллов)
	a.POST("/api/radio/order", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		var in struct {
			TrackID int64 `json:"track_id"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		tr, ok := tracksT.Get(in.TrackID)
		if !ok {
			return core.ErrNotFound("Трек не найден")
		}
		if _, err := os.Stat(eng.trackFilePath(tr.ID, tr.Ext)); err != nil {
			return core.ErrBad("Аудиофайл трека недоступен")
		}
		const cost = int64(5)
		if me.Balls < cost {
			return core.ErrBad("Для заказа трека нужно 5 баллов")
		}
		eng.mu.Lock()
		if len(eng.queue) >= 15 {
			eng.mu.Unlock()
			return core.ErrBad("Очередь заказов заполнена (макс. 15 треков)")
		}
		eng.queue = append(eng.queue, QueueItem{
			TrackID:   tr.ID,
			Title:     tr.Title,
			Artist:    tr.Artist,
			Ext:       tr.Ext,
			OrderedBy: me.ID,
			OrderNick: me.Nick,
		})
		a.T.Users.Update(me.ID, func(u *model.User) { u.Balls -= cost })
		eng.broadcastStateLocked()
		st := eng.stateLocked()
		eng.mu.Unlock()
		return c.JSON(map[string]any{"state": st, "balls": me.Balls - cost})
	}, core.Auth)

	// ── Голосовать за пропуск текущего трека (модератор/админ пропускает сразу)
	a.POST("/api/radio/skip", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		eng.mu.Lock()
		if eng.current == nil {
			eng.mu.Unlock()
			return core.ErrBad("Сейчас ничего не играет")
		}
		skipped := false
		if me.Level >= 1 {
			eng.triggerSkipLocked()
			skipped = true
		} else {
			eng.skipVotes[me.ID] = true
			need := 2
			if n := len(eng.listeners); n > 4 {
				need = (n + 1) / 2
			}
			if len(eng.skipVotes) >= need {
				eng.triggerSkipLocked()
				skipped = true
			}
		}
		eng.broadcastStateLocked()
		st := eng.stateLocked()
		eng.mu.Unlock()
		return c.JSON(map[string]any{"skipped": skipped, "state": st})
	}, core.Auth)

	// ── Чат эфира
	a.POST("/api/radio/chat", func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if b, ok := a.ActiveBan(me.ID, "all"); ok {
			return core.ErrForbidden("Вы заблокированы: " + b.Prich)
		}
		var in struct {
			Text string `json:"text"`
		}
		if err := c.Bind(&in); err != nil {
			return err
		}
		txt := strings.TrimSpace(in.Text)
		if txt == "" || utf8.RuneCountInString(txt) > 300 {
			return core.ErrBad("Сообщение от 1 до 300 символов")
		}
		eng.mu.Lock()
		eng.nextChatID++
		m := ChatMsg{ID: eng.nextChatID, User: a.Ref(me.ID), Text: txt, Time: core.Now()}
		eng.chat = append(eng.chat, m)
		if len(eng.chat) > 40 {
			eng.chat = eng.chat[len(eng.chat)-40:]
		}
		eng.mu.Unlock()
		a.Hub.Publish("radio", "radio_chat", m)
		return c.JSON(map[string]any{"msg": m})
	}, core.Auth)
}
