import {Module} from '@nestjs/common';
import {ConfigModule} from '@nestjs/config';
import {agentConfig} from './config.js';
import {KafkaProbe} from './kafka.js';

@Module({
  imports: [ConfigModule.forRoot({load: [agentConfig]})],
  providers: [KafkaProbe],
  exports: [ConfigModule, KafkaProbe],
})
export class InfraModule {}
