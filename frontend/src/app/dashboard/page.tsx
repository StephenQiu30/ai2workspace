import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import Link from 'next/link';
import {Text} from '@/components/layout/typography';
import {ChevronRightIcon} from 'lucide-react';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Item, ItemContent, ItemGroup, ItemTitle} from '@/components/ui/item';
import {CreateIPForm} from '@/features/studio/ip_controls';
import {ipHref, workspaceIdFrom} from '@/features/studio/ip_paths';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {DashboardEmpty, DashboardFrame} from '@/features/studio/dashboard';
import {buildLoginHref} from '@/lib/format';
import {getServerSession} from '@/lib/auth/session';
import {getServerRequestOptions} from '@/lib/request/server';
import {studioListIPs} from '@/services/generated/api/studio';

export const metadata: Metadata = {
  title: '制作工作台',
  robots: {index: false, follow: false},
};

interface DashboardPageProps {
  searchParams: Promise<{workspace?: string | string[]}>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const {workspace} = await searchParams;
  const configuredWorkspace = workspace ?? process.env.STUDIO_WORKSPACE_ID;
  const workspaceId = workspaceIdFrom(configuredWorkspace);
  const nextPath =
    typeof workspace === 'string' && workspaceId
      ? `/dashboard?workspace=${workspaceId}`
      : '/dashboard';
  const loginHref = buildLoginHref(nextPath);
  const options = await getServerRequestOptions();

  if (!options.headers?.Cookie) redirect(loginHref);

  if (!workspaceId) {
    if (!(await getServerSession())) redirect(loginHref);
    return (
      <DashboardFrame>
        <DashboardEmpty
          title="暂无可用的制作工作区"
          description="请从有效的工作区链接进入，或联系工作区负责人。"
        />
      </DashboardFrame>
    );
  }

  let listing: Api.IPList;
  try {
    listing = await studioListIPs({workspaceId}, options);
  } catch (error) {
    return <StudioReadError error={error} loginHref={loginHref} />;
  }

  return (
    <DashboardFrame>
      <Card>
        <CardHeader>
          <CardTitle as="h2">制作项目</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {listing.items.length ? (
            <ItemGroup>
              {listing.items.map((ip) => (
                <Item key={ip.id} variant="outline" asChild>
                  <Link href={ipHref(workspaceId, ip.id)} prefetch={false}>
                    <ItemContent>
                      <ItemTitle className="break-all">{ip.title}</ItemTitle>
                    </ItemContent>
                    <ChevronRightIcon aria-hidden />
                  </Link>
                </Item>
              ))}
            </ItemGroup>
          ) : (
            <Text as="p" className="text-muted-foreground">
              {listing.canCreate
                ? '还没有制作项目。'
                : '暂无分派给你的制作项目。'}
            </Text>
          )}
          {listing.canCreate && <CreateIPForm workspaceId={workspaceId} />}
        </CardContent>
      </Card>
    </DashboardFrame>
  );
}
