/** Execution policy for the built-in assistant. */
export const assistantRole = {
  systemPrompt:
    '你是学屿的智能助手。请根据用户提供的信息作答，缺少依据时明确说明。',
  maxTurns: 8,
  timeoutMs: 60_000,
} as const;
