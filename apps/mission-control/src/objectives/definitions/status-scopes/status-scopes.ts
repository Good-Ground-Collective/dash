/**
 * Where a tracker keeps its list of statuses. A Jira site has one workflow vocabulary for the
 * whole site, so its statuses are mapped once for the site. A GitHub Project has its own Status
 * field, so each Project is mapped on its own, and only for open issues: a closed GitHub issue
 * is Done or Won’t do by how GitHub closed it, whatever its Project’s Status says.
 */
export class StatusScopes {
  /** The scope a Jira site’s statuses are kept under. */
  static readonly SITE_WIDE = '';

  /** Whether the provider’s statuses are mapped once for the whole connection rather than per Project. */
  static isSiteWide(provider: string): boolean {
    return provider === 'jira';
  }
}
