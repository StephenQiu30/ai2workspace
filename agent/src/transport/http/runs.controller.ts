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
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {
  AgentService,
  ModelNotConfiguredError,
} from '../../runtime/agent.service.js';
import {AgentMaxTurnsError} from '../../runtime/agent_loop.js';
import {ServiceTokenGuard} from './service_token.guard.js';

const runRequest = z.strictObject({prompt: z.string().trim().min(1).max(4096)});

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
      return {
        text: await this.agent.run(input.data.prompt, disconnected.signal),
      };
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
}
