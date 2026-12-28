import { agentHeartbeatTable } from '#src/agents/repositories/agent-heartbeats/agent-heartbeats-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentHeartbeatFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentHeartbeatTable).values({
      reportedBy: rows.bench,
      sessionId: 'session',
      seq: 1,
      workspaceId: rows.workspace,
      reporterName: 'bench',
      harness: 'claude-code',
      status: 'working',
      emittedAt: new Date(),
    }),
};
