import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { InMemoryMissionObjectives } from '#src/tasks/__tests__/support/missions/in-memory-mission-objectives.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';

/**
 * What the task tests' objectives hold: an epic of `acme/app`, an initiative whose open epics are
 * in `acme/api` and `acme/web`, a Jira epic and initiative, and an epic whose URL is a pull
 * request.
 */
export class HeldTaskObjectives {
  static into(holdings: InMemoryMissionObjectives): void {
    holdings.store(taskObjectives.githubEpic, {
      url: 'https://github.com/acme/app/issues/12',
    });
    holdings.store(taskObjectives.initiative, {
      level: 'initiative',
      url: 'https://github.com/orgs/acme/projects/2',
      epics: [
        ProposedMissionFixtures.epic({
          url: 'https://github.com/acme/web/issues/1',
        }),
        ProposedMissionFixtures.epic({
          nodeId: 'E2',
          url: 'https://github.com/acme/api/issues/2',
        }),
      ],
    });
    holdings.store(taskObjectives.jiraEpic, {
      provider: 'jira',
      site: 'acme.atlassian.net',
      url: 'https://acme.atlassian.net/browse/APP-7',
    });
    holdings.store(taskObjectives.jiraInitiative, {
      provider: 'jira',
      site: 'acme.atlassian.net',
      level: 'initiative',
      url: 'https://acme.atlassian.net/browse/IDEA-3',
      tickets: [],
    });
    holdings.store(taskObjectives.pullRequest, {
      url: 'https://github.com/acme/app/pull/3',
    });
  }
}
