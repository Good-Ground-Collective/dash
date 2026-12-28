import { randomUUID } from 'node:crypto';

import { apikeyTable } from '#src/auth/repositories/auth-store/apikey-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const apikeyFixture: RequestScopedFixture = {
  ownedBy: 'apiKeyReference',
  seed: (executor, rows) =>
    executor
      .insert(apikeyTable)
      .values({ referenceId: rows.bench, key: randomUUID() }),
};
