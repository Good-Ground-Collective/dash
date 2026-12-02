import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

/** Who wrote it. GitHub sends null for an account that has been deleted, which it shows as `ghost`. */
export const githubMentionAuthorSchema = z
  .object({ login: z.string().min(1), type: z.string().min(1) })
  .nullable()
  .transform((user) => ({
    handle: user?.login ?? 'ghost',
    name: user?.login ?? 'ghost',
    accountType: user?.type ?? null,
  }));

const bodySchema = z.string().nullable().default(null);

/** `GET /search/issues` for `mentions:@me`: the issues and pull requests that name the person, with their own bodies. */
export const githubMentionSearchSchema = z
  .object({
    total_count: z.int().nonnegative(),
    items: z.array(
      z.object({
        node_id: z.string().min(1),
        number: z.int().positive(),
        title: z.string(),
        html_url: webUrlSchema,
        repository_url: z
          .string()
          .regex(/\/repos\/[^/]+\/[^/]+$/u)
          .transform((url) => url.split('/repos/')[1] ?? ''),
        user: githubMentionAuthorSchema,
        body: bodySchema,
        pull_request: z.object({}).loose().optional(),
        created_at: timestampSchema,
        updated_at: timestampSchema,
      }),
    ),
  })
  .transform((search) => ({
    totalCount: search.total_count,
    items: search.items.map((item) => ({
      nodeId: item.node_id,
      number: item.number,
      title: item.title,
      url: item.html_url,
      repository: item.repository_url,
      author: item.user,
      body: item.body,
      isPullRequest: item.pull_request !== undefined,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    })),
  }));

/** Issue comments and pull request review comments, which GitHub shapes alike. */
export const githubMentionCommentsSchema = z
  .array(
    z.object({
      node_id: z.string().min(1),
      html_url: webUrlSchema,
      user: githubMentionAuthorSchema,
      body: bodySchema,
      created_at: timestampSchema,
    }),
  )
  .transform((comments) =>
    comments.map((comment) => ({
      nodeId: comment.node_id,
      url: comment.html_url,
      author: comment.user,
      body: comment.body,
      createdAt: comment.created_at,
    })),
  );

/** `GET /repos/{owner}/{repo}/pulls/{number}/reviews`. A review still pending has no `submitted_at` and is not shown to anyone yet. */
export const githubMentionReviewsSchema = z
  .array(
    z.object({
      node_id: z.string().min(1),
      html_url: webUrlSchema,
      user: githubMentionAuthorSchema,
      body: bodySchema,
      submitted_at: timestampSchema.nullable().default(null),
    }),
  )
  .transform((reviews) =>
    reviews.flatMap((review) =>
      review.submitted_at === null
        ? []
        : [
            {
              nodeId: review.node_id,
              url: review.html_url,
              author: review.user,
              body: review.body,
              createdAt: review.submitted_at,
            },
          ],
    ),
  );

export type GithubMentionSearch = z.output<typeof githubMentionSearchSchema>;
export type GithubMentionSearchItem = GithubMentionSearch['items'][number];
