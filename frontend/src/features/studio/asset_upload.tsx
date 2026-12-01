'use client';

import {useRef, useState, useTransition, type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import axios, {isAxiosError} from 'axios';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSet,
} from '@/components/ui/field';
import {Input} from '@/components/ui/input';
import {Progress} from '@/components/ui/progress';
import {studioActionError} from './studio_action_error';
import {
  studioBeginAssetUpload,
  studioRegisterAsset,
} from '@/services/generated/api/studio';

function assetType(type: string) {
  switch (type) {
    case 'audio/x-wav':
    case 'audio/wave':
      return 'audio/wav';
    case 'audio/wav':
    case 'audio/mpeg':
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
      return type;
    default:
      return undefined;
  }
}

export function AssetUploadForm({
  workspaceId,
  ipId,
}: {
  workspaceId: string;
  ipId: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [percent, setPercent] = useState<number | null>(null);
  const uploaded = useRef<{file: File; uploadId: string} | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get('file');
    const source = String(values.get('source') ?? '').trim();
    const credit = String(values.get('credit') ?? '').trim();
    const scope = String(values.get('scope') ?? '').trim();
    setError('');
    setStatus('');
    const contentType = file instanceof File ? assetType(file.type) : undefined;
    if (
      !(file instanceof File) ||
      !contentType ||
      !file.size ||
      file.size > 10 * 1024 * 1024
    ) {
      setError('请选择 10 MiB 以内的 PNG、JPEG、WebP 图片或 WAV、MP3 音频。');
      return;
    }
    if (!source || !credit || !scope) {
      setError('请填写素材来源、署名和使用范围。');
      return;
    }

    start(async () => {
      let sendingFile = false;
      try {
        if (uploaded.current?.file !== file) {
          setStatus('正在校验文件…');
          const digest = await crypto.subtle.digest(
            'SHA-256',
            await file.arrayBuffer(),
          );
          const sha256 = Array.from(new Uint8Array(digest), (byte) =>
            byte.toString(16).padStart(2, '0'),
          ).join('');
          const ticket = await studioBeginAssetUpload(
            {workspaceId, ipId},
            {title: file.name, contentType, size: file.size, sha256},
          );
          const destination = new URL(ticket.uploadUrl);
          if (
            destination.protocol !== 'https:' ||
            destination.origin === window.location.origin ||
            destination.username ||
            destination.password
          ) {
            setError('上传地址无效，请重试。');
            return;
          }
          sendingFile = true;
          setStatus('正在上传…');
          setPercent(0);
          await axios.put(destination.href, file, {
            headers: ticket.headers,
            withCredentials: false,
            withXSRFToken: false,
            onUploadProgress: ({loaded}) =>
              setPercent(Math.min(100, Math.round((100 * loaded) / file.size))),
          });
          sendingFile = false;
          uploaded.current = {file, uploadId: ticket.uploadId};
        }
        setPercent(null);
        setStatus('正在登记素材…');
        await studioRegisterAsset(
          {workspaceId, ipId, uploadId: uploaded.current.uploadId},
          {source, credit, scope},
          {timeout: 60_000},
        );
        uploaded.current = null;
        form.reset();
        setStatus('素材已登记。');
        router.refresh();
      } catch (failure) {
        if (sendingFile) {
          setError('文件上传失败，请重试。');
          return;
        }
        const response = isAxiosError(failure) ? failure.response : undefined;
        if (response?.status === 422) {
          uploaded.current = null;
          setError('文件校验未通过或凭证已过期，请重新上传。');
        } else if (response?.data?.error === 'asset_storage_unavailable') {
          setError('素材存储暂未就绪，请稍后再试。');
        } else if (response?.status === 400) {
          setError('请检查文件名称和素材信息后重试。');
        } else if (response && [401, 403, 409].includes(response.status)) {
          setError(studioActionError(failure, () => router.refresh()));
        } else {
          setError('暂时无法登记素材，请重试。');
        }
      } finally {
        setPercent(null);
      }
    });
  }

  return (
    <Layout as="form" onSubmit={submit}>
      <FieldSet disabled={pending}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="studio-asset-file">素材文件</FieldLabel>
            <Input
              id="studio-asset-file"
              name="file"
              type="file"
              accept="image/png,image/jpeg,image/webp,audio/wav,audio/x-wav,audio/mpeg"
              required
              aria-describedby="studio-asset-types"
              onChange={() => {
                uploaded.current = null;
                setStatus('');
                setError('');
              }}
            />
            <FieldDescription id="studio-asset-types">
              PNG、JPEG、WebP、WAV 或 MP3，最大 10 MiB。
            </FieldDescription>
          </Field>
          <Layout className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="studio-asset-source">来源</FieldLabel>
              <Input
                id="studio-asset-source"
                name="source"
                maxLength={2000}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="studio-asset-credit">署名</FieldLabel>
              <Input
                id="studio-asset-credit"
                name="credit"
                maxLength={500}
                required
              />
            </Field>
          </Layout>
          <Field>
            <FieldLabel htmlFor="studio-asset-scope">使用范围</FieldLabel>
            <Input
              id="studio-asset-scope"
              name="scope"
              maxLength={2000}
              required
            />
          </Field>
          {error && <FieldError>{error}</FieldError>}
          {status && !error && (
            <Text as="p" role="status" variant="meta">
              {status}
            </Text>
          )}
          {percent !== null && (
            <Progress
              value={percent}
              aria-label="素材上传进度"
              aria-valuenow={percent}
            />
          )}
          <Button type="submit" className="self-start" disabled={pending}>
            上传素材
          </Button>
        </FieldGroup>
      </FieldSet>
    </Layout>
  );
}
