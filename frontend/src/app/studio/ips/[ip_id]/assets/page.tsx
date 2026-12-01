import type {Metadata} from 'next';
import Link from 'next/link';
import {isAxiosError} from 'axios';
import {notFound} from 'next/navigation';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {Item, ItemContent, ItemGroup, ItemTitle} from '@/components/ui/item';
import {KnowledgeSources} from '@/features/studio/knowledge_sources';
import {AssetActions} from '@/features/studio/asset_actions';
import {AssetPolicyControls} from '@/features/studio/asset_policy';
import {AssetUploadForm} from '@/features/studio/asset_upload';
import {DashboardFrame} from '@/features/studio/dashboard';
import {ipHref} from '@/features/studio/ip_paths';
import {resolveIPRoute} from '@/features/studio/ip_route';
import {StudioReadError} from '@/features/studio/studio_read_error';
import {buildLoginHref} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {
  studioAuthorizeAsset,
  studioGetAsset,
  studioGetIp,
  studioListAssets,
} from '@/services/generated/api/studio';

export const metadata: Metadata = {
  title: '素材库',
  robots: {index: false, follow: false},
};
export default async function AssetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ip_id: string}>;
  searchParams: Promise<{
    workspace?: string | string[];
    asset?: string | string[];
    use?: string | string[];
  }>;
}) {
  const {workspaceId, ipId} = await resolveIPRoute(params, searchParams);
  const {asset: assetId, use} = await searchParams;
  if (use !== undefined && (use !== 'production' || !assetId)) notFound();
  if (
    assetId !== undefined &&
    (typeof assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(assetId))
  )
    notFound();
  const base = ipHref(workspaceId, ipId, 'assets');
  const options = await getServerRequestOptions();
  const scope = {workspaceId, ipId};
  if (use === 'production' && typeof assetId === 'string') {
    const refHref =
      base + '&asset=' + encodeURIComponent(assetId) + '&use=production';
    let reference: Api.AssetAuthorization | undefined;
    try {
      reference = await studioAuthorizeAsset(
        {...scope, assetVersionId: assetId, purpose: 'production'},
        options,
      );
    } catch (error) {
      if (!isAxiosError(error) || error.response?.status !== 403)
        return (
          <StudioReadError
            workspaceId={workspaceId}
            error={error}
            loginHref={buildLoginHref(refHref)}
          />
        );
    }
    return (
      <DashboardFrame>
        <Layout>
          <Button asChild variant="link">
            <Link href={base} prefetch={false}>
              返回素材库
            </Link>
          </Button>
        </Layout>
        <Card>
          <CardHeader>
            <CardTitle as="h2">
              {reference ? '素材制作引用' : '当前无法使用这份制作引用'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {reference ? (
              <Layout flow="stack" className="gap-2">
                <Text as="p">{reference.title}</Text>
                <Text as="p" variant="meta">
                  素材版本 {reference.assetVersionId}
                </Text>
              </Layout>
            ) : (
              <Text as="p">请联系 IP 负责人核对当前使用许可。</Text>
            )}
          </CardContent>
        </Card>
      </DashboardFrame>
    );
  }
  let project: Api.IPDetail;
  let listing: Api.AssetList;
  let asset: Api.AssetVersion | undefined;
  try {
    [project, listing, asset] = await Promise.all([
      studioGetIp(scope, options),
      studioListAssets(scope, options),
      assetId
        ? studioGetAsset({...scope, assetVersionId: assetId}, options)
        : undefined,
    ]);
  } catch (error) {
    return (
      <StudioReadError
        workspaceId={workspaceId}
        error={error}
        loginHref={buildLoginHref(assetId ? `${base}&asset=${assetId}` : base)}
      />
    );
  }
  return (
    <DashboardFrame>
      <Layout>
        <Button asChild variant="link">
          <Link href={ipHref(workspaceId, ipId)}>返回 IP 概览</Link>
        </Button>
      </Layout>
      <Card>
        <CardHeader>
          <CardTitle as="h2" size="section">
            素材库
          </CardTitle>
          <CardDescription>{project.project.title}</CardDescription>
        </CardHeader>
        <CardContent>
          {listing.items.length ? (
            <ItemGroup>
              {listing.items.map((item) => (
                <Item key={item.id} variant="outline" asChild>
                  <Link
                    href={`${base}&asset=${encodeURIComponent(item.id)}`}
                    prefetch={false}
                    aria-current={item.id === assetId ? 'page' : undefined}
                  >
                    <ItemContent>
                      <ItemTitle>{item.title}</ItemTitle>
                    </ItemContent>
                  </Link>
                </Item>
              ))}
            </ItemGroup>
          ) : (
            <Text as="p" variant="body">
              暂无可查看的素材。
            </Text>
          )}
        </CardContent>
      </Card>
      {project.project.role === 'owner' && (
        <KnowledgeSources key={workspaceId + ipId} {...scope} />
      )}
      {asset ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle as="h2">{asset.title}</CardTitle>
              <CardDescription>素材版本 {asset.id}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Text as="p">来源 · {asset.source}</Text>
              <Text as="p">署名 · {asset.credit}</Text>
              <Text as="p">使用范围 · {asset.scope}</Text>
              <AssetActions key={asset.id} {...scope} asset={asset} />
            </CardContent>
          </Card>
          {project.project.role === 'owner' && (
            <AssetPolicyControls
              key={asset.id}
              {...scope}
              assetVersionId={asset.id}
            />
          )}
          <Layout>
            <Button asChild variant="outline">
              <Link href={base}>返回素材列表</Link>
            </Button>
          </Layout>
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle as="h2">登记素材</CardTitle>
          </CardHeader>
          <CardContent>
            <AssetUploadForm {...scope} />
          </CardContent>
        </Card>
      )}
    </DashboardFrame>
  );
}
