import {Module} from '@nestjs/common';
import {CapabilitiesModule} from './capabilities/capabilities.module.js';
import {CommonModule} from './common/common.module.js';
import {CoreModule} from './core/core.module.js';
import {HealthModule} from './health/health.module.js';
import {KnowledgeModule} from './knowledge/knowledge.module.js';
import {MemoryModule} from './memory/memory.module.js';
import {MultiAgentModule} from './multi_agent/multi_agent.module.js';
import {RoutingModule} from './routing/routing.module.js';
import {RunsModule} from './runs/runs.module.js';
import {TasksModule} from './tasks/tasks.module.js';

@Module({
  imports: [
    CoreModule,
    CommonModule,
    HealthModule,
    RoutingModule,
    MemoryModule,
    CapabilitiesModule,
    RunsModule,
    KnowledgeModule,
    MultiAgentModule,
    TasksModule,
  ],
})
export class AppModule {}
