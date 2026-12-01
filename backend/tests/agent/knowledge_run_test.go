package agent_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/StephenQiu30/ai2workspace/backend/internal/agent/adapter/pi"
	provider "github.com/StephenQiu30/ai2workspace/backend/internal/agent/domain/provider"
)

func TestKnowledgeRunProcessInterruption(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	runner := pi.NewRunner("")
	_, err := runner.Execute(ctx, "test-run", "test", func(ctx context.Context, kind string, payload json.RawMessage) (any, error) {
		if kind != "model" {
			t.Fatal(kind)
		}
		cancel()
		return nil, ctx.Err()
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected cancellation, got %v", err)
	}
}

func TestKnowledgeRunPiProtocol(t *testing.T) {
	runner := pi.NewRunner("")
	calls := 0
	output, err := runner.Execute(t.Context(), "test-loop", "资料", func(ctx context.Context, kind string, payload json.RawMessage) (any, error) {
		calls++
		switch kind {
		case "model":
			var request provider.GenerateRequest
			if err := json.Unmarshal(payload, &request); err != nil {
				t.Fatal(err)
			}
			if len(request.Tools) != 2 {
				t.Fatalf("missing tools: %s", payload)
			}
			if calls == 1 {
				return provider.GenerateResponse{ToolCalls: []provider.ToolCall{{ID: "call-1", Type: "function", Function: provider.CalledFunction{Name: "search", Arguments: `{"query":"资料"}`}}}, FinishReason: "tool_calls"}, nil
			}
			last := request.Messages[len(request.Messages)-1]
			if last.ToolCallID != "call-1" || last.Role != "tool" || last.Content != `{"state":"no_match"}` {
				t.Fatalf("bad result %v", last)
			}
			return provider.GenerateResponse{Content: "done", FinishReason: "stop"}, nil
		case "search":
			return map[string]string{"state": "no_match"}, nil
		default:
			t.Fatalf("unexpected %s", kind)
		}
		return nil, nil
	})
	if err != nil || calls != 3 || output != "done" {
		t.Fatalf("%q calls=%d err=%v", output, calls, err)
	}
}
