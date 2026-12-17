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
  UseGuards,
} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {ServiceTokenGuard} from '../common/guards/service_token.guard.js';
import {AgentMaxTurnsError} from '../core/llm/agent_loop.js';
import {
  InvalidCallbackOriginError,
  KnowledgeRunsService,
} from './knowledge_runs.service.js';

const knowledgeRunRequest = z.strictObject({
  runId: z.string().trim().min(1).max(128),
  prompt: z.string().trim().min(1).max(16_384),
  callbackUrl: z.url({protocol: /^https?$/}),
  callbackToken: z.string().trim().min(1).max(256),
});

@Controller('internal/knowledge-runs')
@UseGuards(ServiceTokenGuard)
export class KnowledgeRunsController {
  constructor(private readonly knowledgeRuns: KnowledgeRunsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async run(
    @Body() body: unknown,
    @Res({passthrough: true}) reply: FastifyReply,
  ) {
    const input = knowledgeRunRequest.safeParse(body);
    if (!input.success) {
      throw new BadRequestException({error: '知识问答运行请求无效'});
    }

    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    reply.raw.once('close', onClose);
    if (reply.raw.destroyed) {
      disconnected.abort();
    }

    try {
      return await this.knowledgeRuns.run(input.data, disconnected.signal);
    } catch (error) {
      if (error instanceof InvalidCallbackOriginError) {
        throw new BadRequestException({error: error.message});
      }
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new GatewayTimeoutException({error: '知识问答运行超时'});
      }
      if (error instanceof AgentMaxTurnsError) {
        throw new BadGatewayException({error: error.message});
      }
      throw new BadGatewayException({error: '知识问答运行未完成'});
    } finally {
      reply.raw.off('close', onClose);
    }
  }
}
