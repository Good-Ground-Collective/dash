import {
  accessTokenLoginSchema,
  apiTokenLoginSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

export const jiraSiteSchema = z
  .string()
  .regex(
    /^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/iu,
    'Expected a site host such as example.atlassian.net',
  );

export const jiraFetchSchema = z
  .custom<typeof fetch>((value) => value instanceof Function)
  .default(() => globalThis.fetch.bind(globalThis));

/**
 * The address an access token is used at: https, on `api.atlassian.com` or an
 * `atlassian.net` site, with no user info, port, query or fragment. Atlassian treats the path
 * as opaque, so it is kept, less any trailing slash.
 */
export const jiraBaseUrlSchema = z
  .string()
  .regex(
    /^https:\/\/(?:api\.atlassian\.com|[a-z\d](?:[a-z\d-]*[a-z\d])?\.atlassian\.net)(?:\/[^?#\\\s]*)?$/iu,
    'Expected an https address on an Atlassian host',
  )
  .transform((address) => address.replace(/\/+$/u, ''));

const jiraApiTokenSiteSchema = apiTokenLoginSchema.extend({
  site: jiraSiteSchema,
  email: z.email(),
});

/** An email and API token, used over Basic authentication at the site's own address. */
export const jiraApiTokenConnectionSchema = jiraApiTokenSiteSchema.transform(
  ({ site, email, token }) => ({
    site,
    baseUrl: `https://${site}`,
    authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
    redirectPolicy: {},
  }),
);

/**
 * An access token, used as a Bearer token at the address that came with it. Redirects are not
 * followed. The token is held to visible ASCII here, because `fetch` quotes a header value it
 * cannot send in its error.
 */
const jiraAccessTokenConnectionSchema = accessTokenLoginSchema
  .extend({
    site: jiraSiteSchema,
    baseUrl: jiraBaseUrlSchema,
    accessToken: z.string().regex(/^[!-~]+$/u),
  })
  .transform(({ site, baseUrl, accessToken }) => ({
    site,
    baseUrl,
    authorization: `Bearer ${accessToken}`,
    redirectPolicy: { redirect: 'manual' as const },
  }));

/**
 * A site and either kind of login, read as where its requests go and the header they carry.
 * `site` stays what links, ids and errors name.
 */
export const jiraConnectionSchema = z.union([
  jiraApiTokenConnectionSchema,
  jiraAccessTokenConnectionSchema,
]);

export type JiraConnection = z.output<typeof jiraConnectionSchema>;

export const jiraConnectionPropsSchema = jiraConnectionSchema.and(
  z.object({ fetch: jiraFetchSchema }),
);
