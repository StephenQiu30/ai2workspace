import {FastifyAdapter} from '@nestjs/platform-fastify';

export function createHttpAdapter(): FastifyAdapter {
  return new FastifyAdapter({bodyLimit: 64 * 1024});
}
