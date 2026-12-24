import { describe, expect, it } from 'vitest';

import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import {
  missionFixtureIds,
  ProposedMissionFixtures,
} from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ReadyBench } from '#src/tasks/missions/__tests__/support/ready-bench.ts';
import { AgentBenchCheck } from '#src/tasks/missions/services/mission-readiness-checks/bench-check.ts';

const { mission } = ProposedMissionFixtures;

/** Runs the check over a ready desk bench, changed as a test says. */
class BenchRun {
  static of(
    props: {
      bench?: Partial<TaskBenchView>;
      free?: number;
      state?: BenchState;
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
    [{ free: 1 }, '“Desk” has 1 free slots and the mission needs 2.'],
  ])('fails %o with its own detail', async (change, detail) => {
    await expect(BenchRun.of(change)).resolves.toEqual({
      status: 'fail',
      detail,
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

  it('fails a bench that is not the person’s', async () => {
    const proposed = mission({ benchId: missionFixtureIds.laptop });

    await expect(BenchRun.of({ proposed })).resolves.toEqual({
      status: 'fail',
      detail: 'That bench is not one of yours.',
    });
  });

  it('fails when none is chosen and the agent has no default', async () => {
    const proposed = mission({ agent: { ...mission().agent, benches: [] } });

    await expect(BenchRun.of({ proposed })).resolves.toEqual({
      status: 'fail',
      detail: 'No bench is chosen and the agent has no default bench.',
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
