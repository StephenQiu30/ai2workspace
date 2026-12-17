import {Inject, Injectable} from '@nestjs/common';
import {agentConfig} from '../infra/config.js';
import type {AgentConfig} from '../infra/config.js';
import {assembleContext, compactShortTermTurns} from './context_manager.js';
import type {AssembledContext} from './context_manager.js';
import {GoMemoryStore} from './go_memory_store.js';
import {InMemoryMemoryStore} from './in_memory_store.js';
import type {SkillMetadata} from '../skills/types.js';
import type {
  LongTermMemoryRecord,
  MemoryScopeContext,
  MemorySourceRef,
  MemoryStorePort,
  RecallLongTermMemoryInput,
  SaveLongTermMemoryInput,
  SessionCheckpoint,
  ShortTermContext,
  WorkingMemoryState,
} from './types.js';

const checkpointTurnThreshold = 12;

export interface PreparedMemoryContext extends AssembledContext {
  longTermMemories: LongTermMemoryRecord[];
  shortTerm?: ShortTermContext;
}

@Injectable()
export class MemoryService {
  private readonly store: MemoryStorePort;

  constructor(@Inject(agentConfig.KEY) config: AgentConfig) {
    if (config.memoryBackend) {
      this.store = new GoMemoryStore(
        config.memoryBackend.origin,
        config.memoryBackend.token,
      );
    } else {
      this.store = new InMemoryMemoryStore();
    }
  }

  getStore(): MemoryStorePort {
    return this.store;
  }

  saveMemory(
    input: SaveLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord> {
    return this.store.saveMemory(input, signal);
  }

  recallMemories(
    input: RecallLongTermMemoryInput,
    signal?: AbortSignal,
  ): Promise<LongTermMemoryRecord[]> {
    return this.store.recallMemories(input, signal);
  }

  forgetMemory(
    workspaceId: string,
    userId: string,
    memoryId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.store.forgetMemory(workspaceId, userId, memoryId, signal);
  }

  revokeBySource(
    workspaceId: string,
    ref: MemorySourceRef,
    signal?: AbortSignal,
  ): Promise<number> {
    return this.store.revokeBySource(workspaceId, ref, signal);
  }

  getShortTermContext(
    workspaceId: string,
    userId: string,
    sessionId: string,
    limit?: number,
    revokedSourceRefs?: MemorySourceRef[],
    signal?: AbortSignal,
  ): Promise<ShortTermContext> {
    return this.store.getShortTermContext(
      workspaceId,
      userId,
      sessionId,
      limit,
      revokedSourceRefs,
      signal,
    );
  }

  async prepareRunContext(
    baseSystemPrompt: string,
    scope: MemoryScopeContext,
    query: string,
    options: {
      workingMemory?: WorkingMemoryState;
      skillCatalog?: readonly SkillMetadata[];
      recommendedSkills?: readonly string[];
    } = {},
    signal?: AbortSignal,
  ): Promise<PreparedMemoryContext> {
    const [longTermMemories, shortTerm] = await Promise.all([
      this.store.recallMemories(
        {
          workspaceId: scope.workspaceId,
          userId: scope.userId,
          query,
          ...(scope.revokedSourceRefs
            ? {revokedSourceRefs: scope.revokedSourceRefs}
            : {}),
          includeWorkspace: true,
          limit: 8,
        },
        signal,
      ),
      scope.sessionId
        ? this.store.getShortTermContext(
            scope.workspaceId,
            scope.userId,
            scope.sessionId,
            20,
            scope.revokedSourceRefs,
            signal,
          )
        : Promise.resolve(undefined),
    ]);

    const assembled = assembleContext({
      baseSystemPrompt,
      ...(options.skillCatalog ? {skillCatalog: options.skillCatalog} : {}),
      ...(options.recommendedSkills
        ? {recommendedSkills: options.recommendedSkills}
        : {}),
      ...(options.workingMemory ? {workingMemory: options.workingMemory} : {}),
      longTermMemories,
      ...(shortTerm ? {shortTerm} : {}),
    });

    return {
      ...assembled,
      longTermMemories,
      ...(shortTerm ? {shortTerm} : {}),
    };
  }

  async recordCompletedTurn(
    scope: MemoryScopeContext,
    userPrompt: string,
    assistantResponse: string,
    sourceRefs: MemorySourceRef[] = [],
    activeSkills: string[] = [],
    signal?: AbortSignal,
  ): Promise<SessionCheckpoint | undefined> {
    if (!scope.sessionId) {
      return undefined;
    }
    await this.store.appendTurn(
      {
        sessionId: scope.sessionId,
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        role: 'user',
        content: userPrompt,
      },
      signal,
    );
    await this.store.appendTurn(
      {
        sessionId: scope.sessionId,
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        role: 'assistant',
        content: assistantResponse,
        sourceRefs,
      },
      signal,
    );

    const context = await this.store.getShortTermContext(
      scope.workspaceId,
      scope.userId,
      scope.sessionId,
      checkpointTurnThreshold + 4,
      scope.revokedSourceRefs,
      signal,
    );
    const covered = context.checkpoint?.coveredMessages ?? 0;
    const totalObserved =
      context.turns.at(-1)?.turnIndex ?? context.turns.length;
    if (totalObserved - covered < checkpointTurnThreshold) {
      return undefined;
    }

    const toSummarize = context.turns.slice(
      0,
      Math.max(2, context.turns.length - 4),
    );
    if (toSummarize.length === 0) {
      return undefined;
    }
    const checkpoint = compactShortTermTurns(
      scope.workspaceId,
      scope.userId,
      scope.sessionId,
      toSummarize,
      context.checkpoint,
      activeSkills,
    );
    return this.store.saveCheckpoint(checkpoint, signal);
  }
}
