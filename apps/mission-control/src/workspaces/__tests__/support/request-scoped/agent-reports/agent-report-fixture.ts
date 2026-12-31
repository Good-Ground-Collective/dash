import { randomUUID } from 'node:crypto';

import { agentReportTable } from '#src/agent-reports/repositories/agent-reports/agent-reports-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentReportFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentReportTable).values({
      id: randomUUID(),
      workspaceId: rows.workspace,
      reporterName: 'desk-bench',
      harness: 'claude-code',
      sessionId: 'session',
      kind: 'problem',
      area: 'repo',
      summary: 'Slow install',
      details: 'The install takes ten minutes.',
      writtenAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
