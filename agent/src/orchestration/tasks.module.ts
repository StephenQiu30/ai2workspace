import {Module} from '@nestjs/common';
import {InfraModule} from '../infra/infra.module.js';
import {RuntimeModule} from '../runtime/runtime.module.js';
import {StepWorker} from './step_worker.js';

@Module({
  imports: [InfraModule, RuntimeModule],
  providers: [StepWorker],
})
export class TasksModule {}
