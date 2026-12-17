import {Module} from '@nestjs/common';
import {KnowledgeRunsController} from './knowledge_runs.controller.js';
import {KnowledgeRunsService} from './knowledge_runs.service.js';

@Module({
  controllers: [KnowledgeRunsController],
  providers: [KnowledgeRunsService],
  exports: [KnowledgeRunsService],
})
export class KnowledgeModule {}
