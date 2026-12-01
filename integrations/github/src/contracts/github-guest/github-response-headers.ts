import { z } from 'zod';

/** The headers of a GitHub answer, such as `etag` and `github-authentication-token-expiration`. */
export const githubResponseHeadersSchema = z.record(
  z.string(),
  z.union([z.string(), z.number()]).optional(),
);

export type GithubResponseHeaders = z.infer<typeof githubResponseHeadersSchema>;
