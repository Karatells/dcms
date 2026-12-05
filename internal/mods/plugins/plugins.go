// Package plugins — система внешних JS-плагинов (Goja + ES Modules) без перекомпиляции и перезапуска сервера.
// Поддерживает горячее включение/выключение, загрузку .zip из админки, декларативные настройки и собственные страницы в админке.
package plugins

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"dcms/internal/core"
	"dcms/internal/store"
)

// PluginRec — состояние установленного плагина в БД.
type PluginRec struct {
	store.Base
	Slug        string `json:"slug"`
	Enabled     bool   `json:"enabled"`
	ConfigJSON  string `json:"config_json"`
	InstalledAt int64  `json:"installed_at"`
	UpdatedAt   int64  `json:"updated_at"`
}

// PluginData — изолированное KV/коллекционное хранилище данных плагинов.
type PluginData struct {
	store.Base
	Plugin    string `json:"plugin"`
	Col       string `json:"col"`
	Key       string `json:"key"`
	ValueJSON string `json:"value_json"`
	Updated   int64  `json:"updated"`
}

// Manifest — описание плагина из файла plugin.json.
type Manifest struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Version     string          `json:"version"`
	Author      string          `json:"author"`
	Description string          `json:"description"`
	Permissions []string        `json:"permissions"`
	SSEEvents   []string        `json:"sse_events"`
	Menu        []MenuEntry     `json:"menu"`
	AdminPages  []AdminPageSpec `json:"admin_pages"`
	Widgets     []WidgetSpec    `json:"widgets"`
	Settings    []SettingSpec   `json:"settings"`
}

type WidgetSpec struct {
	ID    string `json:"id"`
	Slot  string `json:"slot"` // home | profile
	Title string `json:"title"`
}

type MenuEntry struct {
	Title   string `json:"title"`
	Href    string `json:"href"`
	Icon    string `json:"icon"`
	Section string `json:"section"` // media | games | more
}

type AdminPageSpec struct {
	Title string `json:"title"`
	Href  string `json:"href"`
	Icon  string `json:"icon"`
	Desc  string `json:"desc"`
}

type SettingSpec struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Type    string   `json:"type"` // text | number | bool | textarea | select
	Default any      `json:"default"`
	Help    string   `json:"help,omitempty"`
	Options []string `json:"options,omitempty"`
}

