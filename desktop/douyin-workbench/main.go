package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type appState struct {
	Approval string   `json:"approval,omitempty"`
	Project  *project `json:"project"`
	Preview  string   `json:"preview"`
	Busy     string   `json:"busy"`
	Report   *report  `json:"report"`
	Message  string   `json:"message"`
	Error    string   `json:"error"`
	Codex    string   `json:"codex"`
	QR       bool     `json:"qr"`
}
type studio struct {
	decision                                                             chan bool
	mu                                                                   sync.Mutex
	state                                                                appState
	token, mediaToken, controlHost, origin, mediaHost, projects, exe, qr string
	ctx                                                                  context.Context
	minimize                                                             func()
	pendingMinimize                                                      bool
	slotLock                                                             io.Closer
	slotName, slotBase                                                   string
}

func newStudio(home, exe string) (*studio, func(), error) {
	a, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return nil, nil, e
	}
	b, e := net.Listen("tcp4", "127.0.0.1:17890")
	if e != nil {
		b, e = net.Listen("tcp4", "127.0.0.1:0")
	}
	if e != nil {
		a.Close()
		return nil, nil, e
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &studio{ctx: ctx, projects: home, exe: exe, controlHost: a.Addr().String(), origin: "http://" + a.Addr().String(), mediaHost: b.Addr().String(), token: nonce(), mediaToken: nonce()}
	srv := &http.Server{Handler: http.HandlerFunc(s.control), ReadHeaderTimeout: 5 * time.Second}
	media := &http.Server{Handler: http.HandlerFunc(s.media), ReadHeaderTimeout: 5 * time.Second}
	go srv.Serve(a)
	go media.Serve(b)
	return s, func() { cancel(); _ = srv.Close(); _ = media.Close(); s.releaseSlot() }, nil
}
func (s *studio) releaseSlot() {
	s.mu.Lock()
	lock := s.slotLock
	s.slotLock = nil
	s.slotName = ""
	s.slotBase = ""
	s.mu.Unlock()
	if lock != nil {
		_ = lock.Close()
	}
}
func (s *studio) setMinimizer(fn func()) {
	s.mu.Lock()
	s.minimize = fn
	pending := s.pendingMinimize
	s.pendingMinimize = false
	s.mu.Unlock()
	if pending && fn != nil {
		fn()
	}
}
func (s *studio) requestMinimize() {
	s.mu.Lock()
	fn := s.minimize
	if fn == nil {
		s.pendingMinimize = true
	}
	s.mu.Unlock()
	if fn != nil {
		fn()
	}
}
func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func (s *studio) finish(action string, apply func(*appState)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.state.Busy != action {
		return
	}
	if apply != nil {
		apply(&s.state)
	}
	s.state.Busy = ""
}
func (s *studio) completeImport(p project) appState {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mediaToken = nonce()
	s.qr = ""
	s.state = appState{Project: &p, Preview: "http://" + s.mediaHost + "/" + s.mediaToken + "/index.html"}
	var r report
	if jsonFile(filepath.Join(p.Root, ".hudong", "last-test.json"), 1<<20, &r) == nil && r.Root == p.Root {
		s.state.Report = &r
	}
	return s.state
}
func (s *studio) setProject(p project) {
	_ = s.completeImport(p)
}
func (s *studio) copyState() appState { s.mu.Lock(); defer s.mu.Unlock(); return s.state }
func (s *studio) start(action string) (*project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.state.Busy != "" {
		return nil, errors.New("请等待当前操作结束")
	}
	if s.state.Project == nil && action != "import" {
		return nil, errors.New("请先导入一个抖音小程序 ZIP")
	}
	s.state.Busy = action
	s.state.Message = ""
	s.state.Error = ""
	if action == "agent" || action == "test" || action == "codex" {
		s.state.Report = nil
	}
	if action == "codex" || action == "agent" {
		s.state.Codex = ""
	}
	if action == "qr" {
		s.qr = ""
		s.state.QR = false
	}
	return s.state.Project, nil
}
func (s *studio) control(w http.ResponseWriter, r *http.Request) {
	if r.Host != s.controlHost {
		http.Error(w, "invalid host", 403)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if !strings.HasPrefix(r.URL.Path, "/api/") {
		if r.Method != "GET" && r.Method != "HEAD" {
			w.WriteHeader(405)
			return
		}
		n := strings.TrimPrefix(r.URL.Path, "/")
		if n == "" {
			n = "index.html"
		}
		if n != "index.html" && n != "studio.css" && n != "studio.js" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-src http://"+s.mediaHost+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		b, _ := resources.ReadFile("ui/" + n)
		w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(n)))
		w.Write(b)
		return
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Workbench-Session")), []byte(s.token)) != 1 || (r.Method != "GET" && r.Header.Get("Origin") != s.origin) {
		w.WriteHeader(403)
		return
	}
	switch r.URL.Path {
	case "/api/state":
		if r.Method != "GET" {
			w.WriteHeader(405)
			return
		}
		writeJSON(w, 200, s.copyState())
	case "/api/evidence":
		if r.Method != "GET" {
			w.WriteHeader(405)
			return
		}
		state := s.copyState()
		if state.Project == nil || state.Report == nil {
			http.NotFound(w, r)
			return
		}
		f := state.Report.Screenshot
		if filepath.Dir(f) != filepath.Join(state.Project.Root, ".hudong") || !regexp.MustCompile(`^ide-[a-f0-9]{40}\.png$`).MatchString(filepath.Base(f)) || !validPNG(f) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		http.ServeFile(w, r, f)
	case "/api/decision":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var q struct {
			ID    string
			Allow bool
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&q) != nil {
			w.WriteHeader(400)
			return
		}
		s.mu.Lock()
		if q.ID == "" || q.ID != s.state.Approval || s.decision == nil {
			s.mu.Unlock()
			w.WriteHeader(409)
			return
		}
		ch := s.decision
		s.decision = nil
		s.state.Approval = ""
		s.mu.Unlock()
		ch <- q.Allow
		writeJSON(w, 200, s.copyState())
	case "/api/qr":
		if r.Method != "GET" {
			w.WriteHeader(405)
			return
		}
		s.mu.Lock()
		q := s.qr
		s.mu.Unlock()
		if q == "" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		http.ServeFile(w, r, q)
	case "/api/import":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		if _, e := s.start("import"); e != nil {
			writeJSON(w, 409, e.Error())
			return
		}
		defer s.finish("import", nil)
		tmp, e := os.CreateTemp("", "douyin-import-*.zip")
		if e != nil {
			writeJSON(w, 500, "无法创建临时文件")
			return
		}
		defer os.Remove(tmp.Name())
		defer tmp.Close()
		n, e := io.Copy(tmp, http.MaxBytesReader(w, r.Body, maxBundle))
		if e != nil {
			writeJSON(w, 400, "ZIP 不完整或超过 4 GiB")
			return
		}
		p, e := importZIP(tmp, n, s.projects, s.exe)
		if e != nil {
			writeJSON(w, 400, e.Error())
			return
		}
		writeJSON(w, 200, s.completeImport(p))
	case "/api/action":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var q struct {
			Action string
			Note   string
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&q) != nil || len([]rune(q.Note)) > 500 {
			w.WriteHeader(400)
			return
		}
		switch q.Action {
		case "test", "open-ide", "codex", "agent", "desktop", "folder", "qr":
		default:
			w.WriteHeader(400)
			return
		}
		p, e := s.start(q.Action)
		if e != nil {
			writeJSON(w, 409, e.Error())
			return
		}
		go s.action(*p, q.Action, q.Note)
		writeJSON(w, 202, s.copyState())
	default:
		http.NotFound(w, r)
	}
}
func applyOpenIDEEffect(s *studio, projectRoot, targetRoot string, autoMinimize bool, receipt openReceipt) (msg, reason string) {
	switch receipt.Status {
	case "opened":
		msg = receipt.Detail
		if targetRoot != projectRoot {
			msg += " 本机调试期间请保持工作台在任务栏运行，试玩结束后直接关闭即可。"
		}
		if receipt.Window != "" {
			s.requestMinimize()
		}
	case "requested":
		msg = receipt.Detail
	default:
		reason = receipt.Detail
		if !autoMinimize && receipt.Window != "" && !strings.Contains(receipt.Detail, "授权") && !strings.Contains(receipt.Detail, "登录") {
			s.requestMinimize()
		}
		if targetRoot != projectRoot {
			hint := "本机调试期间请保持工作台在任务栏运行。"
			if receipt.Window == "" {
				hint += "也可以先在左侧试玩，或在抖音工具里手动导入：" + receipt.Target
			} else {
				hint += "请在已打开的抖音开发者工具左上角点一次「编译」。"
			}
			reason += " " + hint
		}
	}
	return msg, reason
}

