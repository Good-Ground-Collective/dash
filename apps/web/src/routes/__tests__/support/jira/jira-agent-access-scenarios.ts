import type { JiraAgentAccessScenario } from '#support/jira/jira-agent-access-stub.ts';

const installUrl = 'https://developer.atlassian.com/console/install/synthetic';

/** Sites in every state the panel can show, for the e2e tests. */
export class JiraAgentAccessScenarios {
  static readonly INSTALL_URL = installUrl;

  /** The sites connected. `gone` is left out: it was removed and keeps both logins. */
  static readonly CONNECTED = [
    'bare',
    'installed',
    'healthy',
    'lacking',
    'removed',
    'refused',
    'expired',
  ];

  static readonly EVERY_STATE = {
    installUrl,
    sites: [
      { site: 'installed.atlassian.net', installed: true },
      {
        site: 'healthy.atlassian.net',
        installed: true,
        connection: {},
        account: {},
      },
      {
        site: 'lacking.atlassian.net',
        installed: true,
        connection: {
          missingPermissions: ['browse-projects', 'modify-reporter'],
        },
        account: { broken: 'no-site-access' },
      },
      {
        site: 'removed.atlassian.net',
        connection: { problem: 'app-removed' },
        account: {},
      },
      {
        site: 'refused.atlassian.net',
        installed: true,
        connection: { problem: 'app-broken' },
        account: { missingPermissions: ['create-issues'] },
      },
      {
        site: 'expired.atlassian.net',
        installed: true,
        connection: { problem: 'app-login-expired' },
        account: { unreadable: true },
      },
      {
        site: 'gone.atlassian.net',
        installed: true,
        connection: {},
        account: {},
      },
    ],
  } satisfies JiraAgentAccessScenario;

  /** What each site's two rows say. */
  static readonly PILLS = {
    bare: { app: 'Not installed', account: 'Not added' },
    installed: { app: 'Not connected', account: 'Not added' },
    healthy: { app: 'Connected', account: 'Connected' },
    lacking: { app: 'Lacks permissions', account: 'Failing' },
    removed: { app: 'Removed', account: 'Connected' },
    refused: { app: 'Failing', account: 'Lacks permissions' },
    expired: { app: 'Expired', account: 'Failing' },
    gone: { app: 'Not in use', account: 'Not in use' },
  } as const;
}
