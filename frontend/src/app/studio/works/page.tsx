import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {DashboardFrame} from '@/features/studio/dashboard';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {CreateEpisode} from '@/features/studio/script_editor';
import {ipHref, workspaceIdFrom} from '@/features/studio/ip_paths';
import {worksHref, workHref} from '@/features/studio/work_paths';
import {buildLoginHref} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {studioListIPs, studioListWorks} from '@/services/generated/api/studio';

const renderStatus: Record<string, string> = {
  queued: '等待合成',
  running: '正在合成',
  failed: '合成失败',
  ready: '已生成成片',
};

export default async function WorksPage({
  searchParams,
}: {
  searchParams: Promise<{
    workspace?: string | string[];
    ip?: string | string[];
  }>;
}) {
  const q = await searchParams;
  const workspaceId = workspaceIdFrom(
    q.workspace ?? process.env.STUDIO_WORKSPACE_ID,
  );
  if (!workspaceId || (q.ip !== undefined && typeof q.ip !== 'string'))
    notFound();
  const ipId = q.ip;
  const options = await getServerRequestOptions();
  let records: {
    id: string;
    title: string;
    pendingShots?: number;
    renderStatus?: string;
  }[];
  try {
    records = ipId
      ? (await studioListWorks({workspaceId, ipId}, options)).items
      : (await studioListIPs({workspaceId}, options)).items;
  } catch (error) {
    return (
      <StudioReadError
        workspaceId={workspaceId}
        error={error}
        loginHref={buildLoginHref(
          ipId
            ? worksHref(workspaceId, ipId)
            : '/studio/works?workspace=' + workspaceId,
        )}
      />
    );
  }
  return (
    <DashboardFrame>
      <Button className="self-start" asChild variant="link">
        <Link
          href={
            ipId
              ? ipHref(workspaceId, ipId)
              : '/dashboard?workspace=' + workspaceId
          }
        >
          {ipId ? '返回 IP 概览' : '返回工作台'}
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle as="h2">{ipId ? '单集作品' : '选择制作 IP'}</CardTitle>
        </CardHeader>
        <CardContent>
          {!records.length && (
            <Text as="p">
              {ipId ? '尚未建立单集作品。' : '当前没有可访问的 IP。'}
            </Text>
          )}
          <Layout as="ul" flow="stack" className="items-start gap-2">
            {records.map((item) => (
              <Layout as="li" key={item.id}>
                <Button variant="link" asChild>
                  <Link
                    href={
                      ipId
                        ? workHref({workspaceId, workId: item.id})
                        : worksHref(workspaceId, item.id)
                    }
                  >
                    {item.title}
                  </Link>
                </Button>
                {item.pendingShots !== undefined && (
                  <Text variant="meta">
                    {item.pendingShots} 个镜头待完善或复核
                  </Text>
                )}
                {item.renderStatus && (
                  <Button asChild variant="link">
                    <Link
                      href={workHref({workspaceId, workId: item.id}, 'review', {
                        ip: ipId!,
                      })}
                    >
                      {renderStatus[item.renderStatus] ?? item.renderStatus}
                    </Link>
                  </Button>
                )}
              </Layout>
            ))}
          </Layout>
        </CardContent>
      </Card>
      {ipId && <CreateEpisode workspaceId={workspaceId} ipId={ipId} />}
    </DashboardFrame>
  );
}
