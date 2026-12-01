'use client';
import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {Button} from '@/components/ui/button';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {studioReviewRemix} from '@/services/generated/api/studio';
import {remixStatuses} from './remix_editor';
import {studioActionError} from './studio_action_error';
export function RemixQueue({
  scope,
  items,
}: {
  scope: {workId: string; workspaceId: string; ipId: string};
  items: Api.RemixSubmission[];
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  function review(id: string, status: 'approved' | 'returned' | 'published') {
    start(async () => {
      try {
        await studioReviewRemix(
          {...scope, submissionId: id},
          {status, feedback: feedback[id] ?? ''},
        );
        setMessage('已更新该投稿版本。');
        router.refresh();
      } catch (e) {
        setMessage(studioActionError(e, () => router.refresh()));
      }
    });
  }
  if (!items.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">二创审核</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {items.map((s) => (
          <Layout key={s.id} className="space-y-2">
            <Heading level={3}>
              {s.title} · V{s.revision}
            </Heading>
            <Text as="p">
              {s.credit} · {remixStatuses[s.status]}
            </Text>
            <Text as="p" className="whitespace-pre-wrap">
              {s.body}
            </Text>
            {s.needsReview && (
              <Text as="p">素材或原作已撤回，请复核此稿。</Text>
            )}
            {s.feedback && <Text as="p">{s.feedback}</Text>}
            {s.status !== 'returned' && (
              <>
                <Label htmlFor={'review-' + s.id}>审核意见</Label>
                <Textarea
                  id={'review-' + s.id}
                  maxLength={2000}
                  value={feedback[s.id] ?? ''}
                  onChange={(e) =>
                    setFeedback({...feedback, [s.id]: e.target.value})
                  }
                />
                <Layout flow="row" className="gap-2">
                  {s.status === 'submitted' && (
                    <Button
                      disabled={busy || s.needsReview}
                      onClick={() => review(s.id, 'approved')}
                    >
                      通过此稿
                    </Button>
                  )}
                  {s.status === 'approved' && (
                    <Button
                      disabled={busy || s.needsReview}
                      onClick={() => review(s.id, 'published')}
                    >
                      公开此稿
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    disabled={busy || !feedback[s.id]?.trim()}
                    onClick={() => review(s.id, 'returned')}
                  >
                    退回修改
                  </Button>
                </Layout>
              </>
            )}
          </Layout>
        ))}
        {message && (
          <Text as="p" role="status">
            {message}
          </Text>
        )}
      </CardContent>
    </Card>
  );
}
