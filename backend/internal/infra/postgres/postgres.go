package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Open connects to the single initialized PostgreSQL database.
func Open(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	if dsn == "" {
		return nil, errors.New("DATABASE_URL is required")
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		// A parse error can contain credentials from the connection string.
		return nil, errors.New("invalid DATABASE_URL")
	}

	if _, err := pool.Exec(ctx, `SELECT
        'workspace_members'::regclass, (SELECT public_id FROM studio_ips LIMIT 0),
        (SELECT can_approve_canon FROM studio_ip_members LIMIT 0),
        'studio_canons'::regclass, 'studio_canon_versions'::regclass, 'studio_canon_approvals'::regclass,
        'studio_asset_versions'::regclass, 'studio_asset_uploads'::regclass, 'studio_asset_policies'::regclass,
        (SELECT withdrawal_cursor FROM studio_asset_policy_audit LIMIT 0),
        'studio_works'::regclass, 'studio_script_versions'::regclass, 'studio_storyboard_versions'::regclass,
        (SELECT notes FROM studio_renders LIMIT 0), (SELECT public_ip_name FROM studio_releases LIMIT 0),
        'studio_release_events'::regclass, 'studio_remix_submissions'::regclass,
        'production_evidence_indexes'::regclass, 'knowledge_question_runs'::regclass`); err != nil {
		pool.Close()
		return nil, fmt.Errorf("open initialized database (apply backend/schema.sql to an empty database): %w", err)
	}
	return pool, nil
}
