import type {AgentTool} from '@earendil-works/pi-agent-core';
import {z} from 'zod';
import type {MemoryScopeContext, MemoryStorePort} from '../memory/types.ts';

const recallArgsSchema = z.object({
  query: z.string().trim().max(512).optional(),
  kind: z.enum(['preference', 'fact', 'decision', 'constraint']).optional(),
  limit: z.number().int().min(1).max(16).optional(),
});

const saveArgsSchema = z.object({
  kind: z.enum(['preference', 'fact', 'decision', 'constraint']),
  summary: z.string().trim().min(1).max(2000),
  scope: z.enum(['user', 'workspace']).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  importance: z.number().int().min(1).max(5).optional(),
});

const forgetArgsSchema = z.object({
  memoryId: z.string().trim().min(1).max(128),
});

/**
 * Creates workspace- and user-scoped long-term memory tools for Pi AgentLoop.
 * The model can never override workspaceId or userId from tool arguments.
 */
export function createMemoryTools(
  store: MemoryStorePort,
  scope: MemoryScopeContext,
  runId?: string,
): AgentTool[] {
  const recallTool: AgentTool = {
    name: 'recall_memory',
    label: 'Recall Memory',
    description:
      '按关键词或分类检索当前用户与工作空间的长期记忆（偏好、已确认事实、决策与约束）。',
    parameters: {
      type: 'object',
      properties: {
        query: {type: 'string', description: '检索关键词或主题'},
        kind: {
          type: 'string',
          enum: ['preference', 'fact', 'decision', 'constraint'],
          description: '可选记忆类型过滤',
        },
        limit: {type: 'integer', minimum: 1, maximum: 16},
      },
    },
    execute: async (_callId, rawArgs, signal) => {
      const args = recallArgsSchema.parse(rawArgs);
      const memories = await store.recallMemories(
        {
          workspaceId: scope.workspaceId,
          userId: scope.userId,
          ...(args.query ? {query: args.query} : {}),
          ...(args.kind ? {kind: args.kind} : {}),
          ...(args.limit ? {limit: args.limit} : {}),
          ...(scope.revokedSourceRefs
            ? {revokedSourceRefs: scope.revokedSourceRefs}
            : {}),
          includeWorkspace: true,
        },
        signal,
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              count: memories.length,
              memories: memories.map((m) => ({
                id: m.id,
                scope: m.scope,
                kind: m.kind,
                summary: m.summary,
                tags: m.tags,
                importance: m.importance,
              })),
            }),
          },
        ],
        details: {memoryIds: memories.map((m) => m.id)},
      };
    },
  };

  const saveTool: AgentTool = {
    name: 'save_memory',
    label: 'Save Memory',
    description:
      '保存用户明确表达的长期偏好、项目约束、重要决策或事实，以便跨会话复用。不要保存临时寒暄或敏感凭据。',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['preference', 'fact', 'decision', 'constraint'],
        },
        summary: {type: 'string', description: '简洁明确的长期记忆摘要'},
        scope: {
          type: 'string',
          enum: ['user', 'workspace'],
          description: '默认 user，仅明确属于团队共识时使用 workspace',
        },
        tags: {type: 'array', items: {type: 'string'}},
        importance: {type: 'integer', minimum: 1, maximum: 5},
      },
      required: ['kind', 'summary'],
    },
    execute: async (_callId, rawArgs, signal) => {
      const args = saveArgsSchema.parse(rawArgs);
      const saved = await store.saveMemory(
        {
          workspaceId: scope.workspaceId,
          userId: scope.userId,
          kind: args.kind,
          summary: args.summary,
          ...(args.scope ? {scope: args.scope} : {}),
          ...(args.tags ? {tags: args.tags} : {}),
          ...(args.importance ? {importance: args.importance} : {}),
          ...(runId ? {sourceRunId: runId} : {}),
        },
        signal,
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              saved: true,
              id: saved.id,
              kind: saved.kind,
              scope: saved.scope,
            }),
          },
        ],
        details: {memoryId: saved.id},
      };
    },
  };

  const forgetTool: AgentTool = {
    name: 'forget_memory',
    label: 'Forget Memory',
    description:
      '当用户要求遗忘或纠正过时的长期记忆时，按 memoryId 删除该条记忆。',
    parameters: {
      type: 'object',
      properties: {
        memoryId: {type: 'string', description: '要删除的长期记忆 ID'},
      },
      required: ['memoryId'],
    },
    execute: async (_callId, rawArgs, signal) => {
      const args = forgetArgsSchema.parse(rawArgs);
      await store.forgetMemory(
        scope.workspaceId,
        scope.userId,
        args.memoryId,
        signal,
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({deleted: true, id: args.memoryId}),
          },
        ],
        details: {deletedId: args.memoryId},
      };
    },
  };

  return [recallTool, saveTool, forgetTool];
}
