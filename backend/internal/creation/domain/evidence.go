package domain

// EvidenceScope is built by the calling business route from its session and project.
// Production is the default. Other consumers must first authorize their own project.
type EvidenceScope struct{ WorkspaceID, IPID, UserID, WorkID, Purpose string }

type SourceVersion struct {
	SourceID        string   `json:"sourceId" binding:"required"`
	SourceVersionID string   `json:"sourceVersionId" binding:"required"`
	Title           string   `json:"title" binding:"required"`
	Kind            string   `json:"kind" binding:"required"`
	Current         bool     `json:"current" binding:"required"`
	Purposes        []string `json:"purposes" binding:"required"`
}

type EvidenceSource struct {
	SourceVersion
	Content string
}

type IndexVersion struct{ WorkspaceID, IPID, SourceID, SourceVersionID string }