func (s *studio) runOpenIDE(ctx context.Context, p project, autoMinimize bool) {
	var msg, reason string
	if liveURL, cfgErr := readMiniappPlayerURL(filepath.Join(p.Root, "miniapp", "config.js")); cfgErr != nil {
		reason = cfgErr.Error()
		_ = saveJSON(p.Root, "last-open.json", openReceipt{
			Time:   time.Now(),
			Target: filepath.Join(p.Root, "miniapp"),
			Status: "needs-attention",
			Stage:  "config",
			Detail: reason,
		})
	} else {
		p.PlayerURL = liveURL
	}
	targetRoot := p.Root
	if reason == "" && p.PlayerURL == "" {
		var err error
		targetRoot, err = s.prepareSimulator(p)
		if err != nil {
			reason = "无法准备本机调试工程：" + err.Error()
			_ = saveJSON(p.Root, "last-open.json", openReceipt{
				Time:   time.Now(),
				Target: filepath.Join(p.Root, "miniapp"),
				Status: "needs-attention",
				Stage:  "prepare-simulator",
				Detail: reason,
			})
		}
	}
	if reason == "" {
		receipt := openOfficialTarget(ctx, p, targetRoot)
		msg, reason = applyOpenIDEEffect(s, p.Root, targetRoot, autoMinimize, receipt)
	}
	s.finish("open-ide", func(st *appState) {
		st.Message = msg
		st.Error = reason
	})
}
func (s *studio) action(p project, action, note string) {
	ctx, cancel := context.WithTimeout(s.ctx, 5*time.Minute)
	defer cancel()
	var rep *report
	var msg, reason, agent, qr string
	switch action {
	case "agent":
		v := driveCodex(ctx, p, note, s.approveTest)
		rep = v.Report
		agent = v.Text
		reason = v.Error
	case "open-ide":
		s.runOpenIDE(ctx, p, false)
		return
	case "open-ide-auto":
		s.runOpenIDE(ctx, p, true)
		return
	case "test":
		v := localTest(ctx, p, "")
		rep = &v
		if testFailed(v) {
			reason = "部分本机检查未通过，请查看回执。"
		} else {
			msg = "本次本机检查已有回执；待确认项请在抖音工具中查看。"
			if v.Screenshot != "" {
				msg = "已确认官方模拟器的入口页面，并保存本轮截图。"
			}
		}
	case "codex":
		v := codexTest(ctx, p, note)
		rep = v.Report
		agent = v.Text
		reason = v.Error
	case "desktop":
		if err := openCodexDraft(p.Root); err == nil {
			msg = "已向桌面 Codex 发送工程目录和预填的技能指令。请在桌面会话中点「发送」。"
		} else if cli := codexCLI(); cli != "" {
			if _, e := run(ctx, p.Root, "", cli, "app", p.Root); e == nil {
				msg = "已请求桌面 Codex 打开工程；在新会话中输入 $douyin-workbench 测试这个项目。"
			} else {
				reason = "未能打开桌面 Codex，请在桌面应用中手动打开工程目录。"
			}
		} else {
			reason = "未检测到桌面 Codex，请先安装 Windows 桌面应用。"
		}
	case "folder":
		if e := openFolder(p.Root); e != nil {
			reason = e.Error()
		} else {
			msg = "已打开本机工程目录。"
		}
	case "qr":
		q, e := runQR(ctx, p)
		if e != nil {
			reason = e.Error()
		} else {
			qr = q
			msg = "真机预览码已生成，可使用抖音扫码。"
		}
	}
	s.finish(action, func(st *appState) {
		if rep != nil {
			st.Report = rep
		}
		if action == "codex" || action == "agent" {
			st.Codex = agent
		}
		if qr != "" {
			s.qr = qr
			st.QR = true
		}
		st.Message = msg
		st.Error = reason
	})
}
func (s *studio) approveTest(ctx context.Context) bool {
	ch := make(chan bool, 1)
	id := nonce()
	s.mu.Lock()
	s.decision = ch
	s.state.Approval = id
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		if s.state.Approval == id {
			s.state.Approval = ""
			s.decision = nil
		}
		s.mu.Unlock()
	}()
	select {
	case allowed := <-ch:
		return allowed && ctx.Err() == nil
	case <-ctx.Done():
		return false
	case <-time.After(110 * time.Second):
		return false
	}
}

