import {registerAs} from '@nestjs/config';
import {z} from 'zod';
import {assistantRole} from '../agents/assistant.ts';

const port = z.coerce.number().int().min(1).max(65535);
const broker = z
  .string()
  .trim()
  .refine((address) => {
    const match = /^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\]):(\d+)$/.exec(address);
    return match !== null && port.safeParse(match[1]).success;
  }, 'Kafka 地址格式应为 host:port');

/** Reads only the environment settings used by the agent process. */
export function loadConfig(env: NodeJS.ProcessEnv) {
  const modelId = env.AI_GATEWAY_MODEL?.trim();
  const apiKey = env.AI_GATEWAY_API_KEY?.trim();
  const baseUrl = env.AI_GATEWAY_BASE_URL
    ? z.url({protocol: /^https?$/}).parse(env.AI_GATEWAY_BASE_URL)
    : undefined;
  const brokers = env.KAFKA_BROKERS?.trim();

  const token = env.AGENT_SERVICE_TOKEN?.trim();
  const gateway = modelId && apiKey ? {modelId, apiKey, baseUrl} : undefined;
  const bootstrapBrokers = brokers
    ? z.array(broker).parse(brokers.split(','))
    : undefined;
  const enabled =
    z
      .enum(['true', 'false'])
      .parse(env.AGENT_TASKS_ENABLED?.trim() || 'false') === 'true';
  if (enabled && (!token || !gateway || !bootstrapBrokers)) {
    throw new Error(
      'Agent task execution requires a service token, model gateway and Kafka brokers',
    );
  }
  const tasks =
    enabled && token && bootstrapBrokers
      ? {
          token,
          brokers: bootstrapBrokers,
          origin: new URL(
            z.url({protocol: /^https?$/}).parse(env.AGENT_BACKEND_URL),
          ),
          groupId: env.AGENT_TASK_GROUP?.trim() || 'ai2workspace-agent-steps',
          topic: env.AGENT_TASK_TOPIC?.trim() || undefined,
        }
      : undefined;

  return {
    host: env.AGENT_HOST ?? '127.0.0.1',
    port: port.parse(env.AGENT_PORT ?? 3124),
    token,
    maxTurns: z.coerce
      .number()
      .int()
      .positive()
      .parse(env.AGENT_MAX_TURNS?.trim() || assistantRole.maxTurns),
    timeoutMs: z.coerce
      .number()
      .int()
      .positive()
      .max(2_147_483_647)
      .parse(env.AGENT_RUN_TIMEOUT_MS?.trim() || assistantRole.timeoutMs),
    gateway,
    brokers: bootstrapBrokers,
    tasks,
  };
}

export type AgentConfig = ReturnType<typeof loadConfig>;
export const agentConfig = registerAs('agent', () => loadConfig(process.env));
