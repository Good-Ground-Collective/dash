import { z } from 'zod';

import type { ClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { LoanReplacement } from '#src/agent-profiles/repositories/claude-token-loans/loan-replacement.ts';
import type { ClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const storedAgentTokenLoansPropsSchema = z.object({
  vault: z.custom<Pick<ClaudeTokenVault, 'requireSecret'>>(),
  loans: z.custom<Pick<ClaudeTokenLoanRepository, 'replace'>>(),
  updates: z.custom<ClaudeTokenUpdates>(),
});

/** The tokens a person lends the agents of a workspace they belong to. Tokens are never shared or pooled: a person lends only their own, sees only their own loans, and only the runs they start draw on them. */
export interface AgentTokenLoans {
  /** Replaces the lender's tokens lent to the profile and announces to them every one of theirs that was or now is lent to it. Throws `AgentProfileNotFoundError` for a profile outside the workspace, `ClaudeTokenNotFoundError` for a token that is not the lender's, and `ClaudeTokensUnavailableError` without a secret to seal with. Nothing is written when it throws. */
  replace(replacement: LoanReplacement): Promise<void>;
}

export class StoredAgentTokenLoans implements AgentTokenLoans {
  private readonly vault: Pick<ClaudeTokenVault, 'requireSecret'>;
  private readonly loans: Pick<ClaudeTokenLoanRepository, 'replace'>;
  private readonly updates: ClaudeTokenUpdates;

  constructor(props: z.input<typeof storedAgentTokenLoansPropsSchema>) {
    const parsed = storedAgentTokenLoansPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.loans = parsed.loans;
    this.updates = parsed.updates;
  }

  async replace(replacement: LoanReplacement): Promise<void> {
    this.vault.requireSecret();
    const changed = await this.loans.replace(replacement);
    for (const claudeTokenId of changed) {
      this.updates.announce({
        userId: replacement.lenderUserId,
        claudeTokenId,
      });
    }
  }
}
