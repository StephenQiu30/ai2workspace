import {redirect} from 'next/navigation';
import {isAxiosError} from 'axios';
import {CircleAlertIcon} from 'lucide-react';
import {Alert, AlertDescription, AlertTitle} from '@/components/ui/alert';
import {DashboardFrame, DashboardEmpty} from './dashboard';
import {RefreshWorkspaceButton} from './dashboard_sheet';

export function StudioReadError({
  error,
  loginHref,
  workspaceId,
}: {
  error: unknown;
  loginHref: string;
  workspaceId?: string;
}) {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status === 401) redirect(loginHref);
  return (
    <DashboardFrame>
      {status === 403 ? (
        <DashboardEmpty
          workspaceId={workspaceId}
          title={workspaceId ? '当前无法访问此 IP' : '当前无法访问此工作区'}
          description="请联系工作区负责人核对权限。"
        />
      ) : (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden />
          <AlertTitle>
            暂时无法读取{workspaceId ? '制作项目' : '工作区'}
          </AlertTitle>
          <AlertDescription>
            <RefreshWorkspaceButton />
          </AlertDescription>
        </Alert>
      )}
    </DashboardFrame>
  );
}
