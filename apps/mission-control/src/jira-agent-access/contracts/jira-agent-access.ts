import { sitePermissionSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraServiceAccountSchema } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import { jiraSiteAddressSchema } from '#src/connections/contracts/jira-sites.ts';

/** Why an agent gets no login on a site. */
export const jiraAgentNoLoginReasonSchema = z.enum([
  'site-not-connected',
  'nothing-connected',
  'app-removed',
  'app-broken',
  'app-login-expired',
  'service-account-broken',
  'service-account-unreadable',
  'unavailable',
]);

/** Why a connected app gives no login. */
export const jiraAppProblemSchema = jiraAgentNoLoginReasonSchema.extract([
  'app-removed',
  'app-broken',
  'app-login-expired',
]);

export const jiraAgentSiteParamsSchema = z.object({
  site: jiraSiteAddressSchema.describe('A Jira site, by its address.'),
});

export const jiraAgentAccessKindSchema = z.enum(['app', 'service-account']);

export const jiraAgentSiteSchema = z.strictObject({
  site: z.string(),
  siteConnected: z
    .boolean()
    .describe('Whether the workspace still has the site connected.'),
  access: z
    .enum(['none', ...jiraAgentAccessKindSchema.options])
    .describe(
      'Which of the two agents’ logins come from: the app while it works, otherwise a service account that is not broken and whose stored secret still opens, otherwise whichever is there, the app first.',
    ),
  working: z.boolean().describe('False when the site is not connected.'),
  app: z.strictObject({
    installed: z
      .boolean()
      .describe(
        'With a connection, whether an install with the connection’s cloud id is in use. Without one, whether any install in use is at this address, whatever its cloud id, so connecting can still answer that the app is not installed.',
      ),
    connection: z
      .strictObject({
        connectedAt: z.iso.datetime({ offset: true }),
        problem: jiraAppProblemSchema.nullable(),
        missingPermissions: z
          .array(sitePermissionSchema)
          .describe(
            'What the app had in no project when its login was last checked. Empty, with no `checkedAt`, until then.',
          ),
        checkedAt: z.iso.datetime({ offset: true }).nullable(),
      })
      .nullable(),
  }),
  serviceAccount: jiraServiceAccountSchema.nullable(),
});

export const jiraAgentSitesSchema = z.strictObject({
  sites: z.array(jiraAgentSiteSchema),
  installUrl: z
    .url({ protocol: /^https$/u })
    .nullable()
    .describe(
      'Where a Jira admin installs the Dash app, or null when Mission Control has no link.',
    ),
});

export type JiraAgentNoLoginReason = z.infer<
  typeof jiraAgentNoLoginReasonSchema
>;
export type JiraAppProblem = z.infer<typeof jiraAppProblemSchema>;
export type JiraAgentAccessKind = z.infer<typeof jiraAgentAccessKindSchema>;
export type JiraAgentSite = z.infer<typeof jiraAgentSiteSchema>;
export type JiraAgentSites = z.infer<typeof jiraAgentSitesSchema>;
