import { describe, expect, it } from 'vitest';

import { GuestDefaultBranchScope } from '#src/github-feed/services/guest-github-source/guest-default-branch-scope.ts';

class Rules {
  static rule(repository: string) {
    return { id: repository, repository, pattern: '*' };
  }
}

const { rule } = Rules;

describe('GuestDefaultBranchScope', () => {
  it('is nothing when no rule could cover the organization and nothing is watched in it', () => {
    expect(
      GuestDefaultBranchScope.of({
        organization: 'acme-widgets',
        rules: [rule('other-org/*'), rule('other-org/app')],
        overrides: [
          { repository: 'other-org/app', checkName: 'build', mode: 'watch' },
          {
            repository: 'acme-widgets/app',
            checkName: 'build',
            mode: 'ignore',
          },
        ],
        failingRepositories: ['acme-widgets/app'],
      }),
    ).toBeUndefined();
  });

  it('covers the repositories a name-only or an owner-qualified rule matches, whatever the case', () => {
    const scope = GuestDefaultBranchScope.of({
      organization: 'Acme-Widgets',
      rules: [rule('storefront-*'), rule('acme-widgets/warehouse')],
      overrides: [],
      failingRepositories: [],
    });

    expect(scope?.covers?.('acme-widgets/storefront-admin')).toBe(true);
    expect(scope?.covers?.('acme-widgets/warehouse')).toBe(true);
    expect(scope?.covers?.('acme-widgets/billing')).toBe(false);
  });

  it('lists only the repositories watched by name, with no listing of the organization, when no rule applies', () => {
    const scope = GuestDefaultBranchScope.of({
      organization: 'acme-widgets',
      rules: [rule('other-org/*')],
      overrides: [
        {
          repository: 'acme-widgets/app',
          checkName: 'build',
          mode: 'watch',
        },
        {
          repository: 'acme-widgets/app',
          checkName: 'lint',
          mode: 'watch',
        },
      ],
      failingRepositories: ['acme-widgets/app', 'other-org/app'],
    });

    expect(scope).toMatchObject({
      covers: null,
      watched: ['acme-widgets/app'],
      failing: ['acme-widgets/app'],
    });
  });
});
