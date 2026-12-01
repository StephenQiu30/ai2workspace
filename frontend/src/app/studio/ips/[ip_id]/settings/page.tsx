import {KnowledgeSources} from '@/features/studio/knowledge_sources';
import type {Metadata} from 'next';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {isAxiosError} from 'axios';
import {ChevronRightIcon} from 'lucide-react';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {Accordion} from '@/components/ui/accordion';
import {Badge} from '@/components/ui/badge';
import {Button} from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import {CanonDraftDialog, CanonHistory} from '@/features/studio/canon_controls';
import {
  canonKindNames,
  canonReferenceHref,
} from '@/features/studio/canon_reference';
import {DashboardFrame} from '@/features/studio/dashboard';
import {ipHref} from '@/features/studio/ip_paths';
import {resolveIPRoute} from '@/features/studio/ip_route';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {buildLoginHref, formatDateTime} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {
  studioGetCanonReference,
  studioGetIp,
  studioListCanons,
  studioListConfirmedCanons,
} from '@/services/generated/api/studio';

export const metadata: Metadata = {
  title: 'IP 设定',
  robots: {index: false, follow: false},
};

type Query = {
  workspace?: string | string[];
  canon?: string | string[];
  version?: string | string[];
  view?: string | string[];
};

const versionKey = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ip_id: string}>;
  searchParams: Promise<Query>;
}) {
  const location = await resolveIPRoute(params, searchParams);
  const {workspaceId, ipId} = location;
  const query = await searchParams;
  const settingsHref = ipHref(workspaceId, ipId, 'settings');
  const choicesHref = settingsHref + '&view=confirmed';
  const options = await getServerRequestOptions();
  let href = settingsHref;
  let data: SettingsData;
  try {
    if (query.canon !== undefined || query.version !== undefined) {
      const canonId = query.canon;
      const versionId = query.version;
      if (
        typeof canonId !== 'string' ||
        !versionKey.test(canonId) ||
        typeof versionId !== 'string' ||
        !versionKey.test(versionId)
      )
        notFound();
      href = canonReferenceHref(workspaceId, ipId, canonId, versionId);
      const ref = await studioGetCanonReference(
        {...location, canonId, versionId},
        options,
      );
      data = {kind: 'reference', ref};
    } else if (query.view === 'confirmed') {
      href = choicesHref;
      const {items} = await studioListConfirmedCanons(location, options);
      data = {kind: 'choices', items};
    } else {
      const [detail, listing] = await Promise.all([
        studioGetIp(location, options),
        studioListCanons(location, options),
      ]);
      data = {kind: 'settings', detail, listing};
    }
  } catch (error) {
    if (!isAxiosError(error)) throw error;
    if (error.response?.status === 404) {
      data = {kind: 'missing'};
    } else {
      return (
        <StudioReadError
          error={error}
          workspaceId={workspaceId}
          loginHref={buildLoginHref(href)}
        />
      );
    }
  }
  return (
    <DashboardFrame>
      <Layout
        as="nav"
        aria-label="IP 设定导航"
        flow="row"
        className="flex-wrap gap-2"
      >
        <Button variant="link" asChild>
          <Link href={ipHref(workspaceId, ipId)} prefetch={false}>
            返回 IP 概览
          </Link>
        </Button>
        {href !== settingsHref && (
          <Button variant="outline" asChild>
            <Link href={settingsHref} prefetch={false}>
              返回设定
            </Link>
          </Button>
        )}
        {href !== choicesHref && (
          <Button variant="outline" asChild>
            <Link href={choicesHref} prefetch={false}>
              制作引用
            </Link>
          </Button>
        )}
      </Layout>
      <SettingsPanel data={data} location={location} />
      {data.kind === 'settings' && data.detail.project.role === 'owner' && (
        <KnowledgeSources
          key={location.workspaceId + location.ipId}
          {...location}
        />
      )}
    </DashboardFrame>
  );
}

type SettingsData =
  | {kind: 'reference'; ref: Api.CanonReference}
  | {kind: 'choices'; items: Api.CanonReference[]}
  | {kind: 'settings'; detail: Api.IPDetail; listing: Api.CanonList}
  | {kind: 'missing'};

function SettingsPanel({
  data,
  location,
}: {
  data: SettingsData;
  location: {workspaceId: string; ipId: string};
}) {
  if (data.kind === 'reference') {
    const {ref} = data;
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="wrap-anywhere">
            {ref.title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4">
          <Layout flow="row" className="flex-wrap items-center gap-2">
            <Badge variant="secondary">V{ref.version.number}</Badge>
            <Text variant="meta">{canonKindNames[ref.kind]} · 已确认</Text>
          </Layout>
          <Text as="p" className="whitespace-pre-wrap wrap-anywhere">
            {ref.version.content}
          </Text>
          <Text variant="meta" className="wrap-anywhere">
            确认人 {ref.version.approvedBy} ·{' '}
            {formatDateTime(ref.version.approvedAt)}
          </Text>
        </CardContent>
      </Card>
    );
  }
  if (data.kind === 'choices') {
    const {items} = data;
    const {workspaceId, ipId} = location;
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2">制作引用</CardTitle>
        </CardHeader>
        <CardContent>
          {items.length ? (
            <ItemGroup>
              {items.map((ref) => (
                <Item asChild variant="outline" key={ref.canonId}>
                  <Link
                    href={canonReferenceHref(
                      workspaceId,
                      ipId,
                      ref.canonId,
                      ref.version.id,
                    )}
                    prefetch={false}
                  >
                    <ItemContent className="min-w-0">
                      <ItemTitle className="wrap-anywhere">
                        {ref.title} · V{ref.version.number}
                      </ItemTitle>
                      <ItemDescription>
                        {canonKindNames[ref.kind]}
                      </ItemDescription>
                    </ItemContent>
                    <ChevronRightIcon aria-hidden />
                  </Link>
                </Item>
              ))}
            </ItemGroup>
          ) : (
            <Text as="p" variant="body">
              暂无可引用的正式版本。
            </Text>
          )}
        </CardContent>
      </Card>
    );
  }
  if (data.kind === 'settings') {
    const {detail, listing} = data;
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="wrap-anywhere">
            {detail.project.title} · IP 设定
          </CardTitle>
          {detail.project.role === 'member' &&
            detail.project.canApproveCanon && (
              <Badge variant="secondary">设定审阅者</Badge>
            )}
          <CardAction>
            <CanonDraftDialog {...location} />
          </CardAction>
        </CardHeader>
        <CardContent>
          {listing.items.length ? (
            <Accordion type="single" collapsible>
              {listing.items.map((canon) => (
                <CanonHistory
                  key={canon.id}
                  canon={canon}
                  canApprove={detail.project.canApproveCanon}
                  {...location}
                />
              ))}
            </Accordion>
          ) : (
            <Text as="p" variant="body">
              还没有设定。
            </Text>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">找不到这个正式版本</CardTitle>
      </CardHeader>
    </Card>
  );
}
