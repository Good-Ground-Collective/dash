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

  it.each([
    ['a newer placement item', [[1, newer]], newer],
    ['an older placement item', [[1, older]], issue],
    [
      'the placement item over another',
      [
        [2, newest],
        [1, newer],
      ],
      newer,
    ],
    [
      'the first item outside the placement',
      [
        [2, newer],
        [3, newest],
      ],
      newer,
    ],
    ['no item', [], issue],
  ] as const)('reads %s', async (_case, items, expected) => {
    const ticket = {
      ...TrackerNodes.ticket({ number: 11, updatedAt: issue }),
      projectItems: {
        nodes: items.map(([project, updatedAt]) => ({
          project: { id: `PVT_${String(project)}` },
          updatedAt,
          status: { name: 'In progress' },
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
