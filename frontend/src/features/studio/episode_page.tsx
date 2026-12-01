import {KnowledgePanel} from '@/features/studio/knowledge_panel';
import {KnowledgeQuestions} from '@/features/assistant/knowledge_questions';
import Link from 'next/link';
import {isAxiosError} from 'axios';
import {notFound} from 'next/navigation';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {buildLoginHref} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {
  studioGetWork,
  studioListConfirmedCanons,
  studioListAssets,
  studioListShotCandidates,
} from '@/services/generated/api/studio';
import {DashboardFrame} from './dashboard';
import {workspaceIdFrom} from './ip_paths';
import {canonReferenceHref} from './canon_reference';
import {workHref, worksHref, reviewLabel, type WorkScope} from './work_paths';
import {StudioReadError} from './studio_read_error';
import {ScriptEditor} from './script_editor';
import {StoryboardEditor} from './storyboard_editor';
import {ShotEditor} from './shot_editor';

export type EpisodeProps = {
  params: Promise<{work_id: string; shot_id?: string}>;
  searchParams: Promise<{
    workspace?: string | string[];
    version?: string | string[];
  }>;
};
type Section = 'overview' | 'script' | 'storyboard' | 'shot';
export async function EpisodePage({
  params,
  searchParams,
  section,
}: EpisodeProps & {section: Section}) {
  const [path, q] = await Promise.all([params, searchParams]);
  const workspaceId = workspaceIdFrom(
    q.workspace ?? process.env.STUDIO_WORKSPACE_ID,
  );
  if (!workspaceId || Array.isArray(q.version)) notFound();
  const scope = {workspaceId, workId: path.work_id};
  const options = await getServerRequestOptions();
  const suffix =
    section === 'overview'
      ? ''
      : section === 'shot'
        ? 'shots/' + path.shot_id
        : section;
  const href = workHref(scope, suffix, q.version ? {version: q.version} : {});
  let detail: Api.WorkDetail;
  let canons: Api.CanonReference[] = [];
  let assets: Api.AssetVersion[] = [];
  let candidates: Api.ShotCandidate[] = [];
  try {
    detail = await studioGetWork(
      {
        ...scope,
        ...(section === 'storyboard' && q.version
          ? {boardVersionId: q.version}
          : {}),
      },
      options,
    );
    const ip = {workspaceId, ipId: detail.work.ipId};
    if (section === 'storyboard' && !q.version)
      canons = (await studioListConfirmedCanons(ip, options)).items;
    if (section === 'shot' && path.shot_id) {
      const [files, choices] = await Promise.all([
        studioListAssets(ip, options),
        studioListShotCandidates({...scope, shotId: path.shot_id}, options),
      ]);
      assets = files.items;
      candidates = choices.items;
    }
  } catch (error) {
    if (!isAxiosError(error)) throw error;
    if (error.response?.status === 404) notFound();
    return (
      <StudioReadError
        workspaceId={workspaceId}
        error={error}
        loginHref={buildLoginHref(href)}
      />
    );
  }
  let content;
  if (section === 'script') {
    const historical = q.version
      ? detail.scripts.find((s) => s.id === q.version)
      : undefined;
    if (q.version && !historical) notFound();
    content = historical ? (
      <Card>
        <CardHeader>
          <CardTitle as="h2">剧本 V{historical.number}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {historical.scenes.map((scene) => (
            <Layout as="section" key={scene.id}>
              <Text as="strong">{scene.title}</Text>
              <Text as="p" className="whitespace-pre-wrap">
                {scene.action}
              </Text>
              <Text as="p" className="whitespace-pre-wrap">
                {scene.dialogue}
              </Text>
            </Layout>
          ))}
        </CardContent>
      </Card>
    ) : (
      <ScriptEditor detail={detail} scope={scope} />
    );
  } else if (section === 'storyboard') {
    if (q.version) {
      content = <Timeline detail={detail} scope={scope} historical />;
    } else {
      content = (
        <StoryboardEditor scope={scope} detail={detail} canons={canons} />
      );
    }
  } else if (section === 'shot') {
    const shot = detail.board?.shots.find((s) => s.id === path.shot_id);
    if (!shot) notFound();
    content = (
      <ShotEditor
        key={shot.id}
        scope={scope}
        ipId={detail.work.ipId}
        shot={shot}
        assets={assets}
        candidates={candidates}
      />
    );
  } else {
    content = <Timeline scope={scope} detail={detail} />;
  }
  return (
    <DashboardFrame>
      <Button variant="link" asChild className="self-start">
        <Link href={worksHref(workspaceId, detail.work.ipId)}>
          返回单集作品
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle as="h2">{detail.work.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {detail.work.brief && <Text as="p">{detail.work.brief}</Text>}
          <Layout
            as="nav"
            aria-label="单集制作"
            flow="row"
            className="flex-wrap gap-2"
          >
            {[
              ['', '单集概览'],
              ['script', '分场剧本'],
              ['storyboard', '分镜'],
              ['review', '审片与导出'],
            ].map(([s, label]) => (
              <Button variant="outline" asChild key={s}>
                <Link
                  href={workHref(
                    scope,
                    s,
                    s === 'review' ? {ip: detail.work.ipId} : {},
                  )}
                >
                  {label}
                </Link>
              </Button>
            ))}
          </Layout>
        </CardContent>
      </Card>
      {content}
      {section === 'overview' && (
        <>
          <KnowledgePanel {...scope} ipId={detail.work.ipId} />
          <KnowledgeQuestions {...scope} ipId={detail.work.ipId} />
        </>
      )}
    </DashboardFrame>
  );
}
function Timeline({
  scope,
  detail,
  historical = false,
}: {
  scope: WorkScope;
  detail: Api.WorkDetail;
  historical?: boolean;
}) {
  const board = detail.board;
  const script = detail.scripts.find((s) => s.id === board?.scriptVersionId);
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">
          {board ? '分镜 V' + board.number : '镜头清单'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {script && (
          <Button asChild variant="link">
            <Link href={workHref(scope, 'script', {version: script.id})}>
              来源剧本 V{script.number}
            </Link>
          </Button>
        )}
        {!board && <Text as="p">尚未保存分镜。</Text>}
        {board?.shots.map((s, i) => (
          <Layout
            key={s.id}
            as="section"
            flow="stack"
            className="items-start gap-1"
          >
            <Text as="strong">
              镜头 {i + 1} ·{' '}
              {script?.scenes.find((scene) => scene.id === s.sceneId)?.title ??
                '原场次已移除'}{' '}
              · {s.durationMs / 1000} 秒
            </Text>
            <Text as="p">{s.picture}</Text>
            {s.reviewFields.length > 0 ? (
              <Text as="p">待复核 · {reviewLabel(s.reviewFields)}</Text>
            ) : (
              <Text as="p">
                {s.visualAssetId && s.audioAssetId && s.subtitle
                  ? '选材已确认'
                  : '待完善选材或字幕'}
              </Text>
            )}
            {s.canonId && s.canonVersionId && (
              <Button variant="link" asChild>
                <Link
                  href={canonReferenceHref(
                    scope.workspaceId,
                    detail.work.ipId,
                    s.canonId,
                    s.canonVersionId,
                  )}
                >
                  查看绑定的设定版本
                </Link>
              </Button>
            )}
            {historical ? (
              <Text as="p">{s.subtitle}</Text>
            ) : (
              <Button variant="outline" size="sm" asChild>
                <Link href={workHref(scope, 'shots/' + s.id)}>
                  制作镜头 {i + 1}
                </Link>
              </Button>
            )}
          </Layout>
        ))}
      </CardContent>
    </Card>
  );
}
