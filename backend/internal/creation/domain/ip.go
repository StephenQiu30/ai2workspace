package domain

// WorkspaceActor is a session holder with active workspace membership.
type WorkspaceActor struct {
	WorkspaceID, UserID string
	Role                Role
}

// IP identifies a production project and the caller's role in it.
type IP struct {
	ID              string `json:"id" binding:"required"`
	Title           string `json:"title" binding:"required"`
	Role            Role   `json:"role" binding:"required" enums:"owner,member"`
	CanApproveCanon bool   `json:"canApproveCanon" binding:"required"`
}

// Candidate is an active workspace member whom the IP owner can assign or remove.
type Candidate struct {
	UserID          string `json:"userId" binding:"required"`
	Name            string `json:"name" binding:"required"`
	Assigned        bool   `json:"assigned" binding:"required"`
	CanApproveCanon bool   `json:"canApproveCanon" binding:"required"`
}
