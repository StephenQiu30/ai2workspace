import {randomUUID} from 'node:crypto';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {multiAgentRoles} from '../agents/roles.ts';
import type {ToolPolicy} from '../capabilities/tool_registry.ts';
import type {ModelGateway} from '../gateway/model_gateway.ts';
import {runAgentDetailed} from '../runtime/agent_loop.ts';
import {createDelegationTool} from '../tools/delegation_tools.ts';
import {RootDelegationCoordinator} from './delegation.ts';
import type {
  DelegationLimits,
  SubagentOutcome,
  SubagentTraceRecord,
} from './delegation.ts';

export interface ResearchBranchResult {
  branchTask: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  outcome?: SubagentOutcome;
  error?: string;
}

export interface MultiAgentWorkflowResult {
  rootRunId: string;
  mode: 'delegated' | 'research_verify';
  status: 'answered' | 'verification_failed' | 'research_failed' | 'cancelled';
  answer: string;
  branches: ResearchBranchResult[];
  verification?: SubagentOutcome;
  missingBranches: string[];
  traces: SubagentTraceRecord[];
  totalTurns: number;
  totalToolCalls: number;
  remainingTurns: number;
  durationMs: number;
  failureReason?: string;
}

export interface ResearchVerifyInput {
  rootRunId?: string;
  question: string;
  /** Sub-questions fanned out in parallel to read-only researcher subagents. */
  subQuestions?: string[];
  tools: readonly AgentTool[];
  policies?: ReadonlyMap<string, ToolPolicy>;
  limits?: DelegationLimits;
  /** When true (default), verifier failure halts delivery instead of returning unverified output. */
  requireVerification?: boolean;
}

export interface DelegatedCoordinatorInput {
  rootRunId?: string;
  prompt: string;
  tools: readonly AgentTool[];
  policies?: ReadonlyMap<string, ToolPolicy>;
  limits?: DelegationLimits;
  coordinatorMaxTurns?: number;
}

/**
 * Deterministic fan-out / join / verify multi-agent workflow:
 * 1. Fans out independent sub-questions to read-only `researcher` subagents in parallel.
 * 2. Joins gathered evidence reports and tracks any failed/timed-out branches.
 * 3. Dispatches an independent `verifier` subagent to check support, conflicts, and citations.
 * 4. If verification is required and fails, stops delivery with explicit failure reason.
 */
export async function runResearchVerifyWorkflow(
  gateway: ModelGateway,
  input: ResearchVerifyInput,
  signal: AbortSignal,
): Promise<MultiAgentWorkflowResult> {
  const startedAt = performance.now();
  const rootRunId = input.rootRunId ?? `ma-${randomUUID().slice(0, 12)}`;
  const requireVerification = input.requireVerification ?? true;
  const subQuestions =
    input.subQuestions && input.subQuestions.length > 0
      ? input.subQuestions
      : [input.question];

  const coordinator = new RootDelegationCoordinator(
    rootRunId,
    gateway,
    input.limits,
    signal,
  );

  const settled = await Promise.all(
    subQuestions.map(async (branchTask): Promise<ResearchBranchResult> => {
      try {
        const outcome = await coordinator.runSubagent({
          parentRunId: rootRunId,
          parentDepth: 0,
          role: 'researcher',
          task: branchTask,
          parentTools: input.tools,
          ...(input.policies ? {parentPolicies: input.policies} : {}),
        });
        return {branchTask, status: 'succeeded', outcome};
      } catch (error) {
        return {
          branchTask,
          status: coordinator.signal.aborted ? 'cancelled' : 'failed',
          error: error instanceof Error ? error.message : 'research_failed',
        };
      }
    }),
  );

  if (coordinator.signal.aborted) {
    return buildWorkflowResult({
      rootRunId,
      mode: 'research_verify',
      status: 'cancelled',
      answer: '',
      branches: settled,
      coordinator,
      startedAt,
      failureReason: '运行已取消',
    });
  }

  const succeededBranches = settled.filter(
    (b): b is ResearchBranchResult & {outcome: SubagentOutcome} =>
      b.status === 'succeeded' && b.outcome !== undefined,
  );
  if (succeededBranches.length === 0) {
    return buildWorkflowResult({
      rootRunId,
      mode: 'research_verify',
      status: 'research_failed',
      answer: '',
      branches: settled,
      coordinator,
      startedAt,
      failureReason: '所有取证分支均未完成，无法交付可靠结论',
    });
  }

  const missingBranches = settled
    .filter((b) => b.status !== 'succeeded')
    .map((b) => b.branchTask);

  const evidencePacket = [
    `原始问题：${input.question}`,
    ...succeededBranches.map(
      (b, idx) => `[取证分支 ${idx + 1}: ${b.branchTask}]\n${b.outcome.text}`,
    ),
    ...(missingBranches.length > 0
      ? [`[缺失分支（取证未完成）]：${missingBranches.join('；')}`]
      : []),
  ].join('\n\n');

  let verification: SubagentOutcome | undefined;
  try {
    verification = await coordinator.runSubagent({
      parentRunId: rootRunId,
      parentDepth: 0,
      role: 'verifier',
      task: '请复核以上所有取证陈述与原文引用，标注每条结论为 supported / contradicted / insufficient，若存在版本更新或冲突请说明最终应采信的依据并给出简洁结论。',
      contextPacket: evidencePacket,
      parentTools: input.tools,
      ...(input.policies ? {parentPolicies: input.policies} : {}),
    });
  } catch (error) {
    if (coordinator.signal.aborted) {
      return buildWorkflowResult({
        rootRunId,
        mode: 'research_verify',
        status: 'cancelled',
        answer: '',
        branches: settled,
        coordinator,
        startedAt,
        failureReason: '复核阶段已取消',
      });
    }
    if (requireVerification) {
      return buildWorkflowResult({
        rootRunId,
        mode: 'research_verify',
        status: 'verification_failed',
        answer: '',
        branches: settled,
        coordinator,
        startedAt,
        failureReason:
          error instanceof Error
            ? `必需复核步骤未完成: ${error.message}`
            : '必需复核步骤未完成',
      });
    }
  }

  const answer = verification
    ? verification.text
    : succeededBranches.map((b) => b.outcome.text).join('\n\n');

  return buildWorkflowResult({
    rootRunId,
    mode: 'research_verify',
    status: 'answered',
    answer,
    branches: settled,
    ...(verification ? {verification} : {}),
    coordinator,
    startedAt,
  });
}

