package main

import (
	"archive/zip"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

const footerMagic = "HDWBPK01"
const ideFooterMagic = "HDIDE001"
const maxBundle int64 = 4 << 30
const maxEntry uint64 = 512 << 20

var publishedScopePattern = regexp.MustCompile(`^published:([A-Za-z0-9_-]{1,80})$`)

//go:embed ui/* simulator skill/SKILL.md notices/* player
var resources embed.FS

type project struct {
	Title     string `json:"title"`
	Root      string `json:"root"`
	AppID     string `json:"appId"`
	PlayerURL string `json:"playerUrl"`
	Scenes    int    `json:"scenes"`
	Media     int    `json:"media"`
	Key       string `json:"key"`
	DebugSlot string `json:"debugSlot,omitempty"`
}
type assetFile struct {
	Path      string `json:"path"`
	Integrity string `json:"integrity"`
	Size      int64  `json:"size"`
}
type manifest struct {
	Runtime    string               `json:"runtime"`
	Version    int                  `json:"version"`
	Scope      string               `json:"scope"`
	Definition assetFile            `json:"definition"`
	Assets     map[string]assetFile `json:"assets"`
}

func jsonFile(p string, limit int64, v any) error {
	f, e := os.Open(p)
	if e != nil {
		return e
	}
	defer f.Close()
	s, e := f.Stat()
	if e != nil || s.Size() > limit {
		return errors.New("工程配置过大或无法读取")
	}
	return json.NewDecoder(io.LimitReader(f, limit+1)).Decode(v)
}
func portablePath(n string) bool {
	if n == "" || strings.ContainsAny(n, "\\:\x00") || strings.HasPrefix(n, "/") || path.Clean(n) != n {
		return false
	}
	for _, s := range strings.Split(n, "/") {
		if s == "" || strings.HasPrefix(s, ".") || strings.HasSuffix(s, ".") || strings.HasSuffix(s, " ") || strings.ContainsAny(s, "<>\x22|?*") || len(s) > 200 {
			return false
		}
		for _, r := range s {
			if r < 32 {
				return false
			}
		}
		a := strings.ToUpper(strings.Split(s, ".")[0])
		if a == "CON" || a == "PRN" || a == "AUX" || a == "NUL" || a == "CONIN$" || a == "CONOUT$" || ((strings.HasPrefix(a, "COM") || strings.HasPrefix(a, "LPT")) && len([]rune(a)) == 4 && strings.ContainsRune("0123456789¹²³", []rune(a)[3])) {
			return false
		}
	}
	return len(n) < 2048
}
func readOverlay(f *os.File) (start, size int64, mode string, err error) {
	st, e := f.Stat()
	if e != nil {
		return 0, 0, "", e
	}
	end := st.Size()
	if end < 16 {
		return end, 0, "", nil
	}
	var footer [16]byte
	if _, e = f.ReadAt(footer[:], end-16); e != nil {
		return 0, 0, "", e
	}
	mode = string(footer[:8])
	if mode != footerMagic && mode != ideFooterMagic {
		return end, 0, "", nil
	}
	n := binary.LittleEndian.Uint64(footer[8:])
	if n == 0 || n > uint64(maxBundle) || n > uint64(end-16) {
		return 0, 0, "", errors.New("EXE 附带的作品不完整，请重新下载")
	}
	return end - 16 - int64(n), int64(n), mode, nil
}
func safeFile(root, rel string) (string, error) {
	if !portablePath(rel) {
		return "", errors.New("工程文件路径无效")
	}
	f := filepath.Join(root, filepath.FromSlash(rel))
	real, e := filepath.EvalSymlinks(f)
	if e != nil {
		return "", e
	}
	base, e := filepath.EvalSymlinks(root)
	if e != nil {
		return "", e
	}
	r, e := filepath.Rel(base, real)
	if e != nil || !filepath.IsLocal(r) {
		return "", errors.New("文件不在工程目录内")
	}
	return real, nil
}

var moduleExportsPrefix = regexp.MustCompile(`^module\.exports\s*=\s*`)

func readMiniappPlayerURL(configPath string) (string, error) {
	file, e := os.Open(configPath)
	if e != nil {
		if os.IsNotExist(e) {
			return "", nil
		}
		return "", e
	}
	defer file.Close()
	b, e := io.ReadAll(io.LimitReader(file, 1<<20))
	if e != nil {
		return "", e
	}
	text := strings.TrimSpace(strings.TrimPrefix(string(b), "\ufeff"))
	if !moduleExportsPrefix.MatchString(text) {
		return "", errors.New("miniapp/config.js 格式无法识别（需为 module.exports = {...}）")
	}
	body := strings.TrimSpace(strings.TrimSuffix(moduleExportsPrefix.ReplaceAllString(text, ""), ";"))
	var v struct {
		PlayerURL string `json:"playerUrl"`
	}
	if err := json.Unmarshal([]byte(body), &v); err != nil {
		return "", fmt.Errorf("miniapp/config.js JSON 解析失败：%w", err)
	}
	return strings.TrimSpace(v.PlayerURL), nil
}

func inspect(root string) (project, manifest, error) {
	var p project
	var m manifest
	var c struct {
		ProjectName string `json:"projectname"`
		Appid       string `json:"appid"`
		CompileType string `json:"compileType"`
		MiniRoot    string `json:"miniprogramRoot"`
	}
	e := jsonFile(filepath.Join(root, "miniapp", "project.config.json"), 1<<20, &c)
	if e != nil || c.CompileType != "miniprogram" || (c.MiniRoot != "" && c.MiniRoot != "." && c.MiniRoot != "./") {
		return p, m, errors.New("未找到有效的抖音小程序工程 miniapp/project.config.json")
	}
	e = jsonFile(filepath.Join(root, "web", "manifest.json"), 8<<20, &m)
	if e != nil || m.Runtime != "playable-nodes" || m.Version != 1 || m.Definition.Path != "./playable.json" {
		return p, m, errors.New("这不是本编辑器导出的互动影游：缺少有效的 web/manifest.json")
	}
	var g struct {
		Graph struct {
			Title string            `json:"title"`
			Nodes []json.RawMessage `json:"nodes"`
		} `json:"graph"`
	}
	if e = jsonFile(filepath.Join(root, "web", "playable.json"), 64<<20, &g); e != nil {
		return p, m, errors.New("作品剧情定义无效")
	}
	p = project{Title: c.ProjectName, Root: root, AppID: c.Appid, Scenes: len(g.Graph.Nodes), Media: len(m.Assets), Key: filepath.Base(root), DebugSlot: projectFolderKey(m.Scope, filepath.Base(root))}
	if p.Title == "" {
		p.Title = g.Graph.Title
	}
	if p.Title == "" {
		p.Title = "互动影游"
	}
	if u, err := readMiniappPlayerURL(filepath.Join(root, "miniapp", "config.js")); err == nil {
		p.PlayerURL = u
	}
	return p, m, nil
}
func checkMedia(root string, m manifest) error {
	web := filepath.Join(root, "web")
	all := []assetFile{m.Definition}
	for _, v := range m.Assets {
		all = append(all, v)
	}
	for i, v := range all {
		r := strings.TrimPrefix(v.Path, "./")
		if !strings.HasPrefix(v.Path, "./") || (i != 0 && !strings.HasPrefix(r, "assets/media/")) {
			return errors.New("成品清单的媒体路径不正确")
		}
		file, e := safeFile(web, r)
		if e != nil {
			return fmt.Errorf("缺少素材：%s", r)
		}
		f, e := os.Open(file)
		if e != nil {
			return e
		}
		h := sha256.New()
		n, e := io.Copy(h, f)
		f.Close()
		if e != nil || "sha256-"+base64.StdEncoding.EncodeToString(h.Sum(nil)) != v.Integrity || (i != 0 && v.Size != n) {
			return fmt.Errorf("成品校验失败：%s", r)
		}
	}
	return nil
}
func allowedMember(rel string) bool {
	if strings.HasPrefix(rel, "miniapp/") {
		switch strings.ToLower(path.Ext(rel)) {
		case ".js", ".json", ".ttss", ".ttml", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".css":
			return !strings.HasSuffix(strings.ToLower(rel), "/package.json") && !strings.Contains(strings.ToLower(rel), "/node_modules/")
		}
		return false
	}
	if !strings.HasPrefix(rel, "web/") {
		return false
	}
	switch strings.ToLower(path.Ext(rel)) {
	case ".json", ".js", ".css", ".html", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mov", ".m4v", ".gif", ".ogg", ".mp3", ".wav", ".m4a", ".aac", ".avif", ".ttf", ".woff", ".woff2", ".glb", ".bin":
		return true
	}
	return false
}
func projectFolderKey(scope, fallbackHash string) string {
	if m := publishedScopePattern.FindStringSubmatch(scope); len(m) == 2 {
		return "story-" + m[1]
	}
	return fallbackHash
}

func importZIP(reader io.ReaderAt, n int64, home, exe string) (project, error) {
	var zero project
	if n <= 0 || n > maxBundle {
		return zero, errors.New("请选择不超过 4 GiB 的完整互动影游 ZIP")
	}
	z, e := zip.NewReader(reader, n)
	if e != nil || len(z.File) > 20000 {
		return zero, errors.New("压缩包无效或文件条目过多")
	}
	prefix := ""
	found := 0
	for _, f := range z.File {
		if f.Name == "miniapp/project.config.json" || strings.HasSuffix(f.Name, "/miniapp/project.config.json") {
			prefix = strings.TrimSuffix(f.Name, "miniapp/project.config.json")
			found++
		}
	}
	if found != 1 {
		return zero, errors.New("选择完整的抖音小程序 ZIP，包内必须只有一个 miniapp 工程")
	}
	h := sha256.New()
	if _, e = io.Copy(h, io.NewSectionReader(reader, 0, n)); e != nil {
		return zero, e
	}
	key := hex.EncodeToString(h.Sum(nil))[:24]
	root := filepath.Join(home, key)
	if _, e = os.Stat(filepath.Join(root, ".hudong", "ready")); e == nil {
		p, _, err := inspect(root)
		if err == nil {
			err = installTools(root, exe)
		}
		return p, err
	}
	if e = os.MkdirAll(home, 0700); e != nil {
		return zero, e
	}
	tmp, e := os.MkdirTemp(home, ".import-")
	if e != nil {
		return zero, e
	}
	defer os.RemoveAll(tmp)
	seen := map[string]bool{}
	var total uint64
	for _, f := range z.File {
		name := strings.TrimSuffix(f.Name, "/")
		if !portablePath(name) || f.Mode()&os.ModeSymlink != 0 {
			return zero, errors.New("压缩包包含无效的路径或链接")
		}
		if !strings.HasPrefix(f.Name, prefix) || f.FileInfo().IsDir() {
			continue
		}
		rel := strings.TrimPrefix(f.Name, prefix)
		if !allowedMember(rel) {
			continue
		}
		k := strings.ToLower(rel)
		if seen[k] || f.UncompressedSize64 > maxEntry || total+f.UncompressedSize64 > uint64(maxBundle) {
			return zero, errors.New("压缩包有重复文件或超出大小限制")
		}
		seen[k] = true
		total += f.UncompressedSize64
		to := filepath.Join(tmp, filepath.FromSlash(rel))
		if e = os.MkdirAll(filepath.Dir(to), 0700); e != nil {
			return zero, e
		}
		src, e := f.Open()
		if e != nil {
			return zero, e
		}
		dst, e := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			src.Close()
			return zero, e
		}
		size, err := io.Copy(dst, io.LimitReader(src, int64(f.UncompressedSize64)+1))
		src.Close()
		closeErr := dst.Close()
		if err != nil || closeErr != nil || size != int64(f.UncompressedSize64) {
			return zero, errors.New("压缩包内容损坏或不完整")
		}
	}
	p, m, e := inspect(tmp)
	if e != nil {
		return zero, e
	}
	if e = checkMedia(tmp, m); e != nil {
		return zero, e
	}
	if e = installTools(tmp, exe); e != nil {
		return zero, e
	}
	if e = os.WriteFile(filepath.Join(tmp, ".hudong", "ready"), []byte(key), 0600); e != nil {
		return zero, e
	}
	if e = os.Rename(tmp, root); e != nil {
		if _, ok := os.Stat(filepath.Join(root, ".hudong", "ready")); ok == nil {
			p, _, err := inspect(root)
			return p, err
		}
		return zero, e
	}
	p.Root = root
	p.Key = key
	p.DebugSlot = projectFolderKey(m.Scope, key)
	return p, nil
}

