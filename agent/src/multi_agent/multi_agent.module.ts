import {Module} from '@nestjs/common';
import {CapabilitiesModule} from '../capabilities/capabilities.module.js';
import {MultiAgentController} from './multi_agent.controller.js';
import {MultiAgentService} from './multi_agent.service.js';

@Module({
  imports: [CapabilitiesModule],
  controllers: [MultiAgentController],
  providers: [MultiAgentService],
  exports: [MultiAgentService],
})
export class MultiAgentModule {}
