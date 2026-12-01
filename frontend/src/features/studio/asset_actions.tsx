'use client';

import Image from 'next/image';
import {AudioPreview} from '@/components/media/audio_preview';
import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {
  studioAuthorizeAsset,
  studioReadAssetContent,
} from '@/services/generated/api/studio';
import {ipHref} from './ip_paths';
import {studioActionError} from './studio_action_error';

export function AssetActions({
  workspaceId,
  ipId,
  asset,
}: {
  workspaceId: string;
  ipId: string;
  asset: Api.AssetVersion;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState('');
  const [pending, start] = useTransition();
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  function run(purpose: 'browse' | 'download' | 'production') {
    setMessage('');
    start(async () => {
      try {
        const params = {workspaceId, ipId, assetVersionId: asset.id};
        if (purpose === 'production') {
          const ref = await studioAuthorizeAsset({...params, purpose});
          const url = new URL(
            ipHref(workspaceId, ipId, 'assets'),
            window.location.origin,
          );
          url.searchParams.set('asset', ref.assetVersionId);
          url.searchParams.set('use', 'production');
          await navigator.clipboard.writeText(url.href);
          setMessage('已复制素材版本链接。');
          return;
        }
        const file: unknown = await studioReadAssetContent(
          {...params, purpose},
          {responseType: 'blob', timeout: 60000},
        );
        if (!(file instanceof Blob)) throw new Error('Invalid asset response');
        const url = URL.createObjectURL(file);
        if (purpose === 'browse') {
          setPreview(url);
          return;
        }
        const link = document.createElement('a');
        link.href = url;
        link.download = asset.title;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 403) {
          setPreview('');
          setMessage('当前没有这项用途的许可。');
          router.refresh();
        } else {
          setMessage(studioActionError(error, () => router.refresh()));
        }
      }
    });
  }
  return (
    <Layout flow="stack" className="gap-3">
      <Layout flow="row" className="flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => (preview ? setPreview('') : run('browse'))}
        >
          {preview ? '关闭预览' : '预览素材'}
        </Button>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => run('download')}
        >
          下载素材
        </Button>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => run('production')}
        >
          复制制作引用
        </Button>
      </Layout>
      {preview && asset.contentType.startsWith('audio/') && (
        <AudioPreview src={preview} title={asset.title} />
      )}
      {preview && !asset.contentType.startsWith('audio/') && (
        <Image
          src={preview}
          alt={asset.title}
          width={720}
          height={480}
          unoptimized
          className="h-auto max-h-96 w-auto max-w-full self-start rounded-md object-contain"
        />
      )}
      {message && (
        <Text as="p" role="status">
          {message}
        </Text>
      )}
    </Layout>
  );
}
