import { benchStateTable } from '#src/benches/repositories/bench-states/bench-states-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const benchStateFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  column: 'service_profile_id',
  seed: (executor, rows) =>
    executor.insert(benchStateTable).values({
      serviceProfileId: rows.bench,
      lastReportedAt: new Date(),
    }),
};
