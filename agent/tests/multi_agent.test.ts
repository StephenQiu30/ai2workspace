import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import type {ToolPolicy} from '#agent/capabilities/tools/tool_registry';
import {createModelGateway} from '#agent/core/llm/model_gateway';
import {
  attenuateToolsForRole,
  DelegationLimitError,
  RootDelegationCoordinator,
} from '#agent/multi_agent/delegation';
import {
  runDelegatedCoordinator,
  runResearchVerifyWorkflow,
} from '#agent/multi_agent/multi_agent.workflow';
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

function textSse(text: string): Response {
  return sseResponse([
    {type: 'text-start', id: 't1'},
    {type: 'text-delta', id: 't1', delta: text},
    {type: 'text-end', id: 't1'},
    {
      type: 'finish',
      finishReason: {unified: 'stop', raw: 'stop'},
      usage: {inputTokens: {total: 10}, outputTokens: {total: 5}},
    },
  ]);
}

test('attenuateToolsForRole strips mutating tools and delegation from read-only child roles', () => {
  const readTool: AgentTool = {
    name: 'search',
    label: 'Search',
    description: 'Read-only search',
    parameters: {type: 'object', properties: {}},
    execute: async () => ({content: [{type: 'text', text: 'ok'}], details: {}}),
  };
  const writeTool: AgentTool = {
    name: 'delete_release',
    label: 'Delete',
    description: 'Mutating delete',
    parameters: {type: 'object', properties: {}},
    execute: async () => ({content: [{type: 'text', text: 'ok'}], details: {}}),
  };
  const delegateTool: AgentTool = {
    name: 'delegate_subagent',
    label: 'Delegate',
    description: 'Spawn subagent',
    parameters: {type: 'object', properties: {}},
    execute: async () => ({content: [{type: 'text', text: 'ok'}], details: {}}),
  };
  const policies = new Map<string, ToolPolicy>([
    [
      'search',
      {
        source: 'go_internal',
        riskLevel: 'read',
        requiresApproval: false,
        concurrency: 'parallel_safe',
        timeoutMs: 5000,
        idempotent: true,
        tags: [],
      },
    ],
    [
      'delete_release',
      {
        source: 'go_internal',
        riskLevel: 'write_irreversible',
        requiresApproval: true,
        concurrency: 'exclusive',
        timeoutMs: 5000,
        idempotent: false,
        tags: [],
      },
    ],
  ]);

  const childTools = attenuateToolsForRole(
    [readTool, writeTool, delegateTool],
    policies,
    true,
    false,
  );
  assert.deepEqual(
    childTools.map((tool) => tool.name),
    ['search'],
  );
});

test('RootDelegationCoordinator enforces maxDepth, maxSubagents, turn pool accounting, and parent cancellation', async (t) => {
  const mockFetch: typeof fetch = async (_input, init) => {
    const signal = init?.signal;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    return textSse('subagent answer');
  };
  t.mock.method(globalThis, 'fetch', mockFetch);

  const gateway = createModelGateway({
    apiKey: 'fixture-key',
    modelId: 'fixture/model',
  });

  const coordinator = new RootDelegationCoordinator('root-1', gateway, {
    maxDepth: 1,
    maxSubagents: 2,
    maxTotalTurns: 6,
  });

  // Depth > maxDepth is rejected immediately.
  await assert.rejects(
    coordinator.runSubagent({
      parentRunId: 'root-1:sub:a',
      parentDepth: 1,
      role: 'researcher',
      task: 'nested task',
      parentTools: [],
    }),
    (err: unknown) =>
      err instanceof DelegationLimitError && err.code === 'depth_exceeded',
  );

  // Two valid subagents succeed and release unused turns back to root pool.
  const first = await coordinator.runSubagent({
    parentRunId: 'root-1',
    parentDepth: 0,
    role: 'researcher',
    task: 'branch 1',
    requestedTurns: 3,
    parentTools: [],
  });
  assert.equal(first.turns, 1);
  assert.equal(coordinator.getRemainingTurns(), 5);

  await coordinator.runSubagent({
    parentRunId: 'root-1',
    parentDepth: 0,
    role: 'verifier',
    task: 'verify 1',
    requestedTurns: 2,
    parentTools: [],
  });
  assert.equal(coordinator.getRemainingTurns(), 4);

  // Third subagent exceeds maxSubagents = 2.
  await assert.rejects(
    coordinator.runSubagent({
      parentRunId: 'root-1',
      parentDepth: 0,
      role: 'researcher',
      task: 'branch 3',
      parentTools: [],
    }),
    (err: unknown) =>
      err instanceof DelegationLimitError &&
      err.code === 'subagent_limit_exceeded',
  );

  // Parent cancellation immediately aborts child runs.
  const cancelParent = new AbortController();
  const cancelledCoord = new RootDelegationCoordinator(
    'root-cancel',
    gateway,
    {maxSubagents: 2},
    cancelParent.signal,
  );
  cancelParent.abort();
  await assert.rejects(
    cancelledCoord.runSubagent({
      parentRunId: 'root-cancel',
      parentDepth: 0,
      role: 'researcher',
      task: 'should abort',
      parentTools: [],
    }),
  );
  assert.equal(cancelledCoord.getTraces()[0]?.status, 'cancelled');
});

