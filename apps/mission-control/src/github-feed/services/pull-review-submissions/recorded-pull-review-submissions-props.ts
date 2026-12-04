import {
  type GuestPullRequestReviewWriter,
  type PullRequestReviewWriter,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { ReviewTargetRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { PullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';
import type { BookkeepingLogger } from '#src/github-feed/services/pull-review-submissions/after-answer.ts';
import {
  type PullReviewThrottle,
  WindowPullReviewThrottle,
} from '#src/github-feed/services/pull-review-throttle/pull-review-throttle.ts';

export type ReviewGuestVault = Pick<
  GithubGuestVault,
  'open' | 'reviewAccess' | 'recordReviewAccess'
>;
export const recordedPullReviewSubmissionsPropsSchema = z.object({
  targets: z.custom<ReviewTargetRepository>(),
  submissions: z.custom<PullReviewSubmissionRepository>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  ownedGithub:
    z.custom<() => Pick<OwnedConnections, 'writeAsPerson'> | undefined>(),
  guestTokens: z
    .custom<ReviewGuestVault>()
    .nullable()
    .describe('Null leaves guest connections unable to post.'),
  owned: z
    .custom<PullRequestReviewWriter>()
    .nullable()
    .describe('Null when GitHub offers no review post for owned connections.'),
  guest: z
    .custom<GuestPullRequestReviewWriter>()
    .nullable()
    .describe('Null when GitHub offers no review post for guest tokens.'),
  throttle: z
    .custom<PullReviewThrottle>()
    .default(() => new WindowPullReviewThrottle()),
  now: z
    .custom<() => Date>()
    .default(() => () => new Date())
    .describe(
      'The service clock, for record times and for when a pending record is stale.',
    ),
  logger: z
    .custom<BookkeepingLogger>()
    .optional()
    .describe(
      'Receives bookkeeping failures that are dropped; defaults to the workflow logger.',
    ),
});
