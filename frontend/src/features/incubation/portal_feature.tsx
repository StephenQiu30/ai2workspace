'use client';

import {useState} from 'react';
import {ArrowRightIcon, ClapperboardIcon} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs';
import {concept} from './concept';
import {publishedWorkPath} from './public_paths';

export function PortalFeature({
  featured,
}: {
  featured?: Pick<Api.Release, 'title' | 'intro' | 'workId'>;
}) {
  const stories = [
    {
      id: 'cover',
      title: featured?.title || concept.title,
      label: featured ? '最新发布 · 原创作品' : '首发原创 IP · 概念插画',
      headline: featured
        ? '最新作品 · ' + featured.title
        : '首发原创 IP · 雨停之前',
      description: featured?.intro || (featured ? '' : concept.synopsis),
      image: featured ? undefined : concept.image.src,
      alt: featured ? '' : concept.image.alt,
      href: featured ? publishedWorkPath(featured.workId) : concept.href,
      action: featured ? '观看样片' : '了解首发 IP',
    },
    ...concept.breakdown.map((item) => ({
      id: item.anchor,
      title: item.title,
      headline: item.title,
      label: '雨停之前 · ' + item.stage + '手记',
      description: item.excerpt,
      image: item.image,
      alt: '',
      href: concept.href + '#' + item.anchor,
      action: '阅读制作手记',
    })),
  ];
  const [selected, select] = useState('cover');
  const active = stories.find((story) => story.id === selected) || stories[0];
  return (
    <Layout as="section" aria-label="焦点作品与制作手记" className="min-w-0">
      <Tabs
        value={active.id}
        onValueChange={select}
        orientation="vertical"
        className="portal-feature"
      >
        <Layout className="portal-poster">
          {stories.map((story) => (
            <TabsContent
              value={story.id}
              key={story.id}
              className="portal-slide"
            >
              {story.image ? (
                <Image
                  src={story.image}
                  alt={story.alt}
                  fill
                  preload={story.id === 'cover'}
                  sizes="(min-width: 1024px) 46vw, (min-width: 640px) 63vw, 100vw"
                  className="object-cover"
                />
              ) : (
                <Layout className="portal-release-art" aria-hidden>
                  <ClapperboardIcon />
                </Layout>
              )}
              <Layout className="portal-poster-shade" />
              <Layout className="portal-poster-copy">
                <Text as="p">{story.label}</Text>
                <Heading
                  level={1}
                  className={
                    story.id === 'cover'
                      ? 'portal-cover-title'
                      : 'portal-note-title'
                  }
                >
                  {story.title}
                </Heading>
                <Link className="portal-poster-link" href={story.href}>
                  {story.action}
                  <ArrowRightIcon size={16} aria-hidden />
                </Link>
              </Layout>
            </TabsContent>
          ))}
          <Layout className="portal-dots" role="group" aria-label="切换焦点图">
            {stories.map((story) => (
              <Button
                key={story.id}
                variant="ghost"
                size="icon-sm"
                aria-label={'显示' + story.headline}
                aria-pressed={active.id === story.id}
                onClick={() => select(story.id)}
              >
                <Text aria-hidden className="portal-dot" />
              </Button>
            ))}
          </Layout>
        </Layout>
        <Layout className="portal-contents">
          <TabsList
            variant="line"
            className="portal-headlines"
            aria-label="本期导读"
          >
            {stories.map((story) => (
              <TabsTrigger key={story.id} value={story.id}>
                <Text className="truncate">{story.headline}</Text>
              </TabsTrigger>
            ))}
          </TabsList>
          <Layout className="portal-story-detail">
            <Link href={active.href} className="font-semibold">
              {active.headline}
            </Link>
            {active.description && <Text as="p">{active.description}</Text>}
          </Layout>
        </Layout>
      </Tabs>
    </Layout>
  );
}
