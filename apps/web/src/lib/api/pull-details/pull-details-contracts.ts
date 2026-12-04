import { z } from 'zod';
import { webUrlSchema } from '#lib/api/web-url/web-url-schema.ts';

const personSchema = z.object({
  login: z.string().min(1),
  avatarUrl: webUrlSchema.nullable(),
});

export const pullReviewStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
]);

const bodyHtmlSchema = z
  .string()
  .describe(
    'GitHub-rendered HTML of the body. Untrusted until sanitized for display.',
  );

const descriptionSchema = z.object({
  body: z.string(),
  bodyHtml: bodyHtmlSchema,
});

const commentSchema = z.object({
  author: personSchema,
  body: z.string(),
  bodyHtml: bodyHtmlSchema,
  createdAt: z.coerce.date(),
  url: webUrlSchema,
});

const reviewSchema = z.object({
  author: personSchema,
  state: pullReviewStateSchema,
  body: z.string(),
  bodyHtml: bodyHtmlSchema,
  submittedAt: z.coerce.date().nullable(),
  url: webUrlSchema,
});

const reviewerSchema = z.object({
  login: z.string().min(1),
  state: pullReviewStateSchema,
  submittedAt: z.coerce.date().nullable(),
});

const requestedReviewerSchema = z.object({
  kind: z.enum(['user', 'team']),
  name: z.string().min(1),
});

const closingIssueSchema = z.object({
  repository: z.string().min(1),
  number: z.number().int(),
  title: z.string(),
  url: webUrlSchema,
});

const mentionedTicketSchema = z.object({
  key: z.string().min(1),
  url: webUrlSchema,
  host: z.string().min(1),
});

const ticketLinksSchema = z.object({
  links: z
    .array(mentionedTicketSchema)
    .describe(
      'Tickets the title and description mention, built from the ticket link rules of the pull request’s connection.',
    ),
  hasRules: z.boolean(),
});

/** The web's copy of Mission Control's `GET /integrations/github/pulls/:id`, read live and never stored. */
export const pullDetailsSchema = z.object({
  id: z.string().min(1),
  connectionKind: z.enum(['owned', 'guest']),
  description: descriptionSchema,
  comments: z.array(commentSchema),
  reviews: z.array(reviewSchema),
  reviewers: z.array(reviewerSchema),
  requestedReviewers: z.array(requestedReviewerSchema),
  closingIssues: z.array(closingIssueSchema),
  ticketLinks: ticketLinksSchema,
  truncated: z
    .boolean()
    .describe(
      'True when any list (comments, reviews, reviewers, requested reviewers, closing issues) was cut, not just the conversation.',
    ),
});

export type PullDetails = z.infer<typeof pullDetailsSchema>;
export type PullReviewState = z.infer<typeof pullReviewStateSchema>;
export type PullComment = PullDetails['comments'][number];
export type PullClosingIssue = PullDetails['closingIssues'][number];
export type PullReview = PullDetails['reviews'][number];
