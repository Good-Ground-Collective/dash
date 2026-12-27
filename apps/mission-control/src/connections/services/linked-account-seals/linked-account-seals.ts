import type { ConnectedAccount, UserGrant } from '@dash/integrations-core';
import { z } from 'zod';

import { SealedTokenError } from '#src/connections/errors.ts';
import type { StoredLinkedAccount } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

const storedLinkedAccountSealsPropsSchema = z.object({
  provider: z.string(),
  cipher: z.custom<TokenCipher>(),
});

/** A linked account's tokens, sealed for storing and opened for use, each bound to its person, provider and column. */
export interface LinkedAccountSeals {
  sealed(props: {
    userId: string;
    account: ConnectedAccount;
    grant: UserGrant;
  }): StoredLinkedAccount;
  /** Null when the tokens no longer open, as after the auth secret rotates: the person authorizes again. */
  open(linked: StoredLinkedAccount): UserGrant | null;
}

export class StoredLinkedAccountSeals implements LinkedAccountSeals {
  private readonly provider: string;
  private readonly cipher: TokenCipher;

  constructor(props: z.input<typeof storedLinkedAccountSealsPropsSchema>) {
    const parsed = storedLinkedAccountSealsPropsSchema.parse(props);
    this.provider = parsed.provider;
    this.cipher = parsed.cipher;
  }

  sealed(props: {
    userId: string;
    account: ConnectedAccount;
    grant: UserGrant;
  }): StoredLinkedAccount {
    const { userId, account, grant } = props;
    return {
      userId,
      account,
      sealedAccessToken: this.cipher.seal({
        plaintext: grant.accessToken,
        context: this.context({ userId, column: 'access' }),
      }),
      accessTokenExpiresAt: grant.accessTokenExpiresAt,
      sealedRefreshToken:
        grant.refreshToken === null
          ? null
          : this.cipher.seal({
              plaintext: grant.refreshToken,
              context: this.context({ userId, column: 'refresh' }),
            }),
      refreshTokenExpiresAt: grant.refreshTokenExpiresAt,
    };
  }

  open(linked: StoredLinkedAccount): UserGrant | null {
    const { userId } = linked;
    try {
      return this.openGrant({ linked, userId });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private openGrant(props: {
    linked: StoredLinkedAccount;
    userId: string;
  }): UserGrant {
    const { linked, userId } = props;
    return {
      accessToken: this.cipher.open({
        sealed: linked.sealedAccessToken,
        context: this.context({ userId, column: 'access' }),
      }),
      accessTokenExpiresAt: linked.accessTokenExpiresAt,
      refreshToken:
        linked.sealedRefreshToken === null
          ? null
          : this.cipher.open({
              sealed: linked.sealedRefreshToken,
              context: this.context({ userId, column: 'refresh' }),
            }),
      refreshTokenExpiresAt: linked.refreshTokenExpiresAt,
    };
  }

  private context(props: {
    userId: string;
    column: 'access' | 'refresh';
  }): string {
    return `${props.userId}:${this.provider}:${props.column}`;
  }
}
