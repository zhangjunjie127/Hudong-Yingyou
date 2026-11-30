//go:build !windows

package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"syscall"
)

func tryLockFile(path string) (io.Closer, error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}

func quietCommand(*exec.Cmd)        {}
func codexCLI() string              { return "" }
func douyinTools() (string, string) { return "", "" }
func showWindow(string, string, bool, func(func())) error {
	return fmt.Errorf("请在 Windows 运行工作台")
}
func openFolder(string) error         { return fmt.Errorf("请在 Windows 运行工作台") }
func notifyError(s string)            { fmt.Println(s) }
func showImportReceipt(r openReceipt) { fmt.Println(r.Detail, r.Target) }
func ideShim() string                 { return "" }
func registerIDEShim(context.Context) string {
	return ""
}
func officialOutput(context.Context, string, ...string) (officialCmdOutput, error) {
	return officialCmdOutput{}, fmt.Errorf("抖音开发者工具需要 Windows")
}
func douyinIDEClientPendingAuth(string) bool { return false }
func focusDouyinIDEWindow()                  {}

func openCodexDraft(string) error { return fmt.Errorf("请在 Windows 运行工作台") }
