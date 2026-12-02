import {setTimeout as delay} from 'node:timers/promises';
import {Inject, Injectable, Logger} from '@nestjs/common';
import type {OnModuleDestroy, OnModuleInit} from '@nestjs/common';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {TaskApi} from '../integrations/task_api.js';
import type {StepReceipt} from '../integrations/task_api.js';
import {AgentService} from '../runtime/agent.service.js';
import {consumeSteps} from '../transport/kafka/step_consumer.js';

const receiptWindowMs = 6000;

@Injectable()
export class StepWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StepWorker.name);
  private readonly shutdown = new AbortController();
  private running?: Promise<void>;

  constructor(
    @Inject(agentConfig.KEY) private readonly config: AgentConfig,
    private readonly agent: AgentService,
  ) {}

  onModuleInit(): void {
    if (this.config.tasks) {
      this.running = this.listen(this.config.tasks);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shutdown.abort();
    await this.running;
  }

  private async listen(options: NonNullable<AgentConfig['tasks']>) {
    const {signal} = this.shutdown;
    const api = new TaskApi(options.origin, options.token);
    while (!signal.aborted) {
      try {
        await consumeSteps(
          options,
          async (step, signal) => {
            const startedAt = performance.now();
            const claim = await api.claim(step, signal);
            if (claim.status === 'settled') {
              return;
            }
            const runWindow = Math.max(
              0,
              claim.leaseMs -
                Math.ceil(performance.now() - startedAt) -
                receiptWindowMs,
            );
            let receipt: StepReceipt;
            try {
              if (runWindow === 0) {
                throw new DOMException(
                  'Agent execution lease is too short',
                  'TimeoutError',
                );
              }
              const result = await this.agent.run(
                claim.prompt,
                AbortSignal.any([signal, AbortSignal.timeout(runWindow)]),
              );
              if (Array.from(result).length > 16384) {
                throw new Error('Agent result exceeds the receipt limit');
              }
              receipt = {status: 'succeeded', result};
            } catch (error) {
              receipt = {
                status: 'failed',
                failure:
                  error instanceof DOMException && error.name === 'TimeoutError'
                    ? 'timeout'
                    : 'model_failed',
              };
            }
            signal.throwIfAborted();
            await api.complete(step, claim.token, receipt, signal);
          },
          signal,
        );
      } catch (error) {
        if (!signal.aborted) {
          this.logger.warn(
            'Kafka step processing paused: ' +
              (error instanceof Error
                ? error.message.split('\n')[0]
                : 'unknown error'),
          );
        }
      }
      await delay(2000, undefined, {signal}).catch(() => {});
    }
  }
}
