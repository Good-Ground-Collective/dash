import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import {
  OwnerTaskBenchPicker,
  personalBenchReason,
} from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';

const ownerUserId = '00000000-0000-4000-8000-0000000000e0';
const benchId = '00000000-0000-4000-8000-0000000000f1';

const principal: ServicePrincipal = {
  id: benchId,
  email: 'svc-1@service.invalid',
  name: 'Desk',
  ownerUserId,
  workspaceId: foundingWorkspaceId,
  benchId: 'desk',
  agentName: null,
  description: '',
  hue: 'neutral',
  scopes: ['bench:tasks'],
  createdAt: '2026-03-01T09:00:00.000Z',
  personal: false,
};

const requester = { userId: ownerUserId, workspaceId: foundingWorkspaceId };

class BenchCases {
  static state(
    lastReportedAt: string | null,
    info: BenchState['info'] = null,
  ): BenchState {
    return {
      benchId: 'desk',
      name: 'Desk',
      hue: 'neutral',
      info,
      processes: null,
      harnesses: null,
      lastReportedAt,
    };
  }

  static reporting(tasks: { chat?: boolean }): NonNullable<BenchState['info']> {
    return {
      hostname: 'desk',
      os: { name: 'darwin', version: '15.0' },
      architecture: 'arm64',
      cpu: { model: 'M4', cores: 10 },
      memoryTotalBytes: 17_179_869_184,
      daemonVersion: '1.0.0',
      tasks: { ready: true, ...tasks },
    };
  }

  static benches(
    found: BenchState | null,
    samplingIntervalSeconds?: number,
    bench: ServicePrincipal = principal,
  ): OwnerTaskBenchPicker {
    const overrides = {
      added: [],
      removed: [],
      samplingIntervalSeconds: samplingIntervalSeconds ?? null,
    };
    return new OwnerTaskBenchPicker({
      slots: { of: async () => ({ capacity: 2, used: 0, free: 2 }) },
      principals: {
        listInWorkspace: async ({ workspaceId }) =>
          workspaceId === bench.workspaceId ? [bench] : [],
      },
      states: {
        find: async ({ workspaceId, benchId }) =>
          workspaceId === principal.workspaceId && benchId === principal.benchId
            ? found
            : null,
      },
      configs: {
        findAll: async () =>
          samplingIntervalSeconds === undefined
            ? []
            : [{ principalId: benchId, os: null, overrides }],
      },
    });
  }

  static minutesAgo(minutes: number): string {
    return new Date(Date.now() - minutes * 60_000).toISOString();
  }
}

describe('OwnerTaskBenchPicker', () => {
  it('lists no bench of another workspace of the same person', async () => {
    await expect(
      BenchCases.benches(null).list({
        ...requester,
        workspaceId: '00000000-0000-4000-8000-00000000000c',
      }),
    ).resolves.toEqual([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [null, undefined, false],
    [BenchCases.minutesAgo(4), undefined, true],
    [BenchCases.minutesAgo(6), undefined, false],
    [BenchCases.minutesAgo(6), 300, true],
  ])(
    'reads a report at %s with interval %s as online %s',
    async (at, interval, online) => {
      const [bench] = await BenchCases.benches(
        BenchCases.state(at),
        interval,
      ).list(requester);

      expect(bench?.online).toBe(online);
    },
  );

  it.each([
    ['at the floor', 5, undefined, true],
    ['just past the floor', 5.001, undefined, false],
    ['at 2.5 intervals of 300 seconds', 12.5, 300, true],
    ['just past 2.5 intervals of 300 seconds', 12.501, 300, false],
  ])(
    'matches the web freshness rule %s',
    async (_label, minutes, interval, online) => {
      vi.useFakeTimers({ now: new Date('2026-03-02T09:00:00.000Z') });

      const [bench] = await BenchCases.benches(
        BenchCases.state(BenchCases.minutesAgo(minutes)),
        interval,
      ).list(requester);

      expect(bench?.online).toBe(online);
    },
  );

  it('lists a bench with no state at all as offline and not ready', async () => {
    const [bench] = await BenchCases.benches(null).list(requester);

    expect(bench).toMatchObject({
      online: false,
      allowed: true,
      ready: false,
      chat: false,
    });
  });
});

describe('OwnerTaskBenchPicker chat support', () => {
  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])(
    'reads a daemon that reports chat as %s as chat %s',
    async (reported, chat) => {
      const state = BenchCases.state(
        BenchCases.minutesAgo(1),
        BenchCases.reporting(reported === undefined ? {} : { chat: reported }),
      );

      const [bench] = await BenchCases.benches(state).list(requester);

      expect(bench).toMatchObject({ ready: true, chat });
    },
  );
});

describe('OwnerTaskBenchPicker container support', () => {
  it('lists a bench that cannot run containers as ready for tasks', async () => {
    const state = BenchCases.state(BenchCases.minutesAgo(1), {
      ...BenchCases.reporting({}),
      tasks: {
        ready: true,
        sandbox: {
          ready: false,
          reason: 'No container runtime: start OrbStack or Docker',
        },
      },
    });

    const [bench] = await BenchCases.benches(state).list(requester);

    expect(bench).toMatchObject({ ready: true, reason: null });
  });
});

describe('OwnerTaskBenchPicker with a Personal bench', () => {
  const personal = { ...principal, personal: true };
  const colleague = {
    ...requester,
    userId: '00000000-0000-4000-8000-0000000000e1',
  };
  const reporting = BenchCases.state(null, {
    ...BenchCases.reporting({}),
    tasks: { ready: false, reason: 'No runner is installed' },
  });

  it('is not allowed for a colleague, and says so over the daemon’s own reason', async () => {
    const benches = BenchCases.benches(reporting, undefined, personal);

    await expect(benches.list(colleague)).resolves.toMatchObject([
      {
        allowed: false,
        refusalCode: 'TASK_BENCH_PERSONAL',
        reason: personalBenchReason,
      },
    ]);
  });

  it('is refused as Personal to a colleague when it was not paired for tasks either', async () => {
    const benches = BenchCases.benches(reporting, undefined, {
      ...personal,
      scopes: [],
    });

    await expect(benches.list(colleague)).resolves.toMatchObject([
      { allowed: false, refusalCode: 'TASK_BENCH_PERSONAL' },
    ]);
  });

  it('is refused as not paired to its pairer when it lacks the task permission', async () => {
    const benches = BenchCases.benches(reporting, undefined, {
      ...personal,
      scopes: [],
    });

    await expect(benches.list(requester)).resolves.toMatchObject([
      { allowed: false, refusalCode: 'TASK_BENCH_NOT_PAIRED' },
    ]);
  });

  it('is allowed for its pairer, with the daemon’s reason', async () => {
    const benches = BenchCases.benches(reporting, undefined, personal);

    await expect(benches.list(requester)).resolves.toMatchObject([
      { allowed: true, refusalCode: null, reason: 'No runner is installed' },
    ]);
  });
});
