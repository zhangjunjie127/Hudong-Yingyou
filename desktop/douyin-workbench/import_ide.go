package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

// The import launcher never needs a browser, Codex, a token or a publish action.
// A successful open request and a verified project window are distinct outcomes.
type openReceipt struct {
	Time     time.Time `json:"time"`
	Target   string    `json:"target"`
	Status   string    `json:"status"`
	Compiled bool      `json:"compiled,omitempty"`
	Window   string    `json:"windowId,omitempty"`
	Detail   string    `json:"detail"`
}

func openNativeProject(ctx context.Context, target string, call ideCall) openReceipt {
	r := openReceipt{Time: time.Now(), Target: target, Status: "needs-attention"}
	if _, err := call(ctx, "open-project-window", "--path", target, "--type", "app", "--mode", "full"); err != nil && !errors.Is(err, errEmptyIDEOutput) {
		r.Detail = err.Error()
		return r
	}
	r.Status = "requested"
	r.Detail = "已向抖音开发者工具发送导入请求，还没有确认这个工程的窗口。"
	for i := 0; i < 10; i++ {
		v, err := call(ctx, "get-project-windows-info")
		if err != nil {
			r.Detail += "\n" + err.Error()
			break
		}
		id, err := windowID(v, target)
		if err != nil {
			r.Detail += "\n" + err.Error()
			break
		}
		if id != "" {
			r.Window = id
			var compileErr error
			for attempt := 0; attempt < 2; attempt++ {
				var res map[string]any
				res, compileErr = call(ctx, "simulator-compile", "--window-id", id)
				if compileErr == nil {
					if ok, has := res["ok"].(bool); has && ok {
						r.Status = "opened"
						r.Compiled = true
						r.Detail = "抖音开发者工具已打开并开始编译本作品。"
						return r
					}
					compileErr = fmt.Errorf("官方工具未返回编译成功确认")
				}
				if strings.Contains(compileErr.Error(), "授权") || strings.Contains(compileErr.Error(), "登录") {
					r.Status = "needs-attention"
					r.Detail = compileErr.Error()
					return r
				}
				if attempt == 0 {
					select {
					case <-ctx.Done():
						r.Status = "needs-attention"
						r.Detail = "抖音开发者工具已打开本作品，等待自动编译超时，请在工具左上角点一次「编译」。"
						return r
					case <-time.After(650 * time.Millisecond):
					}
				}
			}
			r.Status = "needs-attention"
			r.Detail = "抖音开发者工具已打开本作品，但自动编译未完成，请在工具左上角点一次「编译」（" + compileErr.Error() + "）。"
			return r
		}
		select {
		case <-ctx.Done():
			return r
		case <-time.After(650 * time.Millisecond):
		}
	}
	return r
}

func openOfficialTarget(ctx context.Context, p project, targetRoot string) openReceipt {
	target := filepath.Join(targetRoot, "miniapp")
	r := openReceipt{Time: time.Now(), Target: target, Status: "opening", Detail: "正在请求导入本作品。"}
	_ = saveJSON(p.Root, "last-open.json", r)
	if ideShim() != "" {
		r = openNativeProject(ctx, target, callIDE)
	} else if node, sdk := douyinTools(); node != "" && sdk != "" {
		// Legacy installations have the official tma SDK but no window query or compile API.
		targetProject := p
		targetProject.Root = targetRoot
		if _, err := tma(ctx, targetProject, "open", ""); err != nil {
			r.Status, r.Detail = "needs-attention", err.Error()
		} else {
			r.Status, r.Detail = "requested", "官方 tma 已接收这个工程的打开请求，请在抖音开发者工具中查看并点「编译」。"
		}
	} else {
		r.Status, r.Detail = "needs-attention", "请先安装 Windows 版抖音开发者工具 4.5.7 或更新版本，再双击同一个 EXE。"
	}
	if err := saveJSON(p.Root, "last-open.json", r); err != nil && r.Status != "opened" {
		r.Detail += fmt.Sprintf("\n无法保存本次导入回执：%v", err)
	}
	return r
}
