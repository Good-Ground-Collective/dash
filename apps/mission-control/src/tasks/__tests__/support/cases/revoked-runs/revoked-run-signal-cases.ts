import { describe, expect, it } from 'vitest';

import type {
  BenchTasksHarness,
  PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';

interface Subject {
  harness: BenchTasksHarness;
  desk: PairedBench;
}

/** What the lease and update answers tell a bench about its run's credentials. */
export class RevokedRunSignalCases {
  static define(subject: () => Subject): void {
    describe('the credentialsRevoked signal of lease and updates', () => {
      it.each([false, true])(
        'answers %s for a run that was or was not marked so',
        async (revoked) => {
          const { harness, desk } = subject();
          const { task, claimId } = await harness.claimed({ bench: desk });
          if (revoked) {
            await harness.world.revokeRunsOf({
              userId: harness.ownerUserId,
              now: new Date(),
            });
          }
          const call = { bench: desk, taskId: task.id, claimId };

          const answers = [
            await harness.lease(call),
            await harness.update(call),
          ];

          for (const answer of answers) {
            expect(answer).toMatchObject({
              statusCode: 200,
              body: { credentialsRevoked: revoked },
            });
          }
        },
      );
    });
  }
}
