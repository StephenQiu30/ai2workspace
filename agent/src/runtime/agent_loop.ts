import {Agent} from '@earendil-works/pi-agent-core';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {contentText} from '@earendil-works/pi-ai/utils/text';
import {assistantRole} from '../agents/assistant.ts';
import type {ModelGateway} from '../gateway/model_gateway.ts';

interface RunOptions {
  tools?: AgentTool[];
  maxTurns?: number;
}

/** Runs an isolated transcript with tools supplied by the service. */
export async function runAgent(
  gateway: ModelGateway,
  prompt: string,
  signal: AbortSignal,
  {tools = [], maxTurns = assistantRole.maxTurns}: RunOptions = {},
): Promise<string> {
  signal.throwIfAborted();
  let turns = 0;
  const agent = new Agent({
    initialState: {
      systemPrompt: assistantRole.systemPrompt,
      model: gateway.model,
      tools,
    },
    streamFn: gateway.streamFn,
    toolExecution: 'sequential',
    finishTurn: () => {
      if (++turns >= maxTurns) {
        return {action: 'end'};
      }
    },
  });
  const abort = () => agent.abort();
  signal.addEventListener('abort', abort, {once: true});
  try {
    await agent.prompt(prompt);
    signal.throwIfAborted();
    const last = agent.state.messages.at(-1);
    if (last?.role !== 'assistant' || last.stopReason !== 'stop') {
      throw new Error('智能体未取得完整回复');
    }
    const text = contentText(last.content);
    if (!text.trim()) {
      throw new Error('模型返回了空回复');
    }
    return text;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
