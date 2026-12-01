export type WorkScope = {workspaceId: string; workId: string};
export function workHref(
  scope: WorkScope,
  section = '',
  extra: Record<string, string> = {},
) {
  const query = new URLSearchParams({workspace: scope.workspaceId, ...extra});
  return `/studio/works/${encodeURIComponent(scope.workId)}${section ? '/' + section : ''}?${query}`;
}
export function worksHref(workspace: string, ip: string) {
  return '/studio/works?' + new URLSearchParams({workspace, ip});
}
const reviewLabels: Record<string, string> = {
  visual: '画面',
  audio: '配音',
  subtitle: '字幕',
  source: '来源场次',
};
export function reviewLabel(fields: string[]) {
  return fields.map((field) => reviewLabels[field] ?? field).join('、');
}
