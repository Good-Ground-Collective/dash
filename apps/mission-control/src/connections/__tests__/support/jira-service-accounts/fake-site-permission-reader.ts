import type {
  SitePermission,
  SitePermissionReader,
} from '@dash/integrations-core';

/** Answers `lacking` for every login, or throws `failure` while set. */
export class FakeSitePermissionReader implements SitePermissionReader {
  lacking: SitePermission[] = [];
  failure: Error | null = null;

  async missing(): Promise<SitePermission[]> {
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.lacking;
  }
}
