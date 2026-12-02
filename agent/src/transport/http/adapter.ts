import {FastifyAdapter} from '@nestjs/platform-fastify';

export function createHttpAdapter(): FastifyAdapter {
  return new FastifyAdapter({bodyLimit: 32 * 1024});
}
