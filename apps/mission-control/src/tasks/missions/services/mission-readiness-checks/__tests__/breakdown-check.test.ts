import { describe, expect, it } from 'vitest';

import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { TicketBreakdownCheck } from '#src/tasks/missions/services/mission-readiness-checks/breakdown-check.ts';

const { mission, objective, ticket } = ProposedMissionFixtures;

describe('TicketBreakdownCheck', () => {
  const check = (cycles: string[][] = []) =>
    new TicketBreakdownCheck({ cycles: { findIn: async () => cycles } });

  it('passes tickets that block each other in no cycle', async () => {
    await expect(check().run(mission())).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('fails an objective with no tickets', async () => {
    await expect(
      check().run(mission({ objective: objective({ tickets: [] }) })),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'There are no tickets to work.',
    });
  });

  it('fails a cycle and names its tickets, those outside the objective too', async () => {
    const elsewhere = ticket({
      nodeId: 'T9',
      url: 'https://github.com/acme/api/issues/9',
      epicNodeId: 'E2',
    });
    const proposed = objective({
      connectionTickets: [ticket(), elsewhere],
    });

    await expect(
      check([['T1', 'T9']]).run(mission({ objective: proposed })),
    ).resolves.toEqual({
      status: 'fail',
      detail: 'Tickets block each other in a cycle: acme/app#1, acme/api#9.',
    });
  });

  it('names the tickets of every cycle when there are several', async () => {
    const tickets = ['1', '2', '3'].map((number) =>
      ticket({
        nodeId: `T${number}`,
        url: `https://github.com/acme/app/issues/${number}`,
      }),
    );

    await expect(
      check([['T1', 'T2'], ['T3']]).run(
        mission({ objective: objective({ tickets }) }),
      ),
    ).resolves.toEqual({
      status: 'fail',
      detail:
        'Tickets block each other in cycles: acme/app#1, acme/app#2; acme/app#3.',
    });
  });

  it('warns for a Jira objective, whose dependencies aren’t synced', async () => {
    const jira = objective({ provider: 'jira' });

    await expect(
      check().run(mission({ objective: jira })),
    ).resolves.toMatchObject({ status: 'warn' });
  });
});
