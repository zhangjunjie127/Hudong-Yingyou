package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

// Build only the disposable IDE simulator shell here. QR and publish continue
// to use the original miniapp; the media server only listens on loopback.
func (s *studio) prepareSimulator(p project) (string, error) {
	state := s.copyState()
	if state.Project == nil || state.Project.Root != p.Root || state.Preview == "" {
		return "", fmt.Errorf("当前工作台已切换作品，请重试")
	}
	root := filepath.Join(s.debugDir, p.Key)
	dest := filepath.Join(root, "miniapp")
	err := fs.WalkDir(resources, "simulator", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel("simulator", filepath.FromSlash(name))
		if err != nil {
			return err
		}
		file := filepath.Join(dest, rel)
		if d.IsDir() {
			return os.MkdirAll(file, 0700)
		}
		b, err := resources.ReadFile(name)
		if err != nil {
			return err
		}
		return os.WriteFile(file, b, 0600)
	})
	if err != nil {
		return "", err
	}
	writeJSONFile := func(name string, v any) error {
		b, err := json.Marshal(v)
		if err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(dest, name), b, 0600)
	}
	title := p.Title + " · 本机调试"
	if err := writeJSONFile("project.config.json", map[string]any{"projectname": title, "appid": "testappId", "miniprogramRoot": "./", "compileType": "miniprogram", "douyinProjectType": "native", "setting": map[string]bool{"es6": true, "urlCheck": false}}); err != nil {
		return "", err
	}
	if err := writeJSONFile("app.json", map[string]any{"pages": []string{"pages/play/index"}, "window": map[string]string{"navigationBarTitleText": title}}); err != nil {
		return "", err
	}
	conf, err := json.Marshal(map[string]string{"playerUrl": state.Preview, "title": p.Title})
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(dest, "config.js"), []byte("module.exports = "+string(conf)+";\n"), 0600); err != nil {
		return "", err
	}
	return root, nil
}
