import {Agent} from '@earendil-works/pi-agent-core';
import type {AgentEvent, AgentTool} from '@earendil-works/pi-agent-core';
import {contentText} from '@earendil-works/pi-ai/utils/text';
import {assistantRole} from '../agents/assistant.ts';
import type {ModelGateway} from '../gateway/model_gateway.ts';

export class AgentMaxTurnsError extends Error {
  constructor(readonly maxTurns: number) {
    super(`智能体达到最大轮次上限 (${maxTurns})`);
    this.name = 'AgentMaxTurnsError';
  }
}

export class AgentEmptyResponseError extends Error {
  constructor() {
    super('模型返回了空回复');
    this.name = 'AgentEmptyResponseError';
  }
}

export class AgentUpstreamError extends Error {
  constructor(readonly code: string) {
    super(`智能体模型调用失败 (${code})`);
    this.name = 'AgentUpstreamError';
  }
}

export interface RunOptions {
  tools?: AgentTool[];
  maxTurns?: number;
  systemPrompt?: string;
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

export interface AgentRunResult {
  text: string;
  turns: number;
}

/** Runs an isolated transcript with tools supplied by the service and returns structured output. */
export async function runAgentDetailed(
  gateway: ModelGateway,
  prompt: string,
  signal: AbortSignal,
  {
    tools = [],
    maxTurns = assistantRole.maxTurns,
    systemPrompt = assistantRole.systemPrompt,
    onEvent,
  }: RunOptions = {},
): Promise<AgentRunResult> {
  signal.throwIfAborted();
  let turns = 0;
  let reachedTurnLimit = false;
  const agent = new Agent({
    initialState: {
      systemPrompt,
      model: gateway.model,
      tools,
    },
    streamFn: gateway.streamFn,
    toolExecution: 'sequential',
    finishTurn: (turn) => {
      turns++;
      if (turns >= maxTurns && turn.message.stopReason !== 'stop') {
        reachedTurnLimit = true;
        return {action: 'end'};
      }
      if (turns >= maxTurns) {
        return {action: 'end'};
      }
    },
  });
  const unsubscribe = onEvent
    ? agent.subscribe((event) => onEvent(event))
    : undefined;
  const abort = () => agent.abort();
  signal.addEventListener('abort', abort, {once: true});
  try {
    await agent.prompt(prompt);
    signal.throwIfAborted();
    if (reachedTurnLimit) {
      throw new AgentMaxTurnsError(maxTurns);
    }
    const last = agent.state.messages.at(-1);
    if (last?.role === 'assistant' && last.stopReason === 'error') {
      throw new AgentUpstreamError(last.errorMessage ?? 'upstream_error');
    }
    if (last?.role !== 'assistant' || last.stopReason !== 'stop') {
      throw new AgentUpstreamError('incomplete_response');
    }
    const text = contentText(last.content);
    if (!text.trim()) {
      throw new AgentEmptyResponseError();
    }
    return {text, turns};
  } finally {
    unsubscribe?.();
    signal.removeEventListener('abort', abort);
  }
}

/** Runs an isolated transcript with tools supplied by the service. */
export async function runAgent(
  gateway: ModelGateway,
  prompt: string,
  signal: AbortSignal,
  options: RunOptions = {},
): Promise<string> {
  const result = await runAgentDetailed(gateway, prompt, signal, options);
  return result.text;
}
