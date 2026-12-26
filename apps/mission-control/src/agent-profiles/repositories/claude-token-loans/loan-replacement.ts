import type { AgentTokenLoan } from '#src/agent-profiles/contracts/agent-token-loans.ts';

/** The whole set of one person's tokens that an agent of `workspaceId` is to be lent. */
export interface LoanReplacement {
  workspaceId: string;
  lenderUserId: string;
  agentProfileId: string;
  /** Each token once, at most one of them pinned. */
  loans: readonly AgentTokenLoan[];
}