test('runResearchVerifyWorkflow stops delivery when required verification fails', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls <= 2) {
      return textSse(`证据分支 ${calls} 已找到设定原文`);
    }
    // 3rd call is the independent verifier -> fail upstream.
    return Response.json({error: 'verifier down'}, {status: 503});
  });

  const gateway = createModelGateway({
    apiKey: 'fixture-key',
    modelId: 'fixture/model',
  });
  const result = await runResearchVerifyWorkflow(
    gateway,
    {
      question: '角色佩戴什么道具？',
      subQuestions: ['查角色设定 A', '查剧本分场 B'],
      tools: [],
      requireVerification: true,
    },
    AbortSignal.timeout(5000),
  );
  assert.equal(result.status, 'verification_failed');
  assert.equal(result.answer, '');
  assert.ok(result.failureReason?.includes('必需复核步骤未完成'));
  assert.equal(result.traces.length, 3);
  assert.equal(result.traces[2]?.role, 'verifier');
  assert.equal(result.traces[2]?.status, 'failed');
});

test('runDelegatedCoordinator and POST /internal/multi-agent/runs orchestrate subagents end-to-end', async (t) => {
  const realFetch = globalThis.fetch;
  let gatewayCalls = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname !== 'ai-gateway.vercel.sh') {
      return realFetch(input, init);
    }
    const rawBody = await request.text();
    gatewayCalls++;
    if (
      rawBody.includes('主统筹智能体') &&
      !rawBody.includes('<subagent_result')
    ) {
      return sseResponse([
        {
          type: 'tool-call',
          toolCallId: 'del-1',
          toolName: 'delegate_subagent',
          input: JSON.stringify({
            role: 'researcher',
            task: '查证角色道具',
          }),
        },
        {
          type: 'finish',
          finishReason: {unified: 'tool-calls', raw: 'tool_calls'},
          usage: {inputTokens: {total: 15}, outputTokens: {total: 10}},
        },
      ]);
    }
    if (rawBody.includes('只读取证子智能体')) {
      return textSse('已取证：角色佩戴青铜怀表（canon-1@v1）。');
    }
    if (rawBody.includes('独立复核子智能体')) {
      return textSse('复核通过 [supported]：角色佩戴青铜怀表（canon-1@v1）。');
    }
    return textSse('最终汇总：角色佩戴青铜怀表（canon-1@v1）。');
  };
  t.mock.method(globalThis, 'fetch', mockFetch);

  const gateway = createModelGateway({
    apiKey: 'fixture-key',
    modelId: 'fixture/model',
  });
  const delegated = await runDelegatedCoordinator(
    gateway,
    {prompt: '查证主角道具', tools: []},
    AbortSignal.timeout(5000),
  );
  assert.equal(delegated.status, 'answered');
  assert.ok(delegated.answer.includes('青铜怀表'));
  assert.equal(delegated.traces.length, 1);
  assert.equal(delegated.traces[0]?.role, 'researcher');
  assert.ok(gatewayCalls >= 3);

  const app = await createTestApp({
    token: 'ma-token',
    gateway: {apiKey: 'fixture-key', modelId: 'fixture/model'},
  });
  try {
    const resp = await app.inject({
      method: 'POST',
      url: '/internal/multi-agent/runs',
      headers: {authorization: 'Bearer ma-token'},
      payload: {
        mode: 'research_verify',
        prompt: '主角佩戴什么道具？',
        subQuestions: ['查设定 A'],
      },
    });
    assert.equal(resp.statusCode, 200, resp.body);
    const json = resp.json() as {
      status: string;
      answer: string;
      traces: {role: string}[];
    };
    assert.equal(json.status, 'answered');
    assert.ok(json.answer.includes('复核通过'));
    assert.deepEqual(
      json.traces.map((tr) => tr.role),
      ['researcher', 'verifier'],
    );
  } finally {
    await app.close();
  }
});
