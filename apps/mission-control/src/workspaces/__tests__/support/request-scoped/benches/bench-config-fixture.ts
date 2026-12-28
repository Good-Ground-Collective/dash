import { benchConfigTable } from '#src/benches/repositories/bench-configs/bench-configs-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const benchConfigFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  column: 'principal_id',
  seed: (executor, rows) =>
    executor.insert(benchConfigTable).values({
      principalId: rows.bench,
    }),
};
