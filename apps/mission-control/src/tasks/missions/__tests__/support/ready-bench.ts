import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import type { TaskBenchView } from '#src/tasks/contracts/task-routes.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { missionFixtureIds } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';

/**
 * Ada's desk bench, online, ready and running the flight-rules plugin, as the bench check's ports
 * tell it.
 */
export class ReadyBench {
  static state(
    plugins = [{ id: 'flight-rules@flight-rules', version: '3.0.0' }],
  ): BenchState {
    return {
      benchId: 'desk',
      name: 'Desk',
      hue: 'blue',
      info: {
        hostname: 'desk',
        os: { name: 'darwin', version: '25.0.0' },
        architecture: 'arm64',
        cpu: { model: 'M4', cores: 10 },
        memoryTotalBytes: 1,
        daemonVersion: '1.0.0',
        plugins,
        tasks: { ready: true, chat: true, agents: true },
      },
      processes: null,
      harnesses: null,
      lastReportedAt: '2026-12-01T00:00:00Z',
    };
  }

  static view(changes: Partial<TaskBenchView> = {}): TaskBenchView {
    return {
      benchId: missionFixtureIds.desk,
      name: 'Desk',
      online: true,
      allowed: true,
      refusalCode: null,
      ready: true,
      reason: null,
      chat: true,
      slots: { capacity: 4, used: 0 },
      ...changes,
    };
  }

  static principal(): ServicePrincipal {
    return {
      id: missionFixtureIds.desk,
      email: `svc-${missionFixtureIds.desk}@service.invalid`,
      name: 'Desk',
      ownerUserId: missionFixtureIds.ada,
      workspaceId: foundingWorkspaceId,
      benchId: 'desk',
      agentName: null,
      description: 'Desk bench',
      hue: 'blue',
      scopes: ['bench:tasks'],
      createdAt: '2026-12-01T00:00:00Z',
      personal: false,
    };
  }

  static ports(
    changes: {
      bench?: Partial<TaskBenchView>;
      free?: number;
      state?: BenchState;
      defaultBenchId?: string;
      account?: Partial<ServicePrincipal>;
    } = {},
  ) {
    const free = changes.free ?? 4;
    const ports = {
      benches: { list: async () => [ReadyBench.view(changes.bench)] },
      slots: { of: async () => ({ capacity: 4, used: 4 - free, free }) },
      principals: {
        find: async () => ({ ...ReadyBench.principal(), ...changes.account }),
      },
      states: {
        find: async (key: { workspaceId: string; benchId: string }) =>
          key.workspaceId === foundingWorkspaceId && key.benchId === 'desk'
            ? (changes.state ?? ReadyBench.state())
            : null,
      },
      settings: {
        get: async () =>
          changes.defaultBenchId === undefined
            ? null
            : {
                ownerUserId: missionFixtureIds.ada,
                workspaceId: foundingWorkspaceId,
                defaultBenchId: changes.defaultBenchId,
                updatedAt: new Date('2026-12-01T00:00:00Z'),
              },
      },
    };
    return { ...ports, capabilities: new ReportedBenchCapabilities(ports) };
  }
}