var (
	slugRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,39}$`)
	pluginsT *store.Table[PluginRec, *PluginRec]
	dataT    *store.Table[PluginData, *PluginData]
	mgr      *manager
)

type manager struct {
	app     *core.App
	dir     string
	mu      sync.RWMutex
	loaded  map[string]*loadedPlugin
	errors  map[string]string
}

func newManager(a *core.App) *manager {
	dir := filepath.Join(a.DataDir, "plugins")
	_ = os.MkdirAll(dir, 0o755)
	return &manager{
		app:    a,
		dir:    dir,
		loaded: map[string]*loadedPlugin{},
		errors: map[string]string{},
	}
}

func (m *manager) pluginDir(slug string) string {
	return filepath.Join(m.dir, slug)
}

func (m *manager) readManifest(slug string) (Manifest, error) {
	if !slugRe.MatchString(slug) {
		return Manifest{}, fmt.Errorf("некорректный id плагина: %q", slug)
	}
	raw, err := os.ReadFile(filepath.Join(m.pluginDir(slug), "plugin.json"))
	if err != nil {
		return Manifest{}, err
	}
	var mf Manifest
	if err := json.Unmarshal(raw, &mf); err != nil {
		return Manifest{}, fmt.Errorf("ошибка разбора plugin.json: %w", err)
	}
	if mf.ID == "" {
		mf.ID = slug
	}
	if mf.ID != slug {
		return Manifest{}, fmt.Errorf("id в plugin.json (%q) не совпадает с папкой (%q)", mf.ID, slug)
	}
	if mf.Name == "" {
		mf.Name = mf.ID
	}
	if mf.Version == "" {
		mf.Version = "1.0.0"
	}
	return mf, nil
}

func (m *manager) loadAllEnabled() {
	entries, err := os.ReadDir(m.dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if !e.IsDir() || !slugRe.MatchString(e.Name()) {
			continue
		}
		slug := e.Name()
		rec, ok := pluginsT.OneBy("slug", slug)
		if !ok {
			now := core.Now()
			rec = PluginRec{Slug: slug, Enabled: false, ConfigJSON: "{}", InstalledAt: now, UpdatedAt: now}
			pluginsT.Insert(&rec)
			continue
		}
		if rec.Enabled {
			_ = m.startPlugin(slug)
		}
	}
}

func (m *manager) getConfigMap(slug string, mf Manifest) map[string]any {
	out := map[string]any{}
	for _, s := range mf.Settings {
		out[s.Key] = s.Default
	}
	if rec, ok := pluginsT.OneBy("slug", slug); ok && strings.TrimSpace(rec.ConfigJSON) != "" {
		var saved map[string]any
		if json.Unmarshal([]byte(rec.ConfigJSON), &saved) == nil {
			for k, v := range saved {
				out[k] = v
			}
		}
	}
	return out
}

func (m *manager) saveConfigMap(slug string, cfg map[string]any) error {
	b, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	now := core.Now()
	if rec, ok := pluginsT.OneBy("slug", slug); ok {
		pluginsT.Update(rec.ID, func(r *PluginRec) {
			r.ConfigJSON = string(b)
			r.UpdatedAt = now
		})
	} else {
		pluginsT.Insert(&PluginRec{Slug: slug, Enabled: false, ConfigJSON: string(b), InstalledAt: now, UpdatedAt: now})
	}
	return nil
}

func (m *manager) stopPlugin(slug string) {
	m.mu.Lock()
	lp, ok := m.loaded[slug]
	delete(m.loaded, slug)
	m.mu.Unlock()
	if ok && lp != nil {
		lp.stop()
	}
}

func (m *manager) startPlugin(slug string) error {
	m.stopPlugin(slug)
	mf, err := m.readManifest(slug)
	if err != nil {
		m.mu.Lock()
		m.errors[slug] = err.Error()
		m.mu.Unlock()
		return err
	}
	lp, err := bootPlugin(m, slug, mf)
	if err != nil {
		m.mu.Lock()
		m.errors[slug] = err.Error()
		m.mu.Unlock()
		return err
	}
	m.mu.Lock()
	m.loaded[slug] = lp
	delete(m.errors, slug)
	m.mu.Unlock()
	return nil
}

func hasFile(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func Register(a *core.App) {
	pluginsT = store.NewTable[PluginRec](a.DB, "plugins").
		Index("slug", func(p *PluginRec) string { return p.Slug })
	dataT = store.NewTable[PluginData](a.DB, "plugin_data").
		Index("plugin", func(d *PluginData) string { return d.Plugin }).
		Index("pcol", func(d *PluginData) string { return store.Key(d.Plugin, d.Col) }).
		Index("pkey", func(d *PluginData) string { return store.Key(d.Plugin, d.Col, d.Key) })

	mgr = newManager(a)

	// После полной загрузки БД запускаем включённые плагины (через разовый старт в горутине после a.Start)
	a.Cron("plugins.boot", 365*24*3600*1e9, func(a *core.App) {
		mgr.loadAllEnabled()
	})
	// Загружаем сразу при первом обращении, если крон ещё не успел сработать
	var bootOnce sync.Once
	ensureBoot := func() { bootOnce.Do(func() { mgr.loadAllEnabled() }) }

	// ── Клиентский манифест активных плагинов (подгружается в app.js при старте)
	a.GET("/api/plugins/client", func(c *core.Ctx) error {
		ensureBoot()
		mgr.mu.RLock()
		slugs := make([]string, 0, len(mgr.loaded))
		for s := range mgr.loaded {
			slugs = append(slugs, s)
		}
		sort.Strings(slugs)
		items := make([]map[string]any, 0, len(slugs))
		for _, s := range slugs {
			lp := mgr.loaded[s]
			dir := mgr.pluginDir(s)
			items = append(items, map[string]any{
				"id":           lp.manifest.ID,
				"name":         lp.manifest.Name,
				"version":      lp.manifest.Version,
				"has_frontend": hasFile(filepath.Join(dir, "frontend.js")),
				"has_css":      hasFile(filepath.Join(dir, "style.css")),
				"menu":         lp.manifest.Menu,
				"admin_pages":  lp.manifest.AdminPages,
				"widgets":      lp.manifest.Widgets,
				"sse_events":   lp.manifest.SSEEvents,
				"config":       mgr.getConfigMap(s, lp.manifest),
			})
		}
		mgr.mu.RUnlock()
		return c.JSON(map[string]any{"plugins": items})
	})

	// ── Статика плагинов (/plugins/{slug}/{file...}): только frontend-файлы (backend.js и plugin.json запрещены!)
	a.Route("GET /plugins/{slug}/{file...}", func(c *core.Ctx) error {
		slug := c.Path("slug")
		rel := filepath.Clean("/" + c.Path("file"))
		rel = strings.TrimPrefix(rel, "/")
		if !slugRe.MatchString(slug) || rel == "" || strings.Contains(rel, "..") {
			return core.ErrNotFound()
		}
		base := strings.ToLower(filepath.Base(rel))
		if base == "backend.js" || base == "plugin.json" || strings.HasPrefix(base, ".") {
			return core.ErrForbidden("Доступ к серверному файлу плагина запрещён")
		}
		full := filepath.Join(mgr.pluginDir(slug), filepath.FromSlash(rel))
		if !hasFile(full) {
			return core.ErrNotFound()
		}
		ext := strings.ToLower(filepath.Ext(full))
		if ext == ".js" || ext == ".mjs" {
			c.W.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		} else if ext == ".css" {
			c.W.Header().Set("Content-Type", "text/css; charset=utf-8")
		} else if ct := mime.TypeByExtension(ext); ct != "" {
			c.W.Header().Set("Content-Type", ct)
		}
		c.W.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(c.W, c.R, full)
		return nil
	})

	// ── Динамический диспетчер API плагинов: /api/p/{slug}/{rest...}
	dispatch := func(c *core.Ctx) error {
		ensureBoot()
		slug := c.Path("slug")
		if !slugRe.MatchString(slug) {
			return core.ErrNotFound("Плагин не найден")
		}
		mgr.mu.RLock()
		lp, ok := mgr.loaded[slug]
		mgr.mu.RUnlock()
		if !ok || lp == nil {
			return core.ErrNotFound("Плагин не активен или не установлен")
		}
		sub := "/" + strings.TrimPrefix(c.Path("rest"), "/")
		return lp.handleHTTP(c, sub)
	}
	a.Route("/api/p/{slug}/{rest...}", dispatch)
	a.Route("/api/p/{slug}", dispatch)

	// ─────────────────────────── Админ-API управления плагинами
	needAdmin := func(c *core.Ctx) error {
		me, err := c.Need()
		if err != nil {
			return err
		}
		if me.Level < 3 && !c.Can("adm_set_sys") {
			return core.ErrForbidden("Требуются права администратора")
		}
		return nil
	}

	// Список всех установленных плагинов
	a.GET("/api/admin/plugins", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		ensureBoot()
		entries, _ := os.ReadDir(mgr.dir)
		out := make([]map[string]any, 0, len(entries))
		for _, e := range entries {
			if !e.IsDir() || !slugRe.MatchString(e.Name()) {
				continue
			}
			slug := e.Name()
			mf, mfErr := mgr.readManifest(slug)
			rec, ok := pluginsT.OneBy("slug", slug)
			if !ok {
				now := core.Now()
				rec = PluginRec{Slug: slug, Enabled: false, ConfigJSON: "{}", InstalledAt: now, UpdatedAt: now}
				pluginsT.Insert(&rec)
			}
			mgr.mu.RLock()
			lp := mgr.loaded[slug]
			lastErr := mgr.errors[slug]
			mgr.mu.RUnlock()
			if mfErr != nil && lastErr == "" {
				lastErr = mfErr.Error()
			}
			var logs []string
			if lp != nil {
				logs = lp.getLogs()
			}
			dir := mgr.pluginDir(slug)
			out = append(out, map[string]any{
				"id":           slug,
				"manifest":     mf,
				"enabled":      rec.Enabled,
				"running":      lp != nil,
				"has_backend":  hasFile(filepath.Join(dir, "backend.js")),
				"has_frontend": hasFile(filepath.Join(dir, "frontend.js")),
				"has_css":      hasFile(filepath.Join(dir, "style.css")),
				"config":       mgr.getConfigMap(slug, mf),
				"error":        lastErr,
				"logs":         logs,
				"installed_at": rec.InstalledAt,
			})
		}
		sort.Slice(out, func(i, j int) bool { return out[i]["id"].(string) < out[j]["id"].(string) })
		return c.JSON(map[string]any{"items": out, "catalog": listBuiltins(mgr), "dir": mgr.dir})
	}, core.Auth)

	// Включить / выключить плагин на лету
	a.POST("/api/admin/plugins/{slug}/toggle", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		if !slugRe.MatchString(slug) {
			return core.ErrBad("Некорректный ID плагина")
		}
		rec, ok := pluginsT.OneBy("slug", slug)
		if !ok {
			return core.ErrNotFound("Плагин не найден")
		}
		next := !rec.Enabled
		if next {
			if err := mgr.startPlugin(slug); err != nil {
				return core.ErrBad("Ошибка запуска плагина: " + err.Error())
			}
		} else {
			mgr.stopPlugin(slug)
		}
		pluginsT.Update(rec.ID, func(r *PluginRec) {
			r.Enabled = next
			r.UpdatedAt = core.Now()
		})
		return c.JSON(map[string]any{"ok": true, "enabled": next})
	}, core.Auth)

	// Горячая перезагрузка кода плагина с диска
	a.POST("/api/admin/plugins/{slug}/reload", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		if err := mgr.startPlugin(slug); err != nil {
			return core.ErrBad("Ошибка перезагрузки: " + err.Error())
		}
		if rec, ok := pluginsT.OneBy("slug", slug); ok {
			pluginsT.Update(rec.ID, func(r *PluginRec) {
				r.Enabled = true
				r.UpdatedAt = core.Now()
			})
		}
		return c.OK()
	}, core.Auth)

	// Сохранить настройки плагина из админки
	a.PUT("/api/admin/plugins/{slug}/config", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		mf, err := mgr.readManifest(slug)
		if err != nil {
			return core.ErrNotFound("Плагин не найден")
		}
		var in map[string]any
		if err := c.Bind(&in); err != nil {
			return err
		}
		curCfg := mgr.getConfigMap(slug, mf)
		for k, v := range in {
			curCfg[k] = v
		}
		if err := mgr.saveConfigMap(slug, curCfg); err != nil {
			return core.ErrBad(err.Error())
		}
		return c.JSON(map[string]any{"ok": true, "config": curCfg})
	}, core.Auth)

	// Загрузка плагина из .zip архива
	a.POST("/api/admin/plugins/upload", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		f, hdr, err := c.R.FormFile("file")
		if err != nil {
			return core.ErrBad("Прикрепите .zip архив с плагином")
		}
		defer f.Close()
		if hdr.Size > 10<<20 {
			return core.ErrBad("Максимальный размер архива плагина — 10 МБ")
		}
		raw, err := io.ReadAll(io.LimitReader(f, (10<<20)+1))
		if err != nil || len(raw) > 10<<20 {
			return core.ErrBad("Не удалось прочитать архив")
		}
		slug, err := installZip(mgr, raw)
		if err != nil {
			return core.ErrBad(err.Error())
		}
		return c.JSON(map[string]any{"ok": true, "id": slug})
	}, core.Auth)

	// Установить встроенный демо-плагин в 1 клик (совместимость)
	a.POST("/api/admin/plugins/install-demo", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		if err := installDemoPlugin(mgr); err != nil {
			return core.ErrBad(err.Error())
		}
		return c.JSON(map[string]any{"ok": true, "id": "hello-board"})
	}, core.Auth)

	// Установить любой встроенный плагин из каталога в 1 клик
	a.POST("/api/admin/plugins-builtin/{slug}/install", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		if err := installBuiltin(mgr, slug); err != nil {
			return core.ErrBad(err.Error())
		}
		return c.JSON(map[string]any{"ok": true, "id": slug})
	}, core.Auth)

	// Скачать встроенный плагин как .zip архив
	a.GET("/api/admin/plugins-builtin/{slug}/download", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		raw, err := zipBuiltin(slug)
		if err != nil {
			return core.ErrNotFound(err.Error())
		}
		c.W.Header().Set("Content-Type", "application/zip")
		c.W.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.zip"`, slug))
		_, _ = c.W.Write(raw)
		return nil
	}, core.Auth)

	// Удалить плагин полностью
	a.DELETE("/api/admin/plugins/{slug}", func(c *core.Ctx) error {
		if err := needAdmin(c); err != nil {
			return err
		}
		slug := c.Path("slug")
		if !slugRe.MatchString(slug) {
			return core.ErrBad("Некорректный ID плагина")
		}
		mgr.stopPlugin(slug)
		_ = os.RemoveAll(mgr.pluginDir(slug))
		pluginsT.DeleteBy("slug", slug)
		dataT.DeleteBy("plugin", slug)
		mgr.mu.Lock()
		delete(mgr.errors, slug)
		mgr.mu.Unlock()
		return c.OK()
	}, core.Auth)
}

