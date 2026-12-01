'use client';

import {useState} from 'react';
import Link from 'next/link';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
import {FieldSet, FieldLegend} from '@/components/ui/field';
import {Button} from '@/components/ui/button';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {studioSaveStoryboard} from '@/services/generated/api/studio';
import {Choice, WorkField, useEpisodeSave} from './episode_fields';
import {workHref, type WorkScope} from './work_paths';
import {canonReferenceHref} from './canon_reference';

export function StoryboardEditor({
  scope,
  detail,
  canons,
}: {
  scope: WorkScope;
  detail: Api.WorkDetail;
  canons: Api.CanonReference[];
}) {
  const [scriptId, setScript] = useState(
    detail.board?.scriptVersionId ?? detail.scripts[0]?.id ?? '',
  );
  const [shots, setShots] = useState<Api.ShotPlan[]>(detail.board?.shots ?? []);
  const [expected, setExpected] = useState(detail.board?.id ?? '');
  const save = useEpisodeSave();
  const script = detail.scripts.find((s) => s.id === scriptId);
  function patch(id: string, part: Partial<Api.ShotPlan>) {
    setShots((values) =>
      values.map((shot) => (shot.id === id ? {...shot, ...part} : shot)),
    );
  }
  function move(i: number, step: number) {
    setShots((values) => {
      const result = [...values];
      [result[i], result[i + step]] = [result[i + step], result[i]];
      return result;
    });
  }
  const add = () => {
    if (script)
      setShots((values) => [
        ...values,
        {
          id: crypto.randomUUID(),
          sceneId: script.scenes[0].id,
          picture: '',
          durationMs: 3000,
        },
      ]);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">分镜表</CardTitle>
      </CardHeader>
      <CardContent>
        {script ? (
          <Layout
            as="form"
            onSubmit={(e) => {
              e.preventDefault();
              save.run(async () => {
                const next = await studioSaveStoryboard(scope, {
                  expectedVersionId: expected,
                  scriptVersionId: scriptId,
                  shots,
                });
                setExpected(next.id);
              }, '分镜版本已保存。');
            }}
          >
            <FieldSet disabled={save.pending}>
              <Choice
                id="source-script"
                label="来源剧本"
                value={scriptId}
                onChange={setScript}
                options={detail.scripts.map((s) => ({
                  id: s.id,
                  label: '剧本 V' + s.number,
                }))}
              />
              {shots.map((shot, i) => {
                const canonOptions = canons.map((c) => ({
                  id: c.version.id,
                  label: c.title + ' · V' + c.version.number,
                }));
                if (
                  shot.canonVersionId &&
                  !canonOptions.some((c) => c.id === shot.canonVersionId)
                )
                  canonOptions.push({
                    id: shot.canonVersionId,
                    label: '已绑定的历史设定',
                  });
                const scenePresent = script.scenes.some(
                  (s) => s.id === shot.sceneId,
                );
                return (
                  <FieldSet key={shot.id} className="rounded-lg border p-4">
                    <FieldLegend>镜头 {i + 1}</FieldLegend>
                    <Choice
                      id={'scene-' + shot.id}
                      label="来源场次"
                      value={scenePresent ? shot.sceneId : ''}
                      onChange={(sceneId) => patch(shot.id, {sceneId})}
                      options={script.scenes.map((s) => ({
                        id: s.id,
                        label: s.title,
                      }))}
                    />
                    {!scenePresent && (
                      <Text as="p" role="alert">
                        所选版本中没有原场次，请重新关联。
                      </Text>
                    )}
                    <WorkField id={'picture-' + shot.id} label="画面">
                      <Textarea
                        id={'picture-' + shot.id}
                        required
                        maxLength={4000}
                        value={shot.picture}
                        onChange={(e) =>
                          patch(shot.id, {picture: e.target.value})
                        }
                      />
                    </WorkField>
                    <Layout flow="grid" className="gap-4 sm:grid-cols-2">
                      <WorkField
                        id={'duration-' + shot.id}
                        label="时长（毫秒）"
                      >
                        <Input
                          id={'duration-' + shot.id}
                          required
                          type="number"
                          step="1"
                          min="1"
                          max="600000"
                          value={shot.durationMs || ''}
                          onChange={(e) =>
                            patch(shot.id, {durationMs: Number(e.target.value)})
                          }
                        />
                      </WorkField>
                      {(['framing', 'characters', 'sound'] as const).map(
                        (key, index) => (
                          <WorkField
                            key={key}
                            id={key + shot.id}
                            label={['景别', '角色', '声音要求'][index]}
                          >
                            <Input
                              id={key + shot.id}
                              maxLength={[320, 1000, 2000][index]}
                              value={shot[key] ?? ''}
                              onChange={(e) =>
                                patch(shot.id, {[key]: e.target.value})
                              }
                            />
                          </WorkField>
                        ),
                      )}
                    </Layout>
                    <Choice
                      id={'canon-' + shot.id}
                      label="已审批设定"
                      value={shot.canonVersionId || 'none'}
                      options={[{id: 'none', label: '无引用'}, ...canonOptions]}
                      onChange={(id) => {
                        const ref = canons.find((c) => c.version.id === id);
                        patch(shot.id, {
                          canonId: ref?.canonId ?? '',
                          canonVersionId: ref?.version.id ?? '',
                        });
                      }}
                    />
                    {shot.canonId && shot.canonVersionId && (
                      <Button variant="link" className="self-start" asChild>
                        <Link
                          href={canonReferenceHref(
                            scope.workspaceId,
                            detail.work.ipId,
                            shot.canonId,
                            shot.canonVersionId,
                          )}
                        >
                          查看绑定的设定版本
                        </Link>
                      </Button>
                    )}
                    <Layout flow="row" className="flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        上移
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={i === shots.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        下移
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() =>
                          setShots((values) =>
                            values.filter((s) => s.id !== shot.id),
                          )
                        }
                      >
                        移除镜头
                      </Button>
                      {detail.board?.shots.some((s) => s.id === shot.id) && (
                        <Button asChild variant="link">
                          <Link href={workHref(scope, 'shots/' + shot.id)}>
                            镜头素材
                          </Link>
                        </Button>
                      )}
                    </Layout>
                  </FieldSet>
                );
              })}
              <Layout flow="row" className="gap-2">
                <Button type="button" variant="outline" onClick={add}>
                  添加镜头
                </Button>
                <Button
                  disabled={
                    !shots.length ||
                    shots.some(
                      (shot) =>
                        !script.scenes.some(
                          (scene) => scene.id === shot.sceneId,
                        ),
                    )
                  }
                >
                  保存分镜版本
                </Button>
              </Layout>
              {save.feedback}
            </FieldSet>
          </Layout>
        ) : (
          <Button variant="link" asChild>
            <Link href={workHref(scope, 'script')}>先保存分场剧本</Link>
          </Button>
        )}
        {detail.boards.length > 0 && (
          <Layout
            as="nav"
            flow="row"
            aria-label="分镜历史版本"
            className="mt-4 flex-wrap gap-2"
          >
            {detail.boards.map((b) => (
              <Button key={b.id} variant="link" asChild>
                <Link href={workHref(scope, 'storyboard', {version: b.id})}>
                  分镜 V{b.number}
                </Link>
              </Button>
            ))}
          </Layout>
        )}
      </CardContent>
    </Card>
  );
}
