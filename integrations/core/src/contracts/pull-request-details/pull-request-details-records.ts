import { z } from 'zod';

import { webUrlSchema } from '#src/contracts/activity-feed-records.ts';

const repositorySchema = z
  .string()
  .regex(/^[^/\s]+\/[^/\s]+$/u)
  .describe('The repository’s full name, such as `acme/app`.');

const pullRequestNumberSchema = z
  .int()
  .positive()
  .describe('The number the repository gives the pull request.');

export const pullRequestDetailsQuerySchema = z.object({
  installationId: z.string().min(1),
  repository: repositorySchema,
  number: pullRequestNumberSchema,
});

export const guestPullRequestDetailsQuerySchema = z.object({
  connectionId: z
    .uuid()
    .describe(
      'The connection the token belongs to. Providers keep what they remember between reads under it and never share it with another connection.',
    ),
  token: z
    .string()
    .min(1)
    .describe('The person’s token, in the clear, for this read only.'),
  repository: repositorySchema,
  number: pullRequestNumberSchema,
});

export const pullRequestPersonSchema = z.object({
  login: z.string().min(1).describe('`ghost` for a deleted account.'),
  avatarUrl: webUrlSchema
    .nullable()
    .describe('Null when the account has none or is deleted.'),
});

export const pullRequestReviewStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
]);

const bodyHtmlSchema = z
  .string()
  .describe(
    'The body as the provider renders it, still to be sanitized by whoever displays it. Empty when the body is.',
  );

export const pullRequestDescriptionSchema = z.object({
  body: z.string().describe('Raw text as written, markdown not rendered.'),
  bodyHtml: bodyHtmlSchema,
});

export const pullRequestCommentSchema = z.object({
  author: pullRequestPersonSchema,
  body: z.string().describe('Raw text as written, markdown not rendered.'),
  bodyHtml: bodyHtmlSchema,
  createdAt: z.iso.datetime({ offset: true }),
  url: webUrlSchema,
});

export const pullRequestReviewSchema = z.object({
  author: pullRequestPersonSchema,
  state: pullRequestReviewStateSchema,
  body: z.string().describe('Raw text as written, markdown not rendered.'),
  bodyHtml: bodyHtmlSchema,
  submittedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('Null when the provider gives no time.'),
  commitSha: z
    .string()
    .min(1)
    .nullable()
    .describe('The commit the review was made on, when the provider says.'),
  url: webUrlSchema,
});

export const pullRequestReviewerSchema = z.object({
  login: z.string().min(1),
  state: pullRequestReviewStateSchema,
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
});

export const pullRequestRequestedReviewerSchema = z.object({
  kind: z.enum(['user', 'team']),
  name: z
    .string()
    .min(1)
    .describe('The user’s login, or the team’s slug when it is a team.'),
});

export const pullRequestClosingIssueSchema = z.object({
  repository: repositorySchema,
  number: pullRequestNumberSchema,
  title: z.string(),
  url: webUrlSchema,
});

/** What a pull request's conversation shows beyond the pull request itself. Never stored. */
export const pullRequestDetailsSchema = z.object({
  description: pullRequestDescriptionSchema,
  comments: z
    .array(pullRequestCommentSchema)
    .describe('The latest issue comments, at most 50, oldest first.'),
  reviews: z
    .array(pullRequestReviewSchema)
    .describe(
      'The latest reviews, at most 50, oldest first, without pending ones.',
    ),
  reviewers: z
    .array(pullRequestReviewerSchema)
    .describe('Each reviewer’s latest review that took a stand.'),
  requestedReviewers: z
    .array(pullRequestRequestedReviewerSchema)
    .describe('Whose review is still asked for. Unknown kinds are left out.'),
  closingIssues: z.array(pullRequestClosingIssueSchema),
  truncated: z
    .boolean()
    .describe(
      'True when the pull request has more comments, reviews, reviewers, requested reviewers or closing issues than returned.',
    ),
});

export type PullRequestDetailsQuery = z.infer<
  typeof pullRequestDetailsQuerySchema
>;
export type GuestPullRequestDetailsQuery = z.infer<
  typeof guestPullRequestDetailsQuerySchema
>;
export type PullRequestPerson = z.infer<typeof pullRequestPersonSchema>;
export type PullRequestReviewState = z.infer<
  typeof pullRequestReviewStateSchema
>;
export type PullRequestDescription = z.infer<
  typeof pullRequestDescriptionSchema
>;
export type PullRequestComment = z.infer<typeof pullRequestCommentSchema>;
export type PullRequestReview = z.infer<typeof pullRequestReviewSchema>;
export type PullRequestReviewer = z.infer<typeof pullRequestReviewerSchema>;
export type PullRequestRequestedReviewer = z.infer<
  typeof pullRequestRequestedReviewerSchema
>;
export type PullRequestClosingIssue = z.infer<
  typeof pullRequestClosingIssueSchema
>;
export type PullRequestDetails = z.infer<typeof pullRequestDetailsSchema>;
