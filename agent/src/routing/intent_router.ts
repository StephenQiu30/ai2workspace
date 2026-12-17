import type {
  AgentLoopTurnUpdate,
  PrepareNextTurnContext,
} from '@earendil-works/pi-agent-core';
import type {ThinkingLevel} from '@earendil-works/pi-ai';
import {z} from 'zod';
import type {SkillMetadata} from '../capabilities/skills/types.ts';

export type IntentMode =
  'direct_chat' | 'grounded_qa' | 'tool_action' | 'deep_research' | 'clarify';

export type TaskComplexity = 'simple' | 'standard' | 'complex';

export interface RouteDecision {
  mode: IntentMode;
  complexity: TaskComplexity;
  thinkingLevel: ThinkingLevel;
  recommendedSkills: string[];
  estimatedRisk: 'read_only' | 'has_side_effect';
  tier: 'L0' | 'L1';
  reason: string;
}

export const routeDecisionSchema = z.object({
  mode: z.enum([
    'direct_chat',
    'grounded_qa',
    'tool_action',
    'deep_research',
    'clarify',
  ]),
  complexity: z.enum(['simple', 'standard', 'complex']),
  recommendedSkills: z.array(z.string()).default([]),
  estimatedRisk: z.enum(['read_only', 'has_side_effect']).default('read_only'),
  reason: z.string().default(''),
});

export interface RouteInput {
  prompt: string;
  forcedMode?: IntentMode;
  explicitSkillIds?: string[];
  availableSkills?: readonly SkillMetadata[];
  hasKnowledgeTools?: boolean;
  hasExternalTools?: boolean;
}

export type SemanticClassifier = (
  input: RouteInput,
  signal?: AbortSignal,
) => Promise<z.infer<typeof routeDecisionSchema>>;

const greetingPattern =
  /^(?:你好|您好|hi|hello|hey|早上好|晚上好|谢谢|感谢|测试|ping)[!！?？。.\s]*$/i;
const writeRiskPattern =
  /(?:删除|移除|清空|覆盖|发布|撤回|修改|更新|写入|提交|delete|remove|drop|publish|revoke|update|write)/i;
const researchPattern =
  /(?:对比|比较|核查|复核|全面分析|逐条|冲突|矛盾|多份|历史版本|审查|评审|compare|audit|verify|conflict)/i;
const qaPattern =
  /(?:出处|原文|设定|剧本|分镜|文档|资料|知识库|哪里写|第几|是谁|什么道具|source|citation|quote|doc)/i;

export function thinkingLevelForComplexity(
  complexity: TaskComplexity,
): ThinkingLevel {
  switch (complexity) {
    case 'simple':
      return 'minimal';
    case 'standard':
      return 'low';
    case 'complex':
      return 'medium';
  }
}

function matchCandidateSkills(
  prompt: string,
  skills: readonly SkillMetadata[],
): string[] {
  if (skills.length === 0) {
    return [];
  }
  const lower = prompt.toLowerCase();
  const matched: string[] = [];
  for (const skill of skills) {
    const keywords = [
      skill.id.toLowerCase(),
      skill.name.toLowerCase(),
      ...skill.tags.map((t) => t.toLowerCase()),
    ];
    if (keywords.some((kw) => kw.length >= 2 && lower.includes(kw))) {
      matched.push(skill.id);
    }
  }
  return matched.slice(0, 3);
}

/**
 * Tiered AI-native intent router:
 * - L0: Deterministic fast-path (explicit slash skills, forced modes, trivial greetings).
 * - L1: Optional lightweight semantic LLM classifier with deterministic heuristic fallback.
 */
