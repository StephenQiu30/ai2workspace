import {Agent} from '@earendil-works/pi-agent-core';
import type {
  AfterToolCallContext,
  AfterToolCallResult,
  AgentEvent,
  AgentMessage,
  AgentTool,
  AgentTurnContext,
  BeforeToolCallContext,
  BeforeToolCallResult,
  PrepareRequest,
  ToolExecutionMode,
} from '@earendil-works/pi-agent-core';
import type {Message} from '@earendil-works/pi-ai';
import {contentText} from '@earendil-works/pi-ai/utils/text';
import {assistantRole} from '../agents/assistant.ts';
import type {ModelGateway} from '../gateway/model_gateway.ts';

const defaultDoomLoopLimit = 3;
const defaultMaxToolOutputChars = 16_000;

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
  toolExecution?: ToolExecutionMode;
  maxTurns?: number;
  systemPrompt?: string;
  initialMessages?: Message[];
  sessionId?: string;
  doomLoopLimit?: number;
  maxToolOutputChars?: number;
  gracefulWindDown?: boolean;
  transformContext?: (
    messages: AgentMessage[],
    signal?: AbortSignal,
  ) => Promise<AgentMessage[]>;
  prepareRequest?: PrepareRequest;
  beforeToolCall?: (
    context: BeforeToolCallContext,
    signal?: AbortSignal,
  ) => Promise<BeforeToolCallResult | undefined>;
  afterToolCall?: (
    context: AfterToolCallContext,
    signal?: AbortSignal,
  ) => Promise<AfterToolCallResult | undefined>;
  verifyFinalAnswer?: (
    text: string,
    turn: AgentTurnContext,
  ) => string | undefined | Promise<string | undefined>;
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

export interface AgentRunResult {
  text: string;
  turns: number;
  toolCalls: number;
}

function stableToolSignature(name: string, args: unknown): string {
  try {
    return `${name}:${JSON.stringify(args)}`;
  } catch {
    return `${name}:[unserializable]`;
  }
}

function truncateToolText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n[工具输出已截断，省略 ${omitted} 字符]`;
}

/** Runs an isolated Pi AgentLoop with lifecycle hooks, doom-loop protection, and event streaming. */
export async function runAgentDetailed(
  gateway: ModelGateway,
  prompt: string,
  signal: AbortSignal,
  {
    tools = [],
    toolExecution = 'parallel',
    maxTurns = assistantRole.maxTurns,
    systemPrompt = assistantRole.systemPrompt,
    initialMessages = [],
    sessionId,
    doomLoopLimit = defaultDoomLoopLimit,
    maxToolOutputChars = defaultMaxToolOutputChars,
    gracefulWindDown = false,
    transformContext,
    prepareRequest,
    beforeToolCall,
    afterToolCall,
    verifyFinalAnswer,
    onEvent,
  }: RunOptions = {},
): Promise<AgentRunResult> {
  signal.throwIfAborted();
  let turns = 0;
  let toolCalls = 0;
  let reachedTurnLimit = false;
  let lastToolSignature = '';
  let consecutiveSameToolCalls = 0;
  let pendingFeedback: string | undefined;
  let windDownTriggered = false;

  const agent = new Agent({
    initialState: {
      systemPrompt,
      model: gateway.model,
      tools,
      ...(initialMessages.length > 0 ? {messages: initialMessages} : {}),
    },
    streamFn: gateway.streamFn,
    toolExecution,
    ...(sessionId ? {sessionId} : {}),
    ...(transformContext
      ? {
          transformContext: async (messages, transformSignal) => {
            try {
              return await transformContext(messages, transformSignal);
            } catch {
              return messages;
            }
          },
        }
      : {}),
    ...(prepareRequest ? {prepareRequest} : {}),
    beforeToolCall: async (context, hookSignal) => {
      if (doomLoopLimit > 0) {
        const signature = stableToolSignature(
          context.toolCall.name,
          context.args,
        );
        if (signature === lastToolSignature) {
          consecutiveSameToolCalls++;
        } else {
          lastToolSignature = signature;
          consecutiveSameToolCalls = 1;
        }
        if (consecutiveSameToolCalls > doomLoopLimit) {
          return {
            block: true,
            reason:
              '检测到连续重复调用相同工具与参数，请更换策略或直接基于已有结果作答。',
          };
        }
      }
      if (beforeToolCall) {
        return beforeToolCall(context, hookSignal);
      }
      return undefined;
    },
    afterToolCall: async (context, hookSignal) => {
      toolCalls++;
      let override: AfterToolCallResult | undefined;
      if (afterToolCall) {
        override = await afterToolCall(context, hookSignal);
      }
      const sourceContent = override?.content ?? context.result.content;
      if (maxToolOutputChars > 0) {
        let modified = false;
        const bounded = sourceContent.map((part) => {
          if (part.type === 'text' && part.text.length > maxToolOutputChars) {
            modified = true;
            return {
              ...part,
              text: truncateToolText(part.text, maxToolOutputChars),
            };
          }
          return part;
        });
        if (modified) {
          return {...override, content: bounded};
        }
      }
      return override;
    },
    finishTurn: async (turn) => {
      turns++;
      if (turn.message.stopReason === 'stop' && verifyFinalAnswer) {
        const candidateText = contentText(turn.message.content);
        const feedback = await verifyFinalAnswer(candidateText, turn);
        if (feedback && turns < maxTurns) {
          pendingFeedback = feedback;
          return {action: 'continue'};
        }
      }
      if (
        gracefulWindDown &&
        !windDownTriggered &&
        turns === maxTurns - 1 &&
        turn.message.stopReason === 'toolUse'
      ) {
        windDownTriggered = true;
        return {action: 'continue'};
      }
      if (turns >= maxTurns && turn.message.stopReason !== 'stop') {
        reachedTurnLimit = true;
        return {action: 'end'};
      }
      if (turns >= maxTurns) {
        return {action: 'end'};
      }
    },
    prepareNextTurnWithContext: (turn) => {
      if (pendingFeedback) {
        const feedback = pendingFeedback;
        pendingFeedback = undefined;
        return {
          messages: [
            {
              role: 'user',
              content: [{type: 'text', text: feedback}],
              timestamp: Date.now(),
            },
          ],
        };
      }
      if (windDownTriggered) {
        return {
          context: {
            ...turn.context,
            tools: [],
          },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: '已达到最后一轮，请停止继续调用工具，直接基于目前获取的依据给出完整答复；如依据不足请明确说明。',
                },
              ],
              timestamp: Date.now(),
            },
          ],
        };
      }
      return undefined;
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
    return {text, turns, toolCalls};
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
