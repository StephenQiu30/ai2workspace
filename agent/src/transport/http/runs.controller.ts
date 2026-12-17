import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  GatewayTimeoutException,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type {AgentEvent} from '@earendil-works/pi-agent-core';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {
  AgentService,
  ModelNotConfiguredError,
} from '../../runtime/agent.service.js';
import {AgentMaxTurnsError} from '../../runtime/agent_loop.js';
import {ServiceTokenGuard} from './service_token.guard.js';

const runRequest = z.strictObject({
  prompt: z.string().trim().min(1).max(4096),
  sessionId: z.string().trim().min(1).max(128).optional(),
});

function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function toPublicStreamEvent(
  event: AgentEvent,
): {event: string; data: unknown} | undefined {
  switch (event.type) {
    case 'turn_start':
      return {event: 'turn_start', data: {}};
    case 'message_update':
      // Never stream raw private CoT (thinking_*) to clients.
      if (event.assistantMessageEvent.type === 'text_delta') {
        return {
          event: 'text_delta',
          data: {delta: event.assistantMessageEvent.delta},
        };
      }
      return undefined;
    case 'tool_execution_start':
      return {
        event: 'tool_start',
        data: {toolCallId: event.toolCallId, toolName: event.toolName},
      };
    case 'tool_execution_end':
      return {
        event: 'tool_end',
        data: {
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          isError: event.isError,
        },
      };
    default:
      return undefined;
  }
}

@Controller('internal/runs')
@UseGuards(ServiceTokenGuard)
export class RunsController {
  constructor(private readonly agent: AgentService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async run(
    @Body() body: unknown,
    @Res({passthrough: true}) reply: FastifyReply,
  ) {
    const input = runRequest.safeParse(body);
    if (!input.success) {
      throw new BadRequestException({
        error: '请输入 1 至 4096 个字符的 prompt',
      });
    }
    // The request body is already read. Its response can still disconnect mid-run.
    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    reply.raw.once('close', onClose);
    if (reply.raw.destroyed) {
      disconnected.abort();
    }
    try {
      const result = await this.agent.runDetailed(
        {
          prompt: input.data.prompt,
          ...(input.data.sessionId ? {sessionId: input.data.sessionId} : {}),
        },
        disconnected.signal,
      );
      return {text: result.text};
    } catch (error) {
      if (error instanceof ModelNotConfiguredError) {
        throw new ServiceUnavailableException({error: error.message});
      }
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new GatewayTimeoutException({error: '智能体运行超时'});
      }
      if (error instanceof AgentMaxTurnsError) {
        throw new BadGatewayException({error: error.message});
      }
      throw new BadGatewayException({error: '智能体未取得完整回复'});
    } finally {
      reply.raw.off('close', onClose);
    }
  }

  @Post('stream')
  async stream(@Body() body: unknown, @Res() reply: FastifyReply) {
    const input = runRequest.safeParse(body);
    if (!input.success) {
      throw new BadRequestException({
        error: '请输入 1 至 4096 个字符的 prompt',
      });
    }
    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    reply.raw.once('close', onClose);
    if (reply.raw.destroyed) {
      disconnected.abort();
    }

    reply.hijack();
    reply.raw.writeHead(HttpStatus.OK, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    });

    const writeEvent = (event: string, data: unknown) => {
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.raw.write(formatSseEvent(event, data));
      }
    };

    try {
      const result = await this.agent.runDetailed(
        {
          prompt: input.data.prompt,
          ...(input.data.sessionId ? {sessionId: input.data.sessionId} : {}),
          onEvent: (event) => {
            const mapped = toPublicStreamEvent(event);
            if (mapped) {
              writeEvent(mapped.event, mapped.data);
            }
          },
        },
        disconnected.signal,
      );
      writeEvent('done', {
        text: result.text,
        turns: result.turns,
        toolCalls: result.toolCalls,
      });
    } catch (error) {
      if (!disconnected.signal.aborted) {
        const message =
          error instanceof ModelNotConfiguredError
            ? error.message
            : error instanceof DOMException && error.name === 'TimeoutError'
              ? '智能体运行超时'
              : error instanceof AgentMaxTurnsError
                ? error.message
                : '智能体未取得完整回复';
        writeEvent('error', {error: message});
      }
    } finally {
      reply.raw.off('close', onClose);
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  }
}
