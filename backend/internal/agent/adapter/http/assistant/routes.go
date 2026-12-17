package assistant

import (
	"github.com/gin-gonic/gin"
)

// RegisterRoutes adds AI governance and model catalog endpoints to the application router.
func (m *Handler) RegisterRoutes(router gin.IRouter) {
	api := router.Group("/api/assistant")
	api.GET("/governance/knowledge-runs", m.questionAudit)
	api.GET("/governance/summary", m.handleGetGovernanceSummary)
	api.PATCH("/governance/budget", m.handleUpdateBudgetConfig)
	api.POST("/governance/pause", m.handlePauseAI)
	api.GET("/governance/reconciliations", m.handleListReconciliations)
	api.POST("/governance/reconciliations/:id/resolve", m.handleResolveReconciliation)

	api.GET("/models", m.handleListModels)
	api.PATCH("/models/:providerId/*modelId", m.handleUpdateModel)
}
