import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

const timeSchema = z.iso.datetime({ offset: true });

/** GitHub sends a null user for a deleted account, which Dash shows as `ghost`. */
const personSchema = z
  .object({
    login: z.string().min(1),
    avatar_url: z.string().nullable().optional(),
  })
  .nullable()
  .transform((user) => ({
    login: user?.login ?? 'ghost',
    avatarUrl: user?.avatar_url ?? null,
  }));

/** `GET /repos/{owner}/{repo}/pulls/{number}`, of which only the description is read. */
export const githubGuestPullRequestSchema = z
  .object({
    body: z.string().nullable(),
    body_html: z.string().nullable(),
  })
  .transform((pull) => ({
    body: pull.body ?? '',
    bodyHtml: pull.body_html ?? '',
  }));

/** `GET /repos/{owner}/{repo}/issues/{number}/comments`. */
export const githubGuestCommentsSchema = z
  .array(
    z.object({
      html_url: webUrlSchema,
      user: personSchema,
      body: z.string().nullable(),
      body_html: z.string().nullable(),
      created_at: timeSchema,
    }),
  )
  .transform((comments) =>
    comments.map((comment) => ({
      author: comment.user,
      body: comment.body ?? '',
      bodyHtml: comment.body_html ?? '',
      createdAt: comment.created_at,
      url: comment.html_url,
    })),
  );

const submittedStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
]);

/** `GET /repos/{owner}/{repo}/pulls/{number}/reviews`. A review still pending has no `submitted_at` and is left out. */
export const githubGuestReviewsSchema = z
  .array(
    z.object({
      html_url: webUrlSchema,
      user: personSchema,
      state: submittedStateSchema.or(z.literal('PENDING')),
      body: z.string().nullable(),
      body_html: z.string().nullable(),
      submitted_at: timeSchema.nullable(),
      commit_id: z.string().min(1).nullable().optional(),
    }),
  )
  .transform((reviews) =>
    reviews.flatMap((review) =>
      review.state === 'PENDING' || review.submitted_at === null
        ? []
        : [
            {
              author: review.user,
              state: review.state,
              body: review.body ?? '',
              bodyHtml: review.body_html ?? '',
              submittedAt: review.submitted_at,
              commitSha: review.commit_id ?? null,
              url: review.html_url,
            },
          ],
    ),
  );

/** `GET /repos/{owner}/{repo}/pulls/{number}/requested_reviewers`. */
export const githubGuestRequestedReviewersSchema = z
  .object({
    users: z.array(z.object({ login: z.string().min(1) })),
    teams: z.array(z.object({ slug: z.string().min(1) })),
  })
  .transform(({ users, teams }) => [
    ...users.map(({ login }) => ({ kind: 'user' as const, name: login })),
    ...teams.map(({ slug }) => ({ kind: 'team' as const, name: slug })),
  ]);
