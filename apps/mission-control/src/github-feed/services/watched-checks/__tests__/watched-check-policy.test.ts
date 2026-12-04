import { describe, expect, it } from 'vitest';

import { WatchRules } from '#src/github-feed/services/watched-checks/__tests__/support/watch-rules.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

const app = 'acme/app';

describe('WatchedCheckPolicy rules', () => {
  const policy = new WatchedCheckPolicy({
    rules: WatchRules.everywhere(['release', 'Deploy*']),
  });

  it('watches a check whose name a rule gives exactly', () => {
    expect(policy.watchSource({ repository: app, checkName: 'release' })).toBe(
      'rule',
    );
    expect(
      policy.watchSource({ repository: app, checkName: 'release-notes' }),
    ).toBeNull();
  });

  it('watches every check a prefix rule starts', () => {
    expect(
      policy.watchSource({ repository: app, checkName: 'Deploy to Staging' }),
    ).toBe('rule');
    expect(policy.watchSource({ repository: app, checkName: 'Deploy' })).toBe(
      'rule',
    );
    expect(
      policy.watchSource({ repository: app, checkName: 'deploy to staging' }),
    ).toBeNull();
  });

  it('applies to every repository alike', () => {
    expect(
      policy.watchSource({ repository: 'acme/web', checkName: 'Deploy prod' }),
    ).toBe('rule');
  });

  it('watches everything for a lone *, and nothing without rules', () => {
    expect(
      new WatchedCheckPolicy({
        rules: WatchRules.everywhere(['*']),
      }).watchSource({
        repository: app,
        checkName: 'lint',
      }),
    ).toBe('rule');
    expect(
      new WatchedCheckPolicy().watchSource({
        repository: app,
        checkName: 'lint',
      }),
    ).toBeNull();
  });
});

describe('WatchedCheckPolicy rules for some repositories', () => {
  const policy = new WatchedCheckPolicy({
    rules: [
      { repository: 'lps-*', pattern: 'Deploy to staging' },
      { repository: 'acme/web', pattern: 'Release' },
    ],
  });

  it('watches a workflow only in the repositories the rule names by prefix', () => {
    const watching = (repository: string) =>
      policy.watchSource({ repository, checkName: 'Deploy to staging' });

    expect(watching('think-lp/lps-api')).toBe('rule');
    expect(watching('think-lp/LPS-client')).toBe('rule');
    expect(watching('think-lp/dash')).toBeNull();
  });

  it('matches an owner-qualified repository against the full name', () => {
    expect(
      policy.watchSource({ repository: 'acme/web', checkName: 'Release' }),
    ).toBe('rule');
    expect(
      policy.watchSource({ repository: 'other/web', checkName: 'Release' }),
    ).toBeNull();
  });
});

describe('WatchedCheckPolicy repository exceptions', () => {
  const policy = new WatchedCheckPolicy({
    rules: WatchRules.everywhere(['Deploy*']),
    overrides: [
      { repository: app, checkName: 'lint', mode: 'watch' },
      { repository: app, checkName: 'Deploy to Staging', mode: 'ignore' },
    ],
  });

  it('watches a check the rules skip when the repository says to', () => {
    expect(policy.watchSource({ repository: app, checkName: 'lint' })).toBe(
      'repo',
    );
  });

  it('ignores a check the rules match when the repository says to', () => {
    expect(
      policy.watchSource({ repository: app, checkName: 'Deploy to Staging' }),
    ).toBeNull();
    expect(
      policy.watchSource({ repository: app, checkName: 'Deploy to Prod' }),
    ).toBe('rule');
  });

  it('keeps an exception to the repository it was made for', () => {
    expect(
      policy.watchSource({ repository: 'acme/web', checkName: 'lint' }),
    ).toBeNull();
    expect(
      policy.watchSource({
        repository: 'acme/web',
        checkName: 'Deploy to Staging',
      }),
    ).toBe('rule');
  });

  it('says watch when a repository watches a check the rules also match', () => {
    const both = new WatchedCheckPolicy({
      rules: WatchRules.everywhere(['lint']),
      overrides: [{ repository: app, checkName: 'lint', mode: 'watch' }],
    });

    expect(both.watchSource({ repository: app, checkName: 'lint' })).toBe(
      'repo',
    );
  });
});

describe('WatchedCheckPolicy verdicts', () => {
  const policy = new WatchedCheckPolicy({
    rules: [
      { repository: 'lps-*', pattern: 'ci' },
      { repository: '*', pattern: 'Deploy*' },
    ],
    overrides: [
      { repository: app, checkName: 'lint', mode: 'watch' },
      { repository: app, checkName: 'Deploy to Staging', mode: 'ignore' },
    ],
  });

  it('names the first rule that covers a check', () => {
    expect(
      policy.verdict({ repository: 'acme/lps-api', checkName: 'ci' }),
    ).toEqual({
      watched: true,
      source: 'rule',
      rule: { repository: 'lps-*', pattern: 'ci' },
    });
  });

  it('puts the repository’s own word before any rule', () => {
    expect(policy.verdict({ repository: app, checkName: 'lint' })).toEqual({
      watched: true,
      source: 'repo',
    });
    expect(
      policy.verdict({ repository: app, checkName: 'Deploy to Staging' }),
    ).toEqual({ watched: false, because: 'repository_ignored' });
  });

  it('says no rule matches when nothing covers the check', () => {
    expect(policy.verdict({ repository: app, checkName: 'ci' })).toEqual({
      watched: false,
      because: 'no_rule',
    });
  });
});
