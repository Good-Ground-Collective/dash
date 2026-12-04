import type { UserGrant } from '@dash/integrations-core';

import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';

/** Answers every person's grant with a set one: a live token, or null once the person has to authorize again. */
export class FakeOwnedGrants implements Pick<OwnedConnections, 'userGrant'> {
  grant: UserGrant | null = {
    accessToken: 'synthetic-user-token',
    accessTokenExpiresAt: null,
    refreshToken: null,
    refreshTokenExpiresAt: null,
  };

  async userGrant(): Promise<UserGrant | null> {
    await Promise.resolve();
    return this.grant;
  }
}
