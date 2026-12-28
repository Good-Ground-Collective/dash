import { agentSessionUsageTable } from '#src/agents/repositories/agent-session-usage/agent-session-usage-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentSessionUsageFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentSessionUsageTable).values({
      reportedBy: rows.bench,
      sessionId: 'session',
      workspaceId: rows.workspace,
      measure: 'input_tokens',
      series: 'series',
      startTimeUnixNano: 1n,
      timeUnixNano: 2n,
      value: 3,
    }),
};
