package main

import (
	"context"
	"fmt"
	"path/filepath"
	"time"
)

// The import launcher never needs a browser, Codex, a token or a publish action.
// A successful open request and a verified project window are distinct outcomes.
type openReceipt struct {
	Time   time.Time `json:"time"`
	Target string    `json:"target"`
	Status string    `json:"status"`
	Window string    `json:"windowId,omitempty"`
	Detail string    `json:"detail"`
}

func openNativeProject(ctx context.Context, target string, call ideCall) openReceipt {
	r := openReceipt{Time: time.Now(), Target: target, Status: "needs-attention"}
	if _, err := call(ctx, "open-project-window", "--path", target, "--type", "app", "--mode", "lite"); err != nil {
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
			r.Status, r.Window, r.Detail = "opened", id, "抖音开发者工具已打开本作品。"
			break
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
		// Legacy installations have the official tma SDK but no window query.
		targetProject := p
		targetProject.Root = targetRoot
		if _, err := tma(ctx, targetProject, "open", ""); err != nil {
			r.Status, r.Detail = "needs-attention", err.Error()
		} else {
			r.Status, r.Detail = "requested", "官方 tma 已接收这个工程的打开请求，请在抖音开发者工具中查看。"
		}
	} else {
		r.Status, r.Detail = "needs-attention", "请先安装 Windows 版抖音开发者工具 4.5.7 或更新版本，再双击同一个 EXE。"
	}
	if err := saveJSON(p.Root, "last-open.json", r); err != nil && r.Status != "opened" {
		r.Detail += fmt.Sprintf("\n无法保存本次导入回执：%v", err)
	}
	return r
}
