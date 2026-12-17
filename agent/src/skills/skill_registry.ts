import {isSafeRelativeSkillPath, sha256Hex} from './skill_loader.ts';
import {requiredRuntimeTag} from './types.ts';
import type {
  SkillAttachment,
  SkillMetadata,
  SkillPackage,
  SkillPin,
  SkillRegistryPort,
} from './types.ts';

export class SkillNotFoundError extends Error {
  constructor(skillId: string) {
    super(`Skill not available: ${skillId}`);
    this.name = 'SkillNotFoundError';
  }
}

export class SkillIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SkillIntegrityError';
  }
}

/**
 * Versioned Skill registry implementing progressive disclosure and per-run version pinning:
 * - Only approved runtime skills are registered.
 * - Publishing a new version keeps previous immutable versions accessible for in-flight pinned runs.
 */
export class InMemorySkillRegistry implements SkillRegistryPort {
  private readonly currentById = new Map<string, string>();
  private readonly versions = new Map<string, SkillPackage>();

  register(pkg: SkillPackage): SkillPackage {
    if (pkg.runtimeTag !== requiredRuntimeTag) {
      throw new SkillIntegrityError(
        `Skill ${pkg.id} is missing runtime tag ${requiredRuntimeTag}`,
      );
    }
    const existingVersion = this.versions.get(pkg.versionId);
    if (existingVersion && existingVersion.contentHash === pkg.contentHash) {
      this.currentById.set(pkg.id, pkg.versionId);
      return structuredClone(existingVersion);
    }
    this.versions.set(pkg.versionId, structuredClone(pkg));
    this.currentById.set(pkg.id, pkg.versionId);
    return structuredClone(pkg);
  }

  registerInline(input: {
    id: string;
    name: string;
    description: string;
    body: string;
    tags?: string[];
    recommendedTools?: string[];
    attachments?: Record<string, string>;
  }): SkillPackage {
    const attachments: Record<string, SkillAttachment> = {};
    for (const [relPath, content] of Object.entries(input.attachments ?? {})) {
      if (!isSafeRelativeSkillPath(relPath)) {
        throw new SkillIntegrityError(
          `Invalid skill attachment path: ${relPath}`,
        );
      }
      attachments[relPath] = {
        relativePath: relPath,
        contentHash: sha256Hex(content),
        content,
      };
    }
    const attachmentPaths = Object.keys(attachments).sort();
    const contentHash = sha256Hex(
      JSON.stringify({
        id: input.id,
        name: input.name,
        description: input.description,
        body: input.body,
        attachments: attachmentPaths.map((p) => [
          p,
          attachments[p]?.contentHash,
        ]),
      }),
    );
    return this.register({
      id: input.id,
      name: input.name,
      description: input.description,
      runtimeTag: requiredRuntimeTag,
      versionId: `${input.id}@${contentHash.slice(0, 12)}`,
      contentHash,
      tags: [...(input.tags ?? [])],
      recommendedTools: [...(input.recommendedTools ?? [])],
      attachmentPaths,
      body: input.body,
      attachments,
    });
  }

  listCatalog(allowedIds?: readonly string[]): SkillMetadata[] {
    const allowed = allowedIds ? new Set(allowedIds) : undefined;
    const out: SkillMetadata[] = [];
    for (const [skillId, versionId] of this.currentById.entries()) {
      if (allowed && !allowed.has(skillId)) {
        continue;
      }
      const pkg = this.versions.get(versionId);
      if (!pkg) {
        continue;
      }
      out.push({
        id: pkg.id,
        name: pkg.name,
        description: pkg.description,
        versionId: pkg.versionId,
        contentHash: pkg.contentHash,
        tags: [...pkg.tags],
        recommendedTools: [...pkg.recommendedTools],
        attachmentPaths: [...pkg.attachmentPaths],
      });
    }
    out.sort((a, b) => a.id.localeCompare(b.id));
    return out;
  }

  loadSkill(skillId: string, pinned?: SkillPin): SkillPackage {
    const versionId = pinned?.versionId ?? this.currentById.get(skillId);
    if (!versionId) {
      throw new SkillNotFoundError(skillId);
    }
    const pkg = this.versions.get(versionId);
    if (!pkg || pkg.id !== skillId) {
      throw new SkillNotFoundError(skillId);
    }
    if (pinned && pkg.contentHash !== pinned.contentHash) {
      throw new SkillIntegrityError(
        `Pinned hash mismatch for skill ${skillId}`,
      );
    }
    return structuredClone(pkg);
  }

  readAttachment(
    skillId: string,
    relativePath: string,
    pinned: SkillPin,
  ): SkillAttachment {
    if (!isSafeRelativeSkillPath(relativePath)) {
      throw new SkillIntegrityError(`Unsafe attachment path: ${relativePath}`);
    }
    const pkg = this.loadSkill(skillId, pinned);
    const attachment = pkg.attachments[relativePath];
    if (!attachment) {
      throw new SkillNotFoundError(`${skillId}/${relativePath}`);
    }
    if (sha256Hex(attachment.content) !== attachment.contentHash) {
      throw new SkillIntegrityError(
        `Attachment hash mismatch for ${skillId}/${relativePath}`,
      );
    }
    return structuredClone(attachment);
  }
}
