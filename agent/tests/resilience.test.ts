import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import Fastify from 'fastify';
import {createModelGateway} from '#agent/gateway/model_gateway';
import type {ModelAttemptRecord} from '#agent/gateway/model_gateway';
import {loadConfig} from '#agent/infra/config';
import {TaskApiError} from '#agent/integrations/task_api';
import type {StepReceipt} from '#agent/integrations/task_api';
import {processDispatchedStep} from '#agent/orchestration/step_worker';
import {AgentMaxTurnsError, runAgentDetailed} from '#agent/runtime/agent_loop';
import {parseStepMessage} from '#agent/transport/kafka/step_consumer';
import {createTestApp} from './create_test_app.ts';

function sseResponse(events: unknown[]): Response {
  const body = events
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: {'content-type': 'text/event-stream'},
  });
}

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

test('streaming model gateway emits text deltas, reports missing usage, and classifies 429', async (t) => {
  const attempts: ModelAttemptRecord[] = [];
  const deltas: string[] = [];
  let mode: 'missing_usage' | 'rate_limit' = 'missing_usage';
  const fixtureFetch: typeof fetch = async () => {
    if (mode === 'rate_limit') {
      return Response.json(
        {error: {message: 'too many requests', type: 'rate_limit_exceeded'}},
        {status: 429},
      );
    }
    return sseResponse([
      {type: 'reasoning-start', id: 'r1'},
      {type: 'reasoning-delta', id: 'r1', delta: 'private thought'},
      {type: 'reasoning-end', id: 'r1'},
      {type: 'text-start', id: 't1'},
      {type: 'text-delta', id: 't1', delta: 'hello '},
      {type: 'text-delta', id: 't1', delta: 'stream'},
      {type: 'text-end', id: 't1'},
      {
        type: 'finish',
        finishReason: {unified: 'stop', raw: 'stop'},
        usage: {inputTokens: {}, outputTokens: {}},
      },
    ]);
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
    {
      onEvent: (event) => {
        if (
          event.type === 'message_update' &&
          event.assistantMessageEvent.type === 'text_delta'
        ) {
          deltas.push(event.assistantMessageEvent.delta);
        }
      },
    },
  );
  assert.equal(result.text, 'hello stream');
  assert.deepEqual(deltas, ['hello ', 'stream']);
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

test('agent loop enforces maxTurns, doom-loop blocking, output truncation, and graceful wind-down', async (t) => {
  let callIndex = 0;
  let capturedBodies: string[] = [];
  const fixtureFetch: typeof fetch = async (_input, init) => {
    capturedBodies.push(typeof init?.body === 'string' ? init.body : '');
    callIndex++;
    if (callIndex <= 3) {
      return sseResponse([
        {
          type: 'tool-call',
          toolCallId: `call-${callIndex}`,
          toolName: 'search_doc',
          input: '{"q":"same"}',
        },
        {
          type: 'finish',
          finishReason: {unified: 'tool-calls', raw: 'tool_calls'},
          usage: {inputTokens: {total: 10}, outputTokens: {total: 5}},
        },
      ]);
    }
    return sseResponse([
      {type: 'text-start', id: 't1'},
      {type: 'text-delta', id: 't1', delta: 'final grounded answer'},
      {type: 'text-end', id: 't1'},
      {
        type: 'finish',
        finishReason: {unified: 'stop', raw: 'stop'},
        usage: {inputTokens: {total: 10}, outputTokens: {total: 5}},
      },
    ]);
  };
  t.mock.method(globalThis, 'fetch', fixtureFetch);
  const gateway = createModelGateway({
    apiKey: 'fixture-key',
    modelId: 'fixture/model',
  });

  let toolExecutions = 0;
  const searchDoc: AgentTool = {
    name: 'search_doc',
    label: 'SearchDoc',
    description: 'Search fixture documents.',
    parameters: {type: 'object', properties: {q: {type: 'string'}}},
    execute: async () => {
      toolExecutions++;
      return {
        content: [{type: 'text', text: 'x'.repeat(200)}],
        details: {},
      };
    },
  };

  // Doom loop blocks the 3rd identical call (doomLoopLimit: 2), truncates output to 50 chars,
  // and gracefulWindDown finishes cleanly on turn 4 instead of throwing.
  const result = await runAgentDetailed(
    gateway,
    'find info',
    AbortSignal.timeout(5000),
    {
      tools: [searchDoc],
      maxTurns: 4,
      doomLoopLimit: 2,
      maxToolOutputChars: 50,
      gracefulWindDown: true,
    },
  );
  assert.equal(result.text, 'final grounded answer');
  assert.equal(toolExecutions, 2);
  assert.ok(capturedBodies.some((body) => body.includes('工具输出已截断')));
  assert.ok(
    capturedBodies.some((body) => body.includes('检测到连续重复调用相同工具')),
  );

  // Without gracefulWindDown, hitting maxTurns throws AgentMaxTurnsError.
  callIndex = 0;
  capturedBodies = [];
  await assert.rejects(
    runAgentDetailed(gateway, 'loop forever', AbortSignal.timeout(5000), {
      tools: [searchDoc],
      maxTurns: 2,
      doomLoopLimit: 10,
      gracefulWindDown: false,
    }),
    (error: unknown) =>
      error instanceof AgentMaxTurnsError && error.maxTurns === 2,
  );
});

test('POST /internal/runs/stream streams text deltas and filters private reasoning', async (t) => {
  const realFetch = globalThis.fetch;
  const fixtureFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname !== 'ai-gateway.vercel.sh') {
      return realFetch(input, init);
    }
    return sseResponse([
      {type: 'reasoning-start', id: 'r1'},
      {type: 'reasoning-delta', id: 'r1', delta: 'secret chain of thought'},
      {type: 'reasoning-end', id: 'r1'},
      {type: 'text-start', id: 't1'},
      {type: 'text-delta', id: 't1', delta: '你好'},
      {type: 'text-delta', id: 't1', delta: '学屿'},
      {type: 'text-end', id: 't1'},
      {
        type: 'finish',
        finishReason: {unified: 'stop', raw: 'stop'},
        usage: {inputTokens: {total: 10}, outputTokens: {total: 4}},
      },
    ]);
  };
  t.mock.method(globalThis, 'fetch', fixtureFetch);
  const app = await createTestApp({
    token: 'stream-token',
    gateway: {apiKey: 'fixture-key', modelId: 'fixture/model'},
  });
  try {
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    const response = await fetch(url + '/internal/runs/stream', {
      method: 'POST',
      headers: {
        authorization: 'Bearer stream-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({prompt: 'hi', sessionId: 'sess-1'}),
    });
    assert.equal(response.status, 200);
    assert.ok(
      response.headers.get('content-type')?.includes('text/event-stream'),
    );
    const raw = await response.text();
    assert.ok(raw.includes('event: text_delta'));
    assert.ok(raw.includes('"delta":"你好"'));
    assert.ok(raw.includes('"delta":"学屿"'));
    assert.ok(raw.includes('event: done'));
    assert.ok(!raw.includes('secret chain of thought'));
  } finally {
    await app.close();
  }
});

test('POST /internal/knowledge-runs runs Pi search/read/model loop via Go callback bridge', async () => {
  const bridgeCalls: string[] = [];
  const bridge = Fastify();
  bridge.post('/bridge', async (request) => {
    assert.equal(request.headers.authorization, 'Bearer one-time-token');
    const body = request.body as {kind: string; payload: unknown};
    bridgeCalls.push(body.kind);
    if (body.kind === 'search') {
      return {payload: {state: 'ready', references: ['s1']}};
    }
    if (body.kind === 'read') {
      return {payload: {ref: 's1', excerpt: '主角佩戴青铜怀表。'}};
    }
    if (body.kind === 'model') {
      const modelCalls = bridgeCalls.filter((k) => k === 'model').length;
      if (modelCalls === 1) {
        return {
          payload: {
            finishReason: 'tool_calls',
            promptTokens: 20,
            completionTokens: 10,
            toolCalls: [
              {
                id: 'c1',
                type: 'function',
                function: {name: 'search', arguments: '{"query":"道具"}'},
              },
            ],
          },
        };
      }
      if (modelCalls === 2) {
        return {
          payload: {
            finishReason: 'tool_calls',
            promptTokens: 30,
            completionTokens: 10,
            toolCalls: [
              {
                id: 'c2',
                type: 'function',
                function: {name: 'read', arguments: '{"ref":"s1"}'},
              },
            ],
          },
        };
      }
      return {
        payload: {
          finishReason: 'stop',
          promptTokens: 40,
          completionTokens: 15,
          content: JSON.stringify({
            claims: [
              {
                text: '主角佩戴青铜怀表',
                ref: 's1',
                quote: '主角佩戴青铜怀表。',
              },
            ],
          }),
        },
      };
    }
    throw new Error('unexpected kind: ' + body.kind);
  });
  const bridgeUrl =
    (await bridge.listen({host: '127.0.0.1', port: 0})) + '/bridge';
  const app = await createTestApp({token: 'service-token'});
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/internal/knowledge-runs',
      headers: {authorization: 'Bearer service-token'},
      payload: {
        runId: 'run-123',
        prompt: '主角佩戴什么道具？',
        callbackUrl: bridgeUrl,
        callbackToken: 'one-time-token',
      },
    });
    assert.equal(response.statusCode, 200, response.body);
    const json = response.json() as {
      answer: string;
      turns: number;
      toolCalls: number;
    };
    assert.ok(json.answer.includes('青铜怀表'));
    assert.equal(json.turns, 3);
    assert.equal(json.toolCalls, 2);
    assert.deepEqual(bridgeCalls, [
      'model',
      'search',
      'model',
      'read',
      'model',
    ]);
  } finally {
    await app.close();
    await bridge.close();
  }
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
