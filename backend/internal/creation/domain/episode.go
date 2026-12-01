package domain

import "errors"

var (
	ErrWorkNotFound = errors.New("work or work version not found")
	ErrWorkConflict = errors.New("work version has changed")
	ErrWorkInput    = errors.New("invalid production input")
)

// Work binds one pilot episode to its IP and two independently versioned documents.
type Work struct {
	ID              string `json:"id" binding:"required"`
	IPID            string `json:"ipId" binding:"required"`
	EpisodeID       string `json:"episodeId" binding:"required"`
	Title           string `json:"title" binding:"required"`
	Brief           string `json:"brief"`
	CurrentScriptID string `json:"currentScriptId"`
	CurrentBoardID  string `json:"currentBoardId"`
}
type WorkSummary struct {
	Work
	PendingShots int    `json:"pendingShots" binding:"required"`
	RenderStatus string `json:"renderStatus" enums:"queued,running,failed,ready"`
}
type Scene struct {
	ID       string `json:"id" binding:"required"`
	Title    string `json:"title" binding:"required"`
	Action   string `json:"action"`
	Dialogue string `json:"dialogue"`
}
type ScriptVersion struct {
	ID     string  `json:"id" binding:"required"`
	Number int     `json:"number" binding:"required"`
	Scenes []Scene `json:"scenes" binding:"required"`
}

// ShotPlan describes inputs editable in the storyboard, excluding media selections.
type ShotPlan struct {
	ID             string `json:"id" binding:"required"`
	SceneID        string `json:"sceneId" binding:"required"`
	DurationMS     int    `json:"durationMs" binding:"required"`
	Picture        string `json:"picture" binding:"required"`
	Framing        string `json:"framing"`
	Characters     string `json:"characters"`
	Sound          string `json:"sound"`
	CanonID        string `json:"canonId"`
	CanonVersionID string `json:"canonVersionId"`
}
type Shot struct {
	ShotPlan
	Revision      int      `json:"revision" binding:"required"`
	VisualAssetID string   `json:"visualAssetId"`
	AudioAssetID  string   `json:"audioAssetId"`
	Subtitle      string   `json:"subtitle"`
	ReviewFields  []string `json:"reviewFields" binding:"required"`
}
type StoryboardVersion struct {
	ID              string `json:"id" binding:"required"`
	Number          int    `json:"number" binding:"required"`
	ScriptVersionID string `json:"scriptVersionId" binding:"required"`
	Shots           []Shot `json:"shots" binding:"required"`
}
type VersionRef struct {
	ID     string `json:"id" binding:"required"`
	Number int    `json:"number" binding:"required"`
}
type WorkDetail struct {
	Boards  []VersionRef       `json:"boards" binding:"required"`
	Work    Work               `json:"work" binding:"required"`
	Scripts []ScriptVersion    `json:"scripts" binding:"required"`
	Board   *StoryboardVersion `json:"board,omitempty"`
}
type ShotCandidate struct {
	ID             string `json:"id" binding:"required"`
	ShotID         string `json:"shotId" binding:"required"`
	Revision       int    `json:"revision" binding:"required"`
	Slot           string `json:"slot" binding:"required"`
	AssetVersionID string `json:"assetVersionId" binding:"required"`
	Title          string `json:"title" binding:"required"`
	Source         string `json:"source" binding:"required"`
}
