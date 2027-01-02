import { z } from 'zod';

import { atlassianSiteHostPattern } from '#src/contracts/atlassian-site-address.ts';
import { jiraBaseUrlSchema } from '#src/contracts/jira-connection.ts';

/** Where an install is: its site, taken from the site's address when the token names it and from the base address otherwise. */
export const forgeInstallPlaceSchema = z
  .object({
    baseUrl: jiraBaseUrlSchema,
    siteUrl: z.url().optional(),
    cloudId: z.string().min(1),
  })
  .transform(({ baseUrl, siteUrl, cloudId }) => ({
    baseUrl,
    cloudId,
    site: new URL(siteUrl ?? baseUrl).hostname,
  }))
  .pipe(
    z.object({
      baseUrl: z.string(),
      cloudId: z.string(),
      site: z.string().regex(atlassianSiteHostPattern),
    }),
  );
