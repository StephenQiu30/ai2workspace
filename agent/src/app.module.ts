import {Module} from '@nestjs/common';
import {InfraModule} from './infra/infra.module.js';
import {TasksModule} from './orchestration/tasks.module.js';
import {RuntimeModule} from './runtime/runtime.module.js';
import {HealthController} from './transport/http/health.controller.js';
import {KnowledgeRunsController} from './transport/http/knowledge_runs.controller.js';
import {RunsController} from './transport/http/runs.controller.js';
import {ServiceTokenGuard} from './transport/http/service_token.guard.js';

@Module({
  imports: [InfraModule, RuntimeModule, TasksModule],
  controllers: [HealthController, RunsController, KnowledgeRunsController],
  providers: [ServiceTokenGuard],
})
export class AppModule {}
