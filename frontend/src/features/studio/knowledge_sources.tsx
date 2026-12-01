'use client';

import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardContent, CardTitle} from '@/components/ui/card';
import {
  studioListEvidenceSources,
  studioSetEvidenceGrant,
  studioRetryEvidenceIndex,
} from '@/services/generated/api/studio';

const purposes = {
  production: '内部制作',
  remix: '站内二创',
  public_browse: '公开浏览',
} as const;
const stateLabel: Record<string, string> = {
  processing: '处理中',
  ready: '已就绪',
  failed: '索引写入失败，请核对索引服务后重试。',
  inactive: '未授权',
  removing: '正在移除',
};

export function KnowledgeSources(scope: {workspaceId: string; ipId: string}) {
  const [rows, setRows] = useState<Api.SourceStatus[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function refresh(action?: () => Promise<unknown>) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await action?.();
      setRows((await studioListEvidenceSources(scope)).items);
    } catch {
      setRows(undefined);
      setError('暂时无法读取或更新来源，请核对项目权限后重试。');
    } finally {
      setPending(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">知识来源</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => void refresh()}
        >
          {rows ? '刷新状态' : '查看来源与索引状态'}
        </Button>
        {error && (
          <Text as="p" role="alert">
            {error}
          </Text>
        )}
        {rows?.length === 0 && <Text as="p">暂无已确认的文本或素材版本。</Text>}
        {rows?.map((row) => (
          <Layout
            key={row.sourceId + row.sourceVersionId}
            className="grid gap-2 py-2"
          >
            <Heading level={3} className="font-medium">
              {row.title} · {row.current ? '当前版' : '历史版'}
            </Heading>
            <Text as="p" className="break-all text-xs text-muted-foreground">
              {row.sourceVersionId} · {stateLabel[row.state]}
            </Text>
            <Layout className="flex flex-wrap gap-2">
              {row.kind !== 'asset' &&
                (Object.keys(purposes) as Array<keyof typeof purposes>).map(
                  (purpose) => {
                    const granted = row.purposes.includes(purpose);
                    return (
                      <Button
                        type="button"
                        key={purpose}
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          void refresh(() =>
                            studioSetEvidenceGrant(
                              {
                                ...scope,
                                sourceId: row.sourceId,
                                versionId: row.sourceVersionId,
                                purpose,
                              },
                              {granted: !granted},
                            ),
                          )
                        }
                      >
                        {granted ? '撤回' : '允许'}
                        {purposes[purpose]}
                      </Button>
                    );
                  },
                )}
              {row.state === 'failed' && (
                <Button
                  disabled={pending}
                  size="sm"
                  onClick={() =>
                    void refresh(() =>
                      studioRetryEvidenceIndex({
                        ...scope,
                        sourceId: row.sourceId,
                        versionId: row.sourceVersionId,
                      }),
                    )
                  }
                >
                  重试索引
                </Button>
              )}
            </Layout>
          </Layout>
        ))}
      </CardContent>
    </Card>
  );
}
