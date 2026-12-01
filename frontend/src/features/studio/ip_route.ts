import 'server-only';
import {notFound} from 'next/navigation';
import {workspaceIdFrom} from './ip_paths';

export async function resolveIPRoute(
  params: Promise<{ip_id: string}>,
  searchParams: Promise<{workspace?: string | string[]}>,
) {
  const [{ip_id: ipId}, query] = await Promise.all([params, searchParams]);
  const workspaceId = workspaceIdFrom(
    query.workspace ?? process.env.STUDIO_WORKSPACE_ID,
  );
  if (!workspaceId || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(ipId))
    notFound();
  return {workspaceId, ipId};
}
