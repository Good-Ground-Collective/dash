import { expect, it } from 'vitest';

import { MarkedRun } from '#src/tasks/__tests__/support/cases/revoked-runs/marked-run.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

const kinds = ['chat', 'mission'] as const;
const codes = ['credentials_unavailable', 'claude_auth_failed'] as const;
const kindsByCode = kinds.flatMap((kind) =>
  codes.map((code) => ({ kind, code })),
);

/** The failures with which a bench gives up a marked chat or mission. */
export class RevokedRunGaveUpCases {
  static define(world: () => TaskWorld): void {
    it.each(kindsByCode)(
      'releases a marked $kind failed with $code, keeping its session',
      async ({ kind, code }) => {
        const run = await MarkedRun.of(world(), kind);

        await run.finish(RevokedRunGaveUpCases.failedWith(code));

        await expect(run.stored()).resolves.toMatchObject({
          state: 'resumable',
          claimId: null,
          sessionId: 'session-1',
          failureReason: 'credentials_revoked',
        });
      },
    );

    it.each(kindsByCode)(
      'fails an unmarked $kind failed with $code',
      async ({ kind, code }) => {
        const run = await MarkedRun.unmarked(world(), kind);

        await run.finish(RevokedRunGaveUpCases.failedWith(code));

        await expect(run.stored()).resolves.toMatchObject({
          state: 'failed',
          failureReason: code,
        });
      },
    );

    it.each(kindsByCode)(
      'cancels a marked $kind failed with $code whose owner had asked',
      async ({ kind, code }) => {
        const run = await MarkedRun.of(world(), kind);
        await run.askToCancel();

        await run.finish(RevokedRunGaveUpCases.failedWith(code));

        await expect(run.stored()).resolves.toMatchObject({
          state: 'cancelled',
          failureReason: null,
        });
      },
    );
  }
  private static failedWith(code: string) {
    return {
      outcome: 'failed' as const,
      failure: { code, message: 'It could not go on.' },
      sessionId: 'session-1',
    };
  }
}
