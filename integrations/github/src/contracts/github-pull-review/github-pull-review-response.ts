import { submittedPullRequestReviewSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { githubTokenScopesSchema } from '#src/contracts/github-guest/github-guest-token-headers.ts';

/** Splits a repository's full name into the owner and name GitHub's paths take. */
export const githubRepositoryPathSchema = z
  .string()
  .transform((fullName) => fullName.split('/'))
  .pipe(z.tuple([z.string().min(1), z.string().min(1)]))
  .transform(([owner, repo]) => ({ owner, repo }));

/** The review GitHub answers a post with. */
export const githubPostedReviewSchema = z
  .object({
    id: z.number(),
    state: z.string(),
    html_url: z.string(),
    submitted_at: z.string(),
  })
  .transform((review) => ({
    id: String(review.id),
    state: review.state.toUpperCase(),
    url: review.html_url,
    submittedAt: review.submitted_at,
  }))
  .pipe(submittedPullRequestReviewSchema);

const refusalDetailSchema = z.union([
  z.string(),
  z.object({ message: z.string() }).transform(({ message }) => message),
]);

const secondsSchema = z.coerce
  .number()
  .int()
  .nonnegative()
  .optional()
  .catch(undefined);

/** What a refused review says, however GitHub phrases it: its message and each entry of `errors`, joined, with the headers that name a wait, a missing permission or the scopes a classic token needs. */
export const githubReviewFailureSchema = z
  .object({
    status: z.number(),
    response: z
      .object({
        headers: z.object({
          'retry-after': secondsSchema,
          'x-accepted-github-permissions': z
            .string()
            .optional()
            .catch(undefined),
          'x-accepted-oauth-scopes': z.string().optional().catch(undefined),
          'x-oauth-scopes': z.string().optional().catch(undefined),
        }),
        data: z
          .object({
            message: z.string().optional().catch(undefined),
            errors: z.array(refusalDetailSchema).optional().catch(undefined),
          })
          .optional()
          .catch(undefined),
      })
      .optional(),
  })
  .transform(({ status, response }) => ({
    status,
    text: [response?.data?.message, ...(response?.data?.errors ?? [])]
      .filter((part): part is string => part !== undefined && part !== '')
      .join(': '),
    retryAfterSeconds: response?.headers['retry-after'],
    acceptedPermissions:
      response?.headers['x-accepted-github-permissions'] ?? '',
    acceptedScopes: githubTokenScopesSchema.parse(
      response?.headers['x-accepted-oauth-scopes'] ?? '',
    ),
    tokenScopes:
      response?.headers['x-oauth-scopes'] === undefined
        ? null
        : githubTokenScopesSchema.parse(response.headers['x-oauth-scopes']),
  }));

export type GithubReviewFailure = z.output<typeof githubReviewFailureSchema>;
