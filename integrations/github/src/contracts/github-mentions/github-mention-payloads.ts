import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { githubMentionAuthorSchema } from '#src/contracts/github-mentions/github-mention-response.ts';

const timestampSchema = z.iso.datetime({ offset: true });
const bodySchema = z.string().nullable().default(null);

const repositorySchema = z
  .object({ full_name: z.string().min(1) })
  .transform((repository) => ({ fullName: repository.full_name }));

const subjectSchema = z.object({
  number: z.int().positive(),
  title: z.string(),
});

const commentSchema = z
  .object({
    node_id: z.string().min(1),
    html_url: webUrlSchema,
    user: githubMentionAuthorSchema,
    body: bodySchema,
    created_at: timestampSchema,
  })
  .transform((comment) => ({
    nodeId: comment.node_id,
    url: comment.html_url,
    author: comment.user,
    body: comment.body,
    createdAt: comment.created_at,
  }));

const reviewSchema = z
  .object({
    node_id: z.string().min(1),
    html_url: webUrlSchema,
    user: githubMentionAuthorSchema,
    body: bodySchema,
    submitted_at: timestampSchema,
  })
  .transform((review) => ({
    nodeId: review.node_id,
    url: review.html_url,
    author: review.user,
    body: review.body,
    createdAt: review.submitted_at,
  }));

const bodiedSchema = subjectSchema
  .extend({
    node_id: z.string().min(1),
    html_url: webUrlSchema,
    user: githubMentionAuthorSchema,
    body: bodySchema,
    created_at: timestampSchema,
    updated_at: timestampSchema,
  })
  .transform((bodied) => ({
    number: bodied.number,
    title: bodied.title,
    nodeId: bodied.node_id,
    url: bodied.html_url,
    author: bodied.user,
    body: bodied.body,
    createdAt: bodied.created_at,
    updatedAt: bodied.updated_at,
  }));

/** `issue_comment`. */
export const githubIssueCommentPayloadSchema = z.object({
  repository: repositorySchema,
  issue: subjectSchema,
  comment: commentSchema,
});

/** `pull_request_review_comment`. */
export const githubReviewCommentPayloadSchema = z
  .object({
    repository: repositorySchema,
    pull_request: subjectSchema,
    comment: commentSchema,
  })
  .transform((payload) => ({
    repository: payload.repository,
    pullRequest: payload.pull_request,
    comment: payload.comment,
  }));

/** `pull_request_review`. The review's `createdAt` is when it was submitted. */
export const githubReviewPayloadSchema = z
  .object({
    repository: repositorySchema,
    pull_request: subjectSchema,
    review: reviewSchema,
  })
  .transform((payload) => ({
    repository: payload.repository,
    pullRequest: payload.pull_request,
    review: payload.review,
  }));

/** `issues`. */
export const githubIssuePayloadSchema = z.object({
  repository: repositorySchema,
  issue: bodiedSchema,
});

/** `pull_request`, for the actions that carry the pull request's own body. */
export const githubPullRequestPayloadSchema = z
  .object({
    repository: repositorySchema,
    pull_request: bodiedSchema,
  })
  .transform((payload) => ({
    repository: payload.repository,
    pullRequest: payload.pull_request,
  }));

/** `pull_request` with action `review_requested`. A request made of a team names no person. */
export const githubReviewRequestPayloadSchema = z
  .object({
    repository: repositorySchema,
    pull_request: bodiedSchema,
    requested_reviewer: z.object({ login: z.string().min(1) }).optional(),
  })
  .transform((payload) => ({
    repository: payload.repository,
    pullRequest: payload.pull_request,
    requestedReviewer: payload.requested_reviewer,
  }));
