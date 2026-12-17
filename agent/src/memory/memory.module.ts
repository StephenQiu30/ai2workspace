import {Module} from '@nestjs/common';
import {agentConfig} from '../core/config/agent.config.js';
import type {AgentConfig} from '../core/config/agent.config.js';
import {MemoryController} from './memory.controller.js';
import {MEMORY_STORE, MemoryService} from './memory.service.js';
import {GoMemoryStore} from './stores/go_memory.store.js';
import {InMemoryMemoryStore} from './stores/in_memory.store.js';

@Module({
  controllers: [MemoryController],
  providers: [
    {
      provide: MEMORY_STORE,
      inject: [agentConfig.KEY],
      useFactory: (config: AgentConfig) =>
        config.memoryBackend
          ? new GoMemoryStore(
              config.memoryBackend.origin,
              config.memoryBackend.token,
            )
          : new InMemoryMemoryStore(),
    },
    MemoryService,
  ],
  exports: [MEMORY_STORE, MemoryService],
})
export class MemoryModule {}
