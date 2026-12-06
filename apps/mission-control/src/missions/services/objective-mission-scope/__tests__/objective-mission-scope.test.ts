import { describe, expect, it } from 'vitest';

import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';

const readable = [
  {
    form: 'a GitHub epic',
    input: {
      provider: 'github',
      level: 'epic',
      url: 'https://github.com/octo-org/widgets/issues/662',
    },
    expected: {
      scopeKind: 'epic',
      scopeId: '662',
      repository: 'octo-org/widgets',
    },
  },
  {
    form: 'a GitHub organization Project',
    input: {
      provider: 'github',
      level: 'initiative',
      url: 'https://github.com/orgs/octo-org/projects/4',
    },
    expected: { scopeKind: 'initiative', scopeId: '4', owner: 'octo-org' },
  },
  {
    form: 'a GitHub user Project opened on a view',
    input: {
      provider: 'github',
      level: 'initiative',
      url: 'https://github.com/users/octocat/projects/12/views/1',
    },
    expected: { scopeKind: 'initiative', scopeId: '12', owner: 'octocat' },
  },
  {
    form: 'a Jira epic',
    input: {
      provider: 'jira',
      level: 'epic',
      url: 'https://acme.atlassian.net/browse/DL-11',
    },
    expected: { scopeKind: 'epic', scopeId: 'DL-11' },
  },
  {
    form: 'a Jira idea',
    input: {
      provider: 'jira',
      level: 'initiative',
      url: 'https://acme.atlassian.net/browse/IDEA-1',
    },
    expected: { scopeKind: 'initiative', scopeId: 'IDEA-1' },
  },
] as const;

const unreadable = [
  {
    form: 'a GitHub epic URL that is not an issue',
    provider: 'github',
    level: 'epic',
    url: 'https://github.com/octo-org/widgets/pull/7',
  },
  {
    form: 'a GitHub Project URL given for an epic',
    provider: 'github',
    level: 'epic',
    url: 'https://github.com/orgs/octo-org/projects/4',
  },
  {
    form: 'an issue URL on another host',
    provider: 'github',
    level: 'epic',
    url: 'https://example.com/octo-org/widgets/issues/1',
  },
  {
    form: 'a Jira URL that is not a browse URL',
    provider: 'jira',
    level: 'epic',
    url: 'https://acme.atlassian.net/jira/software/projects/DL/boards/1',
  },
  {
    form: 'a provider with no missions',
    provider: 'linear',
    level: 'epic',
    url: 'https://linear.app/acme/issue/DL-1',
  },
] as const;

describe('ObjectiveMissionScope', () => {
  it.each(readable)('reads $form', ({ input, expected }) => {
    expect(ObjectiveMissionScope.of(input)).toEqual(expected);
  });

  it.each(unreadable)('gives no scope for $form', (input) => {
    expect(ObjectiveMissionScope.of(input)).toBeNull();
  });
});
