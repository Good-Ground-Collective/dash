import { describe, expect, it } from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { TaskBenchPrincipals } from '#src/tasks/__tests__/support/services/task-bench-principals.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A desk bench whose daemon last reported `tasks`. */
class ReportingBench {
  static saying(tasks: {
    ready: boolean;
    agents?: boolean;
    personal?: boolean;
  }): ReportedBenchCapabilities {
    return new ReportedBenchCapabilities({
      principals: new TaskBenchPrincipals(),
      states: {
        find: async ({ workspaceId, benchId }) =>
          workspaceId === foundingWorkspaceId && benchId === 'bench-f1'
            ? {
                benchId,
                name: 'desk-bench',
                hue: 'neutral',
                info: { ...BenchFixtures.info().payload, tasks },
                processes: null,
                harnesses: null,
                lastReportedAt: null,
              }
            : null,
      },
    });
  }
}

describe('ReportedBenchCapabilities', () => {
  it('runs agents only when the daemon said it does', async () => {
    const benchId = taskIds.deskBench;

    await expect(
      ReportingBench.saying({ ready: true, agents: true }).of({ benchId }),
    ).resolves.toEqual({
      chat: false,
      agents: true,
      personal: false,
      os: 'darwin',
    });
    await expect(
      ReportingBench.saying({ ready: true }).of({ benchId }),
    ).resolves.toEqual({
      chat: false,
      agents: false,
      personal: false,
      os: 'darwin',
    });
  });

  it('runs personal work only when the daemon said it does', async () => {
    await expect(
      ReportingBench.saying({ ready: true, personal: true }).of({
        benchId: taskIds.deskBench,
      }),
    ).resolves.toEqual({
      chat: false,
      agents: false,
      personal: true,
      os: 'darwin',
    });
  });

  it('can do neither for an unknown bench', async () => {
    await expect(
      ReportingBench.saying({ ready: true, agents: true }).of({
        benchId: '00000000-0000-4000-8000-0000000000a9',
      }),
    ).resolves.toEqual({
      chat: false,
      agents: false,
      personal: false,
      os: null,
    });
  });
});
