//go:build windows

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	webview "github.com/jchv/go-webview2"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

func tryLockFile(path string) (io.Closer, error) {
	p, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := syscall.CreateFile(p, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), path), nil
}

func quietCommand(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
func file(p string) bool         { s, e := os.Stat(p); return e == nil && !s.IsDir() }

var located string
var cliOnce sync.Once

func codexCLI() string {
	cliOnce.Do(func() {
		pf := os.Getenv("SystemRoot")
		ps := filepath.Join(pf, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if o, e := run(ctx, pf, "", ps, "-NoProfile", "-NoLogo", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $p=Get-AppxPackage OpenAI.Codex | Select-Object -First 1; if($p){[Console]::Write((Join-Path $p.InstallLocation 'app\resources\codex.exe'))}`); e == nil {
			v := strings.TrimSpace(o)
			if filepath.IsAbs(v) && file(v) {
				located = v
				return
			}
		}
		if v, e := exec.LookPath("codex.exe"); e == nil && filepath.IsAbs(v) {
			located = v
			return
		}
		vs, _ := filepath.Glob(filepath.Join(os.Getenv("LOCALAPPDATA"), "OpenAI", "Codex", "bin", "*", "codex.exe"))
		var newest time.Time
		for _, v := range vs {
			if s, e := os.Stat(v); e == nil && s.ModTime().After(newest) {
				newest = s.ModTime()
				located = v
			}
		}
		if located == "" {
			v := filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "codex", "codex.exe")
			if file(v) {
				located = v
			}
		}
	})
	return located
}
func douyinTools() (string, string) {
	node, e := exec.LookPath("node.exe")
	if e != nil || !filepath.IsAbs(node) {
		return "", ""
	}
	roots := []string{filepath.Join(os.Getenv("APPDATA"), "npm")}
	if p, e := exec.LookPath("tma.cmd"); e == nil && filepath.IsAbs(p) {
		roots = append([]string{filepath.Dir(p)}, roots...)
	}
	for _, r := range roots {
		m := filepath.Join(r, "node_modules", "tt-ide-cli")
		if file(filepath.Join(m, "bin", "tma.js")) {
			return node, m
		}
	}
	return "", ""
}
func notifyError(s string) {
	d := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
	msg, _ := syscall.UTF16PtrFromString(s)
	title, _ := syscall.UTF16PtrFromString("互动影游 · 抖音工作台")
	d.Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x10)
}
func showImportReceipt(r openReceipt) {
	msg, _ := syscall.UTF16PtrFromString(r.Detail + "\n\n已准备好小程序工程：\n" + r.Target + "\n\n要打开这个文件夹吗？")
	title, _ := syscall.UTF16PtrFromString("互动影游 · 导入抖音开发者工具")
	choice, _, _ := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x40|0x4|0x100)
	if choice == 6 {
		_ = openFolder(r.Target)
	}
}
func minimizeNativeWindow(hwnd unsafe.Pointer) {
	if hwnd != nil {
		_, _, _ = syscall.NewLazyDLL("user32.dll").NewProc("ShowWindow").Call(uintptr(hwnd), 6)
	}
}

// Electron can leave a non-minimized modal at (-32000, -32000) when its
// owner was minimized. Raising it alone leaves its buttons off screen.
func restoreIDEAuthDialog(user32 *syscall.LazyDLL, dialog, owner uintptr) {
	monitorFromWindow := user32.NewProc("MonitorFromWindow")
	if monitor, _, _ := monitorFromWindow.Call(dialog, 0); monitor != 0 { // MONITOR_DEFAULTTONULL
		return
	}
	monitor, _, _ := monitorFromWindow.Call(owner, 2) // MONITOR_DEFAULTTONEAREST
	type rect struct{ left, top, right, bottom int32 }
	var info struct {
		size          uint32
		monitor, work rect
		flags         uint32
	}
	info.size = uint32(unsafe.Sizeof(info))
	var bounds rect
	if ok, _, _ := user32.NewProc("GetMonitorInfoW").Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return
	}
	if ok, _, _ := user32.NewProc("GetWindowRect").Call(dialog, uintptr(unsafe.Pointer(&bounds))); ok == 0 {
		return
	}
	x := info.work.left + max(0, (info.work.right-info.work.left-(bounds.right-bounds.left))/2)
	y := info.work.top + max(0, (info.work.bottom-info.work.top-(bounds.bottom-bounds.top))/2)
	user32.NewProc("SetWindowPos").Call(dialog, 0, uintptr(x), uintptr(y), 0, 0, 0x15) // NOSIZE | NOZORDER | NOACTIVATE
}

func focusDouyinIDEWindow() {
	user32 := syscall.NewLazyDLL("user32.dll")
	enumWindows := user32.NewProc("EnumWindows")
	isWindowVisible := user32.NewProc("IsWindowVisible")
	getWindowText := user32.NewProc("GetWindowTextW")
	isIconic := user32.NewProc("IsIconic")
	showWindowProc := user32.NewProc("ShowWindow")
	setForeground := user32.NewProc("SetForegroundWindow")
	bringToTop := user32.NewProc("BringWindowToTop")
	var authHWND, ideHWND uintptr
	cb := syscall.NewCallback(func(hwnd, _ uintptr) uintptr {
		vis, _, _ := isWindowVisible.Call(hwnd)
		if vis == 0 {
			return 1
		}
		var buf [256]uint16
		n, _, _ := getWindowText.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
		if n == 0 {
			return 1
		}
		title := syscall.UTF16ToString(buf[:n])
		if title == "客户端授权" {
			owner, _, _ := user32.NewProc("GetWindow").Call(hwnd, 4) // GW_OWNER
			if owner != 0 {
				var ownerTitle [256]uint16
				_, _, _ = getWindowText.Call(owner, uintptr(unsafe.Pointer(&ownerTitle[0])), uintptr(len(ownerTitle)))
				if strings.Contains(syscall.UTF16ToString(ownerTitle[:]), "抖音开发者工具") {
					authHWND, ideHWND = hwnd, owner
					return 0
				}
			}
		}
		if strings.Contains(title, "抖音开发者工具") && ideHWND == 0 {
			ideHWND = hwnd
		}
		return 1
	})
	_, _, _ = enumWindows.Call(cb, 0)
	target := authHWND
	if target == 0 {
		target = ideHWND
	}
	if target != 0 {
		if authHWND != 0 {
			if iconic, _, _ := isIconic.Call(ideHWND); iconic != 0 {
				_, _, _ = showWindowProc.Call(ideHWND, 9)
			}
		}
		if iconic, _, _ := isIconic.Call(target); iconic != 0 {
			_, _, _ = showWindowProc.Call(target, 9)
		}
		if authHWND != 0 {
			restoreIDEAuthDialog(user32, authHWND, ideHWND)
		}
		_, _, _ = bringToTop.Call(target)
		_, _, _ = setForeground.Call(target)
	}
}
func douyinIDEClientPendingAuth(client string) bool {
	infoPath := os.Getenv("DOUYIN_IDE_SERVER_INFO_PATH")
	if infoPath == "" {
		appData := os.Getenv("APPDATA")
		if appData == "" {
			return false
		}
		infoPath = filepath.Join(appData, "@byted", "vela", "douyinide.json")
	}
	var info struct {
		Port    int      `json:"port"`
		Clients []string `json:"clients"`
	}
	if jsonFile(infoPath, 64<<10, &info) != nil || info.Port <= 0 || info.Port > 65535 {
		return false
	}
	for _, c := range info.Clients {
		if strings.EqualFold(strings.TrimSpace(c), client) {
			return false
		}
	}
	hc := &http.Client{Timeout: 650 * time.Millisecond}
	resp, err := hc.Get(fmt.Sprintf("http://127.0.0.1:%d/health", info.Port))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return false
	}
	var health struct {
		OK bool `json:"ok"`
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&health) == nil && health.OK
}
func showWindow(url, cache string, focus bool, onReady func(minimize func())) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	v := webview.NewWithOptions(webview.WebViewOptions{DataPath: cache, AutoFocus: focus, WindowOptions: webview.WindowOptions{Title: "互动影游 · 抖音工作台", Width: 1320, Height: 850, Center: true}})
	if v == nil {
		return os.ErrNotExist
	}
	defer v.Destroy()
	if onReady != nil {
		hwnd := v.Window()
		onReady(func() {
			v.Dispatch(func() {
				minimizeNativeWindow(hwnd)
			})
		})
	}
	v.Navigate(url)
	v.Run()
	return nil
}
func openFolder(p string) error {
	cmd := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "explorer.exe"), p)
	return cmd.Start()
}

// Call the documented WindowsApps shim. Only fixed verbs, validated IDs and local,
// generated paths are used. No archive text is ever interpolated by cmd.exe.
func ideShim() string {
	if v, e := exec.LookPath("douyinide.cmd"); e == nil && filepath.IsAbs(v) {
		return v
	}
	v := filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WindowsApps", "douyinide.cmd")
	if file(v) {
		return v
	}
	return ""
}

func registerIDEShim(ctx context.Context) string {
	if s := ideShim(); s != "" {
		return s
	}
	reg := filepath.Join(os.Getenv("SystemRoot"), "System32", "reg.exe")
	hasProto := false
	for _, key := range []string{`HKCU\Software\Classes\bytedanceide`, `HKCR\bytedanceide`} {
		qctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		cmd := exec.CommandContext(qctx, reg, "query", key)
		quietCommand(cmd)
		err := cmd.Run()
		cancel()
		if err == nil {
			hasProto = true
			break
		}
	}
	if !hasProto {
		return ""
	}
	sys := filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe")
	actx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	launch := exec.CommandContext(actx, sys, "/d", "/s", "/c", `start "" "bytedanceide://"`)
	quietCommand(launch)
	if launch.Run() != nil {
		return ""
	}
	for i := 0; i < 10; i++ {
		if s := ideShim(); s != "" {
			return s
		}
		select {
		case <-ctx.Done():
			return ideShim()
		case <-actx.Done():
			return ideShim()
		case <-time.After(500 * time.Millisecond):
		}
	}
	return ideShim()
}

func officialOutput(ctx context.Context, shim string, args ...string) (officialCmdOutput, error) {
	if shim == "" {
		return officialCmdOutput{}, errors.New("未找到 douyinide.cmd 启动入口")
	}
	parts := make([]string, 0, 1+len(args))
	parts = append(parts, shim)
	parts = append(parts, args...)
	for i, v := range parts {
		if strings.ContainsAny(v, "\x22%\r\n!^") {
			label := "命令行参数"
			if i == 0 {
				label = "抖音工具路径"
			}
			return officialCmdOutput{}, fmt.Errorf("%w（%s）；请将工程移到普通路径或直接在抖音工具手动导入", errUnsafeCmdArg, label)
		}
		parts[i] = "\"" + v + "\""
	}
	sys := filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe")
	cmd := exec.CommandContext(ctx, sys)
	cmd.Dir = os.Getenv("SystemRoot")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CmdLine: "cmd.exe /d /v:off /s /c \"" + strings.Join(parts, " ") + "\""}
	var stdoutBuf, stderrBuf capped
	cmd.Stdout = &stdoutBuf
	cmd.Stderr = &stderrBuf
	cmd.Cancel = func() error {
		if cmd.Process != nil {
			tk := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"), "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
			quietCommand(tk)
			_ = tk.Run()
			return cmd.Process.Kill()
		}
		return nil
	}
	cmd.WaitDelay = 3 * time.Second
	e := cmd.Run()
	exitCode := 0
	var exitErr *exec.ExitError
	if errors.As(e, &exitErr) {
		exitCode = exitErr.ExitCode()
	}
	timedOut := errors.Is(ctx.Err(), context.DeadlineExceeded)
	if ctx.Err() != nil {
		e = ctx.Err()
	}
	return officialCmdOutput{
		Stdout:          stdoutBuf.b.String(),
		Stderr:          stderrBuf.b.String(),
		ExitCode:        exitCode,
		TimedOut:        timedOut,
		StdoutTruncated: stdoutBuf.truncated,
		StderrTruncated: stderrBuf.truncated,
	}, e
}

func openCodexDraft(root string) error {
	draft := "$douyin-workbench 测试这个抖音小程序。核对官方窗口和模拟器回执；只测试，不上传或发布。"
	link := "codex://threads/new?" + url.Values{"path": []string{root}, "prompt": []string{draft}}.Encode()
	// Use percent-encoded spaces instead of form encoding for desktop URL handlers.
	ptr, _ := syscall.UTF16PtrFromString(strings.ReplaceAll(link, "+", "%20"))
	verb, _ := syscall.UTF16PtrFromString("open")
	code, _, _ := syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(ptr)), 0, 0, 1)
	if code <= 32 {
		return fmt.Errorf("桌面应用未注册链接")
	}
	return nil
}
