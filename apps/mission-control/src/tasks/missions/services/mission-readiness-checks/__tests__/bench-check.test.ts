import { describe, expect, it, vi } from 'vitest';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import {
  missionFixtureIds,
  ProposedMissionFixtures,
} from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ReadyBench } from '#src/tasks/missions/__tests__/support/ready-bench.ts';
import { AgentBenchCheck } from '#src/tasks/missions/services/mission-readiness-checks/bench-check.ts';

const { mission } = ProposedMissionFixtures;
const colleague = '00000000-0000-4000-8000-00000000000c';
const colleaguesPersonal = { personal: true, ownerUserId: colleague };

/** Runs the check over a ready desk bench, changed as a test says. */
class BenchRun {
  /** The mission's row alone. */
  static async of(props: Parameters<typeof BenchRun.finding>[0] = {}) {
    const { chatBlocker: _chat, ...row } = await BenchRun.finding(props);
    return row;
  }

  static finding(
    props: {
      bench?: Partial<TaskBenchView>;
      free?: number;
      state?: BenchState;
      defaultBenchId?: string;
      account?: Partial<ServicePrincipal>;
      proposed?: ReturnType<typeof mission>;
    } = {},
  ) {
    return new AgentBenchCheck(ReadyBench.ports(props)).run(
      props.proposed ?? mission(),
    );
  }
}

describe('AgentBenchCheck', () => {
  it('passes the agent’s default bench with just enough room', async () => {
    await expect(BenchRun.of({ free: 2 })).resolves.toEqual({
      status: 'pass',
      detail: null,
    });
  });

  it.each([
    [{ bench: { online: false } }, '“Desk” is offline.'],
    [{ bench: { allowed: false } }, '“Desk” is not paired to run tasks.'],
    [
      { bench: { ready: false, reason: 'Node is missing' } },
      '“Desk” is not ready to run tasks. Node is missing',
    ],
    [{ bench: { chat: false } }, '“Desk” can’t run chats.'],
    [{ free: 1 }, '“Desk” has 1 free slot and the mission needs 2.'],
  ])('fails %o with its own detail', async (change, detail) => {
    await expect(BenchRun.of(change)).resolves.toEqual({
      status: 'fail',
      detail,
    });
  });
});

describe('AgentBenchCheck and the workspace', () => {
  it('takes no default bench from another workspace', async () => {
    const proposed = mission({ agent: { ...mission().agent, benches: [] } });

    await expect(
      BenchRun.of({ proposed, defaultBenchId: missionFixtureIds.laptop }),
    ).resolves.toEqual({
      status: 'fail',
      detail:
        'No bench is chosen and neither the agent nor you have a default bench.',
    });
  });
});

