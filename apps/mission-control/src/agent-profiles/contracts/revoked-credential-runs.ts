import type { Transaction } from '#src/platform/services/database/database.ts';

/** Tells listeners of the runs a revocation marked, once the write that revoked is committed. */
export type AnnounceRevocation = () => Promise<void>;

/** The loan tokens are being taken back from. */
export interface RevokedLoan {
  agentProfileId: string;
  lenderUserId: string;
}

/** Stops the runs that hold a credential being taken from an agent or a person. */
export interface RevokedCredentialRuns {
  /**
   * Marks the held runs that draw on the tokens, or only those of `loan`'s agent and lender when
   * the tokens are unlent. Holds the tasks and then the tokens to the end of `transaction`, the
   * order a claim takes them in, so call it before the write that removes or unlends them.
   */
  revokeTokens(props: {
    transaction: Transaction;
    claudeTokenIds: readonly string[];
    loan?: RevokedLoan;
  }): Promise<AnnounceRevocation>;
  /**
   * Marks the held runs of the agent, within `transaction` when given. With `claimedBy`, only runs
   * claimed up to then.
   */
  revokeAgentGithub(props: {
    agentProfileId: string;
    transaction?: Transaction;
    claimedBy?: Date;
  }): Promise<AnnounceRevocation>;
}
