import { describe, expect, it } from 'vitest';

import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { TicketBreakdownCheck } from '#src/tasks/missions/services/mission-readiness-checks/breakdown-check.ts';

const { epic, mission, objective, ticket } = ProposedMissionFixtures;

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
      preparationHelps: true,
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
      preparationHelps: true,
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
      preparationHelps: true,
    });
  });

  it('warns for a Jira objective, whose dependencies aren’t synced', async () => {
    const jira = objective({ provider: 'jira' });

    await expect(
      check().run(mission({ objective: jira })),
    ).resolves.toMatchObject({ status: 'warn' });
  });
});

const jiraSentence =
  'Jira dependencies aren’t synced, so cycles can’t be ruled out.';

/** Epics with no ticket, and an initiative of one with a ticket, one open and empty and one closed. */
class Outlined {
  static epic(number: number, state: 'open' | 'closed' = 'open') {
    return epic({
      nodeId: `E${number}`,
      title: `Epic ${number}`,
      url: `https://github.com/acme/app/issues/${number}`,
      state,
    });
  }

  static initiative(changes: Parameters<typeof objective>[0] = {}) {
    return mission({
      objective: objective({
        level: 'initiative',
        epics: [epic(), Outlined.epic(101), Outlined.epic(102, 'closed')],
        ...changes,
      }),
    });
  }
}

describe('TicketBreakdownCheck and preparation', () => {
  const check = (cycles: string[][] = []) =>
    new TicketBreakdownCheck({ cycles: { findIn: async () => cycles } });

  it('warns, naming the open epic that has no tickets', async () => {
    await expect(check().run(Outlined.initiative())).resolves.toEqual({
      status: 'warn',
      detail: 'No tickets yet in: acme/app#101.',
      preparationHelps: true,
    });
  });

  it('does not count an epic whose tickets are all closed as empty', async () => {
    const proposed = Outlined.initiative({
      tickets: [ticket(), ticket({ epicNodeId: 'E101', state: 'closed' })],
    });

    await expect(check().run(proposed)).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it('names a Jira initiative’s empty epics with the dependency sentence', async () => {
    const proposed = Outlined.initiative({
      provider: 'jira',
      epics: [
        epic({
          nodeId: 'E2',
          title: 'Billing',
          url: 'https://acme.atlassian.net/browse/APP-2',
        }),
      ],
    });

    await expect(check().run(proposed)).resolves.toEqual({
      status: 'warn',
      detail: `No tickets yet in: Billing. ${jiraSentence}`,
      preparationHelps: false,
    });
  });

  it.each([
    ['no tickets', { tickets: [] }, []],
    ['a dependency loop', {}, [['T1']]],
    ['only the unsynced dependencies', { epics: [] }, []],
  ])(
    'never says preparing helps Jira with %s',
    async (_name, changes, cycles) => {
      const proposed = Outlined.initiative({ provider: 'jira', ...changes });

      const finding = await check(cycles).run(proposed);

      expect(finding.preparationHelps).toBe(false);
    },
  );
});
