package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func digestFor(b string) string {
	h := sha256.Sum256([]byte(b))
	return "sha256-" + base64.StdEncoding.EncodeToString(h[:])
}

func TestApprovalOnlyResolvesCurrentRequestOnce(t *testing.T) {
	s := &studio{token: "session", controlHost: "localhost", origin: "http://localhost"}
	submit := func(id string, allow bool) int {
		body, _ := json.Marshal(map[string]any{"id": id, "allow": allow})
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", s.origin+"/api/decision", bytes.NewReader(body))
		r.Header.Set("X-Workbench-Session", s.token)
		r.Header.Set("Origin", s.origin)
		s.control(w, r)
		return w.Code
	}
	if submit("early", true) != 409 {
		t.Fatal("accepted before a request")
	}
	var previous string
	for _, choice := range []bool{false, true} {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		done := make(chan bool, 1)
		go func() { done <- s.approveTest(ctx) }()
		var id string
		for id == "" && ctx.Err() == nil {
			id = s.copyState().Approval
			if id == "" {
				time.Sleep(time.Millisecond)
			}
		}
		if id == "" || previous == id || submit(previous, true) != 409 {
			t.Fatal("stale approval resolved a new request")
		}
		if submit(id, choice) != 200 || <-done != choice {
			t.Fatal("choice was not respected")
		}
		if submit(id, true) != 409 || s.copyState().Approval != "" {
			t.Fatal("approval was reusable")
		}
		previous = id
	}
}

