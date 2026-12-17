import {Inject, Injectable} from '@nestjs/common';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {CapabilitiesService} from '../capabilities/capabilities.service.js';
import {ToolRegistry} from '../capabilities/tools/tool_registry.js';
import {agentConfig} from '../core/config/agent.config.js';
import type {AgentConfig} from '../core/config/agent.config.js';
import {ShutdownService} from '../core/lifecycle/shutdown.service.js';
import {ModelGatewayService} from '../core/llm/model_gateway.service.js';
import type {DelegationLimits} from './delegation.js';
import {
  runDelegatedCoordinator,
  runResearchVerifyWorkflow,
} from './multi_agent.workflow.js';
import type {MultiAgentWorkflowResult} from './multi_agent.workflow.js';

export interface MultiAgentRunRequest {
  mode: 'delegated' | 'research_verify';
  prompt: string;
  subQuestions?: string[];
  requireVerification?: boolean;
  limits?: DelegationLimits;
  tools?: AgentTool[];
}

/** Coordinates bounded multi-agent workflows independently of single-agent runs. */
@Injectable()
export class MultiAgentService {
  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly gatewayService: ModelGatewayService,
    private readonly shutdown: ShutdownService,
    private readonly capabilities: CapabilitiesService,
  ) {}

  async run(
    request: MultiAgentRunRequest,
    signal: AbortSignal,
  ): Promise<MultiAgentWorkflowResult> {
    const gateway = this.gatewayService.getGatewayOrThrow();
    const timeoutMs = request.limits?.timeoutMs ?? this.config.timeoutMs;
    const effectiveSignal = AbortSignal.any([
      signal,
      this.shutdown.signal,
      AbortSignal.timeout(timeoutMs),
    ]);

    const runRegistry = new ToolRegistry();
    for (const registered of this.capabilities.tools.listAll()) {
      runRegistry.register(registered.tool, registered.policy);
    }
    for (const extraTool of request.tools ?? []) {
      runRegistry.register(extraTool, {source: 'builtin', riskLevel: 'read'});
    }
    const {tools, policies} = runRegistry.resolveForRun();

    if (request.mode === 'research_verify') {
      return runResearchVerifyWorkflow(
        gateway,
        {
          question: request.prompt,
          ...(request.subQuestions ? {subQuestions: request.subQuestions} : {}),
          ...(request.requireVerification !== undefined
            ? {requireVerification: request.requireVerification}
            : {}),
          tools,
          policies,
          ...(request.limits ? {limits: request.limits} : {}),
        },
        effectiveSignal,
      );
    }

    return runDelegatedCoordinator(
      gateway,
      {
        prompt: request.prompt,
        tools,
        policies,
        ...(request.limits ? {limits: request.limits} : {}),
      },
      effectiveSignal,
    );
  }
}
