package domain

import "time"

// AssetPolicy is the IP owner's current set of permitted uses for one version.
type AssetPolicy struct {
	AssetVersionID  string   `json:"assetVersionId" binding:"required"`
	Revision        int64    `json:"revision" binding:"required"`
	AllowedPurposes []string `json:"allowedPurposes" binding:"required"`
}

// AssetAuthorization identifies the exact version and permission checked at read time.
type AssetAuthorization struct {
	Title          string `json:"title" binding:"required"`
	AssetVersionID string `json:"assetVersionId" binding:"required"`
	Purpose        string `json:"purpose" binding:"required"`
	Revision       int64  `json:"revision" binding:"required"`
}

// PolicyEvent identifies one committed change to the asset version's license.
type PolicyEvent struct {
	AssetVersionID string    `json:"assetVersionId" binding:"required"`
	Revision       int64     `json:"revision" binding:"required"`
	Purpose        string    `json:"purpose" binding:"required"`
	Decision       string    `json:"decision" binding:"required"`
	ActorID        string    `json:"actorId" binding:"required"`
	CreatedAt      time.Time `json:"createdAt" binding:"required"`
}

// AssetAttribution contains the fields an IP owner can explicitly open for public display.
type AssetAttribution struct {
	Credit string `json:"credit" binding:"required"`
	Scope  string `json:"scope" binding:"required"`
}

// AssetWithdrawal identifies the exact version and use a consumer must recheck.
// Cursor is monotonically increasing within WorkspaceID.
type AssetWithdrawal struct {
	Cursor                            int64
	WorkspaceID, IPID, AssetVersionID string
	Revision                          int64
	Purpose                           string
}
