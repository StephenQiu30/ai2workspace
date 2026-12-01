import {isAxiosError} from 'axios';
import {buildLoginHref} from '@/lib/format';

export function studioActionError(error: unknown, refresh: () => void) {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status === 401) {
    window.location.assign(
      buildLoginHref(window.location.pathname + window.location.search),
    );
    return '登录已过期，请重新登录。';
  }
  if (status === 403) {
    refresh();
    return '当前没有操作权限。';
  }
  if (status === 409) {
    refresh();
    return '数据已更新，请核对最新版本后重试。';
  }
  if (status === 400) return '请核对填写的内容。';
  return '请求未完成，请重试。';
}
