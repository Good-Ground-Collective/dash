import { randomUUID } from 'node:crypto';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentQuestionFixture: RequestScopedFixture = {
  ownedBy: 'reporter',
  seed: (executor, rows) => {
    const id = randomUUID();
    return executor.insert(agentQuestionTable).values({
      id,
      reportedBy: rows.bench,
      sessionId: 'session',
      message: AgentQuestionFixtures.message(id),
    });
  },
};
