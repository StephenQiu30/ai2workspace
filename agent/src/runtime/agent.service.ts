import {Inject, Injectable} from '@nestjs/common';
import type {OnModuleDestroy} from '@nestjs/common';
import type {AgentEvent, AgentTool} from '@earendil-works/pi-agent-core';
import type {Message} from '@earendil-works/pi-ai';
import {assistantRole} from '../agents/assistant.js';
import {createModelGateway} from '../gateway/model_gateway.js';
import type {ModelGateway} from '../gateway/model_gateway.js';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {createContextTransform} from '../memory/context_manager.js';
import {MemoryService} from '../memory/memory.service.js';
import type {MemoryScopeContext} from '../memory/types.js';
import {createMemoryTools} from '../tools/memory_tools.js';
import {runAgentDetailed} from './agent_loop.js';
import type {AgentRunResult} from './agent_loop.js';

export class ModelNotConfiguredError extends Error {}

export interface AgentRunRequest {
  prompt: string;
  sessionId?: string;
  memoryScope?: MemoryScopeContext;
  enableMemory?: boolean;
  tools?: AgentTool[];
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

@Injectable()
export class AgentService implements OnModuleDestroy {
  private readonly gateway?: ModelGateway;
  private readonly shutdown = new AbortController();

  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly memory: MemoryService,
  ) {
    if (config.gateway) {
      this.gateway = createModelGateway(config.gateway);
    }
  }

  getShutdownSignal(): AbortSignal {
    return this.shutdown.signal;
  }

  getDefaultTimeoutMs(): number {
    return this.config.timeoutMs;
  }

  async run(prompt: string, signal: AbortSignal): Promise<string> {
    const result = await this.runDetailed({prompt}, signal);
    return result.text;
  }

  async runDetailed(
    request: AgentRunRequest,
    signal: AbortSignal,
  ): Promise<AgentRunResult> {
    if (!this.gateway) {
      throw new ModelNotConfiguredError('模型网关未配置');
    }
    const deadline = AbortSignal.timeout(this.config.timeoutMs);
    const effectiveSignal = AbortSignal.any([
      signal,
      this.shutdown.signal,
      deadline,
    ]);

    let systemPrompt: string = assistantRole.systemPrompt;
    let initialMessages: Message[] = [];
    const tools: AgentTool[] = [...(request.tools ?? [])];
    const memoryActive = Boolean(
      request.memoryScope && request.enableMemory !== false,
    );

    if (memoryActive && request.memoryScope) {
      const prepared = await this.memory.prepareRunContext(
        systemPrompt,
        request.memoryScope,
        request.prompt,
        undefined,
        effectiveSignal,
      );
      systemPrompt = prepared.systemPrompt;
      initialMessages = prepared.initialMessages;
      tools.push(
        ...createMemoryTools(this.memory.getStore(), request.memoryScope),
      );
    }

    const transformContext = createContextTransform({
      contextWindow: this.gateway.model.contextWindow,
    });

    const result = await runAgentDetailed(
      this.gateway,
      request.prompt,
      effectiveSignal,
      {
        systemPrompt,
        initialMessages,
        tools,
        maxTurns: this.config.maxTurns,
        gracefulWindDown: true,
        transformContext,
        ...(request.sessionId ? {sessionId: request.sessionId} : {}),
        ...(request.onEvent ? {onEvent: request.onEvent} : {}),
      },
    );

    if (memoryActive && request.memoryScope?.sessionId) {
      await this.memory.recordCompletedTurn(
        request.memoryScope,
        request.prompt,
        result.text,
        [],
        [],
        effectiveSignal,
      );
    }

    return result;
  }

  onModuleDestroy(): void {
    this.shutdown.abort();
  }
}
