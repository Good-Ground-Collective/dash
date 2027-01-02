import type {
  SiteLogin,
  SitePermission,
  SitePermissionReader,
} from '@dash/integrations-core';

/** Answers `lacking` for every login, or throws `failure` while set. */
export class FakeSitePermissionReader implements SitePermissionReader {
  readonly asked: ({ site: string } & SiteLogin)[] = [];
  lacking: SitePermission[] = [];
  failure: Error | null = null;

  async missing(
    props: { site: string } & SiteLogin,
  ): Promise<SitePermission[]> {
    this.asked.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.lacking;
  }
}
