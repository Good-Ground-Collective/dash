import type { AgentTokenLoan } from '#src/agent-profiles/contracts/agent-token-loans.ts';

/** The whole set of tokens one of a person's profiles is to be lent. */
export interface LoanReplacement {
  ownerUserId: string;
  agentProfileId: string;
  /** Each token once, at most one of them pinned. */
  loans: readonly AgentTokenLoan[];
}
