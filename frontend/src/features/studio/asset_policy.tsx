'use client';

import {useCallback, useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {Button} from '@/components/ui/button';
import {FieldError} from '@/components/ui/field';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import {formatDateTime} from '@/lib/format';
import {
  studioGetAssetPolicy,
  studioListAssetPolicyAudit,
  studioSetAssetPurpose,
} from '@/services/generated/api/studio';
import {studioActionError} from './studio_action_error';

const uses = [
  {purpose: 'browse', label: '内部预览', grant: 'approve'},
  {purpose: 'production', label: '内部制作', grant: 'approve'},
  {purpose: 'download', label: '下载原件', grant: 'approve'},
  {purpose: 'public_browse', label: '公开浏览', grant: 'open'},
  {purpose: 'remix', label: '站内二创', grant: 'open'},
  {purpose: 'publish', label: '公开发布', grant: 'open'},
] as const satisfies ReadonlyArray<{
  purpose: Api.SetAssetPurposeRequest['purpose'];
  label: string;
  grant: Api.SetAssetPurposeRequest['decision'];
}>;

const decisionLabel = {approve: '批准', open: '开放', withdraw: '撤回'};

type PolicyProps = Api.studioGetAssetPolicyParams;

export function AssetPolicyControls(props: PolicyProps) {
  return (
    <PolicyPanel
      key={JSON.stringify([
        props.workspaceId,
        props.ipId,
        props.assetVersionId,
      ])}
      {...props}
    />
  );
}

function PolicyPanel({workspaceId, ipId, assetVersionId}: PolicyProps) {
  const router = useRouter();
  const [data, setData] = useState<{
    policy: Api.AssetPolicy;
    audit: Api.PolicyEvent[];
  }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) => {
      const params = {workspaceId, ipId, assetVersionId};
      return Promise.all([
        studioGetAssetPolicy(params, {signal}),
        studioListAssetPolicyAudit(params, {signal}),
      ]).then(
        ([policy, audit]) => {
          if (signal?.aborted) return;
          setData({policy, audit: audit.items});
          setError('');
        },
        (failure: unknown) => {
          if (signal?.aborted) return;
          setData(undefined);
          const status = isAxiosError(failure)
            ? failure.response?.status
            : undefined;
          setError(
            status === 401 || status === 403
              ? studioActionError(failure, () => router.refresh())
              : '暂时无法读取用途许可，请重试。',
          );
        },
      );
    },
    [workspaceId, ipId, assetVersionId, router],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function decide(use: (typeof uses)[number], granted: boolean) {
    if (!data || saving) return;
    const decision = granted ? 'withdraw' : use.grant;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await studioSetAssetPurpose(
        {workspaceId, ipId, assetVersionId},
        {
          purpose: use.purpose,
          decision,
          expectedRevision: data.policy.revision,
        },
      );
      setMessage(`已${decisionLabel[decision]}${use.label}。`);
      await load();
      router.refresh();
    } catch (failure) {
      const status = isAxiosError(failure)
        ? failure.response?.status
        : undefined;
      if (status === 409) {
        setMessage('许可已由其他操作更新，请核对当前状态后重试。');
        await load();
      } else {
        if (status === 401 || status === 403) setData(undefined);
        setError(studioActionError(failure, () => router.refresh()));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Layout as="section" flow="stack" className="gap-3">
      <Heading level={3} size="item">
        用途许可
      </Heading>
      {data && (
        <>
          <ItemGroup>
            {uses.map((use) => {
              const granted = data.policy.allowedPurposes.includes(use.purpose);
              const action = decisionLabel[granted ? 'withdraw' : use.grant];
              return (
                <Item size="xs" key={use.purpose}>
                  <ItemContent>
                    <ItemTitle>{use.label}</ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <Text variant="meta">{granted ? '已许可' : '未许可'}</Text>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      aria-label={`${action}${use.label}`}
                      onClick={() => void decide(use, granted)}
                    >
                      {action}
                    </Button>
                  </ItemActions>
                </Item>
              );
            })}
          </ItemGroup>
          <Accordion type="single" collapsible>
            <AccordionItem value="history">
              <AccordionTrigger>
                许可记录（{data.audit.length}）
              </AccordionTrigger>
              <AccordionContent>
                {data.audit.length === 0 ? (
                  <Text variant="meta">暂无许可变更记录。</Text>
                ) : (
                  <ItemGroup>
                    {data.audit.map((event) => (
                      <Item key={event.revision} size="xs">
                        <ItemContent>
                          <ItemTitle>
                            {event.decision === 'withdraw'
                              ? '撤回'
                              : event.decision === 'open'
                                ? '开放'
                                : '批准'}
                            {uses.find((use) => use.purpose === event.purpose)
                              ?.label ?? event.purpose}
                          </ItemTitle>
                          <Text variant="meta" className="break-all">
                            操作人 {event.actorId}
                          </Text>
                        </ItemContent>
                        <Text
                          as="time"
                          variant="meta"
                          dateTime={event.createdAt}
                        >
                          {formatDateTime(event.createdAt)}
                        </Text>
                      </Item>
                    ))}
                  </ItemGroup>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </>
      )}
      {!data && !error && (
        <Text role="status" variant="meta">
          正在读取许可…
        </Text>
      )}
      {message && (
        <Text role="status" variant="meta">
          {message}
        </Text>
      )}
      {error && <FieldError>{error}</FieldError>}
      {!data && error && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => void load()}
        >
          重新读取
        </Button>
      )}
    </Layout>
  );
}
