import { z } from 'zod';

import type {
  AnnounceRevocation,
  RevokedCredentialRuns,
} from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import type { NewClaudeToken } from '#src/agent-profiles/contracts/claude-tokens.ts';
import { ClaudeTokenNotFoundError } from '#src/agent-profiles/errors.ts';
import type {
  ClaudeTokenLoanRepository,
  LentProfile,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { ClaudeTokenKey } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { ClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';
import type {
  ClaudeTokenVault,
  HeldClaudeToken,
} from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const storedOwnedClaudeTokensPropsSchema = z.object({
  vault: z.custom<ClaudeTokenVault>(),
  loans: z.custom<Pick<ClaudeTokenLoanRepository, 'listFor'>>(),
  updates: z.custom<ClaudeTokenUpdates>(),
  revokedRuns: z.custom<() => Pick<RevokedCredentialRuns, 'revokeTokens'>>(),
});

/** A token as its owner sees it, with the agent profiles of the workspace they are acting in that it is lent to. */
export type OwnedClaudeToken = HeldClaudeToken & { lentTo: LentProfile[] };

/** The workspace the owner is acting in, or null without one, when `lentTo` is empty. */
interface ViewedFrom {
  workspaceId: string | null;
}

/**
 * A person's Claude tokens, as that person manages them. Every change is announced to them. A token that is unknown or another person's throws `ClaudeTokenNotFoundError`, so ids can't be probed.
 * Every change throws `ClaudeTokensUnavailableError` without a secret to seal with.
 */
export interface OwnedClaudeTokens {
  list(
    props: ViewedFrom & { ownerUserId: string },
  ): Promise<OwnedClaudeToken[]>;
  add(
    props: NewClaudeToken & { ownerUserId: string },
  ): Promise<OwnedClaudeToken>;
  rename(
    props: ClaudeTokenKey & ViewedFrom & { label: string },
  ): Promise<OwnedClaudeToken>;
  replaceValue(
    props: ClaudeTokenKey & ViewedFrom & { token: string },
  ): Promise<OwnedClaudeToken>;
  /** Also stops the held runs that draw on the token. */
  remove(key: ClaudeTokenKey): Promise<void>;
}

export class StoredOwnedClaudeTokens implements OwnedClaudeTokens {
  private readonly vault: ClaudeTokenVault;
  private readonly loans: Pick<ClaudeTokenLoanRepository, 'listFor'>;
  private readonly updates: ClaudeTokenUpdates;
  private readonly revokedRuns: () => Pick<
    RevokedCredentialRuns,
    'revokeTokens'
  >;

  constructor(props: z.input<typeof storedOwnedClaudeTokensPropsSchema>) {
    const parsed = storedOwnedClaudeTokensPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.loans = parsed.loans;
    this.updates = parsed.updates;
    this.revokedRuns = parsed.revokedRuns;
  }

  async list(
    props: ViewedFrom & { ownerUserId: string },
  ): Promise<OwnedClaudeToken[]> {
    const held = await this.vault.list({ ownerUserId: props.ownerUserId });
    const loans = await this.loansSeen({
      claudeTokenIds: held.map(({ id }) => id),
      workspaceId: props.workspaceId,
    });
    return held.map((token) => ({
      ...token,
      lentTo: loans.get(token.id) ?? [],
    }));
  }

  async add(
    props: NewClaudeToken & { ownerUserId: string },
  ): Promise<OwnedClaudeToken> {
    const held = await this.vault.hold(props);
    return this.announced({ ...held, lentTo: [] });
  }

  async rename(
    props: ClaudeTokenKey & ViewedFrom & { label: string },
  ): Promise<OwnedClaudeToken> {
    this.vault.requireSecret();
    const { workspaceId, ...renaming } = props;
    return this.announced(
      await this.withLoans(
        { ...renaming, workspaceId },
        await this.vault.rename(renaming),
      ),
    );
  }

  async replaceValue(
    props: ClaudeTokenKey & ViewedFrom & { token: string },
  ): Promise<OwnedClaudeToken> {
    const { workspaceId, ...replacing } = props;
    return this.announced(
      await this.withLoans(
        { ...replacing, workspaceId },
        await this.vault.replaceValue(replacing),
      ),
    );
  }

  async remove(key: ClaudeTokenKey): Promise<void> {
    this.vault.requireSecret();
    let announceRevoked: AnnounceRevocation = async () => {};
    const removed = await this.vault.discard(key, async (transaction) => {
      announceRevoked = await this.revokedRuns().revokeTokens({
        transaction,
        claudeTokenIds: [key.id],
      });
    });
    if (!removed) {
      throw new ClaudeTokenNotFoundError({ claudeTokenId: key.id });
    }
    await announceRevoked();
    this.updates.announce({ userId: key.ownerUserId, claudeTokenId: key.id });
  }

  private async withLoans(
    key: ClaudeTokenKey & ViewedFrom,
    held: HeldClaudeToken | null,
  ): Promise<OwnedClaudeToken> {
    if (held === null) {
      throw new ClaudeTokenNotFoundError({ claudeTokenId: key.id });
    }
    const loans = await this.loansSeen({
      claudeTokenIds: [held.id],
      workspaceId: key.workspaceId,
    });
    return { ...held, lentTo: loans.get(held.id) ?? [] };
  }

  private async loansSeen(
    props: ViewedFrom & { claudeTokenIds: string[] },
  ): Promise<Map<string, LentProfile[]>> {
    const { claudeTokenIds, workspaceId } = props;
    return workspaceId === null
      ? new Map()
      : this.loans.listFor({ claudeTokenIds, workspaceId });
  }

  private announced(token: OwnedClaudeToken): OwnedClaudeToken {
    this.updates.announce({
      userId: token.ownerUserId,
      claudeTokenId: token.id,
    });
    return token;
  }
}
