import {Inject, Injectable} from '@nestjs/common';
import {agentConfig} from '../config/agent.config.js';
import type {AgentConfig} from '../config/agent.config.js';
import {createModelGateway} from './model_gateway.js';
import type {ModelGateway} from './model_gateway.js';

export class ModelNotConfiguredError extends Error {
  constructor(message = '模型网关未配置') {
    super(message);
    this.name = 'ModelNotConfiguredError';
  }
}

/** Injectable provider owning the configured Vercel AI Gateway model adapter. */
@Injectable()
export class ModelGatewayService {
  private readonly gateway?: ModelGateway;

  constructor(@Inject(agentConfig.KEY) config: AgentConfig) {
    if (config.gateway) {
      this.gateway = createModelGateway(config.gateway);
    }
  }

  getGatewayOrThrow(): ModelGateway {
    if (!this.gateway) {
      throw new ModelNotConfiguredError();
    }
    return this.gateway;
  }

  isConfigured(): boolean {
    return this.gateway !== undefined;
  }
}
