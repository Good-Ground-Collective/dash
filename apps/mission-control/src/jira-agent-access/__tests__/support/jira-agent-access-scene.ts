import { InMemoryIntegrationRegistry } from '@dash/integrations-core';
import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import {
  adaId,
  ConnectionsHarness,
  graceId,
  graceWorkspaceId,
  webOrigin,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { JiraServiceAccountScene } from '#src/connections/__tests__/support/jira-service-accounts/jira-service-account-scene.ts';
import {
  FakeJiraIntegration,
  fakeJiraAccount,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { TenantJiraSitePresence } from '#src/connections/services/jira-site-presence/jira-site-presence.ts';
import { InMemoryJiraAppConnectionRepository } from '#src/jira-agent-access/__tests__/support/in-memory-jira-app-connection-repository.ts';
import { JiraAgentAccessOffError } from '#src/jira-agent-access/__tests__/support/jira-agent-access-off-error.ts';
import {
  type JiraAgentSite,
  jiraAgentSitesSchema,
} from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import { JiraAgentAccessModule } from '#src/jira-agent-access/module.ts';
import type { JiraAgentAccess } from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import { InMemoryJiraAppInstallRepository } from '#src/jira-app/__tests__/support/in-memory-jira-app-install-repository.ts';
import type { JiraAppInstall } from '#src/jira-app/contracts/jira-app-install.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { AtlassianJiraAppInstallCheck } from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
import { InstalledJiraAppSites } from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const appLoginToken = 'synthetic-app-login';
export const graceJiraToken = 'synthetic-token-grace';
const minute = 60 * 1000;

const jiraAgentAccessScenePropsSchema = z.object({
  harness: z.custom<ConnectionsHarness>(),
  withApp: z.boolean().default(true),
});

/**
 * Ada's workspace with the fake site connected, and the agent access module over the
 * connections module's fakes, installs in memory and no real Atlassian. Nothing is installed,
 * connected or added yet. Without `withApp`, as without `JIRA_APP_ID`.
 */
export class JiraAgentAccessScene {
  readonly harness: ConnectionsHarness;
  readonly installs = new InMemoryJiraAppInstallRepository();
  readonly appConnections = new InMemoryJiraAppConnectionRepository();
  readonly module: JiraAgentAccessModule;
  private readonly seal = new AesGcmJiraAppLoginSeal({
    tokenSecret: 'a'.repeat(32),
  });
  private app: ZodFastifyInstance | undefined;

  constructor(props: z.input<typeof jiraAgentAccessScenePropsSchema>) {
    const { harness, withApp } = jiraAgentAccessScenePropsSchema.parse(props);
    this.harness = harness;
    const { signIn, permissions, vault } = harness.serviceAccounts;
    const rules = new JiraAppInstallRules({});
    const installCheck = new AtlassianJiraAppInstallCheck({
      installs: this.installs,
      inspector: harness.siteCredentialInspector,
      permissions,
      presence: new TenantJiraSitePresence({ signIn }),
      seal: this.seal,
      rules,
    });

    this.module = new JiraAgentAccessModule({
      ...harness.guards,
      registry: new InMemoryIntegrationRegistry({
        integrations: [
          new FakeJiraIntegration({
            inspector: harness.siteCredentialInspector,
            serviceAccounts: harness.serviceAccounts,
          }),
        ],
      }),
      sites: harness.jiraSiteVault,
      serviceAccounts: vault,
      serviceAccountLogins: harness.module.jiraServiceAccountLogins,
      appConnections: this.appConnections,
      appSites: withApp
        ? new InstalledJiraAppSites({
            installs: this.installs,
            environment: 'PRODUCTION',
            rules,
            seal: this.seal,
            installCheck,
          })
        : null,
    });
    harness.siteCredentialInspector.accounts.set(appLoginToken, {
      ...fakeJiraAccount,
      accountId: 'app',
      accountName: 'Dash',
    });
    permissions.admins.add(fakeJiraToken);
  }

  get access(): JiraAgentAccess {
    const { access } = this.module;
    if (access === null) {
      throw new JiraAgentAccessOffError();
    }
    return access;
  }

  async login(workspaceId = foundingWorkspaceId) {
    return this.access.login({ workspaceId, site: fakeJiraSite });
  }

  /** Puts an install on the fake site whose login lasts `minutesLeft` from now. */
  async install(
    kept: Partial<JiraAppInstall> & { minutesLeft?: number } = {},
  ): Promise<JiraAppInstall> {
    const { minutesLeft = 60, ...changed } = kept;
    const installationId = changed.installationId ?? 'install';
    const at = new Date(Date.now() - 60 * minute);
    const install: JiraAppInstall = {
      installationId,
      cloudId: 'synthetic-cloud',
      site: fakeJiraSite,
      baseUrl: 'https://api.atlassian.com/ex/jira/synthetic-cloud',
      environment: 'PRODUCTION',
      appVersion: '1',
      accountId: null,
      missingPermissions: null,
      checkedAt: null,
      sealedLogin: this.seal.seal({ installationId, login: appLoginToken }),
      loginExpiresAt: new Date(Date.now() + minutesLeft * minute),
      installedAt: at,
      lastCallAt: at,
      removedAt: null,
      ...changed,
    };
    this.installs.rows.set(installationId, install);
    return install;
  }

  async call(props: {
    method: 'GET' | 'PUT' | 'DELETE';
    userId?: string;
    /** The workspace the person is acting in, else their own. */
    workspaceId?: string;
    url?: string;
  }): Promise<LightMyRequestResponse> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [BrowserOrigin.stamping(webOrigin), this.module],
    }).build();
    return this.app.inject({
      method: props.method,
      url:
        props.url ??
        (props.method === 'GET'
          ? '/api/jira/agent-access'
          : JiraAgentAccessScene.APP_URL),
      headers: ConnectionsHarness.cookie(
        props.userId ?? adaId,
        props.workspaceId,
      ),
    });
  }

  async connect(
    userId = adaId,
    workspaceId?: string,
  ): Promise<LightMyRequestResponse> {
    return this.call({
      method: 'PUT',
      userId,
      ...(workspaceId !== undefined && { workspaceId }),
    });
  }

  async disconnect(userId = adaId): Promise<LightMyRequestResponse> {
    return this.call({ method: 'DELETE', userId });
  }

  /** The list's entry for each site, as `userId` sees it. */
  async listed(userId = adaId): Promise<JiraAgentSite[]> {
    const response = await this.call({ method: 'GET', userId });
    return jiraAgentSitesSchema.parse(response.json()).sites;
  }

  /** Adds Ada's service account for the fake site. */
  async addServiceAccount(): Promise<void> {
    await new JiraServiceAccountScene({ harness: this.harness }).add();
  }

  /** Removes every Jira connection the workspace has for the fake site. */
  removeSite(workspaceId = foundingWorkspaceId): void {
    const { rows } = this.harness.jiraSiteRows;
    for (const [connectionId, row] of rows) {
      if (row.workspaceId === workspaceId) {
        rows.delete(connectionId);
      }
    }
  }

  /** Connects the fake site to Grace's workspace with her own token, which administers it. */
  async graceConnectsSite(): Promise<void> {
    this.harness.siteCredentialInspector.accounts.set(graceJiraToken, {
      ...fakeJiraAccount,
      accountId: 'grace',
    });
    this.harness.serviceAccounts.permissions.admins.add(graceJiraToken);
    await this.harness.jiraSiteVault.hold({
      userId: graceId,
      workspaceId: graceWorkspaceId,
      site: fakeJiraSite,
      email: 'grace@example.com',
      token: graceJiraToken,
      accountId: 'grace',
      accountName: 'Grace',
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
    await this.harness.stop();
  }

  static readonly APP_URL = `/api/jira/agent-access/${fakeJiraSite}/app`;

  static async started(
    props: { withApp?: boolean } = {},
  ): Promise<JiraAgentAccessScene> {
    const { harness } = await JiraServiceAccountScene.connected();
    return new JiraAgentAccessScene({ ...props, harness });
  }
}
