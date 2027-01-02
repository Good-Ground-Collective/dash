import { z } from 'zod';

/** What Mission Control names that a login may lack. */
export const jiraAgentPermissionSchema = z.enum([
  'browse-projects',
  'create-issues',
  'edit-issues',
  'add-comments',
  'transition-issues',
  'modify-reporter',
  'unknown',
]);

const missingPermissionsSchema = z.array(
  jiraAgentPermissionSchema.catch('unknown'),
);

const serviceAccountSchema = z.object({
  clientId: z.string(),
  accountName: z.string().describe('The name Atlassian shows for the account.'),
  missingPermissions: missingPermissionsSchema,
  broken: z
    .object({
      reason: z
        .enum(['sign-in-refused', 'no-site-access', 'unknown'])
        .catch('unknown'),
    })
    .nullable()
    .describe('Set while Atlassian refuses the account.'),
});

/** What the workspace's agents have on one Jira site. No secret or login is ever in it. */
export const jiraAgentSiteSchema = z.object({
  site: z.string().describe('The site’s address.'),
  siteConnected: z.boolean(),
  access: z
    .enum(['none', 'app', 'service-account'])
    .describe('Which of the two agents’ logins come from.'),
  working: z.boolean(),
  app: z.object({
    installed: z.boolean(),
    connection: z
      .object({
        problem: z
          .enum(['app-removed', 'app-broken', 'app-login-expired', 'unknown'])
          .catch('unknown')
          .nullable(),
        missingPermissions: missingPermissionsSchema,
      })
      .nullable(),
  }),
  serviceAccount: serviceAccountSchema.nullable(),
});

/** `GET /api/jira/agent-access`, which connecting and disconnecting the app answer too. */
export const jiraAgentAccessListSchema = z.object({
  sites: z.array(jiraAgentSiteSchema),
  installUrl: z
    .url({ protocol: /^https$/u })
    .nullable()
    .catch(null)
    .describe(
      'Where the Dash app is installed from. Anything but an https link, or nothing at all, reads as null.',
    ),
});

/** What a change to a site's service account answers. */
export const jiraServiceAccountStateSchema = z.object({
  account: serviceAccountSchema.nullable(),
});

export type JiraAgentPermission = z.infer<typeof jiraAgentPermissionSchema>;
export type JiraAgentSite = z.infer<typeof jiraAgentSiteSchema>;
export type JiraAgentAccessList = z.infer<typeof jiraAgentAccessListSchema>;
export type JiraServiceAccountState = z.infer<
  typeof jiraServiceAccountStateSchema
>;