func (s *studio) media(w http.ResponseWriter, r *http.Request) {
	if r.Host != s.mediaHost || (r.Method != "GET" && r.Method != "HEAD") {
		w.WriteHeader(403)
		return
	}
	s.mu.Lock()
	prefix := "/" + s.mediaToken + "/"
	p := s.state.Project
	s.mu.Unlock()
	if p == nil || !strings.HasPrefix(r.URL.Path, prefix) {
		http.NotFound(w, r)
		return
	}
	n := strings.TrimPrefix(r.URL.Path, prefix)
	if !portablePath(n) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Permissions-Policy", "clipboard-read=(), clipboard-write=(), camera=(), microphone=(), geolocation=()")
	w.Header().Set("Cache-Control", "no-store")
	if n == "restart.html" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'")
		io.WriteString(w, `<!doctype html><meta charset="utf-8"><script src="./restart.js"></script>`)
		return
	}
	if n == "restart.js" {
		w.Header().Set("Content-Type", "text/javascript")
		io.WriteString(w, `fetch('./manifest.json').then(r=>r.json()).then(m=>{localStorage.removeItem('ohmygame:playable:'+m.scope);location.replace('./index.html')}).catch(()=>location.replace('./index.html'));`)
		return
	}
	// Only the published definition and media come from the import. Never serve its HTML or executable scripts.
	if n == "manifest.json" || n == "playable.json" || strings.HasPrefix(n, "assets/media/") {
		if strings.HasPrefix(n, "assets/media/") {
			if !regexp.MustCompile(`^assets/media/[a-zA-Z0-9_-]+\.(mp4|webm|mov|m4v|png|jpe?g|webp|gif|avif|svg|mp3|wav|ogg|m4a|aac|woff2?|ttf|glb|bin)$`).MatchString(n) {
				http.NotFound(w, r)
				return
			}
			if strings.EqualFold(path.Ext(n), ".svg") {
				w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
				w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
			}
		}
		f, e := safeFile(filepath.Join(p.Root, "web"), n)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, f)
		return
	}
	player, _ := fs.Sub(resources, "player")
	f, e := player.Open(n)
	if e != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, e := f.Stat()
	if e != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' blob:; connect-src 'self' blob:; media-src 'self' data: blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
	w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(n)))
	_, _ = io.Copy(w, f)
}
func launch() error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	cache, e := os.UserCacheDir()
	if e != nil {
		return e
	}
	base := filepath.Join(cache, "Puteng", "DouyinWorkbench")
	f, e := os.Open(exe)
	if e != nil {
		return e
	}
	defer f.Close()
	start, size, mode, e := readOverlay(f)
	if e != nil {
		return e
	}
	projects := filepath.Join(base, "projects")
	var loaded *project
	if len(os.Args) == 2 && strings.HasSuffix(strings.ToLower(os.Args[1]), ".zip") {
		z, e := os.Open(os.Args[1])
		if e != nil {
			return e
		}
		defer z.Close()
		st, e := z.Stat()
		if e != nil {
			return e
		}
		p, e := importZIP(z, st.Size(), projects, exe)
		if e != nil {
			return e
		}
		loaded = &p
	} else if size > 0 {
		p, e := importZIP(io.NewSectionReader(f, start, size), size, projects, exe)
		if e != nil {
			return e
		}
		if mode == ideFooterMagic && len(os.Args) == 1 && p.PlayerURL != "" {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			receipt := openOfficialTarget(ctx, p, p.Root)
			if receipt.Status != "opened" {
				showImportReceipt(receipt)
			}
			return nil
		}
		loaded = &p
	}
	s, close, e := newStudio(projects, exe)
	if e != nil {
		return e
	}
	defer close()
	autoOpenIDE := loaded != nil && mode == ideFooterMagic && len(os.Args) == 1
	if loaded != nil {
		s.setProject(*loaded)
		if autoOpenIDE {
			if _, e := s.start("open-ide"); e != nil {
				return e
			}
			go s.action(*loaded, "open-ide-auto", "")
		}
	}
	if e := showWindow(s.origin+"/#"+s.token, filepath.Join(base, "webview"), !autoOpenIDE, s.setMinimizer); e != nil {
		return fmt.Errorf("无法打开手机工作台，请确认已安装 Microsoft Edge WebView2 运行时：%w", e)
	}
	return nil
}
func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "test", "codex-test":
			p, e := helperRoot()
			if e != nil {
				fmt.Fprintln(os.Stderr, e)
				os.Exit(2)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
			defer cancel()
			if os.Args[1] == "codex-test" {
				r := codexTest(ctx, p, "")
				_ = json.NewEncoder(os.Stdout).Encode(r)
				if r.Error != "" || r.Report == nil || testFailed(*r.Report) {
					os.Exit(1)
				}
				if r.Report.Screenshot == "" {
					os.Exit(2)
				}
				return
			}
			r := localTest(ctx, p, "")
			_ = json.NewEncoder(os.Stdout).Encode(r)
			if testFailed(r) {
				os.Exit(1)
			}
			if r.Screenshot == "" {
				os.Exit(2)
			}
			return
		}
	}
	if e := launch(); e != nil {
		notifyError(e.Error())
		os.Exit(1)
	}
}
