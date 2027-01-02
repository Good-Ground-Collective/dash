import { describe, expect, it } from 'vitest';

import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { GithubCheckTargets } from '#src/tasks/missions/definitions/github-check-targets/github-check-targets.ts';

const { epic, objective, ticket } = ProposedMissionFixtures;

const initiative = objective({
  level: 'initiative',
  url: 'https://github.com/orgs/acme/projects/4',
  tickets: [
    ticket({ url: 'https://github.com/ACME/WEB/issues/2' }),
    ticket({ url: 'https://github.com/acme/old/issues/3', state: 'closed' }),
  ],
  epics: [epic({ url: 'https://github.com/acme/api/issues/1' })],
});

describe('GithubCheckTargets', () => {
  it('names the repositories of an initiative’s open tickets and epics', () => {
    expect(
      GithubCheckTargets.of({ objective: initiative, repository: null }),
    ).toEqual(['ACME/WEB', 'acme/api']);
  });

  it('names once a repository that a ticket spells in another case', () => {
    expect(
      GithubCheckTargets.of({
        objective: initiative,
        repository: 'acme/web',
      }),
    ).toEqual(['acme/api', 'acme/web']);
  });

  it('names an epic’s repository alone, whatever its tickets name', () => {
    const proposed = objective({
      tickets: [ticket({ url: 'https://github.com/acme/web/issues/2' })],
    });

    expect(
      GithubCheckTargets.of({ objective: proposed, repository: 'acme/app' }),
    ).toEqual(['acme/app']);
  });
});
