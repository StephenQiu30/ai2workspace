import {Inject, Injectable} from '@nestjs/common';
import type {OnModuleDestroy} from '@nestjs/common';
import type {AgentEvent, AgentTool} from '@earendil-works/pi-agent-core';
import type {Message} from '@earendil-works/pi-ai';
import {assistantRole} from '../agents/assistant.js';
import {CapabilitiesService} from '../capabilities/capabilities.service.js';
import {
  createToolPolicyGuard,
  ToolRegistry,
} from '../capabilities/tool_registry.js';
import type {ToolApprovalHandler} from '../capabilities/tool_registry.js';
import {createModelGateway} from '../gateway/model_gateway.js';
import type {ModelGateway} from '../gateway/model_gateway.js';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {
  assembleContext,
  createContextTransform,
} from '../memory/context_manager.js';
import {MemoryService} from '../memory/memory.service.js';
import type {MemoryScopeContext, WorkingMemoryState} from '../memory/types.js';
import {
  runDelegatedCoordinator,
  runResearchVerifyWorkflow,
} from '../orchestration/multi_agent_workflow.js';
import type {MultiAgentWorkflowResult} from '../orchestration/multi_agent_workflow.js';
import type {DelegationLimits} from '../orchestration/delegation.js';
import {routeIntent} from '../routing/intent_router.js';
import type {IntentMode, RouteDecision} from '../routing/intent_router.js';
import type {SkillPin} from '../skills/types.js';
import {createMemoryTools} from '../tools/memory_tools.js';
import {createSkillTools} from '../tools/skill_tools.js';
import {runAgentDetailed} from './agent_loop.js';
import type {AgentRunResult} from './agent_loop.js';

export class ModelNotConfiguredError extends Error {}

export interface AgentRunRequest {
  prompt: string;
  sessionId?: string;
  memoryScope?: MemoryScopeContext;
  enableMemory?: boolean;
  allowedSkillIds?: string[];
  forcedMode?: IntentMode;
  tools?: AgentTool[];
  approvalHandler?: ToolApprovalHandler;
  onEvent?: (event: AgentEvent) => void | Promise<void>;
}

export interface AgentServiceRunResult extends AgentRunResult {
  route: RouteDecision;
  pinnedSkills: SkillPin[];
}

export interface MultiAgentRunRequest {
  mode: 'delegated' | 'research_verify';
  prompt: string;
  subQuestions?: string[];
  requireVerification?: boolean;
  limits?: DelegationLimits;
  tools?: AgentTool[];
}

@Injectable()
export class AgentService implements OnModuleDestroy {
  private readonly gateway?: ModelGateway;
  private readonly shutdown = new AbortController();

  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly memory: MemoryService,
    private readonly capabilities: CapabilitiesService,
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
  ): Promise<AgentServiceRunResult> {
    if (!this.gateway) {
      throw new ModelNotConfiguredError('模型网关未配置');
    }
    const deadline = AbortSignal.timeout(this.config.timeoutMs);
    const effectiveSignal = AbortSignal.any([
      signal,
      this.shutdown.signal,
      deadline,
    ]);

    const skillCatalog = this.capabilities.skills.listCatalog(
      request.allowedSkillIds,
    );
    const route = await routeIntent(
      {
        prompt: request.prompt,
        ...(request.forcedMode ? {forcedMode: request.forcedMode} : {}),
        availableSkills: skillCatalog,
        hasExternalTools: this.capabilities.tools.listAll().length > 0,
      },
      {signal: effectiveSignal},
    );

    const workingMemory: WorkingMemoryState = {
      activeSkills: [],
      scratchpad: [],
      evidencePins: [],
    };

    const runRegistry = new ToolRegistry();
    for (const registered of this.capabilities.tools.listAll()) {
      runRegistry.register(registered.tool, registered.policy);
    }
    for (const extraTool of request.tools ?? []) {
      runRegistry.register(extraTool, {
        source: 'builtin',
        riskLevel: 'read',
      });
    }

    const skillSession =
      skillCatalog.length > 0
        ? createSkillTools(
            this.capabilities.skills,
            request.allowedSkillIds,
            workingMemory,
          )
        : undefined;
    if (skillSession) {
      for (const skillTool of skillSession.tools) {
        runRegistry.register(skillTool, {
          source: 'builtin',
          riskLevel: 'read',
          tags: ['skills'],
        });
      }
    }

    let systemPrompt: string = assistantRole.systemPrompt;
    let initialMessages: Message[] = [];
    const memoryActive = Boolean(
      request.memoryScope && request.enableMemory !== false,
    );

    if (memoryActive && request.memoryScope) {
      const prepared = await this.memory.prepareRunContext(
        systemPrompt,
        request.memoryScope,
        request.prompt,
        {
          workingMemory,
          skillCatalog,
          recommendedSkills: route.recommendedSkills,
        },
        effectiveSignal,
      );
      systemPrompt = prepared.systemPrompt;
      initialMessages = prepared.initialMessages;
      for (const memTool of createMemoryTools(
        this.memory.getStore(),
        request.memoryScope,
      )) {
        runRegistry.register(memTool, {
          source: 'builtin',
          riskLevel:
            memTool.name === 'recall_memory' ? 'read' : 'write_reversible',
          requiresApproval: false,
          tags: ['memory'],
        });
      }
    } else if (skillCatalog.length > 0) {
      systemPrompt = assembleContext({
        baseSystemPrompt: systemPrompt,
        skillCatalog,
        recommendedSkills: route.recommendedSkills,
        workingMemory,
      }).systemPrompt;
    }

    const {tools, policies} = runRegistry.resolveForRun();
    const beforeToolCall =
      policies.size > 0
        ? createToolPolicyGuard(policies, request.approvalHandler)
        : undefined;
    const transformContext = createContextTransform({
      contextWindow: this.gateway.model.contextWindow,
      activeSkills: workingMemory.activeSkills,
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
        ...(beforeToolCall ? {beforeToolCall} : {}),
        ...(request.sessionId ? {sessionId: request.sessionId} : {}),
        ...(request.onEvent ? {onEvent: request.onEvent} : {}),
      },
    );

    if (memoryActive && request.memoryScope?.sessionId) {
      await this.memory.recordCompletedTurn(
        request.memoryScope,
        request.prompt,
        result.text,
        workingMemory.evidencePins,
        workingMemory.activeSkills,
        effectiveSignal,
      );
    }

    return {
      ...result,
      route,
      pinnedSkills: skillSession ? Array.from(skillSession.pins.values()) : [],
    };
  }

  async runMultiAgent(
    request: MultiAgentRunRequest,
    signal: AbortSignal,
  ): Promise<MultiAgentWorkflowResult> {
    if (!this.gateway) {
      throw new ModelNotConfiguredError('模型网关未配置');
    }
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
        this.gateway,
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
      this.gateway,
      {
        prompt: request.prompt,
        tools,
        policies,
        ...(request.limits ? {limits: request.limits} : {}),
      },
      effectiveSignal,
    );
  }

  onModuleDestroy(): void {
    this.shutdown.abort();
  }
}
