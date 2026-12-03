import { z } from 'zod';

/** The scopes a classic token carries, from the comma-separated `x-oauth-scopes` header. */
export const githubTokenScopesSchema = z.string().transform((header) =>
  header
    .split(',')
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0),
);

/** GitHub's refusal of a token its organization has not authorized for single sign-on: a 403 whose `x-github-sso` header may name where to authorize it. */
export const githubSsoRefusalSchema = z
  .object({
    status: z.literal(403),
    response: z.object({
      headers: z.object({ 'x-github-sso': z.string() }),
    }),
  })
  .transform(({ response }) => ({
    authorizeUrl:
      /url=(?<url>https:\/\/\S+)/u.exec(response.headers['x-github-sso'])
        ?.groups?.['url'] ?? null,
  }));
