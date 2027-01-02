import { describe, expect, it } from 'vitest';

import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { objectiveRepositories } from '#src/tasks/missions/services/objective-repositories/objective-repositories.ts';

const { epic, objective, ticket } = ProposedMissionFixtures;

/** An epic in a repository, and an initiative whose one ticket lives outside its epics' repositories. */
class Planned {
  static epicIn(repository: string, state: 'open' | 'closed' = 'open') {
    return epic({
      url: `https://github.com/${repository}/issues/100`,
      state,
    });
  }

  static initiative(...epics: ReturnType<typeof epic>[]) {
    return objective({
      level: 'initiative',
      url: 'https://github.com/orgs/acme/projects/4',
      epics,
      tickets: [ticket({ url: 'https://github.com/acme/tickets/issues/1' })],
    });
  }
}

describe('UrlObjectiveRepositories', () => {
  it('takes an epic’s own repository, not its tickets’', () => {
    const proposed = objective({
      tickets: [ticket({ url: 'https://github.com/acme/web/issues/1' })],
    });

    expect(objectiveRepositories.forPreparation(proposed)).toEqual({
      repository: 'acme/app',
      suggestedRepositories: [],
    });
  });

  it('takes the repository an initiative’s open epics share', () => {
    const proposed = Planned.initiative(
      Planned.epicIn('acme/api'),
      Planned.epicIn('acme/api'),
      Planned.epicIn('acme/old', 'closed'),
    );

    expect(objectiveRepositories.forPreparation(proposed)).toEqual({
      repository: 'acme/api',
      suggestedRepositories: [],
    });
  });

  it('suggests each repository once, sorted, when open epics share none', () => {
    const proposed = Planned.initiative(
      Planned.epicIn('acme/web'),
      Planned.epicIn('acme/api'),
      Planned.epicIn('acme/web'),
      Planned.epicIn('acme/old', 'closed'),
    );

    expect(objectiveRepositories.forPreparation(proposed)).toEqual({
      repository: null,
      suggestedRepositories: ['acme/api', 'acme/web'],
    });
  });
});

describe('UrlObjectiveRepositories with nothing to name', () => {
  it.each([
    [
      'an initiative with no open epic',
      Planned.initiative(Planned.epicIn('acme/a', 'closed')),
    ],
    [
      'a Jira initiative',
      objective({
        provider: 'jira',
        level: 'initiative',
        url: 'https://acme.atlassian.net/browse/APP-1',
        epics: [epic({ url: 'https://acme.atlassian.net/browse/APP-2' })],
      }),
    ],
    [
      'a Jira epic',
      objective({
        provider: 'jira',
        url: 'https://acme.atlassian.net/browse/APP-2',
      }),
    ],
  ])('names and suggests nothing for %s', (_name, proposed) => {
    expect(objectiveRepositories.forPreparation(proposed)).toEqual({
      repository: null,
      suggestedRepositories: [],
    });
  });
});
