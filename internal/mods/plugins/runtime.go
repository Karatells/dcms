package plugins

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dop251/goja"

	"dcms/internal/core"
	"dcms/internal/model"
	"dcms/internal/store"
)

type pluginRoute struct {
	method  string
	parts   []string
	handler goja.Callable
}

type memEntry struct {
	val    any
	expAt  int64 // unix sec; 0 = бессрочно
}

type loadedPlugin struct {
	mgr      *manager
	slug     string
	manifest Manifest
	perms    map[string]bool

	mu      sync.Mutex
	vm      *goja.Runtime
	routes  []pluginRoute
	logs    []string
	stopCh  chan struct{}
	stopped bool
	unhooks []func()

	memMu sync.RWMutex
	mem   map[string]memEntry
}

func (p *loadedPlugin) addLog(msg string) {
	line := fmt.Sprintf("[%s] %s", time.Now().Format("15:04:05"), msg)
	p.logs = append(p.logs, line)
	if len(p.logs) > 80 {
		p.logs = p.logs[len(p.logs)-80:]
	}
}

func (p *loadedPlugin) getLogs() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	cp := make([]string, len(p.logs))
	copy(cp, p.logs)
	return cp
}

func (p *loadedPlugin) stop() {
	p.mu.Lock()
	if !p.stopped {
		p.stopped = true
		close(p.stopCh)
		for _, fn := range p.unhooks {
			fn()
		}
		p.unhooks = nil
	}
	p.mu.Unlock()
}

func (p *loadedPlugin) hasPerm(name string) bool {
	return p.perms[name]
}

