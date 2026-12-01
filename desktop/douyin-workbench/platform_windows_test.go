//go:build windows

package main

import (
	"runtime"
	"syscall"
	"testing"
	"unsafe"
)

func TestRestoreOffscreenIDEAuthDialog(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	user32 := syscall.NewLazyDLL("user32.dll")
	class, err := syscall.UTF16PtrFromString("STATIC")
	if err != nil {
		t.Fatal(err)
	}
	createWindow := func(x, y int32, owner uintptr) uintptr {
		t.Helper()
		// Hidden WS_POPUP windows exercise real Windows monitor geometry.
		h, _, err := user32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(class)), 0, 0x80000000,
			uintptr(x), uintptr(y), 360, 150, owner, 0, 0, 0)
		if h == 0 {
			t.Fatal(err)
		}
		t.Cleanup(func() { user32.NewProc("DestroyWindow").Call(h) })
		return h
	}
	owner := createWindow(100, 100, 0)
	dialog := createWindow(-32000, -32000, owner)
	rect := func(h uintptr) [4]int32 {
		t.Helper()
		var bounds [4]int32
		if ok, _, err := user32.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&bounds))); ok == 0 {
			t.Fatal(err)
		}
		return bounds
	}
	before := rect(dialog)
	restoreIDEAuthDialog(user32, dialog, owner)
	after := rect(dialog)
	monitor := user32.NewProc("MonitorFromWindow")
	want, _, _ := monitor.Call(owner, 2)
	got, _, _ := monitor.Call(dialog, 0)
	if got == 0 || got != want || before == after || before[2]-before[0] != after[2]-after[0] || before[3]-before[1] != after[3]-after[1] {
		t.Fatalf("dialog did not move intact to the owner's monitor: %v -> %v", before, after)
	}
	restoreIDEAuthDialog(user32, dialog, owner)
	if bounds := rect(dialog); bounds != after {
		t.Fatalf("dialog already on screen moved: %v -> %v", after, bounds)
	}
}
