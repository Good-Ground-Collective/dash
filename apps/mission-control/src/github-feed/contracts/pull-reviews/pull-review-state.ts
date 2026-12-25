import { z } from 'zod';

import { connectionKindSchema } from '#src/github-feed/contracts/github-records.ts';

export const reviewBlockCodes = [
  'not-open',
  'github-login-not-linked',
  'authorize-again',
  'installation-missing-permission',
  'guest-token-missing-permission',
  'guest-token-unreadable',
  'guest-token-not-yours',
  'guest-token-login-mismatch',
  'own-pull-request',
] as const;

export const reviewActionSchema = z.object({
  allowed: z.boolean(),
  reason: z
    .object({
      code: z.enum(reviewBlockCodes),
      message: z.string().describe('Written to be shown as it is.'),
    })
    .nullable(),
});

export const pullReviewStateSchema = z.object({
  pullRequestId: z.string(),
  connectionKind: connectionKindSchema,
  postsAs: z
    .string()
    .nullable()
    .describe('Null when the login a review would post as is not known.'),
  headSha: z.string().describe('The head commit a review would carry.'),
  actions: z.object({
    approve: reviewActionSchema,
    requestChanges: reviewActionSchema,
    comment: reviewActionSchema,
  }),
});

export type ReviewAction = z.infer<typeof reviewActionSchema>;
export type ReviewBlockCode = (typeof reviewBlockCodes)[number];
export type PullReviewState = z.infer<typeof pullReviewStateSchema>;
