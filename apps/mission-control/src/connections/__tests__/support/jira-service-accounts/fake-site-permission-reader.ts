import type {
  SitePermission,
  SitePermissionReader,
  SiteLogin,
} from '@dash/integrations-core';

/**
 * Answers `lacking` for every login, or throws `failure` while set. A login whose token is in
 * `admins` administers every site, and one in `refusals` is answered with its error.
 */
export class FakeSitePermissionReader implements SitePermissionReader {
  lacking: SitePermission[] = [];
  failure: Error | null = null;
  readonly admins = new Set<string>();
  readonly refusals = new Map<string, Error>();

  async missing(): Promise<SitePermission[]> {
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.lacking;
  }

  async administers(props: { site: string } & SiteLogin): Promise<boolean> {
    const token = 'token' in props ? props.token : props.accessToken;
    const failure = this.refusals.get(token);
    if (failure !== undefined) {
      throw failure;
    }
    return this.admins.has(token);
  }
}
