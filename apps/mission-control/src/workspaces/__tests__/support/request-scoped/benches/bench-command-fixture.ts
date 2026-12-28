import { benchCommandTable } from '#src/benches/repositories/bench-commands/bench-commands-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const benchCommandFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  column: 'service_profile_id',
  seed: (executor, rows) =>
    executor.insert(benchCommandTable).values({
      serviceProfileId: rows.bench,
      harnessId: 'claude-code',
      requestedByUserId: rows.bench,
    }),
};
