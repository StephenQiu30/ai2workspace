import {randomUUID} from 'node:crypto';
import type {AgentEvent, AgentTool} from '@earendil-works/pi-agent-core';
import {multiAgentRoles} from '../agents/roles.ts';
import type {MultiAgentRoleId} from '../agents/roles.ts';
import type {ToolPolicy} from '../capabilities/tool_registry.ts';
import type {ModelGateway} from '../gateway/model_gateway.ts';
import {runAgentDetailed} from '../runtime/agent_loop.ts';

export class DelegationLimitError extends Error {
  constructor(
    readonly code:
      | 'depth_exceeded'
      | 'subagent_limit_exceeded'
      | 'budget_exhausted'
      | 'role_not_allowed'
      | 'deadline_expired',
    message: string,
  ) {
    super(message);
    this.name = 'DelegationLimitError';
  }
}

export interface DelegationLimits {
  /** Maximum parent->child delegation depth. Defaults to 1 (single-layer delegation). */
  maxDepth?: number;
  /** Maximum number of subagents spawned under one root run. Defaults to 6. */
  maxSubagents?: number;
  /** Maximum concurrent in-flight subagents. Defaults to 3. */
  maxConcurrency?: number;
  /** Total model turn budget shared atomically across root + all children. Defaults to 16. */
  maxTotalTurns?: number;
  /** Root deadline in milliseconds from creation. Defaults to 60_000. */
  timeoutMs?: number;
  /** Subset of roles permitted for delegation. Defaults to ['researcher', 'verifier']. */
  allowedRoles?: MultiAgentRoleId[];
}

export interface SubagentTraceRecord {
  childRunId: string;
  parentRunId: string;
  role: MultiAgentRoleId;
  depth: number;
  task: string;
  status:
    'succeeded' | 'failed' | 'cancelled' | 'budget_denied' | 'depth_exceeded';
  allocatedTurns: number;
  usedTurns: number;
  toolCalls: number;
  durationMs: number;
  outputPreview?: string;
  error?: string;
}

export interface SubagentRequest {
  parentRunId: string;
  parentDepth: number;
  role: MultiAgentRoleId;
  task: string;
  contextPacket?: string;
  requestedTurns?: number;
  parentTools: readonly AgentTool[];
  parentPolicies?: ReadonlyMap<string, ToolPolicy>;
  onEvent?: (childRunId: string, event: AgentEvent) => void | Promise<void>;
}

export interface SubagentOutcome {
  childRunId: string;
  role: MultiAgentRoleId;
  text: string;
  turns: number;
  toolCalls: number;
  durationMs: number;
}

/**
 * Governs root-level turn budgets, delegation depth, concurrency, monotonic
 * tool-scope attenuation, and parent->child cancellation propagation.
 */
export class RootDelegationCoordinator {
  readonly rootRunId: string;
  private readonly maxDepth: number;
  private readonly maxSubagents: number;
  private readonly maxConcurrency: number;
  private readonly allowedRoles: Set<MultiAgentRoleId>;
  private readonly deadlineAt: number;
  private readonly rootAbort = new AbortController();
  private readonly traces: SubagentTraceRecord[] = [];

