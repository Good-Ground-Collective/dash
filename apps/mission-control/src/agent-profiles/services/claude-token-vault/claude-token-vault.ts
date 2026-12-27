import { z } from 'zod';

import { ClaudeTokensUnavailableError } from '#src/agent-profiles/errors.ts';
import type {
  ClaudeTokenKey,
  ClaudeTokenRepository,
  SealedClaudeTokenValue,
  StoredClaudeToken,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { SealedTokenError } from '#src/connections/errors.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const sealedClaudeTokenVaultPropsSchema = z.object({
  tokens: z.custom<ClaudeTokenRepository>(),
  cipher: z.custom<TokenCipher>().nullable(),
});

/** What the vault may say about a token without opening it. */
export type HeldClaudeToken = Omit<StoredClaudeToken, 'sealedToken'>;

/** Keeps each Claude token sealed at rest, and opens it only to run an agent. Without a secret to seal with, tokens can be read about but not changed. */
export interface ClaudeTokenVault {
  /** Throws `ClaudeTokensUnavailableError` without a secret to seal with. */
  requireSecret(): void;
  /** Seals and stores the token as a new one of the owner's. Throws `ClaudeTokensUnavailableError` without a secret. */
  hold(props: {
    ownerUserId: string;
    label: string;
    token: string;
  }): Promise<HeldClaudeToken>;
  /** Null for no such token. */
  rename(
    props: ClaudeTokenKey & { label: string },
  ): Promise<HeldClaudeToken | null>;
  /** Seals a new value for a token the owner has, which is then no longer broken. Null for no such token. Throws `ClaudeTokensUnavailableError` without a secret. */
  replaceValue(
    props: ClaudeTokenKey & { token: string },
  ): Promise<HeldClaudeToken | null>;
  describe(key: ClaudeTokenKey): Promise<HeldClaudeToken | null>;
  list(props: { ownerUserId: string }): Promise<HeldClaudeToken[]>;
  /** The token in the clear, or null when there is no such token or it no longer opens, as without the secret or after it changed: the person adds it again. */
  open(props: { id: string }): Promise<string | null>;
  /** Whether a stored value still opens, for a choice that needs no token in the clear. */
  canOpen(stored: Pick<StoredClaudeToken, 'id' | 'sealedToken'>): boolean;
  /** Removes the token and every loan of it, as `ClaudeTokenRepository.remove` does. False for no such token. */
  discard(
    key: ClaudeTokenKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
}

/** Claude tokens sealed with the Claude token secret, each bound to its own id so a sealed value can't be moved to another. */
export class SealedClaudeTokenVault implements ClaudeTokenVault {
  private readonly tokens: ClaudeTokenRepository;
  private readonly cipher: TokenCipher | null;

  constructor(props: z.input<typeof sealedClaudeTokenVaultPropsSchema>) {
    const parsed = sealedClaudeTokenVaultPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.cipher = parsed.cipher;
  }

  requireSecret(): void {
    this.sealingCipher();
  }

  async hold(props: {
    ownerUserId: string;
    label: string;
    token: string;
  }): Promise<HeldClaudeToken> {
    const id = crypto.randomUUID();
    const stored = await this.tokens.create({
      id,
      ownerUserId: props.ownerUserId,
      label: props.label,
      ...this.sealed({ id, token: props.token }),
    });
    return SealedClaudeTokenVault.held(stored);
  }

  async rename(
    props: ClaudeTokenKey & { label: string },
  ): Promise<HeldClaudeToken | null> {
    const stored = await this.tokens.rename(props);
    return stored === null ? null : SealedClaudeTokenVault.held(stored);
  }

  async replaceValue(
    props: ClaudeTokenKey & { token: string },
  ): Promise<HeldClaudeToken | null> {
    const stored = await this.tokens.replaceValue({
      id: props.id,
      ownerUserId: props.ownerUserId,
      ...this.sealed(props),
    });
    return stored === null ? null : SealedClaudeTokenVault.held(stored);
  }

  async describe(key: ClaudeTokenKey): Promise<HeldClaudeToken | null> {
    const stored = await this.tokens.get(key);
    return stored === null ? null : SealedClaudeTokenVault.held(stored);
  }

  async list(props: { ownerUserId: string }): Promise<HeldClaudeToken[]> {
    return (await this.tokens.list(props)).map((stored) =>
      SealedClaudeTokenVault.held(stored),
    );
  }

  async open(props: { id: string }): Promise<string | null> {
    const stored = await this.tokens.find(props);
    return stored === null ? null : this.unsealed(stored);
  }

  canOpen(stored: Pick<StoredClaudeToken, 'id' | 'sealedToken'>): boolean {
    return this.unsealed(stored) !== null;
  }

  async discard(
    key: ClaudeTokenKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.tokens.remove(key, withdraw);
  }

  private unsealed(
    stored: Pick<StoredClaudeToken, 'id' | 'sealedToken'>,
  ): string | null {
    if (this.cipher === null) {
      return null;
    }
    try {
      return this.cipher.open({
        sealed: stored.sealedToken,
        context: SealedClaudeTokenVault.context(stored.id),
      });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private sealingCipher(): TokenCipher {
    if (this.cipher === null) {
      throw new ClaudeTokensUnavailableError();
    }
    return this.cipher;
  }

  private sealed(props: { id: string; token: string }): SealedClaudeTokenValue {
    return {
      sealedToken: this.sealingCipher().seal({
        plaintext: props.token,
        context: SealedClaudeTokenVault.context(props.id),
      }),
      lastFour: props.token.slice(-4),
    };
  }

  private static held(stored: StoredClaudeToken): HeldClaudeToken {
    return {
      id: stored.id,
      ownerUserId: stored.ownerUserId,
      label: stored.label,
      lastFour: stored.lastFour,
      brokenAt: stored.brokenAt,
      brokenReason: stored.brokenReason,
      valueReplacedAt: stored.valueReplacedAt,
      fiveHourUtilization: stored.fiveHourUtilization,
      fiveHourResetsAt: stored.fiveHourResetsAt,
      rateLimitStatus: stored.rateLimitStatus,
      observedAt: stored.observedAt,
      lastUsedAt: stored.lastUsedAt,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    };
  }

  private static context(id: string): string {
    return `${id}:claude-token`;
  }
}
