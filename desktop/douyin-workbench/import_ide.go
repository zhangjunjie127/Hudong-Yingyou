package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"time"
)

const officialIDEDownloadURL = "https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/dev-tools/developer-instrument/download/developer-instrument-update-and-download"

// The import launcher never needs a browser, Codex, a token or a publish action.
// A successful open request and a verified project window are distinct outcomes.
type openReceipt struct {
	Time     time.Time `json:"time"`
	Target   string    `json:"target"`
	Status   string    `json:"status"`
	Stage    string    `json:"stage,omitempty"`
	Compiled bool      `json:"compiled,omitempty"`
	Window   string    `json:"windowId,omitempty"`
	Detail   string    `json:"detail"`
}

func openNativeProject(ctx context.Context, target string, call ideCall) openReceipt {
	return openNativeProjectWithHooks(ctx, target, call, nil, nil)
}

func openNativeProjectWithHooks(ctx context.Context, target string, call ideCall, pendingAuth func() bool, focusAuth func()) openReceipt {
	r := openReceipt{Time: time.Now(), Target: target, Status: "needs-attention", Stage: "precheck"}
	authPending := pendingAuth != nil && pendingAuth()
	var id string
	if !authPending {
		var preErr error
		id, preErr = lookupProjectWindow(ctx, target, call)
		if preErr != nil {
			if isFatalIDEBlock(preErr) || isDuplicateWindowError(preErr) {
				r.Detail = preErr.Error()
				return r
			}
			// Ignore transient or "IDE not running" precheck failure: open-project-window starts the IDE cleanly.
		}
	}
	if id == "" {
		r.Stage = "open-window"
		var focusCancel context.CancelFunc
		if authPending && focusAuth != nil {
			focusAuth()
			var focusCtx context.Context
			focusCtx, focusCancel = context.WithCancel(ctx)
			go func() {
				select {
				case <-focusCtx.Done():
				case <-time.After(1400 * time.Millisecond):
					focusAuth()
				}
			}()
		}
		_, err := call(ctx, "open-project-window", "--path", target, "--type", "app", "--mode", "full")
		if focusCancel != nil {
			focusCancel()
		}
		if err != nil && !errors.Is(err, errEmptyIDEOutput) {
			if isFatalIDEBlock(err) || isDuplicateWindowError(err) {
				r.Detail = err.Error()
				return r
			}
			if errors.Is(err, errIDETimeout) {
				if pendingAuth != nil && pendingAuth() {
					r.Detail = errIDEAuthorization.Error() + "。请在任务栏点击「抖音开发者工具」，在弹出的「客户端授权」小窗点「允许 HudongWorkbench」，再点一次「在抖音工具打开」。"
					return r
				}
				recID, recErr := lookupProjectWindow(ctx, target, call)
				if recErr != nil && (isFatalIDEBlock(recErr) || isDuplicateWindowError(recErr)) {
					r.Detail = recErr.Error()
					return r
				}
				id = recID
			}
			if id == "" {
				r.Detail = err.Error()
				return r
			}
		}
	}
	if id == "" {
		r.Stage = "wait-window"
		r.Status = "requested"
		r.Detail = "已向抖音开发者工具发送打开请求，还没有确认到这个工程的窗口（请查看官方工具是否弹出项目信任、登录或授权提示）。"
		polled, pollErr := pollProjectWindow(ctx, target, 15*time.Second, 750*time.Millisecond, call)
		if polled == "" {
			if pollErr != nil {
				r.Detail += "\n" + pollErr.Error()
			}
			r.Status = "needs-attention"
			return r
		}
		id = polled
	}
	r.Window = id
	r.Stage = "compile"
	var compileErr error
	for attempt := 0; attempt < 2; attempt++ {
		var res map[string]any
		res, compileErr = call(ctx, "simulator-compile", "--window-id", id)
		if compileErr == nil {
			if ok, has := res["ok"].(bool); has && ok {
				r.Status = "opened"
				r.Stage = "compiled"
				r.Compiled = true
				r.Detail = "抖音开发者工具已打开并触发编译，请在官方工具模拟器中查看。"
				return r
			}
			compileErr = fmt.Errorf("官方工具未返回编译成功确认")
		}
		if isFatalIDEBlock(compileErr) {
			r.Status = "needs-attention"
			r.Detail = compileErr.Error()
			return r
		}
		if errors.Is(compileErr, errIDEWindowNotFound) {
			if freshID, err := lookupProjectWindow(ctx, target, call); err == nil && freshID != "" {
				id = freshID
				r.Window = id
			}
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

func openOfficialTarget(ctx context.Context, p project, targetRoot string) openReceipt {
	target := filepath.Join(targetRoot, "miniapp")
	r := openReceipt{Time: time.Now(), Target: target, Status: "opening", Stage: "starting", Detail: "正在请求导入本作品。"}
	_ = saveJSON(p.Root, "last-open.json", r)
	shim := ideShim()
	if shim == "" {
		shim = registerIDEShim(ctx)
	}
	if shim != "" {
		r = openNativeProjectWithHooks(ctx, target, callIDE, func() bool {
			return douyinIDEClientPendingAuth("HudongWorkbench")
		}, focusDouyinIDEWindow)
	} else if node, sdk := douyinTools(); node != "" && sdk != "" {
		// Legacy installations have the official tma SDK but no window query or compile API.
		r.Stage = "legacy-tma"
		targetProject := p
		targetProject.Root = targetRoot
		if _, err := tma(ctx, targetProject, "open", ""); err != nil {
			r.Status, r.Detail = "needs-attention", err.Error()
		} else {
			r.Status, r.Detail = "requested", "官方 tma 已接收这个工程的打开请求，请在抖音开发者工具中查看并点「编译」。"
		}
	} else {
		r.Status, r.Stage, r.Detail = "needs-attention", "missing-ide", "请先安装或更新 Windows 版抖音开发者工具 4.5.7 及以上版本（"+officialIDEDownloadURL+"），再重试打开。"
	}
	if err := saveJSON(p.Root, "last-open.json", r); err != nil && r.Status != "opened" {
		r.Detail += fmt.Sprintf("\n无法保存本次导入回执：%v", err)
	}
	return r
}
