package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type ideCall func(context.Context, string, ...string) (map[string]any, error)

func callIDE(ctx context.Context, verb string, args ...string) (map[string]any, error) {
	c, cancel := context.WithTimeout(ctx, 55*time.Second)
	defer cancel()
	params := []string{verb, "-c", "HudongWorkbench"}
	params = append(params, args...)
	out, err := officialOutput(c, ideShim(), params...)
	lower := strings.ToLower(out)
	code := ""
	for _, v := range []string{"client_not_authorized", "authorization_required", "login_expired", "login_required", "not_logged_in", "window_not_found"} {
		if strings.Contains(lower, v) {
			code = v
			break
		}
	}
	if strings.Contains(code, "authoriz") || strings.Contains(out, "客户端授权") {
		return nil, errors.New("抖音 IDE 尚未授权此客户端。请在官方工具中允许 HudongWorkbench，再点一次联调。")
	}
	if strings.Contains(code, "login") || code == "not_logged_in" {
		return nil, errors.New("请先在抖音开发者工具登录，再重试。")
	}
	if c.Err() != nil {
		return nil, errors.New("等待官方 IDE 超时。请查看客户端授权、项目初次信任或登录提示，再重试。")
	}
	var v map[string]any
	dec := json.NewDecoder(strings.NewReader(strings.TrimPrefix(strings.TrimSpace(out), "\ufeff")))
	dec.UseNumber()
	if err != nil || dec.Decode(&v) != nil || v == nil {
		if code != "" {
			return nil, errors.New("官方工具：" + code)
		}
		return nil, fmt.Errorf("官方命令 %s 未返回有效回执，请检查 IDE 窗口", verb)
	}
	if ok, has := v["ok"].(bool); has && !ok {
		return nil, fmt.Errorf("官方命令 %s 返回失败，请查看开发者工具", verb)
	}
	if v["error"] != nil {
		return nil, fmt.Errorf("官方命令 %s 报错，请查看开发者工具", verb)
	}
	return v, nil
}
func windowID(v map[string]any, root string) (string, error) {
	rows, _ := v["codeWindows"].([]any)
	if rows == nil {
		if data, ok := v["data"].(map[string]any); ok {
			rows, _ = data["codeWindows"].([]any)
		}
	}
	var ids []string
	for _, it := range rows {
		m, _ := it.(map[string]any)
		if m == nil {
			continue
		}
		matches := false
		vals := []any{}
		sources := []map[string]any{m}
		for _, key := range []string{"project", "projectInfo", "info", "openInfo"} {
			if nested, ok := m[key].(map[string]any); ok {
				sources = append(sources, nested)
			}
		}
		for _, src := range sources {
			for _, key := range []string{"path", "projectPath", "projectDir", "rootPath", "projectRoot"} {
				vals = append(vals, src[key])
			}
		}
		for _, n := range vals {
			p, ok := n.(string)
			if ok && strings.EqualFold(filepath.Clean(p), filepath.Clean(root)) {
				matches = true
			}
		}
		if matches {
			var id string
			switch t := m["id"].(type) {
			case string:
				id = t
			case json.Number:
				id = t.String()
			}
			if regexp.MustCompile(`^[A-Za-z0-9_-]{1,90}$`).MatchString(id) {
				ids = append(ids, id)
			}
		}
	}
	if len(ids) > 1 {
		return "", errors.New("同一个工程有多个官方窗口，请保留一个再试。")
	}
	if len(ids) == 1 {
		return ids[0], nil
	}
	return "", nil
}
func containsRoute(v any, target string) bool {
	switch t := v.(type) {
	case string:
		return strings.TrimPrefix(strings.SplitN(t, "?", 2)[0], "/") == target
	case []any:
		for _, x := range t {
			if containsRoute(x, target) {
				return true
			}
		}
	case map[string]any:
		for _, k := range []string{"route", "__route__", "path", "pagePath", "currentPage", "result", "data", "page", "pages", "pageStack", "value"} {
			if containsRoute(t[k], target) {
				return true
			}
		}
	}
	return false
}
func officialTest(ctx context.Context, p project, call ideCall, add func(string, string, string)) string {
	root := filepath.Join(p.Root, "miniapp")
	status, e := call(ctx, "check-ide-status")
	if e != nil {
		add("官方工具连接", "manual", e.Error())
		return ""
	}
	if expired, _ := status["loginExpired"].(bool); expired {
		add("抖音登录", "manual", "请先在抖音开发者工具完成登录。")
		return ""
	}
	query := func() (string, error) {
		r, e := call(ctx, "get-project-windows-info")
		if e != nil {
			return "", e
		}
		return windowID(r, root)
	}
	id, e := query()
	if e != nil {
		add("官方项目窗口", "manual", e.Error())
		return ""
	}
	if id == "" {
		if _, e = call(ctx, "open-project-window", "--path", root, "--type", "app", "--mode", "full"); e != nil {
			add("官方项目窗口", "manual", e.Error())
			return ""
		}
		for i := 0; i < 10 && id == ""; i++ {
			select {
			case <-ctx.Done():
				add("官方项目窗口", "manual", "等待项目窗口超时。")
				return ""
			case <-time.After(750 * time.Millisecond):
			}
			id, e = query()
			if e != nil {
				add("官方项目窗口", "manual", e.Error())
				return ""
			}
		}
	}
	if id == "" {
		add("官方项目窗口", "manual", "未匹配到这个 miniapp 的窗口，请在抖音工具查看信任提示。")
		return ""
	}
	add("官方项目窗口", "passed", "已按当前 miniapp 绝对路径匹配窗口 "+id+"。")
	if _, e = call(ctx, "simulator-compile", "--window-id", id); e != nil {
		add("官方模拟器编译", "failed", e.Error())
		return ""
	}
	add("请求官方重新编译", "passed", "已向窗口 "+id+" 发起重新编译。")
	var config struct {
		Pages []string `json:"pages"`
	}
	if jsonFile(filepath.Join(root, "app.json"), 1<<20, &config) != nil || len(config.Pages) == 0 {
		add("模拟器当前页面", "failed", "小程序没有入口页面")
		return ""
	}
	checked := false
	for i := 0; i < 12 && !checked; i++ {
		select {
		case <-ctx.Done():
			break
		case <-time.After(time.Second):
		}
		if ctx.Err() != nil {
			break
		}
		r, err := call(ctx, "miniapp-runtime-info", "--window-id", id, "--action", "currentPage")
		if err == nil {
			checked = containsRoute(r, config.Pages[0])
		}
	}
	if !checked {
		add("模拟器当前页面", "manual", "已发起编译，尚未确认入口 "+config.Pages[0]+" 在官方模拟器运行。")
		return ""
	}
	add("模拟器当前页面", "passed", "官方运行时已进入 "+config.Pages[0]+"。")
	if _, e = call(ctx, "miniapp-snapshot", "--window-id", id); e != nil {
		add("官方页面快照", "manual", e.Error())
		return ""
	}
	add("官方页面快照", "passed", "已读取同一窗口的页面快照。")
	dest := filepath.Join(p.Root, ".hudong", "ide-"+nonce()+".png")
	if _, e = call(ctx, "miniapp-image-screenshot", "--window-id", id, "--file-name", dest); e != nil {
		add("官方模拟器截图", "manual", e.Error())
		return ""
	}
	if !validPNG(dest) {
		add("官方模拟器截图", "manual", "未取得本轮的 PNG 截图。")
		return ""
	}
	add("官方模拟器截图", "passed", "已保存："+dest)
	return dest
}
func validPNG(path string) bool {
	f, e := os.Open(path)
	if e != nil {
		return false
	}
	defer f.Close()
	var b [8]byte
	n, e := f.Read(b[:])
	return n == 8 && e == nil && string(b[:]) == "\x89PNG\r\n\x1a\n"
}
