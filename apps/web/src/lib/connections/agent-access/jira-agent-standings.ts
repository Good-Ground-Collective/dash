import type {
  JiraAgentPermission,
  JiraAgentSite,
} from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
import type { PillState } from '#lib/connections/connection-states.ts';

/** Where one of a site's two logins stands: its pill, what is wrong, and what it may not do. */
export interface JiraLoginStanding {
  pill: PillState;
  problem: string | null;
  /** By their Jira names. */
  missing: string[];
}

type AppProblem = NonNullable<
  NonNullable<JiraAgentSite['app']['connection']>['problem']
>;
type AccountProblem = NonNullable<
  NonNullable<JiraAgentSite['serviceAccount']>['broken']
>['reason'];

const permissionNames = {
  'browse-projects': 'Browse Projects',
  'create-issues': 'Create Issues',
  'edit-issues': 'Edit Issues',
  'add-comments': 'Add Comments',
  'transition-issues': 'Transition Issues',
  'modify-reporter': 'Modify Reporter',
  unknown: 'Another permission',
} as const satisfies Record<JiraAgentPermission, string>;

const appProblems = {
  'app-removed': {
    label: 'Removed',
    problem: 'The app was removed from Jira.',
  },
  'app-broken': { label: 'Failing', problem: 'Jira refused the app’s login.' },
  'app-login-expired': {
    label: 'Expired',
    problem: 'The app’s login expired.',
  },
  unknown: { label: 'Failing', problem: 'Jira isn’t accepting the app.' },
} as const satisfies Record<AppProblem, { label: string; problem: string }>;

const accountProblems = {
  'sign-in-refused': 'Atlassian refused the client ID and secret.',
  'no-site-access': 'The account can’t reach the site.',
  unknown: 'Atlassian isn’t accepting the account.',
} as const satisfies Record<AccountProblem, string>;

/** The one reading of a site's agent access, for the Jira settings and the agent page alike. */
export class JiraAgentStandings {
  static app(site: JiraAgentSite): JiraLoginStanding {
    const { connection, installed } = site.app;
    if (connection === null) {
      return JiraAgentStandings.idle(
        installed ? 'Not connected' : 'Not installed',
      );
    }
    if (connection.problem !== null) {
      const { label, problem } = appProblems[connection.problem];
      return JiraAgentStandings.wrong(label, problem);
    }
    return JiraAgentStandings.held(connection.missingPermissions);
  }

  static serviceAccount(site: JiraAgentSite): JiraLoginStanding {
    const account = site.serviceAccount;
    if (account === null) return JiraAgentStandings.idle('Not added');
    if (account.broken !== null) {
      return JiraAgentStandings.wrong(
        'Failing',
        accountProblems[account.broken.reason],
      );
    }
    if (JiraAgentStandings.secretUnreadable(site)) {
      return JiraAgentStandings.wrong(
        'Failing',
        'Dash can’t read the stored secret.',
      );
    }
    return JiraAgentStandings.held(account.missingPermissions);
  }

  /** What the agents get on the site: the login they use, or neither. */
  static inUse(site: JiraAgentSite): JiraLoginStanding {
    if (!site.siteConnected || site.access === 'none') {
      return JiraAgentStandings.idle('Not connected');
    }
    return site.access === 'app'
      ? JiraAgentStandings.app(site)
      : JiraAgentStandings.serviceAccount(site);
  }

  static summary(site: JiraAgentSite): string {
    if (!site.siteConnected) return 'This site is no longer connected.';
    if (!site.working || site.access === 'none') {
      return 'Agents can’t use this site.';
    }
    return site.access === 'app'
      ? 'Agents use the Dash app.'
      : 'Agents use the service account.';
  }

  /**
   * Mission Control names no reason for a stored secret it can't open: the account isn't broken,
   * yet a connected site has no working login, which an account that opens would give.
   */
  private static secretUnreadable(site: JiraAgentSite): boolean {
    return site.siteConnected && !site.working;
  }

  private static idle(label: string): JiraLoginStanding {
    return { pill: { label, tone: 'neutral' }, problem: null, missing: [] };
  }

  private static wrong(label: string, problem: string): JiraLoginStanding {
    return { pill: { label, tone: 'warn' }, problem, missing: [] };
  }

  private static held(lacking: JiraAgentPermission[]): JiraLoginStanding {
    const missing = lacking.map((permission) => permissionNames[permission]);
    return {
      pill:
        missing.length === 0
          ? { label: 'Connected', tone: 'ok' }
          : { label: 'Lacks permissions', tone: 'warn' },
      problem: null,
      missing,
    };
  }
}
