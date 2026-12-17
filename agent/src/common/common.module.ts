import {Global, Module} from '@nestjs/common';
import {ServiceTokenGuard} from './guards/service_token.guard.js';

@Global()
@Module({
  providers: [ServiceTokenGuard],
  exports: [ServiceTokenGuard],
})
export class CommonModule {}
