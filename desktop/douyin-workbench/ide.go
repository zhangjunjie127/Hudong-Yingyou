package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type ideCall func(context.Context, string, ...string) (map[string]any, error)

type officialCmdOutput struct {
	Stdout          string
	Stderr          string
	ExitCode        int
	TimedOut        bool
	StdoutTruncated bool
	StderrTruncated bool
}

var (
	errEmptyIDEOutput    = errors.New("官方工具未返回有效回执")
	errUnsafeCmdArg      = errors.New("命令路径含有不受支持的字符")
	errIDEAuthorization  = errors.New("抖音开发者工具尚未授权此客户端")
	errIDELogin          = errors.New("抖音开发者工具尚未登录")
	errIDETimeout        = errors.New("等待官方 IDE 超时")
	errIDENotRunning     = errors.New("未连接到抖音开发者工具")
	errIDEWindowNotFound = errors.New("目标工程窗口在抖音开发者工具中未就绪")
)

func ideTimeout(verb string) time.Duration {
	switch verb {
	case "open-project-window", "start-ide":
		return 90 * time.Second
	case "get-project-windows-info", "check-ide-status":
		return 20 * time.Second
	default:
		return 65 * time.Second
	}
}

func isFatalIDEBlock(err error) bool {
	// Timeout guidance mentions login and authorization even when neither is confirmed.
	if err == nil || errors.Is(err, errIDETimeout) {
		return false
	}
	if errors.Is(err, errIDEAuthorization) || errors.Is(err, errIDELogin) {
		return true
	}
	s := err.Error()
	return strings.Contains(s, "授权") || strings.Contains(s, "登录")
}

func sanitizeCLISnippet(raw string) string {
	s := strings.TrimSpace(strings.TrimPrefix(raw, "\ufeff"))
	if s == "" {
		return ""
	}
	lines := strings.Split(s, "\n")
	picked := ""
	for i := len(lines) - 1; i >= 0; i-- {
		line := strings.TrimSpace(lines[i])
		if line != "" && !strings.HasPrefix(line, "at ") {
			picked = line
			break
		}
	}
	if picked == "" {
		picked = strings.TrimSpace(lines[0])
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		picked = strings.ReplaceAll(picked, home, "<用户目录>")
	}
	if appData := os.Getenv("LOCALAPPDATA"); appData != "" {
		picked = strings.ReplaceAll(picked, appData, "<LOCALAPPDATA>")
	}
	if appData := os.Getenv("APPDATA"); appData != "" {
		picked = strings.ReplaceAll(picked, appData, "<APPDATA>")
	}
	runes := []rune(picked)
	if len(runes) > 180 {
		return string(runes[:180]) + "…"
	}
	return picked
}

func jsonErrorText(v map[string]any) string {
	if v == nil {
		return ""
	}
	var parts []string
	for _, k := range []string{"error", "code", "message"} {
		if s, ok := v[k].(string); ok && strings.TrimSpace(s) != "" {
			parts = append(parts, strings.TrimSpace(s))
		}
	}
	return strings.Join(parts, " ")
}

func matchIDESignal(combined string) string {
	lower := strings.ToLower(combined)
	for _, v := range []string{
		"client_not_authorized",
		"authorization_required",
		"not_authorized",
		"login_expired",
		"login_required",
		"not_logged_in",
		"not logged in",
		"ide_not_running",
		"window_not_found",
		"econnrefused",
	} {
		if strings.Contains(lower, v) {
			return v
		}
	}
	for _, zh := range []string{"客户端授权", "未登录", "未连接到抖音开发者工具", "请先启动工具", "找不到服务信息"} {
		if strings.Contains(combined, zh) {
			return zh
		}
	}
	return ""
}

