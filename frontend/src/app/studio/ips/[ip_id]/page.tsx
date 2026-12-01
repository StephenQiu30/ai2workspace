import type {Metadata} from 'next';
import Link from 'next/link';
import {resolveIPRoute} from '@/features/studio/ip_route';
import {DashboardFrame} from '@/features/studio/dashboard';
import {KnowledgeQuestions} from '@/features/assistant/knowledge_questions';
import {KnowledgePanel} from '@/features/studio/knowledge_panel';
import {IPMembers} from '@/features/studio/ip_controls';
import {worksHref} from '@/features/studio/work_paths';
import {ipHref} from '@/features/studio/ip_paths';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {Badge} from '@/components/ui/badge';
import {Layout} from '@/components/layout/layout';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {buildLoginHref} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {studioGetIp} from '@/services/generated/api/studio';

export const metadata: Metadata = {
  title: 'IP 概览',
  robots: {index: false, follow: false},
};

export default async function IPPage({
  params,
  searchParams,
}: {
  params: Promise<{ip_id: string}>;
  searchParams: Promise<{workspace?: string | string[]}>;
}) {
  const {workspaceId, ipId} = await resolveIPRoute(params, searchParams);
  let detail: Api.IPDetail;
  try {
    detail = await studioGetIp(
      {workspaceId, ipId},
      await getServerRequestOptions(),
    );
  } catch (error) {
    return (
      <StudioReadError
        workspaceId={workspaceId}
        error={error}
        loginHref={buildLoginHref(ipHref(workspaceId, ipId))}
      />
    );
  }
  const owner = detail.project.role === 'owner';
  return (
    <DashboardFrame>
      <Layout>
        <Button variant="link" asChild>
          <Link href={`/dashboard?workspace=${workspaceId}`}>返回项目列表</Link>
        </Button>
      </Layout>
      <Card>
        <CardHeader>
          <CardTitle as="h2" size="section" className="break-all">
            {detail.project.title}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Layout flow="stack" className="items-start gap-4">
            <Badge variant="secondary">
              {owner ? 'IP 负责人' : '制作成员'}
            </Badge>
            <Layout
              as="nav"
              flow="row"
              className="flex-wrap gap-2"
              aria-label="制作资料"
            >
              <Button asChild>
                <Link href={worksHref(workspaceId, ipId)}>单集作品</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={ipHref(workspaceId, ipId, 'settings')}>设定库</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href={ipHref(workspaceId, ipId, 'assets')}>素材库</Link>
              </Button>
            </Layout>
          </Layout>
        </CardContent>
      </Card>
      <KnowledgePanel
        key={workspaceId + ipId}
        workspaceId={workspaceId}
        ipId={ipId}
      />
      <KnowledgeQuestions workspaceId={workspaceId} ipId={ipId} />
      {owner && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">成员分派</CardTitle>
          </CardHeader>
          <CardContent>
            <IPMembers
              workspaceId={workspaceId}
              ipId={ipId}
              members={detail.members ?? []}
            />
          </CardContent>
        </Card>
      )}
    </DashboardFrame>
  );
}
