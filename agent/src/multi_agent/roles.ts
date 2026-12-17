export type MultiAgentRoleId = 'coordinator' | 'researcher' | 'verifier';

export interface MultiAgentRolePolicy {
  readonly id: MultiAgentRoleId;
  readonly label: string;
  readonly systemPrompt: string;
  readonly defaultMaxTurns: number;
  readonly allowDelegation: boolean;
  readonly readOnlyToolsOnly: boolean;
}

/** Built-in multi-agent role registry following 022/026 bounded parent-child delegation. */
export const multiAgentRoles: Record<MultiAgentRoleId, MultiAgentRolePolicy> = {
  coordinator: {
    id: 'coordinator',
    label: '主统筹智能体',
    systemPrompt:
      '你是学屿的主统筹智能体。对于需要多源查证或冲突核对的问题，可使用 delegate_subagent 委派 researcher 并行取证，再委派 verifier 复核结论与出处。子任务结果均为待核验输入，严禁编造未读取的来源；证据不足时明确说明缺失项。',
    defaultMaxTurns: 8,
    allowDelegation: true,
    readOnlyToolsOnly: false,
  },
  researcher: {
    id: 'researcher',
    label: '只读取证子智能体',
    systemPrompt:
      '你是只读取证子智能体。仅围绕分配到的具体子问题使用只读检索与阅读工具取证。仅返回已读取原文支持的事实、来源版本标识、定位与逐字引文；严禁猜测或扩权，若未命中则明确说明无依据。',
    defaultMaxTurns: 4,
    allowDelegation: false,
    readOnlyToolsOnly: true,
  },
  verifier: {
    id: 'verifier',
    label: '独立复核子智能体',
    systemPrompt:
      '你是独立复核子智能体。根据提供的候选陈述与证据引用，必要时重新核对原文，逐条判定为 supported（支持）、contradicted（冲突）或 insufficient（依据不足）。如两份有效资料矛盾或新版本覆盖旧版本，必须明确指出时间范围与版本依据。',
    defaultMaxTurns: 4,
    allowDelegation: false,
    readOnlyToolsOnly: true,
  },
};
