import {RemixQueue} from '@/features/studio/remix_queue';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Button} from '@/components/ui/button';
import {DashboardFrame} from '@/features/studio/dashboard';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {ReviewPanel} from '@/features/studio/review_panel';
import {workspaceIdFrom} from '@/features/studio/ip_paths';
import {workHref} from '@/features/studio/work_paths';
import {getServerRequestOptions} from '@/lib/request/server';
import {buildLoginHref} from '@/lib/format';
import {
  studioGetWork,
  studioGetPublication,
  studioListRemixes,
  studioGetIp,
  studioListRenders,
} from '@/services/generated/api/studio';

export const metadata = {
  title: '审片与发布',
  robots: {index: false, follow: false},
};
export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{work_id: string}>;
  searchParams: Promise<{workspace?: string}>;
}) {
  const {work_id: workId} = await params;
  const workspaceId = workspaceIdFrom((await searchParams).workspace);
  if (!workspaceId) notFound();
  const scope = {workId, workspaceId};
  const options = await getServerRequestOptions();
  let detail: Api.WorkDetail;
  let ip: Api.IPDetail;
  let jobs: Api.RenderJob[];
  let publication: Api.PublicationState | undefined;
  let items: Api.RemixSubmission[] = [];
  try {
    detail = await studioGetWork(scope, options);
    const args = {...scope, ipId: detail.work.ipId};
    [ip, jobs] = await Promise.all([
      studioGetIp(args, options),
      studioListRenders(args, options),
    ]);
    if (ip.project.role === 'owner')
      [items, publication] = await Promise.all([
        studioListRemixes(args, options),
        studioGetPublication(args, options),
      ]);
  } catch (error) {
    return (
      <StudioReadError
        error={error}
        workspaceId={workspaceId}
        loginHref={buildLoginHref(workHref(scope, 'review'))}
      />
    );
  }
  return (
    <DashboardFrame>
      <Button asChild variant="link" className="self-start">
        <Link href={workHref(scope)}>返回单集工作台</Link>
      </Button>
      <ReviewPanel
        scope={{...scope, ipId: detail.work.ipId}}
        detail={detail}
        jobs={jobs}
        publication={publication}
        owner={ip.project.role === 'owner'}
      />
      <RemixQueue scope={{...scope, ipId: detail.work.ipId}} items={items} />
    </DashboardFrame>
  );
}
