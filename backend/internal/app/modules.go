package app

import (
	"context"
	"sync"

	"github.com/StephenQiu30/ai2workspace/backend/internal/agent"
	"github.com/StephenQiu30/ai2workspace/backend/internal/commerce"
	"github.com/StephenQiu30/ai2workspace/backend/internal/community"
	"github.com/StephenQiu30/ai2workspace/backend/internal/creation"
	"github.com/StephenQiu30/ai2workspace/backend/internal/identity"
	"github.com/StephenQiu30/ai2workspace/backend/internal/learning"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Options configures the HTTP server and its modules.
type Options struct {
	Lifecycle             context.Context
	Background            *sync.WaitGroup
	AssetStorage          creation.AssetStorage
	Agent                 agent.Config
	AgentTasks            *agent.TaskModule
	PlaybackSigningSecret string
	PaymentWebhookSecret  string
	SwaggerEnabled        bool
}

// New wires all modules to the same router and database. The caller owns pool
// and registers the generated Swagger document when enabling Swagger.
func New(pool *pgxpool.Pool, accounts *identity.Module, opts Options) *gin.Engine {
	grants := commerce.NewGrants(pool)
	courses := learning.New(pool, accounts.ResolveSession, grants, opts.PlaybackSigningSecret)
	production := creation.New(pool, accounts, opts.AssetStorage)
	discussions := community.New(pool, accounts.ResolveSession, courses.DiscussionAccess, production.WorkPublished)
	billing := commerce.New(pool, grants, accounts.ResolveSession, courses, discussions.Notify, opts.PaymentWebhookSecret)
	rag := agent.NewProductionRAG(pool, production, opts.Agent)
	agents := agent.New(pool, opts.Agent, accounts.ResolveSession, courses.KnowledgeAccess)

	router := newRouter(pool, opts.SwaggerEnabled)
	accounts.RegisterRoutes(router)
	production.RegisterRoutes(router)
	billing.RegisterRoutes(router)
	courses.RegisterRoutes(router)
	discussions.RegisterRoutes(router)
	agents.RegisterRoutes(router)
	agent.RegisterKnowledgeRoutes(router, rag, accounts.ResolveSession)
	background := opts.Background
	if background == nil {
		background = new(sync.WaitGroup)
	}
	questions := agent.NewKnowledgeQuestions(pool, agents, rag, accounts.ResolveSession, opts.Lifecycle, background)
	questions.RegisterRoutes(router)
	if opts.AgentTasks != nil {
		opts.AgentTasks.RegisterRoutes(router)
		if opts.Lifecycle != nil {
			background.Go(func() { opts.AgentTasks.Run(opts.Lifecycle) })
		}
	}
	if opts.Lifecycle != nil && pool != nil {
		background.Go(func() { production.RunRenders(opts.Lifecycle) })
		background.Go(func() { rag.Run(opts.Lifecycle) })
	}
	return router
}
