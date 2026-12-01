'use client';

import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Textarea} from '@/components/ui/textarea';
import {FieldSet} from '@/components/ui/field';
import {Card, CardHeader, CardTitle, CardContent} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {AssetUploadForm} from './asset_upload';
import {AssetActions} from './asset_actions';
import {Choice, WorkField, useEpisodeSave} from './episode_fields';
import {reviewLabel, type WorkScope} from './work_paths';
import {
  studioAddShotCandidate,
  studioSaveShot,
} from '@/services/generated/api/studio';

export function ShotEditor({
  scope,
  ipId,
  shot,
  assets,
  candidates,
}: {
  scope: WorkScope;
  ipId: string;
  shot: Api.Shot;
  assets: Api.AssetVersion[];
  candidates: Api.ShotCandidate[];
}) {
  const [revision, setRevision] = useState(shot.revision);
  const [subtitle, setSubtitle] = useState(shot.subtitle ?? '');
  const [assetId, setAsset] = useState('');
  const [visual, setVisual] = useState('keep');
  const [audio, setAudio] = useState('keep');
  const save = useEpisodeSave();
  const params = {...scope, shotId: shot.id};
  const selected = assets.find((a) => a.id === assetId);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle as="h2">镜头制作</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldSet disabled={save.pending}>
            <Text as="p">
              {shot.picture} · {shot.durationMs / 1000} 秒
            </Text>
            {shot.reviewFields.length > 0 && (
              <Text as="p" role="status">
                待复核 · {reviewLabel(shot.reviewFields)}
              </Text>
            )}
            {(['visual', 'audio'] as const).map((slot) => {
              const current =
                slot === 'visual' ? shot.visualAssetId : shot.audioAssetId;
              const currentAsset = assets.find((a) => a.id === current);
              return (
                <FieldSet key={slot}>
                  <Choice
                    id={'candidate-' + slot}
                    label={slot === 'visual' ? '画面版本' : '配音版本'}
                    value={slot === 'visual' ? visual : audio}
                    onChange={slot === 'visual' ? setVisual : setAudio}
                    options={[
                      {
                        id: 'keep',
                        label: current
                          ? (currentAsset?.title ?? '已选版本')
                          : '暂未选用',
                      },
                      ...candidates
                        .filter(
                          (c) => c.revision === revision && c.slot === slot,
                        )
                        .map((c) => ({
                          id: c.id,
                          label: c.title + ' · ' + c.source,
                        })),
                    ]}
                  />
                  {currentAsset && (
                    <AssetActions
                      workspaceId={scope.workspaceId}
                      ipId={ipId}
                      asset={currentAsset}
                    />
                  )}
                </FieldSet>
              );
            })}
            <WorkField id="shot-subtitle" label="字幕">
              <Textarea
                id="shot-subtitle"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                maxLength={4000}
              />
            </WorkField>
            <Button
              className="self-start"
              disabled={shot.reviewFields.includes('source')}
              onClick={() =>
                save.run(async () => {
                  const next = await studioSaveShot(params, {
                    expectedRevision: revision,
                    visualCandidateId: visual === 'keep' ? '' : visual,
                    audioCandidateId: audio === 'keep' ? '' : audio,
                    subtitle,
                  });
                  setRevision(
                    next.shots.find((s) => s.id === shot.id)!.revision,
                  );
                  setVisual('keep');
                  setAudio('keep');
                }, '镜头版本已保存。')
              }
            >
              确认选材与字幕
            </Button>
            {save.feedback}
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">备选素材</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldSet disabled={save.pending}>
            {assets.length > 0 ? (
              <>
                <Choice
                  id="candidate-asset"
                  label="从素材库选取"
                  value={assetId}
                  onChange={setAsset}
                  options={assets.map((a) => ({id: a.id, label: a.title}))}
                />
                <Button
                  variant="outline"
                  className="self-start"
                  disabled={!selected}
                  onClick={() => {
                    if (selected)
                      save.run(async () => {
                        await studioAddShotCandidate(params, {
                          expectedRevision: revision,
                          assetVersionId: selected.id,
                          slot: selected.contentType.startsWith('audio/')
                            ? 'audio'
                            : 'visual',
                        });
                      }, '素材已加入备选。');
                  }}
                >
                  加入备选
                </Button>
              </>
            ) : (
              <Text as="p">素材库中还没有可用文件。</Text>
            )}
            {candidates.length > 0 && (
              <Layout as="ul" flow="stack" className="gap-2">
                {candidates.map((c) => (
                  <Layout as="li" key={c.id}>
                    <Text>
                      {c.title} · {c.source}
                      {c.revision !== revision ? ' · 历史备选' : ''}
                    </Text>
                  </Layout>
                ))}
              </Layout>
            )}
          </FieldSet>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle as="h2">上传新素材</CardTitle>
        </CardHeader>
        <CardContent>
          <AssetUploadForm workspaceId={scope.workspaceId} ipId={ipId} />
        </CardContent>
      </Card>
    </>
  );
}