describe('AgentBenchCheck choosing the bench', () => {
  it('fails a chosen bench the agent is not assigned to', async () => {
    const proposed = mission({
      benchId: missionFixtureIds.desk,
      agent: {
        ...mission().agent,
        benches: [{ benchId: missionFixtureIds.laptop, isDefault: true }],
      },
    });

    await expect(BenchRun.of({ proposed })).resolves.toEqual({
      status: 'fail',
      detail: '“Desk” is not assigned to this agent.',
    });
  });

  it('fails a bench that is not in the workspace', async () => {
    const proposed = mission({ benchId: missionFixtureIds.laptop });

    await expect(BenchRun.of({ proposed })).resolves.toEqual({
      status: 'fail',
      detail: 'That bench is not in this workspace.',
    });
  });

  const unassigned = () =>
    mission({ agent: { ...mission().agent, benches: [] } });

  it('falls back to the person’s default bench, as task routing does', async () => {
    await expect(
      BenchRun.of({
        proposed: unassigned(),
        defaultBenchId: missionFixtureIds.desk,
      }),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });

  it('fails when neither the agent nor the person has a default bench', async () => {
    await expect(BenchRun.of({ proposed: unassigned() })).resolves.toEqual({
      status: 'fail',
      detail:
        'No bench is chosen and neither the agent nor you have a default bench.',
    });
  });

  it('fails the person’s default when the agent is assigned other benches', async () => {
    const proposed = mission({
      agent: {
        ...mission().agent,
        benches: [{ benchId: missionFixtureIds.laptop, isDefault: false }],
      },
    });

    await expect(
      BenchRun.of({ proposed, defaultBenchId: missionFixtureIds.desk }),
    ).resolves.toEqual({
      status: 'fail',
      detail: '“Desk” is not assigned to this agent.',
    });
  });

  it('warns when the bench does not list the flight-rules plugin', async () => {
    await expect(
      BenchRun.of({ state: ReadyBench.state([]) }),
    ).resolves.toMatchObject({
      status: 'warn',
    });
  });
});

describe('AgentBenchCheck and a Personal bench', () => {
  const unassigned = () =>
    mission({ agent: { ...mission().agent, benches: [] } });
  const turnedAway = {
    status: 'fail',
    detail: '“Desk” is Personal to the person who paired it.',
  };

  it.each([
    ['chosen', mission({ benchId: missionFixtureIds.desk })],
    ['agent’s default', mission()],
  ])('fails a colleague’s Personal %s bench', async (_, proposed) => {
    await expect(
      BenchRun.of({
        proposed,
        bench: { allowed: false },
        account: colleaguesPersonal,
      }),
    ).resolves.toEqual(turnedAway);
  });

  it('says a colleague’s Personal bench is offline before anything else', async () => {
    await expect(
      BenchRun.of({
        bench: { online: false, allowed: false },
        account: colleaguesPersonal,
      }),
    ).resolves.toEqual({ status: 'fail', detail: '“Desk” is offline.' });
  });

  it('reads a colleague’s Personal default of the person as none', async () => {
    await expect(
      BenchRun.of({
        proposed: unassigned(),
        defaultBenchId: missionFixtureIds.desk,
        bench: { allowed: false },
        account: colleaguesPersonal,
      }),
    ).resolves.toEqual({
      status: 'fail',
      detail:
        'No bench is chosen and neither the agent nor you have a default bench.',
    });
  });

  it.each([
    ['agent’s default', mission()],
    ['person’s default', unassigned()],
  ])('passes the pairer’s own Personal %s bench', async (_, proposed) => {
    await expect(
      BenchRun.of({
        proposed,
        defaultBenchId: missionFixtureIds.desk,
        account: { personal: true },
      }),
    ).resolves.toEqual({ status: 'pass', detail: null });
  });
});

describe('AgentBenchCheck and a preparation chat', () => {
  const noAgents: BenchState = {
    ...ReadyBench.state(),
    info: {
      ...ReadyBench.state().info!,
      tasks: { ready: true, chat: true, agents: false },
    },
  };

  it('lets a chat run on a bench too crowded for the mission', async () => {
    await expect(BenchRun.finding({ free: 1 })).resolves.toEqual({
      status: 'fail',
      detail: '“Desk” has 1 free slot and the mission needs 2.',
      chatBlocker: undefined,
    });
  });

  it('stops a chat on a bench with no free slot', async () => {
    await expect(BenchRun.finding({ free: 0 })).resolves.toMatchObject({
      chatBlocker: '“Desk” has no free slot for a chat.',
    });
  });

  it('ignores the mission’s slot count', async () => {
    const proposed = mission({ ticketsInFlight: 9 });

    await expect(
      BenchRun.finding({ proposed, free: 1 }),
    ).resolves.toMatchObject({ chatBlocker: undefined });
  });

  it('stops a chat on a bench that can’t run agents and leaves the row', async () => {
    await expect(BenchRun.finding({ state: noAgents })).resolves.toEqual({
      status: 'pass',
      detail: null,
      chatBlocker: '“Desk” can’t run agents.',
    });
  });

  it('reads the bench state once for the chat and the plugin', async () => {
    const ports = ReadyBench.ports();
    const find = vi.spyOn(ports.states, 'find');

    await new AgentBenchCheck(ports).run(mission());

    expect(find).toHaveBeenCalledTimes(1);
  });

  it('does not require the flight-rules plugin for a chat', async () => {
    await expect(
      BenchRun.finding({ state: ReadyBench.state([]) }),
    ).resolves.toMatchObject({ status: 'warn', chatBlocker: undefined });
  });
});

describe('AgentBenchCheck stopping a preparation chat with the mission', () => {
  it.each([
    ['an offline bench', { bench: { online: false } }, '“Desk” is offline.'],
    [
      'a bench that can’t run chats',
      { bench: { chat: false } },
      '“Desk” can’t run chats.',
    ],
    [
      'no bench at all',
      { proposed: mission({ agent: { ...mission().agent, benches: [] } }) },
      'No bench is chosen and neither the agent nor you have a default bench.',
    ],
    [
      'a bench outside the workspace',
      { proposed: mission({ benchId: missionFixtureIds.laptop }) },
      'That bench is not in this workspace.',
    ],
  ])('stops a chat on %s', async (_name, change, blocker) => {
    await expect(BenchRun.finding(change)).resolves.toMatchObject({
      chatBlocker: blocker,
    });
  });
});
