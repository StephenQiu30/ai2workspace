import {Controller, Get, ServiceUnavailableException} from '@nestjs/common';
import {KafkaProbe} from '../core/messaging/kafka.probe.js';

@Controller()
export class HealthController {
  constructor(private readonly kafka: KafkaProbe) {}

  @Get('health')
  health() {
    return {status: 'ok'};
  }

  @Get('ready')
  async ready() {
    try {
      await this.kafka.check();
    } catch {
      throw new ServiceUnavailableException({error: 'Kafka 连接不可用'});
    }
    return {status: 'ready'};
  }
}
