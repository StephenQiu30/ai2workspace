import {z} from 'zod';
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

const sourceRefSchema = z.object({
  sourceId: z.string(),
  versionId: z.string(),
});

const memoryRecordSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  scope: z.enum(['user', 'workspace']),
  kind: z.enum(['preference', 'fact', 'decision', 'constraint']),
  summary: z.string(),
  tags: z.array(z.string()).default([]),
  sourceRunId: z.string().optional(),
  sourceRefs: z.array(sourceRefSchema).default([]),
  importance: z.number().int(),
  status: z.enum(['active', 'superseded', 'revoked', 'deleted']),
  expiresAt: z.string().optional(),
  lastRecalledAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const recallResponseSchema = z.object({
  memories: z.array(memoryRecordSchema),
});

const turnSchema = z.object({
  id: z.string().optional(),
  sessionId: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  turnIndex: z.number().int().optional(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  sourceRefs: z.array(sourceRefSchema).default([]),
  createdAt: z.string().optional(),
});

const checkpointSchema = z.object({
  id: z.string().optional(),
  sessionId: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  sequence: z.number().int().optional(),
  summary: z.string(),
  activeSkills: z.array(z.string()).default([]),
  evidenceRefs: z.array(sourceRefSchema).default([]),
  coveredMessages: z.number().int(),
  tokenEstimate: z.number().int(),
  createdAt: z.string().optional(),
});

const shortTermContextSchema = z.object({
  sessionId: z.string(),
  checkpoint: checkpointSchema.optional(),
  turns: z.array(turnSchema).default([]),
});

const revokeResponseSchema = z.object({
  revokedCount: z.number().int(),
});

/** HTTP adapter delegating durable memory persistence to Go's internal memory API. */
export class GoMemoryStore implements MemoryStorePort {
  constructor(
    private readonly origin: URL,
    private readonly token: string,
  ) {}

  async saveMemory(
    input: SaveLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord> {
    const response = await this.request(
      'POST',
      '/internal/agent/memories',
      input,
      signal,
    );
    return memoryRecordSchema.parse(await response.json());
  }

  async recallMemories(
    input: RecallLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord[]> {
    const response = await this.request(
      'POST',
      '/internal/agent/memories/recall',
      input,
      signal,
    );
    return recallResponseSchema.parse(await response.json()).memories;
  }

  async forgetMemory(
    workspaceId: string,
    userId: string,
    memoryId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const params = new URLSearchParams({workspaceId, userId});
    await this.request(
      'DELETE',
      `/internal/agent/memories/${encodeURIComponent(memoryId)}?${params.toString()}`,
      undefined,
      signal,
    );
  }

  async revokeBySource(
    workspaceId: string,
    ref: MemorySourceRef,
    signal?: AbortSignal,
  ): Promise<number> {
    const response = await this.request(
      'POST',
      '/internal/agent/memories/revoke-source',
      {workspaceId, sourceId: ref.sourceId, versionId: ref.versionId},
      signal,
    );
    return revokeResponseSchema.parse(await response.json()).revokedCount;
  }

  async getShortTermContext(
    workspaceId: string,
    userId: string,
    sessionId: string,
    limit = 20,
    revokedSourceRefs?: MemorySourceRef[],
    signal?: AbortSignal,
  ): Promise<ShortTermContext> {
    const params = new URLSearchParams({
      workspaceId,
      userId,
      limit: String(limit),
    });
    const response = await this.request(
      'GET',
      `/internal/agent/sessions/${encodeURIComponent(sessionId)}/context?${params.toString()}`,
      undefined,
      signal,
    );
    const parsed = shortTermContextSchema.parse(await response.json());
    const checkpoint =
      parsed.checkpoint &&
      !referencesRevokedSource(
        parsed.checkpoint.evidenceRefs,
        revokedSourceRefs,
      )
        ? parsed.checkpoint
        : undefined;
    const turns = parsed.turns.filter(
      (t) => !referencesRevokedSource(t.sourceRefs, revokedSourceRefs),
    );
    return {
      sessionId: parsed.sessionId,
      ...(checkpoint ? {checkpoint} : {}),
      turns,
    };
  }

  async appendTurn(
    turn: ShortTermTurn,
    signal?: AbortSignal,
  ): Promise<ShortTermTurn> {
    const response = await this.request(
      'POST',
      `/internal/agent/sessions/${encodeURIComponent(turn.sessionId)}/turns`,
      turn,
      signal,
    );
    return turnSchema.parse(await response.json());
  }

  async saveCheckpoint(
    checkpoint: SessionCheckpoint,
    signal?: AbortSignal,
  ): Promise<SessionCheckpoint> {
    const response = await this.request(
      'POST',
      `/internal/agent/sessions/${encodeURIComponent(checkpoint.sessionId)}/checkpoints`,
      checkpoint,
      signal,
    );
    return checkpointSchema.parse(await response.json());
  }

  private async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: object,
    signal?: AbortSignal,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(5000);
    const effectiveSignal = signal
      ? AbortSignal.any([signal, timeout])
      : timeout;
    const response = await fetch(new URL(path, this.origin), {
      method,
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + this.token,
        ...(body ? {'content-type': 'application/json'} : {}),
      },
      ...(body ? {body: JSON.stringify(body)} : {}),
      signal: effectiveSignal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Go memory API returned HTTP ${response.status}`);
    }
    return response;
  }
}
