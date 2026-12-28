import { missionNoteResumeTable } from '#src/memory/repositories/mission-note-marks/mission-note-resumes-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const missionNoteResumeFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(missionNoteResumeTable).values({
      workspaceId: rows.workspace,
      scopeKind: 'epic',
      scopeId: 'E',
      resumedAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
