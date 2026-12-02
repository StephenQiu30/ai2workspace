import type {NestFastifyApplication} from '@nestjs/platform-fastify';
import {Test} from '@nestjs/testing';
import {AppModule} from '#agent/app.module';
import {agentConfig, loadConfig} from '#agent/infra/config';
import type {AgentConfig} from '#agent/infra/config';
import {KafkaProbe} from '#agent/infra/kafka';
import {createHttpAdapter} from '#agent/transport/http/adapter';

export async function createTestApp(
  config: Partial<AgentConfig>,
  probe?: Pick<KafkaProbe, 'check'>,
) {
  const builder = Test.createTestingModule({imports: [AppModule]})
    .overrideProvider(agentConfig.KEY)
    .useValue({...loadConfig({}), ...config});
  if (probe) {
    builder.overrideProvider(KafkaProbe).useValue(probe);
  }
  const module = await builder.compile();
  const app =
    module.createNestApplication<NestFastifyApplication>(createHttpAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