func bootPlugin(m *manager, slug string, mf Manifest) (*loadedPlugin, error) {
	perms := map[string]bool{}
	for _, pm := range mf.Permissions {
		perms[strings.TrimSpace(strings.ToLower(pm))] = true
	}
	lp := &loadedPlugin{
		mgr:      m,
		slug:     slug,
		manifest: mf,
		perms:    perms,
		stopCh:   make(chan struct{}),
		mem:      map[string]memEntry{},
	}

	backendPath := filepath.Join(m.pluginDir(slug), "backend.js")
	if !hasFile(backendPath) {
		lp.addLog("Запущен (только фронтенд, без backend.js)")
		return lp, nil
	}
	codeBytes, err := os.ReadFile(backendPath)
	if err != nil {
		return nil, err
	}

	vm := goja.New()
	lp.vm = vm

	// Создаём песочный API-объект `dcms`
	dcmsObj := vm.NewObject()
	_ = dcmsObj.Set("id", slug)
	_ = dcmsObj.Set("version", mf.Version)
	_ = dcmsObj.Set("now", func() int64 { return core.Now() })
	_ = dcmsObj.Set("log", func(call goja.FunctionCall) goja.Value {
		parts := make([]string, 0, len(call.Arguments))
		for _, a := range call.Arguments {
			parts = append(parts, a.String())
		}
		lp.addLog(strings.Join(parts, " "))
		return goja.Undefined()
	})
	_ = dcmsObj.Set("error", func(code int, msg string) map[string]any {
		return map[string]any{"__status": code, "error": msg}
	})

	// dcms.route(method, pattern, handler)
	_ = dcmsObj.Set("route", func(call goja.FunctionCall) goja.Value {
		if len(call.Arguments) < 3 {
			panic(vm.NewTypeError("dcms.route требует (method, pattern, handler)"))
		}
		method := strings.ToUpper(strings.TrimSpace(call.Argument(0).String()))
		pat := strings.TrimSpace(call.Argument(1).String())
		if !strings.HasPrefix(pat, "/") {
			pat = "/" + pat
		}
		fn, ok := goja.AssertFunction(call.Argument(2))
		if !ok {
			panic(vm.NewTypeError("третий аргумент dcms.route должен быть функцией"))
		}
		parts := splitPath(pat)
		lp.routes = append(lp.routes, pluginRoute{method: method, parts: parts, handler: fn})
		return goja.Undefined()
	})

	// dcms.config
	cfgObj := vm.NewObject()
	_ = cfgObj.Set("all", func() map[string]any {
		return m.getConfigMap(slug, mf)
	})
	_ = cfgObj.Set("get", func(key string) any {
		return m.getConfigMap(slug, mf)[key]
	})
	_ = cfgObj.Set("set", func(key string, val any) bool {
		cur := m.getConfigMap(slug, mf)
		cur[key] = val
		return m.saveConfigMap(slug, cur) == nil
	})
	_ = dcmsObj.Set("config", cfgObj)

	// dcms.store (изолированное хранилище плагина в MariaDB)
	storeObj := vm.NewObject()
	_ = storeObj.Set("get", func(col, key string) any {
		if !lp.hasPerm("store") {
			panic(vm.NewTypeError("нет права 'store' в plugin.json"))
		}
		rec, ok := dataT.OneBy("pkey", store.Key(slug, col, key))
		if !ok {
			return nil
		}
		var out any
		_ = json.Unmarshal([]byte(rec.ValueJSON), &out)
		return out
	})
	_ = storeObj.Set("set", func(col, key string, val any) bool {
		if !lp.hasPerm("store") {
			panic(vm.NewTypeError("нет права 'store' в plugin.json"))
		}
		b, err := json.Marshal(val)
		if err != nil {
			return false
		}
		now := core.Now()
		if rec, ok := dataT.OneBy("pkey", store.Key(slug, col, key)); ok {
			dataT.Update(rec.ID, func(d *PluginData) {
				d.ValueJSON = string(b)
				d.Updated = now
			})
		} else {
			dataT.Insert(&PluginData{Plugin: slug, Col: col, Key: key, ValueJSON: string(b), Updated: now})
		}
		return true
	})
	_ = storeObj.Set("del", func(col, key string) bool {
		if !lp.hasPerm("store") {
			panic(vm.NewTypeError("нет права 'store' в plugin.json"))
		}
		return dataT.DeleteBy("pkey", store.Key(slug, col, key)) > 0
	})
	_ = storeObj.Set("list", func(col string) []map[string]any {
		if !lp.hasPerm("store") {
			panic(vm.NewTypeError("нет права 'store' в plugin.json"))
		}
		rows := dataT.By("pcol", store.Key(slug, col))
		sort.Slice(rows, func(i, j int) bool { return rows[i].Updated > rows[j].Updated })
		out := make([]map[string]any, 0, len(rows))
		for _, r := range rows {
			var v any
			_ = json.Unmarshal([]byte(r.ValueJSON), &v)
			out = append(out, map[string]any{
				"key":     r.Key,
				"value":   v,
				"updated": r.Updated,
			})
		}
		return out
	})
	_ = storeObj.Set("count", func(col string) int {
		if !lp.hasPerm("store") {
			panic(vm.NewTypeError("нет права 'store' в plugin.json"))
		}
		return len(dataT.By("pcol", store.Key(slug, col)))
	})
	_ = dcmsObj.Set("store", storeObj)

	// dcms.users
	usersObj := vm.NewObject()
	_ = usersObj.Set("ref", func(uid int64) model.UserRef {
		return m.app.Ref(uid)
	})
	_ = usersObj.Set("get", func(uid int64) map[string]any {
		u, ok := m.app.T.Users.Get(uid)
		if !ok {
			return nil
		}
		return map[string]any{
			"id":     u.ID,
			"nick":   u.Nick,
			"level":  u.Level,
			"balls":  u.Balls,
			"money":  u.Money,
			"is_vip": u.VIPUntil > core.Now(),
		}
	})
	_ = usersObj.Set("addBalls", func(uid, delta int64) bool {
		if !lp.hasPerm("users") {
			panic(vm.NewTypeError("нет права 'users' в plugin.json"))
		}
		ok := false
		m.app.T.Users.Update(uid, func(u *model.User) {
			if u.Balls+delta >= 0 {
				u.Balls += delta
				ok = true
			}
		})
		return ok
	})
	_ = usersObj.Set("addMoney", func(uid, delta int64) bool {
		if !lp.hasPerm("users") {
			panic(vm.NewTypeError("нет права 'users' в plugin.json"))
		}
		ok := false
		m.app.T.Users.Update(uid, func(u *model.User) {
			if u.Money+delta >= 0 {
				u.Money += delta
				ok = true
			}
		})
		return ok
	})
	_ = dcmsObj.Set("users", usersObj)

	// dcms.sse
	sseObj := vm.NewObject()
	_ = sseObj.Set("publish", func(topic, event string, data any) {
		if !lp.hasPerm("sse") {
			panic(vm.NewTypeError("нет права 'sse' в plugin.json"))
		}
		m.app.Hub.Publish(topic, event, data)
	})
	_ = sseObj.Set("toUser", func(uid int64, event string, data any) {
		if !lp.hasPerm("sse") {
			panic(vm.NewTypeError("нет права 'sse' в plugin.json"))
		}
		m.app.Hub.ToUser(uid, event, data)
	})
	_ = dcmsObj.Set("sse", sseObj)

	// dcms.notify
	_ = dcmsObj.Set("notify", func(fromUID, toUID int64, typ string, objID int64) {
		if !lp.hasPerm("notify") {
			panic(vm.NewTypeError("нет права 'notify' в plugin.json"))
		}
		m.app.Notify(fromUID, toUID, typ, objID, false)
	})

	// dcms.cron(intervalSec, fn)
	_ = dcmsObj.Set("cron", func(call goja.FunctionCall) goja.Value {
		if !lp.hasPerm("cron") {
			panic(vm.NewTypeError("нет права 'cron' в plugin.json"))
		}
		if len(call.Arguments) < 2 {
			panic(vm.NewTypeError("dcms.cron требует (intervalSec, fn)"))
		}
		sec := call.Argument(0).ToInteger()
		if sec < 10 {
			sec = 10
		}
		fn, ok := goja.AssertFunction(call.Argument(1))
		if !ok {
			panic(vm.NewTypeError("второй аргумент dcms.cron должен быть функцией"))
		}
		go func() {
			tk := time.NewTicker(time.Duration(sec) * time.Second)
			defer tk.Stop()
			for {
				select {
				case <-lp.stopCh:
					return
				case <-tk.C:
					lp.mu.Lock()
					if lp.stopped {
						lp.mu.Unlock()
						return
					}
					timer := time.AfterFunc(3*time.Second, func() { vm.Interrupt("cron timeout") })
					_, cerr := fn(goja.Undefined())
					timer.Stop()
					vm.ClearInterrupt()
					if cerr != nil {
						lp.addLog("cron error: " + cerr.Error())
					}
					lp.mu.Unlock()
				}
			}
		}()
		return goja.Undefined()
	})

	// dcms.mem — быстрый in-memory кеш с TTL (без нагрузки на БД; для онлайна, координат, временных комнат)
	memObj := vm.NewObject()
	_ = memObj.Set("get", func(key string) any {
		now := core.Now()
		lp.memMu.RLock()
		e, ok := lp.mem[key]
		lp.memMu.RUnlock()
		if !ok {
			return nil
		}
		if e.expAt > 0 && e.expAt <= now {
			lp.memMu.Lock()
			delete(lp.mem, key)
			lp.memMu.Unlock()
			return nil
		}
		return e.val
	})
	_ = memObj.Set("set", func(call goja.FunctionCall) goja.Value {
		if len(call.Arguments) < 2 {
			return vm.ToValue(false)
		}
		key := call.Argument(0).String()
		val := call.Argument(1).Export()
		var exp int64
		if len(call.Arguments) >= 3 {
			ttl := call.Argument(2).ToInteger()
			if ttl > 0 {
				exp = core.Now() + ttl
			}
		}
		lp.memMu.Lock()
		if len(lp.mem) > 5000 {
			// Лёгкая зачистка просроченных записей
			now := core.Now()
			for k, v := range lp.mem {
				if v.expAt > 0 && v.expAt <= now {
					delete(lp.mem, k)
				}
			}
		}
		lp.mem[key] = memEntry{val: val, expAt: exp}
		lp.memMu.Unlock()
		return vm.ToValue(true)
	})
	_ = memObj.Set("del", func(key string) bool {
		lp.memMu.Lock()
		_, existed := lp.mem[key]
		delete(lp.mem, key)
		lp.memMu.Unlock()
		return existed
	})
	_ = memObj.Set("all", func(prefix string) []map[string]any {
		now := core.Now()
		lp.memMu.RLock()
		out := make([]map[string]any, 0)
		for k, v := range lp.mem {
			if prefix != "" && !strings.HasPrefix(k, prefix) {
				continue
			}
			if v.expAt > 0 && v.expAt <= now {
				continue
			}
			out = append(out, map[string]any{"key": k, "value": v.val})
		}
		lp.memMu.RUnlock()
		return out
	})
	_ = dcmsObj.Set("mem", memObj)

	// dcms.on(event, fn) — подписка на серверные события движка (login, notify, like, ...)
	_ = dcmsObj.Set("on", func(call goja.FunctionCall) goja.Value {
		if !lp.hasPerm("hooks") {
			panic(vm.NewTypeError("нет права 'hooks' в plugin.json"))
		}
		if len(call.Arguments) < 2 {
			panic(vm.NewTypeError("dcms.on требует (event, fn)"))
		}
		evName := strings.TrimSpace(call.Argument(0).String())
		fn, ok := goja.AssertFunction(call.Argument(1))
		if !ok {
			panic(vm.NewTypeError("второй аргумент dcms.on должен быть функцией"))
		}
		unsub := m.app.Hook(evName, func(data map[string]any) {
			lp.mu.Lock()
			if lp.stopped {
				lp.mu.Unlock()
				return
			}
			timer := time.AfterFunc(2*time.Second, func() { vm.Interrupt("hook timeout") })
			_, herr := fn(goja.Undefined(), vm.ToValue(data))
			timer.Stop()
			vm.ClearInterrupt()
			if herr != nil {
				lp.addLog("hook[" + evName + "] error: " + herr.Error())
			}
			lp.mu.Unlock()
		})
		lp.unhooks = append(lp.unhooks, unsub)
		return goja.Undefined()
	})

	// dcms.files — безопасная загрузка и удаление файлов плагина в uploads/
	filesObj := vm.NewObject()
	allowedExts := map[string]bool{"jpg": true, "jpeg": true, "png": true, "gif": true, "webp": true, "svg": true, "txt": true, "json": true}
	_ = filesObj.Set("save", func(b64, ext, subdir string) map[string]any {
		if !lp.hasPerm("files") {
			panic(vm.NewTypeError("нет права 'files' в plugin.json"))
		}
		ext = strings.TrimPrefix(strings.ToLower(strings.TrimSpace(ext)), ".")
		if !allowedExts[ext] {
			return map[string]any{"error": "недопустимое расширение файла"}
		}
		if idx := strings.Index(b64, ","); idx > 0 && strings.HasPrefix(b64, "data:") {
			b64 = b64[idx+1:]
		}
		raw, err := base64.StdEncoding.DecodeString(b64)
		if err != nil || len(raw) == 0 || len(raw) > 5<<20 {
			return map[string]any{"error": "ошибка декодирования файла или превышен лимит 5 МБ"}
		}
		sub := strings.Trim(filepath.ToSlash(filepath.Clean("/"+subdir)), "/")
		if strings.Contains(sub, "..") {
			sub = ""
		}
		fname := fmt.Sprintf("f_%d_%d.%s", core.Now(), time.Now().UnixNano()%100000, ext)
		rel := "uploads/" + fname
		if sub != "" {
			rel = "uploads/" + sub + "/" + fname
		}
		full := filepath.Join(m.pluginDir(slug), filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			return map[string]any{"error": err.Error()}
		}
		if err := os.WriteFile(full, raw, 0o644); err != nil {
			return map[string]any{"error": err.Error()}
		}
		return map[string]any{"ok": true, "path": rel, "url": "/plugins/" + slug + "/" + rel}
	})
	_ = filesObj.Set("del", func(rel string) bool {
		if !lp.hasPerm("files") {
			panic(vm.NewTypeError("нет права 'files' в plugin.json"))
		}
		clean := strings.TrimPrefix(filepath.ToSlash(filepath.Clean("/"+rel)), "/")
		if !strings.HasPrefix(clean, "uploads/") || strings.Contains(clean, "..") {
			return false
		}
		return os.Remove(filepath.Join(m.pluginDir(slug), filepath.FromSlash(clean))) == nil
	})
	_ = dcmsObj.Set("files", filesObj)

	_ = vm.Set("dcms", dcmsObj)

	// console.log алиас → dcms.log
	consoleObj := vm.NewObject()
	_ = consoleObj.Set("log", func(call goja.FunctionCall) goja.Value {
		parts := make([]string, 0, len(call.Arguments))
		for _, a := range call.Arguments {
			parts = append(parts, a.String())
		}
		lp.addLog(strings.Join(parts, " "))
		return goja.Undefined()
	})
	_ = vm.Set("console", consoleObj)

	// Выполняем backend.js с защитой от зависания (3 сек)
	timer := time.AfterFunc(3*time.Second, func() { vm.Interrupt("init timeout") })
	_, runErr := vm.RunString(string(codeBytes))
	timer.Stop()
	vm.ClearInterrupt()
	if runErr != nil {
		lp.stop()
		return nil, fmt.Errorf("ошибка инициализации backend.js: %w", runErr)
	}

	lp.addLog(fmt.Sprintf("Запущен (%d маршрутов)", len(lp.routes)))
	return lp, nil
}

