import {
  ClientCredentialsRefusedError,
  type ClientCredentials,
  type ServiceAccountGrant,
  type ServiceAccountSignIn,
  type SiteCloud,
} from '@dash/integrations-core';

/** A secret no real service account has. */
export const fakeClientSecret = 'synthetic-client-secret-wxyz';
export const fakeClientId = 'synthetic-client-id';

/**
 * Grants each secret in `secrets` a numbered access token lasting `lifetimeMs`, an hour unless
 * set, and refuses any other. `failure` is thrown instead while set. `held` keeps an answer
 * back until it resolves. Every site has the cloud id `cloudId`.
 */
export class FakeServiceAccountSignIn implements ServiceAccountSignIn {
  readonly secrets = new Set([fakeClientSecret]);
  readonly signedIn: ClientCredentials[] = [];
  readonly granted: string[] = [];
  failure: Error | null = null;
  locateFailure: Error | null = null;
  held: Promise<void> | null = null;
  lifetimeMs = 60 * 60 * 1000;
  cloudId = 'synthetic-cloud';

  async locate(): Promise<SiteCloud> {
    if (this.locateFailure !== null) {
      throw this.locateFailure;
    }
    return {
      cloudId: this.cloudId,
      baseUrl: `https://api.atlassian.com/ex/jira/${this.cloudId}`,
    };
  }

  async signIn(props: ClientCredentials): Promise<ServiceAccountGrant> {
    this.signedIn.push(props);
    const { failure, held } = this;
    const refused = !this.secrets.has(props.clientSecret);
    await held;

    if (failure !== null) {
      throw failure;
    }
    if (refused) {
      throw new ClientCredentialsRefusedError({ provider: 'jira' });
    }
    const accessToken = `synthetic-access-token-${this.granted.length + 1}`;
    this.granted.push(accessToken);
    return {
      accessToken,
      expiresAt: new Date(Date.now() + this.lifetimeMs).toISOString(),
    };
  }
}
