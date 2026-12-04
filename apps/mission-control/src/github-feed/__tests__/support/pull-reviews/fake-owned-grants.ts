import type { UserGrant } from '@dash/integrations-core';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';

/** Answers every person's grant with a set one: a live token, or null once the person has to authorize again, or fails. */
export class FakeOwnedGrants implements Pick<
  OwnedConnections,
  'userGrant' | 'writeAsPerson'
> {
  grant: UserGrant | null = {
    accessToken: 'synthetic-user-token',
    accessTokenExpiresAt: null,
    refreshToken: null,
    refreshTokenExpiresAt: null,
  };

  failure: Error | null = null;

  async userGrant(): Promise<UserGrant | null> {
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.grant;
  }

  async writeAsPerson<T>(props: {
    userId: string;
    write: (accessToken: string) => Promise<T>;
  }): Promise<T> {
    const grant = await this.userGrant();
    if (grant === null) {
      throw new GithubAuthorizeAgainError();
    }
    return props.write(grant.accessToken);
  }
}
