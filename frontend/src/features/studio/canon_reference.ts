import {ipHref} from './ip_paths';

export const canonKindNames = {
  character: '角色',
  world: '世界观',
  timeline: '时间线',
};

export function canonReferenceHref(
  workspaceId: string,
  ipId: string,
  canonId: string,
  versionId: string,
) {
  return (
    ipHref(workspaceId, ipId, 'settings') +
    '&' +
    new URLSearchParams({canon: canonId, version: versionId})
  );
}
