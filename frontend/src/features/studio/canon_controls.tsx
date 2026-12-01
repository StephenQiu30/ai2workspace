'use client';

import {useId, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {Badge} from '@/components/ui/badge';
import {Button} from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {Field, FieldError, FieldGroup, FieldLabel} from '@/components/ui/field';
import {Input} from '@/components/ui/input';
import {Item, ItemContent, ItemGroup, ItemTitle} from '@/components/ui/item';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {Textarea} from '@/components/ui/textarea';
import {
  studioApproveCanon,
  studioCreateCanon,
  studioCreateCanonVersion,
} from '@/services/generated/api/studio';
import {canonKindNames, canonReferenceHref} from './canon_reference';
import {studioActionError} from './studio_action_error';

type CanonLocation = {workspaceId: string; ipId: string};

export function CanonDraftDialog({
  workspaceId,
  ipId,
  canon,
}: CanonLocation & {canon?: Api.Canon}) {
  const router = useRouter();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const label = canon ? '新建版本' : '新建设定';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError('');
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant={canon ? 'outline' : 'default'} size="sm">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {canon ? `新建版本 · ${canon.title}` : label}
          </DialogTitle>
        </DialogHeader>
        <Layout
          as="form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const content = String(data.get('content') ?? '');
            const title = String(data.get('title') ?? '').trim();
            if (!content.trim() || (!canon && !title)) {
              setError('请填写设定名称和内容。');
              return;
            }
            setError('');
            start(async () => {
              try {
                if (canon) {
                  await studioCreateCanonVersion(
                    {workspaceId, ipId, canonId: canon.id},
                    {content},
                  );
                } else {
                  const kind = data.get('kind');
                  if (
                    kind !== 'character' &&
                    kind !== 'world' &&
                    kind !== 'timeline'
                  ) {
                    setError('请选择设定类型。');
                    return;
                  }
                  await studioCreateCanon(
                    {workspaceId, ipId},
                    {kind, title, content},
                  );
                }
                setOpen(false);
                router.refresh();
              } catch (failure) {
                setError(
                  isAxiosError(failure) && failure.response?.status === 400
                    ? '请核对设定内容，名称最多 120 个字符。'
                    : studioActionError(failure, () => router.refresh()),
                );
              }
            });
          }}
        >
          <FieldGroup>
            {!canon && (
              <>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-kind`}>设定类型</FieldLabel>
                  <Select
                    name="kind"
                    defaultValue="character"
                    disabled={pending}
                  >
                    <SelectTrigger id={`${fieldId}-kind`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(canonKindNames).map(([kind, name]) => (
                        <SelectItem key={kind} value={kind}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-title`}>设定名称</FieldLabel>
                  <Input
                    id={`${fieldId}-title`}
                    name="title"
                    maxLength={120}
                    required
                    disabled={pending}
                  />
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor={`${fieldId}-content`}>设定内容</FieldLabel>
              <Textarea
                id={`${fieldId}-content`}
                name="content"
                required
                disabled={pending}
                defaultValue={canon?.versions[0]?.content}
                className="max-h-64 overflow-y-auto"
              />
            </Field>
            {error && <FieldError>{error}</FieldError>}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? '提交中…' : '提交草稿'}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </Layout>
      </DialogContent>
    </Dialog>
  );
}

export function CanonHistory({
  workspaceId,
  ipId,
  canon,
  canApprove,
}: CanonLocation & {canon: Api.Canon; canApprove: boolean}) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const current = canon.versions.find((v) => v.id === canon.currentVersionId);
  return (
    <AccordionItem value={canon.id}>
      <AccordionTrigger>
        <Layout
          flow="row"
          className="min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1"
        >
          <Text className="break-all font-medium">{canon.title}</Text>
          <Text variant="meta">{canonKindNames[canon.kind]}</Text>
          <Text variant="meta">
            {current ? `正式 V${current.number}` : '待确认'}
          </Text>
        </Layout>
      </AccordionTrigger>
      <AccordionContent>
        <Layout flow="stack" className="gap-3 py-1">
          <Layout>
            <CanonDraftDialog
              workspaceId={workspaceId}
              ipId={ipId}
              canon={canon}
            />
          </Layout>
          {error && <FieldError>{error}</FieldError>}
          <ItemGroup>
            {canon.versions.map((version) => (
              <Item key={version.id} variant="muted" className="items-start">
                <ItemContent className="min-w-0 gap-2">
                  <ItemTitle>
                    V{version.number}
                    <Badge
                      variant={
                        version.id === current?.id ? 'secondary' : 'outline'
                      }
                    >
                      {version.id === current?.id
                        ? '正式版'
                        : version.approvedAt
                          ? '历史正式版'
                          : '草稿'}
                    </Badge>
                  </ItemTitle>
                  <Text as="p" className="whitespace-pre-wrap wrap-anywhere">
                    {version.content}
                  </Text>
                  {version.approvedAt && (
                    <Text variant="meta" className="wrap-anywhere">
                      确认人 {version.approvedBy}
                    </Text>
                  )}
                </ItemContent>
                {version.approvedAt ? (
                  <Button asChild variant="link" size="sm">
                    <Link
                      href={canonReferenceHref(
                        workspaceId,
                        ipId,
                        canon.id,
                        version.id,
                      )}
                      prefetch={false}
                    >
                      查看 V{version.number} 引用
                    </Link>
                  </Button>
                ) : (
                  canApprove && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        setError('');
                        start(async () => {
                          try {
                            await studioApproveCanon(
                              {
                                workspaceId,
                                ipId,
                                canonId: canon.id,
                                versionId: version.id,
                              },
                              {expectedCurrentId: canon.currentVersionId ?? ''},
                            );
                            router.refresh();
                          } catch (failure) {
                            if (
                              isAxiosError(failure) &&
                              failure.response?.status === 409
                            ) {
                              setError(
                                '正式版本已变更，请核对最新版本后再确认。',
                              );
                              router.refresh();
                            } else {
                              setError(
                                studioActionError(failure, () =>
                                  router.refresh(),
                                ),
                              );
                            }
                          }
                        });
                      }}
                    >
                      确认 V{version.number} 为正式版
                    </Button>
                  )
                )}
              </Item>
            ))}
          </ItemGroup>
        </Layout>
      </AccordionContent>
    </AccordionItem>
  );
}
