import {Inject, Injectable} from '@nestjs/common';
import type {AgentEvent, AgentTool} from '@earendil-works/pi-agent-core';
import type {Message} from '@earendil-works/pi-ai';
import {CapabilitiesService} from '../capabilities/capabilities.service.js';
import {createSkillTools} from '../capabilities/skills/skill.tools.js';
import type {SkillPin} from '../capabilities/skills/types.js';
import {
  createToolPolicyGuard,
  ToolRegistry,
} from '../capabilities/tools/tool_registry.js';
import type {ToolApprovalHandler} from '../capabilities/tools/tool_registry.js';
import {agentConfig} from '../core/config/agent.config.js';
import type {AgentConfig} from '../core/config/agent.config.js';
import {ShutdownService} from '../core/lifecycle/shutdown.service.js';
import {runAgentDetailed} from '../core/llm/agent_loop.js';
import type {AgentRunResult} from '../core/llm/agent_loop.js';
import {ModelGatewayService} from '../core/llm/model_gateway.service.js';
import {
  assembleContext,
  createContextTransform,
} from '../memory/context_manager.js';
import {MemoryService} from '../memory/memory.service.js';
import {createMemoryTools} from '../memory/memory.tools.js';
import type {MemoryScopeContext, WorkingMemoryState} from '../memory/types.js';
import type {IntentMode, RouteDecision} from '../routing/intent_router.js';
import {IntentRouterService} from '../routing/intent_router.service.js';
import {assistantRole} from './assistant.role.js';

export interface RunAgentRequest {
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

export interface RunAgentOutcome extends AgentRunResult {
  route: RouteDecision;
  pinnedSkills: SkillPin[];
}

/** Coordinates single-agent runs with routing, memory, skills, tool policies, and Pi loop. */
@Injectable()
export class RunsService {
  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly gatewayService: ModelGatewayService,
    private readonly shutdown: ShutdownService,
    private readonly router: IntentRouterService,
    private readonly memory: MemoryService,
    private readonly capabilities: CapabilitiesService,
  ) {}

  async runText(prompt: string, signal: AbortSignal): Promise<string> {
    const result = await this.run({prompt}, signal);
    return result.text;
  }

  async run(
    request: RunAgentRequest,
    signal: AbortSignal,
  ): Promise<RunAgentOutcome> {
    const gateway = this.gatewayService.getGatewayOrThrow();
    const deadline = AbortSignal.timeout(this.config.timeoutMs);
    const effectiveSignal = AbortSignal.any([
      signal,
      this.shutdown.signal,
      deadline,
    ]);

    const skillCatalog = this.capabilities.skills.listCatalog(
      request.allowedSkillIds,
    );
    const route = await this.router.route(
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
      runRegistry.register(extraTool, {source: 'builtin', riskLevel: 'read'});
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
      contextWindow: gateway.model.contextWindow,
      activeSkills: workingMemory.activeSkills,
    });

    const result = await runAgentDetailed(
      gateway,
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
}
