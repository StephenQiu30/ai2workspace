import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {after, before, test} from 'node:test';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import Fastify from 'fastify';
import {z} from 'zod';
import {runAgent} from '#agent/core/llm/agent_loop';
import {createModelGateway} from '#agent/core/llm/model_gateway';
import {createTestApp} from './create_test_app.ts';

// The fixture speaks the provider's HTTP protocol. Both SDKs run normally.
const upstream = Fastify({forceCloseConnections: true});
const token = 'fixture-service';
const cancellation = new EventEmitter();
const promptSchema = z.object({
  model: z.literal('fixture-model'),
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.string().nullable().optional(),
      tool_call_id: z.string().optional(),
      tool_calls: z.array(z.object({id: z.string()})).optional(),
    }),
  ),
  tools: z.array(z.object({function: z.object({name: z.string()})})).optional(),
});
let baseUrl: string;
let service: Awaited<ReturnType<typeof createTestApp>>;

before(async () => {
  upstream.post('/v1/chat/completions', async (request, reply) => {
    assert.equal(request.headers.authorization, 'Bearer fixture-provider');
    const {messages, tools} = promptSchema.parse(request.body);
    assert.equal(messages[0]?.role, 'system');
    assert.ok(messages[0].content?.includes('学屿'));
    const last = messages.at(-1);
    assert.ok(last);
    if (last.content === 'wait for cancellation') {
      const closed = once(reply.raw, 'close', {
        signal: AbortSignal.timeout(5000),
      });
      cancellation.emit('started');
      await closed;
      cancellation.emit('cancelled');
      return;
    }
    if (last.content === 'provider failure') {
      return reply.code(429).send({error: 'fixture-internal-detail'});
    }
    const toolCall = last.role === 'user' && last.content === 'use tool';
    if (toolCall) {
      assert.equal(tools?.[0]?.function.name, 'lookup');
    }
    if (last.role === 'tool') {
      assert.equal(last.tool_call_id, 'call-1');
      assert.equal(messages.at(-2)?.tool_calls?.[0]?.id, 'call-1');
    } else {
      assert.equal(messages.length, 2);
    }
    const baseChunk = {
      id: 'fixture-response',
      model: 'fixture-model',
      created: 1,
      object: 'chat.completion.chunk',
    };
    const sseChunks = toolCall
      ? [
          {
            ...baseChunk,
            choices: [
              {
                index: 0,
                delta: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call-1',
                      type: 'function',
                      function: {name: 'lookup', arguments: '{"id":"one"}'},
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          },
          {
            ...baseChunk,
            choices: [{index: 0, delta: {}, finish_reason: 'tool_calls'}],
            usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15},
          },
        ]
      : [
          {
            ...baseChunk,
            choices: [
              {
                index: 0,
                delta: {role: 'assistant', content: 'reply '},
                finish_reason: null,
              },
            ],
          },
          {
            ...baseChunk,
            choices: [
              {
                index: 0,
                delta: {content: last.content ?? ''},
                finish_reason: null,
              },
            ],
          },
          {
            ...baseChunk,
            choices: [{index: 0, delta: {}, finish_reason: 'stop'}],
            usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15},
          },
        ];
    reply.header('content-type', 'text/event-stream; charset=utf-8');
    return (
      sseChunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') +
      'data: [DONE]\n\n'
    );
  });
  baseUrl = (await upstream.listen({host: '127.0.0.1', port: 0})) + '/v1';
  service = await createTestApp({
    token,
    gateway: {baseUrl, apiKey: 'fixture-provider', modelId: 'fixture-model'},
  });
});

after(async () => {
  await service.close();
  await upstream.close();
});

function post(prompt: string) {
  return service.inject({
    method: 'POST',
    url: '/internal/runs',
    headers: {authorization: 'Bearer ' + token},
    payload: {prompt},
  });
}

test('independent HTTP requests keep separate Pi transcripts', async () => {
  const [first, second] = await Promise.all([post('first'), post('second')]);
  for (const [response, expected] of [
    [first, 'reply first'],
    [second, 'reply second'],
  ] as const) {
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(response.json(), {text: expected});
  }
});

test('Pi executes the declared tool once and sends its result into the next model turn', async () => {
  let executions = 0;
  const lookup: AgentTool = {
    name: 'lookup',
    label: 'Lookup',
    description: 'Look up a fixture.',
    parameters: {
      type: 'object',
      properties: {id: {type: 'string'}},
      required: ['id'],
    },
    execute: async (_callId, args) => {
      executions++;
      assert.deepEqual(args, {id: 'one'});
      return {
        content: [{type: 'text', text: 'source one'}],
        details: undefined,
      };
    },
  };
  const gateway = createModelGateway({
    baseUrl,
    apiKey: 'fixture-provider',
    modelId: 'fixture-model',
  });
  const text = await runAgent(gateway, 'use tool', AbortSignal.timeout(5000), {
    tools: [lookup],
  });
  assert.equal(text, 'reply source one');
  assert.equal(executions, 1);
});

