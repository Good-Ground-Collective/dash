import { describe, expect, it } from 'vitest';

import type { HeldEpic } from '#src/objectives/contracts/held-objective.ts';
import { ProposedMissionFixtures } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { MissionSandbox } from '#src/tasks/missions/definitions/mission-sandbox/mission-sandbox.ts';

const { ticket, objective } = ProposedMissionFixtures;

class MarkedEpic {
  static of(changes: Partial<HeldEpic> = {}): HeldEpic {
    return {
      nodeId: 'E1',
      title: 'Epic 1',
      url: 'https://github.com/acme/app/issues/10',
      state: 'open',
      sandbox: 'host',
      ...changes,
    };
  }

  /** An initiative holding the marked epic, changed as `epic` says, with `tickets` under it. */
  static inInitiative(
    epic: Partial<HeldEpic>,
    tickets = [ticket({ state: 'closed' })],
  ) {
    return MissionSandbox.resolve(
      objective({
        level: 'initiative',
        epics: [MarkedEpic.of(epic)],
        tickets,
      }),
    ).sandbox;
  }
}

describe('MissionSandbox', () => {
  it('runs unmarked work, and work marked container, in a container', () => {
    const resolved = MissionSandbox.resolve(
      objective({
        sandbox: 'container',
        tickets: [ticket(), ticket({ sandbox: 'container' })],
      }),
    );

    expect(resolved).toEqual({ sandbox: 'container', markedNodes: [] });
  });

  it('names the objective, its epics and its tickets that are marked', () => {
    const resolved = MissionSandbox.resolve(
      objective({
        level: 'initiative',
        sandbox: 'host',
        title: 'Launch',
        url: 'https://github.com/orgs/acme/projects/2',
        epics: [MarkedEpic.of()],
        tickets: [ticket({ sandbox: 'host' }), ticket({ nodeId: 'T2' })],
      }),
    );

    expect(resolved.sandbox).toBe('host');
    expect(resolved.markedNodes.map(({ title }) => title)).toEqual([
      'Launch',
      'Epic 1',
      'Ticket 1',
    ]);
  });

  it('counts the objective’s own mark with no open ticket under it', () => {
    const resolved = MissionSandbox.resolve(
      objective({ sandbox: 'host', tickets: [ticket({ state: 'closed' })] }),
    );

    expect(resolved.sandbox).toBe('host');
  });

  it('does not count the mark of a closed ticket', () => {
    const resolved = MissionSandbox.resolve(
      objective({ tickets: [ticket({ state: 'closed', sandbox: 'host' })] }),
    );

    expect(resolved.sandbox).toBe('container');
  });
});

describe('MissionSandbox and an initiative’s epics', () => {
  it('counts an open marked epic with no open ticket', () => {
    expect(MarkedEpic.inInitiative({})).toBe('host');
  });

  it('counts a closed marked epic with an open ticket under it', () => {
    expect(MarkedEpic.inInitiative({ state: 'closed' }, [ticket()])).toBe(
      'host',
    );
  });

  it('does not count a closed marked epic with no open ticket under it', () => {
    const tickets = [
      ticket({ state: 'closed' }),
      ticket({ nodeId: 'T2', epicNodeId: 'E2' }),
    ];

    expect(MarkedEpic.inInitiative({ state: 'closed' }, tickets)).toBe(
      'container',
    );
  });
});

describe('MissionSandbox and the connection', () => {
  it('never counts the connection’s other tickets', () => {
    const resolved = MissionSandbox.resolve(
      objective({ connectionTickets: [ticket({ sandbox: 'host' })] }),
    );

    expect(resolved.sandbox).toBe('container');
  });
});