  private remainingTurns: number;
  private spawnedCount = 0;
  private inFlight = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    rootRunId: string,
    private readonly gateway: ModelGateway,
    limits: DelegationLimits = {},
    parentSignal?: AbortSignal,
  ) {
    this.rootRunId = rootRunId;
    this.maxDepth = limits.maxDepth ?? 1;
    this.maxSubagents = limits.maxSubagents ?? 6;
    this.maxConcurrency = Math.max(1, limits.maxConcurrency ?? 3);
    this.remainingTurns = Math.max(1, limits.maxTotalTurns ?? 16);
    this.deadlineAt = Date.now() + Math.max(1000, limits.timeoutMs ?? 60_000);
    this.allowedRoles = new Set(
      limits.allowedRoles ?? ['researcher', 'verifier'],
    );

    if (parentSignal) {
      if (parentSignal.aborted) {
        this.rootAbort.abort(parentSignal.reason);
      } else {
        parentSignal.addEventListener(
          'abort',
          () => this.rootAbort.abort(parentSignal.reason),
          {once: true},
        );
      }
    }
  }

  get signal(): AbortSignal {
    return this.rootAbort.signal;
  }

  getRemainingTurns(): number {
    return this.remainingTurns;
  }

  getTraces(): SubagentTraceRecord[] {
    return this.traces.map((trace) => ({...trace}));
  }

  /** Atomically reserves turn budget from the shared root pool. */
  reserveTurns(requested: number): number {
    const want = Math.max(1, Math.floor(requested));
    if (this.remainingTurns <= 0) {
      throw new DelegationLimitError(
        'budget_exhausted',
        '根任务轮次预算已耗尽',
      );
    }
    const granted = Math.min(want, this.remainingTurns);
    this.remainingTurns -= granted;
    return granted;
  }

  /** Returns unused turns back to the shared root pool after a step completes. */
  releaseUnusedTurns(allocated: number, used: number): void {
    const unused = Math.max(0, allocated - Math.max(0, used));
    this.remainingTurns += unused;
  }

  /** Cancels the root run and propagates abort immediately to every active subagent. */
  cancel(reason?: unknown): void {
    if (!this.rootAbort.signal.aborted) {
      this.rootAbort.abort(reason);
    }
  }

  /** Executes one isolated child Pi AgentLoop under strict depth, scope, budget, and timeout bounds. */
  async runSubagent(request: SubagentRequest): Promise<SubagentOutcome> {
    const childRunId = `${this.rootRunId}:sub:${randomUUID().slice(0, 8)}`;
    const childDepth = request.parentDepth + 1;
    const startedAt = performance.now();

    if (!this.allowedRoles.has(request.role)) {
      throw new DelegationLimitError(
        'role_not_allowed',
        `角色 ${request.role} 不在允许委派清单中`,
      );
    }
    if (childDepth > this.maxDepth) {
      this.traces.push({
        childRunId,
        parentRunId: request.parentRunId,
        role: request.role,
        depth: childDepth,
        task: request.task,
        status: 'depth_exceeded',
        allocatedTurns: 0,
        usedTurns: 0,
        toolCalls: 0,
        durationMs: 0,
        error: 'delegation depth exceeded',
      });
      throw new DelegationLimitError(
        'depth_exceeded',
        `委派深度 ${childDepth} 超过上限 ${this.maxDepth}`,
      );
    }
    if (this.spawnedCount >= this.maxSubagents) {
      this.traces.push({
        childRunId,
        parentRunId: request.parentRunId,
        role: request.role,
        depth: childDepth,
        task: request.task,
        status: 'budget_denied',
        allocatedTurns: 0,
        usedTurns: 0,
        toolCalls: 0,
        durationMs: 0,
        error: 'subagent count limit exceeded',
      });
      throw new DelegationLimitError(
        'subagent_limit_exceeded',
        `子智能体数量超过上限 ${this.maxSubagents}`,
      );
    }

    const remainingMs = this.deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw new DelegationLimitError(
        'deadline_expired',
        '根任务已超过截止时间',
      );
    }

    const rolePolicy = multiAgentRoles[request.role];
    let allocatedTurns: number;
    try {
      allocatedTurns = this.reserveTurns(
        request.requestedTurns ?? rolePolicy.defaultMaxTurns,
      );
    } catch (error) {
      this.traces.push({
        childRunId,
        parentRunId: request.parentRunId,
        role: request.role,
        depth: childDepth,
        task: request.task,
        status: 'budget_denied',
        allocatedTurns: 0,
        usedTurns: 0,
        toolCalls: 0,
        durationMs: 0,
        error: error instanceof Error ? error.message : 'budget_exhausted',
      });
      throw error;
    }

    this.spawnedCount++;
    await this.acquireSlot();
    let usedTurns = 0;
    try {
      this.rootAbort.signal.throwIfAborted();
      const childRemainingMs = Math.max(100, this.deadlineAt - Date.now());
      const childSignal = AbortSignal.any([
        this.rootAbort.signal,
        AbortSignal.timeout(childRemainingMs),
      ]);

      // Monotonic attenuation: child inherits only a subset of parent's authorized tools.
      const attenuatedTools = attenuateToolsForRole(
        request.parentTools,
        request.parentPolicies,
        rolePolicy.readOnlyToolsOnly,
        rolePolicy.allowDelegation,
      );

      const prompt = request.contextPacket
        ? `${request.contextPacket}\n\n当前子任务：${request.task}`
        : request.task;

      const result = await runAgentDetailed(this.gateway, prompt, childSignal, {
        systemPrompt: rolePolicy.systemPrompt,
        tools: attenuatedTools,
        toolExecution: 'parallel',
        maxTurns: allocatedTurns,
        gracefulWindDown: true,
        sessionId: childRunId,
        ...(request.onEvent
          ? {onEvent: (event) => request.onEvent?.(childRunId, event)}
          : {}),
      });
      usedTurns = result.turns;
      const durationMs = Math.round(performance.now() - startedAt);
      this.traces.push({
        childRunId,
        parentRunId: request.parentRunId,
        role: request.role,
        depth: childDepth,
        task: request.task,
        status: 'succeeded',
        allocatedTurns,
        usedTurns: result.turns,
        toolCalls: result.toolCalls,
        durationMs,
        outputPreview: result.text.slice(0, 200),
      });
      return {
        childRunId,
        role: request.role,
        text: result.text,
        turns: result.turns,
        toolCalls: result.toolCalls,
        durationMs,
      };
    } catch (error) {
      const durationMs = Math.round(performance.now() - startedAt);
      const cancelled = this.rootAbort.signal.aborted;
      this.traces.push({
        childRunId,
        parentRunId: request.parentRunId,
        role: request.role,
        depth: childDepth,
        task: request.task,
        status: cancelled ? 'cancelled' : 'failed',
        allocatedTurns,
        usedTurns,
        toolCalls: 0,
        durationMs,
        error: error instanceof Error ? error.message : 'subagent_failed',
      });
      throw error;
    } finally {
      this.releaseUnusedTurns(allocatedTurns, usedTurns);
      this.releaseSlot();
    }
  }

  private async acquireSlot(): Promise<void> {
    if (this.inFlight < this.maxConcurrency) {
      this.inFlight++;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(() => {
        this.inFlight++;
        resolve();
      });
    });
  }

  private releaseSlot(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }
}

/**
 * Ensures child agents can only ever narrow, never expand, parent permissions:
 * - Drops `delegate_subagent` when the child role cannot delegate.
 * - Drops any non-read-only tool when `readOnlyToolsOnly` is true.
 */
export function attenuateToolsForRole(
  parentTools: readonly AgentTool[],
  parentPolicies: ReadonlyMap<string, ToolPolicy> | undefined,
  readOnlyToolsOnly: boolean,
  allowDelegation: boolean,
): AgentTool[] {
  return parentTools.filter((tool) => {
    if (!allowDelegation && tool.name === 'delegate_subagent') {
      return false;
    }
    if (!readOnlyToolsOnly) {
      return true;
    }
    const policy = parentPolicies?.get(tool.name);
    if (policy) {
      return policy.riskLevel === 'read';
    }
    // Without explicit policy metadata, conservatively disallow obvious mutating tool names.
    return !/(?:save|write|delete|forget|update|publish|revoke|create|remove)/i.test(
      tool.name,
    );
  });
}
