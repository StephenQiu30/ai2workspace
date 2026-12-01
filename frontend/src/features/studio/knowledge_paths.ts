import {ipHref} from './ip_paths';

type Scope = {workspaceId: string; ipId: string; workId?: string};

export function citationHref(scope: Scope, pin: Api.EvidenceReadRequest) {
  const [path] = ipHref(scope.workspaceId, scope.ipId).split('?');
  const params = new URLSearchParams({
    workspace: scope.workspaceId,
    sourceId: pin.sourceId,
    sourceVersionId: pin.sourceVersionId,
    locator: pin.locator,
  });
  if (scope.workId) params.set('workId', scope.workId);
  return `${path}/knowledge/citation?${params}`;
}
