import type { UserGrant } from '@dash/integrations-core';

import { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  InMemoryConnectionRepository,
  InMemoryLinkedAccountRepository,
} from '#src/connections/__tests__/support/in-memory-connections.ts';
import { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** GitHub accounts people linked, over an in-memory provider that issues made-up tokens. */
export class StarterGithub {
  readonly flow = new FakeConnectFlow();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  /** False as on a server with no GitHub App configured. */
  configured = true;
  private readonly owned = new OwnedConnections({
    provider: 'github',
    flow: this.flow,
    connections: new InMemoryConnectionRepository(),
    linkedAccounts: this.linkedAccounts,
    cipher: new AesGcmTokenCipher({
      secret: 'github-token-secret-used-only-by-tests',
    }),
  });

  readonly connections = (): OwnedConnections | undefined =>
    this.configured ? this.owned : undefined;

  /** Links `userId` to the fake's account with a grant whose access token lasts `lifetimeMs`, or never expires when null. */
  async link(props: {
    userId: string;
    lifetimeMs: number | null;
  }): Promise<UserGrant> {
    const { lifetimeMs } = props;
    const inADay = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    this.flow.grant = {
      accessToken: 'access-1',
      accessTokenExpiresAt:
        lifetimeMs === null
          ? null
          : new Date(Date.now() + lifetimeMs).toISOString(),
      refreshToken: 'refresh-1',
      refreshTokenExpiresAt: inADay,
    };
    this.flow.refreshedGrant = {
      accessToken: 'access-2',
      accessTokenExpiresAt: inADay,
      refreshToken: 'refresh-2',
      refreshTokenExpiresAt: inADay,
    };
    await this.owned.link({
      userId: props.userId,
      code: 'good',
      redirectUrl: 'http://localhost:3000/integrations/github/callback',
    });
    return this.flow.grant;
  }
}
