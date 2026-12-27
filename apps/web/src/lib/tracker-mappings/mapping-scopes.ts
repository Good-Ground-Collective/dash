import type { TrackerMappingSummary } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

/** How a mapping's organization or space is named, in its address and on its rows. */
export class MappingScopes {
  /** The scope key Mission Control holds for an organization, whose login ignores case. */
  static githubKey(org: string): string {
    return `github:${org.toLowerCase()}`;
  }

  /** The scope key Mission Control holds for a space on a site. */
  static jiraKey(site: string, space: string): string {
    return `jira:${site.toLowerCase()}/${space.toUpperCase()}`;
  }

  static href(
    summary: Pick<TrackerMappingSummary, 'provider' | 'title' | 'site'>,
  ): string {
    const path =
      summary.provider === 'github'
        ? [summary.title]
        : [summary.site ?? '', summary.title];
    return `/settings/integrations/${summary.provider}/${path.map((part) => encodeURIComponent(part)).join('/')}`;
  }

  /**
   * An organization's Projects and repositories, or a space's name and the site it is on. The
   * site stands alone until the space's name has been read.
   */
  static detail(
    summary: Pick<TrackerMappingSummary, 'github' | 'name' | 'site'>,
  ): string {
    if (summary.github === null) {
      const site = summary.site ?? '';
      return summary.name === null ? site : `${summary.name} · ${site}`;
    }

    const { projectCount, repositoryCount } = summary.github;
    const projects = projectCount === 1 ? 'Project' : 'Projects';
    const repositories = repositoryCount === 1 ? 'repository' : 'repositories';
    return `${projectCount} ${projects} · ${repositoryCount} ${repositories}`;
  }
}