func TestAgentEvidenceDoesNotIncludeLocalProjectPath(t *testing.T) {
	base := `C:\Users\FixtureUser\Puteng\story`
	nested, _ := json.Marshal(map[string]string{"path": base + `\miniapp`})
	data := reportEvidence(report{Root: base, Steps: []step{{"size", "passed", string(nested)}, {"open", "manual", base}}})
	if strings.Contains(data, "FixtureUser") || !strings.Contains(data, "miniapp") || !json.Valid([]byte(data)) {
		t.Fatal("project path escaped into model evidence or result was lost")
	}
}
func fixtureZip(t *testing.T, extra map[string]string) []byte {
	t.Helper()
	graph := `{"graph":{"title":"渡口","nodes":[{}]}}`
	man := map[string]any{"version": 1, "runtime": "playable-nodes", "definition": map[string]any{"path": "./playable.json", "integrity": digestFor(graph)}, "assets": map[string]any{"a": map[string]any{"path": "./assets/media/a.png", "integrity": digestFor("image"), "size": 5}}}
	js, _ := json.Marshal(man)
	entries := map[string]string{"miniapp/project.config.json": `{"compileType":"miniprogram","appid":"testappId","projectname":"渡口"}`, "miniapp/app.json": `{"pages":["pages/play/index"]}`, "miniapp/config.js": `module.exports = {"playerUrl":""};`, "web/playable.json": graph, "web/manifest.json": string(js), "web/assets/media/a.png": "image", "web/index.html": "untrusted html", "open-douyin.cmd": "not an installed tool"}
	for k, v := range extra {
		entries[k] = v
	}
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for n, body := range entries {
		f, e := w.Create("导出/" + n)
		if e != nil {
			t.Fatal(e)
		}
		io.WriteString(f, body)
	}
	if w.Close() != nil {
		t.Fatal("zip")
	}
	return b.Bytes()
}
func TestPortableProjectAndBoundaries(t *testing.T) {
	d := t.TempDir()
	exe := filepath.Join(d, "template.exe")
	os.WriteFile(exe, []byte("trusted host"), 0600)
	z := fixtureZip(t, nil)
	home := filepath.Join(d, "work")
	p, e := importZIP(bytes.NewReader(z), int64(len(z)), home, exe)
	if e != nil {
		t.Fatal(e)
	}
	if p.Title != "渡口" || p.Media != 1 || p.Scenes != 1 {
		t.Fatal(p)
	}
	if _, e = os.Stat(filepath.Join(p.Root, "open-douyin.cmd")); !os.IsNotExist(e) {
		t.Fatal("imported an executable hook")
	}
	b, _ := os.ReadFile(filepath.Join(p.Root, ".hudong", "DouyinWorkbench.exe"))
	if string(b) != "trusted host" {
		t.Fatal("helper not installed")
	}
	edited := filepath.Join(p.Root, "miniapp", "config.js")
	os.WriteFile(edited, []byte("// author edit"), 0600)
	p2, e := importZIP(bytes.NewReader(z), int64(len(z)), home, exe)
	bb, _ := os.ReadFile(edited)
	if e != nil || p2.Root != p.Root || string(bb) != "// author edit" {
		t.Fatal("reimport lost independent changes", e)
	}
	for _, bad := range []map[string]string{{"../outside": "x"}, {"miniapp/CON.js": "x"}, {"miniapp/APP.JSON": "x"}, {"web/assets/media/a.png": "corrupt"}} {
		raw := fixtureZip(t, bad)
		_, e = importZIP(bytes.NewReader(raw), int64(len(raw)), home, exe)
		if e == nil {
			t.Fatal("invalid bundle accepted")
		}
	}
	overlay := filepath.Join(d, "demo.exe")
	var packed bytes.Buffer
	packed.WriteString("template host")
	packed.Write(z)
	packed.WriteString(footerMagic)
	binary.Write(&packed, binary.LittleEndian, uint64(len(z)))
	os.WriteFile(overlay, packed.Bytes(), 0600)
	f, _ := os.Open(overlay)
	defer f.Close()
	start, n, mode, e := readOverlay(f)
	if e != nil || mode != footerMagic || start != 13 || n != int64(len(z)) {
		t.Fatalf("overlay %d %d %v", start, n, e)
	}
	s, close, e := newStudio(home, exe)
	if e != nil {
		t.Fatal(e)
	}
	defer close()
	s.setProject(p)
	r, _ := http.Get(s.origin + "/api/state")
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("host API not protected")
	}
	req, _ := http.NewRequest("POST", s.origin+"/api/action", strings.NewReader(`{"action":"test"}`))
	req.Header.Set("X-Workbench-Session", s.token)
	req.Header.Set("Origin", "http://untrusted.example")
	r, _ = http.DefaultClient.Do(req)
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Fatal("foreign page can invoke host")
	}
	state := s.copyState()
	r, _ = http.Get(state.Preview)
	b, _ = io.ReadAll(r.Body)
	r.Body.Close()
	if string(b) == "untrusted html" {
		t.Fatal("preview executed archive HTML")
	}
}
func TestOfficialEvidenceBoundToWindow(t *testing.T) {
	root := t.TempDir()
	os.MkdirAll(filepath.Join(root, "miniapp"), 0700)
	os.MkdirAll(filepath.Join(root, ".hudong"), 0700)
	os.WriteFile(filepath.Join(root, "miniapp", "app.json"), []byte(`{"pages":["pages/play/index"]}`), 0600)
	window := json.Number("13")
	var calls []string
	fake := func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls = append(calls, verb)
		switch verb {
		case "check-ide-status":
			return map[string]any{"ideOnline": true}, nil
		case "get-project-windows-info":
			return map[string]any{"codeWindows": []any{map[string]any{"id": "wrong", "path": filepath.Join(root, "other")}, map[string]any{"id": window, "path": filepath.Join(root, "miniapp")}}}, nil
		}
		if len(args) < 2 || args[0] != "--window-id" || args[1] != "13" {
			return nil, fmt.Errorf("wrong window: %v", args)
		}
		switch verb {
		case "miniapp-runtime-info":
			return map[string]any{"currentPage": map[string]any{"route": "pages/play/index"}}, nil
		case "miniapp-image-screenshot":
			os.WriteFile(args[len(args)-1], []byte("\x89PNG\r\n\x1a\nfixture"), 0600)
		}
		return map[string]any{"ok": true}, nil
	}
	var steps []step
	file := officialTest(context.Background(), project{Root: root}, fake, func(n, s, d string) { steps = append(steps, step{n, s, d}) })
	if file == "" || !validPNG(file) || len(steps) < 4 || strings.Contains(strings.Join(calls, ","), "open-project-window") {
		t.Fatal(steps, calls)
	}
	// When no window exists yet and open-project-window exits cleanly with empty output, officialTest still polls and finishes.
	openPollCalls := 0
	var openSteps []step
	openFile := officialTest(context.Background(), project{Root: root}, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		switch verb {
		case "check-ide-status":
			return map[string]any{"ideOnline": true}, nil
		case "get-project-windows-info":
			openPollCalls++
			if openPollCalls == 1 {
				return map[string]any{"codeWindows": []any{}}, nil
			}
			return map[string]any{"codeWindows": []any{map[string]any{"id": window, "path": filepath.Join(root, "miniapp")}}}, nil
		case "open-project-window":
			return nil, fmt.Errorf("wrap: %w", errEmptyIDEOutput)
		case "miniapp-runtime-info":
			return map[string]any{"currentPage": map[string]any{"route": "pages/play/index"}}, nil
		case "miniapp-image-screenshot":
			os.WriteFile(args[len(args)-1], []byte("\x89PNG\r\n\x1a\nfixture"), 0600)
		}
		return map[string]any{"ok": true}, nil
	}, func(n, s, d string) { openSteps = append(openSteps, step{n, s, d}) })
	if openFile == "" || !validPNG(openFile) || openPollCalls < 2 {
		t.Fatalf("officialTest should poll after errEmptyIDEOutput on open-project-window: file=%q calls=%d steps=%+v", openFile, openPollCalls, openSteps)
	}
}

