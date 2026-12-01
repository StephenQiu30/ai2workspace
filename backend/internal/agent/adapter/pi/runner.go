// Package pi runs a private, bounded Pi Agent Core process for a single question.
package pi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

const limit = 256 << 10

type Runner struct{ entry string }

func NewRunner(entry string) *Runner {
	if entry == "" {
		entry = os.Getenv("AI_PI_ENTRY")
	}
	if entry == "" {
		_, source, _, _ := runtime.Caller(0)
		entry = filepath.Join(filepath.Dir(source), "runtime", "runner.ts")
	}
	return &Runner{entry}
}

type packet struct {
	Version int             `json:"version"`
	RunID   string          `json:"runId"`
	ID      int             `json:"id"`
	Kind    string          `json:"kind"`
	Payload json.RawMessage `json:"payload"`
}
type Bridge = func(context.Context, string, json.RawMessage) (any, error)

func (r *Runner) Execute(ctx context.Context, id, prompt string, bridge Bridge) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "--disable-warning=ExperimentalWarning", r.entry)
	// Node receives no provider, storage or database credentials.
	cmd.Env = []string{"LANG=C.UTF-8"}
	input, err := cmd.StdinPipe()
	if err != nil {
		return "", err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return "", err
	}
	if err := cmd.Start(); err != nil {
		return "", err
	}
	defer func() { cancel(); input.Close(); cmd.Wait() }()
	send := func(index int, kind string, data any) error {
		raw, err := json.Marshal(data)
		if err != nil {
			return err
		}
		line, err := json.Marshal(packet{1, id, index, kind, raw})
		if err != nil {
			return err
		}
		if len(line) > limit {
			return errors.New("Pi message too large")
		}
		_, err = input.Write(append(line, '\n'))
		return err
	}
	if err := send(0, "start", prompt); err != nil {
		return "", err
	}
	scanner := bufio.NewScanner(output)
	scanner.Buffer(make([]byte, 4096), limit+1)
	for seq := 1; seq <= 40 && scanner.Scan(); seq++ {
		var msg packet
		if json.Unmarshal(scanner.Bytes(), &msg) != nil || msg.Version != 1 || msg.RunID != id || msg.ID != seq {
			return "", errors.New("invalid Pi message")
		}
		switch msg.Kind {
		case "answer":
			var result string
			if err := json.Unmarshal(msg.Payload, &result); err != nil {
				return "", err
			}
			return result, nil
		case "model", "search", "read":
			data, err := bridge(ctx, msg.Kind, msg.Payload)
			if err != nil {
				return "", err
			}
			if err := send(seq, "result", data); err != nil {
				return "", err
			}
		default:
			return "", errors.New("invalid Pi operation")
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err := scanner.Err(); err != nil {
		return "", err
	}
	return "", errors.New("Pi exited before completing run")
}
