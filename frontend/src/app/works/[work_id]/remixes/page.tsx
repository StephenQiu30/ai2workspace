import Link from 'next/link';
import {isAxiosError} from 'axios';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {buildLoginHref} from '@/lib/format';
import {getServerRequestOptions} from '@/lib/request/server';
import {
  getRemixBrief,
  getMyRemix,
  listPublishedRemixes,
} from '@/services/generated/api/works';
import {RemixEditor} from '@/features/studio/remix_editor';
import {WorkEvidencePanel} from '@/features/studio/work_evidence_panel';

export const metadata = {title: '作品二创'};
export default async function RemixesPage({
  params,
}: {
  params: Promise<{work_id: string}>;
}) {
  const {work_id: workId} = await params;
  const args = {workId};
  const back = '/works/' + encodeURIComponent(workId);
  const options = await getServerRequestOptions();
  let brief: Api.RemixBrief | undefined;
  try {
    brief = await getRemixBrief(args, options);
  } catch (err) {
    if (!isAxiosError(err) || err.response?.status !== 404) throw err;
  }
  const entries = brief ? await listPublishedRemixes(args, options) : [];
  let desk: Api.RemixDesk | undefined;
  let verified = true;
  try {
    desk = await getMyRemix(args, options);
  } catch (err) {
    if (!isAxiosError(err) || ![401, 403].includes(err.response?.status ?? 0))
      throw err;
    verified = err.response?.status !== 403;
  }
  return (
    <Layout as="article" className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <Button asChild variant="link">
        <Link href={back}>返回原作</Link>
      </Button>
      <Heading level={1}>作品二创</Heading>
      <Text as="p">{brief?.rules || '本期共创尚未开放。'}</Text>
      {desk &&
        (desk.draft ||
          desk.submissions.length > 0 ||
          Boolean(brief?.assets.length)) && (
          <RemixEditor workId={workId} desk={desk} brief={brief} />
        )}
      {!desk && brief?.assets.length ? (
        verified ? (
          <Button asChild>
            <Link href={buildLoginHref(back + '/remixes')}>登录后参与</Link>
          </Button>
        ) : (
          <Text as="p">请先验证账号邮箱，再提交二创。</Text>
        )
      ) : null}
      {entries.length > 0 && (
        <Layout as="section">
          <Heading level={2}>已公开二创</Heading>
          {entries.map((entry) => (
            <Layout as="article" key={entry.id} className="space-y-2 py-4">
              <Heading level={3}>{entry.title}</Heading>
              <Text as="p">
                {entry.credit}（作者账号 {entry.authorName}） · 原作素材署名{' '}
                {entry.sourceCredit}
              </Text>
              <Text as="p" variant="meta" className="break-all">
                原作版本 {entry.sourceReleaseId} · 素材版本{' '}
                {entry.sourceAssetId}
              </Text>
              <Text as="p" className="whitespace-pre-wrap">
                {entry.body}
              </Text>
            </Layout>
          ))}
        </Layout>
      )}
      {brief && <WorkEvidencePanel workId={workId} remix />}
    </Layout>
  );
}
