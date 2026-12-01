'use client';
import {VideoPlayer} from '@/components/media/course_video';
import Link from 'next/link';
import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Textarea} from '@/components/ui/textarea';
import {Label} from '@/components/ui/label';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {studioFreezeReview} from '@/services/generated/api/studio';
import {PublicationPanel} from './publication_panel';
import {studioActionError} from './studio_action_error';
import {reviewLabel, workHref} from './work_paths';

const statuses: Record<string, string> = {
  queued: '等待合成',
  running: '正在合成',
  failed: '合成失败',
  ready: '成片可用',
};
export function ReviewPanel({
  scope,
  detail,
  jobs,
  publication,
  owner,
}: {
  scope: {workspaceId: string; ipId: string; workId: string};
  detail: Api.WorkDetail;
  jobs: Api.RenderJob[];
  owner: boolean;
  publication?: Api.PublicationState;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const active = jobs.some((j) => ['running', 'queued'].includes(j.status));
  const eventsURL = jobs.find((job) => job.eventsUrl)?.eventsUrl;
  useEffect(() => {
    if (!active) return;
    const stream = eventsURL ? new EventSource(eventsURL) : undefined;
    if (stream) stream.onmessage = () => router.refresh();
    const timer = setInterval(() => router.refresh(), stream ? 15000 : 3000);
    return () => {
      stream?.close();
      clearInterval(timer);
    };
  }, [active, eventsURL, router]);
  const board = detail.board;
  const current = jobs.find((j) => j.boardId === board?.id);
  function act(fn: () => Promise<unknown>, success: string) {
    start(async () => {
      try {
        await fn();
        setMessage(success);
        router.refresh();
      } catch (error) {
        const code = isAxiosError(error) ? error.response?.data?.error : '';
        setMessage(
          code === 'review_inputs_or_permissions_missing'
            ? '请复核镜头素材、当前版本及对应用途许可。'
            : code === 'render_storage_unavailable'
              ? '渲染存储暂不可用，请稍后重试。'
              : studioActionError(error, () => router.refresh()),
        );
      }
    });
  }
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle as="h1">{detail.work.title} · 审片</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {board ? (
            <>
              <Text as="p">
                分镜 V{board.number} · {board.shots.length} 个镜头
              </Text>
              {board.shots.map((shot, i) => (
                <Layout key={shot.id}>
                  <Link
                    className="text-primary underline"
                    href={workHref(
                      scope,
                      'shots/' + encodeURIComponent(shot.id),
                    )}
                  >
                    镜头 {i + 1} · {shot.durationMs / 1000} 秒
                  </Link>
                  <Text as="p">{shot.picture}</Text>
                  <Text as="p" variant="meta">
                    {shot.subtitle || '字幕待选'}
                    {shot.reviewFields.length
                      ? ' · 待复核 ' + reviewLabel(shot.reviewFields)
                      : ''}
                  </Text>
                  {owner && !current && (
                    <>
                      <Label htmlFor={'shot-note-' + shot.id}>
                        镜头 {i + 1} 审片意见（选填）
                      </Label>
                      <Textarea
                        maxLength={500}
                        id={'shot-note-' + shot.id}
                        value={notes[shot.id] ?? ''}
                        onChange={(e) =>
                          setNotes({...notes, [shot.id]: e.target.value})
                        }
                      />
                    </>
                  )}
                  {current?.notes?.[shot.id] && (
                    <Text as="p">意见 · {current.notes[shot.id]}</Text>
                  )}
                </Layout>
              ))}
              {owner && (!current || current.status === 'failed') && (
                <Button
                  disabled={pending}
                  onClick={() =>
                    act(
                      () =>
                        studioFreezeReview(scope, {
                          boardId: board.id,
                          notes: current?.notes ?? notes,
                        }),
                      '审片版本已进入合成队列。',
                    )
                  }
                >
                  {current ? '重试此版本' : '确认当前分镜并合成 MP4'}
                </Button>
              )}
            </>
          ) : (
            <Text as="p">保存分镜后即可审片。</Text>
          )}
        </CardContent>
      </Card>
      {jobs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle as="h2">成片记录</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {jobs.map((job) => (
              <Layout key={job.id} className="gap-2">
                <Text as="p">
                  {statuses[job.status]} ·{' '}
                  {job.boardId === board?.id ? '当前分镜' : '历史分镜'}
                </Text>
                <Text as="p" variant="meta">
                  提交{' '}
                  {new Date(job.queuedAt).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                    hour12: false,
                  })}
                  {job.startedAt
                    ? ' · 等待 ' +
                      Math.max(
                        0,
                        Math.round(
                          (Date.parse(job.startedAt) -
                            Date.parse(job.queuedAt)) /
                            1000,
                        ),
                      ) +
                      ' 秒'
                    : ''}
                  {job.finishedAt && job.startedAt
                    ? ' · 执行 ' +
                      Math.max(
                        0,
                        Math.round(
                          (Date.parse(job.finishedAt) -
                            Date.parse(job.startedAt)) /
                            1000,
                        ),
                      ) +
                      ' 秒'
                    : ''}
                </Text>
                {job.mediaUrl && (
                  <>
                    <VideoPlayer
                      className="w-full max-w-3xl"
                      controls
                      preload="metadata"
                      aria-label="审片成片"
                      src={job.mediaUrl}
                    />
                    <Layout
                      as="a"
                      className="text-primary underline"
                      download
                      href={job.mediaUrl}
                    >
                      下载 MP4
                    </Layout>
                  </>
                )}
              </Layout>
            ))}
          </CardContent>
        </Card>
      )}
      {owner && publication && (
        <PublicationPanel
          scope={scope}
          current={current}
          initial={publication}
        />
      )}
      {message && (
        <Text as="p" role="status">
          {message}
        </Text>
      )}
    </>
  );
}
