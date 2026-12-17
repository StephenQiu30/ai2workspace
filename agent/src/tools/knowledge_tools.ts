import type {AgentTool, StreamFn} from '@earendil-works/pi-agent-core';
import type {
  Api,
  AssistantMessage,
  Message,
  Model,
  Tool,
} from '@earendil-works/pi-ai';
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai/utils/event-stream';
import {contentText} from '@earendil-works/pi-ai/utils/text';
import {getCurrentTools} from '@earendil-works/pi-ai/utils/transcript';
import {z} from 'zod';
import type {ModelGateway} from '../gateway/model_gateway.ts';
import type {KnowledgeBridgeClient} from '../integrations/knowledge_bridge.ts';

const bridgedToolCall = z.object({
  id: z.string().min(1),
  type: z.literal('function'),
  function: z.object({
    name: z.string().min(1),
    arguments: z.string(),
  }),
});

const bridgedModelReply = z.object({
  content: z.string().optional(),
  finishReason: z.string(),
  promptTokens: z.number().int().nonnegative().optional(),
  completionTokens: z.number().int().nonnegative().optional(),
  toolCalls: z.array(bridgedToolCall).optional(),
});

const toolArguments = z.record(z.string(), z.json());

function toBridgedMessage(message: Message): Record<string, unknown> {
  const content = contentText(message.content);
  if (message.role === 'toolResult') {
    return {
      role: 'tool',
      tool_call_id: message.toolCallId,
      content,
    };
  }
  if (message.role === 'assistant') {
    const toolCalls = message.content.flatMap((part) =>
      part.type === 'toolCall'
        ? [
            {
              id: part.id,
              type: 'function',
              function: {
                name: part.name,
                arguments: JSON.stringify(part.arguments),
              },
            },
          ]
        : [],
    );
    return {
      role: 'assistant',
      content,
      ...(toolCalls.length > 0 ? {tool_calls: toolCalls} : {}),
    };
  }
  return {role: message.role, content};
}

/** Creates the read-only search/read tools backed by Go's scoped knowledge authority. */
export function createKnowledgeTools(
  bridge: KnowledgeBridgeClient,
): AgentTool[] {
  const searchTool: AgentTool = {
    name: 'search',
    label: 'search',
    description: '检索当前资料。按相关性返回可供 read 使用的引用编号。',
    parameters: {
      type: 'object',
      properties: {
        query: {type: 'string'},
      },
      required: ['query'],
    },
    execute: async (_callId, args, signal) => {
      const result = await bridge.call(
        'search',
        args,
        signal ?? AbortSignal.timeout(30_000),
      );
      return {
        content: [{type: 'text', text: JSON.stringify(result)}],
        details: undefined,
      };
    },
  };

  const readTool: AgentTool = {
    name: 'read',
    label: 'read',
    description: '读取 search 返回的引用编号，获得确切原文。',
    parameters: {
      type: 'object',
      properties: {
        ref: {type: 'string'},
      },
      required: ['ref'],
    },
    execute: async (_callId, args, signal) => {
      const result = await bridge.call(
        'read',
        args,
        signal ?? AbortSignal.timeout(30_000),
      );
      return {
        content: [{type: 'text', text: JSON.stringify(result)}],
        details: undefined,
      };
    },
  };

  return [searchTool, readTool];
}

/** Creates a ModelGateway whose per-turn LLM calls are mediated by Go for budget and attempt accounting. */
export function createBridgedModelGateway(
  bridge: KnowledgeBridgeClient,
): ModelGateway {
  const model: Model<Api> = {
    id: 'workspace-model',
    name: 'workspace-model',
    provider: 'go-bridge',
    api: 'go-bridge',
    baseUrl: '',
    reasoning: false,
    input: ['text'],
    contextWindow: 128_000,
    maxTokens: 4096,
    cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0},
  };

  const streamFn: StreamFn = (currentModel, context, options) => {
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = {
      role: 'assistant',
      api: currentModel.api,
      provider: currentModel.provider,
      model: currentModel.id,
      timestamp: Date.now(),
      stopReason: 'stop',
      content: [],
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0},
      },
    };

    const run = async () => {
      stream.push({type: 'start', partial: {...message, content: []}});
      try {
        const definitions = getCurrentTools(context.messages).map(
          ({name, description, parameters}: Tool) => ({
            type: 'function',
            function: {name, description, parameters},
          }),
        );
        const rawReply = await bridge.call(
          'model',
          {
            messages: context.messages.map(toBridgedMessage),
            tools: definitions,
          },
          options?.signal ?? AbortSignal.timeout(60_000),
        );
        const reply = bridgedModelReply.parse(rawReply);
        if (
          reply.finishReason !== 'stop' &&
          reply.finishReason !== 'tool_calls'
        ) {
          throw new Error('Incomplete model response');
        }
        if (reply.content) {
          message.content.push({type: 'text', text: reply.content});
        }
        for (const call of reply.toolCalls ?? []) {
          const parsedArgs = toolArguments.safeParse(
            JSON.parse(call.function.arguments),
          );
          if (!parsedArgs.success) {
            throw new Error('Invalid model tool call');
          }
          message.content.push({
            type: 'toolCall',
            id: call.id,
            name: call.function.name,
            arguments: parsedArgs.data,
          });
        }
        message.stopReason =
          reply.finishReason === 'tool_calls' ? 'toolUse' : 'stop';
        const input = reply.promptTokens ?? 0;
        const output = reply.completionTokens ?? 0;
        message.usage = {
          ...message.usage,
          input,
          output,
          totalTokens: input + output,
        };
        stream.push({type: 'done', reason: message.stopReason, message});
      } catch (error: unknown) {
        const aborted = Boolean(options?.signal?.aborted);
        message.stopReason = aborted ? 'aborted' : 'error';
        message.errorMessage = aborted
          ? 'aborted'
          : error instanceof Error
            ? error.message
            : 'bridge_error';
        stream.push({
          type: 'error',
          reason: message.stopReason,
          error: message,
        });
      } finally {
        stream.end();
      }
    };

    void run();
    return stream;
  };

  return {model, streamFn};
}
