//go:build !windows

package main

import (
	"context"
	"fmt"
	"os/exec"
)

func quietCommand(*exec.Cmd)          {}
func codexCLI() string                { return "" }
func douyinTools() (string, string)   { return "", "" }
func showWindow(string, string) error { return fmt.Errorf("请在 Windows 运行工作台") }
func openFolder(string) error         { return fmt.Errorf("请在 Windows 运行工作台") }
func notifyError(s string)            { fmt.Println(s) }
func showImportReceipt(r openReceipt) { fmt.Println(r.Detail, r.Target) }
func ideShim() string                 { return "" }
func officialOutput(context.Context, string, ...string) (string, error) {
	return "", fmt.Errorf("抖音开发者工具需要 Windows")
}

func openCodexDraft(string) error { return fmt.Errorf("请在 Windows 运行工作台") }
