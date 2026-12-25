import { describe, expect, it } from 'vitest';
import { SwitchTarget } from '#lib/shell/switch-target.ts';

describe('SwitchTarget', () => {
  it.each([
    ['/objectives/abc', '/objectives'],
    ['/tasks/abc', '/tasks'],
    ['/artifacts/abc', '/artifacts'],
    ['/artifacts/v1/b', '/artifacts'],
    ['/benches/studio-mac', '/benches'],
    ['/github/pulls/abc', '/github'],
    ['/settings/agents/abc', '/settings/agents'],
    ['/questions/abc', '/'],
  ])('takes the detail page %s to %s', (pathname, target) => {
    expect(SwitchTarget.of(pathname)).toBe(target);
  });

  it.each([
    '/',
    '/objectives',
    '/github',
    '/settings/agents',
    '/settings/profile',
    '/pair',
  ])('leaves %s as it is', (pathname) => {
    expect(SwitchTarget.of(pathname)).toBe(pathname);
  });
});
