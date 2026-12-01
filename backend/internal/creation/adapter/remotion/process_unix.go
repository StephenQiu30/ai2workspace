//go:build unix

package remotion

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Chromium starts its own session on Unix. Capture detached groups while their
// parent relationship is still available, before signalling the CLI.
func renderGroups(root int) []int {
	groups := []int{root}
	seen := map[int]bool{root: true}
	queue := []int{root}
	for len(queue) > 0 {
		pid := queue[0]
		queue = queue[1:]
		for _, child := range renderChildren(pid) {
			if child <= 1 || seen[child] {
				continue
			}
			seen[child] = true
			queue = append(queue, child)
			if pgid, err := syscall.Getpgid(child); err == nil && pgid == child {
				groups = append(groups, pgid)
			}
		}
	}
	return groups
}
func renderChildren(pid int) []int {
	var fields []string
	if runtime.GOOS == "linux" {
		// Children can belong to any thread that called clone(), not just the leader.
		paths, _ := filepath.Glob(filepath.Join("/proc", strconv.Itoa(pid), "task", "*", "children"))
		for _, p := range paths {
			b, _ := os.ReadFile(p)
			fields = append(fields, strings.Fields(string(b))...)
		}
	} else {
		b, _ := exec.Command("pgrep", "-P", strconv.Itoa(pid)).Output()
		fields = strings.Fields(string(b))
	}
	ids := make([]int, 0, len(fields))
	for _, f := range fields {
		if id, err := strconv.Atoi(f); err == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

func runRenderer(ctx context.Context, cmd *exec.Cmd) error {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	var groups []int
	cmd.Cancel = func() error {
		// Pause the CLI before it can launch another detached browser.
		pid := cmd.Process.Pid
		if err := syscall.Kill(pid, syscall.SIGSTOP); err != nil {
			if errors.Is(err, syscall.ESRCH) {
				return os.ErrProcessDone
			}
			return err
		}
		groups = renderGroups(pid)
		for _, pgid := range groups {
			_ = syscall.Kill(-pgid, syscall.SIGTERM)
		}
		_ = syscall.Kill(pid, syscall.SIGCONT)
		return nil
	}
	cmd.WaitDelay = 3 * time.Second
	if err := cmd.Start(); err != nil {
		return err
	}
	err := cmd.Wait()
	// Wait synchronizes with Cancel and bounds the leader's graceful exit. An
	// encoder or browser helper can ignore TERM even after its parent has exited.
	for _, pgid := range groups {
		_ = syscall.Kill(-pgid, syscall.SIGKILL)
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}
