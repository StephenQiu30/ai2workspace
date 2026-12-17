import {Inject, Injectable} from '@nestjs/common';
import {agentConfig} from '../core/config/agent.config.js';
import type {AgentConfig} from '../core/config/agent.config.js';
import {ShutdownService} from '../core/lifecycle/shutdown.service.js';
import {runAgentDetailed} from '../core/llm/agent_loop.js';
import {createKnowledgeBridgeClient} from './knowledge_bridge.client.js';
import {knowledgeQaRole} from './knowledge_qa.role.js';
import {
  createBridgedModelGateway,
  createKnowledgeTools,
} from './knowledge.tools.js';

export class InvalidCallbackOriginError extends Error {
  constructor() {
    super('回调地址超出允许的后端来源');
    this.name = 'InvalidCallbackOriginError';
  }
}

export interface KnowledgeRunInput {
  runId: string;
  prompt: string;
  callbackUrl: string;
  callbackToken: string;
}

export interface KnowledgeRunOutcome {
  answer: string;
  turns: number;
  toolCalls: number;
}

/** Executes grounded knowledge Q&A loops via Go's scoped callback bridge. */
@Injectable()
export class KnowledgeRunsService {
  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly shutdown: ShutdownService,
  ) {}

  async run(
    input: KnowledgeRunInput,
    signal: AbortSignal,
  ): Promise<KnowledgeRunOutcome> {
    const callbackUrl = new URL(input.callbackUrl);
    if (
      this.config.tasks?.origin &&
      callbackUrl.origin !== this.config.tasks.origin.origin
    ) {
      throw new InvalidCallbackOriginError();
    }

    const bridge = createKnowledgeBridgeClient(
      callbackUrl,
      input.callbackToken,
    );
    const gateway = createBridgedModelGateway(bridge);
    const tools = createKnowledgeTools(bridge);
    const deadline = AbortSignal.timeout(knowledgeQaRole.timeoutMs);

    const result = await runAgentDetailed(
      gateway,
      input.prompt,
      AbortSignal.any([signal, this.shutdown.signal, deadline]),
      {
        systemPrompt: knowledgeQaRole.systemPrompt,
        tools,
        toolExecution: 'sequential',
        maxTurns: knowledgeQaRole.maxTurns,
        sessionId: input.runId,
      },
    );
    return {
      answer: result.text,
      turns: result.turns,
      toolCalls: result.toolCalls,
    };
  }
}
