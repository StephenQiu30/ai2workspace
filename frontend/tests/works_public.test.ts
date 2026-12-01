import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
  publishedIPPath,
  publishedWorkPath,
} from '@/features/incubation/public_paths';
import {PublicIPNotes} from '@/features/incubation/public_ip_notes';

test('正式 IP 与作品共用稳定地址并编码为单一路径段', () => {
  assert.equal(publishedWorkPath('harbor-1'), '/works/harbor-1');
  assert.equal(publishedIPPath('archipelago-1'), '/ips/archipelago-1');
  assert.equal(
    publishedWorkPath('潮汐/续集'),
    '/works/%E6%BD%AE%E6%B1%90%2F%E7%BB%AD%E9%9B%86',
  );
  assert.equal(
    publishedIPPath('another?workspace=private'),
    '/ips/another%3Fworkspace%3Dprivate',
  );
});

test('仅呈现负责人批准的角色和世界观字段', () => {
  assert.equal(renderToStaticMarkup(createElement(PublicIPNotes, {})), '');
  const notes = renderToStaticMarkup(
    createElement(PublicIPNotes, {world: '三座海岛'}),
  );
  assert.match(notes, /世界观/);
  assert.match(notes, /三座海岛/);
  assert.doesNotMatch(notes, /角色/);
});
