import type {
  OauthApp,
  OauthSignIn,
  ScopedUserGrant,
} from '@dash/integrations-core';

export const atlassianAuthorizeAddress = 'https://atlassian.test/authorize';

export const atlassianAccessToken = 'atlassian-access-token-value';

export const atlassianRefreshToken = 'atlassian-refresh-token-value';

/** Records what the service asks of Atlassian, and answers with `grant` unless `failure` is set. */
export class FakeAtlassianSignIn implements OauthSignIn {
  app: OauthApp | null = null;
  readonly authorizations: Parameters<OauthSignIn['authorizeUrl']>[0][] = [];
  readonly exchanges: Parameters<OauthSignIn['exchangeCode']>[0][] = [];
  readonly renewals: Parameters<OauthSignIn['renewGrant']>[0][] = [];
  failure: Error | null = null;
  grant: ScopedUserGrant = {
    accessToken: atlassianAccessToken,
    accessTokenExpiresAt: '2030-01-01T00:00:00.000Z',
    refreshToken: atlassianRefreshToken,
    refreshTokenExpiresAt: null,
    scope: 'offline_access read:jira-work',
  };

  authorizeUrl(props: Parameters<OauthSignIn['authorizeUrl']>[0]): string {
    this.authorizations.push(props);
    const url = new URL(atlassianAuthorizeAddress);
    url.searchParams.set('state', props.state);
    return url.toString();
  }

  async exchangeCode(
    props: Parameters<OauthSignIn['exchangeCode']>[0],
  ): Promise<ScopedUserGrant> {
    this.exchanges.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.grant;
  }

  async renewGrant(
    props: Parameters<OauthSignIn['renewGrant']>[0],
  ): Promise<ScopedUserGrant> {
    this.renewals.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.grant;
  }
}