// installZip безопасно распаковывает .zip архив с плагином, поддерживая как плоский архив, так и обёрнутый в 1 папку.
func installZip(m *manager, raw []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return "", fmt.Errorf("некорректный ZIP-архив: %w", err)
	}
	// Ищем plugin.json (в корне или на 1 уровень глубже)
	var prefix string
	var mfRaw []byte
	for _, f := range zr.File {
		name := strings.TrimPrefix(filepath.ToSlash(f.Name), "./")
		if name == "plugin.json" {
			rc, err := f.Open()
			if err != nil {
				return "", err
			}
			mfRaw, _ = io.ReadAll(io.LimitReader(rc, 256<<10))
			rc.Close()
			prefix = ""
			break
		}
		parts := strings.Split(name, "/")
		if len(parts) == 2 && parts[1] == "plugin.json" {
			rc, err := f.Open()
			if err != nil {
				return "", err
			}
			mfRaw, _ = io.ReadAll(io.LimitReader(rc, 256<<10))
			rc.Close()
			prefix = parts[0] + "/"
			break
		}
	}
	if len(mfRaw) == 0 {
		return "", fmt.Errorf("в архиве не найден plugin.json")
	}
	var mf Manifest
	if err := json.Unmarshal(mfRaw, &mf); err != nil {
		return "", fmt.Errorf("ошибка в plugin.json: %w", err)
	}
	if !slugRe.MatchString(mf.ID) {
		return "", fmt.Errorf("некорректный id плагина %q (допустимы a-z, 0-9, -, _)", mf.ID)
	}

	m.stopPlugin(mf.ID)
	destDir := m.pluginDir(mf.ID)
	_ = os.RemoveAll(destDir)
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", err
	}

	var totalSize int64
	for _, f := range zr.File {
		name := strings.TrimPrefix(filepath.ToSlash(f.Name), "./")
		if prefix != "" {
			if !strings.HasPrefix(name, prefix) {
				continue
			}
			name = strings.TrimPrefix(name, prefix)
		}
		if name == "" || strings.HasSuffix(name, "/") || strings.Contains(name, "..") {
			continue
		}
		clean := filepath.Clean(filepath.FromSlash(name))
		if filepath.IsAbs(clean) || strings.HasPrefix(clean, "..") {
			continue
		}
		target := filepath.Join(destDir, clean)
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return "", err
		}
		rc, err := f.Open()
		if err != nil {
			return "", err
		}
		out, err := os.Create(target)
		if err != nil {
			rc.Close()
			return "", err
		}
		n, copyErr := io.Copy(out, io.LimitReader(rc, 5<<20))
		out.Close()
		rc.Close()
		if copyErr != nil {
			return "", copyErr
		}
		totalSize += n
		if totalSize > 15<<20 {
			_ = os.RemoveAll(destDir)
			return "", fmt.Errorf("распакованный плагин превышает 15 МБ")
		}
	}

	now := core.Now()
	if rec, ok := pluginsT.OneBy("slug", mf.ID); ok {
		pluginsT.Update(rec.ID, func(r *PluginRec) { r.UpdatedAt = now })
		if rec.Enabled {
			_ = m.startPlugin(mf.ID)
		}
	} else {
		pluginsT.Insert(&PluginRec{Slug: mf.ID, Enabled: false, ConfigJSON: "{}", InstalledAt: now, UpdatedAt: now})
	}
	return mf.ID, nil
}
