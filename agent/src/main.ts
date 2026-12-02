import {NestFactory} from '@nestjs/core';
import type {NestFastifyApplication} from '@nestjs/platform-fastify';
import {AppModule} from './app.module.js';
import {agentConfig} from './infra/config.js';
import type {AgentConfig} from './infra/config.js';
import {createHttpAdapter} from './transport/http/adapter.js';

const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  createHttpAdapter(),
);
app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
const {port, host} = app.get<AgentConfig>(agentConfig.KEY);
try {
  await app.listen(port, host);
} catch (error) {
  await app.close();
  throw error;
}
