import {
  serviceAccountSignInCapability,
  siteCredentialCapability,
  sitePermissionsCapability,
} from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { IntegrationsModule } from '#src/integrations/module.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { JiraAppRoutes } from '#src/jira-app/exposures/jira-app-routes/jira-app-routes.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { DbosJiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import { SealedJiraAppCallRecorder } from '#src/jira-app/services/jira-app-call-recorder/jira-app-call-recorder.ts';
import { AtlassianJiraAppInstallCheck } from '#src/jira-app/services/jira-app-install-check/jira-app-install-check.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
import {
  InstalledJiraAppSites,
  type JiraAppSites,
} from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { JiraAppSettings } from '#src/platform/definitions/config/jira-app-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const jiraAppModulePropsSchema = z.object({
  settings: z
    .custom<JiraAppSettings>()
    .nullable()
    .describe('Null leaves the module with no route and no workflow.'),
  database: z.custom<Database>(),
  integrations:
    z.custom<
      Pick<IntegrationsModule, 'atlassianSiteAppCallVerifier' | 'registry'>
    >(),
});

/**
 * The Dash app for Jira: the addresses it calls, the installs and logins those calls bring,
 * the workflow that asks Jira which account the app acts as and what it may not do, and the
 * installs by site for the rest of Dash.
 */
export class JiraAppModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Null without settings, when no site has an install. */
  readonly sites: JiraAppSites | null;
  /** The app's installation link, or null without settings or a link. */
  readonly installUrl: string | null;
  private readonly workflows: readonly WorkflowModule[];

  constructor(input: z.input<typeof jiraAppModulePropsSchema>) {
    const { settings, database, integrations } =
      jiraAppModulePropsSchema.parse(input);
    const served = (settings === null ? [] : [settings]).flatMap((app) =>
      integrations.registry
        .offering(siteCredentialCapability)
        .filter(({ integration }) => integration.provider === 'jira')
        .flatMap(({ integration, implementation: inspector }) => {
          const permissions = integration.capability(sitePermissionsCapability);
          const signIn = integration.capability(serviceAccountSignInCapability);
          return permissions === undefined || signIn === undefined
            ? []
            : [{ inspector, permissions, signIn }];
        })
        .map(({ inspector, permissions, signIn }) => {
          const installs = new DrizzleJiraAppInstallRepository({ database });
          const rules = new JiraAppInstallRules({});
          const seal = new AesGcmJiraAppLoginSeal(app);
          const installCheck = new AtlassianJiraAppInstallCheck({
            installs,
            inspector,
            permissions,
            signIn,
            seal,
            rules,
          });
          const lookup = new DbosJiraAppAccountLookup({ installCheck, rules });
          const routes = new JiraAppRoutes({
            verifier: integrations.atlassianSiteAppCallVerifier({
              appId: app.appId,
              environment: app.environment,
            }),
            recorder: new SealedJiraAppCallRecorder({
              installs,
              rules,
              seal,
              lookup,
            }),
          });
          const sites = new InstalledJiraAppSites({
            installs,
            environment: app.environment,
            rules,
            seal,
            installCheck,
          });
          return { routes, lookup, sites };
        }),
    );

    this.sites = served[0]?.sites ?? null;
    this.installUrl = settings?.installUrl ?? null;
    this.workflows = served.map(({ lookup }) => lookup);
    this.plugin = async (app) => {
      for (const { routes } of served) {
        routes.register(app);
      }
    };
  }

  registerWorkflows(): void {
    for (const workflows of this.workflows) {
      workflows.registerWorkflows();
    }
  }

  async activate(): Promise<void> {
    for (const workflows of this.workflows) {
      await workflows.activate();
    }
  }
}
