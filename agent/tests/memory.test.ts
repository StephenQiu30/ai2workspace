import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Message} from '@earendil-works/pi-ai';
import {
  assembleContext,
  createContextTransform,
  estimateTextTokens,
} from '#agent/memory/context_manager';
import {createMemoryTools} from '#agent/memory/memory.tools';
import {InMemoryMemoryStore} from '#agent/memory/stores/in_memory.store';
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

test('InMemoryMemoryStore enforces workspace isolation, TTL expiry, relevance ranking, and source revocation', async () => {
  const store = new InMemoryMemoryStore();
  const pref = await store.saveMemory({
    workspaceId: 'ws-a',
    userId: 'u-1',
    scope: 'user',
    kind: 'preference',
    summary: '回答保持简洁，优先使用项目中文术语',
    tags: ['style', '中文'],
    importance: 5,
  });
  await store.saveMemory({
    workspaceId: 'ws-a',
    userId: 'u-2',
    scope: 'workspace',
    kind: 'fact',
    summary: '本周读书会改到周五下午三点',
    sourceRefs: [{sourceId: 'doc-b', versionId: 'v2'}],
    importance: 4,
  });
  await store.saveMemory({
    workspaceId: 'ws-b',
    userId: 'u-1',
    scope: 'user',
    kind: 'fact',
    summary: '空间乙的活动在周日举行',
    importance: 5,
  });
  await store.saveMemory({
    workspaceId: 'ws-a',
    userId: 'u-1',
    scope: 'user',
    kind: 'fact',
    summary: '已经过期的临时记录',
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });

  const recalled = await store.recallMemories({
    workspaceId: 'ws-a',
    userId: 'u-1',
    includeWorkspace: true,
    limit: 10,
  });
  assert.equal(recalled.length, 2);
  assert.ok(recalled.every((m) => m.workspaceId === 'ws-a'));
  assert.ok(!recalled.some((m) => m.summary.includes('周日')));
  assert.ok(!recalled.some((m) => m.summary.includes('已过期')));

  const queryMatch = await store.recallMemories({
    workspaceId: 'ws-a',
    userId: 'u-1',
    query: '读书会 周五',
    includeWorkspace: true,
  });
  assert.equal(queryMatch.length, 1);
  assert.ok(queryMatch[0]?.summary.includes('周五'));

  // Revoking doc-b v2 removes dependent long-term memory immediately.
  const revokedCount = await store.revokeBySource('ws-a', {
    sourceId: 'doc-b',
    versionId: 'v2',
  });
  assert.equal(revokedCount, 1);
  const afterRevoke = await store.recallMemories({
    workspaceId: 'ws-a',
    userId: 'u-1',
    query: '读书会',
    includeWorkspace: true,
  });
  assert.equal(afterRevoke.length, 0);

  await store.forgetMemory('ws-a', 'u-1', pref.id);
  const afterForget = await store.recallMemories({
    workspaceId: 'ws-a',
    userId: 'u-1',
    includeWorkspace: true,
  });
  assert.equal(afterForget.length, 0);
});