/**
 * Dynamic coordinator mode: the root coordinator Pi Agent autonomously decides
 * when to fan out `delegate_subagent(researcher)` and invoke `delegate_subagent(verifier)`.
 */
export async function runDelegatedCoordinator(
  gateway: ModelGateway,
  input: DelegatedCoordinatorInput,
  signal: AbortSignal,
): Promise<MultiAgentWorkflowResult> {
  const startedAt = performance.now();
  const rootRunId = input.rootRunId ?? `coord-${randomUUID().slice(0, 12)}`;
  const coordinator = new RootDelegationCoordinator(
    rootRunId,
    gateway,
    input.limits,
    signal,
  );

  const delegateTool = createDelegationTool(
    coordinator,
    rootRunId,
    0,
    input.tools,
    input.policies,
  );
  const rootPolicy = multiAgentRoles.coordinator;
  const allocatedRootTurns = coordinator.reserveTurns(
    input.coordinatorMaxTurns ?? rootPolicy.defaultMaxTurns,
  );

  let usedRootTurns = 0;
  let rootToolCalls = 0;
  try {
    const result = await runAgentDetailed(
      gateway,
      input.prompt,
      coordinator.signal,
      {
        systemPrompt: rootPolicy.systemPrompt,
        tools: [...input.tools, delegateTool],
        toolExecution: 'parallel',
        maxTurns: allocatedRootTurns,
        gracefulWindDown: true,
        sessionId: rootRunId,
      },
    );
    usedRootTurns = result.turns;
    rootToolCalls = result.toolCalls;
    coordinator.releaseUnusedTurns(allocatedRootTurns, usedRootTurns);

    const traces = coordinator.getTraces();
    const childTurns = traces.reduce((sum, t) => sum + t.usedTurns, 0);
    const childToolCalls = traces.reduce((sum, t) => sum + t.toolCalls, 0);
    return {
      rootRunId,
      mode: 'delegated',
      status: 'answered',
      answer: result.text,
      branches: [],
      missingBranches: [],
      traces,
      totalTurns: usedRootTurns + childTurns,
      totalToolCalls: rootToolCalls + childToolCalls,
      remainingTurns: coordinator.getRemainingTurns(),
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    coordinator.releaseUnusedTurns(allocatedRootTurns, usedRootTurns);
    const traces = coordinator.getTraces();
    const childTurns = traces.reduce((sum, t) => sum + t.usedTurns, 0);
    const childToolCalls = traces.reduce((sum, t) => sum + t.toolCalls, 0);
    return {
      rootRunId,
      mode: 'delegated',
      status: coordinator.signal.aborted ? 'cancelled' : 'research_failed',
      answer: '',
      branches: [],
      missingBranches: [],
      traces,
      totalTurns: usedRootTurns + childTurns,
      totalToolCalls: rootToolCalls + childToolCalls,
      remainingTurns: coordinator.getRemainingTurns(),
      durationMs: Math.round(performance.now() - startedAt),
      failureReason:
        error instanceof Error ? error.message : 'delegated_failed',
    };
  }
}

function buildWorkflowResult(params: {
  rootRunId: string;
  mode: 'delegated' | 'research_verify';
  status: MultiAgentWorkflowResult['status'];
  answer: string;
  branches: ResearchBranchResult[];
  verification?: SubagentOutcome;
  coordinator: RootDelegationCoordinator;
  startedAt: number;
  failureReason?: string;
}): MultiAgentWorkflowResult {
  const traces = params.coordinator.getTraces();
  const totalTurns = traces.reduce((sum, t) => sum + t.usedTurns, 0);
  const totalToolCalls = traces.reduce((sum, t) => sum + t.toolCalls, 0);
  const missingBranches = params.branches
    .filter((b) => b.status !== 'succeeded')
    .map((b) => b.branchTask);
  return {
    rootRunId: params.rootRunId,
    mode: params.mode,
    status: params.status,
    answer: params.answer,
    branches: params.branches,
    ...(params.verification ? {verification: params.verification} : {}),
    missingBranches,
    traces,
    totalTurns,
    totalToolCalls,
    remainingTurns: params.coordinator.getRemainingTurns(),
    durationMs: Math.round(performance.now() - params.startedAt),
    ...(params.failureReason ? {failureReason: params.failureReason} : {}),
  };
}
