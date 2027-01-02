import { AgentLoginLifetime } from '#src/connections/definitions/agent-login-lifetime/agent-login-lifetime.ts';
import type { JiraAppProblem } from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import type { JiraAppSiteInstall } from '#src/jira-app/contracts/jira-app-install.ts';

/** Whether a connected app can give a login, and the login or what stops it. */
export type JiraAppStanding =
  | {
      readonly problem: null;
      readonly baseUrl: string;
      readonly login: NonNullable<JiraAppSiteInstall['login']>;
    }
  | { readonly problem: JiraAppProblem };

export class JiraAppStandings {
  /** A refused login reads as broken and an uninstall, like no install at all, as removed. */
  static of(install: JiraAppSiteInstall | null): JiraAppStanding {
    if (install === null || install.removal === 'uninstalled') {
      return { problem: 'app-removed' };
    }
    if (install.removal === 'refused') {
      return { problem: 'app-broken' };
    }
    const { baseUrl, login } = install;
    return login === null || !AgentLoginLifetime.enough(login.expiresAt)
      ? { problem: 'app-login-expired' }
      : { problem: null, baseUrl, login };
  }
}
