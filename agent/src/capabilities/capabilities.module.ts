import {Module} from '@nestjs/common';
import {InfraModule} from '../infra/infra.module.js';
import {CapabilitiesService} from './capabilities.service.js';

@Module({
  imports: [InfraModule],
  providers: [CapabilitiesService],
  exports: [CapabilitiesService],
})
export class CapabilitiesModule {}
