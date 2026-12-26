import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1'],
};

describe('GithubBoardItem ticket last activity', () => {
  const issue = '2026-11-20T09:00:00Z';
  const older = '2026-11-18T09:00:00Z';
  const newer = '2026-11-24T09:00:00Z';
  const newest = '2026-11-26T09:00:00Z';

  const inProgress = { name: 'In progress' };

  it.each([
    ['a newer placement item', [[1, newer, inProgress]], newer],
    ['an older placement item', [[1, older, inProgress]], issue],
    [
      'the placement item over another',
      [
        [2, newest, inProgress],
        [1, newer, inProgress],
      ],
      newer,
    ],
    [
      'the first item outside the placement',
      [
        [2, newer, inProgress],
        [3, newest, inProgress],
      ],
      newer,
    ],
    [
      'another item when the placement item has no Status',
      [
        [1, newest, null],
        [2, newer, inProgress],
      ],
      newer,
    ],
    ['no item', [], issue],
  ] as const)('reads %s', async (_case, items, expected) => {
    const ticket = {
      ...TrackerNodes.ticket({ number: 11, updatedAt: issue }),
      projectItems: {
        nodes: items.map(([project, updatedAt, status]) => ({
          project: { id: `PVT_${String(project)}` },
          updatedAt,
          status,
        })),
      },
    };

    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 10, tickets: [ticket] }),
    ])
      .tracker()
      .read(query);

    expect(snapshot.tickets[0]?.lastActivityAt).toBe(expected);
  });
});
