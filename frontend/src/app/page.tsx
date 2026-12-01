import {
  publishedIPPath,
  publishedWorkPath,
} from '@/features/incubation/public_paths';
import type {Metadata} from 'next';
import Link from 'next/link';
import {Layout} from '@/components/layout/layout';
import {Heading} from '@/components/layout/typography';
import {IncubationLanding} from '@/features/incubation/incubation_landing';
import {getServerRequestOptions} from '@/lib/request/server';
import {listPublishedWorks} from '@/services/generated/api/works';
export const metadata: Metadata = {
  title: '原创 IP 孵化中心',
  description: '看原创作品，也看它如何从设定、分镜走到成片。',
};
export default async function HomePage() {
  let works: Api.Release[] = [];
  try {
    works = await listPublishedWorks(await getServerRequestOptions());
  } catch {
    /* The concept landing remains available during a catalogue outage. */
  }
  return (
    <>
      <IncubationLanding featured={works[0]} />
      {works.length > 0 && (
        <Layout as="section" className="layout-container space-y-4 py-10">
          <Heading level={2}>已发布作品</Heading>
          {works.map((work) => (
            <Layout
              key={work.workId}
              flow="row"
              className="flex-wrap items-center gap-x-4 gap-y-2"
            >
              <Link
                className="text-primary underline"
                href={publishedWorkPath(work.workId)}
              >
                {work.title}
              </Link>
              <Link
                className="text-sm text-primary underline"
                href={publishedIPPath(work.publicIpId)}
              >
                {work.ipName ? work.ipName + ' · IP 专页' : '所属 IP 专页'}
              </Link>
            </Layout>
          ))}
        </Layout>
      )}
    </>
  );
}
