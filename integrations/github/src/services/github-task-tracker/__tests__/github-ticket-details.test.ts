import type { TrackerQuery } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { TrackerGithub } from '#src/__tests__/support/tracker-github.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const query: TrackerQuery = {
  installationId: '42',
  account: { login: 'acme', kind: 'organization' },
  projectIds: ['PVT_1', 'PVT_2'],
};

describe('GithubTaskTracker ticket details', () => {
  it('asks for the details of the tickets found, a hundred ids at a time', async () => {
    const tickets = (first: number) =>
      Array.from({ length: 50 }, (_, index) =>
        TrackerNodes.ticket({ number: first + index }),
      );
    const github = TrackerGithub.withEpics([
      TrackerNodes.epicItem({ number: 1, tickets: tickets(1000) }),
      TrackerNodes.epicItem({ number: 2, tickets: tickets(2000) }),
      TrackerNodes.epicItem({
        number: 3,
        tickets: [TrackerNodes.ticket({ number: 3000 })],
      }),
    ]);

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toHaveLength(101);
    expect(
      github
        .callsTo('DashTicketDetails')
        .map(
          ({ variables }) => z.array(z.string()).parse(variables['ids']).length,
        ),
    ).toEqual([100, 1]);
  });

  it('asks GitHub for enough assignees that a ticket with seven keeps all seven', async () => {
    const assignees = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const github = TrackerGithub.withTicketAssignees(assignees);

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets[0]?.assignees).toEqual(assignees);
  });

  it('keeps a ticket whose details GitHub answers with null because it vanished since the epics were read', async () => {
    const github = TrackerGithub.withEpics([
      TrackerNodes.epicItem({
        number: 1,
        tickets: [
          TrackerNodes.ticket({
            number: 11,
            assignees: ['ada'],
            comment: '2026-11-22T10:00:00Z',
          }),
        ],
      }),
    ]).on({
      operation: 'DashTicketDetails',
      reply: () => ({
        data: { rateLimit: TrackerNodes.rateLimit(), nodes: [null] },
        errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }],
      }),
    });

    const snapshot = await github.tracker().read(query);

    expect(snapshot.tickets).toHaveLength(1);
    expect(snapshot.tickets[0]?.assignees).toEqual([]);
    expect(snapshot.tickets[0]?.priority).toBeNull();
    expect(snapshot.activity).toEqual([]);
  });
});
