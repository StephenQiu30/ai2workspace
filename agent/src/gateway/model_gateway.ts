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
import {Logger} from '@nestjs/common';
import {createGateway, generateText, jsonSchema, tool} from 'ai';
import type {AssistantContent, ModelMessage} from 'ai';
import {z} from 'zod';

const logger = new Logger('ModelGateway');
const defaultContextWindow = 128_000;
const defaultMaxOutputTokens = 4096;

export interface GatewayConfig {
  apiKey: string;
  modelId: string;
  baseUrl?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface ModelAttemptRecord {
  modelId: string;
  provider: string;
  responseId?: string;
  stopReason: AssistantMessage['stopReason'];
  durationMs: number;
  usageKnown: boolean;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  errorCode?: string;
}

export interface ModelGatewayOptions {
  onAttempt?: (record: ModelAttemptRecord) => void;
}

export interface ModelGateway {
  model: Model<Api>;
  streamFn: StreamFn;
}

const toolArguments = z.record(z.string(), z.json());

function classifyGatewayError(error: unknown, aborted: boolean): string {
  if (aborted) {
    return 'aborted';
  }
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'timeout';
  }
  if (error instanceof Error) {
    if (error.message === 'Invalid model tool call') {
      return 'invalid_tool_call';
    }
    if (error.message === 'Inconsistent model tool calls') {
      return 'inconsistent_tool_calls';
    }
    if (error.message === 'Incomplete model response') {
      return 'incomplete_response';
    }
    if ('statusCode' in error && typeof error.statusCode === 'number') {
      if (error.statusCode === 429) {
        return 'rate_limited';
      }
      if (error.statusCode === 401 || error.statusCode === 403) {
        return 'upstream_auth_failed';
      }
      if (error.statusCode >= 500) {
        return 'upstream_server_error';
      }
      return `upstream_http_${error.statusCode}`;
    }
  }
  return 'upstream_error';
}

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
export function createModelGateway(
  config: GatewayConfig,
  gatewayOptions: ModelGatewayOptions = {},
): ModelGateway {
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
    contextWindow: config.contextWindow ?? defaultContextWindow,
    maxTokens: config.maxOutputTokens ?? defaultMaxOutputTokens,
    cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0},
  };
  const streamFn: StreamFn = async (model, context, options) => {
    const startedAt = performance.now();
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
          const parsedArgs = toolArguments.safeParse(part.input);
          if (!parsedArgs.success) {
            throw new Error('Invalid model tool call');
          }
          message.content.push({
            type: 'toolCall',
            id: part.toolCallId,
            name: part.toolName,
            arguments: parsedArgs.data,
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
      const usageKnown =
        typeof usage.inputTokens === 'number' &&
        typeof usage.outputTokens === 'number';
      const cacheRead = usage.inputTokenDetails.cacheReadTokens ?? 0;
      const cacheWrite = usage.inputTokenDetails.cacheWriteTokens ?? 0;
      const inputTokens = usageKnown
        ? Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite)
        : 0;
      const outputTokens = usageKnown ? (usage.outputTokens ?? 0) : 0;
      const totalTokens = usageKnown
        ? (usage.totalTokens ??
          (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0))
        : 0;
      message.usage = {
        ...message.usage,
        cacheRead,
        cacheWrite,
        input: inputTokens,
        output: outputTokens,
        totalTokens,
      };
      message.responseId = response.response.id;
      gatewayOptions.onAttempt?.({
        modelId: model.id,
        provider: model.provider,
        responseId: message.responseId,
        stopReason: message.stopReason,
        durationMs: Math.round(performance.now() - startedAt),
        usageKnown,
        ...(usageKnown
          ? {
              inputTokens,
              outputTokens,
              cacheReadTokens: cacheRead,
              cacheWriteTokens: cacheWrite,
              totalTokens,
            }
          : {}),
      });
      stream.push({type: 'done', reason: message.stopReason, message});
    } catch (error: unknown) {
      const aborted = Boolean(options?.signal?.aborted);
      const errorCode = classifyGatewayError(error, aborted);
      if (!aborted) {
        logger.warn(
          `Model call failed (${errorCode}) for ${model.provider}/${model.id}`,
        );
      }
      message.stopReason = aborted ? 'aborted' : 'error';
      message.errorMessage = errorCode;
      gatewayOptions.onAttempt?.({
        modelId: model.id,
        provider: model.provider,
        stopReason: message.stopReason,
        durationMs: Math.round(performance.now() - startedAt),
        usageKnown: false,
        errorCode,
      });
      stream.push({type: 'error', reason: message.stopReason, error: message});
    }
    return stream;
  };
  return {model, streamFn};
}
