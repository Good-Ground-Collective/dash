import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';

import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const missionNoteFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(missionNoteTable).values({
      id: randomUUID(),
      workspaceId: rows.workspace,
      scopeKind: 'epic',
      scopeId: 'E',
      kind: 'decision',
      fields: sql`'{}'`,
      author: sql`'{}'`,
      writtenAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
