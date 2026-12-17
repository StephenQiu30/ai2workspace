import {Module} from '@nestjs/common';
import {IntentRouterService} from './intent_router.service.js';

@Module({
  providers: [IntentRouterService],
  exports: [IntentRouterService],
})
export class RoutingModule {}
