'use client';

import {useState} from 'react';
import Link from 'next/link';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {PostComposerSheet} from './post_composer_sheet';
import {CommunityPagination} from './community_pagination';
import {PostCard} from './post_card';
import type {SessionUser} from '@/lib/auth/roles';
import {buildLoginHref} from '@/lib/format';

export function WorkDiscussion({
  work,
  list,
  user,
}: {
  work: Api.Release;
  list: Api.PostListResponse;
  user: SessionUser | null;
}) {
  const [open, setOpen] = useState(false);
  const workPath = '/works/' + encodeURIComponent(work.workId);
  const path = workPath + '/discussion';
  return (
    <Layout flow="stack" className="gap-6">
      <Button variant="link" className="self-start" asChild>
        <Link href={workPath}>返回原作《{work.title}》</Link>
      </Button>
      <Layout
        as="header"
        flow="row"
        className="flex-wrap items-center justify-between gap-3"
      >
        <Heading level={1} size="page">
          {work.title} · 作品讨论
        </Heading>
        {user ? (
          <Button onClick={() => setOpen(true)}>发起讨论</Button>
        ) : (
          <Button asChild>
            <Link href={buildLoginHref(path)}>登录后发起讨论</Link>
          </Button>
        )}
      </Layout>
      {list.items?.length ? (
        <Layout flow="grid" className="gap-4">
          {list.items.map((post) => (
            <PostCard key={post.id} post={post} hideTopicLink />
          ))}
        </Layout>
      ) : (
        <Text as="p">尚无公开讨论。</Text>
      )}
      <CommunityPagination
        currentPage={list.page ?? 1}
        totalItems={list.total ?? 0}
        pageSize={list.pageSize ?? 20}
        buildPageHref={(p) => path + '?page=' + p}
      />
      {open && (
        <PostComposerSheet
          mode="create"
          workId={work.workId}
          open={open}
          onOpenChange={setOpen}
          user={user}
          returnPath={path}
          defaultTopic="project-practice"
        />
      )}
    </Layout>
  );
}
