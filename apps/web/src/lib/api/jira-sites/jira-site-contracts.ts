import { z } from 'zod';

/** What Mission Control says about one Jira site. The token itself never reaches the page. */
export const jiraSiteSchema = z.object({
  id: z.uuid(),
  site: z
    .string()
    .describe('The site’s address, such as example.atlassian.net.'),
  accountName: z
    .string()
    .describe('The name Atlassian shows for the account the token acts as.'),
  token: z.object({
    set: z.literal(true),
    lastFour: z
      .string()
      .length(4)
      .describe('The last four characters, to tell one token from another.'),
  }),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When Atlassian last accepted the credentials.'),
  connectedAt: z.iso.datetime({ offset: true }),
});

/** `GET /api/jira/sites`, which removing a site answers with too. */
export const jiraSiteListSchema = z.object({
  sites: z.array(jiraSiteSchema),
});

/** Where Atlassian makes an API token for the signed-in account. */
export const jiraTokenPageUrl =
  'https://id.atlassian.com/manage-profile/security/api-tokens';

export type JiraSite = z.infer<typeof jiraSiteSchema>;
export type JiraSiteList = z.infer<typeof jiraSiteListSchema>;
