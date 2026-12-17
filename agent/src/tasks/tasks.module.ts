import {Module} from '@nestjs/common';
import {RunsModule} from '../runs/runs.module.js';
import {StepWorker} from './step.worker.js';

@Module({
  imports: [RunsModule],
  providers: [StepWorker],
})
export class TasksModule {}