func TestOneClickImportStaysInTargetAndSeparatesAuthorization(t *testing.T) {
	target := filepath.Join(t.TempDir(), "miniapp")
	checkOpen := func(verb string, args ...string) {
		t.Helper()
		if verb != "open-project-window" || strings.Join(args, "|") != "--path|"+target+"|--type|app|--mode|full" {
			t.Fatalf("unexpected import: %s %v", verb, args)
		}
	}
	// Case 1: window not open yet -> precheck (empty) -> open -> poll -> compile.
	calls := 0
	r := openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		switch calls {
		case 1:
			if verb != "get-project-windows-info" {
				t.Fatalf("expected precheck first, got: %s", verb)
			}
			return map[string]any{"codeWindows": []any{}}, nil
		case 2:
			checkOpen(verb, args...)
			return map[string]any{"ok": true}, nil
		case 3:
			if verb != "get-project-windows-info" {
				t.Fatalf("unexpected action: %s", verb)
			}
			return map[string]any{"codeWindows": []any{map[string]any{"id": "other", "path": filepath.Dir(target)}, map[string]any{"id": "mine", "path": target}}}, nil
		case 4:
			if verb != "simulator-compile" || strings.Join(args, "|") != "--window-id|mine" {
				t.Fatalf("unexpected compile: %s %v", verb, args)
			}
			return map[string]any{"ok": true}, nil
		default:
			t.Fatalf("unexpected extra call %d: %s", calls, verb)
			return nil, nil
		}
	})
	if r.Status != "opened" || !r.Compiled || r.Window != "mine" || calls != 4 || !strings.Contains(r.Detail, "编译") {
		t.Fatalf("did not verify and compile exact project: %+v", r)
	}
	// Case 2: already open window is reused without re-issuing open-project-window.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		switch calls {
		case 1:
			if verb != "get-project-windows-info" {
				t.Fatalf("expected precheck first, got %s", verb)
			}
			return map[string]any{"codeWindows": []any{map[string]any{"id": "reused", "path": target}}}, nil
		case 2:
			if verb != "simulator-compile" || strings.Join(args, "|") != "--window-id|reused" {
				t.Fatalf("unexpected compile: %s %v", verb, args)
			}
			return map[string]any{"ok": true}, nil
		default:
			t.Fatalf("unexpected extra call %d: %s", calls, verb)
			return nil, nil
		}
	})
	if r.Status != "opened" || !r.Compiled || r.Window != "reused" || calls != 2 {
		t.Fatalf("expected existing window reuse without open-project-window: %+v calls=%d", r, calls)
	}
	// Case 3: authorization failure aborts without polling or switching client.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		if calls == 1 {
			return nil, errIDENotRunning
		}
		checkOpen(verb, args...)
		return nil, fmt.Errorf("authorization pending")
	})
	if calls != 2 || r.Status != "needs-attention" || r.Compiled || r.Window != "" {
		t.Fatalf("authorization was not respected: %+v calls=%d", r, calls)
	}
	// Case 4: compile authorization failure stops after first compile attempt.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		if calls == 1 {
			return map[string]any{"codeWindows": []any{}}, nil
		}
		if calls == 2 {
			return map[string]any{"ok": true}, nil
		}
		if calls == 3 {
			return map[string]any{"codeWindows": []any{map[string]any{"id": "mine", "path": target}}}, nil
		}
		return nil, fmt.Errorf("抖音 IDE 尚未授权此客户端。请在官方工具中允许 HudongWorkbench，再点一次联调。")
	})
	if r.Status != "needs-attention" || r.Compiled || calls != 4 {
		t.Fatalf("compile auth block was not surfaced: %+v calls=%d", r, calls)
	}
	// Case 5: compile busy retries once and stays needs-attention while preserving opened Window.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		if calls == 1 {
			return map[string]any{"codeWindows": []any{}}, nil
		}
		if calls == 2 {
			return map[string]any{"ok": true}, nil
		}
		if calls == 3 {
			return map[string]any{"codeWindows": []any{map[string]any{"id": "mine", "path": target}}}, nil
		}
		return nil, fmt.Errorf("compile busy")
	})
	if r.Status != "needs-attention" || r.Compiled || r.Window != "mine" || calls != 5 || !strings.Contains(r.Detail, "编译") {
		t.Fatalf("compile failure should stay visible for user action: %+v calls=%d", r, calls)
	}
	// Case 6: uri.fsPath match & strict ok:true compile confirmation.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		if calls == 1 {
			return map[string]any{"codeWindows": []any{}}, nil
		}
		if calls == 2 {
			return map[string]any{"ok": true}, nil
		}
		if calls == 3 {
			return map[string]any{"codeWindows": []any{map[string]any{"id": "uri-win", "project": map[string]any{"uri": map[string]any{"fsPath": target}}}}}, nil
		}
		return map[string]any{}, nil
	})
	if r.Status != "needs-attention" || r.Compiled || r.Window != "uri-win" || calls != 5 {
		t.Fatalf("expected uri.fsPath match and strict ok:true compile confirmation: %+v calls=%d", r, calls)
	}
	// Case 7: empty open output + transient query error recovers during poll & matches /c:/ URI path.
	winTarget := `C:\Users\demo\作品 (1)\miniapp`
	calls = 0
	r = openNativeProject(context.Background(), winTarget, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		switch calls {
		case 1:
			return nil, errIDENotRunning
		case 2:
			return nil, fmt.Errorf("wrap: %w", errEmptyIDEOutput)
		case 3:
			return nil, fmt.Errorf("transient ipc warm-up")
		case 4:
			return map[string]any{"codeWindows": []any{map[string]any{"id": "win-uri-path", "project": map[string]any{"uri": map[string]any{"path": "/c:/Users/demo/作品 (1)/miniapp"}}}}}, nil
		default:
			return map[string]any{"ok": true}, nil
		}
	})
	if r.Status != "opened" || !r.Compiled || r.Window != "win-uri-path" || calls != 5 {
		t.Fatalf("expected empty open output poll recovery and /c:/ uri.path match: %+v calls=%d", r, calls)
	}
	// Case 8: open-project-window timeout recovers if target window actually appeared.
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		switch calls {
		case 1:
			return map[string]any{"codeWindows": []any{}}, nil
		case 2:
			return interpretIDEResponse(verb, ideTimeout(verb), officialCmdOutput{TimedOut: true}, context.DeadlineExceeded, false)
		case 3:
			return map[string]any{"codeWindows": []any{map[string]any{"id": "late-win", "path": target}}}, nil
		default:
			return map[string]any{"ok": true}, nil
		}
	})
	if r.Status != "opened" || !r.Compiled || r.Window != "late-win" || calls != 4 {
		t.Fatalf("expected timeout recovery via window lookup: %+v calls=%d", r, calls)
	}
}

