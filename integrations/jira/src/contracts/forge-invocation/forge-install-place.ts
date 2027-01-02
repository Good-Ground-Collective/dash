import { z } from 'zod';

import { atlassianSiteHostPattern } from '#src/contracts/atlassian-site-address.ts';

const gatewayHostPattern = /^api\.atlassian\.com$/u;

/** The app's login is sent to this address, so it is https on an Atlassian host. */
const baseUrlSchema = z.url({
  protocol: /^https$/u,
  hostname: new RegExp(
    `${gatewayHostPattern.source}|${atlassianSiteHostPattern.source}`,
    'u',
  ),
});

/** Where an install is: its site, taken from the site's address when the token names it and from the base address otherwise. */
export const forgeInstallPlaceSchema = z
  .object({
    baseUrl: baseUrlSchema,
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
