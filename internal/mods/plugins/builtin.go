package plugins

import (
	"archive/zip"
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"

	"dcms/internal/core"
)

//go:embed all:builtin
var builtinFS embed.FS

type builtinEntry struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Author      string `json:"author"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
	Builtin     bool   `json:"builtin"`
}

// listBuiltins возвращает список всех встроенных плагинов из каталога builtin/ (плюс hello-board).
func listBuiltins(m *manager) []builtinEntry {
	out := []builtinEntry{}
	entries, err := fs.ReadDir(builtinFS, "builtin")
	if err == nil {
		for _, e := range entries {
			if !e.IsDir() || !slugRe.MatchString(e.Name()) {
				continue
			}
			slug := e.Name()
			raw, err := fs.ReadFile(builtinFS, path.Join("builtin", slug, "plugin.json"))
			if err != nil {
				continue
			}
			var mf Manifest
			if json.Unmarshal(raw, &mf) != nil {
				continue
			}
			if mf.ID == "" {
				mf.ID = slug
			}
			out = append(out, builtinEntry{
				ID:          mf.ID,
				Name:        mf.Name,
				Version:     mf.Version,
				Author:      mf.Author,
				Description: mf.Description,
				Installed:   hasFile(filepath.Join(m.pluginDir(mf.ID), "plugin.json")),
				Builtin:     true,
			})
		}
	}
	// Добавляем демо-плагин hello-board, если он не в builtin/
	hasDemo := false
	for _, b := range out {
		if b.ID == "hello-board" {
			hasDemo = true
			break
		}
	}
	if !hasDemo {
		out = append(out, builtinEntry{
			ID:          "hello-board",
			Name:        "Доска объявлений (Демо-плагин)",
			Version:     "1.0.0",
			Author:      "DCMS Social",
			Description: "Полнофункциональный пример внешнего JS-плагина: своё API, хранилище, SSE, настройки и страница модерации в админке.",
			Installed:   hasFile(filepath.Join(m.pluginDir("hello-board"), "plugin.json")),
			Builtin:     true,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		// Новые игровые плагины показываем первыми
		rank := func(id string) int {
			switch id {
			case "dcms-city":
				return 0
			case "sunny-farm":
				return 1
			default:
				return 2
			}
		}
		if rank(out[i].ID) != rank(out[j].ID) {
			return rank(out[i].ID) < rank(out[j].ID)
		}
		return out[i].ID < out[j].ID
	})
	return out
}

// installBuiltin распаковывает встроенный плагин в папку плагинов сервера, включает и запускает его.
func installBuiltin(m *manager, slug string) error {
	if slug == "hello-board" {
		return installDemoPlugin(m)
	}
	if !slugRe.MatchString(slug) {
		return fmt.Errorf("некорректный ID плагина: %q", slug)
	}
	root := path.Join("builtin", slug)
	if _, err := fs.ReadFile(builtinFS, path.Join(root, "plugin.json")); err != nil {
		return fmt.Errorf("встроенный плагин %q не найден", slug)
	}

	m.stopPlugin(slug)
	destDir := m.pluginDir(slug)
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return err
	}

	err := fs.WalkDir(builtinFS, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel := strings.TrimPrefix(p, root)
		rel = strings.TrimPrefix(rel, "/")
		if rel == "" {
			return nil
		}
		target := filepath.Join(destDir, filepath.FromSlash(rel))
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := fs.ReadFile(builtinFS, p)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
	if err != nil {
		return err
	}

	now := core.Now()
	if rec, ok := pluginsT.OneBy("slug", slug); ok {
		pluginsT.Update(rec.ID, func(r *PluginRec) {
			r.Enabled = true
			r.UpdatedAt = now
		})
	} else {
		pluginsT.Insert(&PluginRec{Slug: slug, Enabled: true, ConfigJSON: "{}", InstalledAt: now, UpdatedAt: now})
	}
	return m.startPlugin(slug)
}

// zipBuiltin упаковывает встроенный плагин в .zip архив (для скачивания и переноса на другие серверы).
func zipBuiltin(slug string) ([]byte, error) {
	if !slugRe.MatchString(slug) {
		return nil, fmt.Errorf("некорректный ID плагина")
	}
	root := path.Join("builtin", slug)
	if _, err := fs.ReadFile(builtinFS, path.Join(root, "plugin.json")); err != nil {
		return nil, fmt.Errorf("встроенный плагин %q не найден", slug)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	err := fs.WalkDir(builtinFS, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel := strings.TrimPrefix(p, root+"/")
		data, err := fs.ReadFile(builtinFS, p)
		if err != nil {
			return err
		}
		w, err := zw.Create(slug + "/" + rel)
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	})
	if err != nil {
		zw.Close()
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
