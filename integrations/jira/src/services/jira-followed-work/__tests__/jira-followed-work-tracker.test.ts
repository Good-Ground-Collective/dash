import { afterEach, describe, expect, it } from 'vitest';

import { jiraLogins } from '#src/__tests__/support/jira-logins.ts';
import {
  jiraTestSite,
  missingKey,
  roadmap,
  TrackerJira,
} from '#src/__tests__/support/tracker-jira.ts';
import { JiraFollowedWorkTracker } from '#src/services/jira-followed-work/jira-followed-work-tracker.ts';

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe.each(jiraLogins)('JiraFollowedWorkTracker with $kind', ({ login }) => {
  it('reads the followed keys with the credentials it is given and reports the keys Jira lacks', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = new JiraFollowedWorkTracker({ fetch: jira.jira.fetch() });

    const snapshot = await tracker.read({
      site: jiraTestSite,
      ...login,
      followedKeys: ['IDEA-1', missingKey],
    });

    expect(snapshot.initiatives.map(({ title }) => title)).toEqual([
      'Faster onboarding',
    ]);
    expect(snapshot.initiatives[0]?.url).toBe(
      `https://${jiraTestSite}/browse/IDEA-1`,
    );
    expect(snapshot.droppedKeys).toEqual([missingKey]);
  });

  it('reads an epic followed with no idea as an epic with no initiative', async () => {
    jira = await TrackerJira.start(roadmap);
    const tracker = new JiraFollowedWorkTracker({ fetch: jira.jira.fetch() });

    const snapshot = await tracker.read({
      site: jiraTestSite,
      ...login,
      followedKeys: ['DL-12'],
    });

    expect(snapshot.initiatives).toEqual([]);
    expect(snapshot.epics).toEqual([
      expect.objectContaining({ externalId: '10012', initiativeIds: [] }),
    ]);
    expect(snapshot.droppedKeys).toEqual([]);
  });
});

describe.each(jiraLogins)(
  'JiraFollowedWorkTracker field mapping with $kind',
  ({ login }) => {
    it('reads tickets from the fields mapped for their space', async () => {
      jira = await TrackerJira.start(roadmap);
      const tracker = new JiraFollowedWorkTracker({ fetch: jira.jira.fetch() });

      const snapshot = await tracker.read({
        site: jiraTestSite,
        ...login,
        followedKeys: ['DL-12'],
        fieldMapping: {
          bySpace: { DL: { priorityFieldId: 'customfield_10' } },
        },
      });

      expect(snapshot.tickets[0]?.priorityFieldId).toBe('customfield_10');
    });
  },
);
