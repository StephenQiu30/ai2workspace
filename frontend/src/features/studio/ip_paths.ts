export function workspaceIdFrom(value: string | string[] | undefined) {
  return typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)
    ? value
    : undefined;
}

export function ipHref(
  workspaceId: string,
  id: string,
  section?: 'settings' | 'assets',
) {
  return `/studio/ips/${encodeURIComponent(id)}${section ? `/${section}` : ''}?workspace=${encodeURIComponent(workspaceId)}`;
}
