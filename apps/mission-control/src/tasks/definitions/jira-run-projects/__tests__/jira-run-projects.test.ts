import { describe, expect, it } from 'vitest';

import { JiraRunProjects } from '#src/tasks/definitions/jira-run-projects/jira-run-projects.ts';

class Epics {
  static at(key: string, state: 'open' | 'closed' = 'open') {
    return { url: `https://acme.atlassian.net/browse/${key}`, state };
  }
}

describe('JiraRunProjects.of', () => {
  it('takes an epic’s project from its key', () => {
    expect(
      JiraRunProjects.of({ level: 'epic', key: 'APP-7', epics: [] }),
    ).toEqual({ project: 'APP', discoveryProject: null });
  });

  it.each([
    [
      'the project most open epics are in',
      [Epics.at('AAA-1'), Epics.at('WEB-1'), Epics.at('WEB-2')],
      'WEB',
    ],
    [
      'the first by name of a tie',
      [Epics.at('WEB-1'), Epics.at('API-1')],
      'API',
    ],
    [
      'open epics over a greater number of closed ones',
      [
        Epics.at('API-1', 'closed'),
        Epics.at('API-2', 'closed'),
        Epics.at('WEB-1'),
      ],
      'WEB',
    ],
    ['closed epics when none is open', [Epics.at('API-1', 'closed')], 'API'],
    ['none with no epic', [], null],
  ])('takes %s for an initiative', (_, epics, project) => {
    expect(
      JiraRunProjects.of({ level: 'initiative', key: 'IDEA-3', epics }),
    ).toEqual({ project, discoveryProject: 'IDEA' });
  });
});
