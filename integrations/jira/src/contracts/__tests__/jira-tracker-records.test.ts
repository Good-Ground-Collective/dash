import { afterEach, describe, expect, it } from 'vitest';

import { roadmap, TrackerJira } from '#src/__tests__/support/tracker-jira.ts';

const blocks = {
  type: 'Blocks',
  inward: 'is blocked by',
  outward: 'blocks',
};

let jira: TrackerJira;

afterEach(async () => {
  await jira.stop();
});

describe('JiraTrackerRecords blocked tickets', () => {
  it('names each ticket’s blockers by issue id, from the blocked end of the link', async () => {
    jira = await TrackerJira.start(
      roadmap.map((issue) => {
        if (issue.key === 'DL-20') {
          return {
            ...issue,
            links: [{ ...blocks, key: 'DL-21', direction: 'outward' as const }],
          };
        }
        if (issue.key === 'DL-21') {
          return {
            ...issue,
            links: [
              { ...blocks, key: 'DL-20' },
              { ...blocks, key: 'DL-23' },
            ],
          };
        }
        return issue;
      }),
    );

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(
      snapshot.tickets.map(({ externalId, blockedByIds }) => [
        externalId,
        blockedByIds,
      ]),
    ).toEqual([
      ['10020', []],
      ['10021', ['10020', '10023']],
      ['10022', []],
    ]);
  });
});
