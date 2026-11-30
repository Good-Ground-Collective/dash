import { z } from 'zod';

export const inspectedSiteAccountSchema = z.object({
  site: z
    .string()
    .min(1)
    .describe(
      'The site’s address as the provider knows it, such as `example.atlassian.net`, whatever form the person typed it in.',
    ),
  accountId: z
    .string()
    .min(1)
    .describe(
      'The provider’s stable id for the account the credential acts as.',
    ),
  accountName: z
    .string()
    .min(1)
    .describe('The name the provider shows for that account.'),
});

export type InspectedSiteAccount = z.infer<typeof inspectedSiteAccountSchema>;
