import { connectionRateLimitPauseTable } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pauses-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const rateLimitPauseFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(connectionRateLimitPauseTable).values({
      connectionId: rows.connection,
      pausedUntil: new Date(),
    }),
};