func TestStableDebugPathAcrossImmutableProjectSnapshots(t *testing.T) {
	home := t.TempDir()
	exe := filepath.Join(home, "workbench.exe")
	if err := os.WriteFile(exe, []byte("host"), 0600); err != nil {
		t.Fatal(err)
	}
	makeStoryZip := func(assetName, body string) []byte {
		graph := `{"graph":{"title":"渡口","nodes":[{}]}}`
		man := map[string]any{
			"version":    1,
			"runtime":    "playable-nodes",
			"scope":      "published:proj-123",
			"definition": map[string]any{"path": "./playable.json", "integrity": digestFor(graph)},
			"assets": map[string]any{
				"bg": map[string]any{"path": "./assets/media/" + assetName, "integrity": digestFor(body), "size": len(body)},
			},
		}
		js, _ := json.Marshal(man)
		return fixtureZip(t, map[string]string{
			"web/manifest.json":             string(js),
			"web/assets/media/" + assetName: body,
		})
	}
	z1 := makeStoryZip("old.png", "v1data")
	p1, err := importZIP(bytes.NewReader(z1), int64(len(z1)), home, exe)
	if err != nil {
		t.Fatal(err)
	}
	z2 := makeStoryZip("new.png", "v2data")
	p2, err := importZIP(bytes.NewReader(z2), int64(len(z2)), home, exe)
	if err != nil {
		t.Fatal(err)
	}
	if p1.Root == p2.Root {
		t.Fatalf("immutable snapshots must stay isolated: %s", p1.Root)
	}
	if p1.DebugSlot != "story-proj-123" || p2.DebugSlot != "story-proj-123" {
		t.Fatalf("expected shared debug slot, got %q / %q", p1.DebugSlot, p2.DebugSlot)
	}
	s, shutdown, err := newStudio(home, exe)
	if err != nil {
		t.Fatal(err)
	}
	s.setProject(p1)
	d1, err := s.prepareSimulator(p1)
	if err != nil {
		t.Fatal(err)
	}
	priv := filepath.Join(d1, "miniapp", "project.private.config.json")
	if err := os.WriteFile(priv, []byte(`{"setting":{"urlCheck":false}}`), 0600); err != nil {
		t.Fatal(err)
	}
	// Hardlink check: prepareSimulator must atomically replace config.js without mutating a hardlink partner.
	hardPartner := filepath.Join(home, "published-partner.js")
	if err := os.Link(filepath.Join(d1, "miniapp", "config.js"), hardPartner); err == nil {
		origCfg, _ := os.ReadFile(hardPartner)
		s.setProject(p2)
		if _, err := s.prepareSimulator(p2); err != nil {
			t.Fatal(err)
		}
		afterPartner, _ := os.ReadFile(hardPartner)
		if string(afterPartner) != string(origCfg) {
			t.Fatalf("prepareSimulator mutated hardlinked partner file")
		}
	}
	s.setProject(p2)
	d2, err := s.prepareSimulator(p2)
	if err != nil {
		t.Fatal(err)
	}
	if d1 != d2 {
		t.Fatalf("expected stable debug shell path across snapshots: %s != %s", d1, d2)
	}
	if b, err := os.ReadFile(priv); err != nil || !strings.Contains(string(b), "urlCheck") {
		t.Fatalf("debug IDE private config was not preserved: %v", err)
	}
	if _, err := os.Stat(filepath.Join(p1.Root, "web", "assets", "media", "old.png")); err != nil {
		t.Fatalf("v1 snapshot media should stay intact for running v1: %v", err)
	}
	// Concurrent second workbench instance gets an isolated debug slot while first is running.
	s2, shutdown2, err := newStudio(home, exe)
	if err != nil {
		t.Fatal(err)
	}
	s2.setProject(p2)
	dConcurrent, err := s2.prepareSimulator(p2)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(d1) != "story-proj-123" || filepath.Base(dConcurrent) != "story-proj-123-2" || dConcurrent == d1 {
		t.Fatalf("expected isolated debug slots story-proj-123 / story-proj-123-2, got %s / %s", d1, dConcurrent)
	}
	// After both instances close, a subsequent run reclaims the primary trusted debug slot.
	shutdown()
	shutdown2()
	s3, shutdown3, err := newStudio(home, exe)
	if err != nil {
		t.Fatal(err)
	}
	defer shutdown3()
	s3.setProject(p2)
	dReclaimed, err := s3.prepareSimulator(p2)
	if err != nil {
		t.Fatal(err)
	}
	if dReclaimed != d1 {
		t.Fatalf("expected primary trusted debug slot to be reclaimed after previous instances close: %s != %s", dReclaimed, d1)
	}
}

