import { mentionSyncTable } from '#src/mentions/repositories/mention-sync/mention-sync-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const mentionSyncFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(mentionSyncTable).values({
      connectionId: rows.connection,
      lastAttemptedAt: new Date(),
    }),
};
