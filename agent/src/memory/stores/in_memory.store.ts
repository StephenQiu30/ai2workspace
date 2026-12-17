import {randomUUID} from 'node:crypto';
import {referencesRevokedSource} from '../types.ts';
import type {
  LongTermMemoryRecord,
  MemorySourceRef,
  MemoryStorePort,
  RecallLongTermMemoryInput,
  SaveLongTermMemoryInput,
  SessionCheckpoint,
  ShortTermContext,
  ShortTermTurn,
} from '../types.ts';

function tokenize(query: string | undefined): string[] {
  if (!query) {
    return [];
  }
  const normalized = query.toLowerCase().trim();
  if (!normalized) {
    return [];
  }
  const tokens = new Set<string>();
  const segments = normalized
    .split(/[\s,，。?？!！;；:：()（）[\]【】"'“”‘’]+/)
    .filter((segment) => segment.length > 0);
  for (const segment of segments) {
    // Extract Latin/numeric words and CJK bigrams so natural Chinese sentences match.
    const words = segment.match(/[a-z0-9_-]+/g) ?? [];
    for (const word of words) {
      tokens.add(word);
    }
    const cjkRuns = segment.match(/[\u3400-\u9fff]+/g) ?? [];
    for (const run of cjkRuns) {
      const chars = Array.from(run);
      if (chars.length <= 2) {
        tokens.add(run);
      } else {
        for (let i = 0; i < chars.length - 1; i++) {
          tokens.add(chars.slice(i, i + 2).join(''));
        }
      }
    }
  }
  return Array.from(tokens);
}

function scoreRecord(
  record: LongTermMemoryRecord,
  tokens: string[],
  nowMs: number,
): number {
  const updatedMs = Date.parse(record.updatedAt);
  const ageHours = Math.max(0, (nowMs - updatedMs) / 3_600_000);
  const recencyBoost = 1 / (1 + ageHours / 168);
  const importanceWeight = record.importance * 0.4;
  if (tokens.length === 0) {
    return importanceWeight + recencyBoost;
  }
  const haystack = `${record.summary} ${record.tags.join(' ')}`.toLowerCase();
  let hits = 0;
  for (const token of tokens) {
    if (haystack.includes(token)) {
      hits++;
    }
  }
  if (hits === 0) {
    return 0;
  }
  return (hits / tokens.length) * 4 + importanceWeight + recencyBoost;
}

function sessionKey(
  workspaceId: string,
  userId: string,
  sessionId: string,
): string {
  return `${workspaceId}\0${userId}\0${sessionId}`;
}

export interface InMemoryStoreOptions {
  maxTurnsPerSession?: number;
  maxMemoriesPerWorkspace?: number;
}

/**
 * Self-contained memory store enabling the agent service to run completely
 * independently with full short-term episodic and long-term semantic memory.
 */
export class InMemoryMemoryStore implements MemoryStorePort {
  private readonly memories = new Map<string, LongTermMemoryRecord>();
  private readonly turns = new Map<string, ShortTermTurn[]>();
  private readonly checkpoints = new Map<string, SessionCheckpoint[]>();
  private readonly maxTurnsPerSession: number;
  private readonly maxMemoriesPerWorkspace: number;

  constructor(options: InMemoryStoreOptions = {}) {
    this.maxTurnsPerSession = options.maxTurnsPerSession ?? 200;
    this.maxMemoriesPerWorkspace = options.maxMemoriesPerWorkspace ?? 500;
  }

  async saveMemory(
    input: SaveLongTermMemoryInput,
  ): Promise<LongTermMemoryRecord> {
    const now = new Date().toISOString();
    const record: LongTermMemoryRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId.trim(),
      userId: input.userId.trim(),
      scope: input.scope ?? 'user',
      kind: input.kind,
      summary: input.summary.trim(),
      tags: (input.tags ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
        .slice(0, 16),
      ...(input.sourceRunId ? {sourceRunId: input.sourceRunId} : {}),
      sourceRefs: [...(input.sourceRefs ?? [])],
      importance: Math.min(5, Math.max(1, input.importance ?? 3)),
      status: 'active',
      ...(input.expiresAt ? {expiresAt: input.expiresAt} : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.memories.set(record.id, record);
    this.evictExcessMemories(record.workspaceId);
    return structuredClone(record);
  }

  async recallMemories(
    input: RecallLongTermMemoryInput,
  ): Promise<LongTermMemoryRecord[]> {
    const limit = Math.min(32, Math.max(1, input.limit ?? 8));
    const nowMs = Date.now();
    const tokens = tokenize(input.query);
    const wantedTags = (input.tags ?? []).map((t) => t.toLowerCase().trim());

    const scored: {record: LongTermMemoryRecord; score: number}[] = [];
    for (const record of this.memories.values()) {
      if (
        record.workspaceId !== input.workspaceId ||
        record.status !== 'active'
      ) {
        continue;
      }
      const visible =
        record.userId === input.userId ||
        (Boolean(input.includeWorkspace) && record.scope === 'workspace');
      if (!visible) {
        continue;
      }
      if (record.expiresAt && Date.parse(record.expiresAt) <= nowMs) {
        continue;
      }
      if (input.kind && record.kind !== input.kind) {
        continue;
      }
      if (referencesRevokedSource(record.sourceRefs, input.revokedSourceRefs)) {
        continue;
      }
      if (
        wantedTags.length > 0 &&
        !record.tags.some((t) => wantedTags.includes(t.toLowerCase()))
      ) {
        continue;
      }
      const score = scoreRecord(record, tokens, nowMs);
      if (tokens.length > 0 && score <= 0) {
        continue;
      }
      scored.push({record, score});
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return Date.parse(b.record.updatedAt) - Date.parse(a.record.updatedAt);
    });

    const nowIso = new Date(nowMs).toISOString();
    return scored.slice(0, limit).map(({record}) => {
      record.lastRecalledAt = nowIso;
      return structuredClone(record);
    });
  }

  async forgetMemory(
    workspaceId: string,
    userId: string,
    memoryId: string,
  ): Promise<void> {
    const existing = this.memories.get(memoryId);
    if (
      !existing ||
      existing.workspaceId !== workspaceId ||
      existing.userId !== userId ||
      existing.status === 'deleted'
    ) {
      throw new Error('memory_not_found');
    }
    existing.status = 'deleted';
    existing.updatedAt = new Date().toISOString();
  }

  async revokeBySource(
    workspaceId: string,
    ref: MemorySourceRef,
  ): Promise<number> {
    let count = 0;
    const nowIso = new Date().toISOString();
    for (const record of this.memories.values()) {
      if (record.workspaceId !== workspaceId || record.status !== 'active') {
        continue;
      }
      if (referencesRevokedSource(record.sourceRefs, [ref])) {
        record.status = 'revoked';
        record.updatedAt = nowIso;
        count++;
      }
    }
    return count;
  }

  async getShortTermContext(
    workspaceId: string,
    userId: string,
    sessionId: string,
    limit = 20,
    revokedSourceRefs?: MemorySourceRef[],
  ): Promise<ShortTermContext> {
    const key = sessionKey(workspaceId, userId, sessionId);
    const ckpts = this.checkpoints.get(key) ?? [];
    let latest = ckpts.at(-1);
    if (
      latest &&
      referencesRevokedSource(latest.evidenceRefs, revokedSourceRefs)
    ) {
      latest = undefined;
    }
    const allTurns = this.turns.get(key) ?? [];
    const safeTurns = allTurns
      .filter((t) => !referencesRevokedSource(t.sourceRefs, revokedSourceRefs))
      .slice(-Math.max(1, limit));
    return {
      sessionId,
      ...(latest ? {checkpoint: structuredClone(latest)} : {}),
      turns: safeTurns.map((t) => structuredClone(t)),
    };
  }

  async appendTurn(turn: ShortTermTurn): Promise<ShortTermTurn> {
    const key = sessionKey(turn.workspaceId, turn.userId, turn.sessionId);
    const list = this.turns.get(key) ?? [];
    const saved: ShortTermTurn = {
      ...turn,
      id: randomUUID(),
      turnIndex: (list.at(-1)?.turnIndex ?? 0) + 1,
      sourceRefs: [...(turn.sourceRefs ?? [])],
      createdAt: new Date().toISOString(),
    };
    list.push(saved);
    if (list.length > this.maxTurnsPerSession) {
      list.splice(0, list.length - this.maxTurnsPerSession);
    }
    this.turns.set(key, list);
    return structuredClone(saved);
  }

  async saveCheckpoint(
    checkpoint: SessionCheckpoint,
  ): Promise<SessionCheckpoint> {
    const key = sessionKey(
      checkpoint.workspaceId,
      checkpoint.userId,
      checkpoint.sessionId,
    );
    const list = this.checkpoints.get(key) ?? [];
    const saved: SessionCheckpoint = {
      ...checkpoint,
      id: randomUUID(),
      sequence: list.length + 1,
      activeSkills: [...checkpoint.activeSkills],
      evidenceRefs: [...checkpoint.evidenceRefs],
      createdAt: new Date().toISOString(),
    };
    list.push(saved);
    this.checkpoints.set(key, list);
    return structuredClone(saved);
  }

  private evictExcessMemories(workspaceId: string): void {
    const active = Array.from(this.memories.values()).filter(
      (m) => m.workspaceId === workspaceId && m.status === 'active',
    );
    if (active.length <= this.maxMemoriesPerWorkspace) {
      return;
    }
    active.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
    const excess = active.length - this.maxMemoriesPerWorkspace;
    for (const item of active.slice(0, excess)) {
      this.memories.delete(item.id);
    }
  }
}
