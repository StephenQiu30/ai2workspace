'use client';

import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {isAgentServiceDisabledError} from '@/features/assistant/assistant_helpers';
import {assistantQuestionAudit} from '@/services/generated/api/governance';

const stages: Record<string, string> = {
  registered: '已登记',
  admission: '额度检查',
  configuration: '模型配置',
  runtime: '运行器',
  authorization: '权限复核',
  history: '历史复核',
  read: '读取原文',
  search: '资料检索',
  model: '模型调用',
  verification: '引文核验',
  complete: '已完成',
  shutdown: '服务关闭',
};
const states: Record<string, string> = {
  answered: '已回答',
  insufficient: '依据不足',
  restricted: '已隐藏',
  running: '运行中',
  cancelled: '已取消',
  timeout: '超时',
  interrupted: '已中断',
  busy: '繁忙',
  conflict: '版本冲突',
  index_pending: '索引准备中',
  index_failed: '检索失败',
  invalid_answer: '引文无效',
  agent_unavailable: '智能体服务不可用',
  model_unavailable: '模型不可用',
  budget_denied: '额度受限',
  usage_pending: '用量待核对',
  usage_reconciled: '用量已核对',
  failed: '失败',
  sent: '已发送',
  unknown: '用量未知',
  known: '已确认',
  unsent: '未发送',
  simulated: '本地模拟',
};
export function QuestionAudit() {
  const [rows, setRows] = useState<Api.QuestionAudit[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">知识问答运行记录</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Button
          className="w-fit"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setRows(await assistantQuestionAudit());
              setError('');
            } catch (err: unknown) {
              setRows(undefined);
              setError(
                isAgentServiceDisabledError(err)
                  ? '当前环境未启用智能体服务。'
                  : '暂时无法读取运行记录。',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {rows ? '刷新记录' : '查看最近运行'}
        </Button>
        {error && (
          <Text as="p" role="alert">
            {error}
          </Text>
        )}
        {rows?.length === 0 && <Text as="p">暂无运行记录。</Text>}
        {rows?.map((row) => (
          <Layout key={row.id} className="grid gap-1">
            <Text as="p" className="break-all">
              {row.id} · {states[row.state] ?? row.state} ·{' '}
              {stages[row.stage] ?? row.stage}
            </Text>
            {row.attempts.map((a) => (
              <Text as="p" variant="meta" className="break-all" key={a.ordinal}>
                第 {a.ordinal} 次 · {a.provider} / {a.model} ·{' '}
                {states[a.state ?? ''] ?? a.state} · 输入 {a.promptTokens} /
                输出 {a.completionTokens} token ·{' '}
                {['sent', 'unknown'].includes(a.state ?? '')
                  ? `预占 ${a.estimateCents} 分`
                  : `${a.costCents} 分`}
                {a.providerRequestId && ` · ${a.providerRequestId}`}
              </Text>
            ))}
          </Layout>
        ))}
      </CardContent>
    </Card>
  );
}
