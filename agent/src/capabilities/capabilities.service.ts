import {Inject, Injectable, Logger} from '@nestjs/common';
import type {OnModuleInit} from '@nestjs/common';
import {agentConfig} from '../core/config/agent.config.js';
import type {AgentConfig} from '../core/config/agent.config.js';
import {McpClientManager} from './mcp/mcp_manager.js';
import {loadRuntimeSkillsFromDirectory} from './skills/skill_loader.js';
import {InMemorySkillRegistry} from './skills/skill_registry.js';
import {ToolRegistry} from './tools/tool_registry.js';

@Injectable()
export class CapabilitiesService implements OnModuleInit {
  private readonly logger = new Logger(CapabilitiesService.name);

  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    readonly skills: InMemorySkillRegistry,
    readonly tools: ToolRegistry,
    readonly mcp: McpClientManager,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.config.skills) {
      return;
    }
    const {dir, enabledIds} = this.config.skills;
    const loaded = await loadRuntimeSkillsFromDirectory(
      dir,
      new Set(enabledIds),
    );
    for (const pkg of loaded) {
      this.skills.register(pkg);
    }
    if (loaded.length > 0) {
      this.logger.log(
        `Loaded ${loaded.length} audited runtime skill(s): ${loaded.map((s) => s.versionId).join(', ')}`,
      );
    }
  }
}
