package domain

import "time"

// AssetFile describes the file chosen by the uploader.
type AssetFile struct {
	Title       string `json:"title" binding:"required"`
	ContentType string `json:"contentType" binding:"required" enums:"image/png,image/jpeg,image/webp,audio/wav,audio/mpeg"`
	Size        int64  `json:"size" binding:"required"`
	SHA256      string `json:"sha256" binding:"required"`
}

// AssetRights records the rights evidence for this file version.
type AssetRights struct {
	Source string `json:"source" binding:"required"`
	Credit string `json:"credit" binding:"required"`
	Scope  string `json:"scope" binding:"required"`
}

// AssetVersion is the immutable metadata exposed to production members.
type AssetVersion struct {
	ID          string    `json:"id" binding:"required"`
	Title       string    `json:"title" binding:"required"`
	ContentType string    `json:"contentType" binding:"required"`
	Size        int64     `json:"size" binding:"required"`
	CreatedAt   time.Time `json:"createdAt" binding:"required"`
	AssetRights
}

// AssetUpload binds a short-lived object key to its original uploader.
type AssetUpload struct {
	ID        string
	ObjectKey string
	ExpiresAt time.Time
	AssetFile
}

// AssetObject identifies a specific object store version.
type AssetObject struct {
	Key, Version, ContentType, Title string
	Size                             int64
}
