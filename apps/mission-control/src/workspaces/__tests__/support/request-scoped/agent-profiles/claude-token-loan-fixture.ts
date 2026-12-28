import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const claudeTokenLoanFixture: RequestScopedFixture = {
  ownedBy: 'agentProfile',
  column: 'agent_profile_id',
  seed: async (executor, rows) => {
    const claudeTokenId = crypto.randomUUID();
    await executor.insert(claudeTokenTable).values({
      id: claudeTokenId,
      ownerUserId: rows.bench,
      label: 'Lent',
      sealedToken: 'sealed',
      lastFour: 'abcd',
    });
    return executor.insert(claudeTokenLoanTable).values({
      claudeTokenId,
      lenderUserId: rows.bench,
      agentProfileId: rows.agentProfile,
    });
  },
};
