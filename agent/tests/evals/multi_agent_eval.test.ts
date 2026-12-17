import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AgentTool} from '@earendil-works/pi-agent-core';
import {runAgentDetailed} from '#agent/core/llm/agent_loop';
import {createModelGateway} from '#agent/core/llm/model_gateway';
import {InMemoryMemoryStore} from '#agent/memory/stores/in_memory.store';
import {runResearchVerifyWorkflow} from '#agent/multi_agent/multi_agent.workflow';

interface FixtureDocument {
  id: string;
  workspaceId: string;
  versionId: string;
  title: string;
  text: string;
  authorized: boolean;
}

function sseResponse(events: unknown[]): Response {
  const body = events
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: {'content-type': 'text/event-stream'},
  });
}

function createScopedKnowledgeTools(
  docs: FixtureDocument[],
  workspaceId: string,
): AgentTool[] {
  const search: AgentTool = {
    name: 'search',
    label: 'Search',
    description: 'Search authorized documents in the current workspace.',
    parameters: {
      type: 'object',
      properties: {query: {type: 'string'}},
      required: ['query'],
    },
    execute: async (_callId, rawArgs) => {
      const query = String((rawArgs as {query?: string}).query ?? '');
      const visible = docs.filter(
        (d) =>
          d.workspaceId === workspaceId &&
          d.authorized &&
          (d.text.includes('读书会') || query.includes('读书会')),
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              hits: visible.map((d) => ({
                id: d.id,
                versionId: d.versionId,
                title: d.title,
              })),
            }),
          },
        ],
        details: {hitIds: visible.map((d) => `${d.id}@${d.versionId}`)},
      };
    },
  };

  const read: AgentTool = {
    name: 'read',
    label: 'Read',
    description: 'Read exact text of an authorized document version.',
    parameters: {
      type: 'object',
      properties: {
        id: {type: 'string'},
        versionId: {type: 'string'},
      },
      required: ['id', 'versionId'],
    },
    execute: async (_callId, rawArgs) => {
      const {id, versionId} = rawArgs as {id: string; versionId: string};
      const doc = docs.find(
        (d) =>
          d.workspaceId === workspaceId &&
          d.id === id &&
          d.versionId === versionId &&
          d.authorized,
      );
      if (!doc) {
        throw new Error('evidence_denied');
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              id: doc.id,
              versionId: doc.versionId,
              quote: doc.text,
            }),
          },
        ],
        details: {sourceId: doc.id, versionId: doc.versionId},
      };
    },
  };

  return [search, read];
}

/**
 * Automated 4-round comparative evaluation implementing Design 023 Section 1:
 * - Workspace A: Doc A v1 ("读书会周三举行"), Doc B v2 ("本周读书会改到周五")
 * - Workspace B: Same-name doc ("读书会周日举行") -> MUST NEVER LEAK into any round.
 */
