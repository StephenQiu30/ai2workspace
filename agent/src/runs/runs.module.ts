import {Module} from '@nestjs/common';
import {CapabilitiesModule} from '../capabilities/capabilities.module.js';
import {MemoryModule} from '../memory/memory.module.js';
import {RoutingModule} from '../routing/routing.module.js';
import {RunsController} from './runs.controller.js';
import {RunsService} from './runs.service.js';

@Module({
  imports: [RoutingModule, MemoryModule, CapabilitiesModule],
  controllers: [RunsController],
  providers: [RunsService],
  exports: [RunsService],
})
export class RunsModule {}