test('ContextManager performs L1 tool micro-trimming and L2 rolling compaction with skill preservation', async () => {
  assert.ok(estimateTextTokens('你好世界hello') > 0);
  const assembled = assembleContext({
    baseSystemPrompt: '基础角色提示词',
    workingMemory: {
      activeSkills: ['citation-audit'],
      scratchpad: [],
      evidencePins: [],
    },
    longTermMemories: [
      {
        id: 'm1',
        workspaceId: 'ws-1',
        userId: 'u-1',
        scope: 'user',
        kind: 'preference',
        summary: '输出使用表格',
        tags: ['format'],
        sourceRefs: [],
        importance: 4,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    shortTerm: {
      sessionId: 's-1',
      checkpoint: {
        sessionId: 's-1',
        workspaceId: 'ws-1',
        userId: 'u-1',
        sequence: 1,
        summary: '此前确认主角名阿澜',
        activeSkills: ['citation-audit'],
        evidenceRefs: [],
        coveredMessages: 6,
        tokenEstimate: 30,
      },
      turns: [
        {
          sessionId: 's-1',
          workspaceId: 'ws-1',
          userId: 'u-1',
          role: 'user',
          content: '继续分析第一场',
        },
      ],
    },
  });
  assert.ok(assembled.systemPrompt.includes('基础角色提示词'));
  assert.ok(assembled.systemPrompt.includes('citation-audit'));
  assert.ok(assembled.systemPrompt.includes('<recalled_long_term_memory>'));
  assert.equal(assembled.initialMessages.length, 2);

  // L1 micro-trimming + L2 rolling compaction test under a tight synthetic window.
  let compactedEvents = 0;
  const transform = createContextTransform({
    contextWindow: 300,
    microTrimRatio: 0.4,
    compactRatio: 0.7,
    keepRecentMessages: 2,
    trimmedToolChars: 80,
    activeSkills: ['citation-audit'],
    onCompacted: () => {
      compactedEvents++;
    },
  });

  const messages: Message[] = [
    {role: 'user', content: '第一轮问题', timestamp: 1},
    {
      role: 'toolResult',
      toolCallId: 'tc-1',
      toolName: 'read',
      content: [{type: 'text', text: '很长的文档正文'.repeat(120)}],
      isError: false,
      timestamp: 2,
    },
    {role: 'user', content: '第二轮补充细节'.repeat(30), timestamp: 3},
    {role: 'user', content: '第三轮追问', timestamp: 4},
    {role: 'user', content: '最新一轮问题', timestamp: 5},
  ];

  const transformed = await transform(messages);
  assert.equal(compactedEvents, 1);
  assert.equal(transformed.length, 3); // 1 compacted checkpoint + 2 recent messages
  const checkpointMsg = transformed[0] as Message;
  assert.equal(checkpointMsg.role, 'user');
  const checkpointText =
    typeof checkpointMsg.content === 'string'
      ? checkpointMsg.content
      : checkpointMsg.content
          .map((p) => (p.type === 'text' ? p.text : ''))
          .join('');
  assert.ok(checkpointText.includes('<compacted_context'));
  assert.ok(checkpointText.includes('citation-audit'));
});

test('memory tools enforce caller scope and complete save/recall/forget cycle', async () => {
  const store = new InMemoryMemoryStore();
  const tools = createMemoryTools(store, {
    workspaceId: 'ws-1',
    userId: 'u-1',
  });
  const saveTool = tools.find((t) => t.name === 'save_memory');
  const recallTool = tools.find((t) => t.name === 'recall_memory');
  const forgetTool = tools.find((t) => t.name === 'forget_memory');
  assert.ok(saveTool && recallTool && forgetTool);

  const savedResult = await saveTool.execute('c1', {
    kind: 'constraint',
    summary: '所有分镜时长不超过 6 秒',
    tags: ['storyboard'],
    importance: 5,
  });
  const savedJson = JSON.parse(
    savedResult.content[0]?.type === 'text'
      ? savedResult.content[0].text
      : '{}',
  ) as {id: string; saved: boolean};
  assert.equal(savedJson.saved, true);

  const recalledResult = await recallTool.execute('c2', {query: '分镜'});
  const recalledJson = JSON.parse(
    recalledResult.content[0]?.type === 'text'
      ? recalledResult.content[0].text
      : '{}',
  ) as {count: number; memories: {id: string; summary: string}[]};
  assert.equal(recalledJson.count, 1);
  assert.equal(recalledJson.memories[0]?.id, savedJson.id);

  await forgetTool.execute('c3', {memoryId: savedJson.id});
  const afterForget = await recallTool.execute('c4', {query: '分镜'});
  const afterJson = JSON.parse(
    afterForget.content[0]?.type === 'text'
      ? afterForget.content[0].text
      : '{}',
  ) as {count: number};
  assert.equal(afterJson.count, 0);
});

test('POST /internal/runs integrates short-term continuity, long-term memory recall, and MemoryController API', async (t) => {
  const seenRequests: string[] = [];
  const realFetch = globalThis.fetch;
  const fixtureFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname !== 'ai-gateway.vercel.sh') {
      return realFetch(input, init);
    }
    const rawBody = await request.text();
    seenRequests.push(rawBody);
    const turnNo = seenRequests.length;
    return sseResponse([
      {type: 'text-start', id: 't1'},
      {type: 'text-delta', id: 't1', delta: `第${turnNo}轮答复`},
      {type: 'text-end', id: 't1'},
      {
        type: 'finish',
        finishReason: {unified: 'stop', raw: 'stop'},
        usage: {inputTokens: {total: 12}, outputTokens: {total: 6}},
      },
    ]);
  };
  t.mock.method(globalThis, 'fetch', fixtureFetch);

  const app = await createTestApp({
    token: 'mem-token',
    gateway: {apiKey: 'fixture-key', modelId: 'fixture/model'},
  });
  try {
    // Seed a long-term memory through the internal MemoryController API.
    const created = await app.inject({
      method: 'POST',
      url: '/internal/memories',
      headers: {authorization: 'Bearer mem-token'},
      payload: {
        workspaceId: 'ws-alpha',
        userId: 'user-7',
        kind: 'preference',
        summary: '优先使用要点列表回答分镜问题',
        tags: ['分镜'],
      },
    });
    assert.equal(created.statusCode, 201, created.body);

    // Turn 1: recalls long-term memory and records turn 1 in short-term memory.
    const r1 = await app.inject({
      method: 'POST',
      url: '/internal/runs',
      headers: {authorization: 'Bearer mem-token'},
      payload: {
        prompt: '帮我看一下分镜结构',
        workspaceId: 'ws-alpha',
        userId: 'user-7',
        sessionId: 'sess-alpha',
      },
    });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.deepEqual(r1.json(), {text: '第1轮答复'});
    assert.ok(seenRequests[0]?.includes('优先使用要点列表回答分镜问题'));

    // Turn 2: automatically includes short-term turn 1 history in the model transcript.
    const r2 = await app.inject({
      method: 'POST',
      url: '/internal/runs',
      headers: {authorization: 'Bearer mem-token'},
      payload: {
        prompt: '接着刚才的内容继续细化',
        workspaceId: 'ws-alpha',
        userId: 'user-7',
        sessionId: 'sess-alpha',
      },
    });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.ok(seenRequests[1]?.includes('帮我看一下分镜结构'));
    assert.ok(seenRequests[1]?.includes('第1轮答复'));

    // Session memory endpoint reflects persisted short-term turns.
    const sessionMem = await app.inject({
      method: 'GET',
      url: '/internal/sessions/sess-alpha/memory?workspaceId=ws-alpha&userId=user-7',
      headers: {authorization: 'Bearer mem-token'},
    });
    assert.equal(sessionMem.statusCode, 200, sessionMem.body);
    const body = sessionMem.json() as {
      turns: {role: string; content: string}[];
    };
    assert.equal(body.turns.length, 4);
  } finally {
    await app.close();
  }
});
