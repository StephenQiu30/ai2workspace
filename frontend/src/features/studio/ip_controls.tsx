'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {Layout} from '@/components/layout/layout';
import {Text} from '@/components/layout/typography';
import {Button} from '@/components/ui/button';
import {Field, FieldError, FieldGroup, FieldLabel} from '@/components/ui/field';
import {Input} from '@/components/ui/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import {
  studioAssignIpMember,
  studioCreateIp,
  studioGrantCanonReviewer,
  studioRevokeCanonReviewer,
  studioRevokeIpMember,
} from '@/services/generated/api/studio';
import {studioActionError} from './studio_action_error';
import {ipHref} from './ip_paths';

export function CreateIPForm({workspaceId}: {workspaceId: string}) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  return (
    <Layout
      as="form"
      onSubmit={(event) => {
        event.preventDefault();
        const title = String(
          new FormData(event.currentTarget).get('title') ?? '',
        ).trim();
        if (!title) {
          setError('请输入 IP 名称。');
          return;
        }
        setError('');
        start(async () => {
          try {
            const ip = await studioCreateIp({workspaceId}, {title});
            router.push(ipHref(workspaceId, ip.id));
            router.refresh();
          } catch (failure) {
            setError(studioActionError(failure, () => router.refresh()));
          }
        });
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="ip-title">IP 名称</FieldLabel>
          <Layout className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="ip-title"
              name="title"
              required
              maxLength={120}
              disabled={pending}
            />
            <Button type="submit" disabled={pending}>
              {pending ? '创建中…' : '创建 IP'}
            </Button>
          </Layout>
          {error && <FieldError>{error}</FieldError>}
        </Field>
      </FieldGroup>
    </Layout>
  );
}

export function IPMembers({
  workspaceId,
  ipId,
  members,
}: {
  workspaceId: string;
  ipId: string;
  members: Api.Candidate[];
}) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  function updateMember(userId: string, action: typeof studioAssignIpMember) {
    setError('');
    start(async () => {
      try {
        await action({workspaceId, ipId, userId});
        router.refresh();
      } catch (failure) {
        setError(studioActionError(failure, () => router.refresh()));
      }
    });
  }
  if (!members.length) return <Text as="p">当前工作区暂无其他成员。</Text>;
  return (
    <>
      <ItemGroup>
        {members.map((member) => (
          <Item key={member.userId}>
            <ItemContent>
              <ItemTitle>{member.name}</ItemTitle>
            </ItemContent>
            <ItemActions className="flex-wrap">
              {member.assigned && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  aria-label={`${member.canApproveCanon ? '撤回' : '授予'} ${member.name} 的设定审阅资格`}
                  onClick={() =>
                    updateMember(
                      member.userId,
                      member.canApproveCanon
                        ? studioRevokeCanonReviewer
                        : studioGrantCanonReviewer,
                    )
                  }
                >
                  {member.canApproveCanon ? '撤回设定审阅' : '授予设定审阅'}
                </Button>
              )}
              <Button
                size="sm"
                variant={member.assigned ? 'outline' : 'secondary'}
                disabled={pending}
                aria-label={`${member.assigned ? '撤回' : '分派'} ${member.name}`}
                onClick={() =>
                  updateMember(
                    member.userId,
                    member.assigned
                      ? studioRevokeIpMember
                      : studioAssignIpMember,
                  )
                }
              >
                {member.assigned ? '撤回' : '分派'}
              </Button>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
      {error && <FieldError>{error}</FieldError>}
    </>
  );
}
