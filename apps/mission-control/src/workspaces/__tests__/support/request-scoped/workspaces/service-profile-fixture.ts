import { randomUUID } from 'node:crypto';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const serviceProfileFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: async (executor, rows) => {
    const principalId = randomUUID();
    await executor.insert(userTable).values({
      id: principalId,
      name: 'Service',
      email: `${principalId}@example.com`,
    });
    return executor.insert(serviceProfileTable).values({
      principalId,
      ownerUserId: rows.bench,
      workspaceId: rows.workspace,
      description: 'A service',
    });
  },
};
