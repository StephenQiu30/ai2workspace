package domain

import (
	"errors"
	"time"
)

var ErrPublicationRender = errors.New("reviewed render does not match the current storyboard")
var ErrPublicationRights = errors.New("publication rights are unavailable")
var ErrDeliveryNotReady = errors.New("review inputs incomplete or permission withdrawn")
var ErrReleaseNotFound = errors.New("released work unavailable")

// RenderJob identifies the single durable export of a frozen storyboard version.
type RenderJob struct {
	Notes      map[string]string `json:"notes,omitempty"`
	EventsURL  string            `json:"eventsUrl,omitempty"`
	MediaURL   string            `json:"mediaUrl,omitempty"`
	ID         string            `json:"id" binding:"required"`
	BoardID    string            `json:"boardId" binding:"required"`
	Status     string            `json:"status" binding:"required" enums:"queued,running,failed,ready"`
	QueuedAt   time.Time         `json:"queuedAt" binding:"required"`
	StartedAt  *time.Time        `json:"startedAt,omitempty"`
	FinishedAt *time.Time        `json:"finishedAt,omitempty"`
}
type RenderInput struct {
	Image, Audio AssetObject
	DurationMS   int
	Subtitle     string
}
type RenderAttempt struct {
	JobID, WorkID, WorkspaceID, IPID, ReviewerID, BoardID, Token string
}

// Release holds only fields approved for anonymous viewing.
type Release struct {
	PublicIPCopy
	PublicIPID string             `json:"publicIpId" binding:"required"`
	MediaURL   string             `json:"mediaUrl" binding:"required"`
	WorkID     string             `json:"workId" binding:"required"`
	Version    string             `json:"version" binding:"required"`
	Title      string             `json:"title" binding:"required"`
	Intro      string             `json:"intro" binding:"required"`
	Breakdown  string             `json:"breakdown" binding:"required"`
	Transcript []string           `json:"transcript" binding:"required"`
	Credits    []AssetAttribution `json:"credits" binding:"required"`
}

// PublicIPCopy contains only the publisher's explicitly approved text.
type PublicIPCopy struct {
	IPName     string `json:"ipName,omitempty" binding:"max=120"`
	Characters string `json:"characters,omitempty" binding:"max=2000"`
	World      string `json:"world,omitempty" binding:"max=2000"`
}
type PublicIPWork struct {
	PublicIPCopy
	WorkID string `json:"workId" binding:"required"`
	Title  string `json:"title" binding:"required"`
	Intro  string `json:"intro" binding:"required"`
}
type PublicIP struct {
	Name  string         `json:"name,omitempty"`
	Works []PublicIPWork `json:"works" binding:"required"`
}
type ReleaseCopy struct {
	PublicIPCopy
	RemixRules string `json:"remixRules,omitempty" binding:"max=2000"`
	Intro      string `json:"intro" binding:"required,max=2000"`
	Breakdown  string `json:"breakdown" binding:"required,max=8000"`
}

// ReleaseEvent records the actor and exact publication transition, including a take-down reason.
type ReleaseEvent struct {
	ID         string    `json:"id" binding:"required"`
	PreviousID string    `json:"previousId"`
	ReleaseID  string    `json:"releaseId" binding:"required"`
	Action     string    `json:"action" binding:"required" enums:"publish,update,withdraw"`
	Reason     string    `json:"reason"`
	ActorID    string    `json:"actorId" binding:"required"`
	CreatedAt  time.Time `json:"createdAt" binding:"required"`
}
type PublicationState struct {
	HeadID    string         `json:"headId"`
	ReleaseID string         `json:"releaseId"`
	RenderID  string         `json:"renderId"`
	Status    string         `json:"status" binding:"required" enums:"unpublished,published,withdrawn,blocked"`
	Copy      ReleaseCopy    `json:"copy" binding:"required"`
	History   []ReleaseEvent `json:"history" binding:"required"`
}
