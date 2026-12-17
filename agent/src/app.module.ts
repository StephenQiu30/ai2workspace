import {Module} from '@nestjs/common';
import {CapabilitiesModule} from './capabilities/capabilities.module.js';
import {InfraModule} from './infra/infra.module.js';
import {MemoryModule} from './memory/memory.module.js';
import {TasksModule} from './orchestration/tasks.module.js';
import {RuntimeModule} from './runtime/runtime.module.js';
import {HealthController} from './transport/http/health.controller.js';
import {KnowledgeRunsController} from './transport/http/knowledge_runs.controller.js';
import {MemoryController} from './transport/http/memory.controller.js';
import {MultiAgentController} from './transport/http/multi_agent.controller.js';
import {RunsController} from './transport/http/runs.controller.js';
import {ServiceTokenGuard} from './transport/http/service_token.guard.js';

@Module({
  imports: [
    InfraModule,
    MemoryModule,
    CapabilitiesModule,
    RuntimeModule,
    TasksModule,
  ],
  controllers: [
    HealthController,
    RunsController,
    KnowledgeRunsController,
    MemoryController,
    MultiAgentController,
  ],
  providers: [ServiceTokenGuard],
})
export class AppModule {}
