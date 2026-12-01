import {isAxiosError} from 'axios';
import {notFound} from 'next/navigation';
import {getServerRequestOptions} from '@/lib/request/server';
import {getServerSession} from '@/lib/auth/session';
import {communityListPosts} from '@/services/generated/api/community';
import {getPublishedWork} from '@/services/generated/api/works';
import {WorkDiscussion} from '@/features/community/work_discussion';

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{work_id: string}>;
  searchParams: Promise<{page?: string}>;
}) {
  const [{work_id: workId}, q, options, user] = await Promise.all([
    params,
    searchParams,
    getServerRequestOptions(),
    getServerSession(),
  ]);
  const requested = Number(q.page);
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  let work: Api.Release;
  let list: Api.PostListResponse;
  try {
    [work, list] = await Promise.all([
      getPublishedWork({workId}, options),
      communityListPosts({scope: 'work', workId, page, pageSize: 20}, options),
    ]);
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) notFound();
    throw error;
  }
  return <WorkDiscussion work={work} list={list} user={user} />;
}
