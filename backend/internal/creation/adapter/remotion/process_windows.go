package remotion

import (
	"context"
	"os/exec"
	"strconv"
	"time"
)

func runRenderer(ctx context.Context, cmd *exec.Cmd) error {
	cmd.Cancel = func() error {
		return exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid)).Run()
	}
	cmd.WaitDelay = 3 * time.Second
	err := cmd.Run()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}
