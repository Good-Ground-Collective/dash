import { z } from 'zod';

/** The scopes a classic token carries, from the comma-separated `x-oauth-scopes` header. */
export const githubTokenScopesSchema = z.string().transform((header) =>
  header
    .split(',')
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0),
);

const ssoAuthorizeUrlPattern = /url=(?<url>https:\/\/\S+)/u;
const ssoPartialPattern = /^partial-results;\s*organizations=(?<ids>[\d,\s]*)/u;

/**
 * What an `x-github-sso` header says: where to authorize the token, when it names a place, and
 * which organizations (by numeric id) GitHub left out when it answered only in part.
 * `partialOrganizationIds` is null for a header that is not a `partial-results` notice.
 */
export const githubSsoNoticeSchema = z.string().transform((header) => ({
  authorizeUrl: ssoAuthorizeUrlPattern.exec(header)?.groups?.['url'] ?? null,
  partialOrganizationIds:
    ssoPartialPattern
      .exec(header)
      ?.groups?.['ids']?.split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0) ?? null,
}));

/** GitHub's refusal of a token its organization has not authorized for single sign-on: a 403 or a 404 whose `x-github-sso` header may name where to authorize it. */
export const githubSsoRefusalSchema = z
  .object({
    status: z.union([z.literal(403), z.literal(404)]),
    response: z.object({
      headers: z.object({ 'x-github-sso': z.string() }),
    }),
  })
  .transform(({ response }) => ({
    authorizeUrl: githubSsoNoticeSchema.parse(response.headers['x-github-sso'])
      .authorizeUrl,
  }));
