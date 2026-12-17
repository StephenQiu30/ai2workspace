import {getErrorMessage} from '@/lib/format';

export function formatCentsToYuan(cents?: number): string {
  if (typeof cents !== 'number' || Number.isNaN(cents)) {
    return '—';
  }
  return `¥${(cents / 100).toFixed(2)}`;
}

export function formatPricePerK(pricePerK?: number, currency?: string): string {
  if (typeof pricePerK !== 'number' || Number.isNaN(pricePerK)) {
    return '—';
  }
  const unit = currency && currency.toUpperCase() !== 'CNY' ? currency : '分';
  return `${pricePerK} ${unit}/千Token`;
}

export function getProviderLabel(providerId?: string): string {
  switch ((providerId ?? '').toLowerCase()) {
    case 'deepseek':
      return 'DeepSeek';
    case 'openrouter':
      return 'OpenRouter';
    case 'volcengine':
      return '火山引擎';
    case 'openai':
      return 'OpenAI';
    default:
      return providerId || '未指定';
  }
}

export function getReconciliationStateLabel(
  state?: Api.ReconciliationState,
): string {
  switch (state) {
    case 'pending':
      return '待自动核对';
    case 'manual_review':
      return '待人工核对';
    case 'resolved':
      return '已核对结清';
    default:
      return state ?? '未知状态';
  }
}

export function getPurposeLabel(purpose?: Api.ReservationPurpose): string {
  switch (purpose) {
    case 'agent_chat':
      return '智能问答';
    case 'index_job':
      return '知识入库索引';
    default:
      return purpose ?? '未知用途';
  }
}

export function isModelExpired(expiresAt?: string): boolean {
  if (!expiresAt) {
    return false;
  }
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) {
    return false;
  }
  return ts <= Date.now();
}

export function computeUsagePercentage(used?: number, limit?: number): number {
  if (
    typeof used !== 'number' ||
    typeof limit !== 'number' ||
    limit <= 0 ||
    Number.isNaN(used) ||
    Number.isNaN(limit)
  ) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

interface HttpErrorLike {
  response?: {
    status?: number;
    data?: {
      message?: string;
      error?: string;
    };
  };
}

export function isAgentServiceDisabledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const response = (err as HttpErrorLike).response;
  const code = response?.data?.error?.toLowerCase() ?? '';
  const msg = getErrorMessage(err, '').toLowerCase();
  return (
    code === 'agent_service_disabled' || msg.includes('agent_service_disabled')
  );
}