func splitPath(p string) []string {
	p = strings.Trim(p, "/")
	if p == "" {
		return nil
	}
	return strings.Split(p, "/")
}

func matchRoute(patParts, reqParts []string) (map[string]string, bool) {
	if len(patParts) != len(reqParts) {
		return nil, false
	}
	params := map[string]string{}
	for i := range patParts {
		if strings.HasPrefix(patParts[i], ":") {
			params[patParts[i][1:]] = reqParts[i]
		} else if patParts[i] != reqParts[i] {
			return nil, false
		}
	}
	return params, true
}

func (p *loadedPlugin) handleHTTP(c *core.Ctx, subPath string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.vm == nil || p.stopped {
		return core.ErrNotFound("У плагина нет серверных маршрутов")
	}

	reqParts := splitPath(subPath)
	method := strings.ToUpper(c.R.Method)
	var matched *pluginRoute
	var params map[string]string
	for i := range p.routes {
		r := &p.routes[i]
		if r.method != "ANY" && r.method != method {
			continue
		}
		if pr, ok := matchRoute(r.parts, reqParts); ok {
			matched = r
			params = pr
			break
		}
	}
	if matched == nil {
		return core.ErrNotFound("Маршрут плагина не найден")
	}

	// Парсим JSON или multipart/form-data тело (если есть)
	var body any
	filesMap := map[string]any{}
	if c.R.Body != nil && (method == "POST" || method == "PUT" || method == "PATCH") {
		ctHdr := c.R.Header.Get("Content-Type")
		if strings.HasPrefix(ctHdr, "multipart/form-data") {
			if err := c.R.ParseMultipartForm(8 << 20); err == nil && c.R.MultipartForm != nil {
				bm := map[string]any{}
				for k, vals := range c.R.MultipartForm.Value {
					if len(vals) > 0 {
						bm[k] = vals[0]
					}
				}
				body = bm
				for k, fhs := range c.R.MultipartForm.File {
					if len(fhs) == 0 {
						continue
					}
					fh := fhs[0]
					if fh.Size > 5<<20 {
						continue
					}
					if f, err := fh.Open(); err == nil {
						raw, _ := io.ReadAll(io.LimitReader(f, 5<<20))
						f.Close()
						filesMap[k] = map[string]any{
							"name":     filepath.Base(fh.Filename),
							"ext":      strings.TrimPrefix(strings.ToLower(filepath.Ext(fh.Filename)), "."),
							"size":     len(raw),
							"mime":     http.DetectContentType(raw),
							"data_b64": base64.StdEncoding.EncodeToString(raw),
						}
					}
				}
			}
		} else {
			raw, _ := io.ReadAll(io.LimitReader(c.R.Body, 1<<20))
			if len(bytes.TrimSpace(raw)) > 0 {
				_ = json.Unmarshal(raw, &body)
			}
		}
	}

	query := map[string]string{}
	for k, vals := range c.R.URL.Query() {
		if len(vals) > 0 {
			query[k] = vals[0]
		}
	}

	var userObj any
	isAdmin := false
	if me := c.User(); me != nil {
		isAdmin = me.Level >= 3 || c.Can("adm_set_sys")
		userObj = map[string]any{
			"id":      me.ID,
			"nick":    me.Nick,
			"level":   me.Level,
			"balls":   me.Balls,
			"money":   me.Money,
			"is_vip":  me.VIPUntil > core.Now(),
			"isAdmin": isAdmin,
		}
	}

	ctxMap := map[string]any{
		"method":  method,
		"path":    subPath,
		"params":  params,
		"query":   query,
		"body":    body,
		"files":   filesMap,
		"user":    userObj,
		"isAdmin": isAdmin,
	}

	timer := time.AfterFunc(3*time.Second, func() { p.vm.Interrupt("request timeout") })
	resVal, err := matched.handler(goja.Undefined(), p.vm.ToValue(ctxMap))
	timer.Stop()
	p.vm.ClearInterrupt()
	if err != nil {
		p.addLog("HTTP " + method + " " + subPath + ": " + err.Error())
		return core.Err(500, "Ошибка плагина: "+err.Error())
	}

	exported := resVal.Export()
	if m, ok := exported.(map[string]any); ok {
		if st, has := m["__status"]; has {
			code := 400
			switch v := st.(type) {
			case int:
				code = v
			case int64:
				code = int(v)
			case float64:
				code = int(v)
			}
			msg, _ := m["error"].(string)
			if msg == "" {
				msg = "Ошибка плагина"
			}
			return core.Err(code, msg)
		}
	}
	if exported == nil {
		return c.OK()
	}
	return c.JSON(exported)
}
