import {Module} from '@nestjs/common';
import {InfraModule} from '../infra/infra.module.js';
import {MemoryService} from './memory.service.js';

@Module({
  imports: [InfraModule],
  providers: [MemoryService],
  exports: [MemoryService],
})
export class MemoryModule {}
