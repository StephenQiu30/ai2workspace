import {Module} from '@nestjs/common';
import {InfraModule} from '../infra/infra.module.js';
import {MemoryModule} from '../memory/memory.module.js';
import {AgentService} from './agent.service.js';

@Module({
  imports: [InfraModule, MemoryModule],
  providers: [AgentService],
  exports: [AgentService],
})
export class RuntimeModule {}
