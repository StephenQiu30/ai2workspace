import {setTimeout as delay} from 'node:timers/promises';
import {Inject, Injectable, Logger} from '@nestjs/common';
import type {OnModuleDestroy, OnModuleInit} from '@nestjs/common';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {TaskApi, TaskApiError} from '../integrations/task_api.js';
import type {StepReceipt} from '../integrations/task_api.js';
import {AgentService} from '../runtime/agent.service.js';
import {consumeSteps} from '../transport/kafka/step_consumer.js';
import type {StepDispatch} from './step.js';

const receiptWindowMs = 6000;
const conflictRetryDelayMs = 1500;
const maxConflictRetries = 3;

export interface StepTaskClient {
  claim(
    step: StepDispatch,
    signal: AbortSignal,
  ): Promise<
    | {status: 'settled'}
    | {status: 'execute'; token: string; prompt: string; leaseMs: number}
  >;
  complete(
    step: StepDispatch,
    token: string,
    receipt: StepReceipt,
    signal: AbortSignal,
  ): Promise<void>;
}

export async function processDispatchedStep(
  api: StepTaskClient,
  runPrompt: (prompt: string, signal: AbortSignal) => Promise<string>,
  step: StepDispatch,
  signal: AbortSignal,
): Promise<void> {
  const startedAt = performance.now();
  let claim: Awaited<ReturnType<StepTaskClient['claim']>> | undefined;
  for (let attempt = 0; attempt <= maxConflictRetries; attempt++) {
    try {
      claim = await api.claim(step, signal);
      break;
    } catch (error) {
      if (
        error instanceof TaskApiError &&
        error.statusCode === 409 &&
        attempt < maxConflictRetries
      ) {
        await delay(conflictRetryDelayMs, undefined, {signal});
        continue;
      }
      throw error;
    }
  }
  if (!claim || claim.status === 'settled') {
    return;
  }
  const runWindow = Math.max(
    0,
    claim.leaseMs - Math.ceil(performance.now() - startedAt) - receiptWindowMs,
  );
  let receipt: StepReceipt;
  try {
    if (runWindow === 0) {
      throw new DOMException(
        'Agent execution lease is too short',
        'TimeoutError',
      );
    }
    const result = await runPrompt(
      claim.prompt,
      AbortSignal.any([signal, AbortSignal.timeout(runWindow)]),
    );
    if (Array.from(result).length > 16384) {
      throw new Error('Agent result exceeds the receipt limit');
    }
    receipt = {status: 'succeeded', result};
  } catch (error) {
    // Process shutdown aborts execution without falsely marking the step failed.
    if (signal.aborted) {
      throw error;
    }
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
}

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
          (step, stepSignal) =>
            processDispatchedStep(
              api,
              (prompt, runSignal) => this.agent.run(prompt, runSignal),
              step,
              stepSignal,
            ),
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
