package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func ensureNoSymlinks(base, target string) error {
	cleanBase := filepath.Clean(base)
	rel, err := filepath.Rel(cleanBase, filepath.Clean(target))
	if err != nil || !filepath.IsLocal(rel) {
		return errors.New("调试工程路径超出允许目录")
	}
	if info, lerr := os.Lstat(cleanBase); lerr == nil && info.Mode()&os.ModeSymlink != 0 {
		return errors.New("调试工程根目录包含不受支持的符号链接")
	}
	cur := cleanBase
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		if part == "" || part == "." {
			continue
		}
		cur = filepath.Join(cur, part)
		if info, lerr := os.Lstat(cur); lerr == nil && info.Mode()&os.ModeSymlink != 0 {
			return errors.New("调试工程目录包含不受支持的符号链接")
		}
	}
	return nil
}

func ensureSafeRegularWrite(base, target string, content []byte) error {
	if err := ensureNoSymlinks(base, target); err != nil {
		return err
	}
	if info, lerr := os.Lstat(target); lerr == nil && !info.Mode().IsRegular() {
		return errors.New("调试工程目标文件类型无效")
	}
	dir := filepath.Dir(target)
	if err := ensureNoSymlinks(base, dir); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".hudong-tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(content); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Chmod(0600); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	var renameErr error
	for attempt := 0; attempt < 4; attempt++ {
		renameErr = os.Rename(tmpName, target)
		if renameErr == nil {
			return nil
		}
		if attempt < 3 {
			time.Sleep(time.Duration(25*(1<<attempt)) * time.Millisecond)
		}
	}
	return renameErr
}

func (s *studio) acquireDebugSlot(home, baseSlot string) (string, error) {
	s.mu.Lock()
	if s.slotLock != nil && s.slotBase == baseSlot {
		slot := s.slotName
		s.mu.Unlock()
		return slot, nil
	}
	oldLock := s.slotLock
	s.slotLock = nil
	s.slotName = ""
	s.slotBase = ""
	s.mu.Unlock()
	if oldLock != nil {
		_ = oldLock.Close()
	}
	debugBase := filepath.Join(home, "_ide-debug")
	if err := ensureNoSymlinks(home, debugBase); err != nil {
		return "", err
	}
	if err := os.MkdirAll(debugBase, 0700); err != nil {
		return "", err
	}
	for n := 1; n <= 16; n++ {
		cand := baseSlot
		if n > 1 {
			cand = fmt.Sprintf("%s-%d", baseSlot, n)
		}
		lockPath := filepath.Join(debugBase, cand+".lock")
		if err := ensureNoSymlinks(home, lockPath); err != nil {
			return "", err
		}
		if info, lerr := os.Lstat(lockPath); lerr == nil && info.IsDir() {
			return "", fmt.Errorf("调试锁路径冲突（%s 是目录）", lockPath)
		}
		lock, err := tryLockFile(lockPath)
		if err != nil {
			continue
		}
		s.mu.Lock()
		if s.slotLock == nil {
			s.slotLock = lock
			s.slotName = cand
			s.slotBase = baseSlot
			s.mu.Unlock()
			return cand, nil
		}
		existing := s.slotName
		same := s.slotBase == baseSlot
		s.mu.Unlock()
		_ = lock.Close()
		if same {
			return existing, nil
		}
	}
	return "", errors.New("同时运行的本机调试实例过多，请先关闭部分工作台窗口后重试")
}

// Build only the disposable IDE simulator shell here. Each project keeps a stable
// debug path so Douyin IDE does not prompt for trust on every revision, while each
// imported ZIP snapshot under p.Root stays immutable.
func (s *studio) prepareSimulator(p project) (string, error) {
	state := s.copyState()
	if state.Project == nil || state.Project.Root != p.Root || state.Preview == "" {
		return "", fmt.Errorf("当前工作台已切换作品，请重试")
	}
	baseSlot := p.DebugSlot
	if baseSlot == "" {
		baseSlot = p.Key
	}
	home := filepath.Dir(p.Root)
	slot, err := s.acquireDebugSlot(home, baseSlot)
	if err != nil {
		return "", err
	}
	root := filepath.Join(home, "_ide-debug", slot)
	dest := filepath.Join(root, "miniapp")
	if err := ensureNoSymlinks(home, dest); err != nil {
		return "", err
	}
	if err := os.MkdirAll(dest, 0700); err != nil {
		return "", err
	}
	err = fs.WalkDir(resources, "simulator", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel("simulator", filepath.FromSlash(name))
		if err != nil {
			return err
		}
		file := filepath.Join(dest, rel)
		if d.IsDir() {
			if err := ensureNoSymlinks(home, file); err != nil {
				return err
			}
			return os.MkdirAll(file, 0700)
		}
		b, err := resources.ReadFile(name)
		if err != nil {
			return err
		}
		return ensureSafeRegularWrite(home, file, b)
	})
	if err != nil {
		return "", err
	}
	writeJSONFile := func(name string, v any) error {
		b, err := json.Marshal(v)
		if err != nil {
			return err
		}
		return ensureSafeRegularWrite(home, filepath.Join(dest, name), b)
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
	if err := ensureSafeRegularWrite(home, filepath.Join(dest, "config.js"), []byte("module.exports = "+string(conf)+";\n")); err != nil {
		return "", err
	}
	return root, nil
}
