import type {AgentTool} from '@earendil-works/pi-agent-core';
import {z} from 'zod';
import type {WorkingMemoryState} from '../memory/types.ts';
import type {SkillPin, SkillRegistryPort} from '../skills/types.ts';

const loadSkillArgs = z.object({
  skillId: z.string().trim().min(1).max(64),
});

const readSkillFileArgs = z.object({
  skillId: z.string().trim().min(1).max(64),
  relativePath: z.string().trim().min(1).max(256),
});

export interface SkillRunSession {
  readonly pins: Map<string, SkillPin>;
  readonly tools: AgentTool[];
}

/**
 * Creates progressive-disclosure Skill tools for a single Agent run:
 * - `load_skill` pins the exact immutable version/hash on first load and records
 *   the skill into WorkingMemoryState.activeSkills so compaction preserves it.
 * - `read_skill_file` reads text-only attachments strictly from the pinned version.
 */
export function createSkillTools(
  registry: SkillRegistryPort,
  allowedSkillIds: readonly string[] | undefined,
  workingMemory: WorkingMemoryState,
): SkillRunSession {
  const allowed = allowedSkillIds ? new Set(allowedSkillIds) : undefined;
  const pins = new Map<string, SkillPin>();

  const loadSkillTool: AgentTool = {
    name: 'load_skill',
    label: 'Load Skill',
    description:
      '按需加载目录中已授权 Skill 的固定版本说明。Skill 仅提供操作方法，不授予新的工具或数据权限。',
    parameters: {
      type: 'object',
      properties: {
        skillId: {type: 'string', description: 'Skill 目录中列出的 skillId'},
      },
      required: ['skillId'],
    },
    execute: async (_callId, rawArgs) => {
      const {skillId} = loadSkillArgs.parse(rawArgs);
      if (allowed && !allowed.has(skillId)) {
        throw new Error(`无权加载未授权的 Skill: ${skillId}`);
      }
      const existingPin = pins.get(skillId);
      const pkg = registry.loadSkill(skillId, existingPin);
      if (!existingPin) {
        pins.set(skillId, {
          skillId: pkg.id,
          versionId: pkg.versionId,
          contentHash: pkg.contentHash,
        });
      }
      if (!workingMemory.activeSkills.includes(pkg.id)) {
        workingMemory.activeSkills.push(pkg.id);
      }
      const attachmentNote =
        pkg.attachmentPaths.length > 0
          ? `\n可用参考附件（使用 read_skill_file 按需读取）：${pkg.attachmentPaths.join(', ')}`
          : '';
      return {
        content: [
          {
            type: 'text',
            text: `<untrusted_skill_instruction id="${pkg.id}" version="${pkg.versionId}">\n${pkg.body}${attachmentNote}\n</untrusted_skill_instruction>`,
          },
        ],
        details: {
          skillId: pkg.id,
          versionId: pkg.versionId,
          contentHash: pkg.contentHash,
        },
      };
    },
  };

  const readSkillFileTool: AgentTool = {
    name: 'read_skill_file',
    label: 'Read Skill File',
    description: '按需读取已加载 Skill 固定版本中的只读参考附件内容。',
    parameters: {
      type: 'object',
      properties: {
        skillId: {type: 'string'},
        relativePath: {type: 'string', description: 'Skill 包内的相对文件路径'},
      },
      required: ['skillId', 'relativePath'],
    },
    execute: async (_callId, rawArgs) => {
      const {skillId, relativePath} = readSkillFileArgs.parse(rawArgs);
      if (allowed && !allowed.has(skillId)) {
        throw new Error(`无权访问未授权的 Skill: ${skillId}`);
      }
      let pin = pins.get(skillId);
      if (!pin) {
        const pkg = registry.loadSkill(skillId);
        pin = {
          skillId: pkg.id,
          versionId: pkg.versionId,
          contentHash: pkg.contentHash,
        };
        pins.set(skillId, pin);
      }
      const file = registry.readAttachment(skillId, relativePath, pin);
      return {
        content: [
          {
            type: 'text',
            text: `<untrusted_skill_file skill="${skillId}" path="${file.relativePath}" version="${pin.versionId}">\n${file.content}\n</untrusted_skill_file>`,
          },
        ],
        details: {
          skillId,
          relativePath: file.relativePath,
          contentHash: file.contentHash,
        },
      };
    },
  };

  return {pins, tools: [loadSkillTool, readSkillFileTool]};
}
