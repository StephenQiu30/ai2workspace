// Package memory defines domain models for scoped short-term and long-term Agent memory.
package memory

import (
	"errors"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	ScopeUser      = "user"
	ScopeWorkspace = "workspace"

	KindPreference = "preference"
	KindFact       = "fact"
	KindDecision   = "decision"
	KindConstraint = "constraint"

	StatusActive     = "active"
	StatusSuperseded = "superseded"
	StatusRevoked    = "revoked"
	StatusDeleted    = "deleted"
)

var (
	ErrInvalidMemory  = errors.New("invalid memory input")
	ErrMemoryNotFound = errors.New("memory not found")
)

// SourceRef binds a memory or checkpoint to an authoritative knowledge source version.
type SourceRef struct {
	SourceID  string `json:"sourceId"`
	VersionID string `json:"versionId"`
}

// Record represents a durable long-term semantic memory scoped to a workspace and user.
type Record struct {
	ID             string      `json:"id"`
	WorkspaceID    string      `json:"workspaceId"`
	UserID         string      `json:"userId"`
	Scope          string      `json:"scope"`
	Kind           string      `json:"kind"`
	Summary        string      `json:"summary"`
	Tags           []string    `json:"tags"`
	SourceRunID    string      `json:"sourceRunId,omitempty"`
	SourceRefs     []SourceRef `json:"sourceRefs"`
	Importance     int         `json:"importance"`
	Status         string      `json:"status"`
	ExpiresAt      *time.Time  `json:"expiresAt,omitempty"`
	LastRecalledAt *time.Time  `json:"lastRecalledAt,omitempty"`
	CreatedAt      time.Time   `json:"createdAt"`
	UpdatedAt      time.Time   `json:"updatedAt"`
}

// SaveInput carries validated parameters for creating a long-term memory record.
type SaveInput struct {
	WorkspaceID string      `json:"workspaceId"`
	UserID      string      `json:"userId"`
	Scope       string      `json:"scope"`
	Kind        string      `json:"kind"`
	Summary     string      `json:"summary"`
	Tags        []string    `json:"tags,omitempty"`
	SourceRunID string      `json:"sourceRunId,omitempty"`
	SourceRefs  []SourceRef `json:"sourceRefs,omitempty"`
	Importance  int         `json:"importance,omitempty"`
	ExpiresAt   *time.Time  `json:"expiresAt,omitempty"`
}

// RecallInput specifies scoped long-term memory retrieval criteria.
type RecallInput struct {
	WorkspaceID       string      `json:"workspaceId"`
	UserID            string      `json:"userId"`
	Query             string      `json:"query,omitempty"`
	Kind              string      `json:"kind,omitempty"`
	Tags              []string    `json:"tags,omitempty"`
	RevokedSourceRefs []SourceRef `json:"revokedSourceRefs,omitempty"`
	Limit             int         `json:"limit,omitempty"`
	IncludeWorkspace  bool        `json:"includeWorkspace"`
}

// ShortTermTurn represents a single persisted conversational turn in episodic memory.
type ShortTermTurn struct {
	ID          string      `json:"id,omitempty"`
	SessionID   string      `json:"sessionId"`
	WorkspaceID string      `json:"workspaceId"`
	UserID      string      `json:"userId"`
	TurnIndex   int         `json:"turnIndex"`
	Role        string      `json:"role"`
	Content     string      `json:"content"`
	SourceRefs  []SourceRef `json:"sourceRefs"`
	CreatedAt   time.Time   `json:"createdAt"`
}

// SessionCheckpoint stores a compacted rolling summary for a session.
type SessionCheckpoint struct {
	ID              string      `json:"id,omitempty"`
	SessionID       string      `json:"sessionId"`
	WorkspaceID     string      `json:"workspaceId"`
	UserID          string      `json:"userId"`
	Sequence        int         `json:"sequence"`
	Summary         string      `json:"summary"`
	ActiveSkills    []string    `json:"activeSkills"`
	EvidenceRefs    []SourceRef `json:"evidenceRefs"`
	CoveredMessages int         `json:"coveredMessages"`
	TokenEstimate   int         `json:"tokenEstimate"`
	CreatedAt       time.Time   `json:"createdAt"`
}

// ShortTermContext bundles the latest valid checkpoint and recent turns for a session.
type ShortTermContext struct {
	SessionID  string             `json:"sessionId"`
	Checkpoint *SessionCheckpoint `json:"checkpoint,omitempty"`
	Turns      []ShortTermTurn    `json:"turns"`
}

// Validate normalizes and verifies SaveInput.
func (in *SaveInput) Validate() error {
	in.WorkspaceID = strings.TrimSpace(in.WorkspaceID)
	in.UserID = strings.TrimSpace(in.UserID)
	in.Summary = strings.TrimSpace(in.Summary)
	in.SourceRunID = strings.TrimSpace(in.SourceRunID)
	if in.Scope == "" {
		in.Scope = ScopeUser
	}
	if in.Importance == 0 {
		in.Importance = 3
	}
	if in.WorkspaceID == "" || len(in.WorkspaceID) > 128 || in.UserID == "" || len(in.UserID) > 64 {
		return ErrInvalidMemory
	}
	if in.Scope != ScopeUser && in.Scope != ScopeWorkspace {
		return ErrInvalidMemory
	}
	switch in.Kind {
	case KindPreference, KindFact, KindDecision, KindConstraint:
	default:
		return ErrInvalidMemory
	}
	if in.Summary == "" || utf8.RuneCountInString(in.Summary) > 2000 {
		return ErrInvalidMemory
	}
	if in.Importance < 1 || in.Importance > 5 {
		return ErrInvalidMemory
	}
	cleanTags := make([]string, 0, len(in.Tags))
	for _, tag := range in.Tags {
		if t := strings.TrimSpace(tag); t != "" && len(cleanTags) < 16 {
			cleanTags = append(cleanTags, t)
		}
	}
	in.Tags = cleanTags
	if in.SourceRefs == nil {
		in.SourceRefs = []SourceRef{}
	}
	return nil
}

// ReferencesRevoked reports whether any ref in refs matches a revoked source/version.
func ReferencesRevoked(refs, revoked []SourceRef) bool {
	if len(refs) == 0 || len(revoked) == 0 {
		return false
	}
	for _, ref := range refs {
		for _, rev := range revoked {
			if ref.SourceID != rev.SourceID {
				continue
			}
			if rev.VersionID == "" || ref.VersionID == rev.VersionID {
				return true
			}
		}
	}
	return false
}
