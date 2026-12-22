import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1', 'PVT_2'],
};

const todo = { projectNumber: 1, name: 'Todo' };

class TicketStages {
  static async read(
    tickets: ReturnType<typeof TrackerNodes.ticket>[],
  ): Promise<string[][]> {
    const snapshot = await TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 10, tickets }),
    ])
      .tracker()
      .read(query);
    return snapshot.tickets.map(({ statusName, stage }) => [statusName, stage]);
  }
}

describe('GithubLifecycleStatus labels', () => {
  it('shows a status label that is further along than the project Status', async () => {
    expect(
      await TicketStages.read([
        TrackerNodes.ticket({
          number: 11,
          labels: ['status:in-progress'],
          projectStatus: todo,
        }),
        TrackerNodes.ticket({ number: 12, labels: ['status:in-review'] }),
        TrackerNodes.ticket({
          number: 13,
          labels: ['status:in-progress', 'status:in-review'],
          projectStatus: todo,
        }),
      ]),
    ).toEqual([
      ['In progress', 'doing'],
      ['In review', 'review'],
      ['In review', 'review'],
    ]);
  });
});

describe('GithubLifecycleStatus label spelling', () => {
  it('reads renamed, recased or oddly spaced status labels', async () => {
    expect(
      await TicketStages.read([
        TrackerNodes.ticket({
          number: 11,
          labels: ['Status: In Progress'],
          projectStatus: todo,
        }),
        TrackerNodes.ticket({
          number: 12,
          labels: ['STATUS:IN_REVIEW'],
          projectStatus: todo,
        }),
        TrackerNodes.ticket({
          number: 13,
          labels: [' status : in  review '],
          projectStatus: todo,
        }),
      ]),
    ).toEqual([
      ['In progress', 'doing'],
      ['In review', 'review'],
      ['In review', 'review'],
    ]);
  });

  it('keeps the project Status, or Open, when there is no status label', async () => {
    expect(
      await TicketStages.read([
        TrackerNodes.ticket({
          number: 11,
          labels: ['bug', 'P1'],
          projectStatus: todo,
        }),
        TrackerNodes.ticket({ number: 12, labels: ['bug'] }),
      ]),
    ).toEqual([
      ['Todo', 'todo'],
      ['Open', 'todo'],
    ]);
  });
});

describe('GithubLifecycleStatus precedence', () => {
  it('lets the one further along win, so a stale label never undoes a board move', async () => {
    expect(
      await TicketStages.read([
        TrackerNodes.ticket({
          number: 11,
          labels: ['status:in-progress'],
          projectStatus: { projectNumber: 1, name: 'Done' },
        }),
        TrackerNodes.ticket({
          number: 12,
          labels: ['status:todo'],
          projectStatus: { projectNumber: 1, name: 'In review' },
        }),
        TrackerNodes.ticket({
          number: 13,
          labels: ['status:in-review'],
          projectStatus: { projectNumber: 1, name: 'Ready for QA' },
        }),
      ]),
    ).toEqual([
      ['Done', 'done'],
      ['In review', 'review'],
      ['Ready for QA', 'review'],
    ]);
  });

  it('still shows a closed ticket as done whatever its label says', async () => {
    expect(
      await TicketStages.read([
        TrackerNodes.ticket({
          number: 11,
          state: 'CLOSED',
          labels: ['status:in-progress'],
        }),
      ]),
    ).toEqual([['Done', 'done']]);
  });
});
