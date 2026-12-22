import { describe, expect, it } from 'vitest';
import { NavItems, navItems } from '#lib/shell/nav-items.ts';

describe('navItems', () => {
  it('has every destination built, with Objectives and Benches at their own paths', () => {
    expect(
      navItems.filter(({ available }) => !available).map(({ label }) => label),
    ).toEqual([]);
    expect(navItems.find(({ label }) => label === 'Benches')?.href).toBe(
      '/benches',
    );
    expect(navItems.find(({ label }) => label === 'Objectives')?.href).toBe(
      '/objectives',
    );
    expect(navItems.find(({ label }) => label === 'Artifacts')?.href).toBe(
      '/artifacts',
    );
    expect(navItems.find(({ label }) => label === 'Tasks')?.href).toBe(
      '/tasks',
    );
  });
});

describe('NavItems.isCurrent', () => {
  it.each([
    ['/settings', '/settings', true],
    ['/settings/passkeys', '/settings', true],
    ['/settings-other', '/settings', false],
    ['/agents', '/settings', false],
    ['/', '/', true],
    ['/github', '/', false],
    ['/artifacts/10000000-0000-4000-8000-000000000001', '/artifacts', true],
  ])('%s under %s is %s', (pathname, href, expected) => {
    expect(NavItems.isCurrent({ pathname, href })).toBe(expected);
  });
});

describe('NavItems.mostSpecific', () => {
  const hrefs = ['/settings', '/settings/service-accounts'];

  it.each([
    ['/settings/service-accounts', '/settings/service-accounts'],
    ['/settings/service-accounts/new', '/settings/service-accounts'],
    ['/settings/passkeys', '/settings'],
    ['/settings', '/settings'],
    ['/agents', undefined],
  ])('%s picks %s', (pathname, expected) => {
    expect(NavItems.mostSpecific({ pathname, hrefs })).toBe(expected);
  });
});
