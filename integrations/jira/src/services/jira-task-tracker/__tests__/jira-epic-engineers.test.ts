import { afterEach, describe, expect, it } from 'vitest';

import { Roadmaps } from '#src/__tests__/support/roadmaps.ts';
import {
  adaUser,
  engineerFields,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('JiraEpicEngineers inheritance', () => {
  it('gives an epic with no Assigned Engineer its followed idea’s Engineer, inherited', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({ idea: { customFields: { customfield_1: adaUser } } }),
      engineerFields,
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(snapshot.epics.map(({ engineer }) => engineer)).toEqual([
      {
        name: 'Ada Example',
        avatarUrl: 'https://avatar.atlassian.test/ada/48',
        source: 'jira-idea',
        inherited: true,
      },
      expect.objectContaining({ inherited: true }),
    ]);
    expect(jira.jira.jqls()).toHaveLength(3);
  });

  it('reads the idea of a followed epic through its issue link with one more search', async () => {
    jira = await TrackerJira.start(
      Roadmaps.with({
        idea: { customFields: { customfield_1: [adaUser] } },
        epic: { links: [{ type: 'Polaris work item link', key: 'IDEA-1' }] },
      }),
      engineerFields,
    );

    const snapshot = await jira.tracker(['DL-10']).read();

    expect(snapshot.initiatives).toEqual([]);
    expect(snapshot.epics[0]?.engineer).toMatchObject({
      name: 'Ada Example',
      source: 'jira-idea',
      inherited: true,
    });
    expect(jira.jira.jqls()).toEqual([
      'key in (DL-10) ORDER BY key ASC',
      'parent in (DL-10) ORDER BY Rank ASC',
      'key in (IDEA-1) ORDER BY key ASC',
    ]);
  });
});
