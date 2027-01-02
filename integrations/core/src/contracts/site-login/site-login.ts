import { z } from 'zod';

export const apiTokenLoginSchema = z.object({
  email: z
    .string()
    .min(1)
    .describe('The email of the account the API token belongs to.'),
  token: z.string().min(1).describe('An API token the account created.'),
});

export const accessTokenLoginSchema = z.object({
  baseUrl: z
    .string()
    .min(1)
    .describe(
      'The address the provider gave with the access token, where requests that carry it go. It is not the site’s address, and never appears in a link or an id.',
    ),
  accessToken: z
    .string()
    .min(1)
    .describe('A Bearer token, such as an app’s or a service account’s.'),
});

export const siteLoginSchema = z.union([
  apiTokenLoginSchema,
  accessTokenLoginSchema,
]);

export type ApiTokenLogin = z.infer<typeof apiTokenLoginSchema>;
export type AccessTokenLogin = z.infer<typeof accessTokenLoginSchema>;

/** How to sign in to a site: with an email and API token, or with an access token. */
export type SiteLogin = z.infer<typeof siteLoginSchema>;
