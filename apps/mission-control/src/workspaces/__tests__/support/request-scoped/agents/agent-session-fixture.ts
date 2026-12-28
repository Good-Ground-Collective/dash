import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentSessionFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentSessionTable).values({
      reportedBy: rows.bench,
      sessionId: 'session',
      workspaceId: rows.workspace,
      reporterName: 'bench',
      harness: 'claude-code',
      status: 'working',
      highestSeq: 1,
      reportedAt: new Date(),
    }),
};