test('run rejects a missing token, invalid input and upstream failure', async () => {
  const denied = await service.inject({
    method: 'POST',
    url: '/internal/runs',
    payload: {prompt: 'test'},
  });
  assert.equal(denied.statusCode, 401);
  assert.equal((await post('  ')).statusCode, 400);
  const failure = await post('provider failure');
  assert.equal(failure.statusCode, 502);
  assert.ok(!failure.body.includes('fixture-internal-detail'));
});

test('health works before model setup and a run returns 503', async () => {
  const unconfigured = await createTestApp({token});
  try {
    assert.equal((await unconfigured.inject('/health')).statusCode, 200);
    const result = await unconfigured.inject({
      method: 'POST',
      url: '/internal/runs',
      headers: {authorization: 'Bearer ' + token},
      payload: {prompt: 'test'},
    });
    assert.equal(result.statusCode, 503);
  } finally {
    await unconfigured.close();
  }
});

test('default Vercel provider sends its model ID and upstream credential', async (t) => {
  const fixtureFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(new URL(request.url).hostname, 'ai-gateway.vercel.sh');
    assert.equal(request.headers.get('ai-language-model-id'), 'fixture/model');
    assert.equal(
      request.headers.get('authorization'),
      'Bearer fixture-gateway',
    );
    return new Response(
      [
        `data: ${JSON.stringify({type: 'text-start', id: 't1'})}\n\n`,
        `data: ${JSON.stringify({type: 'text-delta', id: 't1', delta: 'gateway '})}\n\n`,
        `data: ${JSON.stringify({type: 'text-delta', id: 't1', delta: 'fixture'})}\n\n`,
        `data: ${JSON.stringify({type: 'text-end', id: 't1'})}\n\n`,
        `data: ${JSON.stringify({
          type: 'finish',
          finishReason: {unified: 'stop', raw: 'stop'},
          usage: {inputTokens: {total: 10}, outputTokens: {total: 2}},
        })}\n\n`,
      ].join(''),
      {status: 200, headers: {'content-type': 'text/event-stream'}},
    );
  };
  const transport = t.mock.method(globalThis, 'fetch', fixtureFetch);
  const gateway = createModelGateway({
    apiKey: 'fixture-gateway',
    modelId: 'fixture/model',
  });
  assert.equal(
    await runAgent(gateway, 'ping', AbortSignal.timeout(5000)),
    'gateway fixture',
  );
  assert.equal(transport.mock.callCount(), 1);
});

test('disconnecting an HTTP caller cancels the in-flight upstream request', async () => {
  await service.listen(0, '127.0.0.1');
  const address = await service.getUrl();
  const client = new AbortController();
  const signal = AbortSignal.timeout(5000);
  const started = once(cancellation, 'started', {signal});
  const response = fetch(address + '/internal/runs', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify({prompt: 'wait for cancellation'}),
    signal: client.signal,
  });
  try {
    await started;
    const cancelled = once(cancellation, 'cancelled', {signal});
    client.abort();
    await assert.rejects(response, {name: 'AbortError'});
    await cancelled;
  } finally {
    client.abort();
  }
});

test('a configured deadline returns the existing timeout response', async () => {
  const app = await createTestApp({
    token,
    timeoutMs: 100,
    gateway: {baseUrl, apiKey: 'fixture-provider', modelId: 'fixture-model'},
  });
  try {
    const result = await app.inject({
      method: 'POST',
      url: '/internal/runs',
      headers: {authorization: 'Bearer ' + token},
      payload: {prompt: 'wait for cancellation'},
    });
    assert.equal(result.statusCode, 504);
    assert.deepEqual(result.json(), {error: '智能体运行超时'});
  } finally {
    await app.close();
  }
});

test('closing the Nest application cancels outstanding model requests', async () => {
  const app = await createTestApp({
    token,
    gateway: {baseUrl, apiKey: 'fixture-provider', modelId: 'fixture-model'},
  });
  const signal = AbortSignal.timeout(5000);
  try {
    const started = once(cancellation, 'started', {signal});
    const request = app.inject({
      method: 'POST',
      url: '/internal/runs',
      headers: {authorization: 'Bearer ' + token},
      payload: {prompt: 'wait for cancellation'},
    });
    await started;
    const cancelled = once(cancellation, 'cancelled', {signal});
    await app.close();
    await cancelled;
    assert.equal((await request).statusCode, 502);
  } finally {
    await app.close();
  }
});
