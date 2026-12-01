package domain

import (
	"errors"
	"time"
)

var (
	// ErrCanonNotFound means the requested setting or usable version is absent from this IP.
	ErrCanonNotFound = errors.New("canon or version not found")
	// ErrCanonConflict means that approval used an outdated pointer or an already approved version.
	ErrCanonConflict = errors.New("canon version conflict")
)

// Canon is a stable setting with an optional current approved version.
type Canon struct {
	ID               string         `json:"id" binding:"required"`
	Kind             string         `json:"kind" binding:"required" enums:"character,world,timeline"`
	Title            string         `json:"title" binding:"required"`
	CurrentVersionID string         `json:"currentVersionId,omitempty"`
	Versions         []CanonVersion `json:"versions" binding:"required"`
}

// CanonVersion is an immutable submission with its approval record when confirmed.
type CanonVersion struct {
	ID         string     `json:"id" binding:"required"`
	Number     int        `json:"number" binding:"required"`
	Content    string     `json:"content" binding:"required"`
	CreatedBy  string     `json:"createdBy" binding:"required"`
	CreatedAt  time.Time  `json:"createdAt" binding:"required"`
	ApprovedBy string     `json:"approvedBy,omitempty"`
	ApprovedAt *time.Time `json:"approvedAt,omitempty"`
}

// CanonReference identifies an approved version available to production.
type CanonReference struct {
	CanonID string       `json:"canonId" binding:"required"`
	Kind    string       `json:"kind" binding:"required" enums:"character,world,timeline"`
	Title   string       `json:"title" binding:"required"`
	Version CanonVersion `json:"version" binding:"required"`
}
