import { describe, expect, it } from 'vitest';
import { githubConnectStatusSchema } from '#lib/api/github-connect/github-connect-contracts.ts';
import { RepositoryChoices } from '#lib/repository-picker/repository-choices.ts';

class Connected {
  static repository(fullName: string, archived?: boolean) {
    return { fullName, defaultBranch: 'main', archived };
  }
}

const { connections } = githubConnectStatusSchema.parse({
  account: null,
  connections: [
    {
      repositories: [
        Connected.repository('orchard/sync'),
        Connected.repository('orchard/old', true),
        Connected.repository('orchard/app'),
      ],
    },
    { suspended: true, repositories: [Connected.repository('paused/app')] },
    { suspended: false, repositories: [Connected.repository('Orchard/Sync')] },
  ],
});

const repositories = ['orchard/app', 'orchard/sync', 'orchard/web'];

describe('RepositoryChoices', () => {
  it('lists each repository once, without archived or suspended ones', () => {
    expect(RepositoryChoices.listed(connections)).toEqual([
      { fullName: 'orchard/app', defaultBranch: 'main' },
      { fullName: 'Orchard/Sync', defaultBranch: 'main' },
    ]);
  });

  it('puts the suggested ones first, in their order, once each', () => {
    expect(
      RepositoryChoices.suggestedFirst({
        repositories,
        suggested: ['Orchard/Web', 'orchard/sync', 'orchard/web', 'other/repo'],
      }),
    ).toEqual(['orchard/web', 'orchard/sync', 'orchard/app']);
  });

  it.each([
    {
      title: "the list's spelling for a listed name in any case",
      name: 'Orchard/APP',
      found: true,
    },
    {
      title: "'' for a name that is not listed",
      name: 'orchard/gone',
      found: false,
    },
    { title: "'' for no name", name: '', found: false },
  ])('gives $title', ({ name, found }) => {
    expect(RepositoryChoices.listedName({ repositories, name })).toBe(
      found ? 'orchard/app' : '',
    );
  });
});
