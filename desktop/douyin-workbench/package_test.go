package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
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
}

func TestOneClickImportStaysInTargetAndSeparatesAuthorization(t *testing.T) {
	target := filepath.Join(t.TempDir(), "miniapp")
	checkTarget := func(verb string, args ...string) {
		t.Helper()
		if verb != "open-project-window" || strings.Join(args, "|") != "--path|"+target+"|--type|app|--mode|lite" {
			t.Fatalf("unexpected import: %s %v", verb, args)
		}
	}
	calls := 0
	r := openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		if calls == 1 {
			checkTarget(verb, args...)
			return map[string]any{"ok": true}, nil
		}
		if verb != "get-project-windows-info" {
			t.Fatalf("unexpected action: %s", verb)
		}
		return map[string]any{"codeWindows": []any{map[string]any{"id": "other", "path": filepath.Dir(target)}, map[string]any{"id": "mine", "path": target}}}, nil
	})
	if r.Status != "opened" || r.Window != "mine" || calls != 2 {
		t.Fatalf("did not verify exact project: %+v", r)
	}
	calls = 0
	r = openNativeProject(context.Background(), target, func(_ context.Context, verb string, args ...string) (map[string]any, error) {
		calls++
		checkTarget(verb, args...)
		return nil, fmt.Errorf("authorization pending")
	})
	if calls != 1 || r.Status != "needs-attention" || r.Window != "" {
		t.Fatalf("authorization was not respected: %+v", r)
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
