import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {z} from 'zod';
import {ServiceTokenGuard} from '../common/guards/service_token.guard.js';
import {MemoryService} from './memory.service.js';

const sourceRefSchema = z.strictObject({
  sourceId: z.string().trim().min(1).max(128),
  versionId: z.string().trim().max(128),
});

const saveMemoryRequest = z.strictObject({
  workspaceId: z.string().trim().min(1).max(128),
  userId: z.string().trim().min(1).max(64),
  scope: z.enum(['user', 'workspace']).optional(),
  kind: z.enum(['preference', 'fact', 'decision', 'constraint']),
  summary: z.string().trim().min(1).max(2000),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  sourceRunId: z.string().trim().max(128).optional(),
  sourceRefs: z.array(sourceRefSchema).max(32).optional(),
  importance: z.number().int().min(1).max(5).optional(),
  expiresAt: z.iso.datetime().optional(),
});

const recallMemoryRequest = z.strictObject({
  workspaceId: z.string().trim().min(1).max(128),
  userId: z.string().trim().min(1).max(64),
  query: z.string().trim().max(512).optional(),
  kind: z.enum(['preference', 'fact', 'decision', 'constraint']).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  revokedSourceRefs: z.array(sourceRefSchema).max(64).optional(),
  limit: z.number().int().min(1).max(32).optional(),
  includeWorkspace: z.boolean().optional(),
});

const revokeSourceRequest = z.strictObject({
  workspaceId: z.string().trim().min(1).max(128),
  sourceId: z.string().trim().min(1).max(128),
  versionId: z.string().trim().max(128).optional(),
});

@Controller('internal')
@UseGuards(ServiceTokenGuard)
export class MemoryController {
  constructor(private readonly memory: MemoryService) {}

  @Post('memories')
  @HttpCode(HttpStatus.CREATED)
  async save(@Body() body: unknown) {
    const parsed = saveMemoryRequest.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({error: '长期记忆参数无效'});
    }
    return this.memory.saveMemory(parsed.data);
  }

  @Post('memories/recall')
  @HttpCode(HttpStatus.OK)
  async recall(@Body() body: unknown) {
    const parsed = recallMemoryRequest.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({error: '记忆召回参数无效'});
    }
    const memories = await this.memory.recallMemories(parsed.data);
    return {memories};
  }

  @Delete('memories/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forget(
    @Param('id') id: string,
    @Query('workspaceId') workspaceId?: string,
    @Query('userId') userId?: string,
  ) {
    if (!workspaceId?.trim() || !userId?.trim() || !id.trim()) {
      throw new BadRequestException({error: '缺少 workspaceId 或 userId'});
    }
    try {
      await this.memory.forgetMemory(
        workspaceId.trim(),
        userId.trim(),
        id.trim(),
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'memory_not_found') {
        throw new NotFoundException({error: '记忆记录不存在'});
      }
      throw error;
    }
  }

  @Post('memories/revoke-source')
  @HttpCode(HttpStatus.OK)
  async revokeBySource(@Body() body: unknown) {
    const parsed = revokeSourceRequest.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({error: '来源撤权参数无效'});
    }
    const revokedCount = await this.memory.revokeBySource(
      parsed.data.workspaceId,
      {
        sourceId: parsed.data.sourceId,
        versionId: parsed.data.versionId ?? '',
      },
    );
    return {revokedCount};
  }

  @Get('sessions/:sessionId/memory')
  async getSessionMemory(
    @Param('sessionId') sessionId: string,
    @Query('workspaceId') workspaceId?: string,
    @Query('userId') userId?: string,
    @Query('limit') limitRaw?: string,
  ) {
    if (!workspaceId?.trim() || !userId?.trim() || !sessionId.trim()) {
      throw new BadRequestException({error: '缺少会话或空间标识'});
    }
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 20;
    return this.memory.getShortTermContext(
      workspaceId.trim(),
      userId.trim(),
      sessionId.trim(),
      Number.isFinite(limit) && limit > 0 ? limit : 20,
    );
  }
}