func interpretIDEResponse(verb string, budget time.Duration, res officialCmdOutput, runErr error, canceledByParent bool) (map[string]any, error) {
	if errors.Is(runErr, errUnsafeCmdArg) {
		return nil, runErr
	}
	cleanStdout := strings.TrimPrefix(strings.TrimSpace(res.Stdout), "\ufeff")
	var v map[string]any
	var decodeErr error
	if cleanStdout != "" {
		dec := json.NewDecoder(strings.NewReader(cleanStdout))
		dec.UseNumber()
		if err := dec.Decode(&v); err != nil {
			v = nil
			decodeErr = err
		}
	}
	combined := strings.TrimSpace(jsonErrorText(v) + "\n" + res.Stdout + "\n" + res.Stderr)
	code := matchIDESignal(combined)
	if strings.Contains(code, "authoriz") || code == "客户端授权" {
		return nil, fmt.Errorf("%w（%s）。请在抖音开发者工具中允许 HudongWorkbench，再点一次「在抖音工具打开」", errIDEAuthorization, verb)
	}
	if strings.Contains(code, "login") || code == "not_logged_in" || code == "not logged in" || code == "未登录" {
		return nil, fmt.Errorf("%w。请先在抖音开发者工具完成登录，再重试", errIDELogin)
	}
	if code == "window_not_found" {
		return nil, errIDEWindowNotFound
	}
	if code == "ide_not_running" || code == "not_running" || code == "econnrefused" || code == "未连接到抖音开发者工具" || code == "请先启动工具" || code == "找不到服务信息" {
		return nil, fmt.Errorf("%w。请确认抖音开发者工具已启动后再试", errIDENotRunning)
	}
	if canceledByParent && !res.TimedOut {
		return nil, context.Canceled
	}
	if res.TimedOut || errors.Is(runErr, context.DeadlineExceeded) {
		return nil, fmt.Errorf("%w（%s 等待 %d 秒未返回）。请查看抖音工具是否有「客户端授权」、项目初次信任或登录弹窗", errIDETimeout, verb, int(budget.Seconds()))
	}
	if v == nil || runErr != nil || decodeErr != nil {
		if runErr == nil && decodeErr == nil && cleanStdout == "" && strings.TrimSpace(res.Stderr) == "" {
			return nil, fmt.Errorf("官方命令 %s 未返回有效回执：%w", verb, errEmptyIDEOutput)
		}
		if v == nil {
			if code != "" {
				return nil, fmt.Errorf("官方命令 %s 返回：%s", verb, code)
			}
			snippet := sanitizeCLISnippet(res.Stderr)
			if snippet == "" {
				snippet = sanitizeCLISnippet(res.Stdout)
			}
			if res.StdoutTruncated {
				return nil, fmt.Errorf("官方命令 %s 输出过长被截断，未能完整解析回执", verb)
			}
			if snippet != "" {
				return nil, fmt.Errorf("官方命令 %s 失败（%s）", verb, snippet)
			}
			if runErr != nil {
				return nil, fmt.Errorf("官方命令 %s 执行失败：%v", verb, runErr)
			}
			return nil, fmt.Errorf("官方命令 %s 未返回有效 JSON 回执，请检查抖音开发者工具窗口", verb)
		}
	}
	if ok, has := v["ok"].(bool); has && !ok {
		detail := sanitizeCLISnippet(jsonErrorText(v))
		if detail == "" {
			detail = sanitizeCLISnippet(res.Stderr)
		}
		if detail != "" {
			return nil, fmt.Errorf("官方命令 %s 返回失败（%s），请查看开发者工具", verb, detail)
		}
		return nil, fmt.Errorf("官方命令 %s 返回失败，请查看开发者工具", verb)
	}
	if v["error"] != nil {
		detail := sanitizeCLISnippet(jsonErrorText(v))
		if detail != "" {
			return nil, fmt.Errorf("官方命令 %s 报错：%s", verb, detail)
		}
		return nil, fmt.Errorf("官方命令 %s 报错，请查看开发者工具", verb)
	}
	return v, nil
}

