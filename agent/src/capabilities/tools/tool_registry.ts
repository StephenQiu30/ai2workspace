import {createHash} from 'node:crypto';
import type {
  AgentTool,
  BeforeToolCallContext,
  BeforeToolCallResult,
} from '@earendil-works/pi-agent-core';
import {z} from 'zod';

export type ToolSource = 'builtin' | 'go_internal' | 'mcp';

export type ToolRiskLevel = 'read' | 'write_reversible' | 'write_irreversible';

export interface ToolPolicy {
  source: ToolSource;
  riskLevel: ToolRiskLevel;
  requiresApproval: boolean;
  concurrency: 'parallel_safe' | 'exclusive';
  timeoutMs: number;
  idempotent: boolean;
  tags: string[];
}

export interface RegisteredTool {
  tool: AgentTool;
  policy: ToolPolicy;
}

export interface ToolApprovalRequest {
  toolName: string;
  argsDigest: string;
  args: unknown;
  policy: ToolPolicy;
}

export type ToolApprovalDecision =
  {approved: true} | {approved: false; reason: string; pauseRun?: boolean};

export type ToolApprovalHandler = (
  request: ToolApprovalRequest,
  signal?: AbortSignal,
) => Promise<ToolApprovalDecision> | ToolApprovalDecision;

const discoverArgsSchema = z.object({
  query: z.string().trim().min(1).max(256),
  limit: z.number().int().min(1).max(12).optional(),
});

export function computeArgsDigest(args: unknown): string {
  const canonical = stableStringify(args);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => stableStringify(item)).join(',') + ']';
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return (
    '{' +
    entries
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
      .join(',') +
    '}'
  );
}

/**
 * Unified Capability Plane registry managing built-in, Go internal, and MCP tools
 * with risk policies, HITL approval guards, and deferred tool discovery.
 */
export class ToolRegistry {
  private readonly entries = new Map<string, RegisteredTool>();

  register(tool: AgentTool, policy: Partial<ToolPolicy> = {}): void {
    const riskLevel = policy.riskLevel ?? 'read';
    this.entries.set(tool.name, {
      tool,
      policy: {
        source: policy.source ?? 'builtin',
        riskLevel,
        requiresApproval:
          policy.requiresApproval ?? riskLevel === 'write_irreversible',
        concurrency:
          policy.concurrency ??
          (riskLevel === 'read' ? 'parallel_safe' : 'exclusive'),
        timeoutMs: policy.timeoutMs ?? 30_000,
        idempotent: policy.idempotent ?? riskLevel === 'read',
        tags: [...(policy.tags ?? [])],
      },
    });
  }

  get(name: string): RegisteredTool | undefined {
    return this.entries.get(name);
  }

  listAll(): RegisteredTool[] {
    return Array.from(this.entries.values()).sort((a, b) =>
      a.tool.name.localeCompare(b.tool.name),
    );
  }

  /**
   * Resolves tools visible to a run. When total tools exceed `directExposeLimit`,
   * exposes core tools plus a `discover_tools` meta-tool to prevent context bloat.
   */
  resolveForRun(
    options: {
      allowedNames?: readonly string[];
      directExposeLimit?: number;
    } = {},
  ): {tools: AgentTool[]; policies: Map<string, ToolPolicy>} {
    const allowed = options.allowedNames
      ? new Set(options.allowedNames)
      : undefined;
    const directLimit = options.directExposeLimit ?? 20;
    const eligible = this.listAll().filter(
      (entry) => !allowed || allowed.has(entry.tool.name),
    );
    const policies = new Map<string, ToolPolicy>();
    for (const entry of eligible) {
      policies.set(entry.tool.name, entry.policy);
    }
    if (eligible.length <= directLimit) {
      return {
        tools: eligible.map((entry) => entry.tool),
        policies,
      };
    }

    // Prioritize builtin/go_internal tools, defer excess tools behind discover_tools.
    const prioritized = [...eligible].sort((a, b) => {
      const rank = (src: ToolSource) =>
        src === 'builtin' ? 0 : src === 'go_internal' ? 1 : 2;
      const diff = rank(a.policy.source) - rank(b.policy.source);
      return diff !== 0 ? diff : a.tool.name.localeCompare(b.tool.name);
    });
    const direct = prioritized.slice(0, Math.max(1, directLimit - 1));
    const discoverTool = createToolDiscoveryTool(eligible);
    policies.set(discoverTool.name, {
      source: 'builtin',
      riskLevel: 'read',
      requiresApproval: false,
      concurrency: 'parallel_safe',
      timeoutMs: 5_000,
      idempotent: true,
      tags: ['discovery'],
    });
    return {
      tools: [...direct.map((entry) => entry.tool), discoverTool],
      policies,
    };
  }
}

export function createToolDiscoveryTool(
  catalog: readonly RegisteredTool[],
): AgentTool {
  return {
    name: 'discover_tools',
    label: 'Discover Tools',
    description: '按关键词搜索当前运行中已授权但延迟暴露的扩展工具与参数说明。',
    parameters: {
      type: 'object',
      properties: {
        query: {type: 'string', description: '工具名称、功能或标签关键词'},
        limit: {type: 'integer', minimum: 1, maximum: 12},
      },
      required: ['query'],
    },
    execute: async (_callId, rawArgs) => {
      const {query, limit = 6} = discoverArgsSchema.parse(rawArgs);
      const q = query.toLowerCase();
      const matched = catalog
        .filter((entry) => {
          const hay =
            `${entry.tool.name} ${entry.tool.description} ${entry.policy.tags.join(' ')}`.toLowerCase();
          return hay.includes(q);
        })
        .slice(0, limit);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              count: matched.length,
              tools: matched.map((entry) => ({
                name: entry.tool.name,
                description: entry.tool.description,
                source: entry.policy.source,
                riskLevel: entry.policy.riskLevel,
                requiresApproval: entry.policy.requiresApproval,
              })),
            }),
          },
        ],
        details: {matched: matched.map((m) => m.tool.name)},
      };
    },
  };
}

/**
 * Creates a Pi `beforeToolCall` guard enforcing:
 * 1. Explicit allowlist check (undeclared tools are blocked).
 * 2. Risk-based HITL approval bound to `(toolName, argsDigest)`.
 *    Denied or unconfirmed high-risk calls never execute (0 side effects).
 */
export function createToolPolicyGuard(
  policies: ReadonlyMap<string, ToolPolicy>,
  approvalHandler?: ToolApprovalHandler,
): (
  context: BeforeToolCallContext,
  signal?: AbortSignal,
) => Promise<BeforeToolCallResult | undefined> {
  return async (context, signal) => {
    const policy = policies.get(context.toolCall.name);
    if (!policy) {
      return {
        block: true,
        reason: `工具 ${context.toolCall.name} 未在当前运行授权清单中`,
      };
    }
    if (!policy.requiresApproval) {
      return undefined;
    }
    const argsDigest = computeArgsDigest(context.args);
    if (!approvalHandler) {
      return {
        block: true,
        terminate: true,
        reason: `高风险工具 ${context.toolCall.name} 需要人工确认 (argsDigest=${argsDigest.slice(0, 12)})`,
      };
    }
    const decision = await approvalHandler(
      {
        toolName: context.toolCall.name,
        argsDigest,
        args: context.args,
        policy,
      },
      signal,
    );
    if (!decision.approved) {
      return {
        block: true,
        ...(decision.pauseRun ? {terminate: true} : {}),
        reason: decision.reason,
      };
    }
    return undefined;
  };
}
