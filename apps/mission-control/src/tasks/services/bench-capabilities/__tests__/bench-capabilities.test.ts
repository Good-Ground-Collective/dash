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
    chatSettings?: boolean | undefined;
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
      chatSettings: false,
      os: 'darwin',
    });
    await expect(
      ReportingBench.saying({ ready: true }).of({ benchId }),
    ).resolves.toEqual({
      chat: false,
      agents: false,
      personal: false,
      chatSettings: false,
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
      chatSettings: false,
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
      chatSettings: false,
      os: null,
    });
  });
});

describe('ReportedBenchCapabilities and chat settings', () => {
  it.each([
    { said: 'says it takes them', chatSettings: true, takes: true },
    { said: 'says it does not take them', chatSettings: false, takes: false },
    { said: 'says nothing of them', chatSettings: undefined, takes: false },
  ])(
    'reads chat settings as $takes from a daemon that $said',
    async ({ chatSettings, takes }) => {
      const reporting = ReportingBench.saying({ ready: true, chatSettings });

      const reported = await reporting.of({ benchId: taskIds.deskBench });

      expect(reported.chatSettings).toBe(takes);
    },
  );
});
