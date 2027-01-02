import { z } from 'zod';

const siteLabel = /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/u;

/** The host of an Atlassian Cloud site, `<name>.atlassian.net`. */
export const atlassianSiteHostPattern =
  /^[a-z\d](?:[a-z\d-]*[a-z\d])?\.atlassian\.net$/u;

/**
 * An Atlassian Cloud site as a person names it: `example`, `example.atlassian.net`, or the
 * address copied from the browser. The result is always `<name>.atlassian.net`, so the
 * credentials only ever go to Atlassian.
 */
export const atlassianSiteAddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((typed) =>
    typed.replace(/^https?:\/\//u, '').replace(/[/?#].*$/u, ''),
  )
  .transform((typed) =>
    siteLabel.test(typed) ? `${typed}.atlassian.net` : typed,
  )
  .pipe(z.string().regex(atlassianSiteHostPattern));
