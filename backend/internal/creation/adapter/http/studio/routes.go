package studio

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
)

// RegisterRoutes adds studio endpoints to the application router.
func (h *Handler) RegisterRoutes(router gin.IRouter) {
	root := router.Group("/api/studio/workspaces/:workspaceId", h.authorize)
	h.registerAssetRoutes(root.Group("", requestTimeout(time.Minute)))
	workspace := root.Group("", requestTimeout(2*time.Second))
	h.registerEpisodeRoutes(workspace)
	h.registerCanonRoutes(workspace)
	h.registerPolicyRoutes(workspace)
	workspace.GET("/access", h.access)
	workspace.GET("/ips", h.listIPs)
	workspace.POST("/ips", h.createIP)
	workspace.GET("/ips/:ipId", h.getIP)
	workspace.PUT("/ips/:ipId/members/:userId", h.assignMember)
	workspace.DELETE("/ips/:ipId/members/:userId", h.revokeMember)
}

// requestTimeout bounds database operations while allowing COS transfers their own deadline.
func requestTimeout(timeout time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), timeout)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}
