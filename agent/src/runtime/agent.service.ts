import {Inject, Injectable} from '@nestjs/common';
import type {OnModuleDestroy} from '@nestjs/common';
import {createModelGateway} from '../gateway/model_gateway.js';
import type {ModelGateway} from '../gateway/model_gateway.js';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {runAgent} from './agent_loop.js';

export class ModelNotConfiguredError extends Error {}

@Injectable()
export class AgentService implements OnModuleDestroy {
  private readonly gateway?: ModelGateway;
  private readonly shutdown = new AbortController();

  constructor(@Inject(agentConfig.KEY) private readonly config: AgentConfig) {
    if (config.gateway) {
      this.gateway = createModelGateway(config.gateway);
    }
  }

  async run(prompt: string, signal: AbortSignal): Promise<string> {
    if (!this.gateway) {
      throw new ModelNotConfiguredError('模型网关未配置');
    }
    const deadline = AbortSignal.timeout(this.config.timeoutMs);
    return runAgent(
      this.gateway,
      prompt,
      AbortSignal.any([signal, this.shutdown.signal, deadline]),
      {maxTurns: this.config.maxTurns},
    );
  }

  onModuleDestroy(): void {
    this.shutdown.abort();
  }
}
