import {Inject, Injectable} from '@nestjs/common';
import type {OnModuleDestroy} from '@nestjs/common';
import type {AgentEvent} from '@earendil-works/pi-agent-core';
import {createModelGateway} from '../gateway/model_gateway.js';
import type {ModelGateway} from '../gateway/model_gateway.js';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {runAgentDetailed} from './agent_loop.js';
import type {AgentRunResult} from './agent_loop.js';

export class ModelNotConfiguredError extends Error {}

export interface AgentRunRequest {
  prompt: string;
  sessionId?: string;
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

@Injectable()
export class AgentService implements OnModuleDestroy {
  private readonly gateway?: ModelGateway;
  private readonly shutdown = new AbortController();

  constructor(@Inject(agentConfig.KEY) private readonly config: AgentConfig) {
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
    return runAgentDetailed(
      this.gateway,
      request.prompt,
      AbortSignal.any([signal, this.shutdown.signal, deadline]),
      {
        maxTurns: this.config.maxTurns,
        gracefulWindDown: true,
        ...(request.sessionId ? {sessionId: request.sessionId} : {}),
        ...(request.onEvent ? {onEvent: request.onEvent} : {}),
      },
    );
  }

  onModuleDestroy(): void {
    this.shutdown.abort();
  }
}
