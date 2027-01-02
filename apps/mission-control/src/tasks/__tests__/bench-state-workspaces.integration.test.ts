import { beforeEach, describe, expect, it } from 'vitest';

import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import {
  missionFixtureIds,
  ProposedMissionFixtures,
} from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ReadyBench } from '#src/tasks/missions/__tests__/support/ready-bench.ts';
import { AgentBenchCheck } from '#src/tasks/missions/services/mission-readiness-checks/bench-check.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { OwnerTaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const neighbour = BenchFixtures.neighbourStudioMac();
const founding: ServicePrincipal = {
  ...ReadyBench.principal(),
  workspaceId: foundingWorkspaceId,
  benchId: neighbour.benchId,
};
const accounts: ServicePrincipal[] = [
  founding,
  { ...founding, id: neighbour.principalId, workspaceId: otherWorkspaceId },
];

/** The task services over two workspaces that each hold a `studio-mac`: the founding one's runs chats, agents and flight-rules, its neighbour's runs none of them. */
class TwinBenchServices {
  static async over(records: InMemoryBenchRecords) {
    await records.addReportingBench({
      principalId: founding.id,
      workspaceId: foundingWorkspaceId,
      benchId: neighbour.benchId,
      name: founding.name,
      info: {
        ...BenchFixtures.info().payload,
        tasks: { ready: true, chat: true, agents: true, personal: true },
        plugins: [{ id: 'flight-rules@flight-rules', version: '3.0.0' }],
      },
    });
    await records.addReportingBench({
      ...neighbour,
      info: {
        ...neighbour.info,
        tasks: { ready: false, reason: 'Node is missing' },
      },
    });

    const principals = {
      find: async ({ id }: { id: string }) =>
        accounts.find((account) => account.id === id) ?? null,
      listInWorkspace: async ({ workspaceId }: { workspaceId: string }) =>
        accounts.filter((account) => account.workspaceId === workspaceId),
    };
    const slots = { of: async () => ({ capacity: 4, used: 0, free: 4 }) };
    const picker = new OwnerTaskBenchPicker({
      principals,
      slots,
      states: records,
      configs: { findAll: async () => [] },
    });
    const capabilities = new ReportedBenchCapabilities({
      principals,
      states: records,
    });

    return {
      picker,
      capabilities,
      check: new AgentBenchCheck({
        benches: picker,
        principals,
        slots,
        states: records,
        settings: { get: async () => null },
      }),
    };
  }
}

let services: Awaited<ReturnType<typeof TwinBenchServices.over>>;

beforeEach(async () => {
  services = await TwinBenchServices.over(new InMemoryBenchRecords());
});

describe('task services with one bench id in two workspaces', () => {
  it('lists each workspace’s bench as its own daemon reported it', async () => {
    const listed = await Promise.all(
      [foundingWorkspaceId, otherWorkspaceId].map((workspaceId) =>
        services.picker.list({
          userId: missionFixtureIds.ada,
          workspaceId,
        }),
      ),
    );

    expect(listed).toMatchObject([
      [{ benchId: founding.id, ready: true, chat: true, reason: null }],
      [
        {
          benchId: neighbour.principalId,
          ready: false,
          chat: false,
          reason: 'Node is missing',
        },
      ],
    ]);
  });

  it('offers each bench only what its own daemon said it can run', async () => {
    await expect(
      services.capabilities.of({ benchId: founding.id }),
    ).resolves.toEqual({
      chat: true,
      agents: true,
      personal: true,
      chatSettings: false,
      os: 'darwin',
    });
    await expect(
      services.capabilities.of({ benchId: neighbour.principalId }),
    ).resolves.toEqual({
      chat: false,
      agents: false,
      personal: false,
      chatSettings: false,
      os: 'darwin',
    });
  });

  it('finds flight-rules on the bench of the mission’s workspace', async () => {
    const { mission } = ProposedMissionFixtures;
    const proposed = mission({
      benchId: founding.id,
      agent: { ...mission().agent, benches: [] },
    });

    await expect(services.check.run(proposed)).resolves.toEqual({
      status: 'pass',
      detail: null,
      chatBlocker: undefined,
    });
  });
});
