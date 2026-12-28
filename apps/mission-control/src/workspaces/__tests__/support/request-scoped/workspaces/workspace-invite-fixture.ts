import { randomUUID } from 'node:crypto';

import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';

export const workspaceInviteFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(workspaceInviteTable).values({
      workspaceId: rows.workspace,
      role: 'member',
      tokenHash: randomUUID(),
      createdBy: rows.bench,
      expiresAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
