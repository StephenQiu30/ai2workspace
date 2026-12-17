import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {createModelGateway} from '#agent/gateway/model_gateway';
import type {ModelAttemptRecord} from '#agent/gateway/model_gateway';
import {loadConfig} from '#agent/infra/config';
import {TaskApiError} from '#agent/integrations/task_api';
import type {StepReceipt} from '#agent/integrations/task_api';
import {processDispatchedStep} from '#agent/orchestration/step_worker';
import {AgentMaxTurnsError, runAgentDetailed} from '#agent/runtime/agent_loop';
import {parseStepMessage} from '#agent/transport/kafka/step_consumer';

test('config parses optional contextWindow and maxOutputTokens', () => {
  const cfg = loadConfig({
    AI_GATEWAY_MODEL: 'fixture/model',
    AI_GATEWAY_API_KEY: 'fixture-key',
    AGENT_MAX_OUTPUT_TOKENS: '2048',
    AGENT_CONTEXT_WINDOW: '64000',
  });
  assert.equal(cfg.gateway?.maxOutputTokens, 2048);
  assert.equal(cfg.gateway?.contextWindow, 64000);
});

test('model gateway reports missing usage explicitly and classifies rate limit errors', async (t) => {
  const attempts: ModelAttemptRecord[] = [];
  let mode: 'missing_usage' | 'rate_limit' = 'missing_usage';
  const fixtureFetch: typeof fetch = async () => {
    if (mode === 'rate_limit') {
      return Response.json({error: 'too many requests'}, {status: 429});
    }
    return Response.json({
      content: [{type: 'text', text: 'ok'}],
      finishReason: {unified: 'stop', raw: 'stop'},
      usage: {inputTokens: {}, outputTokens: {}},
      warnings: [],
    });
  };
  t.mock.method(globalThis, 'fetch', fixtureFetch);
  const gateway = createModelGateway(
    {
      apiKey: 'fixture-key',
      modelId: 'fixture/model',
      maxOutputTokens: 2048,
      contextWindow: 64_000,
    },
    {onAttempt: (record) => attempts.push(record)},
  );
  assert.equal(gateway.model.maxTokens, 2048);
  assert.equal(gateway.model.contextWindow, 64_000);

  const result = await runAgentDetailed(
    gateway,
    'ping',
    AbortSignal.timeout(5000),
  );
  assert.equal(result.text, 'ok');
  assert.equal(result.turns, 1);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0]?.usageKnown, false);

  mode = 'rate_limit';
  await assert.rejects(
    runAgentDetailed(gateway, 'ping', AbortSignal.timeout(5000)),
    /rate_limited/,
  );
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1]?.errorCode, 'rate_limited');
  assert.equal(attempts[1]?.usageKnown, false);
});

test('agent loop throws AgentMaxTurnsError and emits lifecycle events', async (t) => {
  const events: string[] = [];
  const fixtureFetch: typeof fetch = async () =>
    Response.json({
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call-loop',
          toolName: 'noop',
          input: '{}',
        },
      ],
      finishReason: {unified: 'tool-calls', raw: 'tool_calls'},
      usage: {inputTokens: {total: 10}, outputTokens: {total: 5}},
      warnings: [],
    });
  t.mock.method(globalThis, 'fetch', fixtureFetch);
  const gateway = createModelGateway({
    apiKey: 'fixture-key',
    modelId: 'fixture/model',
  });
  const noop: AgentTool = {
    name: 'noop',
    label: 'Noop',
    description: 'Always returns ok.',
    parameters: {type: 'object', properties: {}},
    execute: async () => ({content: [{type: 'text', text: 'ok'}], details: {}}),
  };

  await assert.rejects(
    runAgentDetailed(gateway, 'loop forever', AbortSignal.timeout(5000), {
      tools: [noop],
      maxTurns: 2,
      onEvent: (event) => {
        events.push(event.type);
      },
    }),
    (error: unknown) =>
      error instanceof AgentMaxTurnsError && error.maxTurns === 2,
  );
  assert.ok(events.includes('turn_start'));
  assert.ok(events.includes('turn_end'));
});

test('parseStepMessage rejects malformed JSON, invalid schema, and key mismatch without throwing', () => {
  const valid = Buffer.from(
    JSON.stringify({version: 1, eventId: 'e1', runId: 'r1', stepId: 's1'}),
  );
  assert.deepEqual(parseStepMessage(valid, Buffer.from('r1')), {
    ok: true,
    step: {version: 1, eventId: 'e1', runId: 'r1', stepId: 's1'},
  });
  assert.equal(
    parseStepMessage(Buffer.from('{bad json'), Buffer.from('r1')).ok,
    false,
  );
  assert.equal(
    parseStepMessage(
      Buffer.from(JSON.stringify({version: 2, runId: 'r1'})),
      Buffer.from('r1'),
    ).ok,
    false,
  );
  assert.equal(parseStepMessage(valid, Buffer.from('wrong-run')).ok, false);
});

test('processDispatchedStep retries transient 409 claim conflict and skips failure receipt on shutdown', async () => {
  const step = {version: 1 as const, eventId: 'e1', runId: 'r1', stepId: 's1'};
  let claimCalls = 0;
  const receipts: StepReceipt[] = [];

  await processDispatchedStep(
    {
      claim: async () => {
        claimCalls++;
        if (claimCalls === 1) {
          throw new TaskApiError(409, '/internal/agent/steps/claim');
        }
        return {
          status: 'execute',
          token: 'token-1',
          prompt: 'hello',
          leaseMs: 30_000,
        };
      },
      complete: async (_step, _token, receipt) => {
        receipts.push(receipt);
      },
    },
    async (prompt) => `done:${prompt}`,
    step,
    AbortSignal.timeout(5000),
  );
  assert.equal(claimCalls, 2);
  assert.deepEqual(receipts, [{status: 'succeeded', result: 'done:hello'}]);

  const shutdown = new AbortController();
  const shutdownReceipts: StepReceipt[] = [];
  await assert.rejects(
    processDispatchedStep(
      {
        claim: async () => ({
          status: 'execute',
          token: 'token-2',
          prompt: 'cancel me',
          leaseMs: 30_000,
        }),
        complete: async (_step, _token, receipt) => {
          shutdownReceipts.push(receipt);
        },
      },
      async (_prompt, signal) => {
        shutdown.abort();
        signal.throwIfAborted();
        return 'unreachable';
      },
      step,
      shutdown.signal,
    ),
  );
  assert.equal(shutdownReceipts.length, 0);
});
