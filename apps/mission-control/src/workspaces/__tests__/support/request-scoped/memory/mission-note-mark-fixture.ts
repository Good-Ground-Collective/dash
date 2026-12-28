import { missionNoteMarkTable } from '#src/memory/repositories/mission-note-marks/mission-note-marks-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const missionNoteMarkFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(missionNoteMarkTable).values({
      workspaceId: rows.workspace,
      ownerUserId: rows.bench,
      scopeKind: 'epic',
      scopeId: 'E',
      seenAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