func TestStudioMinimizeCallbackOrder(t *testing.T) {
	var s studio
	called := 0
	s.requestMinimize()
	s.setMinimizer(func() { called++ })
	if called != 1 {
		t.Fatalf("expected pending minimize to fire once, got %d", called)
	}
	s.requestMinimize()
	if called != 2 {
		t.Fatalf("expected direct minimize to fire, got %d", called)
	}
}

func TestOfflineSimulatorUsesCurrentPlayerWithoutEditingRelease(t *testing.T) {
	home := t.TempDir()
	exe := filepath.Join(home, "workbench.exe")
	if err := os.WriteFile(exe, []byte("host"), 0600); err != nil {
		t.Fatal(err)
	}
	z := fixtureZip(t, nil)
	p, err := importZIP(bytes.NewReader(z), int64(len(z)), home, exe)
	if err != nil {
		t.Fatal(err)
	}
	release := filepath.Join(p.Root, "miniapp", "project.config.json")
	before, err := os.ReadFile(release)
	if err != nil {
		t.Fatal(err)
	}
	s, shutdown, err := newStudio(home, exe)
	if err != nil {
		t.Fatal(err)
	}
	defer shutdown()
	s.setProject(p)
	root, err := s.prepareSimulator(p)
	if err != nil {
		t.Fatal(err)
	}
	if root == p.Root {
		t.Fatal("debug shell overwrote release project")
	}
	var cfg struct {
		Appid   string
		Setting struct{ UrlCheck bool }
	}
	if err := jsonFile(filepath.Join(root, "miniapp", "project.config.json"), 1<<20, &cfg); err != nil || cfg.Appid != "testappId" || cfg.Setting.UrlCheck {
		t.Fatalf("debug configuration: %+v %v", cfg, err)
	}
	js, err := os.ReadFile(filepath.Join(root, "miniapp", "config.js"))
	if err != nil || !bytes.Contains(js, []byte(s.copyState().Preview)) {
		t.Fatalf("incorrect simulator player: %v", err)
	}
	url := strings.TrimSuffix(s.copyState().Preview, "index.html") + "manifest.json"
	r, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatal("debug player cannot fetch story")
	}
	after, err := os.ReadFile(release)
	if err != nil || !bytes.Equal(after, before) {
		t.Fatal("production config changed")
	}
	s.setProject(project{Root: t.TempDir(), Key: "different-story"})
	if _, err := s.prepareSimulator(p); err == nil {
		t.Fatal("served a different story")
	}
	r, err = http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	if r.StatusCode != 404 {
		t.Fatal("stale simulator URL still serves content")
	}
}

