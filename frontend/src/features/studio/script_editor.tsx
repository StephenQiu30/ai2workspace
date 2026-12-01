'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {FieldSet, FieldLegend} from '@/components/ui/field';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {
  studioCreateEpisode,
  studioSaveScript,
} from '@/services/generated/api/studio';
import {WorkField, useEpisodeSave} from './episode_fields';
import {workHref, type WorkScope} from './work_paths';

export function CreateEpisode({
  workspaceId,
  ipId,
}: {
  workspaceId: string;
  ipId: string;
}) {
  const save = useEpisodeSave();
  const router = useRouter();
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">新建单集作品</CardTitle>
      </CardHeader>
      <CardContent>
        <Layout
          as="form"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            save.run(async () => {
              const item = await studioCreateEpisode(
                {workspaceId, ipId},
                {
                  title: String(data.get('title')),
                  brief: String(data.get('brief')),
                },
              );
              router.push(workHref({workspaceId, workId: item.id}, 'script'));
            }, '作品已建立。');
          }}
        >
          <FieldSet disabled={save.pending}>
            <WorkField id="work-title" label="作品名称">
              <Input required maxLength={120} name="title" id="work-title" />
            </WorkField>
            <WorkField id="work-brief" label="创作简报">
              <Textarea maxLength={4000} name="brief" id="work-brief" />
            </WorkField>
            {save.feedback}
            <Button className="self-start">建立作品</Button>
          </FieldSet>
        </Layout>
      </CardContent>
    </Card>
  );
}
export function ScriptEditor({
  scope,
  detail,
}: {
  scope: WorkScope;
  detail: Api.WorkDetail;
}) {
  const latest = detail.scripts[0];
  const [scenes, setScenes] = useState<Api.Scene[]>(latest?.scenes ?? []);
  const [expected, setExpected] = useState(latest?.id ?? '');
  const save = useEpisodeSave();
  function patch(id: string, part: Partial<Api.Scene>) {
    setScenes((values) =>
      values.map((scene) => (scene.id === id ? {...scene, ...part} : scene)),
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">分场剧本</CardTitle>
      </CardHeader>
      <CardContent>
        <Layout
          as="form"
          onSubmit={(event) => {
            event.preventDefault();
            save.run(async () => {
              const version = await studioSaveScript(scope, {
                expectedVersionId: expected,
                scenes,
              });
              setExpected(version.id);
            }, '剧本版本已保存。');
          }}
        >
          <FieldSet disabled={save.pending}>
            {scenes.map((scene, i) => (
              <FieldSet key={scene.id} className="rounded-lg border p-4">
                <FieldLegend>第 {i + 1} 场</FieldLegend>
                <WorkField id={'title-' + scene.id} label="场次名称">
                  <Input
                    id={'title-' + scene.id}
                    required
                    maxLength={160}
                    value={scene.title}
                    onChange={(e) => patch(scene.id, {title: e.target.value})}
                  />
                </WorkField>
                <WorkField id={'action-' + scene.id} label="动作">
                  <Textarea
                    id={'action-' + scene.id}
                    maxLength={8000}
                    value={scene.action ?? ''}
                    onChange={(e) => patch(scene.id, {action: e.target.value})}
                  />
                </WorkField>
                <WorkField id={'dialogue-' + scene.id} label="对白">
                  <Textarea
                    id={'dialogue-' + scene.id}
                    maxLength={8000}
                    value={scene.dialogue ?? ''}
                    onChange={(e) =>
                      patch(scene.id, {dialogue: e.target.value})
                    }
                  />
                </WorkField>
                <Button
                  variant="ghost"
                  className="self-start"
                  type="button"
                  onClick={() =>
                    setScenes((values) =>
                      values.filter((s) => s.id !== scene.id),
                    )
                  }
                >
                  移除此场
                </Button>
              </FieldSet>
            ))}
            <Layout flow="row" className="flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setScenes((values) => [
                    ...values,
                    {id: crypto.randomUUID(), title: ''},
                  ])
                }
              >
                添加场次
              </Button>
              <Button disabled={!scenes.length}>保存剧本版本</Button>
            </Layout>
            {save.feedback}
          </FieldSet>
        </Layout>
        {detail.scripts.length > 0 && (
          <Layout
            as="nav"
            aria-label="剧本历史版本"
            flow="row"
            className="mt-4 flex-wrap gap-2"
          >
            {detail.scripts.map((s) => (
              <Button key={s.id} variant="link" asChild>
                <Link href={workHref(scope, 'script', {version: s.id})}>
                  剧本 V{s.number}
                </Link>
              </Button>
            ))}
          </Layout>
        )}
      </CardContent>
    </Card>
  );
}
