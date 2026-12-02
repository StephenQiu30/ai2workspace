// Package kafka publishes persisted Agent step dispatches.
package kafka

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/StephenQiu30/ai2workspace/backend/internal/agent/application/tasks"
	"github.com/twmb/franz-go/pkg/kgo"
)

type Outbox interface {
	Pending(context.Context) ([]tasks.Dispatch, error)
	MarkPublished(context.Context, string) error
}

func Publish(ctx context.Context, client *kgo.Client, topic string, outbox Outbox) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		if err := publishBatch(ctx, client, topic, outbox); err != nil && ctx.Err() == nil {
			slog.Warn("Agent outbox publish failed", "error", err)
		}
		select {
		case <-ctx.Done():
		case <-ticker.C:
		}
	}
}

func publishBatch(ctx context.Context, client *kgo.Client, topic string, outbox Outbox) error {
	events, err := outbox.Pending(ctx)
	if err != nil {
		return err
	}
	for _, event := range events {
		value, err := json.Marshal(event)
		if err != nil {
			return err
		}
		record := &kgo.Record{Topic: topic, Key: []byte(event.RunID), Value: value}
		if err = client.ProduceSync(ctx, record).FirstErr(); err != nil {
			return err
		}
		if err = outbox.MarkPublished(ctx, event.EventID); err != nil {
			return err
		}
	}
	return nil
}