func TestInterpretIDEResponseDiagnosticsAndTimeouts(t *testing.T) {
	if ideTimeout("open-project-window") < 90*time.Second || ideTimeout("simulator-compile") < 65*time.Second || ideTimeout("get-project-windows-info") > 30*time.Second {
		t.Fatalf("unexpected IDE timeout budgets: open=%v compile=%v info=%v", ideTimeout("open-project-window"), ideTimeout("simulator-compile"), ideTimeout("get-project-windows-info"))
	}
	// Stderr noise does not break valid stdout JSON parsing.
	v, err := interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{
		Stdout: "\ufeff{\"ok\":true,\"id\":\"win1\"}",
		Stderr: "Warning: Electron deprecated flag",
	}, nil, false)
	if err != nil || v["ok"] != true {
		t.Fatalf("stderr noise broke valid JSON response: v=%v err=%v", v, err)
	}
	// Chinese and English login errors are classified distinctly.
	for _, stderr := range []string{"抖音开发者工具未登录，请先登录后再打开项目", "Error: Douyin IDE is not logged in"} {
		_, err = interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{Stderr: stderr, ExitCode: 1}, errors.New("exit status 1"), false)
		if !errors.Is(err, errIDELogin) {
			t.Fatalf("expected errIDELogin for %q, got %v", stderr, err)
		}
	}
	// Unsafe arg error is preserved verbatim.
	unsafeErr := fmt.Errorf("%w（命令行参数）", errUnsafeCmdArg)
	_, err = interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{}, unsafeErr, false)
	if !errors.Is(err, errUnsafeCmdArg) {
		t.Fatalf("unsafe arg error was masked: %v", err)
	}
	// Client authorization error triggers errIDEAuthorization.
	_, err = interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{
		Stdout:   `{"ok":false,"error":"client_not_authorized"}`,
		ExitCode: 1,
	}, errors.New("exit status 1"), false)
	if !errors.Is(err, errIDEAuthorization) {
		t.Fatalf("expected errIDEAuthorization, got %v", err)
	}
	// Timeout vs parent cancel remain distinct.
	_, err = interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{TimedOut: true}, context.DeadlineExceeded, false)
	if !errors.Is(err, errIDETimeout) {
		t.Fatalf("expected errIDETimeout, got %v", err)
	}
	_, err = interpretIDEResponse("open-project-window", 90*time.Second, officialCmdOutput{}, context.Canceled, true)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestWindowIDPathNormalizationAndDeduplication(t *testing.T) {
	target := `C:\Users\Demo\work\miniapp`
	payload := map[string]any{
		"codeWindows": []any{
			map[string]any{"id": "w1", "project": map[string]any{"uri": map[string]any{"path": "file:///C:/Users/Demo/work/miniapp"}}},
			map[string]any{"id": "w1", "path": `\\?\C:\Users\Demo\work\miniapp`},
		},
	}
	id, err := windowID(payload, target)
	if err != nil || id != "w1" {
		t.Fatalf("expected deduplicated match w1 across file:// and \\\\?\\ paths, got id=%q err=%v", id, err)
	}
	uncPayload := map[string]any{
		"codeWindows": []any{
			map[string]any{"id": "unc1", "path": `file://fileserver/share/story/miniapp`},
		},
	}
	id, err = windowID(uncPayload, `\\fileserver\share\story\miniapp`)
	if err != nil || id != "unc1" {
		t.Fatalf("expected UNC file:// path match unc1, got id=%q err=%v", id, err)
	}
}

