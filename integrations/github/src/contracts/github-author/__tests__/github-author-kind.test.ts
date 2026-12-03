import { describe, expect, it } from 'vitest';

import { GithubAuthorKind } from '#src/contracts/github-author/github-author-kind.ts';

describe('GithubAuthorKind.isBot', () => {
  it.each([
    ['an account type of Bot', { login: 'bumpbot', type: 'Bot' }, true],
    ['a login ending in [bot]', { login: 'bumpbot[bot]', type: 'User' }, true],
    ['a login ending in [bot] and no type', { login: 'bumpbot[bot]' }, true],
    ['a person', { login: 'grace', type: 'User' }, false],
    ['a login with [bot] in the middle', { login: 'a[bot]b' }, false],
    ['a deleted account', { login: null, type: null }, false],
  ])('reads %s', (_name, account, expected) => {
    expect(
      GithubAuthorKind.isBot({
        login: account.login,
        type: 'type' in account ? account.type : undefined,
      }),
    ).toBe(expected);
  });
});
