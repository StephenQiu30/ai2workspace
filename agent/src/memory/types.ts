export type MemoryScope = 'user' | 'workspace';

export type MemoryKind = 'preference' | 'fact' | 'decision' | 'constraint';

export type MemoryStatus = 'active' | 'superseded' | 'revoked' | 'deleted';

export interface MemorySourceRef {
  sourceId: string;
  versionId: string;
}

export interface MemoryScopeContext {
  workspaceId: string;
  userId: string;
  sessionId?: string;
  revokedSourceRefs?: MemorySourceRef[];
}

export interface WorkingMemoryState {
  activeSkills: string[];
  scratchpad: string[];
  evidencePins: MemorySourceRef[];
}

export interface LongTermMemoryRecord {
  id: string;
  workspaceId: string;
  userId: string;
  scope: MemoryScope;
  kind: MemoryKind;
  summary: string;
  tags: string[];
  sourceRunId?: string;
  sourceRefs: MemorySourceRef[];
  importance: number;
  status: MemoryStatus;
  expiresAt?: string;
  lastRecalledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveLongTermMemoryInput {
  workspaceId: string;
  userId: string;
  scope?: MemoryScope;
  kind: MemoryKind;
  summary: string;
  tags?: string[];
  sourceRunId?: string;
  sourceRefs?: MemorySourceRef[];
  importance?: number;
  expiresAt?: string;
}

export interface RecallLongTermMemoryInput {
  workspaceId: string;
  userId: string;
  query?: string;
  kind?: MemoryKind;
  tags?: string[];
  revokedSourceRefs?: MemorySourceRef[];
  limit?: number;
  includeWorkspace?: boolean;
}

export interface ShortTermTurn {
  id?: string;
  sessionId: string;
  workspaceId: string;
  userId: string;
  turnIndex?: number;
  role: 'user' | 'assistant';
  content: string;
  sourceRefs?: MemorySourceRef[];
  createdAt?: string;
}

export interface SessionCheckpoint {
  id?: string;
  sessionId: string;
  workspaceId: string;
  userId: string;
  sequence?: number;
  summary: string;
  activeSkills: string[];
  evidenceRefs: MemorySourceRef[];
  coveredMessages: number;
  tokenEstimate: number;
  createdAt?: string;
}

export interface ShortTermContext {
  sessionId: string;
  checkpoint?: SessionCheckpoint;
  turns: ShortTermTurn[];
}

export interface MemoryStorePort {
  saveMemory(
    input: SaveLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord>;
  recallMemories(
    input: RecallLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord[]>;
  forgetMemory(
    workspaceId: string,
    userId: string,
    memoryId: string,
    signal?: AbortSignal,
  ): Promise<void>;
  revokeBySource(
    workspaceId: string,
    ref: MemorySourceRef,
    signal?: AbortSignal,
  ): Promise<number>;
  getShortTermContext(
    workspaceId: string,
    userId: string,
    sessionId: string,
    limit?: number,
    revokedSourceRefs?: MemorySourceRef[],
    signal?: AbortSignal,
  ): Promise<ShortTermContext>;
  appendTurn(turn: ShortTermTurn, signal?: AbortSignal): Promise<ShortTermTurn>;
  saveCheckpoint(
    checkpoint: SessionCheckpoint,
    signal?: AbortSignal,
  ): Promise<SessionCheckpoint>;
}

/** Reports whether any source reference matches a revoked source/version pair. */
export function referencesRevokedSource(
  refs: readonly MemorySourceRef[] | undefined,
  revoked: readonly MemorySourceRef[] | undefined,
): boolean {
  if (!refs?.length || !revoked?.length) {
    return false;
  }
  return refs.some((ref) =>
    revoked.some(
      (rev) =>
        ref.sourceId === rev.sourceId &&
        (rev.versionId === '' || ref.versionId === rev.versionId),
    ),
  );
}