func TestMediaServesSanitizedSVGAndFinishPreservesNewBusy(t *testing.T) {
	home := t.TempDir()
	exe := filepath.Join(home, "workbench.exe")
	if err := os.WriteFile(exe, []byte("host"), 0600); err != nil {
		t.Fatal(err)
	}
	svg := `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>`
	graph := `{"graph":{"title":"SVG测试","nodes":[{}]}}`
	man := map[string]any{
		"version":    1,
		"runtime":    "playable-nodes",
		"definition": map[string]any{"path": "./playable.json", "integrity": digestFor(graph)},
		"assets": map[string]any{
			"icon": map[string]any{"path": "./assets/media/icon.svg", "integrity": digestFor(svg), "size": len(svg)},
		},
	}
	manBytes, _ := json.Marshal(man)
	z := fixtureZip(t, map[string]string{
		"miniapp/config.js":         "\ufeff  module.exports  =  {\"playerUrl\":\" https://example.org/play \"};  ",
		"web/playable.json":         graph,
		"web/manifest.json":         string(manBytes),
		"web/assets/media/icon.svg": svg,
	})
	p, err := importZIP(bytes.NewReader(z), int64(len(z)), home, exe)
	if err != nil {
		t.Fatal(err)
	}
	if p.PlayerURL != "https://example.org/play" {
		t.Fatalf("expected BOM + whitespace config.js parsing, got %q", p.PlayerURL)
	}
	s, shutdown, err := newStudio(home, exe)
	if err != nil {
		t.Fatal(err)
	}
	defer shutdown()
	s.setProject(p)
	svgURL := strings.TrimSuffix(s.copyState().Preview, "index.html") + "assets/media/icon.svg"
	resp, err := http.Get(svgURL)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || !strings.Contains(resp.Header.Get("Content-Type"), "image/svg+xml") || !strings.Contains(resp.Header.Get("Content-Security-Policy"), "sandbox") || string(body) != svg {
		t.Fatalf("unexpected SVG response status=%d ct=%q csp=%q", resp.StatusCode, resp.Header.Get("Content-Type"), resp.Header.Get("Content-Security-Policy"))
	}
	if _, err := s.start("open-ide"); err != nil {
		t.Fatal(err)
	}
	s.finish("import", func(st *appState) { st.Error = "stale" })
	st := s.copyState()
	if st.Busy != "open-ide" || st.Error != "" {
		t.Fatalf("finish(import) clobbered active open-ide action: %+v", st)
	}
}