func callIDE(ctx context.Context, verb string, args ...string) (map[string]any, error) {
	budget := ideTimeout(verb)
	c, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	params := []string{verb, "-c", "HudongWorkbench"}
	params = append(params, args...)
	res, err := officialOutput(c, ideShim(), params...)
	canceledByParent := ctx.Err() != nil && errors.Is(c.Err(), context.Canceled)
	return interpretIDEResponse(verb, budget, res, err, canceledByParent)
}
func normalizeIDEPath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if strings.HasPrefix(strings.ToLower(trimmed), "file://") {
		if u, err := url.Parse(trimmed); err == nil && strings.EqualFold(u.Scheme, "file") {
			p, perr := url.PathUnescape(u.Path)
			if perr != nil {
				p = u.Path
			}
			if u.Host != "" && !strings.EqualFold(u.Host, "localhost") {
				trimmed = "//" + u.Host + p
			} else {
				trimmed = p
			}
		}
	}
	if strings.HasPrefix(strings.ToUpper(trimmed), `\\?\UNC\`) || strings.HasPrefix(strings.ToUpper(trimmed), `//?/UNC/`) {
		trimmed = `//` + trimmed[8:]
	} else if strings.HasPrefix(trimmed, `\\?\`) || strings.HasPrefix(trimmed, `//?/`) {
		trimmed = trimmed[4:]
	}
	unc := strings.HasPrefix(trimmed, `\\`) || strings.HasPrefix(trimmed, "//")
	slash := strings.ReplaceAll(trimmed, `\`, "/")
	if len(slash) >= 3 && slash[0] == '/' && ((slash[1] >= 'A' && slash[1] <= 'Z') || (slash[1] >= 'a' && slash[1] <= 'z')) && slash[2] == ':' {
		slash = slash[1:]
	}
	cleaned := path.Clean(slash)
	if unc {
		cleaned = "//" + strings.TrimLeft(cleaned, "/")
	} else if len(cleaned) == 2 && cleaned[1] == ':' {
		cleaned += "/"
	}
	return cleaned
}
func windowID(v map[string]any, root string) (string, error) {
	cleanRoot := normalizeIDEPath(root)
	if cleanRoot == "" {
		return "", nil
	}
	rows, _ := v["codeWindows"].([]any)
	if rows == nil {
		if data, ok := v["data"].(map[string]any); ok {
			rows, _ = data["codeWindows"].([]any)
		}
	}
	var ids []string
	seen := map[string]bool{}
	for _, it := range rows {
		m, _ := it.(map[string]any)
		if m == nil {
			continue
		}
		matches := false
		vals := []any{}
		sources := []map[string]any{m}
		if uri, ok := m["uri"].(map[string]any); ok {
			sources = append(sources, uri)
		}
		for _, key := range []string{"project", "projectInfo", "info", "openInfo"} {
			if nested, ok := m[key].(map[string]any); ok {
				sources = append(sources, nested)
				if uri, ok := nested["uri"].(map[string]any); ok {
					sources = append(sources, uri)
				}
			}
		}
		for _, src := range sources {
			for _, key := range []string{"fsPath", "projectPath", "projectDir", "rootPath", "projectRoot", "path"} {
				vals = append(vals, src[key])
			}
		}
		for _, n := range vals {
			p, ok := n.(string)
			if ok {
				if np := normalizeIDEPath(p); np != "" && strings.EqualFold(np, cleanRoot) {
					matches = true
					break
				}
			}
		}
		if matches {
			var id string
			switch t := m["id"].(type) {
			case string:
				id = strings.TrimSpace(t)
			case json.Number:
				id = t.String()
			}
			if regexp.MustCompile(`^[A-Za-z0-9_-]{1,90}$`).MatchString(id) && !seen[id] {
				seen[id] = true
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
func lookupProjectWindow(ctx context.Context, target string, call ideCall) (string, error) {
	v, err := call(ctx, "get-project-windows-info")
	if err != nil {
		return "", err
	}
	return windowID(v, target)
}

func isDuplicateWindowError(err error) bool {
	return err != nil && strings.Contains(err.Error(), "多个官方窗口")
}

func pollProjectWindow(ctx context.Context, target string, maxWait, interval time.Duration, call ideCall) (string, error) {
	deadline := time.Now().Add(maxWait)
	var lastErr error
	for attempt := 0; ; attempt++ {
		id, err := lookupProjectWindow(ctx, target, call)
		if err == nil && id != "" {
			return id, nil
		}
		if err != nil {
			if isFatalIDEBlock(err) || isDuplicateWindowError(err) {
				return "", err
			}
			lastErr = err
		}
		if attempt >= 19 || time.Now().Add(interval).After(deadline) {
			return "", lastErr
		}
		select {
		case <-ctx.Done():
			if lastErr != nil {
				return "", lastErr
			}
			return "", ctx.Err()
		case <-time.After(interval):
		}
	}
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
	id, e := lookupProjectWindow(ctx, root, call)
	if e != nil {
		add("官方项目窗口", "manual", e.Error())
		return ""
	}
	if id == "" {
		if _, e = call(ctx, "open-project-window", "--path", root, "--type", "app", "--mode", "full"); e != nil && !errors.Is(e, errEmptyIDEOutput) {
			if errors.Is(e, errIDETimeout) {
				id, _ = lookupProjectWindow(ctx, root, call)
			}
			if id == "" {
				add("官方项目窗口", "manual", e.Error())
				return ""
			}
		}
		if id == "" {
			id, e = pollProjectWindow(ctx, root, 15*time.Second, 750*time.Millisecond, call)
			if e != nil && id == "" {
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
