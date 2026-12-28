import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentProfileFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentProfileTable).values({
      workspaceId: rows.workspace,
      ownerUserId: rows.bench,
      name: 'Reviewer',
    }),
};
