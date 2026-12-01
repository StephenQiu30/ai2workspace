export function publishedWorkPath(workId: string) {
  return '/works/' + encodeURIComponent(workId);
}

export function publishedIPPath(publicIpId: string) {
  return '/ips/' + encodeURIComponent(publicIpId);
}
