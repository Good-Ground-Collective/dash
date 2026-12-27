import { describe, expect, it } from 'vitest';

import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import {
  missionFixtureIds,
  ProposedMissionFixtures,
} from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ReadyBench } from '#src/tasks/missions/__tests__/support/ready-bench.ts';
import { MacHostCheck } from '#src/tasks/missions/services/mission-readiness-checks/host-check.ts';

const { mission, objective, ticket } = ProposedMissionFixtures;
const marked = objective({
  sandbox: 'host',
  title: 'Launch',
  url: 'https://github.com/orgs/acme/projects/2',
  tickets: [ticket({ sandbox: 'host' })],
});
const named = 'Marked for a Mac host: Launch, acme/app#1.';

/** Runs the check over the desk bench, reporting `os` when given. */
class HostRun {
  static of(os: string | null, proposed = mission({ objective: marked })) {
    const capabilities = new CapableBenches();
    if (os !== null) {
      capabilities.reportOs(missionFixtureIds.desk, os);
    }
    return new MacHostCheck({ ...ReadyBench.ports(), capabilities }).run(
      proposed,
    );
  }
}

describe('MacHostCheck', () => {
  it.each(['linux', null])(
    'passes work for a container on a bench reporting %s',
    async (os) => {
      await expect(HostRun.of(os, mission())).resolves.toEqual({
        status: 'pass',
        detail: null,
      });
    },
  );

  it('passes work for a container with no bench at all', async () => {
    const proposed = mission({ agent: { ...mission().agent, benches: [] } });

    await expect(HostRun.of(null, proposed)).resolves.toMatchObject({
      status: 'pass',
    });
  });

  it('warns on a Mac, naming every marked node', async () => {
    await expect(HostRun.of('darwin')).resolves.toEqual({
      status: 'warn',
      detail: named,
    });
  });

  it.each(['linux', null])('fails a bench reporting %s', async (os) => {
    await expect(HostRun.of(os)).resolves.toEqual({
      status: 'fail',
      detail: `${named} “Desk” is not a Mac.`,
    });
  });

  it('fails when no bench is routed', async () => {
    const proposed = mission({
      objective: marked,
      agent: { ...mission().agent, benches: [] },
    });

    await expect(HostRun.of('darwin', proposed)).resolves.toEqual({
      status: 'fail',
      detail: `${named} No bench is chosen.`,
    });
  });

  it('fails a bench that is not in the workspace', async () => {
    const proposed = mission({
      objective: marked,
      benchId: missionFixtureIds.laptop,
    });

    await expect(HostRun.of('darwin', proposed)).resolves.toEqual({
      status: 'fail',
      detail: `${named} That bench is not in this workspace.`,
    });
  });
});
