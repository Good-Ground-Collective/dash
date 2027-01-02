import type { JiraAgentSite } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';

/** Sites as the list reads them, for tests to change. */
export class JiraAgentSites {
  static bare(changed: Partial<JiraAgentSite> = {}): JiraAgentSite {
    return {
      site: 'example.atlassian.net',
      siteConnected: true,
      access: 'none',
      working: false,
      app: { installed: false, connection: null },
      serviceAccount: null,
      ...changed,
    };
  }

  /** A site with the app connected, with `problem` or none. */
  static connected(
    problem: NonNullable<JiraAgentSite['app']['connection']>['problem'],
  ): JiraAgentSite {
    return JiraAgentSites.bare({
      access: 'app',
      working: problem === null,
      app: {
        installed: problem !== 'app-removed',
        connection: { problem, missingPermissions: [] },
      },
    });
  }

  static account(
    changed: Partial<NonNullable<JiraAgentSite['serviceAccount']>> = {},
  ): NonNullable<JiraAgentSite['serviceAccount']> {
    return {
      clientId: 'client',
      accountName: 'Dash Bot',
      missingPermissions: [],
      broken: null,
      ...changed,
    };
  }
}
