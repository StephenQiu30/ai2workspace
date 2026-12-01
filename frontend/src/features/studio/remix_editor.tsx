'use client';
import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {saveMyRemix, submitMyRemix} from '@/services/generated/api/works';
import {studioActionError} from './studio_action_error';

export const remixStatuses: Record<string, string> = {
  submitted: '已投稿',
  returned: '已退回',
  approved: '已通过',
  published: '已公开',
};
export function RemixEditor({
  workId,
  brief,
  desk,
}: {
  workId: string;
  brief?: Api.RemixBrief;
  desk: Api.RemixDesk;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(desk.draft?.revision ?? 0);
  const [title, setTitle] = useState(desk.draft?.title ?? '');
  const [body, setBody] = useState(desk.draft?.body ?? '');
  const [credit, setCredit] = useState(desk.draft?.credit ?? '');
  const [asset, setAsset] = useState(
    desk.draft?.assetId ?? brief?.assets[0]?.id ?? '',
  );
  const selected = brief?.assets.find((a) => a.id === asset);
  const sourceChanged = Boolean(
    desk.draft && brief?.version !== desk.draft.releaseId,
  );
  const dirty =
    title !== desk.draft?.title ||
    body !== desk.draft?.body ||
    credit !== desk.draft?.credit ||
    asset !== desk.draft?.assetId ||
    sourceChanged;
  function run(submit: boolean) {
    start(async () => {
      try {
        if (submit) {
          await submitMyRemix({workId}, {revision});
          setMessage('已提交当前版本。');
        } else if (brief && selected) {
          const d = await saveMyRemix(
            {workId},
            {
              revision,
              releaseId: brief.version,
              assetId: asset,
              title,
              body,
              credit,
            },
          );
          setRevision(d.revision);
          setMessage('草稿已保存。');
        }
        router.refresh();
      } catch (err) {
        if (
          isAxiosError(err) &&
          err.response?.data?.error === 'remix_asset_permission_changed'
        ) {
          setMessage(
            '当前素材或原作许可已变更。草稿已保留，请重新选择获准素材。',
          );
          router.refresh();
        } else setMessage(studioActionError(err, () => router.refresh()));
      }
    });
  }
  return (
    <Layout className="space-y-5">
      <Layout
        as="form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(false);
        }}
      >
        <Heading level={2}>我的分镜草稿</Heading>
        <Label htmlFor="remix-asset">原作素材</Label>
        <Select value={asset} onValueChange={setAsset}>
          <SelectTrigger id="remix-asset">
            <SelectValue placeholder="选择获准素材" />
          </SelectTrigger>
          <SelectContent>
            {brief?.assets.map((a, i) => (
              <SelectItem key={a.id} value={a.id}>
                素材 {i + 1} · {a.credit}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected ? (
          <Layout
            as="a"
            href={selected.contentUrl}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline"
          >
            打开授权素材 · {selected.scope}
          </Layout>
        ) : (
          <Text as="p">当前素材无法使用，请从已开放的素材中重新选择。</Text>
        )}
        <Label htmlFor="remix-title">作品标题</Label>
        <Input
          id="remix-title"
          required
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Label htmlFor="remix-body">一页分镜</Label>
        <Textarea
          id="remix-body"
          required
          maxLength={12000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Label htmlFor="remix-credit">作者署名</Label>
        <Input
          id="remix-credit"
          required
          maxLength={240}
          value={credit}
          onChange={(e) => setCredit(e.target.value)}
        />
        <Layout flow="row" className="flex-wrap gap-2">
          <Button disabled={busy || !selected || !dirty}>保存草稿</Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              busy ||
              dirty ||
              !selected ||
              revision < 1 ||
              desk.submissions.some((s) => s.revision === revision)
            }
            onClick={() => run(true)}
          >
            提交当前版本
          </Button>
        </Layout>
      </Layout>
      {message && (
        <Text as="p" role="status">
          {message}
        </Text>
      )}
      {desk.submissions.map((s) => (
        <Layout key={s.id}>
          <Heading level={3}>
            V{s.revision} · {remixStatuses[s.status]}
          </Heading>
          <Text as="p">{s.title}</Text>
          {s.feedback && <Text as="p">审核意见 · {s.feedback}</Text>}
          {s.needsReview && <Text as="p">原作或素材许可已变更。</Text>}
        </Layout>
      ))}
    </Layout>
  );
}
