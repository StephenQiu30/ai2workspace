import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {ServiceTokenGuard} from '../common/guards/service_token.guard.js';
import {ModelNotConfiguredError} from '../core/llm/model_gateway.service.js';
import {MultiAgentService} from './multi_agent.service.js';

const multiAgentRequest = z.strictObject({
  mode: z.enum(['delegated', 'research_verify']).default('research_verify'),
  prompt: z.string().trim().min(1).max(4096),
  subQuestions: z.array(z.string().trim().min(1).max(1024)).max(6).optional(),
  requireVerification: z.boolean().optional(),
  limits: z
    .strictObject({
      maxDepth: z.number().int().min(1).max(2).optional(),
      maxSubagents: z.number().int().min(1).max(10).optional(),
      maxConcurrency: z.number().int().min(1).max(5).optional(),
      maxTotalTurns: z.number().int().min(1).max(40).optional(),
      timeoutMs: z.number().int().min(1000).max(180_000).optional(),
    })
    .optional(),
});

@Controller('internal/multi-agent/runs')
@UseGuards(ServiceTokenGuard)
export class MultiAgentController {
  constructor(private readonly multiAgent: MultiAgentService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async run(
    @Body() body: unknown,
    @Res({passthrough: true}) reply: FastifyReply,
  ) {
    const parsed = multiAgentRequest.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({error: '多智能体运行参数无效'});
    }
    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    reply.raw.once('close', onClose);
    if (reply.raw.destroyed) {
      disconnected.abort();
    }
    try {
      return await this.multiAgent.run(
        {
          mode: parsed.data.mode,
          prompt: parsed.data.prompt,
          ...(parsed.data.subQuestions
            ? {subQuestions: parsed.data.subQuestions}
            : {}),
          ...(parsed.data.requireVerification !== undefined
            ? {requireVerification: parsed.data.requireVerification}
            : {}),
          ...(parsed.data.limits ? {limits: parsed.data.limits} : {}),
        },
        disconnected.signal,
      );
    } catch (error) {
      if (error instanceof ModelNotConfiguredError) {
        throw new ServiceUnavailableException({error: error.message});
      }
      throw error;
    } finally {
      reply.raw.off('close', onClose);
    }
  }
}