func TestOpenIDEEffectHandoffAndVisibilityRules(t *testing.T) {
	minimized := 0
	s := &studio{}
	s.setMinimizer(func() { minimized++ })

	// Manual open-ide hands off focus when target window is confirmed open, even if compile needs manual click.
	msg, reason := applyOpenIDEEffect(s, "/proj", "/dbg", false, openReceipt{Status: "needs-attention", Window: "w1", Detail: "compile pending", Target: "/dbg/miniapp"})
	if minimized != 1 || msg != "" || !strings.Contains(reason, "编译") {
		t.Fatalf("expected manual handoff minimize when window open: minimized=%d msg=%q reason=%q", minimized, msg, reason)
	}
	// Auth failure never minimizes workbench.
	_, _ = applyOpenIDEEffect(s, "/proj", "/dbg", false, openReceipt{Status: "needs-attention", Window: "w1", Detail: "尚未授权", Target: "/dbg/miniapp"})
	if minimized != 1 {
		t.Fatalf("auth failure must not minimize workbench: minimized=%d", minimized)
	}
	// Auto-open minimizes once opened & compiled.
	msg, reason = applyOpenIDEEffect(s, "/proj", "/dbg", true, openReceipt{Status: "opened", Compiled: true, Window: "w1", Detail: "已打开"})
	if minimized != 2 || reason != "" || !strings.Contains(msg, "任务栏") {
		t.Fatalf("expected auto-open minimize + taskbar notice: minimized=%d msg=%q reason=%q", minimized, msg, reason)
	}
	// Legacy tma requested state shows as non-error message.
	msg, reason = applyOpenIDEEffect(s, "/proj", "/proj", false, openReceipt{Status: "requested", Detail: "tma accepted"})
	if reason != "" || msg != "tma accepted" {
		t.Fatalf("requested status should not surface as error: msg=%q reason=%q", msg, reason)
	}
}

func TestPendingClientAuthSkipsPrecheckAndSurfacesAuthorization(t *testing.T) {
	target := filepath.Join(t.TempDir(), "miniapp")
	focused := 0
	var verbs []string
	r := openNativeProjectWithHooks(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		verbs = append(verbs, verb)
		return interpretIDEResponse(verb, ideTimeout(verb), officialCmdOutput{TimedOut: true}, context.DeadlineExceeded, false)
	}, func() bool { return true }, func() { focused++ })
	if r.Status != "needs-attention" || !strings.Contains(r.Detail, "允许 HudongWorkbench") || focused == 0 || len(verbs) != 1 || verbs[0] != "open-project-window" {
		t.Fatalf("expected pending auth to skip precheck, focus IDE, and explain authorization: receipt=%+v focused=%d verbs=%v", r, focused, verbs)
	}
}