func installTools(root, exe string) error {
	for _, d := range []string{".hudong", ".agents/skills/douyin-workbench"} {
		if e := os.MkdirAll(filepath.Join(root, d), 0700); e != nil {
			return e
		}
	}
	notices, _ := resources.ReadDir("notices")
	for _, n := range notices {
		b, _ := resources.ReadFile("notices/" + n.Name())
		if e := os.WriteFile(filepath.Join(root, ".hudong", "LICENSE-"+n.Name()), b, 0600); e != nil {
			return e
		}
	}
	skill, _ := resources.ReadFile("skill/SKILL.md")
	if e := os.WriteFile(filepath.Join(root, ".agents", "skills", "douyin-workbench", "SKILL.md"), skill, 0600); e != nil {
		return e
	}
	agent := filepath.Join(root, "AGENTS.md")
	if _, e := os.Lstat(agent); os.IsNotExist(e) {
		if e = os.WriteFile(agent, []byte("# 互动影游 Windows 联调工程\n用户要求测试抖音小程序时，使用 $douyin-workbench。web/ 是网页成品，miniapp/ 是要打开的抖音工程。\n"), 0600); e != nil {
			return e
		}
	}
	self, e := os.Open(exe)
	if e != nil {
		return e
	}
	defer self.Close()
	length, _, _, e := readOverlay(self)
	if e != nil {
		return e
	}
	source := io.NewSectionReader(self, 0, length)
	h := sha256.New()
	if _, e = io.Copy(h, source); e != nil {
		return e
	}
	dest := filepath.Join(root, ".hudong", "DouyinWorkbench.exe")
	if f, err := os.Open(dest); err == nil {
		old := sha256.New()
		_, err = io.Copy(old, f)
		f.Close()
		if err == nil && hex.EncodeToString(old.Sum(nil)) == hex.EncodeToString(h.Sum(nil)) {
			return nil
		}
	}
	tmp, e := os.CreateTemp(filepath.Dir(dest), ".tool-*")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	_, e = io.Copy(tmp, io.NewSectionReader(self, 0, length))
	ce := tmp.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	if e = os.Chmod(tmp.Name(), 0700); e != nil {
		return e
	}
	return os.Rename(tmp.Name(), dest)
}