export async function routeIntent(
  input: RouteInput,
  options: {classifier?: SemanticClassifier; signal?: AbortSignal} = {},
): Promise<RouteDecision> {
  const prompt = input.prompt.trim();
  const skills = input.availableSkills ?? [];
  const allowedSkillIds = new Set(skills.map((s) => s.id));
  const risk: 'read_only' | 'has_side_effect' = writeRiskPattern.test(prompt)
    ? 'has_side_effect'
    : 'read_only';

  // L0-1: Explicit forced mode from product surface.
  if (input.forcedMode) {
    const complexity: TaskComplexity =
      input.forcedMode === 'deep_research'
        ? 'complex'
        : input.forcedMode === 'direct_chat'
          ? 'simple'
          : 'standard';
    const explicit = (input.explicitSkillIds ?? []).filter((id) =>
      allowedSkillIds.has(id),
    );
    return {
      mode: input.forcedMode,
      complexity,
      thinkingLevel: thinkingLevelForComplexity(complexity),
      recommendedSkills:
        explicit.length > 0 ? explicit : matchCandidateSkills(prompt, skills),
      estimatedRisk: risk,
      tier: 'L0',
      reason: 'explicit_mode',
    };
  }

  // L0-2: Slash skill invocation (e.g. "/citation-audit 检查这段引用").
  const slashMatch = /^\/([a-z0-9][a-z0-9_-]{0,63})\b/i.exec(prompt);
  if (slashMatch?.[1] && allowedSkillIds.has(slashMatch[1])) {
    return {
      mode: 'tool_action',
      complexity: 'standard',
      thinkingLevel: 'low',
      recommendedSkills: [slashMatch[1]],
      estimatedRisk: risk,
      tier: 'L0',
      reason: 'explicit_slash_skill',
    };
  }

  // L0-3: Trivial greetings / health pings skip routing model overhead.
  if (greetingPattern.test(prompt)) {
    return {
      mode: 'direct_chat',
      complexity: 'simple',
      thinkingLevel: 'minimal',
      recommendedSkills: [],
      estimatedRisk: 'read_only',
      tier: 'L0',
      reason: 'trivial_greeting',
    };
  }

  // L1-A: Optional lightweight semantic classifier via Model Gateway.
  if (options.classifier) {
    try {
      const classified = routeDecisionSchema.parse(
        await options.classifier(input, options.signal),
      );
      const filteredSkills = classified.recommendedSkills.filter((id) =>
        allowedSkillIds.has(id),
      );
      return {
        mode: classified.mode,
        complexity: classified.complexity,
        thinkingLevel: thinkingLevelForComplexity(classified.complexity),
        recommendedSkills: filteredSkills,
        estimatedRisk:
          risk === 'has_side_effect'
            ? 'has_side_effect'
            : classified.estimatedRisk,
        tier: 'L1',
        reason: classified.reason || 'semantic_classifier',
      };
    } catch {
      // Fall through cleanly to deterministic L1 heuristic without blocking the run.
    }
  }

  // L1-B: Deterministic semantic heuristic fallback.
  const recommendedSkills = matchCandidateSkills(prompt, skills);
  if (researchPattern.test(prompt) || prompt.length > 300) {
    return {
      mode: 'deep_research',
      complexity: 'complex',
      thinkingLevel: 'medium',
      recommendedSkills,
      estimatedRisk: risk,
      tier: 'L1',
      reason: 'complex_research_heuristic',
    };
  }
  if (input.hasKnowledgeTools && qaPattern.test(prompt)) {
    return {
      mode: 'grounded_qa',
      complexity: 'standard',
      thinkingLevel: 'low',
      recommendedSkills,
      estimatedRisk: risk,
      tier: 'L1',
      reason: 'grounded_qa_heuristic',
    };
  }
  if (
    risk === 'has_side_effect' ||
    recommendedSkills.length > 0 ||
    input.hasExternalTools
  ) {
    return {
      mode: 'tool_action',
      complexity: 'standard',
      thinkingLevel: 'low',
      recommendedSkills,
      estimatedRisk: risk,
      tier: 'L1',
      reason: 'tool_action_heuristic',
    };
  }
  return {
    mode: 'direct_chat',
    complexity: 'simple',
    thinkingLevel: 'minimal',
    recommendedSkills,
    estimatedRisk: 'read_only',
    tier: 'L1',
    reason: 'default_direct_chat',
  };
}

/**
 * L2 in-loop escalation hook: upgrades thinkingLevel dynamically when tool calls
 * return errors or multiple tool rounds fail to converge.
 */
export function createInLoopEscalation(
  initialLevel: ThinkingLevel,
): (turn: PrepareNextTurnContext) => AgentLoopTurnUpdate | undefined {
  let currentLevel: ThinkingLevel = initialLevel;
  let toolRounds = 0;

  const nextHigher = (level: ThinkingLevel): ThinkingLevel => {
    switch (level) {
      case 'minimal':
        return 'low';
      case 'low':
        return 'medium';
      case 'medium':
      case 'high':
      case 'xhigh':
      case 'max':
        return 'high';
    }
  };

  return (turn) => {
    if (turn.toolResults.length === 0) {
      return undefined;
    }
    toolRounds++;
    const hasToolError = turn.toolResults.some((result) => result.isError);
    if (hasToolError || toolRounds >= 3) {
      const escalated = nextHigher(currentLevel);
      if (escalated !== currentLevel) {
        currentLevel = escalated;
        return {thinkingLevel: escalated};
      }
    }
    return undefined;
  };
}
