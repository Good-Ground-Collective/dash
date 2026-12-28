import { mentionVerdictTable } from '#src/mentions/repositories/mention-verdicts/mention-verdicts-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const mentionVerdictFixture: RequestScopedFixture = {
  ownedBy: 'mention',
  column: 'mention_id',
  seed: (executor, rows) =>
    executor.insert(mentionVerdictTable).values({
      mentionId: rows.mention,
      outcome: 'unclassified',
      fallbackReason: 'failed',
      decidedAt: new Date(),
    }),
};
