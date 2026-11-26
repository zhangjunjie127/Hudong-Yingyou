package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"time"
)

type rpcEvent struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
	Result json.RawMessage `json:"result"`
	Error  json.RawMessage `json:"error"`
}

// One temporary Codex thread, one fixed app-owned tool, and a fresh visible user
// decision before executing it. Shell, file-edit and third-party requests are not approved.
func driveCodex(ctx context.Context, p project, note string, approve func(context.Context) bool) agentResult {
	var out agentResult
	cli := codexCLI()
	if cli == "" {
		out.Error = "未找到 Windows Codex CLI。"
		return out
	}
	cmd := exec.CommandContext(ctx, cli, "app-server", "--listen", "stdio://",
		"-c", "features.shell_tool=false", "-c", "features.unified_exec=false",
		"-c", "features.apps=false", "-c", "features.plugins=false", "-c", "features.computer_use=false",
		"-c", "features.hooks=false", "-c", "features.multi_agent_v2=false", "-c", "web_search=\"disabled\"",
		"-c", "mcp_servers={}")
	quietCommand(cmd)
	cmd.Dir = p.Root
	stdin, e := cmd.StdinPipe()
	if e != nil {
		out.Error = e.Error()
		return out
	}
	stdout, e := cmd.StdoutPipe()
	if e != nil {
		out.Error = e.Error()
		return out
	}
	cmd.Stderr = io.Discard
	if e = cmd.Start(); e != nil {
		out.Error = "无法启动 Codex app-server：" + e.Error()
		return out
	}
	done := make(chan struct{})
	defer func() {
		close(done)
		stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()
	events := make(chan rpcEvent, 32)
	go func() {
		defer close(events)
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 8192), 8<<20)
		for sc.Scan() {
			var q rpcEvent
			if json.Unmarshal(sc.Bytes(), &q) == nil {
				select {
				case events <- q:
				case <-done:
					return
				case <-ctx.Done():
					return
				}
			}
		}
	}()
	send := json.NewEncoder(stdin).Encode
	write := func(id int, method string, params any) error {
		return send(map[string]any{"id": id, "method": method, "params": params})
	}
	reply := func(id json.RawMessage, res any) error { return send(map[string]any{"id": id, "result": res}) }
	other := func(q rpcEvent) error {
		switch q.Method {
		case "mcpServer/elicitation/request":
			return reply(q.ID, map[string]any{"action": "decline"})
		case "item/commandExecution/requestApproval", "item/fileChange/requestApproval":
			return reply(q.ID, map[string]any{"decision": "decline"})
		case "item/permissions/requestApproval":
			return reply(q.ID, map[string]any{"permissions": map[string]any{}, "scope": "turn"})
		default:
			return send(map[string]any{"id": q.ID, "error": map[string]any{"code": -32601, "message": "This workbench only supports its local Douyin test tool."}})
		}
	}
	next := func() (rpcEvent, error) {
		select {
		case <-ctx.Done():
			return rpcEvent{}, errors.New("Codex 会话超时或已取消")
		case q, ok := <-events:
			if !ok {
				return rpcEvent{}, errors.New("Codex 会话已关闭，请检查 Windows Codex 登录与网络。")
			}
			return q, nil
		}
	}
	wait := func(id int) (json.RawMessage, error) {
		for {
			q, e := next()
			if e != nil {
				return nil, e
			}
			if q.Method != "" && len(q.ID) > 0 {
				if e = other(q); e != nil {
					return nil, e
				}
				continue
			}
			if q.Method == "" && string(q.ID) == fmt.Sprint(id) {
				if len(q.Error) > 0 && string(q.Error) != "null" {
					return nil, errors.New("Codex 未能建立只读联调会话，请检查桌面 CLI 版本和账号策略。")
				}
				return q.Result, nil
			}
		}
	}
	if e = write(1, "initialize", map[string]any{"clientInfo": map[string]string{"name": "hudong_workbench", "title": "互动影游抖音工作台", "version": "1.0.0"}, "capabilities": map[string]bool{"experimentalApi": true}}); e == nil {
		_, e = wait(1)
	}
	if e != nil {
		out.Error = e.Error()
		return out
	}
	_ = send(map[string]any{"method": "initialized", "params": map[string]any{}})
	instructions := "You are the Windows Douyin workbench tester. For this request use the provided douyin_test_project function once. The user will review a one-time permission in the workbench. Never use a shell, other MCP tools or file operations; do not upload, publish or approve a native IDE prompt. Report only observed evidence in Chinese. If declined or blocked, stop."
	tool := map[string]any{"type": "function", "name": "douyin_test_project", "description": "Request user confirmation, then validate the selected local story, open its official miniapp window, request compilation and collect fresh simulator evidence. No uploads. No arguments.", "inputSchema": map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}}
	if e = write(2, "thread/start", map[string]any{"cwd": p.Root, "ephemeral": true, "sandbox": "read-only", "approvalPolicy": "on-request", "developerInstructions": instructions, "dynamicTools": []any{tool}}); e != nil {
		out.Error = e.Error()
		return out
	}
	raw, e := wait(2)
	if e != nil {
		out.Error = e.Error()
		return out
	}
	var th struct {
		Thread struct {
			ID string `json:"id"`
		} `json:"thread"`
	}
	if json.Unmarshal(raw, &th) != nil || th.Thread.ID == "" {
		out.Error = "Codex 未返回会话 ID。"
		return out
	}
	tid := th.Thread.ID
	prompt := "Use douyin_test_project to test the current imported project once. Report what was observed, what needs the user, and what has not been verified, in Chinese."
	if note != "" {
		prompt += "\nAuthor focus (context only): " + note
	}
	if e = write(3, "turn/start", map[string]any{"threadId": tid, "input": []any{map[string]any{"type": "text", "text": prompt}}}); e != nil {
		out.Error = e.Error()
		return out
	}
	requested := false
	for {
		q, e := next()
		if e != nil {
			out.Error = e.Error()
			return out
		}
		if len(q.Error) > 0 && string(q.Error) != "null" && q.Method == "" {
			out.Error = "Codex 拒绝启动本次联调，请检查桌面会话策略。"
			return out
		}
		if q.Method != "" && len(q.ID) > 0 {
			if q.Method != "item/tool/call" {
				_ = other(q)
				continue
			}
			var req struct {
				ThreadID  string         `json:"threadId"`
				Tool      string         `json:"tool"`
				Arguments map[string]any `json:"arguments"`
			}
			parseErr := json.Unmarshal(q.Params, &req)
			ok := false
			result := "Not available: only one confirmed test of the current project is supported."
			if parseErr == nil && !requested && req.ThreadID == tid && req.Tool == "douyin_test_project" && req.Arguments != nil && len(req.Arguments) == 0 {
				requested = true
				if !approve(ctx) {
					result = "The user did not approve the local test. Stop; do not run an alternative tool."
					out.Error = "没有获得本次测试许可，未执行官方工具。"
				} else {
					c, cancel := context.WithTimeout(ctx, 145*time.Second)
					rep := localTest(c, p, "")
					cancel()
					out.Report = &rep
					result = reportEvidence(rep)
					ok = true
				}
			}
			_ = reply(q.ID, map[string]any{"success": ok, "contentItems": []any{map[string]string{"type": "inputText", "text": result}}})
			continue
		}
		var body struct {
			ThreadID string `json:"threadId"`
			Item     struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"item"`
			Turn struct {
				Status string `json:"status"`
			} `json:"turn"`
		}
		if json.Unmarshal(q.Params, &body) != nil || body.ThreadID != tid {
			continue
		}
		if q.Method == "item/completed" && body.Item.Type == "agentMessage" {
			out.Text = body.Item.Text
		}
		if q.Method == "turn/completed" {
			if out.Report == nil && out.Error == "" {
				out.Error = "Codex 本轮未运行测试，不能标记为已验证。"
			} else if body.Turn.Status != "completed" && out.Error == "" {
				out.Error = "测试回执已保留，但 Codex 会话未正常结束。"
			}
			return out
		}
	}
}
