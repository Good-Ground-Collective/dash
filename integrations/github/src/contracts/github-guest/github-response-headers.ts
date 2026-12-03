import { z } from 'zod';

/** The headers of a GitHub answer, such as `etag` and `github-authentication-token-expiration`. */
export const githubResponseHeadersSchema = z.record(
  z.string(),
  z.union([z.string(), z.number()]).optional(),
);

export type GithubResponseHeaders = z.infer<typeof githubResponseHeadersSchema>;

/** The page number a `link` header names as `rel="last"`, or undefined when it names none. */
export const githubLastPageSchema = z.string().transform((link) => {
  const page = /<[^>]*[?&]page=(?<page>\d+)[^>]*>;\s*rel="last"/u.exec(link)
    ?.groups?.['page'];
  return page === undefined ? undefined : Number(page);
});
