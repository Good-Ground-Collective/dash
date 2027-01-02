import { siteCredentialCapability } from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { IntegrationsModule } from '#src/integrations/module.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';
import { JiraAppRoutes } from '#src/jira-app/exposures/jira-app-routes/jira-app-routes.ts';
import { DrizzleJiraAppInstallRepository } from '#src/jira-app/repositories/jira-app-installs/jira-app-install-repository.ts';
import { DbosJiraAppAccountLookup } from '#src/jira-app/services/jira-app-account-lookup/jira-app-account-lookup.ts';
import { SealedJiraAppCallRecorder } from '#src/jira-app/services/jira-app-call-recorder/jira-app-call-recorder.ts';
import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';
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
 * and the workflow that asks Jira which account the app acts as.
 */
export class JiraAppModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly workflows: readonly WorkflowModule[];

  constructor(input: z.input<typeof jiraAppModulePropsSchema>) {
    const { settings, database, integrations } =
      jiraAppModulePropsSchema.parse(input);
    const served = (settings === null ? [] : [settings]).flatMap((app) =>
      integrations.registry
        .offering(siteCredentialCapability)
        .filter(({ integration }) => integration.provider === 'jira')
        .map(({ implementation: inspector }) => {
          const installs = new DrizzleJiraAppInstallRepository({ database });
          const rules = new JiraAppInstallRules({});
          const seal = new AesGcmJiraAppLoginSeal(app);
          const lookup = new DbosJiraAppAccountLookup({
            installs,
            inspector,
            seal,
            rules,
          });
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
          return { routes, lookup };
        }),
    );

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
