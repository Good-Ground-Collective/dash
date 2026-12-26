import { describe, expect, it } from 'vitest';
import { workspaceQuery } from '#lib/workspaces/workspace-query.ts';

const origin = 'https://dash.example.test';

class Address {
  static of(path: string): URL {
    return new URL(`${origin}${path}`);
  }
}

describe('workspaceQuery.requestedBy', () => {
  it.each([
    ['/agents?workspace=w1', 'w1'],
    ['/agents?needsYou=open&workspace=w1&workspace=w2', 'w1'],
    ['/?workspace=', ''],
    ['/agents?needsYou=open', null],
    ['/', null],
  ])('reads %s', (path, workspaceId) => {
    expect(workspaceQuery.requestedBy(Address.of(path))).toBe(workspaceId);
  });
});

describe('workspaceQuery.pathWithout', () => {
  it.each([
    ['/?workspace=w1', '/'],
    ['/agents?workspace=w1&needsYou=open', '/agents?needsYou=open'],
    ['/agents?session=a+b%26c&workspace=w1', '/agents?session=a+b%26c'],
    ['/agents?q=a%20b&workspace=w1&flag&&x=', '/agents?q=a%20b&flag&&x='],
    ['/?workspace=w1&a=1&workspace=w2', '/?a=1'],
    ['/?work%73pace=w1&a=1', '/?a=1'],
    ['/?workspaces=w1&Workspace=w2', '/?workspaces=w1&Workspace=w2'],
    ['/??workspace=w1', '/??workspace=w1'],
  ])('turns %s into %s', (path, without) => {
    expect(workspaceQuery.pathWithout(Address.of(path))).toBe(without);
  });

  it.each([
    '//evil.example/x?workspace=w1',
    '/\\evil.example/x?workspace=w1',
    '//?workspace=w1',
  ])('keeps %s on this site', (path) => {
    const asked = Address.of(path);

    const target = workspaceQuery.pathWithout(asked);

    expect(target.startsWith('/.//')).toBe(true);
    expect(new URL(target, origin).origin).toBe(origin);
    expect(new URL(target, origin).pathname).toBe(asked.pathname);
  });
});
