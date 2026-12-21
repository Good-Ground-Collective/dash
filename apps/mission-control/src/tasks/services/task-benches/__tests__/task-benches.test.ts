import { describe, expect, it } from 'vitest';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import { OwnerTaskBenches } from '#src/tasks/services/task-benches/task-benches.ts';

const ownerUserId = '00000000-0000-4000-8000-0000000000e0';
const benchId = '00000000-0000-4000-8000-0000000000f1';

const principal: ServicePrincipal = {
  id: benchId,
  email: 'svc-1@service.invalid',
  name: 'Desk',
  ownerUserId,
  benchId: 'desk',
  agentName: null,
  description: '',
  hue: 'neutral',
  scopes: ['bench:tasks'],
  createdAt: '2026-03-01T09:00:00.000Z',
};

class BenchCases {
  static state(lastReportedAt: string | null): BenchState {
    return {
      benchId: 'desk',
      name: 'Desk',
      hue: 'neutral',
      info: null,
      processes: null,
      harnesses: null,
      lastReportedAt,
    };
  }

  static benches(
    found: BenchState | null,
    samplingIntervalSeconds?: number,
  ): OwnerTaskBenches {
    const overrides = {
      added: [],
      removed: [],
      samplingIntervalSeconds: samplingIntervalSeconds ?? null,
    };
    return new OwnerTaskBenches({
      principals: { listOwnedBy: async () => [principal] },
      states: { find: async () => found },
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

describe('OwnerTaskBenches', () => {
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
      ).list({
        ownerUserId,
      });

      expect(bench?.online).toBe(online);
    },
  );

  it('lists a bench with no state at all as offline and not ready', async () => {
    const [bench] = await BenchCases.benches(null).list({ ownerUserId });

    expect(bench).toMatchObject({
      online: false,
      allowed: true,
      ready: false,
    });
  });
});
