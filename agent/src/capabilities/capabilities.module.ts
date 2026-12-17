import {Module} from '@nestjs/common';
import {CapabilitiesService} from './capabilities.service.js';
import {McpClientManager} from './mcp/mcp_manager.js';
import {InMemorySkillRegistry} from './skills/skill_registry.js';
import {ToolRegistry} from './tools/tool_registry.js';

@Module({
  providers: [
    {
      provide: InMemorySkillRegistry,
      useFactory: () => new InMemorySkillRegistry(),
    },
    {provide: ToolRegistry, useFactory: () => new ToolRegistry()},
    {provide: McpClientManager, useFactory: () => new McpClientManager()},
    CapabilitiesService,
  ],
  exports: [
    InMemorySkillRegistry,
    ToolRegistry,
    McpClientManager,
    CapabilitiesService,
  ],
})
export class CapabilitiesModule {}
