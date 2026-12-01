import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import type {Metadata} from 'next';
import Link from 'next/link';
import {isAxiosError} from 'axios';
import {notFound} from 'next/navigation';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {DashboardFrame} from '@/features/studio/dashboard';
import {ipHref} from '@/features/studio/ip_paths';
import {resolveIPRoute} from '@/features/studio/ip_route';
import {studioReadEvidence} from '@/services/generated/api/studio';
import {getServerRequestOptions} from '@/lib/request/server';

export const metadata: Metadata = {
  title: '引用原文',
  robots: {index: false, follow: false},
};

export default async function CitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ip_id: string}>;
  searchParams: Promise<{
    workspace?: string | string[];
    sourceId?: string;
    sourceVersionId?: string;
    locator?: string;
    workId?: string;
  }>;
}) {
  const scope = await resolveIPRoute(params, searchParams);
  const {sourceId, sourceVersionId, locator, workId} = await searchParams;
  if (
    typeof sourceId !== 'string' ||
    typeof sourceVersionId !== 'string' ||
    typeof locator !== 'string' ||
    (workId !== undefined && typeof workId !== 'string')
  )
    notFound();
  let evidence: Api.ProductionEvidence | undefined;
  let message = '';
  try {
    evidence = await studioReadEvidence(
      scope,
      {sourceId, sourceVersionId, locator, workId},
      await getServerRequestOptions(),
    );
  } catch (error) {
    const status = isAxiosError(error) ? error.response?.status : undefined;
    message =
      status === 403
        ? '当前无权查看这段引用。'
        : status === 401
          ? '请先登录后查看引用。'
          : status === 400
            ? '引用位置无效。'
            : '暂时无法读取原文，请重试。';
  }
  return (
    <DashboardFrame>
      <Layout>
        <Button variant="link" asChild>
          <Link href={ipHref(scope.workspaceId, scope.ipId)}>
            返回 IP 工作台
          </Link>
        </Button>
      </Layout>
      <Card>
        <CardHeader>
          <CardTitle as="h2">{evidence?.title ?? '引用原文'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {evidence ? (
            <>
              <Text as="p" className="break-all text-sm text-muted-foreground">
                {evidence.current ? '当前版' : '历史版'} ·{' '}
                {evidence.sourceVersionId} · 第 {evidence.locator.slice(6)} 段
              </Text>
              <Text as="p" className="whitespace-pre-wrap">
                {evidence.excerpt}
              </Text>
            </>
          ) : (
            <Text as="p" role="status">
              {message}
            </Text>
          )}
        </CardContent>
      </Card>
    </DashboardFrame>
  );
}
