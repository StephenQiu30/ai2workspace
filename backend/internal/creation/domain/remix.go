package domain

// RemixDraft belongs to one author until a specific revision is submitted.
type RemixDraft struct {
	Revision  int    `json:"revision" binding:"required"`
	ReleaseID string `json:"releaseId" binding:"required"`
	AssetID   string `json:"assetId" binding:"required"`
	Title     string `json:"title" binding:"required"`
	Body      string `json:"body" binding:"required"`
	Credit    string `json:"credit" binding:"required"`
}
type RemixSubmission struct {
	ID string `json:"id" binding:"required"`
	RemixDraft
	Status      string `json:"status" binding:"required"`
	Feedback    string `json:"feedback,omitempty"`
	NeedsReview bool   `json:"needsReview" binding:"required"`
}
type RemixAsset struct {
	ContentURL string `json:"contentUrl" binding:"required"`
	ID         string `json:"id" binding:"required"`
	AssetAttribution
}
type RemixBrief struct {
	Rules   string       `json:"rules" binding:"required"`
	Version string       `json:"version" binding:"required"`
	Assets  []RemixAsset `json:"assets" binding:"required"`
}
type RemixDesk struct {
	Draft       *RemixDraft       `json:"draft,omitempty"`
	Submissions []RemixSubmission `json:"submissions" binding:"required"`
}
type PublicRemix struct {
	AuthorName      string `json:"authorName" binding:"required"`
	SourceAssetID   string `json:"sourceAssetId" binding:"required"`
	ID              string `json:"id" binding:"required"`
	Title           string `json:"title" binding:"required"`
	Body            string `json:"body" binding:"required"`
	Credit          string `json:"credit" binding:"required"`
	SourceCredit    string `json:"sourceCredit" binding:"required"`
	SourceReleaseID string `json:"sourceReleaseId" binding:"required"`
}
