import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const mentionFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(mentionTable).values({
      id: rows.mention,
      workspaceId: rows.workspace,
      userId: rows.bench,
      provider: 'github',
      externalId: '1',
      url: 'https://example.com/team/app/issues/1',
      kind: 'comment',
      authorHandle: 'ada',
      authorName: 'Ada',
      text: 'Can you look?',
      subject: 'team/app#1',
      mentionedAt: new Date(),
    }),
};
