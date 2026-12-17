import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  GatewayTimeoutException,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {knowledgeQaRole} from '../../agents/knowledge_qa.js';
import {agentConfig} from '../../infra/config.js';
import type {AgentConfig} from '../../infra/config.js';
import {createKnowledgeBridgeClient} from '../../integrations/knowledge_bridge.js';
import {AgentService} from '../../runtime/agent.service.js';
import {
  AgentMaxTurnsError,
  runAgentDetailed,
} from '../../runtime/agent_loop.js';
import {
  createBridgedModelGateway,
  createKnowledgeTools,
} from '../../tools/knowledge_tools.js';
import {ServiceTokenGuard} from './service_token.guard.js';

const knowledgeRunRequest = z.strictObject({
  runId: z.string().trim().min(1).max(128),
  prompt: z.string().trim().min(1).max(16_384),
  callbackUrl: z.url({protocol: /^https?$/}),
  callbackToken: z.string().trim().min(1).max(256),
});

@Controller('internal/knowledge-runs')
@UseGuards(ServiceTokenGuard)
export class KnowledgeRunsController {
  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly agent: AgentService,
  ) {}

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
    const callbackUrl = new URL(input.data.callbackUrl);
    if (
      this.config.tasks?.origin &&
      callbackUrl.origin !== this.config.tasks.origin.origin
    ) {
      throw new BadRequestException({error: '回调地址超出允许的后端来源'});
    }

    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    reply.raw.once('close', onClose);
    if (reply.raw.destroyed) {
      disconnected.abort();
    }

    const bridge = createKnowledgeBridgeClient(
      callbackUrl,
      input.data.callbackToken,
    );
    const gateway = createBridgedModelGateway(bridge);
    const tools = createKnowledgeTools(bridge);
    const deadline = AbortSignal.timeout(knowledgeQaRole.timeoutMs);

    try {
      const result = await runAgentDetailed(
        gateway,
        input.data.prompt,
        AbortSignal.any([
          disconnected.signal,
          this.agent.getShutdownSignal(),
          deadline,
        ]),
        {
          systemPrompt: knowledgeQaRole.systemPrompt,
          tools,
          toolExecution: 'sequential',
          maxTurns: knowledgeQaRole.maxTurns,
          sessionId: input.data.runId,
        },
      );
      return {
        answer: result.text,
        turns: result.turns,
        toolCalls: result.toolCalls,
      };
    } catch (error) {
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
