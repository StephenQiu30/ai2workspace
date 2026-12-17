import type {AgentTool} from '@earendil-works/pi-agent-core';
import {z} from 'zod';
import type {ToolPolicy} from '../capabilities/tool_registry.ts';
import type {RootDelegationCoordinator} from '../orchestration/delegation.ts';

const delegateArgsSchema = z.object({
  role: z.enum(['researcher', 'verifier']),
  task: z.string().trim().min(1).max(2000),
  contextPacket: z.string().trim().max(8000).optional(),
  maxTurns: z.number().int().min(1).max(8).optional(),
});

/**
 * Creates the bounded `delegate_subagent` tool for a coordinator Agent.
 * Each child runs in an isolated Pi AgentLoop with narrowed tools and shared root budget.
 */
export function createDelegationTool(
  coordinator: RootDelegationCoordinator,
  parentRunId: string,
  parentDepth: number,
  parentTools: readonly AgentTool[],
  parentPolicies?: ReadonlyMap<string, ToolPolicy>,
): AgentTool {
  return {
    name: 'delegate_subagent',
    label: 'Delegate Subagent',
    description:
      '将只读取证（researcher）或独立复核（verifier）子任务委派给隔离的子智能体。独立取证任务可在一轮中并行委派，所有子任务共享根任务预算与权限上限。',
    parameters: {
      type: 'object',
      properties: {
        role: {
          type: 'string',
          enum: ['researcher', 'verifier'],
          description:
            '子智能体角色：researcher 负责取证，verifier 负责独立复核',
        },
        task: {type: 'string', description: '明确具体的子任务目标'},
        contextPacket: {
          type: 'string',
          description: '可选：传递给子智能体的必要上下文或候选证据摘要',
        },
        maxTurns: {
          type: 'integer',
          minimum: 1,
          maximum: 8,
          description: '可选：为该子任务申请的轮次上限',
        },
      },
      required: ['role', 'task'],
    },
    execute: async (_callId, rawArgs) => {
      const args = delegateArgsSchema.parse(rawArgs);
      const outcome = await coordinator.runSubagent({
        parentRunId,
        parentDepth,
        role: args.role,
        task: args.task,
        ...(args.contextPacket ? {contextPacket: args.contextPacket} : {}),
        ...(args.maxTurns ? {requestedTurns: args.maxTurns} : {}),
        parentTools,
        ...(parentPolicies ? {parentPolicies} : {}),
      });
      return {
        content: [
          {
            type: 'text',
            text: `<subagent_result role="${outcome.role}" childRunId="${outcome.childRunId}" turns="${outcome.turns}" toolCalls="${outcome.toolCalls}">\n${outcome.text}\n</subagent_result>`,
          },
        ],
        details: outcome,
      };
    },
  };
}
