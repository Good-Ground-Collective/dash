import { z } from 'zod';

import type { NewClaudeToken } from '#src/agent-profiles/contracts/claude-tokens.ts';
import { ClaudeTokenNotFoundError } from '#src/agent-profiles/errors.ts';
import type {
  ClaudeTokenLoanRepository,
  LentProfile,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type {
  ClaudeTokenKey,
  ClaudeTokenRepository,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { ClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';
import type {
  ClaudeTokenVault,
  HeldClaudeToken,
} from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const storedOwnedClaudeTokensPropsSchema = z.object({
  vault: z.custom<ClaudeTokenVault>(),
  tokens: z.custom<Pick<ClaudeTokenRepository, 'rename'>>(),
  loans: z.custom<Pick<ClaudeTokenLoanRepository, 'listFor'>>(),
  updates: z.custom<ClaudeTokenUpdates>(),
});

/** A token as its owner sees it, with the agent profiles it is lent to. */
export type OwnedClaudeToken = HeldClaudeToken & { lentTo: LentProfile[] };

/**
 * A person's Claude tokens, as that person manages them. Every change is announced to them. A token that is unknown or another person's throws `ClaudeTokenNotFoundError`, so ids can't be probed.
 * Every change throws `ClaudeTokensUnavailableError` without a secret to seal with.
 */
export interface OwnedClaudeTokens {
  list(props: { ownerUserId: string }): Promise<OwnedClaudeToken[]>;
  add(
    props: NewClaudeToken & { ownerUserId: string },
  ): Promise<OwnedClaudeToken>;
  rename(props: ClaudeTokenKey & { label: string }): Promise<OwnedClaudeToken>;
  addAgain(
    props: ClaudeTokenKey & { token: string },
  ): Promise<OwnedClaudeToken>;
  remove(key: ClaudeTokenKey): Promise<void>;
}

export class StoredOwnedClaudeTokens implements OwnedClaudeTokens {
  private readonly vault: ClaudeTokenVault;
  private readonly tokens: Pick<ClaudeTokenRepository, 'rename'>;
  private readonly loans: Pick<ClaudeTokenLoanRepository, 'listFor'>;
  private readonly updates: ClaudeTokenUpdates;

  constructor(props: z.input<typeof storedOwnedClaudeTokensPropsSchema>) {
    const parsed = storedOwnedClaudeTokensPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.tokens = parsed.tokens;
    this.loans = parsed.loans;
    this.updates = parsed.updates;
  }

  async list(props: { ownerUserId: string }): Promise<OwnedClaudeToken[]> {
    const held = await this.vault.list(props);
    const loans = await this.loans.listFor({
      claudeTokenIds: held.map(({ id }) => id),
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
    props: ClaudeTokenKey & { label: string },
  ): Promise<OwnedClaudeToken> {
    this.vault.requireSecret();
    await this.tokens.rename(props);
    return this.announced(
      await this.withLoans(props, await this.vault.describe(props)),
    );
  }

  async addAgain(
    props: ClaudeTokenKey & { token: string },
  ): Promise<OwnedClaudeToken> {
    return this.announced(
      await this.withLoans(props, await this.vault.holdAgain(props)),
    );
  }

  async remove(key: ClaudeTokenKey): Promise<void> {
    this.vault.requireSecret();
    if (!(await this.vault.discard(key))) {
      throw new ClaudeTokenNotFoundError({ claudeTokenId: key.id });
    }
    this.updates.announce({ userId: key.ownerUserId, claudeTokenId: key.id });
  }

  private async withLoans(
    key: ClaudeTokenKey,
    held: HeldClaudeToken | null,
  ): Promise<OwnedClaudeToken> {
    if (held === null) {
      throw new ClaudeTokenNotFoundError({ claudeTokenId: key.id });
    }
    const loans = await this.loans.listFor({ claudeTokenIds: [held.id] });
    return { ...held, lentTo: loans.get(held.id) ?? [] };
  }

  private announced(token: OwnedClaudeToken): OwnedClaudeToken {
    this.updates.announce({
      userId: token.ownerUserId,
      claudeTokenId: token.id,
    });
    return token;
  }
}
