'use client';
import Link from 'next/link';
import {useState, useSyncExternalStore, useTransition} from 'react';
import {isAxiosError} from 'axios';
import {VideoPlayer} from '@/components/media/course_video';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Label} from '@/components/ui/label';
import {Input} from '@/components/ui/input';
import {PublicIPNotes} from '@/features/incubation/public_ip_notes';
import {Textarea} from '@/components/ui/textarea';
import {FieldSet} from '@/components/ui/field';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {
  studioGetPublication,
  studioPublishWork,
  studioWithdrawWork,
  studioPreviewPublication,
} from '@/services/generated/api/studio';
import {studioActionError} from './studio_action_error';
import {useRouter} from 'next/navigation';

// Keep native form submissions disabled until React can handle them.
const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

const states = {
  unpublished: '尚未发布',
  published: '已公开',
  withdrawn: '已撤下',
  blocked: '素材授权已变更，公开访问已停止',
};
const actions = {publish: '发布', update: '更新', withdraw: '撤下'};
export function PublicationPanel({
  scope,
  current,
  initial,
}: {
  scope: {workspaceId: string; ipId: string; workId: string};
  current?: Api.RenderJob;
  initial: Api.PublicationState;
}) {
  const [state, setState] = useState(initial),
    [draft, setDraft] = useState(initial.copy);
  const [reason, setReason] = useState(''),
    [message, setMessage] = useState(''),
    [conflict, setConflict] = useState(false);
  const [compare, setCompare] = useState(false);
  const [preview, setPreview] = useState<Api.Release>(),
    [pending, start] = useTransition();
  const router = useRouter();
  const interactive = useSyncExternalStore(
    subscribeToHydration,
    clientReady,
    serverReady,
  );
  function run(action: () => Promise<void>) {
    setMessage('');
    start(async () => {
      try {
        await action();
      } catch (e) {
        const code = isAxiosError(e) ? e.response?.data?.error : '';
        if (code === 'work_version_conflict') {
          setConflict(true);
          setMessage('发布状态已变化。本页保留了尚未提交的内容。');
          return;
        }
        const messages: Record<string, string> = {
          publication_render_unavailable:
            '请选择当前分镜已审且合成成功的成片。',
          publication_rights_missing:
            '素材缺少公开浏览或发布许可，请先核对素材用途。',
          review_inputs_or_permissions_missing:
            '请核对审片版本及素材用途许可。',
          render_storage_unavailable: '成片文件暂不可用，请重新核验产物。',
          invalid_publication: '请填写公开介绍和制作拆解。',
        };
        setMessage(
          messages[code] ?? studioActionError(e, () => router.refresh()),
        );
      }
    });
  }
  async function reload() {
    const latest = await studioGetPublication(scope);
    setState(latest);
    setConflict(false);
    setCompare(false);
    setPreview(undefined);
    return latest;
  }
  const ready = current?.status === 'ready';
  const live = state.status === 'published' || state.status === 'blocked';
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">发布审核</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Text as="p">{states[state.status]}</Text>
        {state.releaseId && (
          <Text as="p" variant="meta">
            最近发布版本 {state.releaseId}
          </Text>
        )}
        {preview ? (
          <Layout
            as="section"
            flow="stack"
            className="gap-3"
            aria-label="访客预览"
          >
            <Heading level={2}>{preview.title}</Heading>
            <Text as="p">{preview.intro}</Text>
            {preview.ipName && <Heading level={3}>{preview.ipName}</Heading>}
            <PublicIPNotes
              characters={preview.characters}
              world={preview.world}
            />
            <VideoPlayer
              src={preview.mediaUrl}
              aria-label={preview.title}
              controls
              preload="metadata"
              className="aspect-video w-full max-w-3xl rounded-xl bg-black"
            />
            <Heading level={3}>对白与字幕</Heading>
            <Layout as="ol">
              {preview.transcript.map((text, i) => (
                <Layout key={i} as="li">
                  {text}
                </Layout>
              ))}
            </Layout>
            <Heading level={3}>制作拆解</Heading>
            <Text as="p" className="whitespace-pre-wrap">
              {preview.breakdown}
            </Text>
            <Heading level={3}>素材署名</Heading>
            {preview.credits.map((c) => (
              <Text key={c.credit + c.scope}>
                {c.credit} · {c.scope}
              </Text>
            ))}
            <Button
              variant="outline"
              className="self-start"
              onClick={() => setPreview(undefined)}
            >
              返回编辑
            </Button>
          </Layout>
        ) : (
          ready && (
            <Layout
              as="form"
              onSubmit={(e) => {
                e.preventDefault();
                const submitter = (e.nativeEvent as SubmitEvent)
                  .submitter as HTMLButtonElement | null;
                run(async () => {
                  if (submitter?.value === 'preview') {
                    const result = await studioPreviewPublication(
                      {...scope, renderId: current.id},
                      draft,
                    );
                    setPreview(result);
                    return;
                  }
                  await studioPublishWork(
                    {...scope, renderId: current.id},
                    {...draft, expectedReleaseId: state.headId ?? ''},
                  );
                  const latest = await reload();
                  setDraft(latest.copy);
                  setMessage('公开版本已保存。');
                  router.refresh();
                });
              }}
            >
              <FieldSet disabled={!interactive || pending}>
                <Label htmlFor="film-intro">公开介绍</Label>
                <Textarea
                  id="film-intro"
                  required
                  maxLength={2000}
                  value={draft.intro}
                  onChange={(e) => setDraft({...draft, intro: e.target.value})}
                />
                <Label htmlFor="film-breakdown">公开制作拆解</Label>
                <Textarea
                  id="film-breakdown"
                  required
                  maxLength={8000}
                  value={draft.breakdown}
                  onChange={(e) =>
                    setDraft({...draft, breakdown: e.target.value})
                  }
                />
                <Label htmlFor="public-ip-name">公开 IP 名称（选填）</Label>
                <Input
                  id="public-ip-name"
                  maxLength={120}
                  value={draft.ipName ?? ''}
                  onChange={(e) => setDraft({...draft, ipName: e.target.value})}
                />
                <Label htmlFor="public-characters">公开角色（选填）</Label>
                <Textarea
                  id="public-characters"
                  maxLength={2000}
                  value={draft.characters ?? ''}
                  onChange={(e) =>
                    setDraft({...draft, characters: e.target.value})
                  }
                />
                <Label htmlFor="public-world">公开世界观（选填）</Label>
                <Textarea
                  id="public-world"
                  maxLength={2000}
                  value={draft.world ?? ''}
                  onChange={(e) => setDraft({...draft, world: e.target.value})}
                />
                <Label htmlFor="remix-rules">二创规则（开放共创时填写）</Label>
                <Textarea
                  id="remix-rules"
                  maxLength={2000}
                  value={draft.remixRules ?? ''}
                  onChange={(e) =>
                    setDraft({...draft, remixRules: e.target.value})
                  }
                />
                <Layout flow="row" className="flex-wrap gap-2">
                  <Button variant="outline" value="preview">
                    访客预览
                  </Button>
                  <Button value="publish" disabled={conflict}>
                    {live ? '更新公开版本' : '公开整部成片与拆解'}
                  </Button>
                </Layout>
              </FieldSet>
            </Layout>
          )
        )}
        {state.status === 'published' && (
          <Button variant="link" asChild>
            <Link href={'/works/' + encodeURIComponent(scope.workId)}>
              查看公开作品页
            </Link>
          </Button>
        )}
        {live && !preview && (
          <Layout
            as="form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await studioWithdrawWork(scope, {
                  expectedReleaseId: state.headId ?? '',
                  reason,
                });
                await reload();
                setReason('');
                setMessage('作品已撤下。');
                router.refresh();
              });
            }}
          >
            <FieldSet disabled={!interactive || pending}>
              <Label htmlFor="withdraw-reason">撤下原因</Label>
              <Textarea
                id="withdraw-reason"
                maxLength={1000}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                variant="outline"
                className="self-start"
                disabled={conflict}
              >
                撤下作品
              </Button>
            </FieldSet>
          </Layout>
        )}
        {message && (
          <Text as="p" role="status">
            {message}
          </Text>
        )}
        {conflict && (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const latest = await reload();
                setCompare(Boolean(latest.releaseId));
                setMessage('已载入最新发布状态，请核对本页草稿。');
                if (latest.status === 'withdrawn') setReason('');
              })
            }
          >
            载入最新发布状态
          </Button>
        )}
        {compare && (
          <Layout as="section" flow="stack" className="gap-2">
            <Heading level={3}>最新发布文案</Heading>
            <Text as="p">{state.copy.intro}</Text>
            <Text as="p" className="whitespace-pre-wrap">
              {state.copy.breakdown}
            </Text>
            {state.copy.ipName && <Text as="p">{state.copy.ipName}</Text>}
            <PublicIPNotes
              characters={state.copy.characters}
              world={state.copy.world}
            />
            <Button
              className="self-start"
              variant="outline"
              onClick={() => {
                setDraft(state.copy);
                setCompare(false);
              }}
            >
              使用最新发布文案
            </Button>
          </Layout>
        )}
        {state.history.length > 0 && (
          <Layout as="section" flow="stack" className="gap-2">
            <Heading level={3}>发布记录</Heading>
            {state.history.map((event) => (
              <Text as="p" variant="meta" key={event.id}>
                {actions[event.action]} ·{' '}
                {new Date(event.createdAt).toLocaleString('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                  hour12: false,
                })}{' '}
                · 操作者 {event.actorId}
                {event.reason ? ' · ' + event.reason : ''}
              </Text>
            ))}
          </Layout>
        )}
      </CardContent>
    </Card>
  );
}
