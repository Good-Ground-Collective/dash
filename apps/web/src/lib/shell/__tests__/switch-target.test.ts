import { describe, expect, it } from 'vitest';
import { SwitchTarget } from '#lib/shell/switch-target.ts';

const routes = Object.keys(import.meta.glob('/src/routes/**/+page.svelte')).map(
  (file) => file.slice('/src/routes'.length, -'/+page.svelte'.length) || '/',
);
const staticRoutes = routes.filter((route) => !route.includes('['));
const detailRoutes = routes.filter((route) => route.includes('['));
const keptOnSwitch: string[] = [];

describe('SwitchTarget', () => {
  it('takes every page with a parameter in its path to a page without one', () => {
    expect(detailRoutes).not.toEqual([]);

    for (const route of detailRoutes) {
      if (keptOnSwitch.includes(route)) continue;
      const pathname = route.replace(/\[[^\]]+\]/g, 'sample');
      const target = SwitchTarget.of(pathname);

      expect(target, route).not.toBe(pathname);
      expect(staticRoutes, route).toContain(target);
    }
  });

  it.each([
    ['/objectives/abc', '/objectives'],
    ['/tasks/abc', '/tasks'],
    ['/artifacts/abc', '/artifacts'],
    ['/artifacts/v1/b', '/artifacts'],
    ['/benches/studio-mac', '/benches'],
    ['/github/pulls/abc', '/github'],
    ['/settings/agents/abc', '/settings/agents'],
    ['/settings/integrations/github/abc', '/settings/integrations/github'],
    ['/settings/integrations/jira/a/B', '/settings/integrations/jira'],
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
