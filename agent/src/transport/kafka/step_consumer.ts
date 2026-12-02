import {addAbortSignal} from 'node:stream';
import {Consumer} from '@platformatic/kafka';
import {kafkaClientId} from '../../infra/kafka.ts';
import {stepDispatch} from '../../orchestration/step.ts';
import type {StepDispatch} from '../../orchestration/step.ts';

export const agentStepsTopic = 'ai2workspace.agent.steps';

export interface StepSubscription {
  brokers: string[];
  groupId: string;
  topic?: string;
}

/** The handler must resolve only after the step outcome has been durably recorded. */
export async function consumeSteps(
  subscription: StepSubscription,
  handle: (step: StepDispatch, signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const consumer = new Consumer({
    clientId: kafkaClientId,
    bootstrapBrokers: subscription.brokers,
    groupId: subscription.groupId,
    autocreateTopics: false,
  });
  try {
    const stream = await consumer.consume({
      topics: [subscription.topic ?? agentStepsTopic],
      mode: 'committed',
      fallbackMode: 'earliest',
      autocommit: false,
    });
    addAbortSignal(signal, stream);
    for await (const message of stream) {
      signal.throwIfAborted();
      const payload: unknown = JSON.parse(message.value.toString('utf8'));
      const step = stepDispatch.parse(payload);
      if (message.key?.toString('utf8') !== step.runId) {
        throw new Error('Kafka 分区键与运行 ID 不一致');
      }
      await handle(step, signal);
      signal.throwIfAborted();
      await message.commit();
    }
  } finally {
    await consumer.close(true);
  }
}
