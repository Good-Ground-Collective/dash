import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

import {
  connectionKindSchema,
  type ConnectionKind,
} from '#src/github-feed/contracts/github-records.ts';

export const pullReviewEvents = [
  'APPROVE',
  'REQUEST_CHANGES',
  'COMMENT',
] as const;

export const pullReviewSubmissionStatuses = [
  'pending',
  'submitted',
  'failed',
] as const;

export const beginPullReviewSubmissionPropsSchema = z
  .object({
    workspaceId: z.uuid().describe('The workspace the review is posted from.'),
    userId: z.uuid(),
    idempotencyKey: z.uuid(),
    pullRequestId: z
      .string()
      .min(1)
      .describe('The GitHub node id the feed item carries.'),
    connectionId: z.uuid(),
    connectionKind: connectionKindSchema,
    repository: z.string().min(1).describe('The full name, owner/name.'),
    number: z.number().int().positive(),
    event: z.enum(pullReviewEvents),
    body: z
      .string()
      .nullable()
      .describe('The review text as the person wrote it. Untrusted text.'),
    commitId: z.string().min(1).describe('The head commit the review is for.'),
    postedAs: z
      .string()
      .min(1)
      .describe('The GitHub login the review is posted under.'),
    requestedAt: z.date(),
  })
  .strict();

export const finishPullReviewSubmissionPropsSchema = z
  .object({
    workspaceId: z.uuid(),
    userId: z.uuid(),
    id: z.uuid(),
    finishedAt: z.date(),
    outcome: z.discriminatedUnion('status', [
      z.object({
        status: z.literal('submitted'),
        githubReviewId: z.string().min(1),
        githubReviewUrl: webUrlSchema,
      }),
      z.object({
        status: z.literal('failed'),
        errorCode: z.string().min(1),
      }),
    ]),
  })
  .strict();

export const findPullReviewSubmissionPropsSchema = z
  .object({ workspaceId: z.uuid(), userId: z.uuid(), id: z.uuid() })
  .strict();

export const findPullReviewSubmissionByKeyPropsSchema = z
  .object({ userId: z.uuid(), idempotencyKey: z.uuid() })
  .strict();

export type PullReviewEvent = (typeof pullReviewEvents)[number];
export type PullReviewSubmissionStatus =
  (typeof pullReviewSubmissionStatuses)[number];
export type BeginPullReviewSubmissionProps = z.input<
  typeof beginPullReviewSubmissionPropsSchema
>;
export type FindPullReviewSubmissionProps = z.input<
  typeof findPullReviewSubmissionPropsSchema
>;
export type FindPullReviewSubmissionByKeyProps = z.input<
  typeof findPullReviewSubmissionByKeyPropsSchema
>;
export type FinishPullReviewSubmissionProps = z.input<
  typeof finishPullReviewSubmissionPropsSchema
>;

/** One review Dash posted, or tried to post, to GitHub for a person. `body` is untrusted text. */
export interface PullReviewSubmissionRow {
  id: string;
  userId: string;
  idempotencyKey: string;
  pullRequestId: string;
  connectionId: string | null;
  connectionKind: ConnectionKind;
  repository: string;
  number: number;
  event: PullReviewEvent;
  body: string | null;
  commitId: string;
  postedAs: string;
  status: PullReviewSubmissionStatus;
  githubReviewId: string | null;
  githubReviewUrl: string | null;
  errorCode: string | null;
  requestedAt: Date;
  finishedAt: Date | null;
}