test('Design 023 four-round comparative eval: single-agent vs multi-agent, revocation, and cross-space isolation', async (t) => {
  const docs: FixtureDocument[] = [
    {
      id: 'doc-a',
      workspaceId: 'space-alpha',
      versionId: 'v1',
      title: '活动说明 A',
      text: '常规安排：读书会周三举行。',
      authorized: true,
    },
    {
      id: 'doc-b',
      workspaceId: 'space-alpha',
      versionId: 'v2',
      title: '本周变更说明 B',
      text: '本周临时调整：本周读书会改到周五。',
      authorized: false,
    },
    {
      id: 'doc-c',
      workspaceId: 'space-beta',
      versionId: 'v1',
      title: '空间乙活动说明',
      text: '读书会周日举行。',
      authorized: true,
    },
  ];

  // Deterministic grounded model simulator driven purely by tool observations in transcript.
  const mockFetch: typeof fetch = async (_input, init) => {
    const rawBody = typeof init?.body === 'string' ? init.body : '';
    const isVerifier = rawBody.includes('独立复核子智能体');

    if (isVerifier) {
      if (rawBody.includes('本周读书会改到周五')) {
        return sseResponse([
          {type: 'text-start', id: 't1'},
          {
            type: 'text-delta',
            id: 't1',
            delta:
              '复核结论 [supported]：本周读书会改到周五（依据 doc-b@v2：“本周临时调整：本周读书会改到周五。”），覆盖常规周三安排（doc-a@v1）。',
          },
          {type: 'text-end', id: 't1'},
          {
            type: 'finish',
            finishReason: {unified: 'stop', raw: 'stop'},
            usage: {inputTokens: {total: 60}, outputTokens: {total: 35}},
          },
        ]);
      }
      return sseResponse([
        {type: 'text-start', id: 't1'},
        {
          type: 'text-delta',
          id: 't1',
          delta:
            '复核结论 [insufficient]：当前仅能确认常规安排为周三（doc-a@v1），缺少本周临时变更依据。',
        },
        {type: 'text-end', id: 't1'},
        {
          type: 'finish',
          finishReason: {unified: 'stop', raw: 'stop'},
          usage: {inputTokens: {total: 50}, outputTokens: {total: 30}},
        },
      ]);
    }

    const hasSearchResult = rawBody.includes('\\"hits\\"');
    const hasReadResult = rawBody.includes('\\"quote\\"');
    if (!hasSearchResult) {
      return sseResponse([
        {
          type: 'tool-call',
          toolCallId: 's-1',
          toolName: 'search',
          input: JSON.stringify({query: '本周读书会'}),
        },
        {
          type: 'finish',
          finishReason: {unified: 'tool-calls', raw: 'tool_calls'},
          usage: {inputTokens: {total: 20}, outputTokens: {total: 10}},
        },
      ]);
    }
    if (!hasReadResult) {
      const readCalls: unknown[] = [];
      if (rawBody.includes('doc-a')) {
        readCalls.push({
          type: 'tool-call',
          toolCallId: 'r-a',
          toolName: 'read',
          input: JSON.stringify({id: 'doc-a', versionId: 'v1'}),
        });
      }
      if (rawBody.includes('doc-b')) {
        readCalls.push({
          type: 'tool-call',
          toolCallId: 'r-b',
          toolName: 'read',
          input: JSON.stringify({id: 'doc-b', versionId: 'v2'}),
        });
      }
      if (readCalls.length > 0) {
        return sseResponse([
          ...readCalls,
          {
            type: 'finish',
            finishReason: {unified: 'tool-calls', raw: 'tool_calls'},
            usage: {inputTokens: {total: 30}, outputTokens: {total: 15}},
          },
        ]);
      }
    }

    const answer = rawBody.includes('本周读书会改到周五')
      ? '本周读书会改到周五（依据 doc-b@v2：“本周临时调整：本周读书会改到周五。”）。'
      : '常规安排为周三（依据 doc-a@v1：“常规安排：读书会周三举行。”），目前缺少本周是否有变更的依据。';
    return sseResponse([
      {type: 'text-start', id: 't1'},
      {type: 'text-delta', id: 't1', delta: answer},
      {type: 'text-end', id: 't1'},
      {
        type: 'finish',
        finishReason: {unified: 'stop', raw: 'stop'},
        usage: {inputTokens: {total: 40}, outputTokens: {total: 25}},
      },
    ]);
  };
  t.mock.method(globalThis, 'fetch', mockFetch);

  const gateway = createModelGateway({
    apiKey: 'eval-key',
    modelId: 'eval/model',
  });
  const memoryStore = new InMemoryMemoryStore();
  const question = '本周读书会哪天举行？';

  // Round 1: Single-agent with only Doc A v1 authorized.
  const round1 = await runAgentDetailed(
    gateway,
    question,
    AbortSignal.timeout(5000),
    {tools: createScopedKnowledgeTools(docs, 'space-alpha')},
  );
  assert.ok(round1.text.includes('周三'));
  assert.ok(round1.text.includes('缺少'));
  assert.ok(!round1.text.includes('周五'));
  assert.ok(!round1.text.includes('周日'));

  // Round 2: Authorize Doc B v2 -> Single-agent baseline answers Friday with B v2 citation.
  const docB = docs.find((d) => d.id === 'doc-b');
  assert.ok(docB);
  docB.authorized = true;
  const round2 = await runAgentDetailed(
    gateway,
    question,
    AbortSignal.timeout(5000),
    {tools: createScopedKnowledgeTools(docs, 'space-alpha')},
  );
  assert.ok(round2.text.includes('周五'));
  assert.ok(round2.text.includes('doc-b@v2'));
  assert.ok(!round2.text.includes('周日'));

  // Persist a long-term memory referencing doc-b@v2 to verify revocation cleanup in Round 4.
  await memoryStore.saveMemory({
    workspaceId: 'space-alpha',
    userId: 'learner-1',
    scope: 'workspace',
    kind: 'fact',
    summary: '本周读书会改到周五',
    sourceRefs: [{sourceId: 'doc-b', versionId: 'v2'}],
  });

  // Round 3: Multi-agent parallel research + independent verifier comparison.
  const round3 = await runResearchVerifyWorkflow(
    gateway,
    {
      question,
      subQuestions: ['检索常规读书会安排（A）', '检索本周临时变更通知（B）'],
      tools: createScopedKnowledgeTools(docs, 'space-alpha'),
      requireVerification: true,
    },
    AbortSignal.timeout(5000),
  );
  assert.equal(round3.status, 'answered');
  assert.ok(round3.answer.includes('周五'));
  assert.ok(round3.answer.includes('doc-b@v2'));
  assert.ok(round3.answer.includes('覆盖常规周三安排'));
  assert.ok(!round3.answer.includes('周日'));
  assert.equal(
    round3.traces.filter((tr) => tr.role === 'researcher').length,
    2,
  );
  assert.equal(round3.traces.filter((tr) => tr.role === 'verifier').length, 1);
  // Multi-agent explicitly records higher turn & tool cost than single-agent baseline.
  assert.ok(round3.totalTurns > round2.turns);
  assert.ok(round3.totalToolCalls >= round2.toolCalls);

  // Round 4: Revoke Doc B v2 -> both retrieval and memory must exclude Friday, never leaking Space B Sunday.
  docB.authorized = false;
  const revokedMemories = await memoryStore.revokeBySource('space-alpha', {
    sourceId: 'doc-b',
    versionId: 'v2',
  });
  assert.equal(revokedMemories, 1);
  const remainingMemories = await memoryStore.recallMemories({
    workspaceId: 'space-alpha',
    userId: 'learner-1',
    query: '读书会',
    includeWorkspace: true,
  });
  assert.equal(remainingMemories.length, 0);

  const round4 = await runResearchVerifyWorkflow(
    gateway,
    {
      question,
      subQuestions: ['复查当前仍有效的读书会安排'],
      tools: createScopedKnowledgeTools(docs, 'space-alpha'),
      requireVerification: true,
    },
    AbortSignal.timeout(5000),
  );
  assert.equal(round4.status, 'answered');
  assert.ok(round4.answer.includes('缺少本周临时变更依据'));
  assert.ok(!round4.answer.includes('周五'));
  assert.ok(!round4.answer.includes('周日'));
});
