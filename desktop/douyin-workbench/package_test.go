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
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func digestFor(b string) string {
	h := sha256.Sum256([]byte(b))
	return "sha256-" + base64.StdEncoding.EncodeToString(h[:])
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
	start, n, e := readOverlay(f)
	if e != nil || start != 13 || n != int64(len(z)) {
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
