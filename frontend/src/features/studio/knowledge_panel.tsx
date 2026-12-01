'use client';

import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {useState, type ReactNode} from 'react';
import Link from 'next/link';
import {isAxiosError} from 'axios';
import {Button} from '@/components/ui/button';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {Label} from '@/components/ui/label';
import {Input} from '@/components/ui/input';
import {studioSearchEvidence} from '@/services/generated/api/studio';
import {citationHref} from './knowledge_paths';

const states: Record<Api.EvidenceResult['state'], string> = {
  ready: '',
  conflict: '命中历史版本，请与当前设定核对。',
  no_match: '未找到相关的授权资料。',
  not_ready: '资料正在建立索引，请稍后重试。',
  failed: '索引服务暂不可用，请重试。',
};

export function KnowledgePanel(scope: {
  workspaceId: string;
  ipId: string;
  workId?: string;
}) {
  return (
    <EvidencePanel
      key={JSON.stringify([scope.workspaceId, scope.ipId, scope.workId])}
      title="制作资料检索"
      search={(query) =>
        studioSearchEvidence(
          {workspaceId: scope.workspaceId, ipId: scope.ipId},
          {query, workId: scope.workId},
        )
      }
      citation={(item) => (
        <Link
          href={citationHref(scope, item)}
          prefetch={false}
          className="w-fit font-medium underline"
        >
          {item.title} · 打开原文
        </Link>
      )}
    />
  );
}
export function EvidencePanel({
  title,
  search,
  citation,
}: {
  title: string;
  search: (query: string) => Promise<Api.EvidenceResult>;
  citation: (item: Api.ProductionEvidence, denied: () => void) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Api.EvidenceResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Layout
          as="form"
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending || !query.trim()) return;
            setPending(true);
            setResult(undefined);
            setError('');
            try {
              setResult(await search(query.trim()));
            } catch (cause) {
              setError(
                isAxiosError(cause) &&
                  [401, 403].includes(cause.response?.status ?? 0)
                  ? '当前无法访问该项目的资料。'
                  : '暂时无法检索，请重试。',
              );
            } finally {
              setPending(false);
            }
          }}
        >
          <Layout className="grid min-w-0 flex-1 gap-2">
            <Label htmlFor="evidence-query">角色、设定或前集内容</Label>
            <Input
              id="evidence-query"
              maxLength={1024}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Layout>
          <Button type="submit" disabled={pending || !query.trim()}>
            {pending ? '检索中…' : '检索'}
          </Button>
        </Layout>
        {error && (
          <Text as="p" role="alert">
            {error}
          </Text>
        )}
        {result && (
          <Layout aria-live="polite" className="space-y-3">
            {states[result.state] && <Text as="p">{states[result.state]}</Text>}
            {result.evidence.map((item) => (
              <Layout
                as="article"
                key={[item.sourceId, item.sourceVersionId, item.locator].join(
                  '/',
                )}
                className="grid gap-1"
              >
                {citation(item, () => {
                  setResult(undefined);
                  setError('这份资料的访问权限已变更，请重新检索。');
                })}
                <Text
                  as="p"
                  className="break-all text-xs text-muted-foreground"
                >
                  {item.current ? '当前版' : '历史版'} · {item.sourceVersionId}{' '}
                  · 第 {item.locator.slice(6)} 段
                </Text>
                <Text as="p" className="whitespace-pre-wrap">
                  {item.excerpt}
                </Text>
              </Layout>
            ))}
          </Layout>
        )}
      </CardContent>
    </Card>
  );
}
