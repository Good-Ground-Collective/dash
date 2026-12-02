import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { githubMentionAuthorSchema } from '#src/contracts/github-mentions/github-mention-response.ts';

const timestampSchema = z.iso.datetime({ offset: true });
const bodySchema = z.string().nullable().default(null);

const repositorySchema = z.object({ full_name: z.string().min(1) });

const subjectSchema = z.object({
  number: z.int().positive(),
  title: z.string(),
});

const commentSchema = z.object({
  node_id: z.string().min(1),
  html_url: webUrlSchema,
  user: githubMentionAuthorSchema,
  body: bodySchema,
  created_at: timestampSchema,
});

const bodiedSchema = subjectSchema.extend({
  node_id: z.string().min(1),
  html_url: webUrlSchema,
  user: githubMentionAuthorSchema,
  body: bodySchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

/** `issue_comment`. */
export const githubIssueCommentPayloadSchema = z.object({
  repository: repositorySchema,
  issue: subjectSchema,
  comment: commentSchema,
});

/** `pull_request_review_comment`. */
export const githubReviewCommentPayloadSchema = z.object({
  repository: repositorySchema,
  pull_request: subjectSchema,
  comment: commentSchema,
});

/** `pull_request_review`. */
export const githubReviewPayloadSchema = z.object({
  repository: repositorySchema,
  pull_request: subjectSchema,
  review: z.object({
    node_id: z.string().min(1),
    html_url: webUrlSchema,
    user: githubMentionAuthorSchema,
    body: bodySchema,
    submitted_at: timestampSchema,
  }),
});

/** `issues`. */
export const githubIssuePayloadSchema = z.object({
  repository: repositorySchema,
  issue: bodiedSchema,
});

/** `pull_request`, for the actions that carry the pull request's own body. */
export const githubPullRequestPayloadSchema = z.object({
  repository: repositorySchema,
  pull_request: bodiedSchema,
});

/** `pull_request` with action `review_requested`. A request made of a team names no person. */
export const githubReviewRequestPayloadSchema =
  githubPullRequestPayloadSchema.extend({
    requested_reviewer: z.object({ login: z.string().min(1) }).optional(),
  });
