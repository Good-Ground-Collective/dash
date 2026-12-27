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

describe('JiraTrackerRecords mapping scope', () => {
  it('scopes each record to its own space, two spaces on one site staying apart', async () => {
    jira = await TrackerJira.start([
      ...roadmap,
      {
        key: 'NBND-3',
        summary: 'Invoice page',
        issueType: 'Task',
        parent: 'DL-10',
      },
      {
        key: 'FRT-4',
        summary: 'Freight page',
        issueType: 'Task',
        parent: 'DL-10',
      },
    ]);

    const snapshot = await jira.tracker(['IDEA-1']).read();
    const scopes = new Map(
      [...snapshot.initiatives, ...snapshot.epics, ...snapshot.tickets].map(
        ({ url, scopeKey }) => [url.split('/').at(-1), scopeKey],
      ),
    );

    expect(scopes.get('IDEA-1')).toBe('jira:example.atlassian.net/IDEA');
    expect(scopes.get('DL-10')).toBe('jira:example.atlassian.net/DL');
    expect(scopes.get('NBND-3')).toBe('jira:example.atlassian.net/NBND');
    expect(scopes.get('FRT-4')).toBe('jira:example.atlassian.net/FRT');
  });
});

describe('JiraTrackerRecords stages', () => {
  it('keeps each ticket’s own status name and maps it into a Dash stage', async () => {
    jira = await TrackerJira.start([
      ...roadmap,
      {
        key: 'DL-30',
        summary: 'Verify the wizard',
        issueType: 'Task',
        parent: 'DL-10',
        statusCategory: 'indeterminate',
        statusName: 'Verification',
      },
      {
        key: 'DL-31',
        summary: 'Old wizard',
        issueType: 'Task',
        parent: 'DL-10',
        statusCategory: 'done',
        statusName: 'Won’t Do',
      },
    ]);

    const snapshot = await jira.tracker(['IDEA-1']).read();

    expect(
      snapshot.tickets.map(({ statusName, stage, statusCategory }) => [
        statusName,
        stage,
        statusCategory,
      ]),
    ).toEqual([
      ['Done', 'done', 'done'],
      ['To Do', 'todo', 'new'],
      ['Verification', 'verification', 'indeterminate'],
      ['Won’t Do', 'wont_do', 'done'],
      ['To Do', 'todo', 'new'],
    ]);
  });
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
