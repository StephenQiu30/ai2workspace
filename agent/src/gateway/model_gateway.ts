import {createOpenAICompatible} from '@ai-sdk/openai-compatible';
import type {StreamFn} from '@earendil-works/pi-agent-core';
import type {
  Api,
  AssistantMessage,
  Message,
  Model,
} from '@earendil-works/pi-ai';
import {createAssistantMessageEventStream} from '@earendil-works/pi-ai/utils/event-stream';
import {contentText} from '@earendil-works/pi-ai/utils/text';
import {
  getCurrentSystemPrompt,
  getCurrentTools,
} from '@earendil-works/pi-ai/utils/transcript';
import {createGateway, generateText, jsonSchema, tool} from 'ai';
import type {AssistantContent, ModelMessage} from 'ai';
import {z} from 'zod';

export interface GatewayConfig {
  apiKey: string;
  modelId: string;
  baseUrl?: string;
}

export interface ModelGateway {
  model: Model<Api>;
  streamFn: StreamFn;
}

const toolArguments = z.record(z.string(), z.json());

function toModelMessages(messages: Message[]): ModelMessage[] {
  const result: ModelMessage[] = [];
  for (const message of messages) {
    switch (message.role) {
      case 'system':
        break; // Pi resolves the full system prompt separately.
      case 'user':
        result.push({role: 'user', content: contentText(message.content)});
        break;
      case 'assistant': {
        const content: AssistantContent = [];
        for (const part of message.content) {
          if (part.type === 'text') {
            content.push({type: 'text', text: part.text});
          }
          if (part.type === 'toolCall') {
            content.push({
              type: 'tool-call',
              toolCallId: part.id,
              toolName: part.name,
              input: part.arguments,
            });
          }
        }
        result.push({role: 'assistant', content});
        break;
      }
      case 'toolResult':
        result.push({
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: message.toolCallId,
              toolName: message.toolName,
              output: {
                type: message.isError ? 'error-text' : 'text',
                value: contentText(message.content),
              },
            },
          ],
        });
        break;
    }
  }
  return result;
}

/** Makes one model request per Pi turn. Only Pi receives executable tools. */
export function createModelGateway(config: GatewayConfig): ModelGateway {
  const provider = config.baseUrl
    ? createOpenAICompatible({
        name: 'ai2workspace',
        baseURL: config.baseUrl,
        apiKey: config.apiKey,
      })
    : createGateway({apiKey: config.apiKey});
  const languageModel = provider(config.modelId);
  const model: Model<Api> = {
    api: 'vercel-ai-sdk',
    provider: languageModel.provider,
    id: config.modelId,
    name: config.modelId,
    baseUrl: config.baseUrl ?? '',
    input: ['text'],
    reasoning: false,
    // Local execution limits. Pricing and settlement belong to the Go service.
    contextWindow: 8192,
    maxTokens: 1024,
    cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0},
  };
  const streamFn: StreamFn = async (model, context, options) => {
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = {
      role: 'assistant',
      api: model.api,
      provider: model.provider,
      model: model.id,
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
    stream.push({type: 'start', partial: {...message, content: []}});
    try {
      const tools = Object.fromEntries(
        getCurrentTools(context.messages).map(
          ({name, description, parameters}) => [
            name,
            tool({description, inputSchema: jsonSchema(parameters)}),
          ],
        ),
      );
      const response = await generateText({
        model: languageModel,
        system: getCurrentSystemPrompt(context.messages),
        messages: toModelMessages(context.messages),
        tools,
        maxRetries: 0,
        maxOutputTokens: model.maxTokens,
        abortSignal: options?.signal,
      });
      if (
        response.finishReason !== 'stop' &&
        response.finishReason !== 'tool-calls'
      ) {
        throw new Error('Incomplete model response');
      }
      for (const part of response.content) {
        if (part.type === 'text') {
          message.content.push({type: 'text', text: part.text});
        }
        if (part.type === 'tool-call') {
          if (!Object.hasOwn(tools, part.toolName) || part.invalid) {
            throw new Error('Invalid model tool call');
          }
          message.content.push({
            type: 'toolCall',
            id: part.toolCallId,
            name: part.toolName,
            arguments: toolArguments.parse(part.input),
          });
        }
      }
      message.stopReason =
        response.finishReason === 'tool-calls' ? 'toolUse' : 'stop';
      if (
        (message.stopReason === 'toolUse') !==
        message.content.some((part) => part.type === 'toolCall')
      ) {
        throw new Error('Inconsistent model tool calls');
      }
      const usage = response.usage;
      const cacheRead = usage.inputTokenDetails.cacheReadTokens ?? 0;
      const cacheWrite = usage.inputTokenDetails.cacheWriteTokens ?? 0;
      message.usage = {
        ...message.usage,
        cacheRead,
        cacheWrite,
        input: Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite),
        output: usage.outputTokens ?? 0,
        totalTokens:
          usage.totalTokens ??
          (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
      };
      message.responseId = response.response.id;
      stream.push({type: 'done', reason: message.stopReason, message});
    } catch {
      message.stopReason = options?.signal?.aborted ? 'aborted' : 'error';
      message.errorMessage = '模型调用未完成';
      stream.push({type: 'error', reason: message.stopReason, error: message});
    }
    return stream;
  };
  return {model, streamFn};
}
