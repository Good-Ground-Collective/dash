import { sitePermissionSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { jiraSiteAddressSchema } from '#src/connections/contracts/jira-sites.ts';

/** Why Atlassian refuses a service account: it can't sign in, or it can't use the site. */
export const jiraServiceAccountRefusalSchema = z.enum([
  'sign-in-refused',
  'no-site-access',
]);

export const jiraServiceAccountParamsSchema = z.object({
  site: jiraSiteAddressSchema.describe(
    'A Jira site the workspace has connected, by its address.',
  ),
});

export const jiraServiceAccountBodySchema = z.object({
  clientId: z
    .string()
    .trim()
    .regex(/^\S{1,200}$/u, 'Expected the client ID as Atlassian shows it.'),
  clientSecret: z
    .string()
    .trim()
    .regex(/^\S{8,2048}$/u, 'Expected the secret as Atlassian shows it.')
    .describe('Mission Control stores it encrypted and never returns it.'),
});

/** What the web may know about a service account. Its secret and logins never leave Mission Control. */
export const jiraServiceAccountSchema = z.object({
  clientId: z.string(),
  accountName: z.string().describe('The name Atlassian shows for the account.'),
  missingPermissions: z
    .array(sitePermissionSchema)
    .describe('What the account had in no project when it was last checked.'),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When Atlassian last accepted the account in a full check.'),
  addedAt: z.iso.datetime({ offset: true }),
  broken: z
    .object({
      since: z.iso.datetime({ offset: true }),
      reason: jiraServiceAccountRefusalSchema,
    })
    .nullable()
    .describe('Set while Atlassian refuses the account.'),
});

export const jiraServiceAccountStateSchema = z.object({
  account: jiraServiceAccountSchema.nullable(),
});

export type JiraServiceAccountRefusal = z.infer<
  typeof jiraServiceAccountRefusalSchema
>;
export type JiraServiceAccountState = z.infer<
  typeof jiraServiceAccountStateSchema
>;
